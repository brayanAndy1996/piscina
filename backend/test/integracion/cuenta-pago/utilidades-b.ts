// spec: 043-pagos-pendientes (pruebas protegidas)
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { type AlumnoDeAsistencia, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, type RespuestaCarnet } from '../../utilidades/escenario-carnet';
import { asegurarCajaDelDia } from '../../utilidades/escenario-faltas';
import { cookiesDePagos } from '../../utilidades/escenario-pagos';
import { rutaAprobacion, rutaRechazo } from '../../utilidades/escenario-pagos-007b';
import {
  crearAlumnoDeNoviembre,
  cuerpoEfectivoRenovacion,
  datosComprobanteRenovacion,
  diaDeLima,
  prepararEscenarioDeRenovacion,
  renovacionDe,
  renovarConComprobante,
  renovarEnEfectivo,
  type SeleccionDeRenovacion,
  seleccionDeDiciembre,
} from '../../utilidades/escenario-renovacion';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { CLAVE_COMUN, cookieDeUsuario } from '../../utilidades/usuarios';

/**
 * Utilidades del grupo B de las pruebas protegidas de la 043a (criterios 6 a 12 y 14 a 19). Solo usan SQL, HTTP y los contratos públicos.
 *
 * EL CAMINO PARA BLOQUEAR UNA CUENTA es el real: un alumno de A (o de B) con noviembre de 2026 pagado y su cuenta (`deudor`) y el reloj. El
 * último día cubierto es el 30/11; el 1/12 es el día 1 de deuda, el 13, 14 y 15/12 faltan 3, 2 y 1, y desde el 16/12 a las 00:00 de Lima la
 * cuenta está bloqueada. Diciembre de 2026 empieza un martes: el 20 es domingo y el 21, lunes.
 */

export const DIA_13 = '2026-12-13';
export const DIA_15 = '2026-12-15';
export const DIA_16 = '2026-12-16';
/** Domingo 20/12: el día en que la familia bloqueada paga. */
export const DIA_PAGO = '2026-12-20';
export const LUNES_21 = '2026-12-21';

export const CODIGO_BLOQUEO = 'CUENTA_BLOQUEADA_POR_PAGO';
export const MENSAJE_BLOQUEO = 'Tu cuenta está bloqueada por falta de pago. Acércate a la academia.';

export const RUTA_MI_CUENTA = '/api/mi-cuenta';
export const RUTA_APARTE = '/api/mensualidades/aparte';
export const rutaCuenta = (alumnoId: string): string => `/api/alumnos/${alumnoId}/cuenta`;
export const rutaReactivacion = (alumnoId: string): string => `/api/alumnos/${alumnoId}/cuenta/reactivacion`;

export const prepararB = (ctx: AppCarnet): Promise<EscenarioDeAsistencia> => prepararEscenarioDeRenovacion(ctx);

/** Fija el reloj en el día y la hora de Lima y devuelve las sesiones del personal firmadas para ese instante. */
export function ir(ctx: AppCarnet, esc: EscenarioDeAsistencia, dia: string, hora = '10:00') {
  const instante = enLima(dia, hora);
  ctx.reloj.fijar(instante);
  return cookiesDePagos(esc.e, instante);
}

/** Lo mismo, con la caja de la secretaria de A abierta ese día (el efectivo la exige). */
export async function irConCaja(ctx: AppCarnet, esc: EscenarioDeAsistencia, dia: string, hora = '10:00') {
  const cookies = ir(ctx, esc, dia, hora);
  await asegurarCajaDelDia(esc, dia);
  return cookies;
}

export const deudor = (
  ctx: AppCarnet,
  esc: EscenarioDeAsistencia,
  opciones: Parameters<typeof crearAlumnoDeNoviembre>[2] = {},
): Promise<AlumnoDeAsistencia> => crearAlumnoDeNoviembre(ctx, esc, opciones);

/** La sesión de la cuenta del alumno firmada en el instante que marca el reloj (la del alumno dura 30 días). */
export const cookieDeAlumno = (ctx: AppCarnet, alumno: Pick<AlumnoDeAsistencia, 'usuarioId' | 'academiaId'>): string =>
  cookieDeUsuario({ id: alumno.usuarioId, academiaId: alumno.academiaId, rol: 'ALUMNO' }, ctx.reloj.ahora());

export const codigoDe = (r: Pick<RespuestaApi, 'body'>): unknown => r.body?.['codigo'];
export const estadoYCodigo = (r: Pick<RespuestaApi, 'status' | 'body'>): [number, unknown] => [r.status, codigoDe(r)];

/** La premisa de casi todo: la cuenta de esa sesión está bloqueada (403 `CUENTA_BLOQUEADA_POR_PAGO` en el panel). */
export async function exigirBloqueada(ctx: AppCarnet, cookie: string): Promise<void> {
  const respuesta = await ctx.http.get('/api/mi-panel', { cookie });
  expect(estadoYCodigo(respuesta), `la cuenta debería estar bloqueada: ${respuesta.texto.slice(0, 300)}`).toEqual([
    403,
    CODIGO_BLOQUEO,
  ]);
}

export async function exigirAbierta(ctx: AppCarnet, cookie: string): Promise<void> {
  const respuesta = await ctx.http.get('/api/mi-panel', { cookie });
  expect(respuesta.status, `la cuenta debería estar abierta: ${respuesta.texto.slice(0, 300)}`).toBe(200);
}

// ---------------------------------------------------------------------------------------------------------------------
// Ingreso
// ---------------------------------------------------------------------------------------------------------------------

export const ingresar = (ctx: AppCarnet, dni: string, clave = CLAVE_COMUN, nombreCorto = 'academia-a') =>
  ctx.http.post(`/api/a/${nombreCorto}/sesion`, { usuario: dni, clave });

export function cookieDelIngreso(respuesta: RespuestaCarnet): string {
  expect(respuesta.status, `ingreso: ${respuesta.texto.slice(0, 300)}`).toBe(200);
  const cookie = respuesta.headers.get('set-cookie')?.split(';')[0];
  expect(cookie, 'el ingreso no devolvió la cookie').toMatch(/^aq_sesion=./);
  return cookie as string;
}

export const usuarioDe = (r: Pick<RespuestaApi, 'body'>): Record<string, unknown> =>
  (r.body?.['usuario'] ?? {}) as Record<string, unknown>;

// ---------------------------------------------------------------------------------------------------------------------
// Pagos y reactivación
// ---------------------------------------------------------------------------------------------------------------------

/** Diciembre (o `mes`) con el plan de A: tres veces por semana, S/ 120.00, lunes, miércoles y viernes a las 18:00. */
export const seleccion = (
  esc: EscenarioDeAsistencia,
  sobre: Partial<SeleccionDeRenovacion> = {},
): SeleccionDeRenovacion => seleccionDeDiciembre(esc, sobre);

/** La misma selección en la academia B. */
export const seleccionDeB = (
  esc: EscenarioDeAsistencia,
  sobre: Partial<SeleccionDeRenovacion> = {},
): SeleccionDeRenovacion =>
  seleccionDeDiciembre(esc, {
    planId: esc.e.planB.id,
    claseIds: [esc.e.lunesB.id, esc.e.miercolesB.id, esc.e.viernesB.id],
    ...sobre,
  });

export const pagarEnEfectivo = (ctx: AppCarnet, cookie: string, alumnoId: string, sel: SeleccionDeRenovacion) =>
  renovarEnEfectivo(ctx, cookie, alumnoId, cuerpoEfectivoRenovacion(sel, '120.00'));

/** Registra un Yape de la renovación (queda en revisión); la fecha de operación es la del reloj. */
export const registrarYape = (ctx: AppCarnet, cookie: string, alumnoId: string, sel: SeleccionDeRenovacion) =>
  renovarConComprobante(ctx, alumnoId, {
    cookie,
    datos: datosComprobanteRenovacion(sel, '120.00', diaDeLima(ctx.reloj.ahora())),
  });

export const pagoIdDe = (r: RespuestaApi): string => renovacionDe(r).pago.id;

export const aprobar = (ctx: AppCarnet, cookie: string, pagoId: string) =>
  ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });

export const rechazar = (ctx: AppCarnet, cookie: string, pagoId: string) =>
  ctx.http.post(rutaRechazo(pagoId), { motivo: 'La imagen no se lee' }, { cookie });

export const reactivar = (ctx: AppCarnet, cookie: string | undefined, alumnoId: string) =>
  ctx.http.post(rutaReactivacion(alumnoId), undefined, { cookie });

export function exigirReactivada(respuesta: RespuestaCarnet, reactivada: boolean): void {
  expect(respuesta.status, `reactivar: ${respuesta.texto.slice(0, 400)}`).toBe(200);
  expect(respuesta.body).toEqual({ reactivada });
}

export function exigirSinPago(respuesta: RespuestaCarnet, motivo: 'SIN_PAGO' | 'PAGO_EN_REVISION'): void {
  expect(estadoYCodigo(respuesta), respuesta.texto.slice(0, 400)).toEqual([409, 'REACTIVACION_SIN_PAGO']);
  expect((respuesta.body?.['detalles'] as Record<string, unknown> | undefined)?.['motivo']).toBe(motivo);
}

// ---------------------------------------------------------------------------------------------------------------------
// La tabla `bloqueos_cuenta` (criterio 13)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaBloqueo {
  id: string;
  alumno_id: string;
  /** Como texto: una fecha o un instante, según la migración; sus primeros 10 caracteres son el día. */
  bloqueada_desde: string;
  pagado_hasta: string | null;
  reactivada_en: Date | null;
  reactivada_por: string | null;
}

/** Los bloqueos guardados de una academia (de un alumno, si se indica). */
export async function bloqueos(academiaId: string, alumnoId?: string): Promise<FilaBloqueo[]> {
  try {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT id, alumno_id, bloqueada_desde::text AS bloqueada_desde, pagado_hasta::text AS pagado_hasta, reactivada_en, reactivada_por
         FROM bloqueos_cuenta
        WHERE academia_id = $1::uuid AND ($2::uuid IS NULL OR alumno_id = $2::uuid)
        ORDER BY creado_en, id`,
      [academiaId, alumnoId ?? null],
      { academiaId },
    );
    return rows as FilaBloqueo[];
  } catch (error) {
    if ((error as { code?: string }).code === '42P01') {
      throw new Error('Falta la funcionalidad de la 043a: la migración de `bloqueos_cuenta` no está aplicada.', {
        cause: error,
      });
    }
    throw error;
  }
}

export const dia = (texto: string | null): string | null => (texto === null ? null : texto.slice(0, 10));
