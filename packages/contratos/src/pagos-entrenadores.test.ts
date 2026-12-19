import { describe, expect, it } from 'vitest';
import { CONCEPTOS_EGRESO, CONCEPTOS_MOVIMIENTO, conceptoEgresoSchema } from './caja';
import {
  anularPagoEntrenadorSchema,
  ESTADOS_PAGO_ENTRENADOR,
  filtroPagosEntrenadoresSchema,
  LIMITES_PAGO_ENTRENADOR,
  MENSAJE_RANGO_DE_PAGOS_DEMASIADO_LARGO,
  MENSAJE_RANGO_DE_PAGOS_INVERTIDO,
  MENSAJE_MES_DEL_LISTADO_ANTIGUO,
  mensajeDelRangoDePagosEntrenadores,
  miPagoSchema,
  ORIGENES_PAGO_ENTRENADOR,
  pagoEntrenadorSchema,
  registrarPagoEntrenadorSchema,
  respuestaListaPagosEntrenadoresSchema,
  respuestaMisPagosSchema,
  respuestaPagoEntrenadorSchema,
} from './pagos-entrenadores';

// Criterio 22 de la spec 019: los contratos de los pagos a entrenadores y los conceptos de la caja.

const ID = '7d6f1c1e-2c1b-4f0a-9d54-0a2f7a3b9c10';
const OTRO_ID = '0b1d3c8a-5e2f-4b6a-8c7d-1e9f2a3b4c5d';

const cuerpoExterno = {
  claveIdempotencia: ID,
  entrenadorId: OTRO_ID,
  periodo: '2026-11',
  monto: '1200.00',
  concepto: 'Sueldo de noviembre',
  origen: 'EXTERNO',
  fechaPago: '2026-11-30',
};
const cuerpoDesdeCaja = {
  claveIdempotencia: ID,
  entrenadorId: OTRO_ID,
  periodo: '2026-11',
  monto: '300.00',
  concepto: 'Adelanto',
  origen: 'DESDE_CAJA',
};

/** Los campos con error de un `safeParse` fallido. */
function camposConError(resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  expect(resultado.success).toBe(false);
  return [...new Set((resultado.error?.issues ?? []).map((i) => String(i.path[0] ?? '')))];
}

const persona = { id: ID, nombres: 'Mario', apellidos: 'Castro Vega' };
const pagoValido = {
  id: ID,
  entrenador: { ...persona, activo: true },
  periodo: '2026-11',
  monto: '1200.00',
  fechaPago: '2026-11-30',
  concepto: 'Sueldo de noviembre',
  origen: 'EXTERNO',
  estado: 'CANCELADO',
  movimientoCaja: null,
  registradoPor: persona,
  registradoEn: '2026-12-01T15:00:00.000Z',
  anulacion: null,
};

describe('conceptos de la caja (criterio 22)', () => {
  it('CONCEPTOS_MOVIMIENTO suma PAGO_ENTRENADOR y CONCEPTOS_EGRESO tiene los dos de egreso', () => {
    expect([...CONCEPTOS_MOVIMIENTO]).toEqual([
      'INSCRIPCION',
      'MENSUALIDAD',
      'CLASE_PARTICULAR',
      'EGRESO_MENOR',
      'PAGO_ENTRENADOR',
      'AJUSTE', // la 030 (D-39) suma el ajuste de caja
    ]);
    expect([...CONCEPTOS_EGRESO]).toEqual(['EGRESO_MENOR', 'PAGO_ENTRENADOR']);
    for (const concepto of CONCEPTOS_EGRESO) expect(CONCEPTOS_MOVIMIENTO).toContain(concepto);
  });

  it('conceptoEgresoSchema acepta los dos de egreso y rechaza los de ingreso', () => {
    expect(conceptoEgresoSchema.safeParse('PAGO_ENTRENADOR').success).toBe(true);
    expect(conceptoEgresoSchema.safeParse('EGRESO_MENOR').success).toBe(true);
    for (const otro of ['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR', '', null]) {
      expect(conceptoEgresoSchema.safeParse(otro).success, String(otro)).toBe(false);
    }
  });
});

describe('constantes (criterio 22)', () => {
  it('los orígenes, los estados y los límites son los del contrato', () => {
    expect([...ORIGENES_PAGO_ENTRENADOR]).toEqual(['DESDE_CAJA', 'EXTERNO']);
    expect([...ESTADOS_PAGO_ENTRENADOR]).toEqual(['CANCELADO', 'ANULADO']);
    expect(LIMITES_PAGO_ENTRENADOR.concepto).toEqual({ min: 3, max: 200 });
    expect(LIMITES_PAGO_ENTRENADOR.motivo).toEqual({ min: 3, max: 200 });
    expect(LIMITES_PAGO_ENTRENADOR.mesesMaximosDelListado).toBe(36);
  });
});

describe('registrarPagoEntrenadorSchema (criterios 8, 9 y 22)', () => {
  it('acepta un pago externo con fecha y uno desde caja sin ella', () => {
    expect(registrarPagoEntrenadorSchema.safeParse(cuerpoExterno).success).toBe(true);
    expect(registrarPagoEntrenadorSchema.safeParse(cuerpoDesdeCaja).success).toBe(true);
  });

  it('recorta el concepto y deja el monto como llega, sin pasar por Number', () => {
    const resultado = registrarPagoEntrenadorSchema.parse({
      ...cuerpoExterno,
      concepto: '  Sueldo  ',
      monto: '1200.5',
    });

    expect(resultado.concepto).toBe('Sueldo');
    expect(resultado.monto).toBe('1200.5');
  });

  it.each([
    ['la clave no es UUID', { claveIdempotencia: 'no-uuid' }, 'claveIdempotencia'],
    ['la clave no es texto', { claveIdempotencia: 5 }, 'claveIdempotencia'],
    ['el entrenador no es UUID', { entrenadorId: '123' }, 'entrenadorId'],
    ['el periodo 2026-13', { periodo: '2026-13' }, 'periodo'],
    ['el periodo 2026-1', { periodo: '2026-1' }, 'periodo'],
    ['el periodo 2026-11-01', { periodo: '2026-11-01' }, 'periodo'],
    ['el periodo vacío', { periodo: '' }, 'periodo'],
    ['el periodo numérico 202611', { periodo: 202611 }, 'periodo'],
    ['el monto 0', { monto: '0' }, 'monto'],
    ['el monto 0.00', { monto: '0.00' }, 'monto'],
    ['el monto -5', { monto: '-5' }, 'monto'],
    ['el monto 5.555', { monto: '5.555' }, 'monto'],
    ['el monto numérico 5', { monto: 5 }, 'monto'],
    ['el monto 1e2', { monto: '1e2' }, 'monto'],
    ['el monto con un espacio', { monto: ' 5' }, 'monto'],
    ['el monto 100000', { monto: '100000' }, 'monto'],
    ['el monto nulo', { monto: null }, 'monto'],
    ['un concepto de 2 caracteres', { concepto: 'ab' }, 'concepto'],
    ['un concepto de 201 caracteres', { concepto: 'a'.repeat(201) }, 'concepto'],
    ['un concepto con salto de línea', { concepto: 'Sueldo\nde noviembre' }, 'concepto'],
    ['un concepto con U+202E', { concepto: 'Sueldo‮de noviembre' }, 'concepto'],
    ['un concepto con U+2028 en medio', { concepto: 'Sueldo de noviembre' }, 'concepto'],
    ['un concepto de solo espacios', { concepto: '          ' }, 'concepto'],
    ['un concepto de solo U+200B', { concepto: '​​​​' }, 'concepto'],
    ['un campo de más: academiaId', { academiaId: ID }, ''],
    ['un campo de más: estado', { estado: 'ANULADO' }, ''],
    ['un campo de más: cajaId', { cajaId: ID }, ''],
    ['un campo de más: movimientoCajaId', { movimientoCajaId: ID }, ''],
    ['un campo de más: metodo', { metodo: 'YAPE' }, ''],
    ['un campo de más: registradoPor', { registradoPor: ID }, ''],
  ])('rechaza %s', (_nombre, sobre, campo) => {
    for (const base of [cuerpoExterno, cuerpoDesdeCaja]) {
      const resultado = registrarPagoEntrenadorSchema.safeParse({ ...base, ...sobre });

      expect(resultado.success).toBe(false);
      if (campo !== '') expect(camposConError(resultado)).toContain(campo);
    }
  });

  it('rechaza un origen distinto de DESDE_CAJA y EXTERNO, o ausente', () => {
    for (const origen of ['CAJA', 'desde_caja', '', null, 1]) {
      const resultado = registrarPagoEntrenadorSchema.safeParse({ ...cuerpoExterno, origen });
      expect(camposConError(resultado), String(origen)).toContain('origen');
    }
    const sinOrigen: Record<string, unknown> = { ...cuerpoExterno };
    delete sinOrigen['origen'];
    expect(registrarPagoEntrenadorSchema.safeParse(sinOrigen).success).toBe(false);
  });

  it('EXTERNO exige fechaPago real y DESDE_CAJA la rechaza', () => {
    const sinFecha: Record<string, unknown> = { ...cuerpoExterno };
    delete sinFecha['fechaPago'];
    expect(camposConError(registrarPagoEntrenadorSchema.safeParse(sinFecha))).toContain('fechaPago');
    for (const fechaPago of ['2026-02-30', '2026-11-1', '', null, 20261130]) {
      expect(
        camposConError(registrarPagoEntrenadorSchema.safeParse({ ...cuerpoExterno, fechaPago })),
        String(fechaPago),
      ).toContain('fechaPago');
    }
    const conFecha = registrarPagoEntrenadorSchema.safeParse({ ...cuerpoDesdeCaja, fechaPago: '2026-11-30' });
    expect(conFecha.success).toBe(false);
  });
});

describe('anularPagoEntrenadorSchema (criterios 18 y 22)', () => {
  it('acepta un motivo de 3 a 200 caracteres y lo recorta', () => {
    expect(anularPagoEntrenadorSchema.parse({ motivo: '  Monto equivocado ' })).toEqual({ motivo: 'Monto equivocado' });
    expect(anularPagoEntrenadorSchema.safeParse({ motivo: 'abc' }).success).toBe(true);
    expect(anularPagoEntrenadorSchema.safeParse({ motivo: 'a'.repeat(200) }).success).toBe(true);
  });

  it.each([
    ['de 2 caracteres', { motivo: 'ab' }],
    ['de 201 caracteres', { motivo: 'a'.repeat(201) }],
    ['con un salto de línea', { motivo: 'Monto\nequivocado' }],
    ['de solo espacios', { motivo: '     ' }],
    ['ausente', {}],
    ['con un campo de más', { motivo: 'Monto equivocado', estado: 'ANULADO' }],
    ['no texto', { motivo: 12345 }],
  ])('rechaza un motivo %s', (_nombre, cuerpo) => {
    expect(anularPagoEntrenadorSchema.safeParse(cuerpo).success).toBe(false);
  });
});

describe('filtroPagosEntrenadoresSchema (criterios 19 y 22)', () => {
  it('acepta la consulta vacía, cada filtro solo y los tres juntos', () => {
    expect(filtroPagosEntrenadoresSchema.safeParse({}).success).toBe(true);
    expect(filtroPagosEntrenadoresSchema.safeParse({ entrenadorId: ID }).success).toBe(true);
    expect(filtroPagosEntrenadoresSchema.safeParse({ desde: '2026-01' }).success).toBe(true);
    expect(filtroPagosEntrenadoresSchema.safeParse({ hasta: '2026-12' }).success).toBe(true);
    expect(
      filtroPagosEntrenadoresSchema.safeParse({ entrenadorId: ID, desde: '2026-01', hasta: '2026-12' }).success,
    ).toBe(true);
  });

  it('acepta un rango de exactamente 36 meses y rechaza uno de 37 (en desde)', () => {
    expect(filtroPagosEntrenadoresSchema.safeParse({ desde: '2024-01', hasta: '2026-12' }).success).toBe(true);
    const largo = filtroPagosEntrenadoresSchema.safeParse({ desde: '2024-01', hasta: '2027-01' });
    expect(camposConError(largo)).toEqual(['desde']);
    expect(largo.error?.issues[0]?.message).toBe(MENSAJE_RANGO_DE_PAGOS_DEMASIADO_LARGO);
  });

  it('rechaza desde posterior a hasta (en desde), y acepta desde igual a hasta', () => {
    const invertido = filtroPagosEntrenadoresSchema.safeParse({ desde: '2026-12', hasta: '2026-11' });
    expect(camposConError(invertido)).toEqual(['desde']);
    expect(invertido.error?.issues[0]?.message).toBe(MENSAJE_RANGO_DE_PAGOS_INVERTIDO);
    expect(filtroPagosEntrenadoresSchema.safeParse({ desde: '2026-11', hasta: '2026-11' }).success).toBe(true);
  });

  it.each([
    ['un mes que no es AAAA-MM', { desde: '2026-13' }, 'desde'],
    ['un mes de una cifra', { hasta: '2026-1' }, 'hasta'],
    ['una fecha completa', { desde: '2026-11-01' }, 'desde'],
    ['un mes vacío', { hasta: '' }, 'hasta'],
    ['un entrenadorId que no es UUID', { entrenadorId: '123' }, 'entrenadorId'],
    ['un parámetro repetido (arreglo)', { desde: ['2026-01', '2026-02'] }, 'desde'],
    ['entrenadorId repetido', { entrenadorId: [ID, OTRO_ID] }, 'entrenadorId'],
  ])('rechaza %s', (_nombre, consulta, campo) => {
    expect(camposConError(filtroPagosEntrenadoresSchema.safeParse(consulta))).toContain(campo);
  });

  it('rechaza un parámetro que no es del contrato, como academiaId', () => {
    expect(filtroPagosEntrenadoresSchema.safeParse({ academiaId: ID }).success).toBe(false);
    expect(filtroPagosEntrenadoresSchema.safeParse({ pagina: '2' }).success).toBe(false);
  });

  it('mensajeDelRangoDePagosEntrenadores: null con un rango válido, el mensaje con uno inválido', () => {
    expect(mensajeDelRangoDePagosEntrenadores('2026-01', '2026-01')).toBeNull();
    expect(mensajeDelRangoDePagosEntrenadores('2025-12', '2026-11')).toBeNull();
    expect(mensajeDelRangoDePagosEntrenadores('2026-02', '2026-01')).toBe(MENSAJE_RANGO_DE_PAGOS_INVERTIDO);
    expect(mensajeDelRangoDePagosEntrenadores('2026-01', '2029-01')).toBe(MENSAJE_RANGO_DE_PAGOS_DEMASIADO_LARGO);
  });
});

describe('respuestas (criterios 8, 18, 19, 20 y 22)', () => {
  it('pagoEntrenadorSchema acepta un pago externo, uno desde caja y uno anulado, y es estricto', () => {
    const desdeCaja = {
      ...pagoValido,
      origen: 'DESDE_CAJA',
      movimientoCaja: { cajaId: OTRO_ID, fecha: '2026-11-30', numero: 5 },
    };
    const anulado = {
      ...pagoValido,
      estado: 'ANULADO',
      anulacion: { anuladoPor: persona, anuladoEn: '2026-12-02T15:00:00.000Z', motivo: 'Monto equivocado' },
    };

    expect(pagoEntrenadorSchema.safeParse(pagoValido).success).toBe(true);
    expect(pagoEntrenadorSchema.safeParse(desdeCaja).success).toBe(true);
    expect(pagoEntrenadorSchema.safeParse(anulado).success).toBe(true);
    expect(pagoEntrenadorSchema.safeParse({ ...pagoValido, academiaId: ID }).success).toBe(false);
    expect(
      pagoEntrenadorSchema.safeParse({ ...pagoValido, entrenador: { ...pagoValido.entrenador, dni: '12345678' } })
        .success,
    ).toBe(false);
    expect(pagoEntrenadorSchema.safeParse({ ...pagoValido, monto: '1200' }).success).toBe(false);
    expect(pagoEntrenadorSchema.safeParse({ ...pagoValido, estado: 'PENDIENTE' }).success).toBe(false);
  });

  it('respuestaPagoEntrenadorSchema y respuestaListaPagosEntrenadoresSchema envuelven el pago', () => {
    expect(respuestaPagoEntrenadorSchema.safeParse({ pagoEntrenador: pagoValido }).success).toBe(true);
    expect(respuestaPagoEntrenadorSchema.safeParse({ pagoEntrenador: pagoValido, otro: 1 }).success).toBe(false);
    expect(
      respuestaListaPagosEntrenadoresSchema.safeParse({ desde: '2025-12', hasta: '2026-12', pagos: [pagoValido] })
        .success,
    ).toBe(true);
    expect(
      respuestaListaPagosEntrenadoresSchema.safeParse({ desde: '2025-12', hasta: '2026-12', pagos: [] }).success,
    ).toBe(true);
    expect(respuestaListaPagosEntrenadoresSchema.safeParse({ pagos: [] }).success).toBe(false);
  });

  it('miPagoSchema lleva exactamente id, periodo, monto, fechaPago, concepto y estado', () => {
    const mio = {
      id: ID,
      periodo: '2026-11',
      monto: '1200.00',
      fechaPago: '2026-11-30',
      concepto: 'Sueldo de noviembre',
      estado: 'CANCELADO',
    };

    expect(miPagoSchema.safeParse(mio).success).toBe(true);
    for (const dato of ['origen', 'movimientoCaja', 'registradoPor', 'anulacion', 'motivo', 'descripcion']) {
      expect(miPagoSchema.safeParse({ ...mio, [dato]: 'x' }).success, dato).toBe(false);
    }
    expect(respuestaMisPagosSchema.safeParse({ pagos: [mio] }).success).toBe(true);
    expect(respuestaMisPagosSchema.safeParse({ pagos: [] }).success).toBe(true);
    expect(respuestaMisPagosSchema.safeParse({ pagos: [{ ...mio, origen: 'EXTERNO' }] }).success).toBe(false);
  });
});

describe('filtroPagosEntrenadoresSchema: meses anteriores a 2000-01 (R1-1)', () => {
  it.each([
    ['desde 0000-01 con hasta 0000-02', { desde: '0000-01', hasta: '0000-02' }, ['desde']],
    ['desde 1999-12 con hasta 2000-01', { desde: '1999-12', hasta: '2000-01' }, ['desde']],
    ['desde 0000-01 solo', { desde: '0000-01' }, ['desde']],
    ['hasta 1999-12 solo', { hasta: '1999-12' }, ['hasta']],
    ['hasta 0000-02 con desde 2026-01', { desde: '2026-01', hasta: '0000-02' }, ['hasta']],
  ])('rechaza %s, en el campo del extremo', (_nombre, consulta, campos) => {
    const resultado = filtroPagosEntrenadoresSchema.safeParse(consulta);

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toEqual(expect.arrayContaining(campos));
    expect(resultado.error?.issues[0]?.message).toBe(MENSAJE_MES_DEL_LISTADO_ANTIGUO);
  });

  it('acepta 2000-01 como desde y como hasta, y un hasta muy lejano como 9999-12 si el rango no pasa de 36 meses', () => {
    expect(filtroPagosEntrenadoresSchema.safeParse({ desde: '2000-01', hasta: '2000-01' }).success).toBe(true);
    expect(filtroPagosEntrenadoresSchema.safeParse({ desde: '2000-01', hasta: '2002-12' }).success).toBe(true);
    expect(filtroPagosEntrenadoresSchema.safeParse({ desde: '9999-01', hasta: '9999-12' }).success).toBe(true);
  });
});
