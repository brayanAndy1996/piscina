import type {
  RespuestaPagosEntrenadores,
  RespuestaPagosYapeTransferencia,
  RespuestaAjustesDeMonto,
} from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import {
  documentoDePagosAEntrenadores,
  documentoDePagosYapeTransferencia,
  documentoDeAjustesDeMonto,
} from './documentos';

// Spec 033b, criterios 13, 33 y 34 (prueba obligatoria no protegida): las funciones de documento de R8, R9 y R14, puras. Sin ids internos, con los textos en palabras y las hojas del criterio 34.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const CONTEXTO = {
  academia: 'Delfines del Sur',
  usuario: { nombres: 'Lucia', apellidos: 'Benites' },
  etiquetas: {},
};
const CABECERA = { desde: '2026-11-01', hasta: '2026-11-11', generadoEn: '2026-11-11T15:00:00.000Z' } as const;
const CERO = { cantidad: 0, monto: '0.00' };

const pagosYape = (cambios: Partial<RespuestaPagosYapeTransferencia> = {}): RespuestaPagosYapeTransferencia => ({
  reporte: 'PAGOS_YAPE_TRANSFERENCIA',
  ...CABECERA,
  alcance: 'TODO',
  filtros: null,
  pagos: [
    {
      enviadoEn: '2026-11-05T15:15:00.000Z',
      metodo: 'YAPE',
      estado: 'PENDIENTE_VERIFICACION',
      monto: '42.00',
      persona: { nombres: 'Alicia', apellidos: 'Pendiente Uno' },
      concepto: 'INSCRIPCION',
      periodo: { desde: '2026-11', hasta: '2026-11', cantidad: 1 },
      numeroOperacion: 'ya-00-7101',
      fechaOperacion: '2026-11-05',
      verificadoPor: null,
      verificadoEn: null,
      motivoRechazo: null,
    },
    {
      enviadoEn: '2026-11-06T14:00:00.000Z',
      metodo: 'TRANSFERENCIA',
      estado: 'RECHAZADO',
      monto: '61.00',
      persona: { nombres: 'Diana', apellidos: 'Rechazada Suya' },
      concepto: 'CLASE_PARTICULAR',
      periodo: { desde: '2027-01', hasta: '2027-03', cantidad: 3 },
      numeroOperacion: null,
      fechaOperacion: null,
      verificadoPor: { nombres: 'Lucia', apellidos: 'Benites' },
      verificadoEn: '2026-11-06T15:00:00.000Z',
      motivoRechazo: '=HYPERLINK("http://x","y")',
    },
  ],
  totales: { pendientes: { cantidad: 1, monto: '42.00' }, rechazados: { cantidad: 1, monto: '61.00' } },
  ...cambios,
});

describe('el documento de R8', () => {
  it('tiene las hojas «Pagos» y «Totales», con el estado, el método y el concepto en palabras, las horas de Lima y los textos tal cual', () => {
    const documento = documentoDePagosYapeTransferencia(pagosYape(), CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Pagos', 'Totales']);
    expect(documento.titulo).toBe('Pagos por Yape y transferencia');
    expect(documento.tituloDelArchivo).toBe('Pagos por Yape y transferencia 2026-11-01 2026-11-11');
    expect(documento.periodo).toBe('Del 01/11/2026 al 11/11/2026');
    const filas = documento.hojas[0]?.tablas[0]?.filas ?? [];
    expect(filas[0]).toEqual([
      '2026-11-05 10:15',
      'Yape',
      'Pendiente de verificación',
      'Alicia',
      'Pendiente Uno',
      'Inscripción',
      'Noviembre de 2026',
      'ya-00-7101',
      '2026-11-05',
      '42.00',
      null,
      null,
      null,
    ]);
    expect(filas[1]).toEqual([
      '2026-11-06 09:00',
      'Transferencia',
      'Rechazado',
      'Diana',
      'Rechazada Suya',
      'Clase particular',
      'Enero a marzo de 2027',
      null,
      null,
      '61.00',
      'Lucia Benites',
      '2026-11-06 10:00',
      '=HYPERLINK("http://x","y")',
    ]);
    expect(JSON.stringify(documento)).not.toMatch(UUID);
  });

  it('«Totales» trae una fila de pendientes y una de rechazados con su cantidad y su monto, también en cero', () => {
    const conPagos = documentoDePagosYapeTransferencia(pagosYape(), CONTEXTO);
    const sinPagos = documentoDePagosYapeTransferencia(
      pagosYape({ pagos: [], totales: { pendientes: CERO, rechazados: CERO } }),
      CONTEXTO,
    );

    expect(conPagos.hojas[1]?.tablas[0]?.filas).toEqual([
      ['Pendientes de verificación', 1, '42.00'],
      ['Rechazados', 1, '61.00'],
    ]);
    expect(sinPagos.hojas[1]?.tablas[0]?.filas).toEqual([
      ['Pendientes de verificación', 0, '0.00'],
      ['Rechazados', 0, '0.00'],
    ]);
    expect(sinPagos.hojas[0]?.tablas[0]?.filas).toEqual([]);
    expect(sinPagos.hojas[0]?.tablas[0]?.vacia).toBe('Sin datos en el periodo');
  });

  it('con el alcance SU_CAJA dice que ve los pendientes de todos y solo sus rechazados (no «sus cajas»); con TODO, nada', () => {
    expect(documentoDePagosYapeTransferencia(pagosYape({ alcance: 'SU_CAJA' }), CONTEXTO).alcance).toBe(
      'Pendientes de toda la academia y solo los rechazados por Lucia Benites',
    );
    expect(documentoDePagosYapeTransferencia(pagosYape(), CONTEXTO).alcance).toBeNull();
  });

  it('el estado del filtro va en palabras', () => {
    const documento = documentoDePagosYapeTransferencia(pagosYape({ filtros: { estado: 'RECHAZADO' } }), CONTEXTO);

    expect(documento.filtros).toEqual([{ etiqueta: 'Estado', valor: 'Rechazado' }]);
  });
});

const TOTALES = {
  cantidad: 1,
  montoCalculado: '210.00',
  rebajas: '30.00',
  recargos: '0.00',
  montoCobrado: '180.00',
};
const SECRETARIA = { nombres: 'Lucia', apellidos: 'Benites' };

const ajustes = (cambios: Partial<RespuestaAjustesDeMonto> = {}): RespuestaAjustesDeMonto => ({
  reporte: 'AJUSTES_DE_MONTO',
  ...CABECERA,
  alcance: 'TODO',
  filtros: null,
  cobros: [
    {
      fecha: '2026-11-03',
      alumno: { nombres: 'Cajera', apellidos: 'Del cobro' },
      plan: 'Intermedio',
      periodo: { desde: '2026-11', hasta: '2027-02', cantidad: 4 },
      concepto: 'MENSUALIDAD',
      metodo: 'EFECTIVO',
      montoCalculado: '210.00',
      montoCobrado: '180.00',
      diferencia: '-30.00',
      motivo: '=HYPERLINK("http://x","y")',
      ajustadoPor: SECRETARIA,
    },
  ],
  porPersona: [{ ajustadoPor: SECRETARIA, ...TOTALES }],
  totales: TOTALES,
  ...cambios,
});

describe('el documento de R9', () => {
  it('tiene las hojas «Por persona» y «Ajustes» con la fila «Total», el concepto y el método en palabras y el motivo tal cual', () => {
    const documento = documentoDeAjustesDeMonto(ajustes(), CONTEXTO);

    expect(documento.titulo).toBe('Ajustes de monto');
    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Por persona', 'Ajustes']);
    const porPersona = documento.hojas[0]?.tablas[0];
    expect(porPersona?.filas).toEqual([['Lucia Benites', 1, '210.00', '30.00', '0.00', '180.00']]);
    expect(porPersona?.total).toEqual(['Total', 1, '210.00', '30.00', '0.00', '180.00']);
    expect(documento.hojas[1]?.tablas[0]?.filas[0]).toEqual([
      '2026-11-03',
      'Cajera',
      'Del cobro',
      'Intermedio',
      'Noviembre de 2026 a febrero de 2027',
      'Mensualidad',
      'Efectivo',
      '210.00',
      '180.00',
      '-30.00',
      '=HYPERLINK("http://x","y")',
      'Lucia Benites',
    ]);
    expect(JSON.stringify(documento)).not.toMatch(UUID);
  });

  it('sin cobros, las dos hojas dicen «Sin datos en el periodo» y no traen fila de total', () => {
    const cero = {
      cantidad: 0,
      montoCalculado: '0.00',
      rebajas: '0.00',
      recargos: '0.00',
      montoCobrado: '0.00',
    };
    const documento = documentoDeAjustesDeMonto(ajustes({ cobros: [], porPersona: [], totales: cero }), CONTEXTO);

    for (const hoja of documento.hojas) {
      expect(hoja.tablas[0]?.filas).toEqual([]);
      expect(hoja.tablas[0]?.total).toBeNull();
      expect(hoja.tablas[0]?.vacia).toBe('Sin datos en el periodo');
    }
  });

  it('quien ajustó, del filtro, va en palabras; alguien que no existe en la academia dice «No se encontró»', () => {
    const encontrado = documentoDeAjustesDeMonto(ajustes(), {
      ...CONTEXTO,
      etiquetas: { ajustador: 'Lucia Benites' },
    });
    const sinCoincidencia = documentoDeAjustesDeMonto(ajustes(), { ...CONTEXTO, etiquetas: { ajustador: null } });

    expect(encontrado.filtros).toEqual([{ etiqueta: 'Ajustado por', valor: 'Lucia Benites' }]);
    expect(sinCoincidencia.filtros).toEqual([{ etiqueta: 'Ajustado por', valor: 'No se encontró' }]);
  });
});

const entrenadores = (cambios: Partial<RespuestaPagosEntrenadores> = {}): RespuestaPagosEntrenadores => ({
  reporte: 'PAGOS_ENTRENADORES',
  desde: '2026-09',
  hasta: '2026-11',
  generadoEn: CABECERA.generadoEn,
  alcance: 'TODO',
  filtros: null,
  pagos: [
    {
      periodo: '2026-11',
      fechaPago: '2026-11-10',
      entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' },
      concepto: 'Adelanto de noviembre',
      origen: 'DESDE_CAJA',
      monto: '300.00',
      cajaFecha: '2026-11-10',
      registradoPor: { nombres: 'Rosa', apellidos: 'Alvarez' },
    },
    {
      periodo: '2026-09',
      fechaPago: '2026-09-30',
      entrenador: { nombres: 'Gonzalo', apellidos: 'Salazar Rojas' },
      concepto: 'Sueldo de septiembre',
      origen: 'EXTERNO',
      monto: '1000.00',
      cajaFecha: null,
      registradoPor: { nombres: 'Rosa', apellidos: 'Alvarez' },
    },
  ],
  porEntrenador: [
    { entrenador: { nombres: 'Mario', apellidos: 'Castro Vega' }, cantidad: 1, monto: '300.00' },
    { entrenador: { nombres: 'Gonzalo', apellidos: 'Salazar Rojas' }, cantidad: 1, monto: '1000.00' },
  ],
  totales: { cantidad: 2, monto: '1300.00', desdeCaja: '300.00', externo: '1000.00' },
  ...cambios,
});

describe('el documento de R14', () => {
  it('tiene las hojas «Pagos» y «Por entrenador», el periodo en meses, el origen en palabras y los totales calculados', () => {
    const documento = documentoDePagosAEntrenadores(entrenadores(), CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Pagos', 'Por entrenador']);
    expect(documento.periodo).toBe('De septiembre de 2026 a noviembre de 2026');
    expect(documento.tituloDelArchivo).toBe('Pagos a entrenadores 2026-09 2026-11');
    const pagos = documento.hojas[0]?.tablas[0];
    expect(pagos?.filas[0]).toEqual([
      '2026-11',
      '2026-11-10',
      'Mario Castro Vega',
      'Adelanto de noviembre',
      'Desde la caja',
      '2026-11-10',
      'Rosa Alvarez',
      '300.00',
    ]);
    expect(pagos?.filas[1]?.[4]).toBe('Externo');
    expect(pagos?.filas[1]?.[5]).toBeNull();
    expect(pagos?.total?.at(-1)).toBe('1300.00');
    expect(documento.hojas[1]?.tablas[0]?.total).toEqual(['Total', 2, '1300.00', '300.00', '1000.00']);
    expect(JSON.stringify(documento)).not.toMatch(UUID);
  });

  it('un solo mes dice «De noviembre de 2026 a noviembre de 2026» y un rango sin pagos dice «Sin datos en el periodo»', () => {
    const vacio = documentoDePagosAEntrenadores(
      entrenadores({
        desde: '2026-11',
        pagos: [],
        porEntrenador: [],
        totales: { cantidad: 0, monto: '0.00', desdeCaja: '0.00', externo: '0.00' },
      }),
      CONTEXTO,
    );

    expect(vacio.periodo).toBe('De noviembre de 2026 a noviembre de 2026');
    for (const hoja of vacio.hojas) {
      expect(hoja.tablas[0]?.filas).toEqual([]);
      expect(hoja.tablas[0]?.vacia).toBe('Sin datos en el periodo');
    }
  });

  it('el entrenador del filtro va en palabras; uno que no existe en la academia dice «No se encontró»', () => {
    const documento = documentoDePagosAEntrenadores(entrenadores(), {
      ...CONTEXTO,
      etiquetas: { entrenador: 'Mario Castro Vega' },
    });
    const inexistente = documentoDePagosAEntrenadores(entrenadores(), { ...CONTEXTO, etiquetas: { entrenador: null } });

    expect(documento.filtros).toEqual([{ etiqueta: 'Entrenador', valor: 'Mario Castro Vega' }]);
    expect(inexistente.filtros).toEqual([{ etiqueta: 'Entrenador', valor: 'No se encontró' }]);
  });
});
