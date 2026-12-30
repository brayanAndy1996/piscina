// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 2 y «Pruebas protegidas existentes que cambian»; D-44 punto 2 y D-45 punto 11, aprobada por Bryan el 30/12/2026): la matriz suma `MI_CARNET_DE_ENTRENADOR` (solo `ENTRENADOR: 'PROPIO'`), de 30 a 31 filas. No se quitó ni se cambió nada más.
// Actualizada por la 036a (spec 036-auditoria-avanzada, criterio 3 y «Pruebas protegidas existentes que cambian»; D-42 punto 6, aprobada por Bryan el 27/12/2026): la matriz suma `VER_AUDITORIA` (solo `ADMIN: 'TODO'`), de 29 a 30 filas. No se quitó ni se cambió nada más.
import { describe, expect, it } from 'vitest';
import * as contratosDeCaja from './caja';
import { MATRIZ_PERMISOS } from './permisos';

// Criterios 5, 7, 25 y 26 de la 030a, en su parte de contratos (spec 030-caja-por-turnos, «Contrato» y D-39): `packages/contratos/src/caja.ts`
//   - `CONCEPTOS_MOVIMIENTO` suma `AJUSTE`; `CONCEPTOS_COBRO = ['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR']` (los de `registrarIngresoEnCaja`); `CONCEPTOS_EGRESO` no cambia;
//   - `registrarAjusteSchema`: `z.strictObject({ claveIdempotencia: z.uuid(), tipo: tipoMovimientoSchema, monto: montoSchema, motivo: textoVisibleSchema(3, 200), cajaCorregidaId: z.uuid() })`;
//   - `movimientoCajaSchema` suma la clave opcional `cajaCorregida: { id, fecha, abiertaPor: personaCajaSchema }`, que la API envía solo en los movimientos AJUSTE (DT-10);
//   - `reabrirCajaSchema` se quita; `reaperturaCierreSchema` se queda (cierres históricos);
//   - la matriz de permisos cambia `REABRIR_CAJA` por `AJUSTAR_CAJA: { ADMIN: 'TODO' }`.
// Se leen como un registro de valores (no importan los nombres por tipos): antes de implementarlos, cada caso falla con un mensaje claro.

const CAJA = contratosDeCaja as unknown as Record<string, unknown>;
const CLAVE = '6f1c6d3e-3b52-4d4b-9a40-0a7a3d6c9f11';
const CAJA_ID = '0f6a0d4e-6a1f-4c9e-8b38-1b2f4c5d6e7f';
const PERSONA = { id: CLAVE, nombres: 'Lucia', apellidos: 'Benites' };

interface Esquema {
  safeParse(valor: unknown): { success: boolean; data?: unknown; error?: { issues: { path: PropertyKey[] }[] } };
}

function esquema(nombre: string): Esquema {
  const valor = CAJA[nombre];
  if (valor === undefined)
    throw new Error(`Falta la funcionalidad de la 030a: "@aquagestion/contratos" no exporta ${nombre}.`);
  return valor as Esquema;
}

const ajuste = (sobre: Record<string, unknown> = {}) => ({
  claveIdempotencia: CLAVE,
  tipo: 'INGRESO',
  monto: '20.00',
  motivo: 'Faltó registrar un sobre',
  cajaCorregidaId: CAJA_ID,
  ...sobre,
});

describe('los conceptos de la caja con el ajuste', () => {
  it('CONCEPTOS_MOVIMIENTO suma AJUSTE y conserva los demás', () => {
    expect([...(CAJA['CONCEPTOS_MOVIMIENTO'] as string[])].sort()).toEqual(
      ['AJUSTE', 'CLASE_PARTICULAR', 'EGRESO_MENOR', 'INSCRIPCION', 'MENSUALIDAD', 'PAGO_ENTRENADOR'].sort(),
    );
    expect(esquema('conceptoMovimientoSchema').safeParse('AJUSTE').success).toBe(true);
  });

  it('CONCEPTOS_COBRO son los tres de un cobro, y CONCEPTOS_EGRESO no cambia', () => {
    expect(CAJA['CONCEPTOS_COBRO']).toEqual(['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR']);
    expect(CAJA['CONCEPTOS_EGRESO']).toEqual(['EGRESO_MENOR', 'PAGO_ENTRENADOR']);
  });
});

describe('registrarAjusteSchema', () => {
  it('acepta un ajuste válido, ingreso o egreso, y recorta el motivo', () => {
    const esq = esquema('registrarAjusteSchema');

    expect(esq.safeParse(ajuste()).success).toBe(true);
    expect(esq.safeParse(ajuste({ tipo: 'EGRESO', monto: '5.5' })).success).toBe(true);
    const recortado = esq.safeParse(ajuste({ motivo: '  Faltó un sobre  ' }));
    expect(recortado.success).toBe(true);
    expect((recortado.data as { motivo: string }).motivo).toBe('Faltó un sobre');
  });

  it.each([
    ['tipo AJUSTE', { tipo: 'AJUSTE' }],
    ['tipo en minúsculas', { tipo: 'ingreso' }],
    ['monto cero', { monto: '0' }],
    ['monto negativo', { monto: '-1.00' }],
    ['monto con tres decimales', { monto: '1.001' }],
    ['monto como número', { monto: 20 }],
    ['monto sobre el máximo', { monto: '100000' }],
    ['motivo de 2 caracteres', { motivo: 'ab' }],
    ['motivo de 201 caracteres', { motivo: 'a'.repeat(201) }],
    ['motivo vacío', { motivo: '' }],
    ['motivo con un salto de línea', { motivo: 'Faltó\nun sobre' }],
    ['cajaCorregidaId que no es UUID', { cajaCorregidaId: 'no-es-uuid' }],
    ['claveIdempotencia que no es UUID', { claveIdempotencia: 'no-es-uuid' }],
    ['un campo metodo', { metodo: 'EFECTIVO' }],
    ['un campo concepto', { concepto: 'AJUSTE' }],
    ['un campo comprobante', { comprobante: 'B001-1' }],
    ['un campo alumnoId', { alumnoId: CAJA_ID }],
    ['un campo academiaId', { academiaId: CAJA_ID }],
  ] as [string, Record<string, unknown>][])('rechaza %s', (_nombre, sobre) => {
    expect(esquema('registrarAjusteSchema').safeParse(ajuste(sobre)).success).toBe(false);
  });

  it.each(['claveIdempotencia', 'tipo', 'monto', 'motivo', 'cajaCorregidaId'])('rechaza un cuerpo sin %s', (campo) => {
    const cuerpo: Record<string, unknown> = ajuste();
    delete cuerpo[campo];

    expect(esquema('registrarAjusteSchema').safeParse(cuerpo).success).toBe(false);
  });

  it('el motivo mínimo de 3 y el máximo de 200 caracteres se aceptan', () => {
    const esq = esquema('registrarAjusteSchema');

    expect(esq.safeParse(ajuste({ motivo: 'abc' })).success).toBe(true);
    expect(esq.safeParse(ajuste({ motivo: 'a'.repeat(200) })).success).toBe(true);
  });
});

describe('movimientoCajaSchema con la caja corregida', () => {
  const movimiento = (sobre: Record<string, unknown> = {}) => ({
    id: CLAVE,
    numero: 1,
    tipo: 'INGRESO',
    concepto: 'AJUSTE',
    metodo: 'EFECTIVO',
    monto: '20.00',
    descripcion: 'Faltó registrar un sobre',
    comprobante: null,
    alumno: null,
    registradoPor: PERSONA,
    registradoEn: '2026-11-11T15:00:00.000Z',
    ...sobre,
  });

  it('acepta un movimiento AJUSTE con cajaCorregida { id, fecha, abiertaPor }', () => {
    const esq = esquema('movimientoCajaSchema');

    expect(
      esq.safeParse(movimiento({ cajaCorregida: { id: CAJA_ID, fecha: '2026-11-10', abiertaPor: PERSONA } })).success,
    ).toBe(true);
  });

  it('sigue aceptando un movimiento sin la clave cajaCorregida (la API la envía solo en los AJUSTE)', () => {
    const esq = esquema('movimientoCajaSchema');

    expect(esq.safeParse(movimiento({ concepto: 'EGRESO_MENOR', tipo: 'EGRESO' })).success).toBe(true);
  });

  it.each([
    ['sin fecha', { id: CAJA_ID, abiertaPor: PERSONA }],
    ['sin abiertaPor', { id: CAJA_ID, fecha: '2026-11-10' }],
    ['con un campo de más', { id: CAJA_ID, fecha: '2026-11-10', abiertaPor: PERSONA, dni: '12345678' }],
    ['con una persona con DNI', { id: CAJA_ID, fecha: '2026-11-10', abiertaPor: { ...PERSONA, dni: '12345678' } }],
  ])('rechaza una cajaCorregida %s', (_nombre, corregida) => {
    expect(esquema('movimientoCajaSchema').safeParse(movimiento({ cajaCorregida: corregida })).success).toBe(false);
  });
});

describe('la reapertura y la matriz de permisos', () => {
  it('reabrirCajaSchema ya no existe, y reaperturaCierreSchema se queda (los cierres históricos)', () => {
    expect(CAJA['reabrirCajaSchema']).toBeUndefined();
    expect(CAJA['reaperturaCierreSchema']).toBeDefined();
  });

  it('la matriz cambia REABRIR_CAJA por AJUSTAR_CAJA: solo ADMIN, con TODO', () => {
    const matriz = MATRIZ_PERMISOS as unknown as Record<string, unknown>;

    expect(matriz['AJUSTAR_CAJA']).toEqual({ ADMIN: 'TODO' });
    expect(Object.keys(matriz)).not.toContain('REABRIR_CAJA');
    // Historia 041a (criterio 1): la matriz suma APROBAR_PROPUESTAS (de 28 a 29).
    // Historia 036a (criterio 3): la matriz suma VER_AUDITORIA (de 29 a 30).
    expect(Object.keys(matriz)).toHaveLength(31);
  });
});
