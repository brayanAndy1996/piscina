// spec: 040-cierre-caja (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import {
  actualizarFilasCaja,
  type BaseDeCierre,
  CENTIMOS_POR_CLAVE,
  type ClaveDesglose,
  CLAVES_DESGLOSE,
  COLUMNAS_DE_DESGLOSE,
  type Columnas,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  DESGLOSE_CERO,
  desgloseDe,
  type Desglose,
  type EscenarioCaja,
  filaCierreValida,
  insertarFilaCaja,
  leerCierres,
} from '../../utilidades/caja';

// Criterio 2 (crítico, sección 4.3, P8): la base comprueba el cierre. Con `INSERT` como app y como dueño, y con `UPDATE` como dueño, falla con 23514:
//   a) una cantidad negativa o mayor que 9 999, en cada una de las once columnas;
//   b) `monto_declarado` distinto de la suma del desglose: un céntimo más, una moneda de más o de menos, el desglose en cero con un monto y al revés;
//   c) `diferencia_yape` o `diferencia_transferencia` que no es declarado − esperado de su método;
//   d) `declarado_yape` o `declarado_transferencia` negativo o `NaN`, aunque las cuentas «cuadren»;
//   e) cualquiera de las tres diferencias distinta de cero sin `observacion`: también con −80.00 en efectivo y +80.00 en Yape;
//   f) `recibido_por` de menos de 3 o más de 120 caracteres, o solo espacios. Nulo falla con 23502.
// Como control, un cierre que cuadra en los tres sin observación, uno con las tres diferencias y observación, y uno en cero se aceptan.
// Cada caso rompe una sola regla (las demás cuentas cuadran), así que se exige también el nombre del CHECK de «Cambios al modelo de datos».

const COLUMNAS_DE_LA_040 = [
  ...Object.values(COLUMNAS_DE_DESGLOSE),
  'declarado_yape',
  'declarado_transferencia',
  'diferencia_yape',
  'diferencia_transferencia',
  'recibido_por',
];
/** Las columnas que un caso puede cambiar: las que un `UPDATE` como dueño copia sobre un cierre válido. */
const COLUMNAS_QUE_SE_CAMBIAN = [...COLUMNAS_DE_LA_040, 'monto_declarado', 'diferencia', 'observacion'];

const texto = (centimos: number): string =>
  `${centimos < 0 ? '-' : ''}${Math.floor(Math.abs(centimos) / 100)}.${String(Math.abs(centimos) % 100).padStart(2, '0')}`;
const sumaDe = (desglose: Desglose): number =>
  CLAVES_DESGLOSE.reduce((suma, clave) => suma + desglose[clave] * CENTIMOS_POR_CLAVE[clave], 0);

interface Caso {
  nombre: string;
  base?: Partial<BaseDeCierre>;
  sobre?: Columnas;
}

const OBSERVADO = { observacion: 'Se revisó con quien recibió' };

/** El desglose de un solo billete de 200 para compensar una denominación negativa (con el de 200 negativo, tres de 100). */
function conNegativo(clave: ClaveDesglose): Desglose {
  const desglose: Desglose = { ...DESGLOSE_CERO, [clave]: -1 };
  if (clave === 'billete200') desglose.billete100 = 3;
  else desglose.billete200 = 2;
  return desglose;
}

/** Las filas que cada regla rechaza, con el CHECK que las rechaza. */
const RECHAZOS: readonly (Caso & { check: string })[] = [
  // a) cantidades fuera de 0 a 9 999, con `monto_declarado` igual a la suma para que solo falle el rango.
  ...CLAVES_DESGLOSE.flatMap((clave) => {
    const negativo = conNegativo(clave);
    const demasiado: Desglose = { ...DESGLOSE_CERO, [clave]: 10_000 };
    return [
      { nombre: `a) ${clave} = -1`, desglose: negativo },
      { nombre: `a) ${clave} = 10000`, desglose: demasiado },
    ].map(({ nombre, desglose }) => ({
      nombre,
      base: { desglose, montoDeclarado: texto(sumaDe(desglose)) },
      sobre: OBSERVADO,
      check: 'cierres_caja_desglose_valido',
    }));
  }),
  // b) el monto contado no es la suma del desglose.
  ...(
    [
      ['un céntimo más', { montoDeclarado: '126.51', desglose: desgloseDe('126.50') }],
      ['un céntimo menos', { montoDeclarado: '126.49', desglose: desgloseDe('126.50') }],
      ['una moneda de 0.10 de más', { montoDeclarado: '126.50', desglose: { ...desgloseDe('126.50'), moneda010: 1 } }],
      [
        'una moneda de 0.50 de menos',
        { montoDeclarado: '126.50', desglose: { ...desgloseDe('126.50'), moneda050: 0 } },
      ],
      ['el desglose en cero con un monto', { montoDeclarado: '126.50', desglose: { ...DESGLOSE_CERO } }],
      ['un desglose con monto cero', { montoDeclarado: '0.00', desglose: desgloseDe('126.50') }],
    ] as [string, Partial<BaseDeCierre>][]
  ).map(([nombre, base]) => ({
    nombre: `b) ${nombre}`,
    base,
    sobre: OBSERVADO,
    check: 'cierres_caja_desglose_cuadra',
  })),
  // c) la diferencia de Yape o de transferencia no es declarado − esperado.
  ...(
    [
      ['yape', { declaradoYape: '80.00' }, { diferencia_yape: '8.00' }, 'con el signo cambiado'],
      ['yape', {}, { diferencia_yape: '0.01' }, 'con un céntimo cuando cuadra'],
      ['transferencia', { declaradoTransferencia: '100.00' }, { diferencia_transferencia: '0.00' }, 'en cero'],
      ['transferencia', {}, { diferencia_transferencia: '-0.01' }, 'con un céntimo cuando cuadra'],
    ] as [string, Partial<BaseDeCierre>, Columnas, string][]
  ).map(([metodo, base, sobre, que]) => ({
    nombre: `c) diferencia_${metodo} ${que}`,
    base,
    sobre: { ...sobre, ...OBSERVADO },
    check: `cierres_caja_diferencia_${metodo}_cuadra`,
  })),
  // d) negativo o NaN, con la diferencia coherente.
  {
    nombre: 'd) declarado_yape negativo',
    sobre: { declarado_yape: '-1.00', diferencia_yape: '-89.00', ...OBSERVADO },
    check: 'cierres_caja_montos_no_negativos',
  },
  {
    nombre: 'd) declarado_transferencia negativo',
    sobre: { declarado_transferencia: '-0.01', diferencia_transferencia: '-120.01', ...OBSERVADO },
    check: 'cierres_caja_montos_no_negativos',
  },
  {
    nombre: 'd) declarado_yape y su diferencia NaN',
    sobre: { declarado_yape: 'NaN', diferencia_yape: 'NaN', ...OBSERVADO },
    check: 'cierres_caja_montos_finitos',
  },
  {
    nombre: 'd) declarado_transferencia y su diferencia NaN',
    sobre: { declarado_transferencia: 'NaN', diferencia_transferencia: 'NaN', ...OBSERVADO },
    check: 'cierres_caja_montos_finitos',
  },
  // e) con diferencia, la observación es obligatoria.
  ...(
    [
      ['solo en efectivo', { montoDeclarado: '126.40' }],
      ['solo en Yape', { declaradoYape: '87.99' }],
      ['solo en transferencia', { declaradoTransferencia: '120.10' }],
      ['de -80.00 en efectivo y +80.00 en Yape (total cero)', { montoDeclarado: '46.50', declaradoYape: '168.00' }],
    ] as [string, Partial<BaseDeCierre>][]
  ).map(([nombre, base]) => ({
    nombre: `e) diferencia ${nombre} sin observación`,
    base,
    sobre: { observacion: null },
    check: 'cierres_caja_diferencia_con_observacion',
  })),
  // f) quién recibió.
  ...(
    [
      ['de dos caracteres', 'Al'],
      ['vacío', ''],
      ['de 121 caracteres', 'a'.repeat(121)],
      ['de tres espacios', '   '],
      ['de veinte espacios', ' '.repeat(20)],
    ] as [string, string][]
  ).map(([nombre, recibidoPor]) => ({
    nombre: `f) recibido_por ${nombre}`,
    sobre: { recibido_por: recibidoPor },
    check: 'cierres_caja_recibido_por_valido',
  })),
];

const ACEPTADOS: readonly Caso[] = [
  { nombre: 'cuadra en los tres sin observación', sobre: { observacion: null } },
  {
    nombre: 'con las tres diferencias y observación',
    base: { montoDeclarado: '126.00', declaradoYape: '90.00', declaradoTransferencia: '100.00' },
    sobre: OBSERVADO,
  },
  {
    nombre: 'con -80.00 en efectivo, +80.00 en Yape y observación',
    base: { montoDeclarado: '46.50', declaradoYape: '168.00' },
    sobre: OBSERVADO,
  },
  {
    nombre: 'todo en cero',
    base: {
      montoInicial: '0.00',
      ingresosEfectivo: '0.00',
      ingresosYape: '0.00',
      ingresosTransferencia: '0.00',
      egresosEfectivo: '0.00',
      montoDeclarado: '0.00',
    },
    sobre: { observacion: null },
  },
  ...CLAVES_DESGLOSE.map((clave) => {
    const desglose: Desglose = { ...DESGLOSE_CERO, [clave]: 9_999 };
    return {
      nombre: `${clave} = 9999`,
      base: { desglose, montoDeclarado: texto(sumaDe(desglose)) },
      sobre: OBSERVADO,
    };
  }),
  { nombre: 'recibido_por de tres caracteres', sobre: { recibido_por: 'Ana' } },
  { nombre: 'recibido_por de 120 caracteres', sobre: { recibido_por: 'a'.repeat(120) } },
];

describe('criterio 2: la base comprueba el cierre', () => {
  let e: EscenarioCaja;
  let cajaId: string;

  beforeEach(async () => {
    e = await crearEscenarioDeCaja();
    cajaId = (await crearCajaDePrueba(e.A.id, e.secretariaA.id)).id;
  });

  const fila = (caso: Caso): Columnas => filaCierreValida(cajaId, e.secretariaA.id, caso.base, caso.sobre);
  const cambiosDe = (completa: Columnas): Columnas =>
    Object.fromEntries(COLUMNAS_QUE_SE_CAMBIAN.map((columna) => [columna, completa[columna]]));

  /** El `INSERT` como app y como dueño y el `UPDATE` como dueño sobre un cierre válido ya guardado. */
  async function rechazaDeLasTresFormas(invalida: Columnas, error: Record<string, unknown>) {
    for (const rol of ['app', 'propietario'] as const) {
      await expect(insertarFilaCaja(rol, 'cierres_caja', e.A.id, invalida), `INSERT como ${rol}`).rejects.toMatchObject(
        error,
      );
    }
    const valida = filaCierreValida(cajaId, e.secretariaA.id);
    await insertarFilaCaja('propietario', 'cierres_caja', e.A.id, valida);
    const antes = await leerCierres(e.A.id);
    await expect(
      actualizarFilasCaja('propietario', 'cierres_caja', e.A.id, { id: valida['id'] }, cambiosDe(invalida)),
      'UPDATE como dueño',
    ).rejects.toMatchObject(error);
    expect(await leerCierres(e.A.id), 'no cambió nada').toEqual(antes);
  }

  it.each(RECHAZOS)('criterio 2 $nombre: INSERT y UPDATE fallan con 23514 ($check)', async (caso) => {
    await rechazaDeLasTresFormas(fila(caso), { code: '23514', constraint: caso.check });
  });

  it.each(COLUMNAS_DE_LA_040)('criterio 2 f: %s nulo falla con 23502 (INSERT y UPDATE)', async (columna) => {
    await rechazaDeLasTresFormas(fila({ nombre: columna, sobre: { [columna]: null } }), {
      code: '23502',
      column: columna,
    });
  });

  describe.each(['app', 'propietario'] as const)('criterio 2 (control), como %s', (rol) => {
    it.each(ACEPTADOS)('criterio 2 (control): un cierre $nombre se acepta', async (caso) => {
      await expect(insertarFilaCaja(rol, 'cierres_caja', e.A.id, fila(caso))).resolves.toBeDefined();

      expect(await leerCierres(e.A.id)).toHaveLength(1);
    });
  });
});
