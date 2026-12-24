import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  fotoPorId,
  multimediaDe,
  MULTIMEDIA_MAXIMO_POR_MES,
  prepararEscenarioDeMultimedia,
  rutaBorrar,
  sembrarFoto,
  sembrarFotosDelMes,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { sinErroresDelServidor } from '../../utilidades/escenario-renovacion';

// Pruebas de la implementación (no protegidas) de los criterios 12 y 13 de la 014a (pruebas obligatorias): el límite del mes con la carrera de dos subidas sobre el último lugar, y los reintentos con la misma
// `X-Clave-Idempotencia`. Desde la 041b la subida de un entrenador queda `PENDIENTE` y cuenta en el límite. Filtran siempre por la academia A (en la integración continua el dueño de la base no pasa por la RLS).

describe('el límite del mes y los reintentos de la subida (criterios 12 y 13)', () => {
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
      apellidos: 'LimiteZq',
    });
    await exigirFuncionalidadDe014(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const padres = (subidoPor: string) => ({ academiaId: A(), alumnoId: alumno.alumnoId, subidoPor });
  const subir = (cookie: string, clave?: string, alumnoId: string = alumno.alumnoId) =>
    subirMultimedia(ctx, alumnoId, { cookie, ...(clave === undefined ? {} : { clave }) });

  describe('criterio 12: el límite del mes', () => {
    it('con 19 fotos entra la número 20 y la 21 responde 409 LIMITE_DE_MULTIMEDIA con el máximo', async () => {
      await sembrarFotosDelMes(ctx, padres(esc.E2.id), MULTIMEDIA_MAXIMO_POR_MES - 1);

      const vigesima = await subir(sesiones.e1);
      const siguiente = await subir(sesiones.admin);

      expect(vigesima.status, vigesima.texto.slice(0, 200)).toBe(201);
      expect([siguiente.status, codigoDe(siguiente)]).toEqual([409, 'LIMITE_DE_MULTIMEDIA']);
      expect((siguiente.body?.['detalles'] as { maximo: number }).maximo).toBe(MULTIMEDIA_MAXIMO_POR_MES);
      expect(
        (await multimediaDe(A(), alumno.alumnoId)).filter(
          (fila) => fila.estado === 'VISIBLE' || fila.estado === 'PENDIENTE',
        ),
        'quedan 20: 19 visibles y la pendiente del entrenador',
      ).toHaveLength(MULTIMEDIA_MAXIMO_POR_MES);
    });

    it('cuentan las SUBIENDO y las de todos los autores; no cuentan las ELIMINADA, las DESCARTADA ni las de otro mes', async () => {
      await sembrarFotosDelMes(ctx, padres(esc.E2.id), 10);
      await sembrarFotosDelMes(ctx, padres(esc.e.adminA.id), 9, { estado: 'SUBIENDO', creadaEn: new Date() });
      await sembrarFotosDelMes(ctx, padres(esc.E1.id), 4, { estado: 'ELIMINADA' });
      await sembrarFotosDelMes(ctx, padres(esc.E1.id), 4, { estado: 'DESCARTADA' });
      await sembrarFotosDelMes(ctx, padres(esc.E1.id), 6, { mes: 10 });

      const quedaUna = await subir(sesiones.e1);
      const sinLugar = await subir(sesiones.e1);

      expect(quedaUna.status, quedaUna.texto.slice(0, 200)).toBe(201);
      expect([sinLugar.status, codigoDe(sinLugar)]).toEqual([409, 'LIMITE_DE_MULTIMEDIA']);
    });

    it('borrar una foto libera un lugar del límite', async () => {
      const fotos = await sembrarFotosDelMes(ctx, padres(esc.E1.id), MULTIMEDIA_MAXIMO_POR_MES);
      expect((await subir(sesiones.e1)).status).toBe(409);

      const borrado = await pedirCrudo(ctx.app, 'DELETE', rutaBorrar(fotos[0]!.id), { cookie: sesiones.e1 });
      const subida = await subir(sesiones.e1);

      expect(borrado.status).toBe(204);
      expect(subida.status, subida.texto.slice(0, 200)).toBe(201);
    });

    it('con 19 fotos, dos subidas a la vez de dos autores: una responde 201 y la otra 409, y quedan 20', async () => {
      await sembrarFotosDelMes(ctx, padres(esc.E2.id), MULTIMEDIA_MAXIMO_POR_MES - 1);

      const respuestas = await Promise.all([subir(sesiones.e1), subir(sesiones.admin)]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((respuesta) => respuesta.status).sort()).toEqual([201, 409]);
      const perdedora = respuestas.find((respuesta) => respuesta.status === 409)!;
      expect(codigoDe(perdedora)).toBe('LIMITE_DE_MULTIMEDIA');
      const vivas = (await multimediaDe(A(), alumno.alumnoId)).filter(
        (fila) => fila.estado === 'VISIBLE' || fila.estado === 'PENDIENTE' || fila.estado === 'SUBIENDO',
      );
      expect(vivas).toHaveLength(MULTIMEDIA_MAXIMO_POR_MES);
      expect(
        archivosDeMultimedia(ctx.raiz, A(), alumno.alumnoId),
        'solo los dos archivos de la foto que entró',
      ).toHaveLength(2);
    });
  });

  describe('criterio 13: reintentos con la misma clave', () => {
    it('con la foto ya subida del mismo alumno (PENDIENTE) responde 200 con esa misma foto, sin escribir ni guardar otra', async () => {
      const clave = randomUUID();
      const primera = await subir(sesiones.e1, clave);
      expect(primera.status, primera.texto.slice(0, 200)).toBe(201);
      const archivos = archivosDeMultimedia(ctx.raiz, A());

      const segunda = await subirMultimedia(ctx, alumno.alumnoId, {
        cookie: sesiones.e1,
        clave,
        cuerpo: Buffer.from('ni siquiera es una imagen'),
        tipo: 'image/png',
      });

      expect(segunda.status, segunda.texto.slice(0, 200)).toBe(200);
      expect(segunda.body).toEqual(primera.body);
      expect(await multimediaDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(archivosDeMultimedia(ctx.raiz, A())).toEqual(archivos);
    });

    it('con la clave de una foto de otro alumno responde 409 CLAVE_YA_USADA', async () => {
      const otro = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Olga', apellidos: 'OtroZq' });
      const clave = randomUUID();
      expect((await subir(sesiones.e1, clave)).status).toBe(201);

      const repetida = await subir(sesiones.e1, clave, otro.alumnoId);

      expect([repetida.status, codigoDe(repetida)]).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await multimediaDe(A(), otro.alumnoId)).toEqual([]);
    });

    it('con la clave de una foto SUBIENDO responde 409 SUBIDA_EN_CURSO', async () => {
      const clave = randomUUID();
      await sembrarFoto(ctx, {
        ...padres(esc.E1.id),
        estado: 'SUBIENDO',
        claveIdempotencia: clave,
        creadaEn: new Date(),
      });

      const repetida = await subir(sesiones.e1, clave);

      expect([repetida.status, codigoDe(repetida)]).toEqual([409, 'SUBIDA_EN_CURSO']);
    });

    it('con la clave de una foto ELIMINADA responde 409 CLAVE_YA_USADA (DT-9); con la de una DESCARTADA se sube como nueva', async () => {
      const eliminada = randomUUID();
      const descartada = randomUUID();
      await sembrarFoto(ctx, { ...padres(esc.E1.id), estado: 'ELIMINADA', claveIdempotencia: eliminada });
      await sembrarFoto(ctx, { ...padres(esc.E1.id), estado: 'DESCARTADA', claveIdempotencia: descartada });

      const deLaEliminada = await subir(sesiones.e1, eliminada);
      const deLaDescartada = await subir(sesiones.e1, descartada);

      expect([deLaEliminada.status, codigoDe(deLaEliminada)]).toEqual([409, 'CLAVE_YA_USADA']);
      expect(deLaDescartada.status, deLaDescartada.texto.slice(0, 200)).toBe(201);
    });

    it('la clave de otro autor no choca', async () => {
      const clave = randomUUID();

      const delEntrenador = await subir(sesiones.e1, clave);
      const delAdministrador = await subir(sesiones.admin, clave);

      expect(delEntrenador.status, delEntrenador.texto.slice(0, 200)).toBe(201);
      expect(delAdministrador.status, delAdministrador.texto.slice(0, 200)).toBe(201);
      expect(await multimediaDe(A(), alumno.alumnoId)).toHaveLength(2);
    });

    it('dos peticiones a la vez con la misma clave: una 201 y la otra 200 o 409 SUBIDA_EN_CURSO, y una sola fila', async () => {
      const clave = randomUUID();

      const respuestas = await Promise.all([subir(sesiones.e1, clave), subir(sesiones.e1, clave)]);

      sinErroresDelServidor(respuestas);
      const estados = respuestas.map((respuesta) => respuesta.status).sort();
      expect(estados).toContain(201);
      const otra = respuestas.find((respuesta) => respuesta.status !== 201)!;
      expect([200, 409]).toContain(otra.status);
      if (otra.status === 409) expect(codigoDe(otra)).toBe('SUBIDA_EN_CURSO');
      const filas = await multimediaDe(A(), alumno.alumnoId);
      expect(filas).toHaveLength(1);
      expect((await fotoPorId(A(), filas[0]!.id))?.estado).toBe('PENDIENTE');
    });
  });
});
