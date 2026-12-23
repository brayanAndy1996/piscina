import {
  type ClaveDenominacion,
  DENOMINACIONES,
  type Desglose,
  type MetodoPago,
  montoDeclaradoSchema,
  type ResultadoCierre,
  restarMontos,
  sumarDesglose,
} from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';

/** Los montos de la caja se trabajan siempre como texto: nunca pasan por `number` (criterio 39 de 006). */

export const ETIQUETA_METODO: Readonly<Record<MetodoPago, string>> = {
  EFECTIVO: 'Efectivo',
  YAPE: 'Yape',
  TRANSFERENCIA: 'Transferencia',
};

export const ETIQUETA_RESULTADO: Readonly<Record<ResultadoCierre, string>> = {
  CUADRA: 'Cuadra',
  SOBRANTE: 'Sobrante',
  FALTANTE: 'Faltante',
  MIXTO: 'Sobra y falta',
};

/** El resultado de una diferencia ya calculada (`"-4.50"`, `"0.00"`, `"1.00"`), mirando solo el texto. */
export function resultadoDeDiferencia(diferencia: string): ResultadoCierre {
  if (!/[1-9]/.test(diferencia)) return 'CUADRA';
  return diferencia.startsWith('-') ? 'FALTANTE' : 'SOBRANTE';
}

/**
 * El resultado de los tres métodos a la vez (spec 040, D-43): cuadra solo si cuadran todos y es `MIXTO` si hay un sobrante y un faltante, aunque
 * sumen cero. Solo para la vista previa mientras se escribe; el de un cierre guardado lo manda la API.
 */
export function resultadoDeDiferencias(diferencias: readonly string[]): ResultadoCierre {
  const resultados = diferencias.map(resultadoDeDiferencia);
  const falta = resultados.includes('FALTANTE');
  const sobra = resultados.includes('SOBRANTE');
  if (falta && sobra) return 'MIXTO';
  if (falta) return 'FALTANTE';
  return sobra ? 'SOBRANTE' : 'CUADRA';
}

/** "Cuadra", "Sobrante de S/ 1.00" o "Faltante de S/ 4.50": la palabra lleva el significado, no el signo. */
export function describirDiferencia(diferencia: string): string {
  const resultado = resultadoDeDiferencia(diferencia);
  if (resultado === 'CUADRA') return ETIQUETA_RESULTADO.CUADRA;
  return `${ETIQUETA_RESULTADO[resultado]} de ${formatearSoles(diferencia.replace(/^-/, ''))}`;
}

/** El mismo texto sin que «S/» y el monto queden en líneas distintas en una pantalla angosta. Solo para mostrarlo. */
export function sinCorte(texto: string): string {
  return texto.replaceAll('S/ ', 'S/\u00a0');
}

/**
 * Una diferencia que suma varios cierres, o los tres métodos: si da cero pero no todo cuadra (un +10.00 tapa un −10.00) no se dice «Cuadra», sino
 * `S/ 0.00` (spec 040, DT-4: la total nunca decide si cuadra).
 */
export function describirSumaDeDiferencias(diferencia: string, todoCuadra: boolean): string {
  if (resultadoDeDiferencia(diferencia) === 'CUADRA' && !todoCuadra) return formatearSoles(diferencia);
  return describirDiferencia(diferencia);
}

interface DiferenciasDeUnCierre {
  resultado: ResultadoCierre;
  diferencia: string;
  diferenciaYape: string;
  diferenciaTransferencia: string;
}

/**
 * El texto de un cierre en las listas (spec 040, criterio 25): «Cuadra» o qué método sobra y cuál falta, por ejemplo «Efectivo: faltante de
 * S/ 80.00 · Yape: sobrante de S/ 80.00».
 */
export function describirCierre(cierre: DiferenciasDeUnCierre): string {
  if (cierre.resultado === 'CUADRA') return ETIQUETA_RESULTADO.CUADRA;
  const metodos: readonly [MetodoPago, string][] = [
    ['EFECTIVO', cierre.diferencia],
    ['YAPE', cierre.diferenciaYape],
    ['TRANSFERENCIA', cierre.diferenciaTransferencia],
  ];
  return metodos
    .filter(([, diferencia]) => resultadoDeDiferencia(diferencia) !== 'CUADRA')
    .map(([metodo, diferencia]) => {
      const texto = describirDiferencia(diferencia);
      return `${ETIQUETA_METODO[metodo]}: ${texto.charAt(0).toLowerCase()}${texto.slice(1)}`;
    })
    .join(' · ');
}

/**
 * La diferencia entre lo declarado (Yape o transferencia) y lo esperado, en céntimos y sobre el texto (`restarMontos`), o `null` mientras lo
 * escrito no es un monto que se pueda declarar (hasta dos decimales, sin signo ni comas).
 */
export function diferenciaDeclarada(declarado: string, esperado: string): string | null {
  const texto = declarado.trim();
  if (!montoDeclaradoSchema.safeParse(texto).success) return null;
  return restarMontos(texto, esperado);
}

// ---------------------------------------------------------------------------------------------------------------------
// Conteo por monedas y billetes (spec 040, criterios 22 y 23)
// ---------------------------------------------------------------------------------------------------------------------

/** Lo escrito en cada campo del conteo: texto, vacío si no se ha tocado. */
export type CantidadesEscritas = Record<ClaveDenominacion, string>;

export const CANTIDADES_VACIAS = Object.fromEntries(
  DENOMINACIONES.map(({ clave }) => [clave, '']),
) as CantidadesEscritas;

export const MENSAJE_CANTIDAD_INVALIDA = 'Escribe un número entero de 0 a 9999.';

/** Una cantidad de monedas o billetes: vacío es cero; lo que no sea un entero de 0 a 9999 es `null`. */
export function leerCantidad(texto: string): number | null {
  const limpio = texto.trim();
  if (limpio === '') return 0;
  return /^[0-9]{1,4}$/.test(limpio) ? Number(limpio) : null;
}

/** El desglose de lo escrito, o `null` si alguna cantidad no vale: con un campo mal escrito no se inventa un total. */
export function leerDesglose(cantidades: CantidadesEscritas): Desglose | null {
  const entradas: [ClaveDenominacion, number][] = [];
  for (const { clave } of DENOMINACIONES) {
    const cantidad = leerCantidad(cantidades[clave]);
    if (cantidad === null) return null;
    entradas.push([clave, cantidad]);
  }
  return Object.fromEntries(entradas) as Desglose;
}

const DESGLOSE_EN_CERO = leerDesglose(CANTIDADES_VACIAS) as Desglose;

/** Lo que suma una sola denominación, con la misma función que el total (`sumarDesglose`). */
export function subtotalDe(clave: ClaveDenominacion, cantidad: number): string {
  return sumarDesglose({ ...DESGLOSE_EN_CERO, [clave]: cantidad });
}

/** «S/ 0.10», «S/ 1», «S/ 20»: como se llama la moneda o el billete. */
export function nombreDeDenominacion(centimos: number): string {
  return centimos % 100 === 0 ? `S/ ${centimos / 100}` : formatearSoles(`0.${String(centimos).padStart(2, '0')}`);
}
