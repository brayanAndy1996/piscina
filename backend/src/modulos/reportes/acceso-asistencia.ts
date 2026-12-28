import {
  type AlcanceDeReporteDeAsistencia,
  consultaAsistenciaAlumnoSchema,
  consultaAsistenciaEntrenadoresSchema,
  consultaAsistenciaGeneralSchema,
  consultaCierresYRecuperacionesSchema,
  consultaClasesParticularesDeReporteSchema,
  consultaExcepcionesSchema,
  consultaMensualidadesSchema,
  consultaOcupacionDeAforoSchema,
  consultaOpcionesDeAsistenciaSchema,
  errorDelRangoConFuturo,
  type FiltrosDeAsistenciaEntrenadores,
  type FiltrosDeAsistenciaGeneral,
  type FiltrosDeOcupacion,
  type FiltrosDeClasesParticulares,
  type FiltrosDeExcepciones,
  type FiltrosDeMensualidades,
  MENSAJE_MES_FUTURO_DE_REPORTE,
  type NombreDeReporteDeAsistencia,
  type Permiso,
  puede,
  rangoConFuturo,
} from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { ValidarCon } from '../../comun/validacion';
import { celdaDelPermiso } from '../autenticacion/alcance';
import { sinPermiso } from '../autenticacion/errores-de-acceso';
import type { SesionVerificada } from '../autenticacion/tipos';
import { type ConsultaCruda, enMinusculas, mesesResueltos, rangoResuelto, sinAusentes } from './acceso';
import { consultaInvalida } from './errores';

/**
 * El acceso común de los reportes de asistencia (spec 034, criterios 1 a 4, 7 y 11). Las comprobaciones, en este orden y antes de leer nada (el middleware y el guard ya
 * decidieron sesión, academia activa, cambio obligatorio y `VER_REPORTES_ASISTENCIA`):
 * 1. el alcance sale de la celda del rol en `MATRIZ_PERMISOS.VER_REPORTES_ASISTENCIA`, no del nombre del rol (DT-2): solo valen `TODO` y `SUS_CLASES`, y `SUS_CLASES` solo en R4 y
 *    en las opciones; todo lo demás (`PROPIO`, una celda vacía) es 403 `SIN_PERMISO`;
 * 2. el permiso del dato: el de la pantalla de la que sale el reporte (`puede(rol, permiso)`); sin él, 403;
 * 3. los parámetros, con el esquema estricto del reporte (`consultaCruda`: uno repetido llega como arreglo y falla): 400 `SOLICITUD_INVALIDA`;
 * 4. con `SUS_CLASES`, un `entrenadorId` distinto del propio es 403 `SIN_PERMISO`, el mismo para cualquier otro (existente o no);
 * 5. el periodo de cada reporte con el reloj de Lima (días, meses, un mes o el mes de hoy): 400.
 * Una función pura: la usan igual la lectura en JSON y las descargas (que la repiten con la sesión vigente cuando les toca el turno, criterio 33).
 */

/** Los ocho reportes de asistencia y operación: R4, R5 y R7 (034a), R10, R11, R13 y R15 (034b) y R6 (035b). */
export type ReporteDeAsistencia = NombreDeReporteDeAsistencia;

/** Lo que cada reporte exige además del permiso `VER_REPORTES_ASISTENCIA` (criterio 1). */
interface Requisitos {
  /** Solo con el alcance `TODO` (R4 es el único que atiende `SUS_CLASES`). */
  readonly soloConTodo: boolean;
  /** El permiso de la pantalla de la que sale el dato (P1); `null` si no tiene. */
  readonly permisoDelDato: Permiso | null;
}

/** El catálogo de los ocho, en el orden de la tabla del criterio 1 (también el de `opciones-asistencia`). */
export const REQUISITOS_DE_REPORTE: Readonly<Record<NombreDeReporteDeAsistencia, Requisitos>> = {
  ASISTENCIA_GENERAL: { soloConTodo: false, permisoDelDato: null },
  ASISTENCIA_ALUMNO: { soloConTodo: true, permisoDelDato: null },
  MENSUALIDADES: { soloConTodo: true, permisoDelDato: 'REGISTRAR_INSCRIPCION_Y_COBRO' },
  CLASES_PARTICULARES: { soloConTodo: true, permisoDelDato: 'AUTORIZAR_CLASES_PARTICULARES' },
  OCUPACION_AFORO: { soloConTodo: true, permisoDelDato: 'CONFIGURAR_PLANES_HORARIOS_AFORO' },
  EXCEPCIONES: { soloConTodo: true, permisoDelDato: 'EXCEPCIONES_ADMINISTRADOR' },
  CIERRES_RECUPERACIONES: { soloConTodo: true, permisoDelDato: 'REGISTRAR_DIAS_CIERRE' },
  // Lo registra recepción: sin permiso del dato (035b, criterio 23; D-42 punto 2).
  ASISTENCIA_ENTRENADORES: { soloConTodo: true, permisoDelDato: null },
};

/** Quién lee y con qué alcance; el rol y el id deciden «sus clases». */
interface ConsultaBase {
  readonly alcance: AlcanceDeReporteDeAsistencia;
  readonly rol: string;
  readonly usuarioId: string;
  readonly desde: string;
  readonly hasta: string;
}

/** R4: el rango de días y los filtros de la clase; con `SUS_CLASES`, el filtro por entrenador ya no existe (es el propio, criterio 7 d). */
export interface ConsultaResueltaDeAsistenciaGeneral extends ConsultaBase {
  readonly reporte: 'ASISTENCIA_GENERAL';
  readonly filtros: FiltrosDeAsistenciaGeneral;
}

/** R5: el alumno (en minúsculas; puede no ser un UUID: es el 404 del alumno, criterio 8) y el rango de meses `AAAA-MM`. */
export interface ConsultaResueltaDeAsistenciaAlumno extends ConsultaBase {
  readonly reporte: 'ASISTENCIA_ALUMNO';
  readonly alumnoId: string;
}

/** R7: un mes (`desde` = `hasta`) y los filtros del listado. */
export interface ConsultaResueltaDeMensualidades extends ConsultaBase {
  readonly reporte: 'MENSUALIDADES';
  readonly filtros: FiltrosDeMensualidades;
}

/** R10: el rango (con futuro acotado) y los filtros del entrenador y del estado de la clase. */
export interface ConsultaResueltaDeClasesParticulares extends ConsultaBase {
  readonly reporte: 'CLASES_PARTICULARES';
  readonly filtros: FiltrosDeClasesParticulares;
}

/** R11: siempre el mes de hoy (`desde` = `hasta` = M) y los filtros de día y hora (038b). */
export interface ConsultaResueltaDeOcupacionDeAforo extends ConsultaBase {
  readonly reporte: 'OCUPACION_AFORO';
  readonly filtros: FiltrosDeOcupacion;
}

/** R13: el rango de días hasta hoy y el tipo opcional. */
export interface ConsultaResueltaDeExcepciones extends ConsultaBase {
  readonly reporte: 'EXCEPCIONES';
  readonly filtros: FiltrosDeExcepciones;
}

/** R15: el rango (con futuro acotado); sin filtros. */
export interface ConsultaResueltaDeCierresYRecuperaciones extends ConsultaBase {
  readonly reporte: 'CIERRES_RECUPERACIONES';
}

/** R6: el rango de días hasta hoy y el entrenador. */
export interface ConsultaResueltaDeAsistenciaEntrenadores extends ConsultaBase {
  readonly reporte: 'ASISTENCIA_ENTRENADORES';
  readonly filtros: FiltrosDeAsistenciaEntrenadores;
}

export type ConsultaResueltaDeAsistencia =
  | ConsultaResueltaDeAsistenciaEntrenadores
  | ConsultaResueltaDeAsistenciaGeneral
  | ConsultaResueltaDeAsistenciaAlumno
  | ConsultaResueltaDeMensualidades
  | ConsultaResueltaDeClasesParticulares
  | ConsultaResueltaDeOcupacionDeAforo
  | ConsultaResueltaDeExcepciones
  | ConsultaResueltaDeCierresYRecuperaciones;

/**
 * El alcance de quien lee (1 y 2): 403 `SIN_PERMISO` si la celda de su rol no es `TODO` ni `SUS_CLASES` (falla cerrada), si es `SUS_CLASES` y el reporte no la atiende, o si le
 * falta el permiso del dato. `reporte` ausente es el de las opciones (las atienden los dos alcances, sin permiso del dato).
 */
export function alcanceDeAsistenciaExigido(
  sesion: SesionVerificada,
  reporte?: NombreDeReporteDeAsistencia,
): AlcanceDeReporteDeAsistencia {
  const celda = celdaDelPermiso(sesion, 'VER_REPORTES_ASISTENCIA');
  if (celda !== 'TODO' && celda !== 'SUS_CLASES') throw sinPermiso();
  if (reporte === undefined) return celda;
  const requisitos = REQUISITOS_DE_REPORTE[reporte];
  if (celda === 'SUS_CLASES' && requisitos.soloConTodo) throw sinPermiso();
  if (requisitos.permisoDelDato !== null && !puede(sesion.usuario.rol, requisitos.permisoDelDato)) throw sinPermiso();
  return celda;
}

/** Con `SUS_CLASES`, solo el propio entrenador (sin distinguir mayúsculas): cualquier otro `entrenadorId`, existente o no, es el mismo 403. */
function exigirEntrenadorPropio(
  alcance: AlcanceDeReporteDeAsistencia,
  usuarioId: string,
  entrenadorId: string | undefined,
): void {
  if (alcance === 'SUS_CLASES' && entrenadorId !== undefined && entrenadorId !== usuarioId.toLowerCase())
    throw sinPermiso();
}

/** El mes que pide R7 (criterio 11 b): sin `mes`, M; posterior a M, 400 en `mes`. */
function mesResuelto(mes: string | undefined, ahora: Date): string {
  const mesDeHoy = hoyEnLima(ahora).slice(0, 7);
  const pedido = mes ?? mesDeHoy;
  if (pedido > mesDeHoy) throw consultaInvalida('mes', MENSAJE_MES_FUTURO_DE_REPORTE);
  return pedido;
}

/** El rango de R10 y R15 (criterio 11 d): hasta puede ser futuro, como mucho hoy + 12 meses − 1 día; sin `hasta`, el fin del mes de hoy. */
function rangoConFuturoResuelto(
  filtro: { desde?: string | undefined; hasta?: string | undefined },
  ahora: Date,
): { desde: string; hasta: string } {
  const hoy = hoyEnLima(ahora);
  const rango = rangoConFuturo(filtro, hoy);
  const error = errorDelRangoConFuturo(rango, hoy);
  if (error !== null) throw consultaInvalida(error.campo, error.mensaje);
  return rango;
}

/** Resuelve la consulta de un reporte para quien lee; lanza 403 o 400 antes de que nadie lea nada. */
export function resolverConsultaDeAsistencia(
  reporte: ReporteDeAsistencia,
  sesion: SesionVerificada,
  cruda: ConsultaCruda,
  ahora: Date,
): ConsultaResueltaDeAsistencia {
  const { rol, id: usuarioId } = sesion.usuario;
  const alcance = alcanceDeAsistenciaExigido(sesion, reporte);
  if (reporte === 'ASISTENCIA_ALUMNO') {
    const consulta = new ValidarCon(consultaAsistenciaAlumnoSchema).transform(cruda);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      alumnoId: consulta.alumnoId.toLowerCase(),
      ...mesesResueltos(consulta, ahora),
    };
  }
  if (reporte === 'MENSUALIDADES') {
    const consulta = new ValidarCon(consultaMensualidadesSchema).transform(cruda);
    const mes = mesResuelto(consulta.mes, ahora);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      desde: mes,
      hasta: mes,
      filtros: sinAusentes({
        estado: consulta.estado,
        planId: enMinusculas(consulta.planId),
        nivel: consulta.nivel,
        claseId: enMinusculas(consulta.claseId),
      }),
    };
  }
  if (reporte === 'CLASES_PARTICULARES') {
    const consulta = new ValidarCon(consultaClasesParticularesDeReporteSchema).transform(cruda);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      ...rangoConFuturoResuelto(consulta, ahora),
      filtros: sinAusentes({ entrenadorId: enMinusculas(consulta.entrenadorId), estado: consulta.estado }),
    };
  }
  if (reporte === 'OCUPACION_AFORO') {
    const consulta = new ValidarCon(consultaOcupacionDeAforoSchema).transform(cruda);
    const mes = hoyEnLima(ahora).slice(0, 7);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      desde: mes,
      hasta: mes,
      filtros: sinAusentes({ diaSemana: consulta.diaSemana, horaInicio: consulta.horaInicio }),
    };
  }
  if (reporte === 'EXCEPCIONES') {
    const consulta = new ValidarCon(consultaExcepcionesSchema).transform(cruda);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      ...rangoResuelto(consulta, ahora, false),
      filtros: sinAusentes({ tipo: consulta.tipo }),
    };
  }
  if (reporte === 'ASISTENCIA_ENTRENADORES') {
    const consulta = new ValidarCon(consultaAsistenciaEntrenadoresSchema).transform(cruda);
    return {
      reporte,
      alcance,
      rol,
      usuarioId,
      ...rangoResuelto(consulta, ahora, false),
      filtros: sinAusentes({ entrenadorId: enMinusculas(consulta.entrenadorId) }),
    };
  }
  if (reporte === 'CIERRES_RECUPERACIONES') {
    const consulta = new ValidarCon(consultaCierresYRecuperacionesSchema).transform(cruda);
    return { reporte, alcance, rol, usuarioId, ...rangoConFuturoResuelto(consulta, ahora) };
  }
  const consulta = new ValidarCon(consultaAsistenciaGeneralSchema).transform(cruda);
  const entrenadorId = enMinusculas(consulta.entrenadorId);
  exigirEntrenadorPropio(alcance, usuarioId, entrenadorId);
  return {
    reporte,
    alcance,
    rol,
    usuarioId,
    ...rangoResuelto(consulta, ahora, false),
    filtros: sinAusentes({
      claseId: enMinusculas(consulta.claseId),
      nivel: consulta.nivel,
      horaInicio: consulta.horaInicio,
      // El propio id equivale a no filtrar (7 d): con `SUS_CLASES` la consulta ya se limita a las clases del entrenador de la sesión.
      entrenadorId: alcance === 'SUS_CLASES' ? undefined : entrenadorId,
    }),
  };
}

/** Las opciones: el alcance exigido y ningún parámetro (cualquiera es un 400). */
export function resolverOpcionesDeAsistencia(
  sesion: SesionVerificada,
  cruda: ConsultaCruda,
): AlcanceDeReporteDeAsistencia {
  const alcance = alcanceDeAsistenciaExigido(sesion);
  new ValidarCon(consultaOpcionesDeAsistenciaSchema).transform(cruda);
  return alcance;
}
