import type { EstadoClaseParticular, EstadoLlegada } from '@aquagestion/contratos';
import { estadoDeLlegada } from '../../asistencia/dominio/llegada';
import { dentroDeLaVentana, instanteEnLima, ventanaDeLaClase } from '../../asistencia/dominio/ventana';
import { horaFinDe } from './horario';

/**
 * Registrar que la sesión de una clase particular se dio (spec 016b, criterios 30 y 31; D-11, D-16, RNF-12). Funciones puras, sin base de datos ni reloj propio: «ahora» llega leído
 * después de los bloqueos y nada depende de la zona del proceso. La ventana es la de la 009 (`[inicio, fin)` en America/Lima).
 */

/** Qué hacer según el estado de la clase (criterio 30): el estado decide antes que la ventana. */
export type DecisionPorEstado = 'CONTINUAR' | 'YA_REGISTRADA' | 'NO_PAGADA' | 'NO_REGISTRABLE';

/** `PAGADA` sigue; `REALIZADA` ya tiene su asistencia; `AUTORIZADA` no se pagó; `CREADA` y `CANCELADA` no se registran. */
export function decidirPorEstado(estado: EstadoClaseParticular): DecisionPorEstado {
  switch (estado) {
    case 'PAGADA':
      return 'CONTINUAR';
    case 'REALIZADA':
      return 'YA_REGISTRADA';
    case 'AUTORIZADA':
      return 'NO_PAGADA';
    default:
      return 'NO_REGISTRABLE';
  }
}

export interface EntradaDeLaSesion {
  /** «Ahora», leído después de tomar los bloqueos. */
  readonly ahora: Date;
  readonly fecha: string;
  readonly horaInicio: string;
  readonly duracionMinutos: number;
  /** La tolerancia de tardanza de la academia, en minutos. */
  readonly toleranciaMinutos: number;
  /** La hora de llegada `HH:MM` que escribió quien registra (solo después de la clase). */
  readonly horaLlegada?: string | undefined;
  /** El motivo del registro posterior (solo después de la clase). */
  readonly motivo?: string | undefined;
}

export type DecisionDeLaSesion =
  | { readonly tipo: 'CLASE_NO_INICIADA' }
  /** Durante la clase no se manda `horaLlegada` ni `motivo`: `campos` son los que sobran. */
  | { readonly tipo: 'CAMPOS_DE_MAS'; readonly campos: readonly ('horaLlegada' | 'motivo')[] }
  | { readonly tipo: 'MOTIVO_OBLIGATORIO' }
  | { readonly tipo: 'HORA_FUERA_DE_LA_CLASE' }
  | {
      readonly tipo: 'REGISTRAR';
      readonly llegadaEn: Date;
      readonly estadoLlegada: EstadoLlegada;
      readonly registroPosterior: boolean;
      readonly motivo: string | null;
    };

/**
 * La ventana de la clase (criterio 31), en este orden: antes del inicio, `CLASE_NO_INICIADA`; dentro de `[inicio, fin)`, un clic: la llegada es «ahora», sin registro posterior,
 * y si vienen `horaLlegada` o `motivo` es una solicitud inválida; desde el fin, registro posterior (D-16): el motivo es obligatorio, y la hora de llegada, dentro de `[inicio, fin)`
 * (una hora que falta tampoco está dentro). El estado de llegada usa la tolerancia de la academia y se compara por minuto, con la hora de llegada si es posterior.
 */
export function decidirSesion(entrada: EntradaDeLaSesion): DecisionDeLaSesion {
  const ventana = ventanaDeLaClase(
    entrada.fecha,
    entrada.horaInicio,
    horaFinDe(entrada.horaInicio, entrada.duracionMinutos),
  );
  const ahora = entrada.ahora.getTime();
  if (ahora < ventana.inicio.getTime()) return { tipo: 'CLASE_NO_INICIADA' };
  if (dentroDeLaVentana(entrada.ahora, ventana)) {
    const campos: ('horaLlegada' | 'motivo')[] = [];
    if (entrada.horaLlegada !== undefined) campos.push('horaLlegada');
    if (entrada.motivo !== undefined) campos.push('motivo');
    if (campos.length > 0) return { tipo: 'CAMPOS_DE_MAS', campos };
    return {
      tipo: 'REGISTRAR',
      llegadaEn: entrada.ahora,
      estadoLlegada: estadoDeLlegada(entrada.ahora, ventana.inicio, entrada.toleranciaMinutos),
      registroPosterior: false,
      motivo: null,
    };
  }
  if (entrada.motivo === undefined) return { tipo: 'MOTIVO_OBLIGATORIO' };
  if (entrada.horaLlegada === undefined) return { tipo: 'HORA_FUERA_DE_LA_CLASE' };
  const llegadaEn = instanteEnLima(entrada.fecha, entrada.horaLlegada);
  if (!dentroDeLaVentana(llegadaEn, ventana)) return { tipo: 'HORA_FUERA_DE_LA_CLASE' };
  return {
    tipo: 'REGISTRAR',
    llegadaEn,
    estadoLlegada: estadoDeLlegada(llegadaEn, ventana.inicio, entrada.toleranciaMinutos),
    registroPosterior: true,
    motivo: entrada.motivo,
  };
}
