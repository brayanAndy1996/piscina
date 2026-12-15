// Pruebas de las guardas de seguridad de las pruebas de carga (spec 026, criterios 1 a 5, 7 y 54).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { raizProyecto } from '../../lib/entorno.mjs';
import {
  aplicarGuardas,
  CODIGO_DE_GUARDA,
  comprobarConfirmacion,
  comprobarNodeEnv,
  ErrorDeGuarda,
  exigirBaseSinDatosAjenos,
  leerBaseDeCarga,
  leerServidoresPermitidos,
  mismaBase,
  problemasDeDatosAjenos,
} from '../../carga/lib/guardas.mjs';

const CLAVE = 'secreto-inventado-zzz';
const URL_CARGA = `postgresql://aquagestion:${CLAVE}@127.0.0.1:5432/aquagestion_carga`;
const ENTORNO_BUENO = Object.freeze({
  DATABASE_URL: `postgresql://aquagestion:${CLAVE}@127.0.0.1:5432/aquagestion`,
  DATABASE_URL_PRUEBAS: `postgresql://aquagestion:${CLAVE}@127.0.0.1:5432/aquagestion_pruebas`,
  DATABASE_URL_CARGA: URL_CARGA,
});

function mensajeDe(funcion) {
  try {
    funcion();
  } catch (error) {
    expect(error).toBeInstanceOf(ErrorDeGuarda);
    expect(error.codigoDeSalida).toBe(CODIGO_DE_GUARDA);
    return error.message;
  }
  throw new Error('Debía lanzar una guarda.');
}

function sinDatosSensibles(mensaje) {
  expect(mensaje).not.toContain(CLAVE);
  expect(mensaje).not.toMatch(/:\/\/[^\s)]*@/);
  expect(mensaje).not.toContain('127.0.0.1:5432');
}

describe('criterio 1: base dedicada', () => {
  it('acepta una base que termina en _carga y devuelve la conexión descompuesta', () => {
    expect(leerBaseDeCarga(ENTORNO_BUENO)).toMatchObject({
      host: '127.0.0.1',
      puerto: 5432,
      usuario: 'aquagestion',
      base: 'aquagestion_carga',
    });
  });

  it.each([
    ['falta', { ...ENTORNO_BUENO, DATABASE_URL_CARGA: undefined }, /DATABASE_URL_CARGA/],
    ['vacía', { ...ENTORNO_BUENO, DATABASE_URL_CARGA: '' }, /DATABASE_URL_CARGA/],
    ['no es una URL', { ...ENTORNO_BUENO, DATABASE_URL_CARGA: 'esto no es una url' }, /DATABASE_URL_CARGA/],
    [
      'no es PostgreSQL',
      { ...ENTORNO_BUENO, DATABASE_URL_CARGA: `mysql://u:${CLAVE}@127.0.0.1/x_carga` },
      /DATABASE_URL_CARGA/,
    ],
    [
      'lleva un parámetro de conexión prohibido',
      { ...ENTORNO_BUENO, DATABASE_URL_CARGA: `${URL_CARGA}?host=otro.servidor&user=otro` },
      /host, user/,
    ],
    [
      'la base no termina en _carga',
      { ...ENTORNO_BUENO, DATABASE_URL_CARGA: `postgresql://u:${CLAVE}@127.0.0.1:5432/aquagestion` },
      /_carga/,
    ],
    [
      'la base termina en _carga pero con mayúsculas',
      { ...ENTORNO_BUENO, DATABASE_URL_CARGA: `postgresql://u:${CLAVE}@127.0.0.1:5432/Aqua_carga` },
      /_carga/,
    ],
  ])('termina con la guarda si %s, sin mostrar la URL ni la clave', (_nombre, env, patron) => {
    const mensaje = mensajeDe(() => leerBaseDeCarga(env));
    expect(mensaje).toMatch(patron);
    sinDatosSensibles(mensaje);
  });

  it('se niega si apunta al mismo servidor, puerto y base que DATABASE_URL', () => {
    const env = {
      ...ENTORNO_BUENO,
      DATABASE_URL: `postgresql://otro:${CLAVE}@localhost:5432/aquagestion_carga`,
    };
    const mensaje = mensajeDe(() => leerBaseDeCarga(env));
    expect(mensaje).toMatch(/DATABASE_URL\b/);
    sinDatosSensibles(mensaje);
  });

  it('se niega si apunta a la misma base que DATABASE_URL_PRUEBAS (aunque el servidor se escriba distinto)', () => {
    const env = { ...ENTORNO_BUENO, DATABASE_URL_PRUEBAS: `postgresql://x:${CLAVE}@[::1]:5432/aquagestion_carga` };
    const mensaje = mensajeDe(() => leerBaseDeCarga(env));
    expect(mensaje).toMatch(/DATABASE_URL_PRUEBAS/);
    sinDatosSensibles(mensaje);
  });

  it('otra base en el mismo servidor, o la misma base en otro puerto, no es la misma', () => {
    expect(mismaBase({ host: 'a', puerto: 1, base: 'x' }, { host: 'A', puerto: 1, base: 'x' })).toBe(true);
    expect(mismaBase({ host: 'a', puerto: 1, base: 'x' }, { host: 'a', puerto: 2, base: 'x' })).toBe(false);
    expect(mismaBase({ host: 'a', puerto: 1, base: 'x' }, { host: 'a', puerto: 1, base: 'y' })).toBe(false);
  });

  it('ignora DATABASE_URL y DATABASE_URL_PRUEBAS ausentes o ilegibles', () => {
    expect(
      leerBaseDeCarga({ DATABASE_URL_CARGA: URL_CARGA, DATABASE_URL: 'basura', DATABASE_URL_PRUEBAS: '' }).base,
    ).toBe('aquagestion_carga');
  });
});

describe('criterio 2: servidor permitido', () => {
  const con = (host) => ({ ...ENTORNO_BUENO, DATABASE_URL_CARGA: `postgresql://u:${CLAVE}@${host}:5432/mi_carga` });

  it.each(['127.0.0.1', 'localhost', 'LOCALHOST', '[::1]'])('acepta el servidor local %s', (host) => {
    expect(leerBaseDeCarga(con(host)).base).toBe('mi_carga');
  });

  it('rechaza un servidor remoto, sin mostrarlo', () => {
    const mensaje = mensajeDe(() => leerBaseDeCarga(con('bd.ejemplo.com')));
    expect(mensaje).toMatch(/CARGA_HOSTS_PERMITIDOS/);
    expect(mensaje).not.toContain('bd.ejemplo.com');
    sinDatosSensibles(mensaje);
  });

  it('acepta un servidor remoto de CARGA_HOSTS_PERMITIDOS (comparación exacta, sin distinguir mayúsculas)', () => {
    const env = { ...con('BD.Ejemplo.com'), CARGA_HOSTS_PERMITIDOS: 'otro, bd.ejemplo.COM ,' };
    expect(leerBaseDeCarga(env).base).toBe('mi_carga');
  });

  it('no acepta un servidor que solo contiene el de la lista', () => {
    const env = { ...con('bd.ejemplo.com.mx'), CARGA_HOSTS_PERMITIDOS: 'bd.ejemplo.com' };
    mensajeDe(() => leerBaseDeCarga(env));
    const env2 = { ...con('xbd.ejemplo.com'), CARGA_HOSTS_PERMITIDOS: 'bd.ejemplo.com' };
    mensajeDe(() => leerBaseDeCarga(env2));
  });

  it('lee la lista de servidores sin vacíos', () => {
    expect(leerServidoresPermitidos(undefined)).toEqual([]);
    expect(leerServidoresPermitidos(' A , ,b,')).toEqual(['a', 'b']);
  });
});

describe('criterio 3: confirmación explícita', () => {
  it('acepta solo el nombre exacto de la base', () => {
    expect(() => comprobarConfirmacion('aquagestion_carga', 'aquagestion_carga')).not.toThrow();
  });

  it.each([undefined, '', 'aquagestion', 'AQUAGESTION_CARGA', 'aquagestion_carga '])(
    'se niega con %j y dice cómo confirmar',
    (valor) => {
      const mensaje = mensajeDe(() => comprobarConfirmacion(valor, 'aquagestion_carga'));
      expect(mensaje).toContain('--confirmar aquagestion_carga');
    },
  );

  it('el aviso nombra el comando que se está ejecutando', () => {
    expect(mensajeDe(() => comprobarConfirmacion(undefined, 'aquagestion_carga', 'carga:correr'))).toContain(
      'npm run carga:correr -- <escenario> --confirmar aquagestion_carga',
    );
    expect(mensajeDe(() => comprobarConfirmacion(undefined, 'aquagestion_carga', 'carga:preparar'))).toContain(
      'npm run carga:preparar -- --confirmar aquagestion_carga',
    );
  });

  it('aplicarGuardas pide la confirmación solo a los comandos que escriben', () => {
    expect(() => aplicarGuardas(ENTORNO_BUENO, { escribe: true })).toThrow(ErrorDeGuarda);
    expect(aplicarGuardas(ENTORNO_BUENO, { escribe: true, confirmar: 'aquagestion_carga' }).base).toBe(
      'aquagestion_carga',
    );
    expect(aplicarGuardas(ENTORNO_BUENO, { escribe: false }).base).toBe('aquagestion_carga');
  });
});

describe('criterio 4: nunca en producción', () => {
  it.each(['production', 'PRODUCTION', ' Production '])('se niega con NODE_ENV=%j', (valor) => {
    expect(() => comprobarNodeEnv({ NODE_ENV: valor })).toThrow(ErrorDeGuarda);
    expect(() => aplicarGuardas({ ...ENTORNO_BUENO, NODE_ENV: valor }, { escribe: false })).toThrow(ErrorDeGuarda);
  });

  it.each([undefined, '', 'development', 'test'])('deja pasar NODE_ENV=%j', (valor) => {
    expect(() => comprobarNodeEnv({ NODE_ENV: valor })).not.toThrow();
  });
});

describe('criterio 5: datos ajenos (la parte pura)', () => {
  it('una base vacía o solo de carga no tiene problemas', () => {
    expect(problemasDeDatosAjenos({ academiasAjenas: 0, superadmins: 0, filasSinAcademiaDeCarga: 0 })).toEqual([]);
    expect(() =>
      exigirBaseSinDatosAjenos({ academiasAjenas: 0, superadmins: 0, filasSinAcademiaDeCarga: 0 }, 'x_carga'),
    ).not.toThrow();
  });

  it('dice cuántas academias ajenas, superadmins y filas sueltas encontró, solo con cantidades', () => {
    const mensaje = mensajeDe(() =>
      exigirBaseSinDatosAjenos({ academiasAjenas: 2, superadmins: 1, filasSinAcademiaDeCarga: 7 }, 'x_carga'),
    );
    expect(mensaje).toContain('2 academia(s)');
    expect(mensaje).toContain('1 superadmin(s)');
    expect(mensaje).toContain('7 fila(s)');
    expect(mensaje).toContain('No se modificó nada');
  });

  it.each([
    [{ academiasAjenas: 1, superadmins: 0, filasSinAcademiaDeCarga: 0 }, 1],
    [{ academiasAjenas: 0, superadmins: 3, filasSinAcademiaDeCarga: 0 }, 1],
    [{ academiasAjenas: 0, superadmins: 0, filasSinAcademiaDeCarga: 4 }, 1],
  ])('cada hallazgo %j es un problema', (hallazgo, cantidad) => {
    expect(problemasDeDatosAjenos(hallazgo)).toHaveLength(cantidad);
  });
});

describe('criterio 7: sin credenciales en git', () => {
  it('los archivos nuevos del arnés no llevan URLs con clave ni secretos', () => {
    const carpetas = [
      path.join(raizProyecto, 'scripts', 'carga'),
      path.join(raizProyecto, 'backend', 'carga'),
      path.join(raizProyecto, 'scripts', 'test', 'carga'),
    ];
    const archivos = [];
    const recorrer = (carpeta) => {
      if (!fs.existsSync(carpeta)) return;
      for (const entrada of fs.readdirSync(carpeta, { withFileTypes: true })) {
        const ruta = path.join(carpeta, entrada.name);
        if (entrada.isDirectory()) recorrer(ruta);
        else if (/\.(mjs|cjs|js|ts|json)$/.test(entrada.name)) archivos.push(ruta);
      }
    };
    carpetas.forEach(recorrer);
    expect(archivos.length).toBeGreaterThan(0);
    for (const archivo of archivos) {
      // Esta prueba misma arma URLs de ejemplo con una clave inventada: se excluye.
      if (archivo.endsWith('guardas.test.mjs')) continue;
      const texto = fs.readFileSync(archivo, 'utf8');
      expect(texto, archivo).not.toMatch(/postgres(?:ql)?:\/\/[^\s'"`@/]+:[^\s'"`@/]+@/);
      expect(texto, archivo).not.toMatch(/(?:password|clave|secreto|token)\s*[:=]\s*['"][A-Za-z0-9+/_-]{16,}['"]/i);
    }
  });
});
