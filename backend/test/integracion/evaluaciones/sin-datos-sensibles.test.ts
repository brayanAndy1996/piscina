// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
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
  CREADA_EN,
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  exigirFuncionalidadDe013,
  RUTA_BANDEJA,
  RUTA_MI_PROGRESO,
  rutaEvaluaciones,
  rutaProgresoDelPersonal,
} from '../../utilidades/escenario-evaluaciones';
import { FORMATO_UUID, pedirCrudo, sembrarDatosSensibles } from '../../utilidades/escenario-panel';

// Criterio 22 (crítico, RNF-05, Ley 29733, DR-1 de 011, DR-1 de 012): con textos únicos sembrados (DNI, fecha de nacimiento, teléfono, correo, dirección y grado del alumno; apoderado; ficha médica; QR; foto; un pago con número de operación; el DNI y el correo del entrenador; el motivo de un rechazo de pago):
//   - `GET /api/mi-panel/progreso` no lleva ningún id (de alumno, evaluación, recomendación o entrenador), ni recomendaciones (DR-8), ni `actualizadaEn`, ni ninguno de esos textos;
//   - las rutas del entrenador, la bandeja y el progreso de recepción no llevan ninguno de esos textos, ni el DNI del alumno o del entrenador, ni quién resolvió una recomendación (salvo `resueltaPor` en el progreso de recepción).
// Lecturas estrictas elegidas: se siembran dos alumnos de E1 con todos los datos sensibles (X, con una evaluación y una recomendación `RECHAZADA` resuelta por la secretaria; Y, con una recomendación `PENDIENTE`), así que cada respuesta también se contrasta con los datos del otro; «ningún id» es que el texto de la respuesta no contiene ningún UUID (`FORMATO_UUID`); en las demás rutas, los únicos ids que pueden salir son el del alumno de la dirección (y, en la bandeja, el del alumno y el de
// la recomendación) y ninguno de los demás identificadores sembrados (usuario del alumno, matrícula, solicitud, clase, plan, secretaria, entrenador, códigos y token de seguimiento, token del QR) ni de las recomendaciones y evaluaciones que la respuesta no define como ids; la ficha del alumno no es parte de estas respuestas: el DNI del apoderado, su correo, su teléfono, la ficha médica, la dirección, el correo y el teléfono del alumno, la foto, los consentimientos, los pagos y los motivos no salen en ninguna de las cuatro; el nombre de quien resolvió (la secretaria) solo sale en el progreso de
// recepción; las observaciones de las evaluaciones, el motivo de la recomendación y el motivo del rechazo SÍ son lo que las rutas muestran (control de que la respuesta trae datos).

describe('lo que no llevan las respuestas nuevas (criterio 22)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let x: AlumnoDeAsistencia;
  let y: AlumnoDeAsistencia;
  let solicitudDeY = '';
  let sensibles: { textos: string[]; identificadores: string[] };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    const A = esc.e.A.id;
    x = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      fechaNacimiento: '2013-08-17',
      nombres: 'Ximena',
      apellidos: 'ConDatosXZq',
    });
    y = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1b.id],
      conApoderado: true,
      fechaNacimiento: '2012-02-20',
      nombres: 'Yago',
      apellidos: 'ConDatosYZq',
    });
    for (const alumno of [x, y]) {
      await ejecutarComo(
        'propietario',
        `UPDATE alumnos SET grado_colegio = 'SECUNDARIA_4'::grado_colegio WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A, alumno.alumnoId],
        { academiaId: A },
      );
    }
    const deX = await sembrarDatosSensibles(esc, x, { n: 1, conApoderado: true });
    const deY = await sembrarDatosSensibles(esc, y, { n: 2, conApoderado: true });
    sensibles = {
      textos: [...deX.textos, ...deY.textos, '2013-08-17', '2012-02-20', 'SECUNDARIA_4'],
      identificadores: [...deX.identificadores, ...deY.identificadores],
    };
    await crearEvaluacionSembrada(
      A,
      { alumnoId: x.alumnoId, entrenadorId: esc.E1.id },
      { observaciones: 'ObservacionDeE1Zq', nivel_crol: 'INTERMEDIO', tiempo_25m_cs: 1845 },
    );
    await crearRecomendacionPendiente(
      A,
      { alumnoId: x.alumnoId, entrenadorId: esc.E1.id },
      {
        motivo: 'MotivoDeLaRecomendacionXZq',
        estado: 'RECHAZADA',
        resuelta_por: esc.e.secretariaA.id,
        resuelta_en: CREADA_EN,
        motivo_rechazo: 'MotivoDelRechazoZq',
      },
    );
    solicitudDeY = await crearRecomendacionPendiente(
      A,
      { alumnoId: y.alumnoId, entrenadorId: esc.E1.id },
      { motivo: 'MotivoDeLaRecomendacionYZq' },
    );
    await exigirFuncionalidadDe013(ctx);
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, cookie: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });
  /** Los DNI que ninguna respuesta lleva: el de los dos alumnos, el del entrenador y los de recepción. */
  const dnis = () => [x.dni, y.dni, esc.E1.dni, esc.E2.dni, esc.e.secretariaA.dni, esc.e.adminA.dni];
  /** Los textos sembrados y los DNI, menos lo que la ruta muestra a propósito. */
  const prohibidos = (propios: readonly string[] = []) => [
    ...sensibles.textos.filter((texto) => !propios.includes(texto)),
    ...dnis(),
  ];
  /** Los identificadores sembrados, menos los que la ruta sí lleva (el del alumno de la dirección, por ejemplo). */
  const identificadoresSin = (propios: readonly string[]) =>
    sensibles.identificadores.filter((id) => !propios.includes(id));

  it('GET /api/mi-panel/progreso: ningún id (ni de alumno, ni de evaluación, ni de recomendación, ni de entrenador), ninguna recomendación, ni actualizadaEn, ni ninguno de los textos sembrados', async () => {
    const respuesta = await pedir(RUTA_MI_PROGRESO, x.cookie);

    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    expect(respuesta.texto, 'trae datos: la observación de la evaluación').toContain('ObservacionDeE1Zq');
    expect(respuesta.texto, 'ningún id').not.toMatch(FORMATO_UUID);
    expect(respuesta.texto, 'ni actualizadaEn').not.toMatch(/actualizadaEn|actualizado_en/);
    expect(respuesta.texto, 'ni recomendaciones (DR-8)').not.toMatch(/recomendaci|esMia|resuelt|motivoRechazo/i);
    for (const motivo of ['MotivoDeLaRecomendacionXZq', 'MotivoDelRechazoZq', 'MotivoDeLaRecomendacionYZq']) {
      expect(respuesta.texto, motivo).not.toContain(motivo);
    }
    sinNinguno(respuesta.texto, prohibidos(), 'progreso del alumno');
    sinNinguno(respuesta.texto, identificadoresSin([]), 'progreso del alumno');
    sinNinguno(
      respuesta.texto,
      [esc.e.secretariaA.nombres, esc.e.secretariaA.apellidos],
      'progreso del alumno (quién resolvió)',
    );
  });

  it('GET /api/mis-alumnos/{id}/evaluaciones (entrenador): ninguno de los textos sembrados, ni el DNI del alumno o del entrenador, ni quién resolvió la recomendación', async () => {
    const respuesta = await pedir(rutaEvaluaciones(x.alumnoId), sesiones.e1);

    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    expect(respuesta.texto, 'trae datos: la observación y el motivo de la recomendación').toContain(
      'ObservacionDeE1Zq',
    );
    expect(respuesta.texto).toContain('MotivoDeLaRecomendacionXZq');
    expect(respuesta.texto).toContain('MotivoDelRechazoZq');
    sinNinguno(respuesta.texto, prohibidos(), 'progreso para el entrenador');
    sinNinguno(respuesta.texto, identificadoresSin([x.alumnoId]), 'progreso para el entrenador');
    sinNinguno(
      respuesta.texto,
      [esc.e.secretariaA.nombres, esc.e.secretariaA.apellidos, esc.e.secretariaA.id, 'resueltaPor'],
      'progreso para el entrenador (quién resolvió)',
    );
    sinNinguno(
      respuesta.texto,
      ['MotivoDeLaRecomendacionYZq', 'ConDatosYZq', y.alumnoId],
      'progreso para el entrenador (el otro alumno)',
    );
  });

  it('GET /api/cambios-de-nivel (bandeja): ninguno de los textos sembrados, ni el DNI del alumno o del entrenador, ni ids que no sean el del alumno y el de la recomendación', async () => {
    const respuesta = await pedir(RUTA_BANDEJA, sesiones.secretaria);

    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
    expect(respuesta.texto, 'trae datos: la pendiente de Y').toContain('MotivoDeLaRecomendacionYZq');
    expect(respuesta.texto).toContain('ConDatosYZq');
    expect(respuesta.texto, 'lleva el id de la recomendación y el del alumno').toContain(solicitudDeY);
    expect(respuesta.texto).toContain(y.alumnoId);
    sinNinguno(respuesta.texto, prohibidos(), 'bandeja');
    sinNinguno(respuesta.texto, identificadoresSin([y.alumnoId]), 'bandeja');
    sinNinguno(
      respuesta.texto,
      ['MotivoDeLaRecomendacionXZq', 'MotivoDelRechazoZq', x.alumnoId, 'ConDatosXZq', 'ObservacionDeE1Zq'],
      'bandeja (lo resuelto y lo del otro alumno)',
    );
    sinNinguno(respuesta.texto, [esc.e.secretariaA.id, 'resueltaPor'], 'bandeja (quién resolvió)');
  });

  it('GET /api/alumnos/{id}/progreso (recepción): ninguno de los textos sembrados ni el DNI de nadie; sí quién resolvió (resueltaPor) con su nombre, pero no su id ni su DNI', async () => {
    for (const cookie of [sesiones.admin, sesiones.secretaria]) {
      const respuesta = await pedir(rutaProgresoDelPersonal(x.alumnoId), cookie);

      expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
      expect(respuesta.texto, 'trae datos: la observación, el motivo y el rechazo').toContain('ObservacionDeE1Zq');
      expect(respuesta.texto).toContain('MotivoDeLaRecomendacionXZq');
      expect(respuesta.texto).toContain('MotivoDelRechazoZq');
      expect(respuesta.texto, 'resueltaPor lleva el nombre de quien resolvió').toContain(esc.e.secretariaA.apellidos);
      sinNinguno(respuesta.texto, prohibidos(), 'progreso de recepción');
      sinNinguno(respuesta.texto, identificadoresSin([x.alumnoId]), 'progreso de recepción');
      sinNinguno(respuesta.texto, [esc.e.secretariaA.id], 'progreso de recepción (el id de quien resolvió)');
      sinNinguno(
        respuesta.texto,
        ['MotivoDeLaRecomendacionYZq', 'ConDatosYZq', y.alumnoId],
        'progreso de recepción (el otro alumno)',
      );
    }
  });
});
