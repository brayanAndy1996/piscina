// Pruebas del lanzador `carga:correr` que no necesitan base, API ni k6 (spec 026, criterios 3, 22, 23, 28 y 30): las guardas se aplican antes de
// conectarse a nada, y los procesos hijos se detienen siempre por su PID.
import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { detener, entornoMinimo, esperarK6VigilandoLaApi, principal } from '../../carga/correr.mjs';

const CLAVE = ['inventada', 'para', 'pruebas'].join('-');
function urlDe(usuario) {
  const url = new URL('postgresql://127.0.0.1:5432/prueba_carga');
  url.username = usuario;
  url.password = CLAVE;
  return url.toString();
}

const ENTORNO_BUENO = {
  DATABASE_URL_CARGA: urlDe('dueno'),
  DATABASE_URL_APP: urlDe('aquagestion_app'),
};

/** `principal` sin leer el `.env` del repositorio: las pruebas no dependen de la configuración de quien las corre. */
const correr = (argumentos, env) => principal(argumentos, env, { cargarEnv: false });

async function conSalida(trabajo) {
  const errores = [];
  const original = console.error;
  console.error = (...partes) => errores.push(partes.join(' '));
  try {
    return { codigo: await trabajo(), errores: errores.join('\n') };
  } finally {
    console.error = original;
  }
}

describe('principal: las guardas mandan antes de conectarse a nada', () => {
  it('sin --confirmar termina con código 2 y dice cómo confirmar', async () => {
    const { codigo, errores } = await conSalida(() => correr(['qr-nominal'], { ...ENTORNO_BUENO }));
    expect(codigo).toBe(2);
    expect(errores).toContain('--confirmar prueba_carga');
    expect(errores).toContain('carga:correr');
    expect(errores).not.toContain(CLAVE);
  });

  it('con NODE_ENV=production termina con código 2', async () => {
    const { codigo } = await conSalida(() =>
      correr(['qr-nominal', '--confirmar', 'prueba_carga'], { ...ENTORNO_BUENO, NODE_ENV: 'production' }),
    );
    expect(codigo).toBe(2);
  });

  it('sin la base de carga termina con código 2', async () => {
    const { codigo, errores } = await conSalida(() =>
      correr(['qr-nominal', '--confirmar', 'x'], { DATABASE_URL_APP: ENTORNO_BUENO.DATABASE_URL_APP }),
    );
    expect(codigo).toBe(2);
    expect(errores).toContain('DATABASE_URL_CARGA');
  });

  it('un escenario que no existe termina con código 2 y dice cuáles hay (también uno heredado de Object)', async () => {
    const mal = await conSalida(() => correr(['nada', '--confirmar', 'prueba_carga'], { ...ENTORNO_BUENO }));
    expect(mal.codigo).toBe(2);
    expect(mal.errores).toContain('qr-nominal');
    const heredado = await conSalida(() =>
      correr(['constructor', '--confirmar', 'prueba_carga'], { ...ENTORNO_BUENO }),
    );
    expect(heredado.codigo).toBe(2);
    expect(heredado.errores).toContain('No existe');
  });
});

describe('principal: --detras-de-proxy (spec 027, criterio 28)', () => {
  it('con otro escenario que misma-ip termina con código 2 y lo dice, antes de conectarse a nada', async () => {
    const { codigo, errores } = await conSalida(() =>
      correr(['qr-nominal', '--detras-de-proxy', '--confirmar', 'prueba_carga'], { ...ENTORNO_BUENO }),
    );
    expect(codigo).toBe(2);
    expect(errores).toContain('--detras-de-proxy solo sirve con el escenario misma-ip');
  });
});

describe('detener: no queda ningún proceso suelto', () => {
  it('termina un hijo vivo por su PID', async () => {
    const hijo = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    await new Promise((resolver) => hijo.once('spawn', resolver));
    await detener(hijo, 5000);
    expect(hijo.exitCode !== null || hijo.signalCode !== null).toBe(true);
  });

  it('con un hijo que ya terminó no hace nada', async () => {
    const hijo = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
    await new Promise((resolver) => hijo.once('close', resolver));
    await detener(hijo, 1000);
    expect(hijo.exitCode).toBe(0);
  });

  it.skipIf(process.platform === 'win32')(
    'si el hijo ignora SIGTERM, lo mata a la fuerza pasado el plazo',
    async () => {
      const hijo = spawn(
        process.execPath,
        ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('listo')"],
        {
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      );
      await new Promise((resolver) => hijo.stdout.once('data', resolver));
      await detener(hijo, 300);
      expect(hijo.signalCode).toBe('SIGKILL');
    },
  );
});

describe('entornoMinimo: variables del sistema, cada una una sola vez', () => {
  it('copia una sola clave de PATH aunque estén PATH y Path', () => {
    const base = entornoMinimo({ PATH: '/bin', Path: '/otro', HOME: '/h', DATABASE_URL: 'x', JWT_SECRETO: 'y' });
    expect(Object.keys(base).filter((n) => n.toLowerCase() === 'path')).toEqual(['PATH']);
    expect(base).toEqual({ PATH: '/bin', HOME: '/h' });
  });

  it('usa Path si es la única que existe y no copia nada que no sea del sistema', () => {
    expect(entornoMinimo({ Path: 'C:\\bin', SystemRoot: 'C:\\W', DATABASE_URL_CARGA: 'z' })).toEqual({
      Path: 'C:\\bin',
      SystemRoot: 'C:\\W',
    });
  });
});

describe('esperarK6VigilandoLaApi: una API caída invalida la corrida', () => {
  const colgado = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const conResultado = (proceso) => ({
    proceso,
    resultado: new Promise((resolver) => proceso.once('close', (codigo) => resolver(codigo ?? 1))),
  });

  it('si la API termina mientras corre k6, detiene k6 y avisa', async () => {
    const api = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 300)'], { stdio: 'ignore' });
    const k6 = colgado();
    await new Promise((resolver) => k6.once('spawn', resolver));
    const resultado = await esperarK6VigilandoLaApi(api, conResultado(k6));
    expect(resultado.apiCaida).toBe(true);
    expect(k6.exitCode !== null || k6.signalCode !== null).toBe(true);
  });

  it('si la API ya había terminado, detiene k6 de inmediato', async () => {
    const api = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
    await new Promise((resolver) => api.once('close', resolver));
    const k6 = colgado();
    await new Promise((resolver) => k6.once('spawn', resolver));
    const resultado = await esperarK6VigilandoLaApi(api, conResultado(k6));
    expect(resultado.apiCaida).toBe(true);
  });

  it('si la API sigue viva, devuelve el código de k6 sin marcar la corrida como caída', async () => {
    const api = colgado();
    await new Promise((resolver) => api.once('spawn', resolver));
    const k6 = spawn(process.execPath, ['-e', 'process.exit(99)'], { stdio: 'ignore' });
    try {
      const resultado = await esperarK6VigilandoLaApi(api, conResultado(k6));
      expect(resultado).toEqual({ codigo: 99, apiCaida: false });
      expect(api.listenerCount('close')).toBe(0);
    } finally {
      await detener(api, 2000);
    }
  });
});
