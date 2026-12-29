import { NIVELES, NOMBRE_DIA, NOMBRE_NIVEL, type DiaSemana, type NivelNatacion } from '@aquagestion/contratos';
import { horaEnLima, hoyEnLima } from '../../../comun/fechas';
import { periodoEnPalabras } from '../../../comun/periodo';
import { Decimal } from '../../../infraestructura/prisma';

/**
 * Cómo se escribe cada valor guardado en un registro de auditoría (spec 036, criterios 11 y 16). Puro: no depende del reloj, de la zona del servidor ni de la base.
 * Cada formato comprueba la forma del valor: si no es la esperada devuelve `null` y quien lo usa escribe «No se puede mostrar». Nunca lanza.
 */

export const NO_SE_PUEDE_MOSTRAR = 'No se puede mostrar';
export const SIN_DATO = 'Sin dato';
export const YA_NO_EXISTE = 'Ya no existe';

/** Lo que se puede referir desde los datos de un registro y que se muestra por su nombre de hoy. */
export type TipoDeReferencia = 'alumno' | 'persona' | 'plan' | 'clase' | 'caja' | 'cierre';

/** El pago del que trata un registro, para lo que el registro no guarda (criterio «un pago aprobado»). Los montos, como texto. */
export interface PagoReferido {
  readonly concepto: string;
  readonly metodo: string;
  readonly monto: string;
}

export interface Contexto {
  /** El nombre de hoy de lo referido (con «(inactivo)» si corresponde), o `null` si ya no existe. */
  readonly nombre: (tipo: TipoDeReferencia, id: string) => string | null;
  /** El pago del registro; `'NO_EXISTE'` si ya no está y `null` si el registro no apunta a un pago legible. */
  readonly pago: () => PagoReferido | 'NO_EXISTE' | null;
  /** Anota un dato guardado que el catálogo no conoce (criterio 14): solo su nombre, nunca su valor. */
  readonly desconocido: (clave: string) => void;
}

/** Devuelve el texto de un valor presente y no nulo, o `null` si no tiene la forma esperada. */
export type Formato = (valor: unknown, contexto: Contexto) => string | null;

export type Objeto = Readonly<Record<string, unknown>>;

export function esObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Anota las claves de un objeto anidado que no están entre las conocidas. */
export function revisarClaves(objeto: Objeto, conocidas: readonly string[], prefijo: string, contexto: Contexto): void {
  for (const clave of Object.keys(objeto)) {
    if (!conocidas.includes(clave)) contexto.desconocido(`${prefijo}.${clave}`);
  }
}

const PATRON_UUID_EN_DATOS = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El id en minúsculas, o `null` si no es un UUID. */
export function idValido(valor: unknown): string | null {
  return typeof valor === 'string' && PATRON_UUID_EN_DATOS.test(valor) ? valor.toLowerCase() : null;
}

/** Un texto escrito por una persona; vacío es «Sin dato». */
export const texto: Formato = (valor) => (typeof valor !== 'string' ? null : valor.trim() === '' ? SIN_DATO : valor);

export const entero: Formato = (valor) => {
  if (typeof valor === 'number') return Number.isSafeInteger(valor) ? String(valor) : null;
  return typeof valor === 'string' && /^\d{1,9}$/.test(valor) ? valor : null;
};

export const conUnidad =
  (unidad: string): Formato =>
  (valor, contexto) => {
    const numero = entero(valor, contexto);
    return numero === null || unidad === '' ? numero : `${numero} ${unidad}`;
  };

/** `S/ 100.00`, exacto y sin pasar por coma flotante; un negativo, `-S/ 4.50`. */
export const monto: Formato = (valor) => {
  const escrito = typeof valor === 'number' && Number.isFinite(valor) ? String(valor) : valor;
  if (typeof escrito !== 'string' || !/^-?\d{1,10}(\.\d{1,2})?$/.test(escrito)) return null;
  const fijo = new Decimal(escrito).toFixed(2);
  return fijo.startsWith('-') ? `-S/ ${fijo.slice(1)}` : `S/ ${fijo}`;
};

/** `AAAA-MM-DD` que existe como `DD/MM/AAAA`. */
export function fechaEnPalabras(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!partes) return null;
  const [, anio = '', mes = '', dia = ''] = partes;
  const fecha = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)));
  const existe = fecha.getUTCMonth() === Number(mes) - 1 && fecha.getUTCDate() === Number(dia);
  return existe ? `${dia}/${mes}/${anio}` : null;
}
export const fecha: Formato = (valor) => fechaEnPalabras(valor);

const enMayuscula = (palabras: string): string => palabras.charAt(0).toUpperCase() + palabras.slice(1);
const PATRON_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `AAAA-MM` como «Marzo de 2027». */
export function mesEnPalabras(valor: unknown): string | null {
  if (typeof valor !== 'string' || !PATRON_MES.test(valor)) return null;
  return enMayuscula(periodoEnPalabras({ desde: valor, hasta: valor, cantidad: 1 }));
}
export const mes: Formato = (valor) => mesEnPalabras(valor);

/** Una vigencia: un mes (`AAAA-MM`, la de las clases) o una fecha (`AAAA-MM-DD`, la de los planes). */
export const mesOFecha: Formato = (valor) => mesEnPalabras(valor) ?? fechaEnPalabras(valor);

/** Un periodo `{ desde, hasta, cantidad }` de meses: «Marzo de 2027» o «Marzo a abril de 2027». */
export function periodoDeDatos(valor: unknown, clave: string, contexto: Contexto): string | null {
  if (!esObjeto(valor)) return null;
  revisarClaves(valor, ['desde', 'hasta', 'cantidad'], clave, contexto);
  const { desde, hasta } = valor;
  if (typeof desde !== 'string' || typeof hasta !== 'string' || !PATRON_MES.test(desde) || !PATRON_MES.test(hasta)) {
    return null;
  }
  return enMayuscula(periodoEnPalabras({ desde, hasta, cantidad: desde === hasta ? 1 : 2 }));
}

/** `HH:MM` (admite segundos). */
export function horaEnPalabras(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(valor) ? valor.slice(0, 5) : null;
}
export const hora: Formato = (valor) => horaEnPalabras(valor);

/** Un instante ISO como `DD/MM/AAAA HH:MM` de Lima. */
export const instante: Formato = (valor) => {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valor)) return null;
  const momento = new Date(valor);
  if (Number.isNaN(momento.getTime())) return null;
  const dia = fechaEnPalabras(hoyEnLima(momento));
  return dia === null ? null : `${dia} ${horaEnLima(momento)}`;
};

export const siNo: Formato = (valor) => (typeof valor !== 'boolean' ? null : valor ? 'Sí' : 'No');

/** Un código con su palabra. Lo que no está en la tabla no se muestra. */
export const palabra =
  (palabras: Readonly<Record<string, string>>): Formato =>
  (valor) =>
    typeof valor === 'string' && Object.hasOwn(palabras, valor) ? (palabras[valor] ?? null) : null;

export function nombreDelNivel(valor: unknown): string | null {
  return typeof valor === 'string' && (NIVELES as readonly string[]).includes(valor)
    ? NOMBRE_NIVEL[valor as NivelNatacion]
    : null;
}
export const nivel: Formato = (valor) => nombreDelNivel(valor);

export function nombreDelDia(valor: unknown): string | null {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 1 && valor <= 7
    ? NOMBRE_DIA[valor as DiaSemana]
    : null;
}
export const dia: Formato = (valor) => nombreDelDia(valor);

/** Una lista de valores, cada uno en palabras y separados por comas; vacía es «Sin dato». */
export const lista =
  (formato: Formato): Formato =>
  (valor, contexto) => {
    if (!Array.isArray(valor)) return null;
    const palabras = valor.map((uno: unknown) => formato(uno, contexto));
    if (palabras.some((una) => una === null)) return null;
    return palabras.length === 0 ? SIN_DATO : palabras.join(', ');
  };

/** Un id como el nombre de hoy de lo que refiere; si no existe, «Ya no existe». */
export const referido =
  (tipo: TipoDeReferencia): Formato =>
  (valor, contexto) => {
    const id = idValido(valor);
    return id === null ? null : (contexto.nombre(tipo, id) ?? YA_NO_EXISTE);
  };
