import { estadoDeLlegada } from '../../asistencia/dominio/llegada';
import { ventanaDeLaClase } from '../../asistencia/dominio/ventana';
import { analizarBloques } from './bloque';
import {
  claveDeSesion,
  type MarcaDeSesion,
  type ParticularDelDia,
  seCruzanLasHoras,
  type SesionDeEntrenador,
} from './tipos';

/**
 * Lo que queda por registrar de las sesiones terminadas (spec 035a, criterios 8 y 17) y, antes de un cambio, de las que están en curso (criterio 18): la asistencia de las seguidas y las faltas. Dominio puro.
 */

export interface DatosDelTitular {
  readonly activo: boolean;
  readonly creadoEn: Date;
}

/**
 * ¿Le toca falta al titular de una sesión (ya terminada o, antes de un cambio, en curso y cubierta)? No si está cerrada, ya la tiene, él tiene una asistencia válida de cualquier tipo (criterio 18, d), es seguida, la
 * clase cambió cuando ya había empezado (18, a), no tiene alumnos (P-4), o el titular está inactivo, se creó o se reactivó después de empezar (18, f). La de quien a esa hora asistió en otra sesión la descarta
 * `asistioALaMismaHora` (18, h).
 */
export function correspondeFalta(
  sesion: SesionDeEntrenador,
  datos: { seguida: boolean; conAlumnos: boolean; titular: DatosDelTitular | undefined },
): boolean {
  const { inicio } = ventanaDeLaClase(sesion.fecha, sesion.horaInicio, sesion.horaFin);
  return (
    !sesion.cerrada &&
    !sesion.conFalta &&
    sesion.marca?.entrenadorId !== sesion.titularId &&
    !sesion.cambiadaYaEmpezada &&
    !sesion.titularAusente &&
    !datos.seguida &&
    datos.conAlumnos &&
    datos.titular !== undefined &&
    datos.titular.activo &&
    datos.titular.creadoEn < inicio
  );
}

/** Criterio 18, h: ¿tiene el titular, a esa misma hora, una asistencia válida en otra sesión (la suya de una recuperación, o un reemplazo)? */
export function asistioALaMismaHora(
  sesion: Pick<SesionDeEntrenador, 'claseId' | 'fecha' | 'horaInicio' | 'horaFin' | 'titularId'>,
  sesiones: readonly (Pick<SesionDeEntrenador, 'claseId' | 'fecha' | 'horaInicio' | 'horaFin'> & {
    readonly marca: Pick<MarcaDeSesion, 'entrenadorId'> | null;
  })[],
): boolean {
  return sesiones.some(
    (otra) =>
      otra.fecha === sesion.fecha &&
      otra.claseId !== sesion.claseId &&
      otra.marca?.entrenadorId === sesion.titularId &&
      seCruzanLasHoras(otra, sesion),
  );
}

export type Pendiente =
  | {
      readonly tipo: 'SEGUIDA';
      readonly sesion: SesionDeEntrenador;
      /** La marca nueva: copia la llegada, el método, el motivo y quién registró de la que sigue (`continuaDe`). */
      readonly marca: MarcaDeSesion;
    }
  | { readonly tipo: 'FALTA'; readonly sesion: SesionDeEntrenador };

export interface EntradaDePendientes {
  readonly ahora: Date;
  readonly sesiones: readonly SesionDeEntrenador[];
  /** Las particulares de esas fechas, sin las canceladas ni las cerradas. */
  readonly particulares: readonly ParticularDelDia[];
  readonly entrenadores: ReadonlyMap<string, DatosDelTitular>;
  /** Las llaves de sesión con alumnos (P-4). */
  readonly conAlumnos: ReadonlySet<string>;
  readonly toleranciaMinutos: number;
  readonly nuevoId: () => string;
  /**
   * Las sesiones que un cambio va a tocar (criterio 18, b y c). De ellas, si están en curso, se resuelve ya lo del titular de antes: su seguida o, si ya la cubre un reemplazo, su falta.
   */
  readonly seVaACambiar?: (sesion: SesionDeEntrenador) => boolean;
}

/** Las acciones en orden de hora: una seguida se resuelve antes que la siguiente. */
export function planificarPendientes(entrada: EntradaDePendientes): Pendiente[] {
  const pendientes: Pendiente[] = [];
  const sesiones = entrada.sesiones.map((sesion) => ({ ...sesion }));
  // El orden es estable (fecha, hora y clase): todos insertan en el mismo, así dos escrituras no se esperan en cruz.
  const ordenadas = [...sesiones].sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) || a.horaInicio.localeCompare(b.horaInicio) || a.claseId.localeCompare(b.claseId),
  );
  for (const sesion of ordenadas) {
    const { inicio, fin } = ventanaDeLaClase(sesion.fecha, sesion.horaInicio, sesion.horaFin);
    const enCurso = fin > entrada.ahora;
    if (enCurso && !(inicio <= entrada.ahora && entrada.seVaACambiar?.(sesion))) continue;
    if (sesion.cerrada || sesion.marca?.tipo === 'TITULAR') continue;
    const delDia = sesiones.filter((otra) => otra.fecha === sesion.fecha);
    const particulares = entrada.particulares.filter((particular) => particular.fecha === sesion.fecha);
    const enBloque = analizarBloques(sesion.titularId, delDia, particulares).get(
      claveDeSesion(sesion.claseId, sesion.fecha),
    );
    const titular = entrada.entrenadores.get(sesion.titularId);
    if (sesion.marca === null && enBloque?.seguida && enBloque.origen) {
      // Antes de que la clase existiera o el titular tuviera cuenta no hay nada que seguir.
      if (!titular || titular.creadoEn >= inicio) continue;
      const origen = enBloque.origen;
      const marca: MarcaDeSesion = {
        ...origen,
        id: entrada.nuevoId(),
        tipo: 'TITULAR',
        estadoLlegada: estadoDeLlegada(origen.llegadaEn, inicio, entrada.toleranciaMinutos),
        continuaDe: origen.id,
      };
      // Las siguientes del bloque la ven como su anterior.
      sesion.marca = marca;
      pendientes.push({ tipo: 'SEGUIDA', sesion, marca });
      continue;
    }
    // En curso y sin nadie todavía, aún se puede marcar: solo queda la falta si ya la cubre un reemplazo.
    if (enCurso && sesion.marca === null) continue;
    const clave = claveDeSesion(sesion.claseId, sesion.fecha);
    const corresponde = correspondeFalta(sesion, {
      seguida: enBloque?.seguida ?? false,
      conAlumnos: entrada.conAlumnos.has(clave),
      titular,
    });
    if (corresponde) pendientes.push({ tipo: 'FALTA', sesion });
  }
  // Al final: una seguida resuelta después, a la misma hora, también lo hace presente.
  return pendientes.filter(
    (pendiente) => pendiente.tipo !== 'FALTA' || !asistioALaMismaHora(pendiente.sesion, sesiones),
  );
}
