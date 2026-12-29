import { describe, expect, it } from 'vitest';
import { montoDeRachaSchema, respetaElTopeDeUnMes } from './dinero';
import { enviarInscripcionSchema } from './inscripcion';
import { datosRenovacionComprobanteSchema, renovarEnEfectivoSchema } from './mensualidades';

// Spec 039, criterios 4 y 29 (ronda 1 de la 039c, F1): un monto mal escrito es un error de su campo, nunca una excepción (que la API respondería con 500).

const MAL_ESCRITOS = ['abc', '1,000', 'S/ 300', '1e3', 'NaN', 'Infinity', '１２０', '12 0', '-1', '1.', '.5', '', ' '];

const CLAVE = '3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f';
const horario = [{ diaSemana: 1, horaInicio: '07:00' }];
const renovacion = { claveIdempotencia: CLAVE, mes: '2027-01', planId: CLAVE, horario };

const camposConError = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) => {
  expect(resultado.success).toBe(false);
  return (resultado.error?.issues ?? []).map((problema) => problema.path.join('.'));
};

describe('un monto de la racha mal escrito', () => {
  it.each(MAL_ESCRITOS)('%j no lanza en `montoDeRachaSchema` ni en el tope de un mes', (monto) => {
    expect(montoDeRachaSchema.safeParse(monto).success).toBe(false);
    expect(() => respetaElTopeDeUnMes(1, monto)).not.toThrow();
  });

  // Con `meses: 0` el error de los meses no corta el `refine` del objeto: el tope de un mes también se evalúa.
  it.each(MAL_ESCRITOS.flatMap((monto) => [0, 1, 3].map((meses) => ({ monto, meses }))))(
    '$monto con $meses meses es un error del campo en las tres peticiones',
    ({ monto, meses }) => {
      const inscripcion = enviarInscripcionSchema.safeParse({
        inscripcion: { planId: CLAVE, horario, mes: '2027-01', meses, montoMostrado: monto },
      });
      const efectivo = renovarEnEfectivoSchema.safeParse({ ...renovacion, meses, montoMostrado: monto });
      const comprobante = datosRenovacionComprobanteSchema.safeParse({
        ...renovacion,
        meses,
        monto,
        metodo: 'YAPE',
        numeroOperacion: '12345678',
        fechaOperacion: '2026-12-22',
      });

      expect(camposConError(inscripcion)).toContain('inscripcion.montoMostrado');
      expect(camposConError(efectivo)).toContain('montoMostrado');
      expect(camposConError(comprobante)).toContain('monto');
    },
  );

  it('los topes siguen: un mes hasta 100000.00 y una racha hasta 1200000.00', () => {
    expect(montoDeRachaSchema.safeParse('1200000.00').success).toBe(true);
    expect(montoDeRachaSchema.safeParse('1200000.01').success).toBe(false);
    expect(respetaElTopeDeUnMes(1, '100000.00')).toBe(true);
    expect(respetaElTopeDeUnMes(1, '100000.01')).toBe(false);
    expect(respetaElTopeDeUnMes(2, '100000.01')).toBe(true);
  });
});
