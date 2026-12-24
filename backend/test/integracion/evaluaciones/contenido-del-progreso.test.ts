import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_012,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  CREADA_EN,
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  RUTA_BANDEJA,
  rutaEvaluaciones,
  rutaProgresoDelPersonal,
} from '../../utilidades/escenario-evaluaciones';
import { clavesDe, grabarSentencias, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterios 12, 16 y 24 de la 013 (pruebas obligatorias, no críticas, HU-21, RN-18, DR-3, DR-9): el contenido de las tres lecturas del progreso y de la bandeja. El progreso del entrenador trae `mesEnCurso`, `alumno`,
// `estilos`, `miEvaluacionDelMes`, `evaluaciones` (todas las confirmadas, de cualquier entrenador y mes, de la más reciente a la más antigua, con `esMia`), la recomendación más reciente del entrenador de la sesión y, desde la 041a (criterio 27), `pendienteDeOtro`; el de recepción trae las
// evaluaciones sin `esMia` y todas las recomendaciones con quién la resolvió; la bandeja, las pendientes de la más antigua a la más nueva.
// Lecturas elegidas: una lectura es de solo lectura y sin bloqueos (ninguna sentencia de la petición bloquea ni escribe); el alumno A1 tiene clases de E1 y de E2 (es de los dos), dos evaluaciones de noviembre y una de octubre, y
// tres recomendaciones (una rechazada y vieja, una aprobada y la más nueva, pendiente); el orden dentro del mes es `actualizado_en` descendente.

describe('el contenido del progreso y de la bandeja (criterios 12, 16 y 24)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let a1: AlumnoDeAsistencia;
  let a2: AlumnoDeAsistencia;

  const A = () => esc.e.A.id;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    a1 = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id], nombres: 'Alma', apellidos: 'ProgresoUnoZq' });
    a2 = await crearAlumnoDe012(esc, { claseIds: [esc.c1b.id], nombres: 'Bruno', apellidos: 'ProgresoDosZq' });
    // A1: noviembre de E1 (más vieja), noviembre de E2 (corregida después) y octubre de E1.
    await crearEvaluacionSembrada(
      A(),
      { alumnoId: a1.alumnoId, entrenadorId: esc.E1.id },
      {
        nivel_crol: 'INTERMEDIO',
        tiempo_25m_cs: 1845,
        tiempo_50m_cs: 6530,
        observaciones: 'ObsDeE1Noviembre',
        actualizado_en: new Date('2026-11-10T15:00:00.000Z'),
      },
    );
    await crearEvaluacionSembrada(
      A(),
      { alumnoId: a1.alumnoId, entrenadorId: esc.E2.id },
      {
        nivel_crol: 'AVANZADO',
        resistencia: 'BASICO',
        observaciones: 'ObsDeE2Noviembre',
        actualizado_en: new Date('2026-11-12T15:00:00.000Z'),
      },
    );
    await crearEvaluacionSembrada(
      A(),
      { alumnoId: a1.alumnoId, entrenadorId: esc.E1.id },
      {
        mes: 10,
        nivel_crol: null,
        nivel_espalda: 'BASICO',
        respiracion: 'INTERMEDIO',
        observaciones: 'ObsDeE1Octubre',
      },
    );
    // Recomendaciones de A1: una rechazada (la más vieja), una aprobada y una pendiente (la más nueva).
    await crearRecomendacionPendiente(
      A(),
      { alumnoId: a1.alumnoId, entrenadorId: esc.E1.id },
      {
        nivel_actual: 'BASICO',
        nivel_propuesto: 'INTERMEDIO',
        motivo: 'La rechazada',
        estado: 'RECHAZADA',
        resuelta_por: esc.e.secretariaA.id,
        resuelta_en: new Date('2026-09-02T15:00:00.000Z'),
        motivo_rechazo: 'Todavía no domina la respiración',
        creado_en: new Date('2026-09-01T15:00:00.000Z'),
        actualizado_en: new Date('2026-09-02T15:00:00.000Z'),
      },
    );
    await crearRecomendacionPendiente(
      A(),
      { alumnoId: a1.alumnoId, entrenadorId: esc.E2.id },
      {
        nivel_actual: 'INTERMEDIO',
        nivel_propuesto: 'AVANZADO',
        motivo: 'La aprobada',
        estado: 'APROBADA',
        resuelta_por: esc.e.adminA.id,
        resuelta_en: new Date('2026-10-02T15:00:00.000Z'),
        creado_en: new Date('2026-10-01T15:00:00.000Z'),
        actualizado_en: new Date('2026-10-02T15:00:00.000Z'),
      },
    );
    await crearRecomendacionPendiente(
      A(),
      { alumnoId: a1.alumnoId, entrenadorId: esc.E2.id },
      { nivel_actual: 'AVANZADO', nivel_propuesto: 'INTERMEDIO', motivo: 'La pendiente de E2', creado_en: CREADA_EN },
    );
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, cookie: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });

  describe('GET /api/mis-alumnos/{id}/evaluaciones (criterio 12)', () => {
    it('trae exactamente mesEnCurso, alumno, estilos, miEvaluacionDelMes, evaluaciones, recomendacion y pendienteDeOtro, sin ningún id más que el del alumno', async () => {
      const respuesta = await pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e1);

      expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
      const cuerpo = respuesta.body as Record<string, unknown>;
      expect(Object.keys(cuerpo).sort()).toEqual(
        [
          'alumno',
          'estilos',
          'evaluaciones',
          'mesEnCurso',
          'miEvaluacionDelMes',
          'pendienteDeOtro',
          'recomendacion',
        ].sort(),
      );
      expect(cuerpo['mesEnCurso']).toBe('2026-11');
      expect(cuerpo['alumno']).toEqual({
        id: a1.alumnoId,
        nombres: 'Alma',
        apellidos: 'ProgresoUnoZq',
        nivel: 'AVANZADO',
      });
      expect(
        clavesDe(cuerpo).filter((clave) => /id$/i.test(clave)),
        'solo el id del alumno',
      ).toEqual(['id']);
    });

    it('evaluaciones: todas las del alumno, de cualquier entrenador y mes, de la más reciente a la más antigua (en el mes, la de actualizadaEn mayor primero), con quién y esMia', async () => {
      const respuesta = await pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e1);

      const evaluaciones = respuesta.body?.['evaluaciones'] as {
        mes: string;
        observaciones: string;
        esMia: boolean;
        entrenador: { nombres: string; apellidos: string };
        actualizadaEn: string;
      }[];
      expect(evaluaciones.map((evaluacion) => evaluacion.observaciones)).toEqual([
        'ObsDeE2Noviembre',
        'ObsDeE1Noviembre',
        'ObsDeE1Octubre',
      ]);
      expect(evaluaciones.map((evaluacion) => evaluacion.mes)).toEqual(['2026-11', '2026-11', '2026-10']);
      expect(evaluaciones.map((evaluacion) => evaluacion.esMia)).toEqual([false, true, true]);
      expect(evaluaciones[0]?.entrenador).toEqual({ nombres: esc.E2.nombres, apellidos: esc.E2.apellidos });
      expect(evaluaciones[0]?.actualizadaEn).toBe('2026-11-12T15:00:00.000Z');
      expect(evaluaciones[1]).toMatchObject({
        crol: 'INTERMEDIO',
        tiempo25m: 1845,
        tiempo50m: 6530,
        resistencia: null,
      });
    });

    it('miEvaluacionDelMes es la de E1 de noviembre para E1, la de E2 para E2 y null para quien no evaluó', async () => {
      const deE1 = await pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e1);
      const deE2 = await pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e2);
      const sinEvaluar = await pedir(rutaEvaluaciones(a2.alumnoId), sesiones.e1);

      expect((deE1.body?.['miEvaluacionDelMes'] as { observaciones: string }).observaciones).toBe('ObsDeE1Noviembre');
      expect((deE2.body?.['miEvaluacionDelMes'] as { observaciones: string }).observaciones).toBe('ObsDeE2Noviembre');
      expect(sinEvaluar.body?.['miEvaluacionDelMes']).toBeNull();
      expect(sinEvaluar.body?.['evaluaciones']).toEqual([]);
      expect(sinEvaluar.body?.['recomendacion']).toBeNull();
      expect(sinEvaluar.body?.['estilos']).toEqual({ crol: null, espalda: null, pecho: null, mariposa: null });
    });

    it('estilos: el nivel actual de cada estilo (el mes manda y, dentro del mes, la corregida después; un estilo sin evaluar conserva el anterior)', async () => {
      const respuesta = await pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e1);

      expect(respuesta.body?.['estilos']).toEqual({ crol: 'AVANZADO', espalda: 'BASICO', pecho: null, mariposa: null });
    });

    it('recomendacion: la del entrenador de la sesión; de la pendiente de otro solo llega el nivel propuesto, en pendienteDeOtro (041a, criterio 27)', async () => {
      const comoE1 = await pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e1);
      const comoE2 = await pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e2);

      expect(Object.keys(comoE1.body?.['recomendacion'] as object).sort()).toEqual(
        [
          'creadaEn',
          'esMia',
          'estado',
          'motivo',
          'motivoRechazo',
          'nivelActual',
          'nivelPropuesto',
          'resueltaEn',
        ].sort(),
      );
      expect(comoE1.body?.['recomendacion']).toEqual({
        estado: 'RECHAZADA',
        nivelActual: 'BASICO',
        nivelPropuesto: 'INTERMEDIO',
        motivo: 'La rechazada',
        motivoRechazo: 'Todavía no domina la respiración',
        creadaEn: '2026-09-01T15:00:00.000Z',
        resueltaEn: '2026-09-02T15:00:00.000Z',
        esMia: true,
      });
      expect(comoE1.body?.['pendienteDeOtro']).toEqual({ nivelPropuesto: 'INTERMEDIO' });
      expect(comoE1.texto).not.toContain('La pendiente de E2');
      expect(comoE2.body?.['recomendacion']).toEqual({
        estado: 'PENDIENTE',
        nivelActual: 'AVANZADO',
        nivelPropuesto: 'INTERMEDIO',
        motivo: 'La pendiente de E2',
        motivoRechazo: null,
        creadaEn: CREADA_EN.toISOString(),
        resueltaEn: null,
        esMia: true,
      });
      expect(comoE2.body?.['pendienteDeOtro']).toBeNull();
    });

    it('es de solo lectura y sin bloqueos: ninguna sentencia bloquea ni escribe y ninguna tabla cambia', async () => {
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

      const { resultado, sentencias } = await grabarSentencias(() => pedir(rutaEvaluaciones(a1.alumnoId), sesiones.e1));

      expect(resultado.status).toBe(200);
      expect(
        sentencias.filter((sentencia) => /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b/i.test(sentencia)),
      ).toEqual([]);
      expect(sentencias.filter((sentencia) => /^\s*(insert|update|delete|truncate|merge)\b/i.test(sentencia))).toEqual(
        [],
      );
      expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
    });
  });

  describe('GET /api/alumnos/{id}/progreso (criterio 24)', () => {
    it('trae exactamente mesEnCurso, alumno, estilos, evaluaciones (sin esMia) y recomendaciones', async () => {
      const respuesta = await pedir(rutaProgresoDelPersonal(a1.alumnoId), sesiones.secretaria);

      expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
      const cuerpo = respuesta.body as Record<string, unknown>;
      expect(Object.keys(cuerpo).sort()).toEqual([
        'alumno',
        'estilos',
        'evaluaciones',
        'mesEnCurso',
        'recomendaciones',
      ]);
      expect(cuerpo['alumno']).toEqual({
        id: a1.alumnoId,
        nombres: 'Alma',
        apellidos: 'ProgresoUnoZq',
        nivel: 'AVANZADO',
      });
      const evaluaciones = cuerpo['evaluaciones'] as Record<string, unknown>[];
      expect(evaluaciones).toHaveLength(3);
      for (const evaluacion of evaluaciones) expect(Object.keys(evaluacion)).not.toContain('esMia');
      expect(evaluaciones.map((evaluacion) => evaluacion['observaciones'])).toEqual([
        'ObsDeE2Noviembre',
        'ObsDeE1Noviembre',
        'ObsDeE1Octubre',
      ]);
    });

    it('recomendaciones: todas, de la más nueva a la más vieja, con quién recomendó y quién resolvió (por nombre)', async () => {
      for (const cookie of [sesiones.secretaria, sesiones.admin]) {
        const respuesta = await pedir(rutaProgresoDelPersonal(a1.alumnoId), cookie);

        const recomendaciones = respuesta.body?.['recomendaciones'] as {
          id: string;
          estado: string;
          motivo: string;
          motivoRechazo: string | null;
          entrenador: { nombres: string; apellidos: string };
          resueltaPor: { nombres: string; apellidos: string } | null;
          resueltaEn: string | null;
        }[];
        expect(recomendaciones.map((recomendacion) => recomendacion.estado)).toEqual([
          'PENDIENTE',
          'APROBADA',
          'RECHAZADA',
        ]);
        expect(recomendaciones[0]).toMatchObject({
          motivo: 'La pendiente de E2',
          resueltaPor: null,
          resueltaEn: null,
          entrenador: { nombres: esc.E2.nombres, apellidos: esc.E2.apellidos },
        });
        expect(recomendaciones[1]?.resueltaPor).toEqual({
          nombres: esc.e.adminA.nombres,
          apellidos: esc.e.adminA.apellidos,
        });
        expect(recomendaciones[2]).toMatchObject({
          motivoRechazo: 'Todavía no domina la respiración',
          resueltaPor: { nombres: esc.e.secretariaA.nombres, apellidos: esc.e.secretariaA.apellidos },
          entrenador: { nombres: esc.E1.nombres, apellidos: esc.E1.apellidos },
        });
        expect(Object.keys(recomendaciones[2] ?? {}).sort()).toEqual(
          [
            'creadaEn',
            'entrenador',
            'estado',
            'id',
            'motivo',
            'motivoRechazo',
            'nivelActual',
            'nivelPropuesto',
            'resueltaEn',
            'resueltaPor',
          ].sort(),
        );
      }
    });

    it('un alumno sin evaluaciones ni recomendaciones trae listas vacías y los cuatro estilos en null', async () => {
      const respuesta = await pedir(rutaProgresoDelPersonal(a2.alumnoId), sesiones.secretaria);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({
        mesEnCurso: '2026-11',
        alumno: { id: a2.alumnoId, nombres: 'Bruno', apellidos: 'ProgresoDosZq', nivel: 'AVANZADO' },
        estilos: { crol: null, espalda: null, pecho: null, mariposa: null },
        evaluaciones: [],
        recomendaciones: [],
      });
    });

    it('un alumno INACTIVO conserva su historial para recepción', async () => {
      const inactivo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });
      await crearEvaluacionSembrada(
        A(),
        { alumnoId: inactivo.alumnoId, entrenadorId: esc.E1.id },
        { observaciones: 'ObsDelInactivo' },
      );

      const delInactivo = await pedir(rutaProgresoDelPersonal(inactivo.alumnoId), sesiones.admin);

      expect(delInactivo.status, delInactivo.texto.slice(0, 300)).toBe(200);
      expect(delInactivo.texto).toContain('ObsDelInactivo');
    });
  });

  describe('GET /api/cambios-de-nivel (criterio 16)', () => {
    it('trae las pendientes de la más antigua a la más nueva, con el alumno, los niveles, el motivo, quién recomienda y cuándo; lo resuelto no sale', async () => {
      const pendienteDeA2 = await crearRecomendacionPendiente(
        A(),
        { alumnoId: a2.alumnoId, entrenadorId: esc.E1.id },
        { motivo: 'La pendiente más vieja', creado_en: new Date('2026-11-05T15:00:00.000Z') },
      );

      const respuesta = await pedir(RUTA_BANDEJA, sesiones.secretaria);

      expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['hayMas', 'pendientes']);
      expect(respuesta.body?.['hayMas']).toBe(false);
      const pendientes = respuesta.body?.['pendientes'] as Record<string, unknown>[];
      expect(pendientes.map((pendiente) => pendiente['motivo'])).toEqual([
        'La pendiente más vieja',
        'La pendiente de E2',
      ]);
      expect(pendientes[0]).toEqual({
        id: pendienteDeA2,
        alumno: { id: a2.alumnoId, nombres: 'Bruno', apellidos: 'ProgresoDosZq', nivel: 'AVANZADO' },
        nivelActual: 'AVANZADO',
        nivelPropuesto: 'INTERMEDIO',
        motivo: 'La pendiente más vieja',
        entrenador: { nombres: esc.E1.nombres, apellidos: esc.E1.apellidos },
        creadaEn: '2026-11-05T15:00:00.000Z',
      });
      expect(clavesDe(respuesta.body)).not.toContain('dni');
    });

    it('los parámetros de consulta se ignoran: la respuesta es la misma con ?estado=, ?limite= y ?alumnoId=', async () => {
      const base = await pedir(RUTA_BANDEJA, sesiones.secretaria);

      for (const consulta of [
        '?estado=APROBADA',
        '?limite=0',
        `?alumnoId=${a2.alumnoId}`,
        '?pagina=2&entrenadorId=x',
      ]) {
        const con = await pedir(`${RUTA_BANDEJA}${consulta}`, sesiones.secretaria);

        expect([con.status, con.texto], consulta).toEqual([200, base.texto]);
      }
    });

    it('con más de 200 pendientes trae las 200 más antiguas y hayMas en true (DT-21); con exactamente 200, hayMas en false', async () => {
      const total = 201;
      const ids: string[] = [];
      for (let i = 0; i < total; i += 1) {
        const alumno = await crearAlumnoDe012(esc, {
          claseIds: [esc.c1.id],
          nombres: `Alumno${i}`,
          apellidos: 'DeLaBandejaZq',
        });
        // La pendiente de A1 (CREADA_EN, 10/11) es más nueva que estas, que van del 1/10 en adelante, un minuto cada una.
        ids.push(
          await crearRecomendacionPendiente(
            A(),
            { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
            { motivo: `Pendiente ${i}`, creado_en: new Date(Date.UTC(2026, 9, 1, 15, i)) },
          ),
        );
      }

      const con201 = await pedir(RUTA_BANDEJA, sesiones.secretaria);

      const pendientes = con201.body?.['pendientes'] as { id: string }[];
      expect(pendientes).toHaveLength(200);
      expect(con201.body?.['hayMas']).toBe(true);
      expect(
        pendientes.map((pendiente) => pendiente.id),
        'las más antiguas, en orden',
      ).toEqual(ids.slice(0, 200));

      // Se rechaza una (con 201 + la de A1 = 202 pendientes; con 200 en total quedan justo 200).
      const rechazo = await pedirCrudo(ctx.app, 'POST', `/api/cambios-de-nivel/${ids[0]}/rechazo`, {
        cookie: sesiones.secretaria,
        cuerpo: { motivo: 'Para dejar justo 200' },
      });
      const quitarOtra = await pedirCrudo(ctx.app, 'POST', `/api/cambios-de-nivel/${ids[1]}/rechazo`, {
        cookie: sesiones.secretaria,
        cuerpo: { motivo: 'Para dejar justo 200' },
      });
      expect([rechazo.status, quitarOtra.status]).toEqual([200, 200]);
      const con200 = await pedir(RUTA_BANDEJA, sesiones.secretaria);
      expect((con200.body?.['pendientes'] as unknown[]).length).toBe(200);
      expect(con200.body?.['hayMas']).toBe(false);
    }, 180_000);

    it('una academia sin pendientes recibe la lista vacía y hayMas en false', async () => {
      const otra = await prepararEscenarioDelEntrenador(ctx);
      const cookie = sesionesDe012(ctx, otra, AHORA_012).secretaria;

      const respuesta = await pedir(RUTA_BANDEJA, cookie);

      expect(respuesta.body).toEqual({ pendientes: [], hayMas: false });
    });
  });
});
