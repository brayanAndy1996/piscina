import { TZDate } from '@date-fns/tz';
import { ZONA_LIMA, anioYMesEnLima } from '../../../comun/fechas';
import { diasDelMes } from '../../matriculas/dominio/cobro';

/**
 * El calendario de los meses (spec 010a, criterios 3 y 21; 039c) y «por vencer» (HU-11). Funciones puras, sin base de datos ni Nest, en America/Lima y sin depender de la
 * zona del proceso. «M» es el mes de Lima de «ahora» y «M+1» el que le sigue (diciembre pasa al enero del año siguiente). Los meses que se pueden elegir están en `meses.ts`.
 */

export interface MesDeCalendario {
  readonly anio: number;
  readonly mes: number;
}

const dos = (n: number): string => String(n).padStart(2, '0');

/** `AAAA-MM`. */
export function textoDelMes({ anio, mes }: MesDeCalendario): string {
  return `${String(anio).padStart(4, '0')}-${dos(mes)}`;
}

/** El mes que le sigue (diciembre → enero del año siguiente). */
export function mesSiguiente({ anio, mes }: MesDeCalendario): MesDeCalendario {
  return mes === 12 ? { anio: anio + 1, mes: 1 } : { anio, mes: mes + 1 };
}

/** El mes que le precede (enero → diciembre del año anterior). */
export function mesAnterior({ anio, mes }: MesDeCalendario): MesDeCalendario {
  return mes === 1 ? { anio: anio - 1, mes: 12 } : { anio, mes: mes - 1 };
}

/** El mes de un texto `AAAA-MM` ya validado por el contrato. */
export function mesDeTexto(texto: string): MesDeCalendario {
  const [anio = 0, mes = 0] = texto.split('-').map(Number);
  return { anio, mes };
}

/** El último día de un mes, como `AAAA-MM-DD`. */
export function ultimoDiaDelMes(mes: MesDeCalendario): string {
  return `${textoDelMes(mes)}-${dos(diasDelMes(mes.anio, mes.mes))}`;
}

/** El primer día de un mes, como `AAAA-MM-DD`. */
export function primerDiaDelMes(mes: MesDeCalendario): string {
  return `${textoDelMes(mes)}-01`;
}

/** Las 00:00:00.000 de Lima del día 1 del mes: desde ahí se cotiza el mes siguiente (DT-6). */
export function inicioDelMesEnLima(mes: MesDeCalendario): Date {
  return new Date(new TZDate(mes.anio, mes.mes - 1, 1, 0, 0, 0, 0, ZONA_LIMA).getTime());
}

/**
 * «Por vencer» (HU-11): `hoy` (`AAAA-MM-DD` de Lima) está entre el día `último − N + 1` y el último día de su mes, ambos incluidos. Con N = 5 en
 * noviembre de 2026, desde el 26/11.
 */
export function estaPorVencer(hoy: string, dias: number): boolean {
  const [anio = 0, mes = 0, dia = 0] = hoy.split('-').map(Number);
  const ultimo = diasDelMes(anio, mes);
  return dia >= Math.max(1, ultimo - dias + 1);
}

/** El mes en curso de Lima de `ahora` como `AAAA-MM`. */
export function mesEnCurso(ahora: Date): string {
  return textoDelMes(anioYMesEnLima(ahora));
}
