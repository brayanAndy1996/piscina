import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  borrarClave,
  cuerpoConsentimiento,
  type FotoSembrada,
  rutaArchivo,
  rutaBorrar,
  rutaConsentimiento,
  rutaMiArchivo,
  rutaMiMiniatura,
  rutaMiniatura,
  rutaRechazarFoto,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { type Escenario041b, escenario041b, fotoDeE1 } from '../../utilidades/fotos-041b';
import { type AlmacenArchivosPrueba } from '../../utilidades/inscripciones-005b';

// Pruebas de la implementación (no protegidas) del criterio 38 de la 041b (ataque, ronda 1, F-1): el archivo se lee fuera de la transacción que decidió quién lo ve; si entre las dos la foto se rechaza, se borra o se
// revoca el consentimiento y su archivo ya no está, la respuesta es el 404 idéntico y no un 500. Si la sesión la sigue viendo y el archivo falta, sigue siendo 500.

/** Un almacén que, justo antes de la siguiente lectura, ejecuta `antesDeLeer` (una sola vez): lo que ocurre entre la decisión en la base y la lectura. */
class AlmacenConCarrera implements AlmacenArchivosPrueba {
  antesDeLeer: (() => Promise<void>) | undefined;

  constructor(private readonly real: AlmacenArchivosPrueba) {}

  guardar(academiaId: string, clave: string, contenido: Buffer, tipo: 'image/jpeg' | 'image/png'): Promise<void> {
    return this.real.guardar(academiaId, clave, contenido, tipo);
  }

  async leer(academiaId: string, clave: string): Promise<Buffer> {
    const carrera = this.antesDeLeer;
    this.antesDeLeer = undefined;
    if (carrera) await carrera();
    return this.real.leer(academiaId, clave);
  }

  borrar(academiaId: string, clave: string): Promise<void> {
    return this.real.borrar(academiaId, clave);
  }
}

type Quien = 'autor' | 'secretaria' | 'alumno';

describe('la foto desaparece entre la decisión y la lectura del almacén', () => {
  let ctx: AppCarnet;
  let almacen: AlmacenConCarrera;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      envolverAlmacen: (real) => {
        almacen = new AlmacenConCarrera(real);
        return almacen;
      },
    });
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    almacen.antesDeLeer = undefined;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cookieDe = (quien: Quien) =>
    ({ autor: e.sesiones.e1, secretaria: e.sesiones.secretaria, alumno: e.x.cookie })[quien];
  const rutasDe = (quien: Quien) =>
    quien === 'alumno' ? [rutaMiArchivo, rutaMiMiniatura] : [rutaArchivo, rutaMiniatura];
  const pedir = (ruta: string, quien: Quien) => ctx.http.get(ruta, { cookie: cookieDe(quien) });

  async function hecho(peticion: ReturnType<typeof pedirCrudo>, estado: number): Promise<void> {
    const respuesta = await peticion;
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(estado);
  }
  const rechazar = (foto: FotoSembrada) =>
    hecho(
      pedirCrudo(ctx.app, 'POST', rutaRechazarFoto(foto.id), {
        cookie: e.sesiones.admin,
        cuerpo: { motivo: 'La foto sale movida' },
      }),
      200,
    );
  const borrar = (foto: FotoSembrada) =>
    hecho(pedirCrudo(ctx.app, 'DELETE', rutaBorrar(foto.id), { cookie: e.sesiones.admin }), 204);
  const revocar = () =>
    hecho(
      pedirCrudo(ctx.app, 'POST', rutaConsentimiento(e.x.alumnoId), {
        cookie: e.sesiones.secretaria,
        cuerpo: cuerpoConsentimiento(false),
      }),
      201,
    );

  const casos = [
    ['autor', 'PENDIENTE', 'la rechazan', rechazar],
    ['autor', 'PENDIENTE', 'la borran', borrar],
    ['autor', 'VISIBLE', 'revocan el consentimiento', revocar],
    ['secretaria', 'PENDIENTE', 'la rechazan', rechazar],
    ['alumno', 'VISIBLE', 'la borran', borrar],
    ['alumno', 'VISIBLE', 'revocan el consentimiento', revocar],
  ] as const;

  it.each(casos)(
    '%s pide una %s y mientras tanto %s: el archivo y la miniatura son el 404 idéntico',
    async (quien, estado, _queOcurre, ocurre) => {
      for (const ruta of rutasDe(quien)) {
        // Cada vuelta con su foto y con el consentimiento vigente otra vez.
        await pedirCrudo(ctx.app, 'POST', rutaConsentimiento(e.x.alumnoId), {
          cookie: e.sesiones.secretaria,
          cuerpo: cuerpoConsentimiento(true),
        });
        const foto = await fotoDeE1(ctx, e, estado);
        const referencia = await pedir(ruta(randomUUID()), quien);
        let ocurrio = false;
        almacen.antesDeLeer = async () => {
          await ocurre(foto);
          ocurrio = true;
        };

        const respuesta = await pedir(ruta(foto.id), quien);

        expect(ocurrio, 'control: ocurrió entre la decisión y la lectura').toBe(true);
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([404, 'NO_ENCONTRADO']);
        expect(respuesta.texto).toBe(referencia.texto);
      }
    },
  );

  it.each(['autor', 'alumno'] as const)(
    'si %s la sigue viendo y su archivo falta, el archivo y la miniatura siguen siendo 500 ERROR_INTERNO',
    async (quien) => {
      const foto = await fotoDeE1(ctx, e, 'VISIBLE');
      borrarClave(ctx.raiz, foto.archivoClave);
      borrarClave(ctx.raiz, foto.miniaturaClave);

      for (const ruta of rutasDe(quien)) {
        const respuesta = await pedir(ruta(foto.id), quien);
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
      }
    },
  );
});
