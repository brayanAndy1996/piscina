import {
  type AlcanceDeReporte,
  consultaDeCajasSchema,
  consultaAjustesDeMontoSchema,
  consultaInscripcionesEnLineaSchema,
  consultaIngresosSchema,
  consultaOpcionesSchema,
  consultaPagosEntrenadoresSchema,
  consultaPagosYapeTransferenciaSchema,
  type EstadoDePagoDeReporte,
  errorDelRangoDeMesesDeReporte,
  errorDelRangoDeReporte,
  type FiltrosDeCajas,
  type FiltrosDeIngresos,
  rangoDeMesesDeReporte,
  rangoDeReporte,
} from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { ValidarCon } from '../../comun/validacion';
import { sinPermiso } from '../autenticacion/errores-de-acceso';
import type { SesionVerificada } from '../autenticacion/tipos';
import { alcanceDeCajas } from '../caja';
import { consultaInvalida } from './errores';

/**
 * El acceso común de los reportes de dinero (spec 033, criterios 1 a 4 y 7). Las comprobaciones, en este orden y antes de leer nada (el middleware y el guard ya
 * decidieron sesión, academia activa, cambio obligatorio y permiso):
 * 1. el alcance sale de la matriz (`alcanceDeCajas(rol)`, no del nombre del rol): `NADA` es 403 `SIN_PERMISO`;
 * 2. los parámetros, con el esquema estricto del reporte (`consultaCruda`: uno repetido llega como arreglo y falla): 400 `SOLICITUD_INVALIDA`;
 * 3. con `SU_CAJA`, un `personaId` distinto del propio es 403 `SIN_PERMISO`, el mismo para cualquier otro;
 * 4. los valores por omisión del rango con el reloj de Lima y que `hasta` no sea futuro ni el periodo pase de 12 meses: 400.
 * Una función pura: la usan igual la lectura en JSON y las descargas (que la repiten con la sesión vigente cuando les toca el turno, criterio 38).
 */

/** Los reportes de dinero: R1, R2 y R3 (033a), R8 y R14 (033b) y R9 «Ajustes de monto» (039). */
export type ReporteDeDinero =
  | 'INGRESOS'
  | 'INGRESOS_DIARIOS'
  | 'CIERRES_CAJA'
  | 'PAGOS_YAPE_TRANSFERENCIA'
  | 'AJUSTES_DE_MONTO'
  | 'PAGOS_ENTRENADORES';

/** Los reportes que solo lee quien tiene el alcance `TODO` (el administrador): la secretaria, 403 (criterio 1, P2). */
const REPORTES_SOLO_CON_TODO: ReadonlySet<ReporteDeDinero> = new Set(['AJUSTES_DE_MONTO', 'PAGOS_ENTRENADORES']);

/** Quién lee y con qué alcance; el rol y el id deciden `condicionDeAlcance`. */
interface ConsultaBase {
  readonly alcance: AlcanceDeReporte;
  readonly rol: string;
  readonly usuarioId: string;
  readonly desde: string;
  readonly hasta: string;
}

export interface ConsultaResueltaDeIngresos extends ConsultaBase {
  readonly reporte: 'INGRESOS';
  readonly filtros: FiltrosDeIngresos;
}

export interface ConsultaResueltaDeCajas extends ConsultaBase {
  readonly reporte: 'INGRESOS_DIARIOS' | 'CIERRES_CAJA';
  readonly filtros: FiltrosDeCajas;
}

/** R8: el rango de días y el estado opcional. Con `SU_CAJA`, los rechazados son solo los que rechazó `usuarioId` (criterio 8). */
export interface ConsultaResueltaDePagosYape extends ConsultaBase {
  readonly reporte: 'PAGOS_YAPE_TRANSFERENCIA';
  readonly filtros: { readonly estado?: EstadoDePagoDeReporte };
}

/** R9 (039): el rango de días y, opcional, quién ajustó (en minúsculas). */
export interface ConsultaResueltaDeAjustes extends ConsultaBase {
  readonly reporte: 'AJUSTES_DE_MONTO';
  readonly filtros: { readonly ajustadoPorId?: string };
}

/** R14: `desde` y `hasta` son meses `AAAA-MM`, y el entrenador opcional (en minúsculas). */
export interface ConsultaResueltaDePagosEntrenadores extends ConsultaBase {
  readonly reporte: 'PAGOS_ENTRENADORES';
  readonly filtros: { readonly entrenadorId?: string };
}

export type ConsultaResuelta =
  | ConsultaResueltaDeIngresos
  | ConsultaResueltaDeCajas
  | ConsultaResueltaDePagosYape
  | ConsultaResueltaDeAjustes
  | ConsultaResueltaDePagosEntrenadores;

export type ConsultaCruda = Record<string, string | string[]>;

/** El alcance de quien lee, o 403 `SIN_PERMISO` si la celda de su rol no es `TODO` ni `SU_CAJA` (falla cerrada). */
export function alcanceExigido(rol: string): AlcanceDeReporte {
  const alcance = alcanceDeCajas(rol);
  if (alcance === 'NADA') throw sinPermiso();
  return alcance;
}

/** El UUID en minúsculas, la forma en que se guarda: así «el propio id» no depende de cómo lo escribió quien llama (criterio 7 e). */
export const enMinusculas = (personaId: string | undefined): string | undefined => personaId?.toLowerCase();

/** Con `SU_CAJA`, solo la persona misma (sin distinguir mayúsculas): cualquier otro `personaId`, existente o no, es el mismo 403. */
function exigirPersonaPropia(alcance: AlcanceDeReporte, usuarioId: string, personaId: string | undefined): void {
  if (alcance === 'SU_CAJA' && personaId !== undefined && personaId !== usuarioId.toLowerCase()) throw sinPermiso();
}

/** Aplica los valores por omisión del rango y lo comprueba contra hoy en Lima (criterio 10). */
export function rangoResuelto(
  filtro: { desde?: string | undefined; hasta?: string | undefined },
  ahora: Date,
  unSoloDia: boolean,
): { desde: string; hasta: string } {
  const hoy = hoyEnLima(ahora);
  const rango = rangoDeReporte(filtro, hoy, { unSoloDia });
  const error = errorDelRangoDeReporte(rango, hoy);
  if (error !== null) throw consultaInvalida(error.campo, error.mensaje);
  return rango;
}

/** Aplica los valores por omisión del rango de meses de R14 y lo comprueba contra el mes de hoy en Lima (criterio 10 d). */
export function mesesResueltos(
  filtro: { desde?: string | undefined; hasta?: string | undefined },
  ahora: Date,
): { desde: string; hasta: string } {
  const mesDeHoy = hoyEnLima(ahora).slice(0, 7);
  const rango = rangoDeMesesDeReporte(filtro, mesDeHoy);
  const error = errorDelRangoDeMesesDeReporte(rango, mesDeHoy);
  if (error !== null) throw consultaInvalida(error.campo, error.mensaje);
  return rango;
}

/** Los filtros que llegaron como los lleva la respuesta: solo los presentes. */
export function sinAusentes<T extends object>(filtros: T): T {
  return Object.fromEntries(Object.entries(filtros).filter(([, valor]) => valor !== undefined)) as T;
}

/** Resuelve la consulta de un reporte para quien lee; lanza 403 o 400 antes de que nadie lea nada. */
export function resolverConsulta(
  reporte: ReporteDeDinero,
  sesion: SesionVerificada,
  cruda: ConsultaCruda,
  ahora: Date,
): ConsultaResuelta {
  const { rol, id: usuarioId } = sesion.usuario;
  const alcance = alcanceExigido(rol);
  // R9 y R14 exigen `TODO` (criterio 2): con `SU_CAJA` son 403, también antes de mirar los parámetros.
  if (REPORTES_SOLO_CON_TODO.has(reporte) && alcance !== 'TODO') throw sinPermiso();
  if (reporte === 'PAGOS_YAPE_TRANSFERENCIA') {
    const consulta = new ValidarCon(consultaPagosYapeTransferenciaSchema).transform(cruda);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      ...rangoResuelto(consulta, ahora, false),
      filtros: sinAusentes({ estado: consulta.estado }),
    };
  }
  if (reporte === 'AJUSTES_DE_MONTO') {
    const consulta = new ValidarCon(consultaAjustesDeMontoSchema).transform(cruda);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      ...rangoResuelto(consulta, ahora, false),
      filtros: sinAusentes({ ajustadoPorId: enMinusculas(consulta.ajustadoPorId) }),
    };
  }
  if (reporte === 'PAGOS_ENTRENADORES') {
    const consulta = new ValidarCon(consultaPagosEntrenadoresSchema).transform(cruda);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      ...mesesResueltos(consulta, ahora),
      filtros: sinAusentes({ entrenadorId: enMinusculas(consulta.entrenadorId) }),
    };
  }
  if (reporte === 'INGRESOS') {
    const validada = new ValidarCon(consultaIngresosSchema).transform(cruda);
    const consulta = { ...validada, personaId: enMinusculas(validada.personaId) };
    exigirPersonaPropia(alcance, usuarioId, consulta.personaId);
    const rango = rangoResuelto(consulta, ahora, false);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      ...rango,
      filtros: sinAusentes({
        metodo: consulta.metodo,
        concepto: consulta.concepto,
        planId: consulta.planId,
        personaId: consulta.personaId,
      }),
    };
  }
  const validada = new ValidarCon(consultaDeCajasSchema).transform(cruda);
  const consulta = { ...validada, personaId: enMinusculas(validada.personaId) };
  exigirPersonaPropia(alcance, usuarioId, consulta.personaId);
  const rango = rangoResuelto(consulta, ahora, reporte === 'INGRESOS_DIARIOS');
  return { reporte, alcance, rol, usuarioId, ...rango, filtros: sinAusentes({ personaId: consulta.personaId }) };
}

/** «Inscripciones en línea» (044): quién lee, con el alcance `TODO`, y el rango. No tiene filtros. */
export interface ConsultaResueltaDeInscripciones extends ConsultaBase {
  readonly reporte: 'INSCRIPCIONES_EN_LINEA';
}

/**
 * El acceso y los parámetros de «Inscripciones en línea» (044, criterios 1 y 6): exige el alcance `TODO` de la matriz, como R9 y R14 (la secretaria, 403 antes de mirar
 * los parámetros), y aplica el rango de la 033.
 */
export function resolverInscripciones(
  sesion: SesionVerificada,
  cruda: ConsultaCruda,
  ahora: Date,
): ConsultaResueltaDeInscripciones {
  const { rol, id: usuarioId } = sesion.usuario;
  const alcance = alcanceExigido(rol);
  if (alcance !== 'TODO') throw sinPermiso();
  const consulta = new ValidarCon(consultaInscripcionesEnLineaSchema).transform(cruda);
  return { reporte: 'INSCRIPCIONES_EN_LINEA', alcance, rol, usuarioId, ...rangoResuelto(consulta, ahora, false) };
}

/** Las opciones: el alcance exigido y ningún parámetro (cualquiera es un 400). */
export function resolverOpciones(sesion: SesionVerificada, cruda: ConsultaCruda): AlcanceDeReporte {
  const alcance = alcanceExigido(sesion.usuario.rol);
  new ValidarCon(consultaOpcionesSchema).transform(cruda);
  return alcance;
}
