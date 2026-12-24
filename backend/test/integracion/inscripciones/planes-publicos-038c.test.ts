// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarApertura } from '../../utilidades/aperturas-inscripcion';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import {
  type AppInscripciones,
  codigoDe,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoCotizacion,
  cuerpoInscripcion,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  instanteEnLima,
  instantaneaDeInscripciones,
  type Objeto,
  rutaPublica,
  variante,
} from '../../utilidades/inscripciones';
import { actualizarFila, type ColumnasPlan, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { contarAuditoria } from '../../utilidades/usuarios';

// 038c, criterio 44 (crítico, D-43 punto 5, D-23, entrada pública): `GET /api/a/{nombreCorto}/inscripcion` trae todos los planes
// VIGENTE y PROGRAMADO hoy en Lima (nunca vencidos ni desactivados), tengan o no clases u horas abiertas, cada uno con
// `vigenciaInicio` (`AAAA-MM-DD` o `null`) y `meses`: los meses de inscripción de hoy (M y M+1, D-40) en que se puede elegir, con la
// regla de vigencia de 010d (hoy para M, el día 1 para M+1). La cotización y el envío no cambian.
// Lecturas elegidas: (1) «hoy» es el 22/12/2026 (N = 5: enero se abre solo el 27/12), y enero «abierto» se siembra con una apertura
// desde el 20/12; (2) los planes no dependen de `?mes=` (plan.md, «Formulario»), tampoco con un mes que no es de inscripción, que
// sigue sin horas; (3) el orden de los planes no se fija; (4) un mes que no es de inscripción da `MES_CAMBIO` y uno de inscripción en
// que el plan no está, `PLAN_NO_DISPONIBLE` (010d, criterios 3 y 4).

const ZONA_ORIGINAL = process.env['TZ'];
const HOY = instanteEnLima('2026-12-22', '10:00');
const DIC = '2026-12';
const ENE = '2027-01';

type Ofrecido = { vigenciaInicio: string | null; meses: string[] };

const COLUMNAS_BASE: Partial<ColumnasPlan> = {
  veces_por_semana: 3,
  clases_por_mes: 12,
  precio: '120.00',
  dias_permitidos: [1, 3, 5],
  franjas_permitidas: ['17:00', '18:00', '19:00'],
  niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
};

interface CasoDeVigencia {
  nombre: string;
  columnas: Partial<ColumnasPlan>;
  /** Con enero cerrado y abierto: los `meses` del plan, o `null` si el plan no sale. */
  cerrado: string[] | null;
  abierto: string[] | null;
}

const CASOS: CasoDeVigencia[] = [
  { nombre: 'sin fechas', columnas: {}, cerrado: [DIC], abierto: [DIC, ENE] },
  { nombre: 'empezó hoy', columnas: { vigencia_inicio: '2026-12-22' }, cerrado: [DIC], abierto: [DIC, ENE] },
  { nombre: 'empieza mañana', columnas: { vigencia_inicio: '2026-12-23' }, cerrado: [], abierto: [ENE] },
  { nombre: 'empieza el 1 de enero', columnas: { vigencia_inicio: '2027-01-01' }, cerrado: [], abierto: [ENE] },
  {
    nombre: 'empieza el 2 de enero (no está vigente el día 1)',
    columnas: { vigencia_inicio: '2027-01-02' },
    cerrado: [],
    abierto: [],
  },
  {
    nombre: 'empieza dos meses después (01/02)',
    columnas: { vigencia_inicio: '2027-02-01' },
    cerrado: [],
    abierto: [],
  },
  { nombre: 'empieza el 01/03/2027', columnas: { vigencia_inicio: '2027-03-01' }, cerrado: [], abierto: [] },
  { nombre: 'vence hoy', columnas: { vigencia_fin: '2026-12-22' }, cerrado: [DIC], abierto: [DIC] },
  { nombre: 'vence dentro del mes', columnas: { vigencia_fin: '2026-12-28' }, cerrado: [DIC], abierto: [DIC] },
  { nombre: 'vence el último día del mes', columnas: { vigencia_fin: '2026-12-31' }, cerrado: [DIC], abierto: [DIC] },
  { nombre: 'vence el 1 de enero', columnas: { vigencia_fin: '2027-01-01' }, cerrado: [DIC], abierto: [DIC, ENE] },
  {
    nombre: 'es solo de enero',
    columnas: { vigencia_inicio: '2027-01-01', vigencia_fin: '2027-01-31' },
    cerrado: [],
    abierto: [ENE],
  },
  { nombre: 'venció ayer', columnas: { vigencia_fin: '2026-12-21' }, cerrado: null, abierto: null },
  { nombre: 'está desactivado', columnas: { activo: false }, cerrado: null, abierto: null },
  {
    nombre: 'está desactivado y aún no empieza',
    columnas: { activo: false, vigencia_inicio: '2027-01-01' },
    cerrado: null,
    abierto: null,
  },
];

describe('planes del formulario público: todos, con `vigenciaInicio` y `meses` (038c, criterio 44)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppInscripciones({ ahora: HOY });
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(HOY);
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const crearPlan = (columnas: Partial<ColumnasPlan> = {}, academiaId = e.A.id) =>
    crearPlanDePrueba(academiaId, { ...COLUMNAS_BASE, ...columnas });

  const abrirEnero = (academiaId = e.A.id, usuarioId = e.adminA.id) =>
    sembrarApertura(academiaId, ENE, '2026-12-20', usuarioId);

  async function leer(consulta = '', academia = 'academia-a') {
    const respuesta = await ctx.http.get(rutaPublica(academia, `/inscripcion${consulta}`));
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta;
  }

  /** De cada plan de la respuesta, por id, su `vigenciaInicio` y sus `meses`. */
  async function ofrecidos(consulta = '', academia = 'academia-a'): Promise<Record<string, Ofrecido>> {
    const planes = (await leer(consulta, academia)).body?.['planes'] as Objeto[];
    return Object.fromEntries(
      planes.map((plan) => [
        String(plan['id']),
        { vigenciaInicio: plan['vigenciaInicio'], meses: plan['meses'] } as Ofrecido,
      ]),
    );
  }

  /** El plan sin fechas del escenario, con los meses dados. */
  const planDelEscenario = (meses: string[]): Record<string, Ofrecido> => ({
    [e.plan.id]: { vigenciaInicio: null, meses },
  });

  /** Los meses de inscripción de la 010d, como control de que el escenario tiene enero cerrado o abierto. */
  async function mesesDeInscripcion(): Promise<string[]> {
    const respuesta = await ctx.http.get(rutaPublica('academia-a', '/inscripcion/meses'));
    return (respuesta.body?.['meses'] as { mes: string }[]).map((m) => m.mes);
  }

  describe.each([
    ['cerrado', false],
    ['abierto', true],
  ] as const)('con enero %s (22/12/2026)', (estado, enero) => {
    it.each(CASOS)('criterio 44: un plan que $nombre', async (caso) => {
      const plan = await crearPlan(caso.columnas);
      if (enero) await abrirEnero();
      expect(await mesesDeInscripcion()).toEqual(enero ? [DIC, ENE] : [DIC]);
      const meses = caso[estado === 'abierto' ? 'abierto' : 'cerrado'];

      expect(await ofrecidos()).toEqual({
        ...planDelEscenario(enero ? [DIC, ENE] : [DIC]),
        ...(meses === null ? {} : { [plan.id]: { vigenciaInicio: caso.columnas.vigencia_inicio ?? null, meses } }),
      });
    });
  });

  it('criterio 44: los planes salen aunque no haya ninguna clase ni hora abierta (todos los niveles y franjas)', async () => {
    const sinHoras = await crearPlan({
      franjas_permitidas: ['12:00'],
      niveles_aplicables: ['AVANZADO'],
    });
    for (const clase of [e.lunes, e.miercoles, e.viernes, e.lunes17, e.martes, e.lunes08, e.intermedioLunes]) {
      await actualizarFila('propietario', 'clases', e.A.id, clase.id, { activo: false });
    }
    for (const hora of ['08:00', '17:00', '18:00']) await ponerCupo(e.A.id, hora, null);

    const respuesta = await leer();

    expect(respuesta.body?.['horas']).toEqual([]);
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario([DIC]),
      [sinHoras.id]: { vigenciaInicio: null, meses: [DIC] },
    });
  });

  it('criterio 44: la medianoche es la de Lima: a las 23:59:59.999 del 22 el que vence hoy sigue y el de mañana no tiene mes; a las 00:00 del 23, al revés', async () => {
    const venceHoy = await crearPlan({ vigencia_fin: '2026-12-22' });
    const empiezaManana = await crearPlan({ vigencia_inicio: '2026-12-23' });

    ctx.reloj.fijar(new Date('2026-12-23T04:59:59.999Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario([DIC]),
      [venceHoy.id]: { vigenciaInicio: null, meses: [DIC] },
      [empiezaManana.id]: { vigenciaInicio: '2026-12-23', meses: [] },
    });

    ctx.reloj.fijar(new Date('2026-12-23T05:00:00.000Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario([DIC]),
      [empiezaManana.id]: { vigenciaInicio: '2026-12-23', meses: [DIC] },
    });
  });

  it('criterio 44: cambio de año en Lima: el 31/12 a las 23:59:59.999 hay diciembre y enero; el 1/01 a las 00:00, solo enero', async () => {
    const hastaDiciembre = await crearPlan({ vigencia_fin: '2026-12-31' });
    const desdeEnero = await crearPlan({ vigencia_inicio: '2027-01-01' });

    ctx.reloj.fijar(new Date('2027-01-01T04:59:59.999Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario([DIC, ENE]),
      [hastaDiciembre.id]: { vigenciaInicio: null, meses: [DIC] },
      [desdeEnero.id]: { vigenciaInicio: '2027-01-01', meses: [ENE] },
    });

    ctx.reloj.fijar(new Date('2027-01-01T05:00:00.000Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario([ENE]),
      [desdeEnero.id]: { vigenciaInicio: '2027-01-01', meses: [ENE] },
    });
  });

  it.each([
    ['?mes=2026-12 (M), con enero cerrado', '?mes=2026-12', false],
    ['?mes=2027-01 (M+1), con enero cerrado', '?mes=2027-01', false],
    ['?mes=2027-01 (M+1), con enero abierto', '?mes=2027-01', true],
    ['?mes=2027-03 (no es de inscripción)', '?mes=2027-03', true],
  ])('criterio 44: los planes y sus `meses` no dependen de %s', async (_nombre, consulta, enero) => {
    const programado = await crearPlan({ vigencia_inicio: '2027-01-01' });
    if (enero) await abrirEnero();

    expect(await ofrecidos(consulta)).toEqual({
      ...planDelEscenario(enero ? [DIC, ENE] : [DIC]),
      [programado.id]: { vigenciaInicio: '2027-01-01', meses: enero ? [ENE] : [] },
    });
  });

  it('criterio 44: dos academias no se mezclan: cada una trae sus planes, y la apertura de una no le da meses a la otra', async () => {
    const enA = await crearPlan({ nombre: 'Verano', vigencia_inicio: '2027-01-01' });
    const enB = await crearPlan({ nombre: 'Verano', vigencia_inicio: '2027-03-01' }, e.B.id);
    const programadoEnB = await crearPlan({ vigencia_inicio: '2027-01-01' }, e.B.id);
    await abrirEnero(e.B.id, e.adminB.id);

    expect(await ofrecidos('', 'academia-a')).toEqual({
      ...planDelEscenario([DIC]),
      [enA.id]: { vigenciaInicio: '2027-01-01', meses: [] },
    });
    expect(await ofrecidos('', 'academia-b')).toEqual({
      [e.planB.id]: { vigenciaInicio: null, meses: [DIC, ENE] },
      [enB.id]: { vigenciaInicio: '2027-03-01', meses: [] },
      [programadoEnB.id]: { vigenciaInicio: '2027-01-01', meses: [ENE] },
    });
  });

  // La cotización y el envío no cambian: aquí se comprueba que coinciden con `meses`.
  interface CasoDeRechazo {
    nombre: string;
    columnas: Partial<ColumnasPlan>;
    enero: boolean;
    /** `meses` del plan en el formulario, o `null` si no sale. */
    meses: string[] | null;
    rechazos: [mes: string, codigo: 'MES_CAMBIO' | 'PLAN_NO_DISPONIBLE'][];
  }

  it.each<CasoDeRechazo>([
    {
      nombre: 'sin fechas, con enero cerrado',
      columnas: {},
      enero: false,
      meses: [DIC],
      rechazos: [[ENE, 'MES_CAMBIO']],
    },
    {
      nombre: 'que empieza en enero, con enero cerrado',
      columnas: { vigencia_inicio: '2027-01-01' },
      enero: false,
      meses: [],
      rechazos: [
        [DIC, 'PLAN_NO_DISPONIBLE'],
        [ENE, 'MES_CAMBIO'],
      ],
    },
    {
      nombre: 'que empieza en enero, con enero abierto',
      columnas: { vigencia_inicio: '2027-01-01' },
      enero: true,
      meses: [ENE],
      rechazos: [[DIC, 'PLAN_NO_DISPONIBLE']],
    },
    {
      nombre: 'que vence el 31/12, con enero abierto',
      columnas: { vigencia_fin: '2026-12-31' },
      enero: true,
      meses: [DIC],
      rechazos: [[ENE, 'PLAN_NO_DISPONIBLE']],
    },
    {
      nombre: 'que empieza en marzo, con enero abierto',
      columnas: { vigencia_inicio: '2027-03-01' },
      enero: true,
      meses: [],
      rechazos: [
        [DIC, 'PLAN_NO_DISPONIBLE'],
        [ENE, 'PLAN_NO_DISPONIBLE'],
        ['2027-03', 'MES_CAMBIO'],
      ],
    },
    {
      nombre: 'vencido ayer, con enero abierto',
      columnas: { vigencia_fin: '2026-12-21' },
      enero: true,
      meses: null,
      rechazos: [
        [DIC, 'PLAN_NO_DISPONIBLE'],
        [ENE, 'PLAN_NO_DISPONIBLE'],
      ],
    },
    {
      nombre: 'desactivado, con enero abierto',
      columnas: { activo: false },
      enero: true,
      meses: null,
      rechazos: [
        [DIC, 'PLAN_NO_DISPONIBLE'],
        [ENE, 'PLAN_NO_DISPONIBLE'],
      ],
    },
  ])('criterio 44: un plan $nombre se cotiza en sus `meses` y en los demás no se cotiza ni se envía', async (caso) => {
    const plan = await crearPlan(caso.columnas);
    if (caso.enero) await abrirEnero();
    const cotizar = (mes: string) =>
      ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), {
        ...cuerpoCotizacion(e, { planId: plan.id }),
        mes,
      });

    expect((await ofrecidos())[plan.id]?.meses ?? null).toEqual(caso.meses);
    for (const mes of caso.meses ?? []) {
      const respuesta = await cotizar(mes);
      expect(respuesta.status, `${mes}: ${respuesta.texto}`).toBe(200);
    }

    const antes = await instantaneaDeInscripciones(e.A.id);
    const auditoriaAntes = await contarAuditoria(e.A.id);
    for (const [mes, codigo] of caso.rechazos) {
      const cotizacion = await cotizar(mes);
      const cuerpo = await cuerpoInscripcion(e, { plan, ahora: HOY });
      const envio = await ctx.http.post(
        rutaPublica('academia-a', '/inscripcion'),
        variante(cuerpo, { inscripcion: { mes } }),
      );

      expect([cotizacion.status, codigoDe(cotizacion)], `cotización ${mes}: ${cotizacion.texto}`).toEqual([
        409,
        codigo,
      ]);
      expect([envio.status, codigoDe(envio)], `envío ${mes}: ${envio.texto}`).toEqual([409, codigo]);
    }
    expect(await instantaneaDeInscripciones(e.A.id), 'un rechazo no escribe').toBe(antes);
    expect(await contarAuditoria(e.A.id)).toBe(auditoriaAntes);
  });
});
