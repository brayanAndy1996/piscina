// spec: 040-cierre-caja (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 15 (crítico, D-43, P-1): `montoEnEfectivoSchema` y `montoInicialSchema` son `montoSchema` y `montoNoNegativoSchema` más el múltiplo de
// S/ 0.10, con el mensaje «En efectivo no hay monedas de menos de S/ 0.10. Escribe, por ejemplo, 12.30.». `montoSchema` no cambia.

const MENSAJE = 'En efectivo no hay monedas de menos de S/ 0.10. Escribe, por ejemplo, 12.30.';

interface Esquema {
  safeParse(valor: unknown): { success: boolean; data?: unknown; error?: { issues: { message: string }[] } };
}

function esquema(nombre: string): Esquema {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 040: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as Esquema;
}

const MULTIPLOS = ['12.3', '12.30', '12', '0.1', '0.10', '1', '150.5', '99999.9', '99999.90'];
const CON_CENTIMOS = ['12.35', '0.01', '0.05', '0.11', '100.09', '99999.99'];
const MAL_FORMADOS: [string, unknown][] = [
  ['un número', 12.3],
  ['negativo', '-1'],
  ['en notación científica', '1e2'],
  ['con coma', '12,30'],
  ['con tres decimales', '12.300'],
  ['con un espacio', ' 12.30'],
  ['sobre el máximo', '100000'],
  ['vacío', ''],
  ['nulo', null],
];

describe.each(['montoEnEfectivoSchema', 'montoInicialSchema'])('criterio 15: %s', (nombre) => {
  it.each(MULTIPLOS)('criterio 15: acepta "%s" y la devuelve como llegó', (monto) => {
    expect(esquema(nombre).safeParse(monto)).toMatchObject({ success: true, data: monto });
  });

  it.each(CON_CENTIMOS)('criterio 15: rechaza "%s" con el mensaje del 0.10', (monto) => {
    const resultado = esquema(nombre).safeParse(monto);

    expect(resultado.success).toBe(false);
    expect(resultado.error?.issues.map((problema) => problema.message)).toContain(MENSAJE);
  });

  it.each(MAL_FORMADOS)('criterio 15: rechaza un monto %s', (_que, monto) => {
    expect(esquema(nombre).safeParse(monto).success).toBe(false);
  });
});

describe('criterio 15: el cero y lo que no cambia', () => {
  it.each(['0', '0.00', '0.0'])('criterio 15: montoInicialSchema acepta "%s"', (monto) => {
    expect(esquema('montoInicialSchema').safeParse(monto).success).toBe(true);
  });

  it.each(['0', '0.00', '0.0'])('criterio 15: montoEnEfectivoSchema rechaza "%s" (debe ser mayor que 0)', (monto) => {
    expect(esquema('montoEnEfectivoSchema').safeParse(monto).success).toBe(false);
  });

  it.each(['12.35', '0.01', '99999.99'])('criterio 15 (control): montoSchema sigue aceptando "%s"', (monto) => {
    expect(esquema('montoSchema').safeParse(monto).success).toBe(true);
  });
});
