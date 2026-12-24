// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 37 y 38; D-43 y P-4): la secretaria también recibe el archivo; la foto `PENDIENTE` se sirve a su autor y a recepción y no al alumno; la aprobada de otro autor deja de ser 404 para el entrenador y la reemplazan la pendiente de otro y la `RECHAZADA`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, transaccionesAbiertasDeLaApp } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  existeClave,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  type FotoSembrada,
  fotoPorId,
  prepararEscenarioDeMultimedia,
  rutaArchivo,
  rutaBorrar,
  rutaMiArchivo,
  rutaMiMiniatura,
  rutaMiniatura,
  sembrarFoto,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  type AlmacenArchivosPrueba,
  ErrorDeAlmacenDePrueba,
  lineasJson,
  TEXTO_DE_RUTA_EN_EL_ERROR,
} from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Criterio 19 (crítico, RN-19): servir el archivo. Las rutas `.../archivo` y `.../miniatura` responden 200 con los bytes guardados de la foto o de la miniatura, `Content-Type: image/jpeg`, `Content-Length`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline` y `Cross-Origin-Resource-Policy: same-origin` (como `GET /api/pagos/{id}/comprobante` de 007b).
// La comprobación del criterio 4 corre en una transacción corta; el archivo se lee después, fuera de ella, con la academia de la sesión. Si el almacén falla, 500 `ERROR_INTERNO` sin la clave ni la ruta, con un `error` en el registro solo con la academia y el tipo del error. Una foto borrada responde 404 desde la petición siguiente al borrado, aunque su archivo todavía no se haya borrado del almacén.
// Lecturas estrictas elegidas: las cabeceras se comprueban en las cuatro rutas de archivo (administrador, entrenador y alumno; foto y miniatura) y los bytes son exactamente los que había en el almacén; «fuera de la transacción» es que, cuando el almacén recibe la lectura, la API no tiene ninguna transacción abierta (como el criterio 22 de 008) y que la lectura lleva la academia de la sesión; «sin la clave ni la ruta» es que ni la
// respuesta ni el registro técnico llevan el texto del error del almacén, las claves, `academias/` ni el id de la foto; el registro tiene al menos una línea de error con la academia (`academiaId`) y un `error` que solo trae `tipo`; «borrada, aunque su archivo todavía no se haya borrado» se prueba con un almacén cuyo borrado falla: el `DELETE` responde 204, el archivo sigue en el almacén y las dos rutas ya responden 404.

/** Un `AlmacenArchivos` que envuelve a otro: anota cada lectura con las transacciones abiertas de la API y falla al leer o al borrar cuando la prueba lo pide. */
class AlmacenDePrueba implements AlmacenArchivosPrueba {
  fallarLeer = false;
  fallarBorrar = false;
  readonly lecturas: { academiaId: string; clave: string; transaccionesAbiertas: number }[] = [];

  constructor(private readonly real: AlmacenArchivosPrueba) {}

  guardar(academiaId: string, clave: string, contenido: Buffer, tipo: 'image/jpeg' | 'image/png'): Promise<void> {
    return this.real.guardar(academiaId, clave, contenido, tipo);
  }

  async leer(academiaId: string, clave: string): Promise<Buffer> {
    this.lecturas.push({ academiaId, clave, transaccionesAbiertas: await transaccionesAbiertasDeLaApp() });
    if (this.fallarLeer) throw new ErrorDeAlmacenDePrueba(`No se pudo leer ${TEXTO_DE_RUTA_EN_EL_ERROR}/${clave}`);
    return this.real.leer(academiaId, clave);
  }

  async borrar(academiaId: string, clave: string): Promise<void> {
    if (this.fallarBorrar) throw new ErrorDeAlmacenDePrueba(`No se pudo borrar ${TEXTO_DE_RUTA_EN_EL_ERROR}/${clave}`);
    await this.real.borrar(academiaId, clave);
  }
}

describe('servir el archivo (criterio 19)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let almacen: AlmacenDePrueba;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let foto: FotoSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      nivelRegistro: 'trace',
      destinoRegistro: destino,
      envolverAlmacen: (real) => {
        almacen = new AlmacenDePrueba(real);
        return almacen;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'ServirZq' });
    await exigirFuncionalidadDe014(ctx);
    foto = await sembrarFoto(ctx, { academiaId: esc.e.A.id, alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
    almacen.fallarLeer = false;
    almacen.fallarBorrar = false;
    almacen.lecturas.length = 0;
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  describe('lo que responde', () => {
    it.each([
      ['el administrador', 'admin', (id: string) => rutaArchivo(id), 'bytes'],
      ['el administrador', 'admin', (id: string) => rutaMiniatura(id), 'bytesMiniatura'],
      ['la secretaria', 'secretaria', (id: string) => rutaArchivo(id), 'bytes'],
      ['la secretaria', 'secretaria', (id: string) => rutaMiniatura(id), 'bytesMiniatura'],
      ['E1, que la subió,', 'e1', (id: string) => rutaArchivo(id), 'bytes'],
      ['E1, que la subió,', 'e1', (id: string) => rutaMiniatura(id), 'bytesMiniatura'],
      ['el alumno', 'alumno', (id: string) => rutaMiArchivo(id), 'bytes'],
      ['el alumno', 'alumno', (id: string) => rutaMiMiniatura(id), 'bytesMiniatura'],
    ] as const)(
      '%s recibe 200 con los bytes guardados y las cabeceras del criterio 19 (%#)',
      async (_nombre, quien, ruta, cual) => {
        const cookie = quien === 'alumno' ? alumno.cookie : sesiones[quien];

        const respuesta = await ctx.http.get(ruta(foto.id), { cookie });

        expect(respuesta.status, respuesta.texto.slice(0, 120)).toBe(200);
        expect(respuesta.cuerpo.equals(foto[cual]), 'los bytes guardados').toBe(true);
        expect(respuesta.headers.get('content-type')).toBe('image/jpeg');
        expect(respuesta.headers.get('content-length')).toBe(String(foto[cual].length));
        expect(respuesta.headers.get('cache-control')).toBe('no-store');
        expect(respuesta.headers.get('x-content-type-options')).toBe('nosniff');
        expect(respuesta.headers.get('content-disposition')).toMatch(/^inline\b/);
        expect(respuesta.headers.get('cross-origin-resource-policy')).toBe('same-origin');
        expect([...respuesta.cuerpo.subarray(0, 3)], 'es un JPEG').toEqual([0xff, 0xd8, 0xff]);
      },
    );

    it('la foto y la miniatura son archivos distintos: cada ruta sirve el suyo', async () => {
      const grande = await ctx.http.get(rutaArchivo(foto.id), { cookie: sesiones.admin });
      const chica = await ctx.http.get(rutaMiniatura(foto.id), { cookie: sesiones.admin });

      expect(grande.cuerpo.equals(chica.cuerpo)).toBe(false);
      expect(grande.cuerpo.length).not.toBe(chica.cuerpo.length);
    });
  });

  describe('041b, criterios 38 y 39: las fotos con aprobación', () => {
    beforeEach(exigirModeloDe041b);

    const pendienteDe = (subidoPor: string) =>
      sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor, estado: 'PENDIENTE' });

    it('una PENDIENTE se sirve, con las mismas cabeceras, al administrador, a la secretaria y a su autor; el alumno recibe 404 aunque tenga el id', async () => {
      const pendiente = await pendienteDe(esc.E1.id);

      for (const cookie of [sesiones.admin, sesiones.secretaria, sesiones.e1]) {
        for (const [ruta, bytes] of [
          [rutaArchivo(pendiente.id), pendiente.bytes],
          [rutaMiniatura(pendiente.id), pendiente.bytesMiniatura],
        ] as const) {
          const respuesta = await ctx.http.get(ruta, { cookie });
          expect(respuesta.status, respuesta.texto.slice(0, 120)).toBe(200);
          expect(respuesta.cuerpo.equals(bytes)).toBe(true);
          expect(respuesta.headers.get('cache-control')).toBe('no-store');
          expect(respuesta.headers.get('cross-origin-resource-policy')).toBe('same-origin');
        }
      }
      for (const ruta of [rutaMiArchivo(pendiente.id), rutaMiMiniatura(pendiente.id)]) {
        const respuesta = await ctx.http.get(ruta, { cookie: alumno.cookie });
        expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([404, 'NO_ENCONTRADO']);
      }
    });

    it('la aprobada de otro autor se sirve a E1', async () => {
      const deE2 = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E2.id });

      const respuesta = await ctx.http.get(rutaArchivo(deE2.id), { cookie: sesiones.e1 });

      expect(respuesta.status, respuesta.texto.slice(0, 120)).toBe(200);
      expect(respuesta.cuerpo.equals(deE2.bytes)).toBe(true);
    });
  });

  describe('la lectura del almacén', () => {
    it('se hace fuera de la transacción de la comprobación y con la academia de la sesión: cuando el almacén recibe la lectura, la API no tiene ninguna transacción abierta', async () => {
      for (const [ruta, cookie] of [
        [rutaArchivo(foto.id), sesiones.admin],
        [rutaMiniatura(foto.id), sesiones.e1],
        [rutaMiArchivo(foto.id), alumno.cookie],
        [rutaMiMiniatura(foto.id), alumno.cookie],
      ] as const) {
        const respuesta = await ctx.http.get(ruta, { cookie });
        expect(respuesta.status, ruta).toBe(200);
      }

      expect(almacen.lecturas).toHaveLength(4);
      for (const lectura of almacen.lecturas) {
        expect(lectura.transaccionesAbiertas, `la lectura de ${lectura.clave} corrió con una transacción abierta`).toBe(
          0,
        );
        expect(lectura.academiaId).toBe(A());
      }
      expect(almacen.lecturas.map((lectura) => lectura.clave).sort()).toEqual(
        [foto.archivoClave, foto.miniaturaClave, foto.archivoClave, foto.miniaturaClave].sort(),
      );
    });

    it('un id que no se puede ver no llega al almacén: ninguna lectura', async () => {
      await exigirModeloDe041b();
      const sembrar = (subidoPor: string, estado: 'PENDIENTE' | 'RECHAZADA' | 'ELIMINADA') =>
        sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor, estado });
      const pendienteAjena = await sembrar(esc.E2.id, 'PENDIENTE');
      const rechazada = await sembrar(esc.E1.id, 'RECHAZADA');
      const eliminada = await sembrar(esc.E1.id, 'ELIMINADA');
      almacen.lecturas.length = 0;

      for (const id of [pendienteAjena.id, rechazada.id, eliminada.id]) {
        const respuesta = await ctx.http.get(rutaArchivo(id), { cookie: sesiones.e1 });
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
      }
      for (const cookie of [sesiones.admin, sesiones.secretaria]) {
        const respuesta = await ctx.http.get(rutaArchivo(rechazada.id), { cookie });
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
      }

      expect(almacen.lecturas).toEqual([]);
    });
  });

  describe('si el almacén falla', () => {
    it.each([
      ['el archivo', (id: string) => rutaArchivo(id), 'sesiones'],
      ['la miniatura', (id: string) => rutaMiniatura(id), 'sesiones'],
      ['el archivo del panel del alumno', (id: string) => rutaMiArchivo(id), 'alumno'],
    ] as const)(
      '%s responde 500 ERROR_INTERNO sin la clave ni la ruta, y el registro técnico trae solo la academia y el tipo del error',
      async (_nombre, ruta, quien) => {
        almacen.fallarLeer = true;

        const respuesta = await ctx.http.get(ruta(foto.id), {
          cookie: quien === 'alumno' ? alumno.cookie : sesiones.admin,
        });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
        const visto = `${respuesta.texto}\n${JSON.stringify(Object.fromEntries(respuesta.headers.entries()))}`;
        const registro = lineas.join('\n');
        for (const prohibido of [
          TEXTO_DE_RUTA_EN_EL_ERROR,
          foto.archivoClave,
          foto.miniaturaClave,
          'academias/',
          foto.id,
        ]) {
          expect(visto, `la respuesta lleva «${prohibido}»`).not.toContain(prohibido);
          if (prohibido !== foto.id) expect(registro, `el registro lleva «${prohibido}»`).not.toContain(prohibido);
        }
        const errores = lineasJson(lineas).filter(
          (linea) => typeof linea['level'] === 'number' && linea['level'] >= 50,
        );
        expect(errores.length, 'el fallo del almacén se registra como error').toBeGreaterThanOrEqual(1);
        const delAlmacen = errores.find((linea) => linea['academiaId'] === A());
        expect(delAlmacen, 'un error con la academia').toBeDefined();
        expect(Object.keys((delAlmacen?.['error'] as Record<string, unknown>) ?? {}), 'solo el tipo del error').toEqual(
          ['tipo'],
        );
        expect(registro).not.toContain('ServirZq');
        expect(registro).not.toContain(alumno.dni);
      },
    );

    it('un fallo del almacén no cambia nada en la base ni en los archivos', async () => {
      almacen.fallarLeer = true;
      const antes = [await fotoPorId(A(), foto.id), archivosDeMultimedia(ctx.raiz, A())] as const;

      await ctx.http.get(rutaArchivo(foto.id), { cookie: sesiones.admin });

      expect([await fotoPorId(A(), foto.id), archivosDeMultimedia(ctx.raiz, A())]).toEqual(antes);
    });
  });

  describe('una foto borrada', () => {
    it('responde 404 desde la petición siguiente al borrado, aunque su archivo todavía no se haya borrado del almacén', async () => {
      almacen.fallarBorrar = true;

      const borrado = await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(foto.id), { cookie: sesiones.e1 });

      expect(borrado.status, borrado.texto.slice(0, 200)).toBe(204);
      expect(existeClave(ctx.raiz, foto.archivoClave), 'el archivo sigue en el almacén (el borrado falló)').toBe(true);
      expect((await fotoPorId(A(), foto.id))?.archivos_borrados_en, 'queda para la tarea').toBeNull();
      almacen.lecturas.length = 0;
      for (const [ruta, cookie] of [
        [rutaArchivo(foto.id), sesiones.e1],
        [rutaMiniatura(foto.id), sesiones.admin],
        [rutaMiArchivo(foto.id), alumno.cookie],
        [rutaMiMiniatura(foto.id), alumno.cookie],
      ] as const) {
        const respuesta = await ctx.http.get(ruta, { cookie });
        expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([404, 'NO_ENCONTRADO']);
        expect(respuesta.cuerpo.equals(foto.bytes), 'no sirve los bytes que aún están en el almacén').toBe(false);
      }
      expect(almacen.lecturas, 'no se lee el almacén para una foto borrada').toEqual([]);
    });
  });
});
