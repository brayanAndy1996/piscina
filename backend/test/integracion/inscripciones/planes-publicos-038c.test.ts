// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
import { contarAuditoria, cookieDeUsuario } from '../../utilidades/usuarios';

// Actualizada por la 039c (spec 039-cobro, criterios 28, 29 y 30; D-43 puntos 6 y 7, P-3, aprobada por Bryan el 23/12/2026): cambia el criterio 44 de 038.
// `GET /api/a/{nombreCorto}/inscripcion` sigue trayendo todos los planes VIGENTE y PROGRAMADO hoy en Lima (nunca vencidos ni desactivados), cada uno con
// `vigenciaInicio` y `meses`, pero `meses` son ahora los meses elegibles: de M a M+12 en que el plan está activo y vigente (hoy para M, el día 1 para los
// demás), sin aperturas ni ventana. Un mes fuera de M a M+12 da `MES_CAMBIO` y uno de ese rango en que el plan no está, `PLAN_NO_DISPONIBLE`.
// Lecturas elegidas: (1) «hoy» es el 22/12/2026; (2) los planes no dependen de `?mes=`, tampoco con un mes fuera de rango, que sigue sin horas; (3) el orden
// de los planes no se fija; (4) los envíos que deben rechazarse por el plan van con la sesión del administrador (desde el día 15, el mes en curso solo se
// envía desde recepción: criterio 30).

const ZONA_ORIGINAL = process.env['TZ'];
const HOY = instanteEnLima('2026-12-22', '10:00');
const DIC = '2026-12';
const ENE = '2027-01';

/** Los meses `AAAA-MM` de `desde` a `hasta`, los dos incluidos. */
function meses(desde: string, hasta: string): string[] {
  const indice = (mes: string) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5)) - 1;
  return Array.from({ length: indice(hasta) - indice(desde) + 1 }, (_, i) => {
    const n = indice(desde) + i;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
  });
}

/** El 22/12/2026, M es diciembre y M+12 es diciembre de 2027. */
const TODOS = meses(DIC, '2027-12');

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
  /** Los `meses` del plan, o `null` si el plan no sale. */
  meses: string[] | null;
}

const CASOS: CasoDeVigencia[] = [
  { nombre: 'sin fechas', columnas: {}, meses: TODOS },
  { nombre: 'empezó hoy', columnas: { vigencia_inicio: '2026-12-22' }, meses: TODOS },
  { nombre: 'empieza mañana', columnas: { vigencia_inicio: '2026-12-23' }, meses: meses(ENE, '2027-12') },
  { nombre: 'empieza el 1 de enero', columnas: { vigencia_inicio: '2027-01-01' }, meses: meses(ENE, '2027-12') },
  {
    nombre: 'empieza el 15 de enero (no está vigente el día 1)',
    columnas: { vigencia_inicio: '2027-01-15' },
    meses: meses('2027-02', '2027-12'),
  },
  { nombre: 'empieza el 01/03/2027', columnas: { vigencia_inicio: '2027-03-01' }, meses: meses('2027-03', '2027-12') },
  {
    nombre: 'va del 01/03 al 31/05/2027',
    columnas: { vigencia_inicio: '2027-03-01', vigencia_fin: '2027-05-31' },
    meses: meses('2027-03', '2027-05'),
  },
  { nombre: 'empieza después de M+12', columnas: { vigencia_inicio: '2028-01-01' }, meses: [] },
  { nombre: 'vence hoy', columnas: { vigencia_fin: '2026-12-22' }, meses: [DIC] },
  { nombre: 'vence dentro del mes', columnas: { vigencia_fin: '2026-12-28' }, meses: [DIC] },
  { nombre: 'vence el último día del mes', columnas: { vigencia_fin: '2026-12-31' }, meses: [DIC] },
  { nombre: 'vence el 1 de enero', columnas: { vigencia_fin: '2027-01-01' }, meses: [DIC, ENE] },
  {
    nombre: 'es solo de enero',
    columnas: { vigencia_inicio: '2027-01-01', vigencia_fin: '2027-01-31' },
    meses: [ENE],
  },
  { nombre: 'venció ayer', columnas: { vigencia_fin: '2026-12-21' }, meses: null },
  { nombre: 'está desactivado', columnas: { activo: false }, meses: null },
  {
    nombre: 'está desactivado y aún no empieza',
    columnas: { activo: false, vigencia_inicio: '2027-01-01' },
    meses: null,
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

  it.each(CASOS)('039 criterio 28: un plan que $nombre', async (caso) => {
    const plan = await crearPlan(caso.columnas);

    expect(await ofrecidos()).toEqual({
      ...planDelEscenario(TODOS),
      ...(caso.meses === null
        ? {}
        : { [plan.id]: { vigenciaInicio: caso.columnas.vigencia_inicio ?? null, meses: caso.meses } }),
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
      ...planDelEscenario(TODOS),
      [sinHoras.id]: { vigenciaInicio: null, meses: TODOS },
    });
  });

  it('criterio 44: la medianoche es la de Lima: a las 23:59:59.999 del 22 el que vence hoy sigue y el de mañana empieza en enero; a las 00:00 del 23, al revés', async () => {
    const venceHoy = await crearPlan({ vigencia_fin: '2026-12-22' });
    const empiezaManana = await crearPlan({ vigencia_inicio: '2026-12-23' });

    ctx.reloj.fijar(new Date('2026-12-23T04:59:59.999Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario(TODOS),
      [venceHoy.id]: { vigenciaInicio: null, meses: [DIC] },
      [empiezaManana.id]: { vigenciaInicio: '2026-12-23', meses: meses(ENE, '2027-12') },
    });

    ctx.reloj.fijar(new Date('2026-12-23T05:00:00.000Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario(TODOS),
      [empiezaManana.id]: { vigenciaInicio: '2026-12-23', meses: TODOS },
    });
  });

  it('criterio 44: cambio de año en Lima: el 31/12 a las 23:59:59.999 el rango es de diciembre a diciembre; el 1/01 a las 00:00, de enero a enero', async () => {
    const hastaDiciembre = await crearPlan({ vigencia_fin: '2026-12-31' });
    const desdeEnero = await crearPlan({ vigencia_inicio: '2027-01-01' });

    ctx.reloj.fijar(new Date('2027-01-01T04:59:59.999Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario(TODOS),
      [hastaDiciembre.id]: { vigenciaInicio: null, meses: [DIC] },
      [desdeEnero.id]: { vigenciaInicio: '2027-01-01', meses: meses(ENE, '2027-12') },
    });

    ctx.reloj.fijar(new Date('2027-01-01T05:00:00.000Z'));
    expect(await ofrecidos()).toEqual({
      ...planDelEscenario(meses(ENE, '2028-01')),
      [desdeEnero.id]: { vigenciaInicio: '2027-01-01', meses: meses(ENE, '2028-01') },
    });
  });

  it.each([
    ['?mes=2026-12 (M)', '?mes=2026-12'],
    ['?mes=2027-01 (M+1)', '?mes=2027-01'],
    ['?mes=2027-06 y varios meses', '?mes=2027-06&meses=3'],
    ['?mes=2028-01 (fuera de rango)', '?mes=2028-01'],
  ])('criterio 44: los planes y sus `meses` no dependen de %s', async (_nombre, consulta) => {
    const programado = await crearPlan({ vigencia_inicio: '2027-01-01' });

    expect(await ofrecidos(consulta)).toEqual({
      ...planDelEscenario(TODOS),
      [programado.id]: { vigenciaInicio: '2027-01-01', meses: meses(ENE, '2027-12') },
    });
  });

  it('criterio 44: dos academias no se mezclan: cada una trae sus planes con sus meses', async () => {
    const enA = await crearPlan({ nombre: 'Verano', vigencia_inicio: '2027-01-01' });
    const enB = await crearPlan({ nombre: 'Verano', vigencia_inicio: '2027-03-01' }, e.B.id);

    expect(await ofrecidos('', 'academia-a')).toEqual({
      ...planDelEscenario(TODOS),
      [enA.id]: { vigenciaInicio: '2027-01-01', meses: meses(ENE, '2027-12') },
    });
    expect(await ofrecidos('', 'academia-b')).toEqual({
      [e.planB.id]: { vigenciaInicio: null, meses: TODOS },
      [enB.id]: { vigenciaInicio: '2027-03-01', meses: meses('2027-03', '2027-12') },
    });
  });

  // La cotización y el envío coinciden con `meses`.
  interface CasoDeRechazo {
    nombre: string;
    columnas: Partial<ColumnasPlan>;
    /** `meses` del plan en el formulario, o `null` si no sale. */
    meses: string[] | null;
    /** Los meses de `meses` que se cotizan en la prueba. */
    cotizables: string[];
    rechazos: [mes: string, codigo: 'MES_CAMBIO' | 'PLAN_NO_DISPONIBLE'][];
  }

  it.each<CasoDeRechazo>([
    {
      nombre: 'sin fechas',
      columnas: {},
      meses: TODOS,
      cotizables: [DIC, ENE, '2027-12'],
      rechazos: [
        ['2028-01', 'MES_CAMBIO'],
        ['2026-11', 'MES_CAMBIO'],
      ],
    },
    {
      nombre: 'que empieza en enero',
      columnas: { vigencia_inicio: '2027-01-01' },
      meses: meses(ENE, '2027-12'),
      cotizables: [ENE, '2027-12'],
      rechazos: [[DIC, 'PLAN_NO_DISPONIBLE']],
    },
    {
      nombre: 'que vence el 31/12',
      columnas: { vigencia_fin: '2026-12-31' },
      meses: [DIC],
      cotizables: [DIC],
      rechazos: [[ENE, 'PLAN_NO_DISPONIBLE']],
    },
    {
      nombre: 'que va de marzo a mayo',
      columnas: { vigencia_inicio: '2027-03-01', vigencia_fin: '2027-05-31' },
      meses: meses('2027-03', '2027-05'),
      cotizables: ['2027-03', '2027-05'],
      rechazos: [
        [DIC, 'PLAN_NO_DISPONIBLE'],
        ['2027-02', 'PLAN_NO_DISPONIBLE'],
        ['2027-06', 'PLAN_NO_DISPONIBLE'],
      ],
    },
    {
      nombre: 'vencido ayer',
      columnas: { vigencia_fin: '2026-12-21' },
      meses: null,
      cotizables: [],
      rechazos: [
        [DIC, 'PLAN_NO_DISPONIBLE'],
        [ENE, 'PLAN_NO_DISPONIBLE'],
      ],
    },
    {
      nombre: 'desactivado',
      columnas: { activo: false },
      meses: null,
      cotizables: [],
      rechazos: [
        [DIC, 'PLAN_NO_DISPONIBLE'],
        [ENE, 'PLAN_NO_DISPONIBLE'],
      ],
    },
  ])('criterio 44: un plan $nombre se cotiza en sus `meses` y en los demás no se cotiza ni se envía', async (caso) => {
    const plan = await crearPlan(caso.columnas);
    const cookie = cookieDeUsuario(e.adminA, ctx.reloj.ahora());
    const cotizar = (mes: string) =>
      ctx.http.post(rutaPublica('academia-a', '/inscripcion/cotizacion'), {
        ...cuerpoCotizacion(e, { planId: plan.id }),
        mes,
      });

    expect((await ofrecidos())[plan.id]?.meses ?? null).toEqual(caso.meses);
    for (const mes of caso.cotizables) {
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
        { cookie },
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
