import type { CodigoRechazoEntrenador } from '@aquagestion/contratos';
import { estadoDeLlegada } from '../../asistencia/dominio/llegada';
import { instanteEnLima, ventanaDeLaClase } from '../../asistencia/dominio/ventana';
import { type FranjaDeCierre, intervaloDelCierre } from '../../cierres/dominio/franja';
import { analizarBloques, type SesionEnBloque } from './bloque';
import {
  claveDeSesion,
  horaDeLosMinutos,
  type MarcaDeSesion,
  minutosDeLaHora,
  type ParticularDelDia,
  type SesionDeEntrenador,
} from './tipos';

/**
 * Qué se marca con una lectura del QR y si vale un registro a mano (spec 035a, criterios 7, 10, 13 y 15). Dominio puro y exacto en America/Lima: «ahora» llega como instante.
 */

/** Se marca desde 30 minutos antes de empezar el bloque (P-1). */
export const MINUTOS_ANTES = 30;

export function inicioDeLaVentana(fecha: string, inicioDelBloque: string): Date {
  return new Date(instanteEnLima(fecha, inicioDelBloque).getTime() - MINUTOS_ANTES * 60_000);
}

/** La fecha de calendario un día antes de `fecha` (`AAAA-MM-DD`). */
export function diaAnterior(fecha: string): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia - 1)).toISOString().slice(0, 10);
}

/** ¿Se cruzan las franjas `[inicio, fin)`? */
function seCruzanLasHoras(
  a: { horaInicio: string; horaFin: string },
  b: { horaInicio: string; horaFin: string },
): boolean {
  return a.horaInicio < b.horaFin && b.horaInicio < a.horaFin;
}

export interface ProximaSesion {
  readonly horaInicio: string;
  readonly horaFin: string;
  /** Desde cuándo se puede marcar (`HH:MM`). */
  readonly desde: string;
}

export type CodigoDeLectura = 'ASISTENCIA_YA_REGISTRADA' | 'CLASE_REEMPLAZADA' | 'CLASE_CERRADA' | 'SIN_CLASE_AHORA';

export type DecisionDeLectura =
  | { readonly tipo: 'MARCAR'; readonly sesion: SesionDeEntrenador }
  | {
      readonly tipo: 'RECHAZO';
      readonly codigo: CodigoDeLectura;
      readonly sesion: SesionDeEntrenador | null;
      /** La marca que ya existe: la suya (o la que sigue) o la de quien lo reemplazó. */
      readonly marca: MarcaDeSesion | null;
      readonly proxima: ProximaSesion | null;
    };

export interface EntradaDeLectura {
  readonly ahora: Date;
  /** Hoy en Lima. */
  readonly fecha: string;
  readonly entrenadorId: string;
  /** Todas las sesiones de hoy. */
  readonly sesiones: readonly SesionDeEntrenador[];
  /** Las particulares de hoy, sin las canceladas ni las cerradas. */
  readonly particulares: readonly ParticularDelDia[];
  /** Los cierres vigentes de hoy. */
  readonly cierres: readonly FranjaDeCierre[];
}

/**
 * Se marca la sesión más temprana de su ventana (de la que es titular) que no tenga asistencia válida ni sea seguida. Si no hay, se mira la que está en curso o, si no, la próxima de la ventana; sin ninguna, si la
 * piscina está cerrada a esa hora o no le toca clase.
 */
export function decidirLectura(entrada: EntradaDeLectura): DecisionDeLectura {
  const { ahora, fecha, entrenadorId, sesiones } = entrada;
  const analisis = analizarBloques(entrenadorId, sesiones, entrada.particulares);
  const suyas = [...analisis.values()].sort((a, b) => a.sesion.horaInicio.localeCompare(b.sesion.horaInicio));
  const enVentana = suyas.filter(({ sesion, inicioDelBloque }) => {
    const instante = ahora.getTime();
    const fin = ventanaDeLaClase(fecha, sesion.horaInicio, sesion.horaFin).fin;
    return instante >= inicioDeLaVentana(fecha, inicioDelBloque).getTime() && instante < fin.getTime();
  });

  /** Una marca suya en otra clase a la misma hora (cubre a otro mientras tenía la suya). */
  const ocupadoEn = ({ sesion }: SesionEnBloque): SesionDeEntrenador | null =>
    sesiones.find(
      (otra) =>
        otra.claseId !== sesion.claseId && otra.marca?.entrenadorId === entrenadorId && seCruzanLasHoras(otra, sesion),
    ) ?? null;

  const porMarcar = enVentana.find(
    (candidata) =>
      candidata.sesion.titularId === entrenadorId &&
      candidata.sesion.marca === null &&
      !candidata.seguida &&
      ocupadoEn(candidata) === null,
  );
  if (porMarcar) return { tipo: 'MARCAR', sesion: porMarcar.sesion };

  const enCurso =
    enVentana.find(({ sesion }) => ahora >= ventanaDeLaClase(fecha, sesion.horaInicio, sesion.horaFin).inicio) ??
    enVentana[0];
  if (enCurso) {
    const { sesion, origen } = enCurso;
    const marca = sesion.marca ?? origen ?? ocupadoEn(enCurso)?.marca ?? null;
    const reemplazada = sesion.marca !== null && sesion.marca.entrenadorId !== entrenadorId;
    return {
      tipo: 'RECHAZO',
      codigo: reemplazada ? 'CLASE_REEMPLAZADA' : 'ASISTENCIA_YA_REGISTRADA',
      sesion,
      marca,
      proxima: null,
    };
  }

  const cerrada =
    entrada.cierres.some((cierre) => {
      const intervalo = intervaloDelCierre(cierre);
      return cierre.fecha === fecha && ahora >= intervalo.inicio && ahora < intervalo.fin;
    }) ||
    sesiones.some(
      (sesion) =>
        sesion.cerrada &&
        sesion.titularId === entrenadorId &&
        ahora >= inicioDeLaVentana(fecha, sesion.horaInicio) &&
        ahora < ventanaDeLaClase(fecha, sesion.horaInicio, sesion.horaFin).fin,
    );
  if (cerrada) return { tipo: 'RECHAZO', codigo: 'CLASE_CERRADA', sesion: null, marca: null, proxima: null };

  const siguiente = suyas.find(
    ({ sesion, inicioDelBloque }) =>
      sesion.titularId === entrenadorId && sesion.marca === null && ahora < inicioDeLaVentana(fecha, inicioDelBloque),
  );
  return {
    tipo: 'RECHAZO',
    codigo: 'SIN_CLASE_AHORA',
    sesion: null,
    marca: null,
    proxima: siguiente
      ? {
          horaInicio: siguiente.sesion.horaInicio,
          horaFin: siguiente.sesion.horaFin,
          desde: horaDeLosMinutos(minutosDeLaHora(siguiente.inicioDelBloque) - MINUTOS_ANTES),
        }
      : null,
  };
}

/** Las fechas en que se registra y se anula (P-6): del mes en curso y del anterior, hasta hoy. */
export function fechaPermitida(fecha: string, hoy: string): boolean {
  return fecha <= hoy && fecha >= primerDiaDelMesAnterior(hoy);
}

/** El día 1 del mes anterior al de `hoy` (`AAAA-MM-DD`). */
export function primerDiaDelMesAnterior(hoy: string): string {
  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  const anterior = mes === 1 ? { anio: anio - 1, mes: 12 } : { anio, mes: mes - 1 };
  return `${anterior.anio}-${String(anterior.mes).padStart(2, '0')}-01`;
}

export type CodigoDeRegistro = Extract<
  CodigoRechazoEntrenador,
  | 'FECHA_NO_PERMITIDA'
  | 'CLASE_CERRADA'
  | 'SIN_CLASE_ESE_DIA'
  | 'CLASE_NO_INICIADA'
  | 'TITULAR_DISTINTO'
  | 'CLASE_YA_REGISTRADA'
  | 'ENTRENADOR_OCUPADO'
  | 'HORA_FUERA_DE_LA_CLASE'
>;

export interface EntradaDeRegistro {
  readonly ahora: Date;
  readonly hoy: string;
  readonly fecha: string;
  readonly entrenadorId: string;
  readonly claseId: string;
  readonly reemplazo: boolean;
  /** La hora de llegada escrita (`HH:MM`); sin ella, llegó ahora. */
  readonly horaLlegada: string | null;
  readonly toleranciaMinutos: number;
  /** Todas las sesiones de esa fecha. */
  readonly sesiones: readonly SesionDeEntrenador[];
  /** Las particulares de esa fecha, sin las canceladas ni las cerradas. */
  readonly particulares: readonly ParticularDelDia[];
}

export type DecisionDeRegistro =
  | {
      readonly tipo: 'REGISTRAR';
      readonly sesion: SesionDeEntrenador;
      readonly llegadaEn: Date;
      readonly estadoLlegada: 'PUNTUAL' | 'TARDE' | null;
    }
  | {
      readonly tipo: 'RECHAZO';
      readonly codigo: CodigoDeRegistro;
      readonly sesion: SesionDeEntrenador | null;
      readonly marca: MarcaDeSesion | null;
      /** La ventana de la hora de llegada, para el mensaje. */
      readonly desde?: string;
    };

/** ¿Está en el agua a la hora de `sesion`? Su propia clase, otra marca suya o una particular no cancelada (P-5). */
function ocupado(entrada: EntradaDeRegistro, sesion: SesionDeEntrenador): boolean {
  const { entrenadorId } = entrada;
  const enOtraClase = entrada.sesiones.some(
    (otra) =>
      otra.claseId !== sesion.claseId &&
      seCruzanLasHoras(otra, sesion) &&
      (otra.marca?.entrenadorId === entrenadorId ||
        (entrada.reemplazo && !otra.cerrada && otra.titularId === entrenadorId)),
  );
  if (enOtraClase) return true;
  return entrada.particulares.some((particular) => {
    if (particular.entrenadorId !== entrenadorId) return false;
    const inicio = minutosDeLaHora(particular.horaInicio);
    return (
      inicio < minutosDeLaHora(sesion.horaFin) &&
      minutosDeLaHora(sesion.horaInicio) < inicio + particular.duracionMinutos
    );
  });
}

/**
 * Un registro a mano (criterio 13), con los errores en su orden: `FECHA_NO_PERMITIDA` → `CLASE_CERRADA` → `SIN_CLASE_ESE_DIA` → `CLASE_NO_INICIADA` → `TITULAR_DISTINTO` → `CLASE_YA_REGISTRADA` →
 * `ENTRENADOR_OCUPADO` → `HORA_FUERA_DE_LA_CLASE`. La hora va desde 30 minutos antes del bloque del titular hasta antes del fin de la clase y nunca después de ahora.
 */
export function decidirRegistro(entrada: EntradaDeRegistro): DecisionDeRegistro {
  const rechazo = (
    codigo: CodigoDeRegistro,
    sesion: SesionDeEntrenador | null = null,
    marca: MarcaDeSesion | null = sesion?.marca ?? null,
  ): DecisionDeRegistro => ({ tipo: 'RECHAZO', codigo, sesion, marca });

  const { ahora, fecha, entrenadorId } = entrada;
  if (!fechaPermitida(fecha, entrada.hoy)) return rechazo('FECHA_NO_PERMITIDA');
  const sesion = entrada.sesiones.find((candidata) => candidata.claseId === entrada.claseId) ?? null;
  if (sesion?.cerrada) return rechazo('CLASE_CERRADA', sesion);
  if (!sesion) return rechazo('SIN_CLASE_ESE_DIA');

  const delTitular = analizarBloques(sesion.titularId, entrada.sesiones, entrada.particulares).get(
    claveDeSesion(sesion.claseId, sesion.fecha),
  );
  const desde = inicioDeLaVentana(fecha, delTitular?.inicioDelBloque ?? sesion.horaInicio);
  if (ahora < desde) return rechazo('CLASE_NO_INICIADA', sesion);

  if (entrada.reemplazo === (sesion.titularId === entrenadorId)) return rechazo('TITULAR_DISTINTO', sesion);
  if (sesion.marca !== null) return rechazo('CLASE_YA_REGISTRADA', sesion);
  // Una seguida ya cuenta como registrada para su titular, aunque la tarea todavía no la haya guardado (solo en las fechas que la tarea mira: hoy y ayer).
  if (!entrada.reemplazo && delTitular?.seguida && fecha >= diaAnterior(entrada.hoy)) {
    return rechazo('CLASE_YA_REGISTRADA', sesion, delTitular.origen);
  }
  if (ocupado(entrada, sesion)) return rechazo('ENTRENADOR_OCUPADO', sesion);

  const { inicio, fin } = ventanaDeLaClase(fecha, sesion.horaInicio, sesion.horaFin);
  const llegada =
    entrada.horaLlegada === null ? (ahora < fin ? ahora : null) : instanteEnLima(fecha, entrada.horaLlegada);
  if (llegada === null || llegada < desde || llegada >= fin || llegada > ahora) {
    return rechazo('HORA_FUERA_DE_LA_CLASE', sesion);
  }
  return {
    tipo: 'REGISTRAR',
    sesion,
    llegadaEn: llegada,
    estadoLlegada: entrada.reemplazo ? null : estadoDeLlegada(llegada, inicio, entrada.toleranciaMinutos),
  };
}
