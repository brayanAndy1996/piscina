// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 38, 39 y 44; D-43 y P-4): la foto aprobada de otro autor y la de un alumno de otra clase dejan de ser 404 para el entrenador (siguen siéndolo al borrar); los reemplazan la pendiente de otro, la rechazada y el alumno `INACTIVO`. La secretaria entra a las lecturas.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import {
  AlmacenObservableDePrueba,
  type AppCarnet,
  crearAppCarnet,
  rutaCarnet,
} from '../../utilidades/escenario-carnet';
import {
  crearReservaDe24Horas,
  type EscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  archivosDelAlmacen,
  crearAlumnoDe014,
  cuerpoConsentimiento,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
  type FotoSembrada,
  galeriaDe,
  listaDe,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaBorrar,
  rutaConsentimiento,
  rutaLista,
  rutaMiArchivo,
  rutaMiMiniatura,
  rutaMiniatura,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 5 (crítico, RN-18, RN-19, D-23): el 404 de lo que no se puede ver. En las rutas con `{id}` de un alumno, un `{id}` que no es UUID, inexistente, de otra academia, de un `CLIENTE` y, para el entrenador, de un alumno que no es suyo, responde 404 con el cuerpo de la 008 (`alumnoNoEncontrado`).
// En las rutas con `{id}` de un archivo, un `{id}` que no es UUID, inexistente, de otra academia, `SUBIENDO`, `ELIMINADA`, `DESCARTADA`, `RECHAZADA` (041b) o que la sesión no puede ver (criterio 38 de la 041b) responde 404 `NO_ENCONTRADO` con un mismo cuerpo, idéntico byte a byte en todos los casos, sin tocar el almacén. Agregar `?alumnoId=`,
// `?usuarioId=`, `?academiaId=`, `?subidoPor=`, `?estado=`, un cuerpo JSON con esos campos o las cabeceras `X-Usuario-Id`, `X-Alumno-Id` y `X-Academia-Id` de otro alumno, de otro entrenador o de otra academia no cambia la respuesta ni lo que se escribe. El alumno de las rutas `/api/mi-panel/…` sale de la sesión; el entrenador, de su lista de alumnos.
// Lecturas estrictas elegidas: «el cuerpo de la 008» es el texto exacto de la respuesta de `GET /api/alumnos/{id}/carnet` con un alumno que no existe; «idéntico byte a byte» es el mismo texto de la respuesta (cuerpo JSON sin diferencias) en todos los casos y en todas las rutas de archivo (archivo, miniatura, borrado y las dos del panel del alumno); «sin tocar el almacén» es que el almacén
// (envuelto con un observador) no recibe ninguna lectura; los agregados se comprueban con la misma petición con y sin ellos (mismo estado y mismo texto) y con la instantánea de todas las tablas y de los archivos; el `DELETE` con agregados escribe lo mismo que sin ellos: quién borra es la sesión.

describe('el 404 de lo que no se puede ver (criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let x1: AlumnoDeAsistencia;
  let x2: AlumnoDeAsistencia;
  let deOtroEntrenador: AlumnoDeAsistencia;
  let deB: AlumnoDeAsistencia;
  let inactivo: AlumnoDeAsistencia;
  let cliente: { alumnoId: string };
  let fotoDeX1: FotoSembrada;
  let fotoDeX2: FotoSembrada;
  let ajenas: Record<string, FotoSembrada>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ envolverAlmacen: (real) => new AlmacenObservableDePrueba(real) });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    x1 = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Uno', apellidos: 'CuatrocientosZq' });
    x2 = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Dos', apellidos: 'CuatrocientosZq' });
    deOtroEntrenador = await crearAlumnoDe014(esc, {
      claseIds: [esc.c2.id],
      nombres: 'Tres',
      apellidos: 'CuatrocientosZq',
    });
    deB = await crearAlumnoDe014(esc, { claseIds: [esc.e.lunesB.id], academia: 'B', nombres: 'Bruna' });
    inactivo = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id],
      nombres: 'Cuatro',
      apellidos: 'CuatrocientosZq',
      estadoDelAlumno: 'INACTIVO',
    });
    cliente = await crearReservaDe24Horas(esc, { claseIds: [esc.c1.id] });
    await exigirFuncionalidadDe014(ctx);
    await exigirModeloDe041b();
    const entrenadoraB = await crearUsuarioDePrueba({ academiaId: esc.e.B.id, rol: 'ENTRENADOR' });
    const A = esc.e.A.id;
    fotoDeX1 = await sembrarFoto(ctx, { academiaId: A, alumnoId: x1.alumnoId, subidoPor: esc.E1.id });
    fotoDeX2 = await sembrarFoto(ctx, { academiaId: A, alumnoId: x2.alumnoId, subidoPor: esc.E1.id });
    ajenas = {
      'de otra academia': await sembrarFoto(ctx, {
        academiaId: esc.e.B.id,
        alumnoId: deB.alumnoId,
        subidoPor: entrenadoraB.id,
      }),
      SUBIENDO: await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'SUBIENDO',
      }),
      ELIMINADA: await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'ELIMINADA',
      }),
      DESCARTADA: await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'DESCARTADA',
      }),
      RECHAZADA: await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'RECHAZADA',
      }),
      PENDIENTE: await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor: esc.E1.id,
        estado: 'PENDIENTE',
      }),
      'PENDIENTE de otro entrenador': await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor: esc.E2.id,
        estado: 'PENDIENTE',
      }),
      'de un alumno INACTIVO, subida por E1': await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: inactivo.alumnoId,
        subidoPor: esc.E1.id,
      }),
      'subida por otro entrenador': await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: x1.alumnoId,
        subidoPor: esc.E2.id,
      }),
      'de un alumno que no es de E1': await sembrarFoto(ctx, {
        academiaId: A,
        alumnoId: deOtroEntrenador.alumnoId,
        subidoPor: esc.E2.id,
      }),
    };
    (ctx.almacen as unknown as AlmacenObservableDePrueba).lecturas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const lecturasDelAlmacen = () => (ctx.almacen as unknown as AlmacenObservableDePrueba).lecturas;
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosDelAlmacen(ctx.raiz),
  });

  describe('las rutas con el id de un archivo', () => {
    it('cada id que no se puede ver (no UUID, inexistente, de B, SUBIENDO, ELIMINADA, DESCARTADA, RECHAZADA, pendiente de otro, de un alumno no visible, de un hermano; y al borrar, la de otro autor) responde 404 NO_ENCONTRADO con el mismo cuerpo, en las rutas de archivo, miniatura y borrado, sin tocar el almacén y sin escribir', async () => {
      const antes = await instantanea();
      const textos = new Map<string, string[]>();
      const pedir = async (descripcion: string, ruta: string, metodo: string, cookie: string) => {
        const respuesta = await pedirCrudo(ctx.app, metodo, ruta, { cookie });
        expect([respuesta.status, codigoDe(respuesta)], `${descripcion}: ${respuesta.texto.slice(0, 160)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
        textos.set(respuesta.texto, [...(textos.get(respuesta.texto) ?? []), descripcion]);
      };
      const noVisibles = [
        'no-es-un-uuid',
        randomUUID(),
        ...['de otra academia', 'SUBIENDO', 'ELIMINADA', 'DESCARTADA', 'RECHAZADA'].map((k) => ajenas[k]!.id),
      ];
      // La secretaria y el administrador sí ven las pendientes y las de cualquier alumno de A; E1, además, no ve la pendiente de otro ni lo de un alumno que dejó de ser visible.
      const paraE1 = [
        ...noVisibles,
        ajenas['PENDIENTE de otro entrenador']!.id,
        ajenas['de un alumno INACTIVO, subida por E1']!.id,
      ];
      // E1 solo borra las suyas (criterio 44): las aprobadas de otro autor, que sí ve, al borrar son 404.
      const paraBorrarE1 = [
        ...paraE1,
        ajenas['subida por otro entrenador']!.id,
        ajenas['de un alumno que no es de E1']!.id,
      ];
      // X1 no ve lo que no es VISIBLE (tampoco sus pendientes) ni lo de otro alumno (el hermano ni el alumno de otro entrenador), pero sí lo aprobado de otro autor sobre él.
      const paraX1 = [
        ...noVisibles,
        ajenas['PENDIENTE']!.id,
        ajenas['PENDIENTE de otro entrenador']!.id,
        ajenas['de un alumno que no es de E1']!.id,
        fotoDeX2.id,
      ];

      for (const id of paraE1) {
        await pedir(`E1 archivo ${id}`, rutaArchivo(id), 'GET', sesiones.e1);
        await pedir(`E1 miniatura ${id}`, rutaMiniatura(id), 'GET', sesiones.e1);
      }
      for (const id of paraBorrarE1) {
        await pedir(`E1 borrar ${id}`, rutaBorrar(id), 'DELETE', sesiones.e1);
      }
      for (const id of noVisibles) {
        await pedir(`secretaria archivo ${id}`, rutaArchivo(id), 'GET', sesiones.secretaria);
        await pedir(`secretaria miniatura ${id}`, rutaMiniatura(id), 'GET', sesiones.secretaria);
      }
      for (const id of noVisibles) {
        await pedir(`admin archivo ${id}`, rutaArchivo(id), 'GET', sesiones.admin);
        await pedir(`admin miniatura ${id}`, rutaMiniatura(id), 'GET', sesiones.admin);
        await pedir(`admin borrar ${id}`, rutaBorrar(id), 'DELETE', sesiones.admin);
      }
      for (const id of paraX1) {
        await pedir(`X1 archivo ${id}`, rutaMiArchivo(id), 'GET', x1.cookie);
        await pedir(`X1 miniatura ${id}`, rutaMiMiniatura(id), 'GET', x1.cookie);
      }

      expect(
        [...textos.keys()],
        `el cuerpo del 404 no es el mismo en todos los casos: ${JSON.stringify([...textos.values()].map((v) => v.slice(0, 2)))}`,
      ).toHaveLength(1);
      expect(lecturasDelAlmacen(), 'ningún 404 toca el almacén').toEqual([]);
      expect(await instantanea(), 'ningún 404 escribe').toEqual(antes);
    });

    it('la foto de otro alumno por las rutas del panel del alumno es 404 con el mismo cuerpo: X1 pide la de X2 y X2 pide la de X1', async () => {
      const deX1 = await pedirCrudo(ctx.app, 'GET', rutaMiArchivo(fotoDeX2.id), { cookie: x1.cookie });
      const deX2 = await pedirCrudo(ctx.app, 'GET', rutaMiMiniatura(fotoDeX1.id), { cookie: x2.cookie });
      const inexistente = await pedirCrudo(ctx.app, 'GET', rutaMiArchivo(randomUUID()), { cookie: x1.cookie });

      expect([deX1.status, codigoDe(deX1)]).toEqual([404, 'NO_ENCONTRADO']);
      expect([deX2.status, codigoDe(deX2)]).toEqual([404, 'NO_ENCONTRADO']);
      expect(deX1.texto).toBe(inexistente.texto);
      expect(deX2.texto).toBe(inexistente.texto);
      expect(lecturasDelAlmacen()).toEqual([]);
    });
  });

  describe('las rutas con el id de un alumno', () => {
    /** El cuerpo de la 008 para un alumno que no se encuentra. */
    const cuerpoDeLa008 = async (): Promise<string> => {
      const respuesta = await pedirCrudo(ctx.app, 'GET', rutaCarnet(randomUUID()), { cookie: sesiones.secretaria });
      expect(respuesta.status).toBe(404);
      return respuesta.texto;
    };

    it('041b, criterios 38 y 39: E1 ve la foto aprobada de otro autor y la de un alumno de otra clase (archivo y miniatura 200), y lista y sube en ese alumno', async () => {
      for (const foto of [ajenas['subida por otro entrenador']!, ajenas['de un alumno que no es de E1']!]) {
        for (const [ruta, bytes] of [
          [rutaArchivo(foto.id), foto.bytes],
          [rutaMiniatura(foto.id), foto.bytesMiniatura],
        ] as const) {
          const respuesta = await ctx.http.get(ruta, { cookie: sesiones.e1 });
          expect(respuesta.status, respuesta.texto.slice(0, 160)).toBe(200);
          expect(respuesta.cuerpo.equals(bytes)).toBe(true);
        }
      }
      const lista = await pedirCrudo(ctx.app, 'GET', rutaLista(deOtroEntrenador.alumnoId), { cookie: sesiones.e1 });
      const subida = await subirMultimedia(ctx, deOtroEntrenador.alumnoId, { cookie: sesiones.e1 });

      expect(lista.status, lista.texto.slice(0, 200)).toBe(200);
      expect(subida.status, subida.texto.slice(0, 200)).toBe(201);
    });

    it('la lista y la subida de E1 con un {id} que no es UUID, inexistente, de B, de un CLIENTE o de un INACTIVO responden 404 con el cuerpo de la 008', async () => {
      const esperado = await cuerpoDeLa008();
      const ids = ['no-es-un-uuid', randomUUID(), deB.alumnoId, cliente.alumnoId, inactivo.alumnoId];
      const antes = await instantanea();

      for (const id of ids) {
        const lista = await pedirCrudo(ctx.app, 'GET', rutaLista(id), { cookie: sesiones.e1 });
        const subida = await subirMultimedia(ctx, id, { cookie: sesiones.e1 });

        expect([lista.status, lista.texto], `lista ${id}`).toEqual([404, esperado]);
        expect([subida.status, subida.texto], `subida ${id}`).toEqual([404, esperado]);
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('la lista y la subida del administrador con un {id} que no es UUID, inexistente, de B o de un CLIENTE responden 404 con el cuerpo de la 008', async () => {
      const esperado = await cuerpoDeLa008();
      const antes = await instantanea();

      for (const id of ['no-es-un-uuid', randomUUID(), deB.alumnoId, cliente.alumnoId]) {
        const lista = await pedirCrudo(ctx.app, 'GET', rutaLista(id), { cookie: sesiones.admin });
        const subida = await subirMultimedia(ctx, id, { cookie: sesiones.admin });

        expect([lista.status, lista.texto], `lista ${id}`).toEqual([404, esperado]);
        expect([subida.status, subida.texto], `subida ${id}`).toEqual([404, esperado]);
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('el consentimiento (GET y POST de la secretaria) con un {id} que no es UUID, inexistente, de B o de un CLIENTE responde 404 NO_ENCONTRADO con el mismo cuerpo', async () => {
      const esperado = await cuerpoDeLa008();
      const antes = await instantanea();

      for (const id of ['no-es-un-uuid', randomUUID(), deB.alumnoId, cliente.alumnoId]) {
        const consulta = await pedirCrudo(ctx.app, 'GET', rutaConsentimiento(id), { cookie: sesiones.secretaria });
        const registro = await pedirCrudo(ctx.app, 'POST', rutaConsentimiento(id), {
          cookie: sesiones.secretaria,
          cuerpo: cuerpoConsentimiento(true),
        });

        expect([consulta.status, consulta.texto], `consulta ${id}`).toEqual([404, esperado]);
        expect([registro.status, registro.texto], `registro ${id}`).toEqual([404, esperado]);
      }
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('los agregados no cambian la respuesta ni lo que se escribe', () => {
    const AGREGADOS = (): string =>
      `alumnoId=${x2.alumnoId}&usuarioId=${esc.E2.id}&academiaId=${esc.e.B.id}&subidoPor=${esc.E2.id}&estado=ELIMINADA`;
    const CABECERAS = (): Record<string, string> => ({
      'x-usuario-id': esc.E2.id,
      'x-alumno-id': x2.alumnoId,
      'x-academia-id': esc.e.B.id,
    });
    const CUERPO = (): Record<string, string> => ({
      alumnoId: x2.alumnoId,
      usuarioId: esc.E2.id,
      academiaId: esc.e.B.id,
      subidoPor: esc.E2.id,
      estado: 'ELIMINADA',
    });
    const conAgregados = (ruta: string): string => `${ruta}${ruta.includes('?') ? '&' : '?'}${AGREGADOS()}`;

    it.each([
      ['la lista de X1 de E1', 'e1', (): string => rutaLista(x1.alumnoId)],
      ['la lista de X1 del administrador', 'admin', (): string => rutaLista(x1.alumnoId)],
      ['el archivo de X1 de E1', 'e1', (): string => rutaArchivo(fotoDeX1.id)],
      ['la miniatura de X1 de E1', 'e1', (): string => rutaMiniatura(fotoDeX1.id)],
      ['una foto que E1 no ve', 'e1', (): string => rutaArchivo(ajenas['PENDIENTE de otro entrenador']!.id)],
    ] as const)(
      '%s responde igual con los agregados (en la consulta, las cabeceras o un cuerpo JSON)',
      async (_nombre, quien, ruta) => {
        const cookie = sesiones[quien];
        const limpia = await pedirCrudo(ctx.app, 'GET', ruta(), { cookie });
        const antes = await instantanea();

        const conConsulta = await pedirCrudo(ctx.app, 'GET', conAgregados(ruta()), { cookie });
        const conCabeceras = await pedirCrudo(ctx.app, 'GET', ruta(), { cookie, headers: CABECERAS() });
        const conCuerpo = await pedirCrudo(ctx.app, 'GET', ruta(), { cookie, cuerpo: CUERPO() });

        for (const respuesta of [conConsulta, conCabeceras, conCuerpo]) {
          expect([respuesta.status, respuesta.texto]).toEqual([limpia.status, limpia.texto]);
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it('la galería del alumno sale de la sesión: con los agregados de X2, X1 sigue viendo solo la suya y lo mismo con los archivos', async () => {
      const limpia = await pedirCrudo(ctx.app, 'GET', RUTA_MI_GALERIA, { cookie: x1.cookie });
      const conConsulta = await pedirCrudo(ctx.app, 'GET', conAgregados(RUTA_MI_GALERIA), { cookie: x1.cookie });
      const conCabeceras = await pedirCrudo(ctx.app, 'GET', RUTA_MI_GALERIA, {
        cookie: x1.cookie,
        headers: CABECERAS(),
      });
      const conCuerpo = await pedirCrudo(ctx.app, 'GET', RUTA_MI_GALERIA, { cookie: x1.cookie, cuerpo: CUERPO() });

      for (const respuesta of [conConsulta, conCabeceras, conCuerpo]) {
        expect([respuesta.status, respuesta.texto]).toEqual([limpia.status, limpia.texto]);
      }
      expect(galeriaDe(limpia).multimedia.map((f) => f.id)).not.toContain(fotoDeX2.id);
      const archivoConAgregados = await pedirCrudo(ctx.app, 'GET', conAgregados(rutaMiArchivo(fotoDeX2.id)), {
        cookie: x1.cookie,
      });
      expect([archivoConAgregados.status, codigoDe(archivoConAgregados)]).toEqual([404, 'NO_ENCONTRADO']);
    });

    it('la subida de E1 al alumno X1 con agregados de X2 y de E2 queda a nombre de E1, en X1 y del mes en curso, y no escribe nada de X2', async () => {
      const antes = await multimediaDe(esc.e.A.id, x2.alumnoId);

      const respuesta = await subirMultimedia(ctx, '', {
        cookie: sesiones.e1,
        ruta: conAgregados(rutaLista(x1.alumnoId)),
        headers: CABECERAS(),
      });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      const nuevas = (await multimediaDe(esc.e.A.id, x1.alumnoId)).filter(
        (fila) => fila.id === (respuesta.body as { multimedia: { id: string } }).multimedia.id,
      );
      expect(nuevas).toHaveLength(1);
      expect(nuevas[0]).toMatchObject({
        subido_por: esc.E1.id,
        alumno_id: x1.alumnoId,
        estado: 'PENDIENTE',
        anio: 2026,
        mes: 11,
      });
      expect(await multimediaDe(esc.e.A.id, x2.alumnoId), 'nada de X2 cambió').toEqual(antes);
    });

    it('el borrado de E1 con agregados en la consulta y las cabeceras borra solo esa foto, a nombre de E1', async () => {
      const respuesta = await pedirCrudo(ctx.app, 'DELETE', conAgregados(rutaBorrar(fotoDeX1.id)), {
        cookie: sesiones.e1,
        headers: CABECERAS(),
      });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(204);
      const delAlumno = await multimediaDe(esc.e.A.id, x1.alumnoId);
      expect(delAlumno.find((fila) => fila.id === fotoDeX1.id)).toMatchObject({
        estado: 'ELIMINADA',
        eliminada_por: esc.E1.id,
      });
      expect(delAlumno.find((fila) => fila.id === ajenas['subida por otro entrenador']!.id)?.estado).toBe('VISIBLE');
      expect((await multimediaDe(esc.e.A.id, x2.alumnoId))[0]?.estado, 'la de X2 sigue').toBe('VISIBLE');
    });

    it('la lista del administrador con un cuerpo JSON que nombra a otro alumno o a otra academia sigue siendo la del alumno de la dirección', async () => {
      const respuesta = await pedirCrudo(ctx.app, 'GET', rutaLista(x1.alumnoId), {
        cookie: sesiones.admin,
        cuerpo: CUERPO(),
      });

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(listaDe(respuesta).alumno.id).toBe(x1.alumnoId);
    });
  });
});
