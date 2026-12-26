// spec: 041-entrenador-aprobaciones (pruebas protegidas)
// Actualizada por la 041b (criterio 46): `totales` suma `FOTO`. Nada más cambia.
import { randomUUID } from 'node:crypto';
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
import { crearEvaluacionSembrada, crearRecomendacionPendiente } from '../../utilidades/escenario-evaluaciones';
import { camposConError, codigoDe, pedirCrudo, sembrarDatosSensibles } from '../../utilidades/escenario-panel';
import {
  exigirTablasDe041,
  insertarComentario,
  insertarPropuestaEvaluacion,
  RUTA_APROBACIONES,
} from '../../utilidades/propuestas-041';
import { bandejaDe } from '../../utilidades/propuestas-041-d';

// Criterio 22 de la 041a (crítico, D-43): una sola bandeja. `GET /api/aprobaciones?tipo=` responde con `bandejaDeAprobacionesSchema`: `pendientes` de la más antigua a la más nueva y luego por id,
// como mucho 200; `hayMas`; y `totales` de cada tipo. Cada una con `id`, `tipo`, `creadaEn`, el alumno, el entrenador y su contenido. Sin DNI ni ficha médica.
// Lecturas elegidas (la spec no precisa la forma): `totales` es `{ NIVEL, EVALUACION, COMENTARIO, FOTO }` (FOTO, desde la 041b, criterio 46) y cuenta todas las pendientes de la academia también cuando se filtra; `hayMas` es del filtro pedido;
// el contenido va plano para el nivel (`nivelActual`, `nivelPropuesto`, `motivo`, como en la 013) y el comentario (`texto`), y en `evaluacion` (mes y los nueve campos) y `confirmada` para la evaluación.

const EVALUACION = {
  nivel_crol: 'INTERMEDIO',
  nivel_espalda: 'BASICO',
  resistencia: 'INTERMEDIO',
  tiempo_25m_cs: 1845,
  observaciones: 'ObsPendienteDeLaBandejaZq',
};

describe('la bandeja única de aprobaciones (criterio 22 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let x1: AlumnoDeAsistencia;
  let x2: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    x1 = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      conApoderado: true,
      nombres: 'Xenia',
      apellidos: 'BandejaUnoZq',
    });
    x2 = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Ximo', apellidos: 'BandejaDosZq' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedir = (consulta = '', cookie: string = sesiones.secretaria) =>
    pedirCrudo(ctx.app, 'GET', `${RUTA_APROBACIONES}${consulta}`, { cookie });
  const bandeja = async (consulta = '', cookie?: string) => bandejaDe(await pedir(consulta, cookie));
  const hora = (minuto: number) => new Date(Date.UTC(2026, 10, 12, 15, minuto));

  /** Tres pendientes, una de cada tipo, escritas en el orden comentario → evaluación → nivel. */
  async function unaDeCada() {
    const comentario = await insertarComentario({
      academiaId: A(),
      alumnoId: x2.alumnoId,
      entrenadorId: esc.E2.id,
      texto: 'ComentarioPendienteDeLaBandejaZq',
      creadoEn: hora(1),
    });
    const evaluacion = await insertarPropuestaEvaluacion({
      academiaId: A(),
      alumnoId: x1.alumnoId,
      entrenadorId: esc.E1.id,
      campos: EVALUACION,
      creadoEn: hora(2),
    });
    const nivel = await crearRecomendacionPendiente(
      A(),
      { alumnoId: x2.alumnoId, entrenadorId: esc.E1.id },
      { motivo: 'MotivoDeLaBandejaZq', creado_en: hora(3), actualizado_en: hora(3) },
    );
    return { comentario, evaluacion, nivel };
  }

  it('sin nada pendiente responde la lista vacía, hayMas false y los cuatro totales en 0', async () => {
    expect(await bandeja()).toEqual({
      pendientes: [],
      hayMas: false,
      totales: { NIVEL: 0, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 },
    });
  });

  it('trae las tres clases de pendientes, de la más antigua a la más nueva, cada una con su alumno, su entrenador y su contenido', async () => {
    const { comentario, evaluacion, nivel } = await unaDeCada();

    const { pendientes, hayMas, totales } = await bandeja();

    expect(pendientes.map((una) => [una.id, una.tipo, una.creadaEn])).toEqual([
      [comentario, 'COMENTARIO', hora(1).toISOString()],
      [evaluacion, 'EVALUACION', hora(2).toISOString()],
      [nivel, 'NIVEL', hora(3).toISOString()],
    ]);
    expect(hayMas).toBe(false);
    expect(totales).toEqual({ NIVEL: 1, EVALUACION: 1, COMENTARIO: 1, FOTO: 0 });
    const alumnoX1 = { id: x1.alumnoId, nombres: 'Xenia', apellidos: 'BandejaUnoZq', nivel: 'AVANZADO' };
    const alumnoX2 = { id: x2.alumnoId, nombres: 'Ximo', apellidos: 'BandejaDosZq', nivel: 'AVANZADO' };
    const e1 = { nombres: esc.E1.nombres, apellidos: esc.E1.apellidos };
    expect(pendientes[0]).toMatchObject({
      alumno: alumnoX2,
      entrenador: { nombres: esc.E2.nombres, apellidos: esc.E2.apellidos },
      texto: 'ComentarioPendienteDeLaBandejaZq',
    });
    expect(pendientes[1]).toMatchObject({
      alumno: alumnoX1,
      entrenador: e1,
      evaluacion: {
        mes: '2026-11',
        crol: 'INTERMEDIO',
        espalda: 'BASICO',
        pecho: null,
        mariposa: null,
        resistencia: 'INTERMEDIO',
        respiracion: null,
        tiempo25m: 1845,
        tiempo50m: null,
        observaciones: 'ObsPendienteDeLaBandejaZq',
      },
      confirmada: null,
    });
    expect(pendientes[2]).toMatchObject({
      alumno: alumnoX2,
      entrenador: e1,
      nivelActual: 'AVANZADO',
      nivelPropuesto: 'INTERMEDIO',
      motivo: 'MotivoDeLaBandejaZq',
    });
  });

  it('el administrador ve la misma bandeja que la secretaria', async () => {
    await unaDeCada();

    const delAdmin = await pedir('', sesiones.admin);

    expect(delAdmin.status, delAdmin.texto.slice(0, 300)).toBe(200);
    expect(delAdmin.body).toEqual((await pedir()).body);
  });

  it('una evaluación trae en `confirmada` la que hoy está confirmada de ese alumno, mes y entrenador, y no la de otro entrenador ni la de otro mes', async () => {
    await crearEvaluacionSembrada(
      A(),
      { alumnoId: x1.alumnoId, entrenadorId: esc.E1.id },
      { nivel_crol: 'BASICO', observaciones: 'ConfirmadaDeE1Zq' },
    );
    await crearEvaluacionSembrada(
      A(),
      { alumnoId: x1.alumnoId, entrenadorId: esc.E2.id },
      { nivel_crol: 'AVANZADO', observaciones: 'ConfirmadaDeE2Zq' },
    );
    await crearEvaluacionSembrada(
      A(),
      { alumnoId: x1.alumnoId, entrenadorId: esc.E1.id },
      { mes: 10, nivel_crol: 'AVANZADO', observaciones: 'ConfirmadaDeOctubreZq' },
    );
    await insertarPropuestaEvaluacion({
      academiaId: A(),
      alumnoId: x1.alumnoId,
      entrenadorId: esc.E1.id,
      campos: EVALUACION,
    });

    const respuesta = await pedir();
    const { pendientes } = bandejaDe(respuesta);

    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]?.confirmada).toMatchObject({
      mes: '2026-11',
      crol: 'BASICO',
      observaciones: 'ConfirmadaDeE1Zq',
    });
    sinNinguno(respuesta.texto, ['ConfirmadaDeE2Zq', 'ConfirmadaDeOctubreZq'], 'bandeja');
  });

  it('no trae nada resuelto: confirmadas, rechazadas, reemplazadas, anuladas ni recomendaciones aprobadas o rechazadas, y los totales no las cuentan', async () => {
    const deX1 = { alumnoId: x1.alumnoId, entrenadorId: esc.E1.id, resueltaPor: esc.e.secretariaA.id };
    for (const estado of ['CONFIRMADA', 'RECHAZADA', 'REEMPLAZADA'] as const) {
      await insertarPropuestaEvaluacion({
        academiaId: A(),
        ...deX1,
        estado,
        campos: { observaciones: `Resuelta${estado}Zq` },
      });
    }
    for (const estado of ['CONFIRMADA', 'RECHAZADA', 'ANULADA'] as const) {
      await insertarComentario({ academiaId: A(), ...deX1, estado, texto: `ComentarioResuelto${estado}Zq` });
    }
    for (const estado of ['APROBADA', 'RECHAZADA']) {
      await crearRecomendacionPendiente(A(), deX1, {
        estado,
        resuelta_por: esc.e.secretariaA.id,
        resuelta_en: hora(5),
        motivo_rechazo: estado === 'RECHAZADA' ? 'Todavía no' : null,
      });
    }

    expect(await bandeja()).toEqual({
      pendientes: [],
      hayMas: false,
      totales: { NIVEL: 0, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 },
    });
  });

  it('con la misma hora de envío ordena por id, mezclando los tipos', async () => {
    const creadoEn = hora(1);
    const ids = [1, 2, 3, 4].map((n) => `${n}0000000-0000-4000-8000-${randomUUID().slice(-12)}`);
    await insertarComentario({
      academiaId: A(),
      id: ids[3],
      alumnoId: x1.alumnoId,
      entrenadorId: esc.E1.id,
      texto: 'Uno',
      creadoEn,
    });
    await crearRecomendacionPendiente(
      A(),
      { alumnoId: x1.alumnoId, entrenadorId: esc.E1.id },
      { id: ids[2], creado_en: creadoEn, actualizado_en: creadoEn },
    );
    await insertarPropuestaEvaluacion({
      academiaId: A(),
      id: ids[1],
      alumnoId: x1.alumnoId,
      entrenadorId: esc.E1.id,
      creadoEn,
    });
    await insertarComentario({
      academiaId: A(),
      id: ids[0],
      alumnoId: x2.alumnoId,
      entrenadorId: esc.E2.id,
      texto: 'Dos',
      creadoEn,
    });

    const { pendientes } = await bandeja();

    expect(pendientes.map((una) => una.id)).toEqual(ids);
  });

  it.each([
    ['NIVEL', 'nivel'],
    ['EVALUACION', 'evaluacion'],
    ['COMENTARIO', 'comentario'],
  ] as const)('con ?tipo=%s trae solo las de ese tipo y los totales siguen siendo de todos', async (tipo, clave) => {
    const sembradas = await unaDeCada();

    const { pendientes, hayMas, totales } = await bandeja(`?tipo=${tipo}`);

    expect(pendientes.map((una) => [una.id, una.tipo])).toEqual([[sembradas[clave], tipo]]);
    expect(hayMas).toBe(false);
    expect(totales).toEqual({ NIVEL: 1, EVALUACION: 1, COMENTARIO: 1, FOTO: 0 });
  });

  it.each([
    'tipo=OTRO',
    'tipo=',
    'tipo=nivel',
    'tipo=NIVEL,EVALUACION',
    'tipo=NIVEL&tipo=NIVEL',
    'tipo=NIVEL&tipo=COMENTARIO',
  ])('con ?%s responde 400 SOLICITUD_INVALIDA', async (consulta) => {
    const respuesta = await pedir(`?${consulta}`);

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(camposConError(respuesta)).toContain('tipo');
  });

  describe('el tope de 200', () => {
    /** `cuantos` comentarios pendientes de E1 sobre X1, del más antiguo al más nuevo, sembrados de una vez. */
    async function sembrarMuchos(cuantos: number): Promise<void> {
      await exigirTablasDe041();
      await ejecutarComo(
        'propietario',
        `INSERT INTO comentarios_alumno (id, academia_id, alumno_id, entrenador_id, texto, estado, clave_idempotencia, creado_en, actualizado_en)
         SELECT gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, 'Comentario en serie ' || n, 'PENDIENTE', gen_random_uuid(),
                $4::timestamptz + n * interval '1 second', $4::timestamptz + n * interval '1 second'
           FROM generate_series(1, $5::int) AS n`,
        [A(), x1.alumnoId, esc.E1.id, hora(0), cuantos],
        { academiaId: A() },
      );
    }

    it('con exactamente 200 pendientes las trae todas y hayMas es false', async () => {
      await sembrarMuchos(200);

      const { pendientes, hayMas, totales } = await bandeja();

      expect([pendientes.length, hayMas, totales.COMENTARIO]).toEqual([200, false, 200]);
    });

    it('con más de 200 trae las 200 más antiguas de todos los tipos, hayMas true y los totales completos; el filtro alcanza lo que quedó fuera', async () => {
      await sembrarMuchos(201);
      // La evaluación y el nivel son los más nuevos: quedan fuera de la primera página.
      const evaluacion = await insertarPropuestaEvaluacion({
        academiaId: A(),
        alumnoId: x2.alumnoId,
        entrenadorId: esc.E2.id,
        creadoEn: hora(30),
      });
      const nivel = await crearRecomendacionPendiente(
        A(),
        { alumnoId: x2.alumnoId, entrenadorId: esc.E1.id },
        { creado_en: hora(31), actualizado_en: hora(31) },
      );

      const todas = await bandeja();

      expect(todas.pendientes).toHaveLength(200);
      expect(todas.hayMas).toBe(true);
      expect(todas.totales).toEqual({ NIVEL: 1, EVALUACION: 1, COMENTARIO: 201, FOTO: 0 });
      expect(todas.pendientes[0]?.texto).toBe('Comentario en serie 1');
      expect(todas.pendientes[199]?.texto).toBe('Comentario en serie 200');

      const comentarios = await bandeja('?tipo=COMENTARIO');
      expect([comentarios.pendientes.length, comentarios.hayMas]).toEqual([200, true]);
      for (const [tipo, id] of [
        ['EVALUACION', evaluacion],
        ['NIVEL', nivel],
      ] as const) {
        const filtrada = await bandeja(`?tipo=${tipo}`);
        expect(filtrada.pendientes.map((una) => una.id)).toEqual([id]);
        expect(filtrada.hayMas).toBe(false);
      }
    });
  });

  it('no lleva DNI, ficha médica ni ningún dato de contacto, apoderado, pago o QR', async () => {
    const datos = await sembrarDatosSensibles(esc, x1, { n: 1, conApoderado: true });
    await insertarPropuestaEvaluacion({
      academiaId: A(),
      alumnoId: x1.alumnoId,
      entrenadorId: esc.E1.id,
      campos: EVALUACION,
    });
    await insertarComentario({ academiaId: A(), alumnoId: x1.alumnoId, entrenadorId: esc.E1.id, texto: 'Buen avance' });
    await crearRecomendacionPendiente(A(), { alumnoId: x1.alumnoId, entrenadorId: esc.E1.id });

    const respuesta = await pedir();

    expect(bandejaDe(respuesta).pendientes).toHaveLength(3);
    sinNinguno(
      respuesta.texto,
      [...datos.textos, x1.dni, esc.E1.dni, ...datos.identificadores.filter((id) => id !== x1.alumnoId)],
      'bandeja',
    );
  });
});
