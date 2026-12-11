// Pruebas del lanzador `carga:correr` que no necesitan base, API ni k6 (spec 026, criterios 3, 22, 23, 28 y 30): las guardas se aplican antes de
// conectarse a nada, y los procesos hijos se detienen siempre por su PID.
import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { detener, principal } from '../../carga/correr.mjs';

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
    const { codigo, errores } = await conSalida(() => principal(['qr-nominal'], { ...ENTORNO_BUENO }));
    expect(codigo).toBe(2);
    expect(errores).toContain('--confirmar prueba_carga');
    expect(errores).not.toContain(CLAVE);
  });

  it('con NODE_ENV=production termina con código 2', async () => {
    const { codigo } = await conSalida(() =>
      principal(['qr-nominal', '--confirmar', 'prueba_carga'], { ...ENTORNO_BUENO, NODE_ENV: 'production' }),
    );
    expect(codigo).toBe(2);
  });

  it('sin la base de carga termina con código 2', async () => {
    const { codigo, errores } = await conSalida(() =>
      principal(['qr-nominal', '--confirmar', 'x'], { DATABASE_URL_APP: ENTORNO_BUENO.DATABASE_URL_APP }),
    );
    expect(codigo).toBe(2);
    expect(errores).toContain('DATABASE_URL_CARGA');
  });

  it('un escenario que no existe o que es de la 026b termina con código 2 y dice cuáles hay', async () => {
    const mal = await conSalida(() => principal(['nada', '--confirmar', 'prueba_carga'], { ...ENTORNO_BUENO }));
    expect(mal.codigo).toBe(2);
    expect(mal.errores).toContain('qr-nominal');
    const futuro = await conSalida(() => principal(['estres', '--confirmar', 'prueba_carga'], { ...ENTORNO_BUENO }));
    expect(futuro.codigo).toBe(2);
    expect(futuro.errores).toContain('026b');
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
