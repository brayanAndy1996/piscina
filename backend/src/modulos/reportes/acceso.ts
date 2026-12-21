import {
  type AlcanceDeReporte,
  consultaDeCajasSchema,
  consultaIngresosSchema,
  consultaOpcionesSchema,
  errorDelRangoDeReporte,
  type FiltrosDeCajas,
  type FiltrosDeIngresos,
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

/** Los reportes de la 033a. */
export type ReporteDeDinero = 'INGRESOS' | 'INGRESOS_DIARIOS' | 'CIERRES_CAJA';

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

export type ConsultaResuelta = ConsultaResueltaDeIngresos | ConsultaResueltaDeCajas;

export type ConsultaCruda = Record<string, string | string[]>;

/** El alcance de quien lee, o 403 `SIN_PERMISO` si la celda de su rol no es `TODO` ni `SU_CAJA` (falla cerrada). */
export function alcanceExigido(rol: string): AlcanceDeReporte {
  const alcance = alcanceDeCajas(rol);
  if (alcance === 'NADA') throw sinPermiso();
  return alcance;
}

/** El UUID en minúsculas, la forma en que se guarda: así «el propio id» no depende de cómo lo escribió quien llama (criterio 7 e). */
const enMinusculas = (personaId: string | undefined): string | undefined => personaId?.toLowerCase();

/** Con `SU_CAJA`, solo la persona misma (sin distinguir mayúsculas): cualquier otro `personaId`, existente o no, es el mismo 403. */
function exigirPersonaPropia(alcance: AlcanceDeReporte, usuarioId: string, personaId: string | undefined): void {
  if (alcance === 'SU_CAJA' && personaId !== undefined && personaId !== usuarioId.toLowerCase()) throw sinPermiso();
}

/** Aplica los valores por omisión del rango y lo comprueba contra hoy en Lima (criterio 10). */
function rangoResuelto(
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

/** Los filtros que llegaron como los lleva la respuesta: solo los presentes. */
function sinAusentes<T extends object>(filtros: T): T {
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
        codigo: consulta.codigo,
      }),
    };
  }
  const validada = new ValidarCon(consultaDeCajasSchema).transform(cruda);
  const consulta = { ...validada, personaId: enMinusculas(validada.personaId) };
  exigirPersonaPropia(alcance, usuarioId, consulta.personaId);
  const rango = rangoResuelto(consulta, ahora, reporte === 'INGRESOS_DIARIOS');
  return { reporte, alcance, rol, usuarioId, ...rango, filtros: sinAusentes({ personaId: consulta.personaId }) };
}

/** Las opciones: el alcance exigido y ningún parámetro (cualquiera es un 400). */
export function resolverOpciones(sesion: SesionVerificada, cruda: ConsultaCruda): AlcanceDeReporte {
  const alcance = alcanceExigido(sesion.usuario.rol);
  new ValidarCon(consultaOpcionesSchema).transform(cruda);
  return alcance;
}
