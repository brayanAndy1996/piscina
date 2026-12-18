// spec: 029-ajustes-pruebas
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { opcionesCambioDeNivelSchema } from '@aquagestion/contratos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cambiarMatricula, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_NIVEL,
  cambiarNivel,
  delBasico,
  type EscenarioDeNivel,
  inexistente,
  instantaneaDeNivel,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import {
  crearRecomendacionPendiente,
  exigirFuncionalidadDe013,
  leerSolicitudes,
  nivelDelAlumno,
  rutaAprobar,
  rutaRechazar,
} from '../../utilidades/escenario-evaluaciones';
import { clasesDeLaMatricula, crearAlumnoDeHorario, ordenados, resumen } from '../../utilidades/escenario-horario';
import { llenarClase } from '../../utilidades/inscripciones';
import { INSTANTES, NOVIEMBRE } from '../../utilidades/escenario-renovacion';

// Criterios 2.1 (lectura), 2.8 (recomendación pendiente) y 2.9 (sin `horario`) del lote 029: pruebas obligatorias, no protegidas.

describe('lectura y efectos laterales del cambio de nivel directo (criterios 2.1, 2.8 y 2.9)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
    cookies = en(ctx, esc, INSTANTES.jueves26);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const leer = (cookie: string | undefined, alumnoId: string, consulta = 'nivel=INTERMEDIO') =>
    ctx.http.get(`/api/alumnos/${alumnoId}/cambio-de-nivel?${consulta}`, { cookie });

  describe('2.1: GET /api/alumnos/{id}/cambio-de-nivel?nivel=', () => {
    it('responde 200 con opcionesCambioDeNivelSchema: las clases del nivel nuevo con su cupo, planAplica y sin recomendación pendiente; no escribe ni audita', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await llenarClase(A(), esc.interViernes.id, esc.e.plan.id, 20, { mes: NOVIEMBRE });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await leer(cookies.secretaria, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.cacheControl).toBe('no-store');
      const cuerpo = opcionesCambioDeNivelSchema.parse(respuesta.body);
      expect(cuerpo.alumno).toEqual({ id: alumno.alumnoId, nivel: 'BASICO' });
      expect(cuerpo.nivel).toBe('INTERMEDIO');
      expect(cuerpo.recomendacionPendiente).toBeNull();
      expect(cuerpo.matriculas).toHaveLength(1);
      const matricula = cuerpo.matriculas[0];
      expect(matricula?.id).toBe(alumno.matriculaId);
      expect(matricula?.planAplica).toBe(true);
      expect(matricula?.clases.map((clase) => clase.id).sort()).toEqual(ordenados(delBasico(esc)));
      const delPlan = matricula?.clasesDelPlan ?? [];
      expect(delPlan.every((clase) => clase.nivel === 'INTERMEDIO')).toBe(true);
      expect(delPlan.map((clase) => clase.id)).toEqual(
        expect.arrayContaining([esc.e.intermedioLunes.id, esc.interMiercoles.id, esc.interViernes.id]),
      );
      expect(delPlan.find((clase) => clase.id === esc.interViernes.id)?.cuposRestantes).toBe(0);
      expect(delPlan.find((clase) => clase.id === esc.interMiercoles.id)?.cuposRestantes).toBe(20);
      expect(await instantaneaDeNivel(esc), 'una lectura no escribe').toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_NIVEL)).toEqual([]);
    });

    it('con un plan que no aplica al nivel nuevo, planAplica es false y clasesDelPlan es []', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planSoloBasico, claseIds: [esc.e.lunes.id] });

      const respuesta = await leer(cookies.admin, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const matricula = opcionesCambioDeNivelSchema.parse(respuesta.body).matriculas[0];
      expect(matricula?.planAplica).toBe(false);
      expect(matricula?.clasesDelPlan).toEqual([]);
    });

    it('trae la recomendación pendiente del alumno ({ id, nivelPropuesto })', async () => {
      await exigirFuncionalidadDe013(ctx);
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const solicitudId = await crearRecomendacionPendiente(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.e.entrenadorA.id },
        { nivel_actual: 'BASICO', nivel_propuesto: 'AVANZADO' },
      );

      const respuesta = await leer(cookies.secretaria, alumno.alumnoId);

      expect(opcionesCambioDeNivelSchema.parse(respuesta.body).recomendacionPendiente).toEqual({
        id: solicitudId,
        nivelPropuesto: 'AVANZADO',
      });
    });

    it('un alumno sin matrícula modificable devuelve matriculas []', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await cambiarMatricula(A(), alumno.matriculaId, { estado: 'FINALIZADA' });

      const respuesta = await leer(cookies.secretaria, alumno.alumnoId);

      expect(opcionesCambioDeNivelSchema.parse(respuesta.body).matriculas).toEqual([]);
    });

    it.each(['', 'nivel=', 'nivel=EXPERTO', 'nivel=intermedio', 'nivel=BASICO&nivel=AVANZADO'])(
      '?%s: 400 SOLICITUD_INVALIDA',
      async (consulta) => {
        const alumno = await crearAlumnoDeHorario(ctx, esc);

        const respuesta = await leer(cookies.secretaria, alumno.alumnoId, consulta);

        expect(resumen(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      },
    );

    it('el nivel actual del alumno responde 409 NIVEL_IGUAL_AL_ACTUAL', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const respuesta = await leer(cookies.secretaria, alumno.alumnoId, 'nivel=BASICO');

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'NIVEL_IGUAL_AL_ACTUAL']);
    });

    it('un id que no es UUID, inexistente, de otra academia o de un entrenador/alumno sin permiso: 404 y 403', async () => {
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B' });
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      for (const id of ['no-es-un-uuid', inexistente(), deB.alumnoId]) {
        const respuesta = await leer(cookies.secretaria, id);
        expect(resumen(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
      }
      expect(resumen(await leer(cookies.entrenador, alumno.alumnoId))).toEqual([403, 'SIN_PERMISO']);
      expect(resumen(await leer(alumno.cookie, alumno.alumnoId))).toEqual([403, 'SIN_PERMISO']);
      expect((await leer(undefined, alumno.alumnoId)).status).toBe(401);
    });

    it('?academiaId= y X-Academia-Id no cambian nada: con los de B no abren el alumno de B', async () => {
      const deB = await crearAlumnoDeHorario(ctx, esc, { academia: 'B' });

      const respuesta = await ctx.http.get(
        `/api/alumnos/${deB.alumnoId}/cambio-de-nivel?nivel=INTERMEDIO&academiaId=${esc.e.B.id}`,
        { cookie: cookies.secretaria, headers: { 'x-academia-id': esc.e.B.id } },
      );

      expect(resumen(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
    });
  });

  describe('2.8: la recomendación pendiente no se toca', () => {
    it('el cambio directo la deja PENDIENTE; aprobarla después responde 409 NIVEL_DESACTUALIZADO y rechazarla funciona', async () => {
      await exigirFuncionalidadDe013(ctx);
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      const solicitudId = await crearRecomendacionPendiente(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.e.entrenadorA.id },
        { nivel_actual: 'BASICO', nivel_propuesto: 'AVANZADO' },
      );

      const directo = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);
      expect(directo.status, directo.texto).toBe(200);
      expect((await leerSolicitudes(A())).map((fila) => fila.estado)).toEqual(['PENDIENTE']);

      const aprobar = await ctx.http.enviar('POST', rutaAprobar(solicitudId), { cookie: cookies.admin, cuerpo: {} });
      expect(resumen(aprobar), aprobar.texto).toEqual([409, 'NIVEL_DESACTUALIZADO']);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
      expect((await leerSolicitudes(A())).map((fila) => fila.estado)).toEqual(['PENDIENTE']);

      const rechazar = await ctx.http.enviar('POST', rutaRechazar(solicitudId), {
        cookie: cookies.admin,
        cuerpo: { motivo: 'Ya cambió de nivel por recepción' },
      });
      expect(rechazar.status, rechazar.texto).toBe(200);
      expect((await leerSolicitudes(A())).map((fila) => fila.estado)).toEqual(['RECHAZADA']);
    });
  });

  describe('2.9: sin horario las clases no cambian', () => {
    it('las clases de la matrícula siguen siendo las del nivel anterior y no hay MATRICULA_HORARIO_CAMBIADO', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);

      const respuesta = await cambiarNivel(ctx, cookies.secretaria, alumno.alumnoId);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((respuesta.body as { matricula: unknown }).matricula).toBeNull();
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
      expect(await clasesDeLaMatricula(A(), alumno.matriculaId)).toEqual(ordenados(delBasico(esc)));
      expect(await leerAuditoriaDeAcademia(A(), 'MATRICULA_HORARIO_CAMBIADO')).toEqual([]);
    });
  });
});
