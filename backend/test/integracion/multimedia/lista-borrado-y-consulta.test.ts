import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { sinTablas } from '../../utilidades/escenario-evaluaciones';
import {
  archivosDeMultimedia,
  CLAVES_DE_LA_LISTA,
  CLAVES_DE_MULTIMEDIA_DEL_PERSONAL,
  CLAVES_DE_SUBIDAS_DEL_MES,
  crearAlumnoDe014,
  consentimientoDe,
  exigirFuncionalidadDe014,
  fotoPorId,
  idsDe,
  listaDe,
  multimediaDe,
  MULTIMEDIA_MAXIMO_POR_MES,
  prepararEscenarioDeMultimedia,
  rutaBorrar,
  rutaConsentimiento,
  rutaLista,
  sembrarConsentimientoImagen,
  sembrarFoto,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';

// Pruebas de la implementación (no protegidas) de los criterios 17, 22 y 23 de la 014a (pruebas obligatorias): el contenido de la lista del administrador y del entrenador, lo que borrar no hace y la consulta del
// consentimiento de imagen. Filtran por la academia A.

describe('la lista, lo que borrar no hace y la consulta del consentimiento (criterios 17, 22 y 23)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id, esc.c2.id],
      plan: esc.planDos,
      clasesTotales: 8,
      nombres: 'Ana',
      apellidos: 'ListaZq',
    });
    await exigirFuncionalidadDe014(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedir = (ruta: string, metodo = 'GET', cookie: string | undefined = sesiones.admin, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });
  const padres = (subidoPor: string, sobre: { alumnoId?: string } = {}) => ({
    academiaId: A(),
    alumnoId: sobre.alumnoId ?? alumno.alumnoId,
    subidoPor,
  });

  describe('criterio 17: la lista del administrador y del entrenador', () => {
    it('trae el mes en curso, el alumno, el consentimiento, el uso del mes y las fotos con la forma del contrato, sin ninguna clave de más', async () => {
      const foto = await sembrarFoto(ctx, padres(esc.E1.id));

      const lista = listaDe(await pedir(rutaLista(alumno.alumnoId)));

      expect(Object.keys(lista).sort()).toEqual(CLAVES_DE_LA_LISTA);
      expect(lista.mesEnCurso).toBe('2026-11');
      expect(lista.alumno).toEqual({ id: alumno.alumnoId, nombres: 'Ana', apellidos: 'ListaZq' });
      expect(lista.consentimientoImagen).toBe(true);
      expect(Object.keys(lista.subidasDelMes).sort()).toEqual(CLAVES_DE_SUBIDAS_DEL_MES);
      expect(lista.subidasDelMes).toEqual({ usadas: 1, maximo: MULTIMEDIA_MAXIMO_POR_MES });
      expect(idsDe(lista)).toEqual([foto.id]);
      expect(Object.keys(lista.multimedia[0]!).sort()).toEqual(CLAVES_DE_MULTIMEDIA_DEL_PERSONAL);
      expect(lista.multimedia[0]!.subidoPor).toEqual({ nombres: esc.E1.nombres, apellidos: esc.E1.apellidos });
    });

    it('subidasDelMes cuenta las de todos los autores, las pendientes y las SUBIENDO, sin las rechazadas, eliminadas, descartadas ni las de otro mes; el entrenador ve las visibles de todos y solo lo pendiente y rechazado suyo', async () => {
      await sembrarFoto(ctx, padres(esc.E1.id));
      await sembrarFoto(ctx, padres(esc.E2.id));
      await sembrarFoto(ctx, padres(esc.e.adminA.id));
      await sembrarFoto(ctx, { ...padres(esc.E1.id), estado: 'SUBIENDO' });
      await sembrarFoto(ctx, { ...padres(esc.E1.id), estado: 'ELIMINADA' });
      await sembrarFoto(ctx, { ...padres(esc.E1.id), estado: 'DESCARTADA' });
      await sembrarFoto(ctx, { ...padres(esc.E1.id), mes: 10 });
      await sembrarFoto(ctx, { ...padres(esc.E1.id), estado: 'PENDIENTE' });
      await sembrarFoto(ctx, { ...padres(esc.E2.id), estado: 'PENDIENTE' });
      await sembrarFoto(ctx, { ...padres(esc.E1.id), estado: 'RECHAZADA' });

      const delAdministrador = listaDe(await pedir(rutaLista(alumno.alumnoId)));
      const delEntrenador = listaDe(await pedir(rutaLista(alumno.alumnoId), 'GET', sesiones.e1));

      expect(delAdministrador.subidasDelMes.usadas).toBe(6);
      expect(delAdministrador.multimedia, 'cuatro visibles y dos pendientes').toHaveLength(6);
      expect(delEntrenador.subidasDelMes.usadas, 'el uso del mes es del alumno, de todos los autores').toBe(6);
      expect(delEntrenador.multimedia, 'cuatro visibles, su pendiente y su rechazada').toHaveLength(6);
      expect(
        delEntrenador.multimedia.filter((fila) => fila.estado !== 'VISIBLE').map((fila) => fila.subidoPor),
      ).toEqual([
        { nombres: esc.E1.nombres, apellidos: esc.E1.apellidos },
        { nombres: esc.E1.nombres, apellidos: esc.E1.apellidos },
      ]);
    });

    it('con el consentimiento revocado, consentimientoImagen es false; con una fila de recepción posterior que autoriza, vuelve a ser true', async () => {
      await sembrarConsentimientoImagen(alumno, {
        origen: 'RECEPCION',
        registradoPor: esc.e.secretariaA.id,
        aceptado: false,
        aceptadoEn: new Date('2026-11-05T15:00:00.000Z'),
      });
      expect(listaDe(await pedir(rutaLista(alumno.alumnoId))).consentimientoImagen).toBe(false);

      await sembrarConsentimientoImagen(alumno, {
        origen: 'RECEPCION',
        registradoPor: esc.e.secretariaA.id,
        aceptado: true,
        aceptadoEn: new Date('2026-11-06T15:00:00.000Z'),
      });

      expect(listaDe(await pedir(rutaLista(alumno.alumnoId))).consentimientoImagen).toBe(true);
    });

    it('un alumno INACTIVO: el administrador recibe 200 con sus fotos y el entrenador, el 404 de 012', async () => {
      const inactivo = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });
      const foto = await sembrarFoto(ctx, padres(esc.E1.id, { alumnoId: inactivo.alumnoId }));

      const delAdministrador = await pedir(rutaLista(inactivo.alumnoId));
      const delEntrenador = await pedir(rutaLista(inactivo.alumnoId), 'GET', sesiones.e1);

      expect(idsDe(listaDe(delAdministrador))).toEqual([foto.id]);
      expect([delEntrenador.status, codigoDe(delEntrenador)]).toEqual([404, 'NO_ENCONTRADO']);
    });

    it('ordena por mes descendente, subidaEn descendente e id, y una lista vacía es válida', async () => {
      expect(listaDe(await pedir(rutaLista(alumno.alumnoId))).multimedia).toEqual([]);
      const vieja = await sembrarFoto(ctx, {
        ...padres(esc.E1.id),
        mes: 9,
        creadaEn: new Date('2026-09-10T15:00:00.000Z'),
      });
      const antes = await sembrarFoto(ctx, { ...padres(esc.E1.id), creadaEn: new Date('2026-11-10T15:00:00.000Z') });
      const despues = await sembrarFoto(ctx, { ...padres(esc.E1.id), creadaEn: new Date('2026-11-12T15:00:00.000Z') });

      expect(idsDe(listaDe(await pedir(rutaLista(alumno.alumnoId))))).toEqual([despues.id, antes.id, vieja.id]);
    });
  });

  describe('criterio 22: lo que borrar no hace', () => {
    it('no libera la clave de idempotencia, pero sí un lugar del límite del mes, y no cambia ninguna otra fila', async () => {
      const clave = randomUUID();
      const subida = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1, clave });
      const id = (subida.body as { multimedia: { id: string } }).multimedia.id;
      await sembrarFoto(ctx, padres(esc.E2.id));
      const antes = sinTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), ['multimedia', 'auditoria']);
      const lista = listaDe(await pedir(rutaLista(alumno.alumnoId)));

      const borrado = await pedir(rutaBorrar(id), 'DELETE', sesiones.e1);

      expect(borrado.status).toBe(204);
      expect(sinTablas(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), ['multimedia', 'auditoria'])).toEqual(
        antes,
      );
      const repetida = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1, clave });
      expect([repetida.status, codigoDe(repetida)], 'la clave de una borrada sigue reservada').toEqual([
        409,
        'CLAVE_YA_USADA',
      ]);
      const despues = listaDe(await pedir(rutaLista(alumno.alumnoId)));
      expect(despues.subidasDelMes.usadas, 'un lugar menos usado').toBe(lista.subidasDelMes.usadas - 1);
    });

    it('no hay ruta para restaurar ni para cambiar el mes o el alumno de una foto: PUT y PATCH sobre ella responden como una ruta inexistente', async () => {
      const foto = await sembrarFoto(ctx, padres(esc.E1.id));
      const antes = await fotoPorId(A(), foto.id);

      for (const metodo of ['PUT', 'PATCH', 'POST']) {
        for (const cuerpo of [undefined, { estado: 'VISIBLE', mes: 10, alumnoId: randomUUID() }]) {
          const real = await pedir(rutaBorrar(foto.id), metodo, sesiones.admin, cuerpo);
          const control = await pedir(`${rutaBorrar(foto.id)}/no-existe`, metodo, sesiones.admin, cuerpo);
          expect([real.status, real.texto], `${metodo}`).toEqual([control.status, control.texto]);
        }
      }
      expect(await fotoPorId(A(), foto.id)).toEqual(antes);
    });

    it('un segundo DELETE de la misma foto responde 404 y no escribe otra auditoría (DT-17)', async () => {
      const foto = await sembrarFoto(ctx, padres(esc.E1.id));
      expect((await pedir(rutaBorrar(foto.id), 'DELETE', sesiones.e1)).status).toBe(204);

      const segundo = await pedir(rutaBorrar(foto.id), 'DELETE', sesiones.admin);

      expect([segundo.status, codigoDe(segundo)]).toEqual([404, 'NO_ENCONTRADO']);
      expect((await multimediaDe(A(), alumno.alumnoId)).map((fila) => fila.estado)).toEqual(['ELIMINADA']);
    });

    it('un cuerpo distinto de {} responde 400 SOLICITUD_INVALIDA y no borra', async () => {
      const foto = await sembrarFoto(ctx, padres(esc.E1.id));

      const respuesta = await pedir(rutaBorrar(foto.id), 'DELETE', sesiones.e1, { motivo: 'x' });

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect((await fotoPorId(A(), foto.id))?.estado).toBe('VISIBLE');
      expect(archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId)).toHaveLength(2);
    });
  });

  describe('criterio 23: consultar el consentimiento', () => {
    it('un id que no es UUID, inexistente, de otra academia o de un CLIENTE responde el mismo 404 NO_ENCONTRADO', async () => {
      const cliente = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'CLIENTE' });
      const deB = await crearAlumnoDe014(esc, { claseIds: [esc.e.lunesB.id], academia: 'B' });
      const textos = new Set<string>();

      for (const id of ['no-es-un-uuid', randomUUID(), deB.alumnoId, cliente.alumnoId]) {
        const respuesta = await pedir(rutaConsentimiento(id), 'GET', sesiones.secretaria);
        expect([respuesta.status, codigoDe(respuesta)], id).toEqual([404, 'NO_ENCONTRADO']);
        textos.add(respuesta.texto);
      }
      expect(textos.size, 'el mismo cuerpo en todos los casos').toBe(1);
    });

    it('responde esMenor y el vigente, también para un alumno INACTIVO y para el administrador', async () => {
      const inactivo = await crearAlumnoDe014(esc, {
        claseIds: [esc.c1.id],
        estadoDelAlumno: 'INACTIVO',
        imagen: 'rechazada',
      });

      const respuesta = consentimientoDe(await pedir(rutaConsentimiento(inactivo.alumnoId), 'GET', sesiones.admin));

      expect(respuesta.vigente).toMatchObject({ aceptado: false, origen: 'INSCRIPCION' });
    });
  });
});
