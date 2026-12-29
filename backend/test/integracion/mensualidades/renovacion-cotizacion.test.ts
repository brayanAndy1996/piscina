// spec: 010-mensualidades (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
// Actualizada por la 039a (spec 039-cobro, criterios 1, 2 y 4; D-43 punto 10, aprobada por Bryan el 23/12/2026): la cotización es del precio entero y de todas las clases del plan, sin `esProporcional`.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 23; D-43 punto 9, aprobada por Bryan el 22/12/2026): dos horas el mismo día son 400 (antes 409 SELECCION_NO_VALIDA).
// Actualizada por la 039c (spec 039-cobro, criterios 29, 39 y 41; D-43 punto 6, aprobada por Bryan el 23/12/2026): sin ventana, se renueva de M a M+12; el mes que no se permite pasa a ser M+13.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { en, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cotizarRenovacion,
  crearAlumnoVencido,
  cuerpoCotizacionRenovacion,
  detallesDe,
  INSTANTES,
  instantaneaDeRenovacion,
  MES_DICIEMBRE,
  MES_NOVIEMBRE,
  prepararEscenarioDeRenovacion,
  resumen,
  seleccionDeDiciembre,
} from '../../utilidades/escenario-renovacion';
import { crearPlanYClaseSabado, llenarClase, retenerClases } from '../../utilidades/inscripciones';
import { abrirRetenedor, conLimite, crearPlanDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';
import { periodoDe } from '../../utilidades/periodo';

// Criterio 5 (crítico, RN-25, HU-34, D-03; precio fijo de la 039): `POST /api/alumnos/{id}/renovacion/cotizacion` responde `{ cotizacion }`: `monto` es el precio del plan hacia arriba al sol entero, sea el día que sea;
// `clasesTotales` son las del plan; `clasesRestantes` es informativo (las fechas del horario que quedan, desde las 00:00 de Lima del día 1 de M+1 o desde «ahora» para M, la clase de hoy solo si no empezó); `fechaInicio` es el día 1 de M+1, u hoy para M;
// `fechaFin`, el último día del mes. No bloquea, no comprueba el cupo y no escribe (DT-21). Sin ninguna clase por delante en M: 409 `SIN_CLASES_EN_EL_MES`. El guardado, el pago y la caja se prueban en `renovacion-efectivo.test.ts` y `renovacion-comprobante.test.ts`.
// Lecturas estrictas elegidas: (1) una clase que empieza exactamente en «ahora» ya no cuenta; (2) la cotización no comprueba `MENSUALIDAD_YA_REGISTRADA` ni el cupo: es informativa.

const CLAVES_DE_LA_COTIZACION = [
  'clasesPorMes',
  'clasesRestantes',
  'clasesTotales',
  'fechaFin',
  'fechaInicio',
  'monto',
  'periodo',
  'precioPlan',
];

describe('la cotización de la renovación (criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let plan100: PlanDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
    plan100 = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Plan de S/ 100',
      veces_por_semana: 3,
      clases_por_mes: 12,
      precio: '100.00',
      dias_permitidos: [1, 3, 5],
      franjas_permitidas: ['17:00', '18:00', '19:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cotizar = async (instante: Date, sel: Parameters<typeof cuerpoCotizacionRenovacion>[0], alumnoId: string) => {
    const cookies = en(ctx, esc, instante);
    return cotizarRenovacion(ctx, cookies.secretaria, alumnoId, cuerpoCotizacionRenovacion(sel));
  };

  /** La cotización de una respuesta 200: `{ cotizacion }` y nada más. */
  function cotizacionDe(respuesta: { status: number; body: Record<string, unknown> | null; texto: string }) {
    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(Object.keys(respuesta.body ?? {}), 'el cuerpo es solo { cotizacion }').toEqual(['cotizacion']);
    const cotizacion = respuesta.body?.['cotizacion'] as Record<string, unknown>;
    expect(Object.keys(cotizacion).sort()).toEqual(CLAVES_DE_LA_COTIZACION);
    return cotizacion;
  }

  it('criterio 5: diciembre de 2026 con el plan de S/ 120.00 y los lunes, miércoles y viernes: 13 ocurrencias, 12 clases del plan y S/ 120.00', async () => {
    const alumno = await crearAlumnoVencido(ctx, esc);

    const respuesta = await cotizar(INSTANTES.jueves26, seleccionDeDiciembre(esc), alumno.alumnoId);

    expect(cotizacionDe(respuesta)).toEqual({
      periodo: periodoDe(MES_DICIEMBRE),
      fechaInicio: '2026-12-01',
      fechaFin: '2026-12-31',
      clasesRestantes: 13,
      clasesTotales: 12,
      clasesPorMes: 12,
      precioPlan: '120.00',
      monto: '120.00',
    });
  });

  it('criterio 5: renovación tardía el jueves 26/11 a las 10:00 con las clases de las 18:00 (quedan el viernes 27 y el lunes 30): se paga el precio entero, con las 12 clases, desde hoy', async () => {
    const alumno = await crearAlumnoVencido(ctx, esc);

    const respuesta = await cotizar(
      INSTANTES.jueves26,
      seleccionDeDiciembre(esc, { mes: MES_NOVIEMBRE }),
      alumno.alumnoId,
    );

    expect(cotizacionDe(respuesta)).toEqual({
      periodo: periodoDe(MES_NOVIEMBRE),
      fechaInicio: '2026-11-26',
      fechaFin: '2026-11-30',
      clasesRestantes: 2,
      clasesTotales: 12,
      clasesPorMes: 12,
      precioPlan: '120.00',
      monto: '120.00',
    });
  });

  it.each([
    ['viernes 20/11 (quedan 20, 23, 25, 27 y 30)', '2026-11-20', 5],
    ['lunes 16/11', '2026-11-16', 7],
    ['lunes 30/11 (queda una sola)', '2026-11-30', 1],
  ])(
    'criterio 5 (039, criterios 1 y 2): plan de S/ 100.00 y 12 clases, el %s: paga S/ 100.00 y recibe las 12',
    async (_nombre, fecha, restantes) => {
      const alumno = await crearAlumnoVencido(ctx, esc);

      const respuesta = await cotizar(
        enLima(fecha, '10:00'),
        seleccionDeDiciembre(esc, { mes: MES_NOVIEMBRE, planId: plan100.id }),
        alumno.alumnoId,
      );

      expect(cotizacionDe(respuesta)).toMatchObject({
        clasesRestantes: restantes,
        clasesTotales: 12,
        precioPlan: '100.00',
        monto: '100.00',
        fechaInicio: fecha,
      });
    },
  );

  it('criterio 5: la clase de hoy cuenta si todavía no empezó (sábado 28/11 a las 17:59:59.999, clase de las 18:00: 1 restante, el plan entero) y ya no cuenta si empieza en «ahora» (409 SIN_CLASES_EN_EL_MES)', async () => {
    const { plan, clase } = await crearPlanYClaseSabado(esc.e);
    const alumno = await crearAlumnoVencido(ctx, esc);
    const sel = { mes: MES_NOVIEMBRE, planId: plan.id, claseIds: [clase.id] };

    const antes = await cotizar(enLima('2026-11-28', '17:59:59.999'), sel, alumno.alumnoId);
    const justo = await cotizar(enLima('2026-11-28', '18:00:00.000'), sel, alumno.alumnoId);

    expect(cotizacionDe(antes)).toMatchObject({
      clasesRestantes: 1,
      clasesTotales: 4,
      monto: '40.00',
    });
    expect(resumen(justo), justo.texto).toEqual([409, 'SIN_CLASES_EN_EL_MES']);
  });

  it('criterio 5: sin clases restantes en M (lunes 30/11 a las 19:00, después de la última clase de las 18:00): 409 SIN_CLASES_EN_EL_MES', async () => {
    const alumno = await crearAlumnoVencido(ctx, esc);
    const antes = await instantaneaDeRenovacion(ctx, esc);

    const respuesta = await cotizar(
      enLima('2026-11-30', '19:00'),
      seleccionDeDiciembre(esc, { mes: MES_NOVIEMBRE }),
      alumno.alumnoId,
    );

    expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CLASES_EN_EL_MES']);
    expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
  });

  it('criterio 5 y DR-3: el mes siguiente se cotiza desde el día 1 aunque hoy sea 30/11 a las 23:59:59.999: diciembre con un plan de 5 clases y 4 sábados cuesta el plan entero y trae sus 5 clases', async () => {
    const { clase } = await crearPlanYClaseSabado(esc.e);
    const planDeCinco = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Plan de los sábados, 5 clases',
      veces_por_semana: 1,
      clases_por_mes: 5,
      precio: '50.00',
      dias_permitidos: [6],
      franjas_permitidas: ['18:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
    const alumno = await crearAlumnoVencido(ctx, esc);

    const respuesta = await cotizar(
      INSTANTES.ultimoDeLaVentana,
      { mes: MES_DICIEMBRE, planId: planDeCinco.id, claseIds: [clase.id] },
      alumno.alumnoId,
    );

    expect(cotizacionDe(respuesta)).toEqual({
      periodo: periodoDe(MES_DICIEMBRE),
      fechaInicio: '2026-12-01',
      fechaFin: '2026-12-31',
      clasesRestantes: 4,
      clasesTotales: 5,
      clasesPorMes: 5,
      precioPlan: '50.00',
      monto: '50.00',
    });
  });

  it('criterio 5 (DT-21): no escribe ni audita, no necesita la caja abierta, no comprueba el cupo (una clase llena se cotiza igual) y no bloquea (con las clases y la fila del alumno retenidas responde sin esperar)', async () => {
    await llenarClase(esc.e.A.id, esc.e.lunes.id, esc.e.plan.id, 20, { mes: { anio: 2026, mes: 12 } });
    const alumno = await crearAlumnoVencido(ctx, esc);
    const cookies = en(ctx, esc, INSTANTES.jueves26);
    const antes = await instantaneaDeRenovacion(ctx, esc);
    const retenedor = await abrirRetenedor(esc.e.A.id);
    try {
      await retenerClases([esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id], esc.e.A.id)(retenedor);
      await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
        esc.e.A.id,
        alumno.alumnoId,
      ]);

      const respuesta = await conLimite(
        cotizarRenovacion(
          ctx,
          cookies.secretaria,
          alumno.alumnoId,
          cuerpoCotizacionRenovacion(seleccionDeDiciembre(esc)),
        ),
        'la cotización esperó un bloqueo: no debe bloquear nada',
      );

      expect(cotizacionDe(respuesta)).toMatchObject({ monto: '120.00' });
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
    expect(await instantaneaDeRenovacion(ctx, esc)).toBe(antes);
  });

  it('criterio 5: una cotización con una selección que no cumple el plan responde SELECCION_NO_VALIDA y con un plan que no existe, PLAN_NO_DISPONIBLE (las mismas reglas del registro); un mes que no se permite, MES_NO_PERMITIDO', async () => {
    const alumno = await crearAlumnoVencido(ctx, esc);

    const dosEnElMismoDia = await cotizar(
      INSTANTES.jueves26,
      seleccionDeDiciembre(esc, { claseIds: [esc.e.lunes.id, esc.e.lunes17.id, esc.e.viernes.id] }),
      alumno.alumnoId,
    );
    const sinPlan = await cotizar(
      INSTANTES.jueves26,
      seleccionDeDiciembre(esc, { planId: '00000000-0000-4000-8000-000000000000' }),
      alumno.alumnoId,
    );
    const lejano = await cotizar(INSTANTES.jueves26, seleccionDeDiciembre(esc, { mes: '2027-12' }), alumno.alumnoId);

    // 038b, criterio 23: dos horas el mismo día no cumplen el contrato.
    expect(resumen(dosEnElMismoDia), dosEnElMismoDia.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(resumen(sinPlan), sinPlan.texto).toEqual([409, 'PLAN_NO_DISPONIBLE']);
    expect(resumen(lejano), lejano.texto).toEqual([409, 'MES_NO_PERMITIDO']);
    // 039, criterio 39: de M (noviembre) a M+12.
    expect(detallesDe(lejano)['mesesPermitidos']).toEqual([
      MES_NOVIEMBRE,
      MES_DICIEMBRE,
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
      '2027-06',
      '2027-07',
      '2027-08',
      '2027-09',
      '2027-10',
      '2027-11',
    ]);
  });
});
