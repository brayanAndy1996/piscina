// spec: 040-cierre-caja (pruebas protegidas)
import * as contratos from '@aquagestion/contratos';
import { cuerpoCierre } from './caja';

/**
 * Ayudantes de las pruebas nuevas de la 040 (criterios 1 a 3, 7 a 9, 15 y 16). Se suman a `caja.ts` sin cambiar su contrato.
 */

interface EsquemaZod {
  safeParse(valor: unknown): { success: boolean };
}

/**
 * Falla con un mensaje claro si la API todavía no tiene el contrato nuevo del cierre (desglose, Yape, transferencia y quién recibió). Sin
 * esto, una prueba de «400» pasaría «por casualidad» antes de implementar: hoy todo cuerpo con `desglose` ya es un 400.
 */
export function exigirContratoDelCierre(): void {
  const esquema = (contratos as unknown as Record<string, unknown>)['cerrarCajaSchema'] as EsquemaZod | undefined;
  if (!esquema?.safeParse(cuerpoCierre()).success) {
    throw new Error(
      'Falta la funcionalidad de la 040: cerrarCajaSchema todavía no acepta desglose, declaradoYape, declaradoTransferencia y recibidoPor.',
    );
  }
}
