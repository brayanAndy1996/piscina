// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  CREADA_EN,
} from '../../utilidades/escenario-evaluaciones';
import { type RespuestaApi } from '../../utilidades/inscripciones';
import {
  insertarComentario,
  insertarPropuestaEvaluacion,
  leerEvaluaciones041,
  leerMisComentarios,
} from '../../utilidades/propuestas-041';
import { exigirRutas } from '../../utilidades/propuestas-041-d';

// Criterio 27 de la 041a (crítico, D-43): de cualquier alumno visible, E1 ve lo confirmado de todos y lo suyo en cualquier estado, con el motivo si se rechazó. De E2 no ve pendientes, rechazos ni
// motivos; solo que hay un cambio de nivel pendiente y a qué nivel (`pendienteDeOtro: { nivelPropuesto } | null`). `miEvaluacionDelMes` es su última versión de M que no fue reemplazada, con `estado` y
// `motivoRechazo`; `evaluaciones` y `estilos` salen solo de lo confirmado. Nunca se le dice quién resolvió. El alumno de las pruebas es de una clase de E2 (no es de las de E1).
// Lectura elegida: `GET …/comentarios` responde `{ comentarios: [{ texto, estado, … }] }`, con el motivo de rechazo dentro de cada comentario rechazado.

interface EvaluacionesApi {
  estilos: Record<string, string | null>;
  evaluaciones: { observaciones: string | null; esMia: boolean }[];
  miEvaluacionDelMes: { estado: string; motivoRechazo: string | null; observaciones: string | null } | null;
  recomendacion: { estado: string; motivoRechazo: string | null; motivo: string; nivelPropuesto: string } | null;
  pendienteDeOtro: { nivelPropuesto: string } | null;
}

describe('lo que ve cada entrenador (criterio 27 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let x2: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    x2 = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Xulio', apellidos: 'DeOtroZq' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const deE1 = () => ({ academiaId: A(), alumnoId: x2.alumnoId, entrenadorId: esc.E1.id });
  const deE2 = () => ({ academiaId: A(), alumnoId: x2.alumnoId, entrenadorId: esc.E2.id });
  const exigir = () =>
    exigirRutas(ctx.app, [
      ['GET', '/api/mis-alumnos/:p/comentarios'],
      ['GET', '/api/aprobaciones'],
    ]);
  const secretaria = () => [
    esc.e.secretariaA.id,
    esc.e.secretariaA.nombres,
    esc.e.secretariaA.apellidos,
    'resueltaPor',
  ];

  async function evaluacionesDeE1(cookie: string = sesiones.e1) {
    const respuesta = await leerEvaluaciones041(ctx, cookie, x2.alumnoId);
    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    return { respuesta, cuerpo: respuesta.body as unknown as EvaluacionesApi };
  }

  describe('las evaluaciones', () => {
    it('sin nada: miEvaluacionDelMes, recomendacion y pendienteDeOtro en null', async () => {
      exigir();

      const { cuerpo } = await evaluacionesDeE1();

      expect([cuerpo.miEvaluacionDelMes, cuerpo.recomendacion, cuerpo.pendienteDeOtro]).toEqual([null, null, null]);
      expect(cuerpo.evaluaciones).toEqual([]);
      expect(cuerpo.estilos).toEqual({ crol: null, espalda: null, pecho: null, mariposa: null });
    });

    it.each([
      ['PENDIENTE', null],
      ['CONFIRMADA', null],
      ['RECHAZADA', 'MotivoDeMiRechazoZq'],
    ] as const)(
      'mi última versión de M %s llega en miEvaluacionDelMes con su estado y motivoRechazo, y el nivel por estilo y la lista solo salen de lo confirmado',
      async (estado, motivo) => {
        exigir();
        await insertarPropuestaEvaluacion({
          ...deE1(),
          estado: 'REEMPLAZADA',
          creadoEn: new Date('2026-11-09T15:00:00.000Z'),
          campos: { observaciones: 'VersionReemplazadaZq' },
        });
        await insertarPropuestaEvaluacion({
          ...deE1(),
          estado,
          campos: { nivel_crol: 'AVANZADO', observaciones: 'MiUltimaZq' },
          ...(motivo === null ? {} : { motivoRechazo: motivo }),
        });
        if (estado === 'CONFIRMADA') {
          await crearEvaluacionSembrada(A(), deE1(), { nivel_crol: 'AVANZADO', observaciones: 'MiUltimaZq' });
        }

        const { respuesta, cuerpo } = await evaluacionesDeE1();

        expect(cuerpo.miEvaluacionDelMes).toMatchObject({
          estado,
          motivoRechazo: motivo,
          observaciones: 'MiUltimaZq',
        });
        const confirmada = estado === 'CONFIRMADA';
        expect(cuerpo.evaluaciones.map((una) => una.observaciones)).toEqual(confirmada ? ['MiUltimaZq'] : []);
        expect(cuerpo.estilos.crol).toBe(confirmada ? 'AVANZADO' : null);
        sinNinguno(respuesta.texto, ['VersionReemplazadaZq', ...secretaria()], 'evaluaciones de E1');
      },
    );

    it('con una confirmada y una corrección rechazada, miEvaluacionDelMes es la rechazada y la lista sigue mostrando la confirmada', async () => {
      exigir();
      await crearEvaluacionSembrada(A(), deE1(), { nivel_crol: 'BASICO', observaciones: 'LaConfirmadaZq' });
      await insertarPropuestaEvaluacion({
        ...deE1(),
        estado: 'CONFIRMADA',
        campos: { observaciones: 'LaConfirmadaZq' },
      });
      await insertarPropuestaEvaluacion({
        ...deE1(),
        estado: 'RECHAZADA',
        creadoEn: new Date('2026-11-14T15:00:00.000Z'),
        motivoRechazo: 'NoCorrespondeZq',
        campos: { nivel_crol: 'AVANZADO', observaciones: 'LaCorreccionZq' },
      });

      const { cuerpo } = await evaluacionesDeE1();

      expect(cuerpo.miEvaluacionDelMes).toMatchObject({
        estado: 'RECHAZADA',
        motivoRechazo: 'NoCorrespondeZq',
        observaciones: 'LaCorreccionZq',
      });
      expect(cuerpo.evaluaciones.map((una) => una.observaciones)).toEqual(['LaConfirmadaZq']);
      expect(cuerpo.estilos.crol).toBe('BASICO');
    });

    it('de E2 ve lo confirmado, y nada de sus pendientes, rechazos, reemplazos ni motivos', async () => {
      exigir();
      await crearEvaluacionSembrada(A(), deE2(), {
        nivel_crol: null,
        nivel_pecho: 'BASICO',
        observaciones: 'ConfirmadaDeE2Zq',
      });
      for (const estado of ['REEMPLAZADA', 'RECHAZADA', 'PENDIENTE'] as const) {
        await insertarPropuestaEvaluacion({
          ...deE2(),
          estado,
          motivoRechazo: 'MotivoParaE2Zq',
          campos: { nivel_crol: 'AVANZADO', observaciones: `DeE2${estado}Zq` },
        });
      }

      const { respuesta, cuerpo } = await evaluacionesDeE1();

      expect(cuerpo.miEvaluacionDelMes).toBeNull();
      expect(cuerpo.evaluaciones).toMatchObject([{ observaciones: 'ConfirmadaDeE2Zq', esMia: false }]);
      expect(cuerpo.estilos).toEqual({ crol: null, espalda: null, pecho: 'BASICO', mariposa: null });
      sinNinguno(
        respuesta.texto,
        ['DeE2PENDIENTE', 'DeE2RECHAZADA', 'DeE2REEMPLAZADA', 'MotivoParaE2Zq', ...secretaria()],
        'evaluaciones de E1',
      );
    });
  });

  describe('la recomendación de nivel', () => {
    const recomendar = (entrenadorId: string, sobre: Record<string, unknown> = {}) =>
      crearRecomendacionPendiente(A(), { alumnoId: x2.alumnoId, entrenadorId }, sobre);
    const resueltaPorS = (estado: string, rechazo: string | null = null) => ({
      estado,
      resuelta_por: esc.e.secretariaA.id,
      resuelta_en: CREADA_EN,
      motivo_rechazo: rechazo,
    });

    it('con una pendiente de E2, E1 no tiene recomendacion y sabe solo el nivel propuesto', async () => {
      exigir();
      await recomendar(esc.E2.id, { motivo: 'MotivoDeE2Zq' });

      const { respuesta, cuerpo } = await evaluacionesDeE1();

      expect(cuerpo.recomendacion).toBeNull();
      expect(cuerpo.pendienteDeOtro).toEqual({ nivelPropuesto: 'INTERMEDIO' });
      sinNinguno(respuesta.texto, ['MotivoDeE2Zq', esc.E2.nombres, esc.E2.apellidos, esc.E2.id], 'pendiente de E2');
    });

    it('E1 ve su recomendación rechazada con el motivo, aunque E2 tenga una pendiente, y no ve quién la resolvió', async () => {
      exigir();
      await recomendar(esc.E1.id, { motivo: 'MiMotivoZq', ...resueltaPorS('RECHAZADA', 'MiRechazoDeNivelZq') });
      await recomendar(esc.E2.id, { motivo: 'MotivoDeE2Zq', nivel_propuesto: 'BASICO' });

      const { respuesta, cuerpo } = await evaluacionesDeE1();

      expect(cuerpo.recomendacion).toMatchObject({
        estado: 'RECHAZADA',
        motivo: 'MiMotivoZq',
        motivoRechazo: 'MiRechazoDeNivelZq',
      });
      expect(cuerpo.pendienteDeOtro).toEqual({ nivelPropuesto: 'BASICO' });
      sinNinguno(respuesta.texto, ['MotivoDeE2Zq', ...secretaria()], 'recomendación de E1');
    });

    it('con la suya pendiente, pendienteDeOtro es null', async () => {
      exigir();
      await recomendar(esc.E1.id, { motivo: 'MiPendienteZq' });

      const { cuerpo } = await evaluacionesDeE1();

      expect(cuerpo.recomendacion).toMatchObject({ estado: 'PENDIENTE', motivo: 'MiPendienteZq' });
      expect(cuerpo.pendienteDeOtro).toBeNull();
    });

    it('de E2 no ve recomendaciones resueltas: ni el rechazo ni su motivo', async () => {
      exigir();
      await recomendar(esc.E2.id, { motivo: 'MotivoDeE2Zq', ...resueltaPorS('RECHAZADA', 'RechazoDeE2Zq') });
      await recomendar(esc.E2.id, { motivo: 'OtroDeE2Zq', ...resueltaPorS('APROBADA') });

      const { respuesta, cuerpo } = await evaluacionesDeE1();

      expect([cuerpo.recomendacion, cuerpo.pendienteDeOtro]).toEqual([null, null]);
      sinNinguno(respuesta.texto, ['MotivoDeE2Zq', 'RechazoDeE2Zq', 'OtroDeE2Zq'], 'recomendaciones de E2');
    });
  });

  describe('los comentarios', () => {
    interface ComentarioApi {
      texto: string;
      estado: string;
    }
    const comentariosDe = (respuesta: RespuestaApi): ComentarioApi[] => {
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      return (respuesta.body as unknown as { comentarios: ComentarioApi[] }).comentarios;
    };

    it('E1 ve los suyos en cualquier estado, con el motivo del rechazo y de la anulación, y de E2 solo los confirmados', async () => {
      exigir();
      const estados = ['PENDIENTE', 'CONFIRMADA', 'RECHAZADA', 'ANULADA'] as const;
      for (const [indice, estado] of estados.entries()) {
        const creadoEn = new Date(Date.UTC(2026, 10, 2 + indice, 15));
        await insertarComentario({
          ...deE1(),
          estado,
          creadoEn,
          texto: `Mio${estado}Zq`,
          motivoRechazo: 'MiMotivoDeRechazoZq',
          motivoAnulacion: 'MiMotivoDeAnulacionZq',
        });
        await insertarComentario({
          ...deE2(),
          estado,
          creadoEn,
          texto: `DeE2${estado}Zq`,
          motivoRechazo: 'MotivoDeE2RechazoZq',
          motivoAnulacion: 'MotivoDeE2AnulacionZq',
        });
      }

      const respuesta = await leerMisComentarios(ctx, sesiones.e1, x2.alumnoId);
      const comentarios = comentariosDe(respuesta);

      expect(Object.fromEntries(comentarios.map((c) => [c.texto, c.estado]))).toEqual({
        MioPENDIENTEZq: 'PENDIENTE',
        MioCONFIRMADAZq: 'CONFIRMADA',
        MioRECHAZADAZq: 'RECHAZADA',
        MioANULADAZq: 'ANULADA',
        DeE2CONFIRMADAZq: 'CONFIRMADA',
      });
      const con = (texto: string) => JSON.stringify(comentarios.find((c) => c.texto === texto));
      expect(con('MioRECHAZADAZq')).toContain('MiMotivoDeRechazoZq');
      expect(con('MioANULADAZq')).toContain('MiMotivoDeAnulacionZq');
      sinNinguno(
        respuesta.texto,
        ['DeE2PENDIENTE', 'DeE2RECHAZADA', 'DeE2ANULADA', 'MotivoDeE2', ...secretaria()],
        'comentarios de E1',
      );
    });

    it('cada entrenador ve lo suyo: E2 no ve el pendiente de E1', async () => {
      exigir();
      await insertarComentario({ ...deE1(), texto: 'SoloDeE1Zq' });
      await insertarComentario({ ...deE2(), texto: 'SoloDeE2Zq' });

      const deLaE1 = comentariosDe(await leerMisComentarios(ctx, sesiones.e1, x2.alumnoId));
      const deLaE2 = comentariosDe(await leerMisComentarios(ctx, sesiones.e2, x2.alumnoId));

      expect(deLaE1.map((c) => c.texto)).toEqual(['SoloDeE1Zq']);
      expect(deLaE2.map((c) => c.texto)).toEqual(['SoloDeE2Zq']);
    });
  });
});
