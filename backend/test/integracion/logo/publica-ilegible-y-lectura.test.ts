// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conClienteComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { grabarSentencias, instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import {
  type AppLogo,
  archivosDeAcademia,
  codigoDeLogo,
  crearAppLogo,
  escribirArchivoDeClave,
  type EscenarioLogo,
  instantaneaDeLogo,
  pedirLogo,
  pngSolido,
  prepararEscenarioLogo,
  rutaLogoPublico,
  sembrarLogo,
} from '../../utilidades/escenario-logo';
import { archivosBajo, lineasJson, TEXTO_DE_RUTA_EN_EL_ERROR } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 19 (crítico, DT-11): si la fila apunta a un archivo que el almacén no puede leer (no existe o falla), la dirección pública responde 404 `NO_ENCONTRADO` (nunca un 500 ni detalles) y deja un `warn` con la academia y el tipo del error, sin la clave ni la ruta, ni en la
// respuesta ni en el registro técnico; no se recuerda el fallo (cuando el archivo vuelve, vuelve el 200) y una `ETag` vigente sigue dando 304 sin leer el archivo.
// Criterio 20 (crítico): la dirección pública no escribe en la base, no audita y no deja una línea por petición en el registro técnico; la lectura de la fila es una transacción corta de la academia sin bloqueos (`FOR UPDATE`, `FOR SHARE`, consultivos) y el archivo se lee
// después de cerrarla (ninguna transacción abierta de la API cuando llega la lectura al almacén); una transacción de otra conexión que retiene la fila no la hace esperar.
// Lecturas estrictas elegidas: el `warn` del archivo ilegible es una línea de nivel 40 con `academiaId` y `error.tipo` (precedente de la 008b); «no deja una línea por petición» es que ninguna línea del registro técnico nombra la dirección `/api/a/{nombreCorto}/logo`, con
// cualquier resultado (200, 304, `HEAD`, 404, 403), mientras que otra dirección pública (`/api/a/{nombreCorto}`) sí deja la suya (control).

const NIVEL_WARN = 40;
const BLOQUEOS = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b|\block\s+table\b|advisory/i;
const ESCRITURAS = /^(insert|update|delete|truncate|merge|alter|drop|create)\b/i;

describe('criterios 19 y 20: archivo ilegible y dirección pública de solo lectura', () => {
  let ctx: AppLogo;
  let esc: EscenarioLogo;
  const { destino, lineas } = crearDestinoDeRegistro();

  beforeAll(async () => {
    ctx = await crearAppLogo({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioLogo(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, extra: Parameters<typeof pedirLogo>[3] = {}, metodo = 'GET') =>
    pedirLogo(ctx, metodo, ruta, extra);
  const direccionA = rutaLogoPublico('academia-a');
  const conAviso = () =>
    lineasJson(lineas).filter(
      (linea) =>
        linea['level'] === NIVEL_WARN && linea['error'] !== undefined && JSON.stringify(linea).includes(esc.e.A.id),
    );

  describe('criterio 19: archivo ilegible', () => {
    it('la fila apunta a un archivo que no existe: 404 NO_ENCONTRADO en JSON y un warn con la academia y el tipo del error, sin la clave ni la ruta', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { sinArchivo: true });

      const respuesta = await pedir(direccionA);
      await esperarHasta(() => conAviso().length >= 1);

      expect(respuesta.status).toBe(404);
      expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
      expect(String(respuesta.headers['content-type'])).toMatch(/application\/json/);
      for (const texto of [respuesta.texto, JSON.stringify(respuesta.headers)]) {
        expect(texto).not.toContain(logo.clave);
        expect(texto).not.toContain('academias/');
        expect(texto).not.toContain(ctx.raiz);
      }
      const avisos = conAviso();
      expect(avisos).toHaveLength(1);
      const error = avisos[0]?.['error'] as { tipo?: unknown };
      expect(typeof error.tipo).toBe('string');
      for (const linea of lineas) {
        expect(linea).not.toContain(logo.clave);
        expect(linea).not.toContain('academias/');
        expect(linea).not.toContain(ctx.raiz);
      }
    });

    it('el almacén falla al leer (con la ruta en el mensaje del error): 404 NO_ENCONTRADO, nunca 500, y ni la respuesta ni el registro dejan la ruta, la clave ni el mensaje', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
      ctx.almacenDeLogo.fallarLeer = true;

      const respuesta = await pedir(direccionA);
      await esperarHasta(() => conAviso().length >= 1);

      expect(respuesta.status).toBe(404);
      expect(codigoDeLogo(respuesta)).toBe('NO_ENCONTRADO');
      expect(respuesta.texto).not.toContain(TEXTO_DE_RUTA_EN_EL_ERROR);
      expect(respuesta.texto).not.toContain(logo.clave);
      expect(conAviso()).toHaveLength(1);
      for (const linea of lineas) {
        expect(linea).not.toContain(TEXTO_DE_RUTA_EN_EL_ERROR);
        expect(linea).not.toContain(logo.clave);
        expect(linea).not.toContain('academias/');
      }
      expect(ctx.almacenDeLogo.operaciones('leer')).toHaveLength(1);
    });

    it('HEAD con el archivo ilegible también responde 404 sin cuerpo', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { sinArchivo: true });

      const respuesta = await pedir(direccionA, {}, 'HEAD');

      expect(respuesta.status).toBe(404);
      expect(respuesta.cuerpo.length).toBe(0);
    });

    it('el fallo no se recuerda: cuando el archivo vuelve, la misma dirección vuelve a dar 200 con sus bytes', async () => {
      const png = await pngSolido(200, 120);
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id, { png, sinArchivo: true });
      expect((await pedir(direccionA)).status).toBe(404);

      escribirArchivoDeClave(ctx.raiz, logo.clave, png);
      const despues = await pedir(direccionA);

      expect(despues.status).toBe(200);
      expect(despues.cuerpo.equals(png)).toBe(true);
    });

    it('el archivo ilegible de A no afecta al logo de B', async () => {
      const pngB = await pngSolido(140, 140, { r: 1, g: 90, b: 200 });
      await sembrarLogo(ctx.raiz, esc.e.A.id, { sinArchivo: true });
      await sembrarLogo(ctx.raiz, esc.e.B.id, { png: pngB });

      const a = await pedir(direccionA);
      const b = await pedir(rutaLogoPublico('academia-b'));

      expect(a.status).toBe(404);
      expect(b.status).toBe(200);
      expect(b.cuerpo.equals(pngB)).toBe(true);
    });

    it('con la ETag vigente, el 304 no lee el archivo: aunque el almacén falle responde 304 y no deja ningún warn', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);
      ctx.almacenDeLogo.fallarLeer = true;

      const respuesta = await pedir(direccionA, { headers: { 'if-none-match': `"${logo.version}"` } });

      expect(respuesta.status).toBe(304);
      expect(ctx.almacenDeLogo.operaciones('leer')).toEqual([]);
      expect(conAviso()).toEqual([]);
    });

    it('un archivo legible no deja ningún warn', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id);

      const respuesta = await pedir(direccionA);

      expect(respuesta.status).toBe(200);
      expect(
        lineasJson(lineas).filter(
          (linea) => linea['level'] === NIVEL_WARN && JSON.stringify(linea).includes(esc.e.A.id),
        ),
      ).toEqual([]);
    });
  });

  describe('criterio 20: solo lectura', () => {
    /** Cada forma de la petición pública: con logo (200, 304, HEAD), sin logo (404), y con la academia suspendida (403). */
    const CASOS: [string, () => Promise<void>, (logoVersion: string) => Promise<{ status: number }>, number][] = [
      ['200', async () => void (await sembrarLogo(ctx.raiz, esc.e.A.id)), () => pedir(direccionA), 200],
      [
        '304',
        async () => void (await sembrarLogo(ctx.raiz, esc.e.A.id)),
        (version) => pedir(direccionA, { headers: { 'if-none-match': `"${version}"` } }),
        304,
      ],
      ['HEAD', async () => void (await sembrarLogo(ctx.raiz, esc.e.A.id)), () => pedir(direccionA, {}, 'HEAD'), 200],
      ['404 sin logo', () => Promise.resolve(), () => pedir(direccionA), 404],
      [
        '403 suspendida',
        async () => {
          await sembrarLogo(ctx.raiz, esc.e.A.id);
          await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
        },
        () => pedir(direccionA),
        403,
      ],
    ];

    async function versionDe(): Promise<string> {
      const fila = JSON.parse(await instantaneaDeLogo(esc.e.A.id)) as { version?: string } | null;
      return fila?.version ?? '';
    }

    it.each(CASOS)(
      '%s: la petición no escribe ninguna sentencia (ni INSERT, ni UPDATE, ni DELETE) ni deja auditoría, ni cambia tablas ni archivos',
      async (_nombre, preparar, enviar, estado) => {
        await preparar();
        const version = await versionDe();
        const tablasAntes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
        const auditoriaAntes = [await leerAuditoriaDeAcademia(esc.e.A.id), await leerAuditoriaDeAcademia(esc.e.B.id)];
        const archivosAntes = archivosBajo(ctx.raiz);

        const { resultado, sentencias } = await grabarSentencias(() => enviar(version));

        expect(resultado.status).toBe(estado);
        expect(sentencias.filter((sentencia) => ESCRITURAS.test(sentencia))).toEqual([]);
        expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(tablasAntes);
        expect([await leerAuditoriaDeAcademia(esc.e.A.id), await leerAuditoriaDeAcademia(esc.e.B.id)]).toEqual(
          auditoriaAntes,
        );
        expect(archivosBajo(ctx.raiz)).toEqual(archivosAntes);
      },
    );

    it('la lectura de la fila es una sola transacción corta de la academia (BEGIN, contexto de la academia, SELECT y COMMIT), sin FOR UPDATE, FOR SHARE ni bloqueos consultivos', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id);
      await pedir(direccionA);

      const { resultado, transacciones } = await grabarSentencias(() => pedir(direccionA));

      expect(resultado.status).toBe(200);
      const conLaTabla = transacciones.filter((transaccion) =>
        transaccion.some((sentencia) => /\blogos_academia\b/i.test(sentencia)),
      );
      expect(conLaTabla, 'las lecturas de logos_academia ocurren en una sola transacción').toHaveLength(1);
      const unica = conLaTabla[0] as string[];
      expect(unica[0]).toMatch(/^begin\b/i);
      expect(unica.at(-1)).toMatch(/^commit\b/i);
      expect(
        unica.some((sentencia) => /app\.academia_id/i.test(sentencia)),
        'fija la academia en la transacción',
      ).toBe(true);
      expect(
        unica
          .filter((sentencia) => /\blogos_academia\b/i.test(sentencia))
          .every((sentencia) => /^select\b/i.test(sentencia)),
      ).toBe(true);
      expect(transacciones.flat().filter((sentencia) => BLOQUEOS.test(sentencia))).toEqual([]);
    });

    it('el archivo se lee después de cerrar la transacción: cuando llega la lectura al almacén la API no tiene ninguna transacción abierta', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id);

      for (let i = 0; i < 5; i++) expect((await pedir(direccionA)).status).toBe(200);

      expect(ctx.almacenDeLogo.operaciones('leer')).toHaveLength(5);
      expect(ctx.almacenDeLogo.transaccionesEnLecturas).toEqual([0, 0, 0, 0, 0]);
    });

    it('una transacción de otra conexión que retiene la fila (FOR UPDATE y UPDATE sin confirmar) no hace esperar a la lectura pública', async () => {
      const png = await pngSolido(130, 130);
      await sembrarLogo(ctx.raiz, esc.e.A.id, { png });

      const resultado = await conClienteComo('propietario', async (cliente) => {
        await cliente.query('BEGIN');
        try {
          await cliente.query("SELECT set_config('app.academia_id', $1, true)", [esc.e.A.id]);
          await cliente.query('SELECT * FROM logos_academia WHERE academia_id = $1::uuid FOR UPDATE', [esc.e.A.id]);
          await cliente.query('UPDATE logos_academia SET actualizado_en = now() WHERE academia_id = $1::uuid', [
            esc.e.A.id,
          ]);
          return await Promise.all([
            pedir(direccionA, { plazoMs: 5000 }),
            pedir(direccionA, { plazoMs: 5000 }, 'HEAD'),
          ]);
        } finally {
          await cliente.query('ROLLBACK').catch(() => undefined);
        }
      });

      expect(resultado[0].status).toBe(200);
      expect(resultado[0].cuerpo.equals(png)).toBe(true);
      expect(resultado[1].status).toBe(200);
    });

    it('no deja una línea por petición en el registro técnico: ninguna línea nombra la dirección del logo con ningún resultado, y otra dirección pública sí deja la suya (control)', async () => {
      const logo = await sembrarLogo(ctx.raiz, esc.e.A.id);

      await pedir(direccionA);
      await pedir(direccionA, { headers: { 'if-none-match': `"${logo.version}"` } });
      await pedir(direccionA, {}, 'HEAD');
      await pedir(rutaLogoPublico('academia-b'));
      await pedir(rutaLogoPublico('no-existe'));
      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      await pedir(rutaLogoPublico('academia-b'));
      await pedir('/api/a/academia-a');
      await esperarHasta(() => lineas.some((linea) => linea.includes('"/api/a/academia-a"')));

      expect(lineas.filter((linea) => /\/logo\b/i.test(linea))).toEqual([]);
      expect(
        lineas.some((linea) => linea.includes('"/api/a/academia-a"')),
        'control: la lectura de otra dirección pública sí deja su línea',
      ).toBe(true);
    });

    it('queda el estado intacto después de muchas lecturas seguidas: la fila, los archivos y la auditoría de las dos academias no cambian', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id);
      await sembrarLogo(ctx.raiz, esc.e.B.id);
      const filaA = await instantaneaDeLogo(esc.e.A.id);
      const filaB = await instantaneaDeLogo(esc.e.B.id);
      const archivosA = archivosDeAcademia(ctx.raiz, esc.e.A.id);

      for (let i = 0; i < 20; i++) {
        await pedir(direccionA);
        await pedir(rutaLogoPublico('academia-b'), {}, 'HEAD');
      }

      expect(await instantaneaDeLogo(esc.e.A.id)).toBe(filaA);
      expect(await instantaneaDeLogo(esc.e.B.id)).toBe(filaB);
      expect(archivosDeAcademia(ctx.raiz, esc.e.A.id)).toEqual(archivosA);
      expect(await leerAuditoriaDeAcademia(esc.e.A.id)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
    });
  });
});
