import type { NivelNatacion } from '@aquagestion/contratos';
import { diaIsoEnLima, instanteEnLima } from '../../asistencia/dominio/ventana';
import type { FranjaDeCierre } from '../../cierres/dominio/franja';
import { cierreDeLaOcurrencia, type ClaseParaAgendar, type TipoDeSesionDelDia } from './agenda';

/**
 * Las decisiones de las clases extra (spec 045a, criterios 4 a 10). Funciones puras: sin base de datos, sin Nest y sin reloj propio. «Ahora» llega como argumento y todas las fechas (`AAAA-MM-DD`) y horas
 * (`HH:MM`) son de America/Lima.
 */

export type MotivoHorarioExtra = 'PASADO' | 'FUERA_DEL_MES' | 'DIA_DE_LA_SEMANA' | 'CLASE_INACTIVA';

/** Una fecha y una hora: dos cosas a la misma son una sola sesión. */
export const claveDeSesion = (fecha: string, horaInicio: string): string => `${fecha}|${horaInicio}`;

/** Por asignar (F, criterio 4): las clases que le quedan menos sus sesiones pendientes, nunca negativo. */
export function clasesPorAsignar(restantes: number, pendientes: number): number {
  return Math.max(0, restantes - pendientes);
}

/**
 * Por qué una clase no se puede asignar como extra en `fecha` (criterio 6), o `null`: `PASADO` (su inicio no es posterior a «ahora»), `FUERA_DEL_MES` (después de `hasta`, el fin de la mensualidad),
 * `DIA_DE_LA_SEMANA` o `CLASE_INACTIVA`, en ese orden.
 */
export function motivoHorarioNoPermitidoParaExtra(
  clase: ClaseParaAgendar,
  fecha: string,
  ahora: Date,
  hasta: string,
): MotivoHorarioExtra | null {
  if (instanteEnLima(fecha, clase.horaInicio).getTime() <= ahora.getTime()) return 'PASADO';
  if (fecha > hasta) return 'FUERA_DEL_MES';
  if (diaIsoEnLima(fecha) !== clase.diaSemana) return 'DIA_DE_LA_SEMANA';
  if (!clase.activo) return 'CLASE_INACTIVA';
  return null;
}

/** Una clase pedida: su fecha y su clase, o `null` si no existe (o es de otra academia). */
export interface ClasePedida {
  readonly claseId: string;
  readonly fecha: string;
  readonly clase: ClaseParaAgendar | null;
}

export interface EntradaDeExtras<C extends FranjaDeCierre> {
  readonly pedidas: readonly ClasePedida[];
  readonly ahora: Date;
  /** El último día de la mensualidad en curso. */
  readonly hasta: string;
  readonly nivelDelAlumno: NivelNatacion;
  /** Los cierres `VIGENTE` de los días del rango. */
  readonly cierres: readonly C[];
  /** Las sesiones que el alumno ya tiene (`claveDeSesion`), ya sin las que se quitan en este pedido. */
  readonly sesiones: ReadonlyMap<string, TipoDeSesionDelDia>;
  /** F, después de aplicar lo que se quita. */
  readonly porAsignar: number;
  /** El cupo de cada hora (0 si está cerrada). */
  readonly cupos: ReadonlyMap<string, number>;
  /** Lo que ya ocupa cada fecha y hora. */
  readonly ocupados: (fecha: string, horaInicio: string) => number;
}

export type RechazoDeExtras<C extends FranjaDeCierre> =
  | { readonly codigo: 'NO_ENCONTRADO' }
  | { readonly codigo: 'HORARIO_NO_PERMITIDO'; readonly motivo: MotivoHorarioExtra }
  | { readonly codigo: 'NIVEL_DISTINTO' }
  | { readonly codigo: 'HORARIO_CERRADO'; readonly cierre: C }
  | {
      readonly codigo: 'ALUMNO_CON_SESION_A_ESA_HORA';
      readonly fecha: string;
      readonly sesion: { tipo: TipoDeSesionDelDia; horaInicio: string; horaFin: string };
    }
  | { readonly codigo: 'CLASES_EXTRA_DE_MAS'; readonly porAsignar: number }
  | { readonly codigo: 'SIN_CUPO'; readonly horas: readonly { fecha: string; horaInicio: string }[] };

export type DecisionDeExtras<C extends FranjaDeCierre> =
  { readonly tipo: 'ASIGNAR' } | { readonly tipo: 'RECHAZO'; readonly rechazo: RechazoDeExtras<C> };

/**
 * Las reglas de las clases pedidas, en el orden del criterio 6: por cada clase, en orden de fecha y hora (una que no existe va primero en su fecha): 404 → `HORARIO_NO_PERMITIDO` → `NIVEL_DISTINTO` →
 * `HORARIO_CERRADO` → `ALUMNO_CON_SESION_A_ESA_HORA` (también con otra del mismo pedido); después, `CLASES_EXTRA_DE_MAS` y `SIN_CUPO` con todas las fechas y horas sin lugar. Todo o nada. No se miran los días
 * ni las horas de su plan. (El alumno inactivo y la mensualidad los decide quien llama, antes.)
 */
export function decidirExtras<C extends FranjaDeCierre>(entrada: EntradaDeExtras<C>): DecisionDeExtras<C> {
  const rechazo = (r: RechazoDeExtras<C>): DecisionDeExtras<C> => ({ tipo: 'RECHAZO', rechazo: r });
  const enOrden = [...entrada.pedidas].sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      (a.clase?.horaInicio ?? '').localeCompare(b.clase?.horaInicio ?? '') ||
      a.claseId.localeCompare(b.claseId),
  );
  const delPedido = new Set<string>();
  for (const { fecha, clase } of enOrden) {
    if (clase === null) return rechazo({ codigo: 'NO_ENCONTRADO' });
    const horario = motivoHorarioNoPermitidoParaExtra(clase, fecha, entrada.ahora, entrada.hasta);
    if (horario !== null) return rechazo({ codigo: 'HORARIO_NO_PERMITIDO', motivo: horario });
    if (clase.nivel !== entrada.nivelDelAlumno) return rechazo({ codigo: 'NIVEL_DISTINTO' });
    const cierre = cierreDeLaOcurrencia(fecha, clase, entrada.cierres);
    if (cierre !== null) return rechazo({ codigo: 'HORARIO_CERRADO', cierre });
    const clave = claveDeSesion(fecha, clase.horaInicio);
    const suya = entrada.sesiones.get(clave) ?? (delPedido.has(clave) ? 'AGENDADA' : undefined);
    if (suya !== undefined) {
      return rechazo({
        codigo: 'ALUMNO_CON_SESION_A_ESA_HORA',
        fecha,
        sesion: { tipo: suya, horaInicio: clase.horaInicio, horaFin: clase.horaFin },
      });
    }
    delPedido.add(clave);
  }
  if (entrada.pedidas.length > entrada.porAsignar) {
    return rechazo({ codigo: 'CLASES_EXTRA_DE_MAS', porAsignar: entrada.porAsignar });
  }
  const sinLugar = enOrden.flatMap(({ fecha, clase }) =>
    clase !== null && (entrada.cupos.get(clase.horaInicio) ?? 0) - entrada.ocupados(fecha, clase.horaInicio) < 1
      ? [{ fecha, horaInicio: clase.horaInicio }]
      : [],
  );
  if (sinLugar.length > 0) return rechazo({ codigo: 'SIN_CUPO', horas: sinLugar });
  return { tipo: 'ASIGNAR' };
}

/** Si una clase entra en la oferta de una fecha: la asignaría `decidirExtras` salvo por el cupo y por cuántas faltan (se muestran los lugares, también 0). */
export function claseEnLaOfertaDeExtras<C extends FranjaDeCierre>(
  clase: ClaseParaAgendar,
  fecha: string,
  contexto: Pick<EntradaDeExtras<C>, 'ahora' | 'hasta' | 'nivelDelAlumno' | 'cierres' | 'sesiones'>,
): boolean {
  return (
    motivoHorarioNoPermitidoParaExtra(clase, fecha, contexto.ahora, contexto.hasta) === null &&
    clase.nivel === contexto.nivelDelAlumno &&
    cierreDeLaOcurrencia(fecha, clase, contexto.cierres) === null &&
    !contexto.sesiones.has(claveDeSesion(fecha, clase.horaInicio))
  );
}
