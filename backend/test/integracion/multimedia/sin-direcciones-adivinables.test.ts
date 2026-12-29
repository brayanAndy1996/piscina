// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 38 y 46; D-43 y P-4): la lista del personal y del entrenador suma `estado` y `motivoRechazo` (la galería no), y se suman fotos `PENDIENTE` y `RECHAZADA` y la sesión de la secretaria. No se quitó ninguna comprobación.)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDeMultimedia,
  CLAVES_DE_MULTIMEDIA,
  CLAVES_DE_MULTIMEDIA_DEL_PERSONAL,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  galeriaDe,
  leerClave,
  listaDe,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaBorrar,
  rutaLista,
  rutaMiArchivo,
  rutaMiniatura,
  sembrarFoto,
  subirYAceptar,
} from '../../utilidades/escenario-multimedia';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 6 (crítico, RN-19: «no hay galerías públicas»; HU-22; criterio 36 de 005): sin direcciones adivinables ni recorribles. Los archivos solo se sirven por las cuatro rutas de archivo del criterio 3, con sesión; no hay direcciones públicas, firmadas ni temporales. `archivo_clave`, `miniatura_clave` y cualquier ruta del almacén nunca aparecen en una
// respuesta, una cabecera ni el registro técnico. La clave del almacén lleva un UUID aleatorio propio, distinto del `id` de la fila (DT-6). El `id` lo genera el servidor (UUID v4). `GET /api/almacenamiento/{clave}`, `GET /almacenamiento/{clave}` y `GET /{clave}` con la clave real de una foto responden 404 sin sus bytes.
// Lecturas estrictas elegidas: la clave guardada tiene la forma `academias/{academia}/alumnos/{alumno}/multimedia/foto-{uuid v4}.jpg` y `miniatura-{mismo uuid}.jpg` (plan, DT-6), con el mismo UUID para las dos y distinto del `id`; «no aparece» es que ni la clave completa, ni su carpeta `/multimedia/`, ni el UUID de la clave, ni `academias/` salen en ninguna respuesta (cuerpo
// o cabeceras) ni en el registro técnico en `trace`; sin la sesión, las rutas de archivo responden 401 y nunca los bytes; el archivo guardado de la subida de la prueba es el que sirve la ruta (no hay otra copia).

const V4 = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const UUID_V4 = new RegExp(`^${V4}$`);

describe('sin direcciones adivinables ni recorribles (criterio 6)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'DireccionesZq' });
    await exigirFuncionalidadDe014(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  it('la clave de la foto subida lleva su academia y su alumno, un UUID v4 aleatorio propio (el mismo en la foto y la miniatura) distinto del id, y el id es un UUID v4 del servidor', async () => {
    const primera = await subirYAceptar(ctx, alumno.alumnoId, sesiones.e1);
    const segunda = await subirYAceptar(ctx, alumno.alumnoId, sesiones.e1);

    const filas = await multimediaDe(A(), alumno.alumnoId);
    expect(filas).toHaveLength(2);
    for (const fila of filas) {
      const carpeta = `academias/${A()}/alumnos/${alumno.alumnoId}/multimedia`;
      const foto = new RegExp(`^${carpeta}/foto-(${V4})\\.jpg$`).exec(fila.archivo_clave);
      const miniatura = new RegExp(`^${carpeta}/miniatura-(${V4})\\.jpg$`).exec(fila.miniatura_clave);
      expect(foto, `archivo_clave: ${fila.archivo_clave}`).not.toBeNull();
      expect(miniatura, `miniatura_clave: ${fila.miniatura_clave}`).not.toBeNull();
      expect(foto?.[1], 'la foto y la miniatura comparten el UUID aleatorio').toBe(miniatura?.[1]);
      expect(foto?.[1], 'el UUID de la clave no es el id de la fila (DT-6)').not.toBe(fila.id);
      expect(fila.id).toMatch(UUID_V4);
    }
    expect([primera.id, segunda.id].sort()).toEqual(filas.map((fila) => fila.id).sort());
    expect(
      new Set(filas.flatMap((fila) => [fila.archivo_clave, fila.miniatura_clave])).size,
      'cuatro claves distintas',
    ).toBe(4);
    expect(archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId).sort()).toEqual(
      filas.flatMap((fila) => [fila.archivo_clave, fila.miniatura_clave]).sort(),
    );
  });

  it('ninguna respuesta (cuerpo ni cabeceras) ni línea del registro técnico lleva las claves del almacén, su carpeta, el UUID de la clave o academias/, en la subida, las listas, los archivos, el borrado y los errores', async () => {
    const subida = await subirYAceptar(ctx, alumno.alumnoId, sesiones.e1);
    const otra = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.e.adminA.id });
    const fila = (await multimediaDe(A(), alumno.alumnoId)).find((f) => f.id === subida.id)!;
    await exigirModeloDe041b();
    const de = (estado: 'PENDIENTE' | 'RECHAZADA') =>
      sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id, estado });
    const pendiente = await de('PENDIENTE');
    const rechazada = await de('RECHAZADA');
    const prohibidos = [
      fila.archivo_clave,
      fila.miniatura_clave,
      otra.archivoClave,
      otra.miniaturaClave,
      /foto-([0-9a-f-]{36})\.jpg$/.exec(fila.archivo_clave)![1]!,
      /foto-([0-9a-f-]{36})\.jpg$/.exec(otra.archivoClave)![1]!,
      '/multimedia/',
      'academias/',
      'archivo_clave',
      'miniatura_clave',
      'archivoClave',
      'miniaturaClave',
    ];
    const respuestas = [
      await pedirCrudo(ctx.app, 'GET', rutaLista(alumno.alumnoId), { cookie: sesiones.admin }),
      await pedirCrudo(ctx.app, 'GET', rutaLista(alumno.alumnoId), { cookie: sesiones.e1 }),
      await pedirCrudo(ctx.app, 'GET', RUTA_MI_GALERIA, { cookie: alumno.cookie }),
      await pedirCrudo(ctx.app, 'GET', rutaArchivo(subida.id), { cookie: sesiones.e1 }),
      await pedirCrudo(ctx.app, 'GET', rutaMiniatura(otra.id), { cookie: sesiones.admin }),
      await pedirCrudo(ctx.app, 'GET', rutaMiArchivo(otra.id), { cookie: alumno.cookie }),
      await pedirCrudo(ctx.app, 'GET', rutaArchivo('no-es-un-uuid'), { cookie: sesiones.admin }),
      await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(subida.id), { cookie: sesiones.e1 }),
      await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(subida.id), { cookie: sesiones.e1 }),
      await pedirCrudo(ctx.app, 'GET', rutaLista(alumno.alumnoId), { cookie: sesiones.secretaria }),
      await pedirCrudo(ctx.app, 'GET', rutaArchivo(pendiente.id), { cookie: sesiones.secretaria }),
      await pedirCrudo(ctx.app, 'GET', rutaArchivo(rechazada.id), { cookie: sesiones.e1 }),
      await pedirCrudo(ctx.app, 'GET', rutaMiArchivo(pendiente.id), { cookie: alumno.cookie }),
    ];
    expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200, 404, 204, 404, 200, 200, 404, 404]);
    prohibidos.push(pendiente.archivoClave, pendiente.miniaturaClave, rechazada.archivoClave, rechazada.miniaturaClave);

    for (const [indice, respuesta] of respuestas.entries()) {
      const todo = `${respuesta.texto}\n${JSON.stringify(respuesta.headers)}`;
      for (const prohibido of prohibidos) {
        // Los bytes de una imagen no se comparan como texto: solo se busca en lo que es texto.
        if (respuesta.headers['content-type']?.toString().startsWith('image/')) {
          expect(JSON.stringify(respuesta.headers), `respuesta ${indice}: cabeceras con «${prohibido}»`).not.toContain(
            prohibido,
          );
        } else {
          expect(todo, `respuesta ${indice} lleva «${prohibido}»`).not.toContain(prohibido);
        }
      }
    }
    const registro = lineas.join('\n');
    for (const prohibido of prohibidos
      .slice(0, 6)
      .concat(prohibidos.slice(-4), ['/multimedia/foto-', '/multimedia/miniatura-'])) {
      expect(registro, `el registro técnico lleva «${prohibido}»`).not.toContain(prohibido);
    }
    expect(lineasJson(lineas).length, 'hubo líneas de registro que revisar').toBeGreaterThan(0);
  });

  it('ni la lista ni la galería traen ningún campo que se parezca a una dirección: solo los campos del esquema (la lista, además, estado y motivoRechazo; la galería, no)', async () => {
    await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
    await exigirModeloDe041b();
    for (const estado of ['PENDIENTE', 'RECHAZADA'] as const) {
      await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id, estado });
    }

    const lista = listaDe(await pedirCrudo(ctx.app, 'GET', rutaLista(alumno.alumnoId), { cookie: sesiones.e1 }));
    const galeria = galeriaDe(await pedirCrudo(ctx.app, 'GET', RUTA_MI_GALERIA, { cookie: alumno.cookie }));

    expect(lista.multimedia).toHaveLength(3);
    expect(galeria.multimedia).toHaveLength(1);
    for (const foto of lista.multimedia) {
      expect(Object.keys(foto).sort()).toEqual(CLAVES_DE_MULTIMEDIA_DEL_PERSONAL);
    }
    for (const foto of galeria.multimedia) {
      expect(Object.keys(foto).sort()).toEqual(CLAVES_DE_MULTIMEDIA);
    }
    for (const foto of [...lista.multimedia, ...galeria.multimedia]) {
      expect(JSON.stringify(foto)).not.toMatch(/https?:|\.jpg|\/api\/|url/i);
    }
  });

  it('GET /api/almacenamiento/{clave}, GET /almacenamiento/{clave} y GET /{clave} con la clave real de una foto responden 404 sin sus bytes, con la sesión del administrador o sin ella', async () => {
    const foto = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
    const bytes = leerClave(ctx.raiz, foto.archivoClave);
    const rutas = [
      { ruta: `/api/almacenamiento/${foto.archivoClave}`, sinSesion: [401, 404] },
      { ruta: `/almacenamiento/${foto.archivoClave}`, sinSesion: [404] },
      { ruta: `/${foto.archivoClave}`, sinSesion: [404] },
      { ruta: `/api/${foto.archivoClave}`, sinSesion: [401, 404] },
      { ruta: `/api/almacenamiento/${foto.miniaturaClave}`, sinSesion: [401, 404] },
      { ruta: `/api/almacenamiento/${encodeURIComponent(foto.archivoClave)}`, sinSesion: [401, 404] },
      { ruta: `/api/multimedia/${foto.archivoClave}`, sinSesion: [401, 404] },
    ];

    for (const { ruta, sinSesion } of rutas) {
      const anonimo = await pedirCrudo(ctx.app, 'GET', ruta);
      const conSesion = await pedirCrudo(ctx.app, 'GET', ruta, { cookie: sesiones.admin });

      expect(sinSesion, `${ruta} sin sesión respondió ${anonimo.status}`).toContain(anonimo.status);
      expect(conSesion.status, `${ruta} con sesión: ${conSesion.texto.slice(0, 80)}`).toBe(404);
      for (const respuesta of [anonimo, conSesion]) {
        expect(respuesta.texto, `${ruta} devolvió el contenido`).not.toContain('JFIF');
        expect(respuesta.headers['content-type'] ?? '').not.toMatch(/^image\//);
        expect(Buffer.from(respuesta.texto, 'latin1').includes(bytes.subarray(0, 64))).toBe(false);
      }
    }
  });

  it('sin sesión (o con una cookie rota) ninguna ruta de archivo sirve los bytes: 401 NO_AUTENTICADO', async () => {
    const foto = await sembrarFoto(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });

    await exigirModeloDe041b();
    const pendiente = await sembrarFoto(ctx, {
      academiaId: A(),
      alumnoId: alumno.alumnoId,
      subidoPor: esc.E1.id,
      estado: 'PENDIENTE',
    });

    for (const ruta of [
      rutaArchivo(foto.id),
      rutaMiniatura(foto.id),
      rutaMiArchivo(foto.id),
      rutaArchivo(pendiente.id),
    ]) {
      for (const cookie of [undefined, 'aq_sesion=no-es-un-token']) {
        const respuesta = await pedirCrudo(ctx.app, 'GET', ruta, { cookie });

        expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([401, 'NO_AUTENTICADO']);
        expect(respuesta.headers['content-type'] ?? '').not.toMatch(/^image\//);
      }
    }
  });
});
