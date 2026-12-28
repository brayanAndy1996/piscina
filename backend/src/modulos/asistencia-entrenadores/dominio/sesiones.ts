import type { NivelNatacion } from '@aquagestion/contratos';
import { diaIsoEnLima, instanteEnLima } from '../../asistencia/dominio/ventana';
import { ocurrenciaCerrada } from '../../cierres/dominio/afectacion';
import type { FranjaDeCierre } from '../../cierres/dominio/franja';
import { vigenciaCubreElMes } from '../../clases/dominio/vigencia';
import { claveDeSesion, type MarcaDeSesion, type SesionDeEntrenador } from './tipos';

export interface ClaseBase {
  readonly id: string;
  readonly nivel: NivelNatacion;
  /** 1 (lunes) a 7, como `diaIsoEnLima`. */
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly entrenadorId: string;
  readonly activo: boolean;
  readonly vigenciaInicio: string | null;
  readonly vigenciaFin: string | null;
  readonly creadoEn: Date;
  /** El último cambio de entrenador, estado o vigencia (`clases.actualizado_en`, DT-21); sin cambios, cuando se creó. */
  readonly cambiadaEn: Date;
}

export interface RecuperacionBase {
  readonly claseId: string;
  readonly fecha: string;
  readonly horaInicio: string;
  readonly horaFin: string;
}

export interface AsistenciaGuardada extends MarcaDeSesion {
  readonly claseId: string;
  readonly fecha: string;
  readonly horaInicio: string;
  readonly horaFin: string;
  readonly anulada: boolean;
}

export interface FaltaGuardada {
  readonly entrenadorId: string;
  readonly claseId: string;
  readonly fecha: string;
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** Desde cuándo vale lo último que se hizo con la cuenta de un entrenador. */
export interface CambiosDelTitular {
  readonly activo: boolean;
  /** Su última baja desde el primer día que se lee; `null` si no la hubo en ese tiempo. */
  readonly bajaEn: Date | null;
  /** Su última reactivación desde el primer día que se lee; `null` si no la hubo en ese tiempo. */
  readonly reactivadoEn: Date | null;
}

/**
 * Criterio 18, f y g: a quien estaba desactivado al empezar la sesión, o se reactivó cuando ya había empezado, no le toca ni falta ni seguida. La baja hecha justo al empezar no cuenta (la sesión estaba en curso) y
 * la reactivación hecha justo al empezar ya no vale para ella. Un inactivo sin baja en el tiempo que se lee lo estaba desde antes.
 */
export function titularAusente(titular: CambiosDelTitular | undefined, inicio: Date): boolean {
  if (!titular) return false;
  if (titular.reactivadoEn !== null && inicio <= titular.reactivadoEn) return true;
  return !titular.activo && (titular.bajaEn === null || inicio > titular.bajaEn);
}

export interface DatosDeSesiones {
  readonly fechas: readonly string[];
  readonly clases: readonly ClaseBase[];
  /** Las recuperaciones de cierre vigentes de esas fechas. */
  readonly recuperaciones: readonly RecuperacionBase[];
  /** Los cierres vigentes de esas fechas. */
  readonly cierres: readonly FranjaDeCierre[];
  readonly asistencias: readonly AsistenciaGuardada[];
  readonly faltas: readonly FaltaGuardada[];
  /** Los entrenadores de la academia, por id. */
  readonly titulares: ReadonlyMap<string, CambiosDelTitular>;
}

interface Horas {
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** La clase activa y vigente ese mes, creada antes de empezar a esa hora. */
function seDicta(clase: ClaseBase, fecha: string, horaInicio: string): boolean {
  const mes = { anio: Number(fecha.slice(0, 4)), mes: Number(fecha.slice(5, 7)) };
  return (
    clase.activo &&
    vigenciaCubreElMes(clase, mes) &&
    clase.creadoEn.getTime() < instanteEnLima(fecha, horaInicio).getTime()
  );
}

/**
 * Las sesiones de las fechas pedidas (spec 035a, «Definiciones»): las de las clases que se dictan ese día (o su recuperación de cierre vigente, con sus horas) y, además, las que ya tienen una asistencia válida o una
 * falta guardada, aunque la clase ya no se dicte o sea de otro. Las cerradas también salen, marcadas. Ordenadas por fecha, hora y clase.
 */
export function armarSesiones(datos: DatosDeSesiones): SesionDeEntrenador[] {
  const clases = new Map(datos.clases.map((clase) => [clase.id, clase]));
  const sesiones: SesionDeEntrenador[] = [];
  for (const fecha of datos.fechas) {
    const dia = diaIsoEnLima(fecha);
    const base = new Map<string, Horas>();
    for (const clase of datos.clases) {
      if (clase.diaSemana === dia && seDicta(clase, fecha, clase.horaInicio)) base.set(clase.id, clase);
    }
    for (const recuperacion of datos.recuperaciones) {
      if (recuperacion.fecha !== fecha) continue;
      const clase = clases.get(recuperacion.claseId);
      if (clase && seDicta(clase, fecha, recuperacion.horaInicio)) base.set(clase.id, recuperacion);
    }
    const asistencias = datos.asistencias.filter((asistencia) => asistencia.fecha === fecha);
    const faltas = datos.faltas.filter((falta) => falta.fecha === fecha);
    const conDatos = new Set([
      ...base.keys(),
      ...faltas.map((falta) => falta.claseId),
      ...asistencias.filter((asistencia) => !asistencia.anulada).map((asistencia) => asistencia.claseId),
    ]);
    for (const claseId of conDatos) {
      const clase = clases.get(claseId);
      if (!clase) continue;
      const falta = faltas.find((candidata) => candidata.claseId === claseId) ?? null;
      const deLaClase = asistencias.filter((asistencia) => asistencia.claseId === claseId);
      const marca = deLaClase.find((asistencia) => !asistencia.anulada) ?? null;
      const deTitular = falta ?? (marca?.tipo === 'TITULAR' ? marca : null);
      const horas: Horas | null = deTitular ?? base.get(claseId) ?? marca;
      if (!horas) continue;
      const titularId = deTitular?.entrenadorId ?? clase.entrenadorId;
      const inicio = instanteEnLima(fecha, horas.horaInicio);
      sesiones.push({
        claseId,
        fecha,
        nivel: clase.nivel,
        horaInicio: horas.horaInicio,
        horaFin: horas.horaFin,
        titularId,
        cerrada: ocurrenciaCerrada(fecha, horas.horaInicio, horas.horaFin, datos.cierres),
        conFalta: falta !== null,
        marca,
        // Con `<=`: un cambio hecho justo al empezar ya no vale para esa sesión.
        cambiadaYaEmpezada: deTitular === null && inicio <= clase.cambiadaEn,
        titularAusente: titularAusente(datos.titulares.get(titularId), inicio),
        anuladaPara: deLaClase.filter((asistencia) => asistencia.anulada).map((asistencia) => asistencia.entrenadorId),
      });
    }
  }
  return sesiones.sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      a.horaInicio.localeCompare(b.horaInicio) ||
      claveDeSesion(a.claseId, a.fecha).localeCompare(claveDeSesion(b.claseId, b.fecha)),
  );
}
