// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterio 18): las claves exactas del cierre del resumen y de los totales del día suman Yape, transferencia, la diferencia total, quién recibió y las cajas que no cuadran. No se quitó ni se cambió nada más.
import { describe, expect, it } from 'vitest';
import * as contratosDeCaja from './caja';
import * as indice from './index';

// Criterios 34 y 35 de la 030b, en su parte de contratos (spec 030-caja-por-turnos, «Contrato»): `packages/contratos/src/caja.ts`
//   - `filtroResumenDelDiaSchema`: `{ fecha? }` con `fechaSchema` (una fecha AAAA-MM-DD que existe); los demás parámetros de la dirección (también `academiaId`) se ignoran. Que la fecha no sea posterior
//     a hoy lo decide la API con el reloj de Lima (400 en `fecha`), no el esquema;
//   - `cajaDelDiaSchema` (estricto): exactamente `id`, `estado`, `deOtroDia`, `abiertaPor` (`personaCajaSchema`, sin DNI), `abiertaEn` (ISO), `montoInicial`, `ingresos` ({ efectivo, yape, transferencia }),
//     `egresos` ({ efectivo }), `esperado` ({ efectivo, yape, transferencia }) y `cierre` ({ numero, montoDeclarado, diferencia, resultado, tardio, cerradoPor, cerradoEn } o null: el mismo de
//     `ultimoCierre` de la lista del historial);
//   - `totalesDelDiaSchema` (estricto): `montoInicial`, `ingresos`, `egresos`, `esperado`, `declarado`, `diferencia` (con signo), `cajasAbiertas` y `cajasCerradas` (enteros desde 0);
//   - `respuestaResumenDelDiaSchema` = { fecha, cajas, totales }.
// Los montos son texto con dos decimales (nunca `number`). Se cargan por su nombre: antes de implementarlos, cada caso falla con un mensaje claro de "falta la funcionalidad de la 030b".

interface Esquema {
  safeParse(valor: unknown): {
    success: boolean;
    data?: unknown;
    error?: { issues: { path: PropertyKey[]; message: string }[] };
  };
}

function cargar(nombre: string, desde: Record<string, unknown> = contratosDeCaja): Esquema {
  const valor = desde[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 030b: "packages/contratos/src/caja.ts" no exporta ${nombre}.`);
  }
  return valor as Esquema;
}

const filtro = () => cargar('filtroResumenDelDiaSchema');
const cajaDelDia = () => cargar('cajaDelDiaSchema');
const totales = () => cargar('totalesDelDiaSchema');
const respuesta = () => cargar('respuestaResumenDelDiaSchema');

const ID = '0f6a0d4e-6a1f-4c9e-8b38-1b2f4c5d6e7f';
const OTRO_ID = '6f1c6d3e-3b52-4d4b-9a40-0a7a3d6c9f11';
const PERSONA = { id: ID, nombres: 'Lucia', apellidos: 'Benites' };

const cierre = (sobre: Record<string, unknown> = {}) => ({
  numero: 1,
  montoDeclarado: '130.00',
  diferencia: '-2.00',
  declaradoYape: '88.00',
  declaradoTransferencia: '120.00',
  diferenciaYape: '0.00',
  diferenciaTransferencia: '0.00',
  diferenciaTotal: '-2.00',
  recibidoPor: 'Rosa Alvarez',
  resultado: 'FALTANTE',
  tardio: false,
  cerradoPor: { id: OTRO_ID, nombres: 'Rosa', apellidos: 'Alvarez' },
  cerradoEn: '2026-11-11T12:30:00.000Z',
  ...sobre,
});

const caja = (sobre: Record<string, unknown> = {}) => ({
  id: ID,
  estado: 'CERRADA',
  deOtroDia: false,
  abiertaPor: PERSONA,
  abiertaEn: '2026-11-11T12:00:00.000Z',
  montoInicial: '100.00',
  ingresos: { efectivo: '42.00', yape: '88.00', transferencia: '120.00' },
  egresos: { efectivo: '10.00' },
  esperado: { efectivo: '132.00', yape: '88.00', transferencia: '120.00' },
  cierre: cierre(),
  ...sobre,
});

const sumas = (sobre: Record<string, unknown> = {}) => ({
  montoInicial: '470.00',
  ingresos: { efectivo: '50.50', yape: '88.00', transferencia: '120.00' },
  egresos: { efectivo: '15.00' },
  esperado: { efectivo: '505.50', yape: '88.00', transferencia: '120.00' },
  declarado: '250.00',
  diferencia: '-2.00',
  declaradoYape: '88.00',
  declaradoTransferencia: '120.00',
  diferenciaYape: '0.00',
  diferenciaTransferencia: '0.00',
  diferenciaTotal: '-2.00',
  cajasConDiferencia: 1,
  cajasAbiertas: 3,
  cajasCerradas: 3,
  ...sobre,
});

describe('filtroResumenDelDiaSchema (criterio 34)', () => {
  it.each([
    [{}],
    [{ fecha: '2026-11-11' }],
    [{ fecha: '2024-02-29' }],
    [{ fecha: '0001-01-01' }],
    [{ fecha: '2099-12-31' }],
  ])('acepta %j (la fecha futura la rechaza la API, no el esquema)', (valor) => {
    const resultado = filtro().safeParse(valor);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });

  it.each([
    ['un día que no existe', '2026-02-30'],
    ['un 29 de febrero que no existe', '2025-02-29'],
    ['un mes 13', '2026-13-01'],
    ['un texto', 'basura'],
    ['una hora pegada', '2026-11-11T00:00'],
    ['otro formato', '11/11/2026'],
    ['sin guiones', '20261111'],
    ['un número', 20261111],
    ['un arreglo (un parámetro repetido)', ['2026-11-11', '2026-11-10']],
  ])('rechaza la fecha %s con el error en el campo fecha', (_nombre, fecha) => {
    const resultado = filtro().safeParse({ fecha });

    expect(resultado.success).toBe(false);
    expect((resultado.error?.issues ?? []).map((issue) => issue.path.map(String).join('.'))).toEqual(['fecha']);
  });

  it('ignora los demás parámetros, también academiaId, y no los devuelve', () => {
    const resultado = filtro().safeParse({ fecha: '2026-11-11', academiaId: ID, otro: 'x' });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    expect(resultado.data).not.toHaveProperty('academiaId');
    expect(resultado.data).toEqual({ fecha: '2026-11-11' });
  });
});

describe('cajaDelDiaSchema (criterio 34)', () => {
  it('acepta una caja cerrada con su cierre y una caja abierta con cierre null', () => {
    expect(cajaDelDia().safeParse(caja()).success).toBe(true);
    expect(cajaDelDia().safeParse(caja({ estado: 'ABIERTA', cierre: null, deOtroDia: true })).success).toBe(true);
  });

  it.each(['CUADRA', 'SOBRANTE', 'FALTANTE'])('acepta un cierre con resultado %s y un cierre tardío', (resultado) => {
    expect(cajaDelDia().safeParse(caja({ cierre: cierre({ resultado, tardio: true }) })).success).toBe(true);
  });

  it('acepta una diferencia positiva, negativa y cero, y ningún cero con signo', () => {
    for (const diferencia of ['3.25', '-0.10', '0.00']) {
      expect(cajaDelDia().safeParse(caja({ cierre: cierre({ diferencia }) })).success, diferencia).toBe(true);
    }
    expect(cajaDelDia().safeParse(caja({ cierre: cierre({ diferencia: '-0.00' }) })).success).toBe(false);
  });

  it.each([
    'id',
    'estado',
    'deOtroDia',
    'abiertaPor',
    'abiertaEn',
    'montoInicial',
    'ingresos',
    'egresos',
    'esperado',
    'cierre',
  ])('rechaza una caja sin %s', (campo) => {
    const valor: Record<string, unknown> = caja();
    delete valor[campo];

    expect(cajaDelDia().safeParse(valor).success).toBe(false);
  });

  it.each([
    'numero',
    'montoDeclarado',
    'diferencia',
    'declaradoYape',
    'declaradoTransferencia',
    'diferenciaYape',
    'diferenciaTransferencia',
    'diferenciaTotal',
    'recibidoPor',
    'resultado',
    'tardio',
    'cerradoPor',
    'cerradoEn',
  ])('rechaza un cierre sin %s', (campo) => {
    const valor: Record<string, unknown> = cierre();
    delete valor[campo];

    expect(cajaDelDia().safeParse(caja({ cierre: valor })).success).toBe(false);
  });

  it.each([
    ['un campo de más en la caja', { dni: '12345678' }],
    ['un campo fecha en la caja', { fecha: '2026-11-11' }],
    ['una persona con DNI', { abiertaPor: { ...PERSONA, dni: '12345678' } }],
    ['un estado que no existe', { estado: 'REABIERTA' }],
    ['un id que no es UUID', { id: 'no-es-uuid' }],
    ['deOtroDia como texto', { deOtroDia: 'false' }],
    ['abiertaEn sin formato ISO', { abiertaEn: '11/11/2026 07:00' }],
    ['un monto inicial con un decimal', { montoInicial: '100.5' }],
    ['un monto inicial como número', { montoInicial: 100 }],
    ['un monto inicial negativo', { montoInicial: '-1.00' }],
    ['un ingreso con tres decimales', { ingresos: { efectivo: '42.001', yape: '0.00', transferencia: '0.00' } }],
    ['unos ingresos sin transferencia', { ingresos: { efectivo: '42.00', yape: '0.00' } }],
    ['unos egresos con Yape', { egresos: { efectivo: '10.00', yape: '0.00' } }],
    ['un esperado sin Yape', { esperado: { efectivo: '132.00', transferencia: '0.00' } }],
    ['un cierre con un campo de más', { cierre: cierre({ observacion: 'x' }) }],
    ['un cierre con un resultado que no existe', { cierre: cierre({ resultado: 'PERFECTO' }) }],
    ['un cierre con el número 0', { cierre: cierre({ numero: 0 }) }],
    ['un cierre con el declarado negativo', { cierre: cierre({ montoDeclarado: '-130.00' }) }],
    ['un cierre con la diferencia como número', { cierre: cierre({ diferencia: -2 }) }],
    ['un cierre con tardio como texto', { cierre: cierre({ tardio: 'no' }) }],
    ['un cierre con cerradoPor con DNI', { cierre: cierre({ cerradoPor: { ...PERSONA, dni: '12345678' } }) }],
    ['un cierre con cerradoEn sin formato ISO', { cierre: cierre({ cerradoEn: 'ayer' }) }],
    ['el cierre undefined en vez de null', { cierre: undefined }],
  ] as [string, Record<string, unknown>][])('rechaza %s', (_nombre, sobre) => {
    expect(cajaDelDia().safeParse(caja(sobre)).success).toBe(false);
  });
});

describe('totalesDelDiaSchema (criterio 34)', () => {
  it('acepta los totales de un día con cajas y los de un día sin ninguna', () => {
    expect(totales().safeParse(sumas()).success).toBe(true);
    expect(
      totales().safeParse(
        sumas({
          montoInicial: '0.00',
          ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
          egresos: { efectivo: '0.00' },
          esperado: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
          declarado: '0.00',
          diferencia: '0.00',
          declaradoYape: '0.00',
          declaradoTransferencia: '0.00',
          diferenciaYape: '0.00',
          diferenciaTransferencia: '0.00',
          diferenciaTotal: '0.00',
          cajasConDiferencia: 0,
          cajasAbiertas: 0,
          cajasCerradas: 0,
        }),
      ).success,
    ).toBe(true);
  });

  it.each([
    'montoInicial',
    'ingresos',
    'egresos',
    'esperado',
    'declarado',
    'diferencia',
    'declaradoYape',
    'declaradoTransferencia',
    'diferenciaYape',
    'diferenciaTransferencia',
    'diferenciaTotal',
    'cajasConDiferencia',
    'cajasAbiertas',
    'cajasCerradas',
  ])('rechaza unos totales sin %s', (campo) => {
    const valor: Record<string, unknown> = sumas();
    delete valor[campo];

    expect(totales().safeParse(valor).success).toBe(false);
  });

  it.each([
    ['un campo de más', { cajas: 6 }],
    ['cajasAbiertas negativo', { cajasAbiertas: -1 }],
    ['cajasCerradas con decimales', { cajasCerradas: 1.5 }],
    ['cajasCerradas como texto', { cajasCerradas: '3' }],
    ['un monto inicial como número', { montoInicial: 470 }],
    ['un monto inicial con un decimal', { montoInicial: '470.5' }],
    ['un declarado negativo', { declarado: '-1.00' }],
    ['una diferencia sin decimales', { diferencia: '-2' }],
    ['una diferencia como número', { diferencia: -2 }],
    ['una diferencia "-0.00"', { diferencia: '-0.00' }],
    ['unos ingresos sin Yape', { ingresos: { efectivo: '1.00', transferencia: '0.00' } }],
    ['unos egresos como texto', { egresos: '15.00' }],
  ] as [string, Record<string, unknown>][])('rechaza %s', (_nombre, sobre) => {
    expect(totales().safeParse(sumas(sobre)).success).toBe(false);
  });

  it('acepta una diferencia total positiva o negativa con dos decimales', () => {
    expect(totales().safeParse(sumas({ diferencia: '12.30' })).success).toBe(true);
    expect(totales().safeParse(sumas({ diferencia: '-0.26' })).success).toBe(true);
  });
});

describe('respuestaResumenDelDiaSchema y la exportación (criterio 34)', () => {
  const cuerpo = (sobre: Record<string, unknown> = {}) => ({
    fecha: '2026-11-11',
    cajas: [caja(), caja({ id: OTRO_ID, estado: 'ABIERTA', cierre: null })],
    totales: sumas(),
    ...sobre,
  });

  it('acepta { fecha, cajas, totales } con cajas o con la lista vacía', () => {
    expect(respuesta().safeParse(cuerpo()).success).toBe(true);
    expect(respuesta().safeParse(cuerpo({ cajas: [] })).success).toBe(true);
  });

  it.each(['fecha', 'cajas', 'totales'])('rechaza una respuesta sin %s', (campo) => {
    const valor: Record<string, unknown> = cuerpo();
    delete valor[campo];

    expect(respuesta().safeParse(valor).success).toBe(false);
  });

  it.each([
    ['un campo de más', { academiaId: ID }],
    ['una fecha que no existe', { fecha: '2026-02-30' }],
    ['una fecha con otro formato', { fecha: '11/11/2026' }],
    ['una caja inválida en la lista', { cajas: [caja({ dni: '12345678' })] }],
    ['cajas que no es una lista', { cajas: caja() }],
    ['unos totales inválidos', { totales: sumas({ cajasAbiertas: -1 }) }],
  ] as [string, Record<string, unknown>][])('rechaza %s', (_nombre, sobre) => {
    expect(respuesta().safeParse(cuerpo(sobre)).success).toBe(false);
  });

  it('el paquete exporta los cuatro esquemas del resumen del día (la web y la API los leen de "@aquagestion/contratos")', () => {
    for (const nombre of [
      'filtroResumenDelDiaSchema',
      'cajaDelDiaSchema',
      'totalesDelDiaSchema',
      'respuestaResumenDelDiaSchema',
    ]) {
      expect(
        (indice as unknown as Record<string, unknown>)[nombre],
        `"@aquagestion/contratos" no exporta ${nombre}`,
      ).toBeDefined();
    }
  });
});
