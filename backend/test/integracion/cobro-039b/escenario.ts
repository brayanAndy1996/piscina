// spec: 039-cobro (pruebas protegidas)
import { enLima } from '../../utilidades/caja';
import {
  type CobroSembrado,
  type Mes,
  matriculasDelCobro,
  type OpcionesDeCobro,
  sembrarCobro,
} from '../../utilidades/cobros';
import { en, type EscenarioDeAsistencia, prepararEscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { cuerpoCobro, rutaAjuste, rutaCancelar, rutaCobro } from '../../utilidades/escenario-pagos';
import {
  datosDeComprobante,
  rutaAprobacion,
  rutaRechazo,
  subirComprobante,
} from '../../utilidades/escenario-pagos-007b';
import { registrarComprobante } from '../../utilidades/escenario-recepcion-023';
import { asegurarCajaDelDia } from '../../utilidades/escenario-faltas';
import { llenarClase, type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';

/**
 * El escenario de los criterios 19 a 26: «C3, un cobro de Ana, plan de S/ 100, lunes 07:00, enero a marzo de 2027, S/ 300, con cupo 20», sobre el escenario de la 009 (academias A y B con sus usuarios, plan y clases).
 * «Ahora» es el lunes 28/12/2026 a las 10:00 de Lima, así que M es diciembre y ninguno de los meses de C3 es M.
 */

export const HOY = '2026-12-28';
export const AHORA = enLima(HOY, '10:00');
export const PERIODO_DE_C3 = { desde: '2027-01', hasta: '2027-03', cantidad: 3 };
export const ENERO: Mes = { anio: 2027, mes: 1 };
export const FEBRERO: Mes = { anio: 2027, mes: 2 };
export const MARZO: Mes = { anio: 2027, mes: 3 };

export interface Escenario039b extends EscenarioDeAsistencia {
  plan100: PlanDePrueba;
  lunes07: ClaseDePrueba;
  martes07: ClaseDePrueba;
  planB: PlanDePrueba;
  lunes07B: ClaseDePrueba;
}

export async function prepararEscenario039b(ctx: AppCarnet): Promise<Escenario039b> {
  const esc = await prepararEscenarioDeAsistencia(ctx);
  const { e } = esc;
  const plan = (academiaId: string) =>
    crearPlanDePrueba(academiaId, {
      nombre: 'Plan de S/ 100 a las siete',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '100.00',
      dias_permitidos: [1, 2],
      franjas_permitidas: ['07:00'],
      niveles_aplicables: ['BASICO'],
    });
  const clase = (academiaId: string, entrenadorId: string, dia: number) =>
    crearClaseDePrueba(
      academiaId,
      entrenadorId,
      { nivel: 'BASICO', dia_semana: dia, hora_inicio: '07:00' },
      { cupo: 20 },
    );
  return {
    ...esc,
    plan100: await plan(e.A.id),
    lunes07: await clase(e.A.id, e.entrenadorA.id, 1),
    martes07: await clase(e.A.id, e.entrenadorA.id, 2),
    planB: await plan(e.B.id),
    lunes07B: await clase(e.B.id, e.lunesB.entrenador_id, 1),
  };
}

/** Fija el reloj en el día y la hora de Lima y abre la caja de la secretaria de ese día; devuelve las sesiones de ese instante. */
export async function irA(ctx: AppCarnet, esc: Escenario039b, dia: string = HOY, hora = '10:00') {
  const cookies = en(ctx, esc, enLima(dia, hora));
  await asegurarCajaDelDia(esc, dia);
  return cookies;
}

export function opcionesDeC3(esc: Escenario039b): OpcionesDeCobro {
  return {
    academiaId: esc.e.A.id,
    planId: esc.plan100.id,
    claseIds: [esc.lunes07.id],
    desde: ENERO,
    meses: 3,
    reservaVenceEn: enLima('2026-12-29', '10:00'),
    creadoEn: AHORA,
  };
}

export const sembrarC3 = (esc: Escenario039b, sobre: Partial<OpcionesDeCobro> = {}): Promise<CobroSembrado> =>
  sembrarCobro({ ...opcionesDeC3(esc), ...sobre });

export const estadosDe = async (c: CobroSembrado): Promise<string[]> =>
  (await matriculasDelCobro(c.academiaId, c.cobroId)).map((m) => m.estado);

export const textosDeMes = (meses: readonly Mes[]): string[] =>
  meses.map((m) => `${m.anio}-${String(m.mes).padStart(2, '0')}`);

/** Matrículas vigentes de otras personas hasta `cantidad` en el día, la hora y el mes de la clase. */
export function llenarMes(esc: Escenario039b, mes: Mes, cantidad = 20, clase: ClaseDePrueba = esc.lunes07) {
  return llenarClase(esc.e.A.id, clase.id, esc.plan100.id, cantidad, { mes });
}

// Las acciones sobre un cobro, por las rutas de hoy.

export const cobrar = (ctx: AppCarnet, cookie: string, c: CobroSembrado, monto = c.total, sobre: Objeto = {}) =>
  ctx.http.post(rutaCobro(c.solicitudId), cuerpoCobro(monto, sobre), { cookie });

export const aprobar = (ctx: AppCarnet, cookie: string, pagoId: string) =>
  ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });

export const rechazar = (ctx: AppCarnet, cookie: string, pagoId: string) =>
  ctx.http.post(rutaRechazo(pagoId), { motivo: 'La imagen no se lee' }, { cookie });

export const cancelar = (ctx: AppCarnet, cookie: string, c: CobroSembrado) =>
  ctx.http.post(rutaCancelar(c.solicitudId), { motivo: 'Pidió que la cancelen' }, { cookie });

export const ajustar = (ctx: AppCarnet, cookie: string, c: CobroSembrado, monto: string) =>
  ctx.http.post(rutaAjuste(c.solicitudId), { montoAjustado: monto, motivo: 'Rebaja por hermanos' }, { cookie });

export const comprobantePublico = (ctx: AppCarnet, c: CobroSembrado, dia: string = HOY): Promise<RespuestaApi> =>
  subirComprobante(ctx, 'academia-a', {
    token: c.token,
    datos: datosDeComprobante({ monto: c.total, fechaOperacion: dia }),
  });

export const comprobanteDeRecepcion = (
  ctx: AppCarnet,
  cookie: string,
  c: CobroSembrado,
  dia: string = HOY,
): Promise<RespuestaApi> =>
  registrarComprobante(ctx, c.solicitudId, {
    cookie,
    datos: datosDeComprobante({ monto: c.total, fechaOperacion: dia }),
  });

/** Las tres vías por las que se vuelve a pagar un cobro. */
export const VIAS = ['efectivo', 'comprobante público', 'comprobante de recepción'] as const;
export type Via = (typeof VIAS)[number];

export function volverAPagar(ctx: AppCarnet, cookie: string, c: CobroSembrado, via: Via): Promise<RespuestaApi> {
  if (via === 'efectivo') return cobrar(ctx, cookie, c);
  if (via === 'comprobante público') return comprobantePublico(ctx, c);
  return comprobanteDeRecepcion(ctx, cookie, c);
}
