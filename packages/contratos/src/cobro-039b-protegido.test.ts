// spec: 039-cobro (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import { cotizacionSchema } from './inscripcion';
import { renovacionRegistradaSchema } from './mensualidades';
import { pagoPendienteSchema, ticketSchema } from './pagos';
import { cobroAjustadoDeReporteSchema, cobroDeReporteSchema, pagoDeReporteSchema } from './reportes';
import { solicitudPanelSchema } from './solicitudes';

// Criterio 18 (crítico, DT-10): lo que es de un cobro trae `periodo: { desde, hasta, cantidad }` (`desde` y `hasta`, `AAAA-MM`) y ya no `mes`. La vista del seguimiento se comprueba con muestras completas en las pruebas de
// `solicitudes` y del API.

const ESQUEMAS = [
  ['la cotización', cotizacionSchema],
  ['la renovación registrada', renovacionRegistradaSchema],
  ['el elemento del panel de solicitudes', solicitudPanelSchema],
  ['el elemento de la bandeja', pagoPendienteSchema],
  ['el ticket', ticketSchema],
  ['la fila de R2', cobroDeReporteSchema],
  ['la fila de R8', pagoDeReporteSchema],
  ['la fila de R9', cobroAjustadoDeReporteSchema],
] as const;

describe.each(ESQUEMAS)('039b: %s trae el periodo', (_nombre, esquema) => {
  const forma = esquema.shape as Record<string, { safeParse: (valor: unknown) => { success: boolean } } | undefined>;

  it('tiene `periodo` y no `mes`', () => {
    expect(Object.keys(forma)).toContain('periodo');
    expect(Object.keys(forma)).not.toContain('mes');
  });

  it.each([
    ['un mes', { desde: '2026-12', hasta: '2026-12', cantidad: 1 }],
    ['tres meses que cruzan el año', { desde: '2026-11', hasta: '2027-01', cantidad: 3 }],
    ['doce meses', { desde: '2026-12', hasta: '2027-11', cantidad: 12 }],
  ])('acepta %s', (_caso, periodo) => {
    expect(forma['periodo']?.safeParse(periodo).success).toBe(true);
  });

  it.each([
    ['sin `desde`', { hasta: '2026-12', cantidad: 1 }],
    ['sin `hasta`', { desde: '2026-12', cantidad: 1 }],
    ['sin `cantidad`', { desde: '2026-12', hasta: '2026-12' }],
    ['con una clave de más', { desde: '2026-12', hasta: '2026-12', cantidad: 1, mes: '2026-12' }],
    ['con un mes mal escrito', { desde: '12-2026', hasta: '2026-12', cantidad: 1 }],
    ['con la cantidad como texto', { desde: '2026-12', hasta: '2026-12', cantidad: '1' }],
    ['como un texto de mes', '2026-12'],
  ])('rechaza el periodo %s', (_caso, periodo) => {
    expect(forma['periodo']?.safeParse(periodo).success ?? true).toBe(false);
  });
});
