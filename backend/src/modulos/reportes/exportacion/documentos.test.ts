import type { RespuestaCierresCaja, RespuestaIngresos, RespuestaIngresosDiarios } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { LIMITES_PDF_CIERRE } from '../../caja';
import { LIMITES_DE_EXPORTACION } from './cola';
import { documentoDeCierresDeCaja, documentoDeIngresos, documentoDeIngresosDiarios } from './documentos';

// Spec 033, criterios 13, 33 y 34 (prueba obligatoria no protegida): las funciones de documento, puras. Sin ids internos, con los textos en palabras y las hojas del criterio 34.

const CERO = { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00', cantidad: 0 };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const CONTEXTO = {
  academia: 'Delfines del Sur',
  usuario: { nombres: 'Lucia', apellidos: 'Benites' },
  etiquetas: {},
};
const CABECERA = { desde: '2026-11-01', hasta: '2026-11-11', generadoEn: '2026-11-11T15:00:00.000Z' } as const;

const ingresos = (cambios: Partial<RespuestaIngresos> = {}): RespuestaIngresos => ({
  reporte: 'INGRESOS',
  ...CABECERA,
  alcance: 'TODO',
  filtros: null,
  ingresos: {
    total: CERO,
    porConcepto: [
      { concepto: 'INSCRIPCION', ...CERO },
      { concepto: 'MENSUALIDAD', ...CERO },
      { concepto: 'CLASE_PARTICULAR', ...CERO },
      { concepto: 'AJUSTE', ...CERO },
    ],
  },
  porDia: [{ fecha: '2026-11-01', ...CERO }],
  porSemana: [{ desde: '2026-11-01', hasta: '2026-11-01', ...CERO }],
  porMes: [{ mes: '2026-11', desde: '2026-11-01', hasta: '2026-11-01', ...CERO }],
  descuentos: { cantidad: 0, totalSinDescuento: '0.00', montoDescontado: '0.00', totalCobrado: '0.00' },
  egresos: { total: '0.00', porConcepto: [] },
  neto: '0.00',
  ...cambios,
});

describe('el documento de R1', () => {
  it('tiene las hojas del criterio 34, el periodo en dd/mm/aaaa y quién lo generó y cuándo, en hora de Lima', () => {
    const documento = documentoDeIngresos(ingresos(), CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Resumen', 'Por día', 'Por semana', 'Por mes']);
    expect(documento.titulo).toBe('Ingresos y finanzas');
    expect(documento.tituloDelArchivo).toBe('Ingresos y finanzas 2026-11-01 2026-11-11');
    expect(documento.periodo).toBe('Del 01/11/2026 al 11/11/2026');
    expect(documento.generado).toBe('Generado el 11/11/2026 a las 10:00 (hora de Lima) por Lucia Benites');
    expect(documento.alcance).toBeNull();
    expect(documento.academia).toBe('Delfines del Sur');
  });

  it('con el alcance SU_CAJA dice de quién son las cajas; con TODO, nada', () => {
    expect(documentoDeIngresos(ingresos({ alcance: 'SU_CAJA' }), CONTEXTO).alcance).toBe(
      'Solo las cajas de Lucia Benites',
    );
  });

  it('los filtros van en palabras: el método y el concepto del filtro, y el plan, la persona y el código leídos en la misma lectura; uno que no existe dice «No se encontró»', () => {
    const documento = documentoDeIngresos(ingresos({ filtros: { metodo: 'YAPE', concepto: 'MENSUALIDAD' } }), {
      ...CONTEXTO,
      etiquetas: { plan: 'Intermedio', persona: null, codigo: 'VERANO26' },
    });

    expect(documento.filtros).toEqual([
      { etiqueta: 'Método', valor: 'Yape' },
      { etiqueta: 'Concepto', valor: 'Mensualidad' },
      { etiqueta: 'Plan', valor: 'Intermedio' },
      { etiqueta: 'Persona', valor: 'No se encontró' },
      { etiqueta: 'Código', valor: 'VERANO26' },
    ]);
  });

  it('con un filtro que hace que los egresos no apliquen, el resumen dice «No aplica con este filtro» y sin ids', () => {
    const documento = documentoDeIngresos(ingresos({ egresos: null, neto: null }), CONTEXTO);

    const tablas = documento.hojas[0]?.tablas ?? [];
    expect(tablas.map((tabla) => tabla.titulo)).toEqual([
      'Ingresos por concepto',
      'Descuentos otorgados',
      'Egresos',
      'Neto',
    ]);
    expect(tablas[2]).toMatchObject({ filas: [], total: null, vacia: 'No aplica con este filtro' });
    expect(tablas[3]).toMatchObject({ filas: [], vacia: 'No aplica con este filtro' });
    expect(JSON.stringify(documento)).not.toMatch(UUID);
  });

  it('criterio 13: sin ingresos ni egresos en el rango, todas las tablas de todas las hojas dicen «Sin datos en el periodo», sin filas ni total', () => {
    const documento = documentoDeIngresos(ingresos(), CONTEXTO);

    const tablas = documento.hojas.flatMap((hoja) => hoja.tablas);
    expect(tablas).toHaveLength(7);
    for (const tabla of tablas) {
      expect(tabla).toMatchObject({ filas: [], total: null, vacia: 'Sin datos en el periodo' });
    }
    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Resumen', 'Por día', 'Por semana', 'Por mes']);
  });

  it('criterio 13: con un filtro que hace que los egresos no apliquen y sin ingresos, Egresos y Neto siguen diciendo «No aplica con este filtro»', () => {
    const tablas = documentoDeIngresos(ingresos({ egresos: null, neto: null }), CONTEXTO).hojas[0]?.tablas ?? [];

    expect(tablas[0]).toMatchObject({ filas: [], vacia: 'Sin datos en el periodo' });
    expect(tablas[2]).toMatchObject({ filas: [], vacia: 'No aplica con este filtro' });
    expect(tablas[3]).toMatchObject({ filas: [], vacia: 'No aplica con este filtro' });
  });

  it('con un solo egreso y ningún ingreso, el documento no está vacío', () => {
    const documento = documentoDeIngresos(
      ingresos({
        egresos: { total: '20.00', porConcepto: [{ concepto: 'EGRESO_MENOR', cantidad: 1, monto: '20.00' }] },
        neto: '-20.00',
      }),
      CONTEXTO,
    );

    const resumen = documento.hojas[0]?.tablas ?? [];
    expect(resumen[0]?.filas).toHaveLength(4);
    expect(resumen[2]?.filas).toHaveLength(1);
    expect(resumen[3]?.filas).toEqual([['Ingresos menos egresos', '-20.00']]);
    expect(documento.hojas[1]?.tablas[0]?.filas).toHaveLength(1);
  });
});

describe('el documento de R2 y el de R3', () => {
  it('R2: «Cobros» y «Por día»; el alumno va en dos celdas (nombres y apellidos) y un ajuste no tiene alumno; sin cobros, sin fila «Total»', () => {
    const respuesta: RespuestaIngresosDiarios = {
      reporte: 'INGRESOS_DIARIOS',
      ...CABECERA,
      alcance: 'TODO',
      filtros: null,
      cobros: [
        {
          fecha: '2026-11-03',
          hora: '10:30',
          persona: { nombres: 'Rosa', apellidos: 'Alvarez' },
          concepto: 'MENSUALIDAD',
          metodo: 'YAPE',
          monto: '40.00',
          alumno: { nombres: '=HYPERLINK("x")', apellidos: 'Del cobro' },
          plan: 'Intermedio',
          mes: '2026-11',
          numeroOperacion: '123456',
          detalle: null,
        },
      ],
      porDia: [{ fecha: '2026-11-03', ...CERO }],
      totales: { ...CERO, total: '40.00', yape: '40.00', cantidad: 1 },
    };

    const documento = documentoDeIngresosDiarios(respuesta, CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Cobros', 'Por día']);
    const cobros = documento.hojas[0]?.tablas[0];
    expect(cobros?.filas[0]).toEqual([
      '2026-11-03',
      '10:30',
      'Rosa Alvarez',
      'Mensualidad',
      'Yape',
      '=HYPERLINK("x")',
      'Del cobro',
      'Intermedio',
      '2026-11',
      '123456',
      null,
      '40.00',
    ]);
    expect(cobros?.total?.[0]).toBe('Total');
    expect(cobros?.total?.[11]).toBe('40.00');
    const vacio = documentoDeIngresosDiarios({ ...respuesta, cobros: [], totales: { ...CERO } }, CONTEXTO);
    expect(vacio.hojas[0]?.tablas[0]).toMatchObject({ filas: [], total: null, vacia: 'Sin datos en el periodo' });
  });

  it('R3: «Cajas» y «Cierres»; una caja abierta sale con «Abierta» y sin cierre, y el total lleva la diferencia con signo', () => {
    const respuesta: RespuestaCierresCaja = {
      reporte: 'CIERRES_CAJA',
      ...CABECERA,
      alcance: 'TODO',
      filtros: null,
      cajas: [
        {
          id: '5c1e4a3b-0a65-4d7e-9f0c-2b8f6b6f1a11',
          fecha: '2026-11-10',
          persona: { nombres: 'Rosa', apellidos: 'Alvarez' },
          estado: 'ABIERTA',
          abiertaEn: '2026-11-10T13:00:00.000Z',
          montoInicial: '100.00',
          ingresos: { efectivo: '1.00', yape: '2.00', transferencia: '3.00' },
          egresos: '0.50',
          esperado: { efectivo: '100.50', yape: '2.00', transferencia: '3.00' },
          cierre: null,
        },
      ],
      totales: {
        cajas: 1,
        abiertas: 1,
        cerradas: 0,
        montoInicial: '100.00',
        ingresos: { efectivo: '1.00', yape: '2.00', transferencia: '3.00' },
        egresos: '0.50',
        esperado: { efectivo: '100.50', yape: '2.00', transferencia: '3.00' },
        declarado: '0.00',
        diferencia: '0.00',
        declaradoYape: '0.00',
        declaradoTransferencia: '0.00',
        diferenciaYape: '0.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '0.00',
        cajasConDiferencia: 0,
      },
    };

    const documento = documentoDeCierresDeCaja(respuesta, CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Cajas', 'Cierres']);
    expect(documento.hojas[1]?.tablas[0]?.filas).toEqual([]);
    const fila = documento.hojas[0]?.tablas[0]?.filas[0] ?? [];
    expect(fila.slice(0, 5)).toEqual(['2026-11-10', 'Rosa Alvarez', 'Abierta', '08:00', '100.00']);
    expect(fila.slice(12)).toEqual([null, null, null, null, null, null, null]);
    expect(JSON.stringify(documento)).not.toMatch(UUID);
  });
});

describe('la cola de las exportaciones (criterio 37)', () => {
  it('tiene los mismos límites que la del PDF del cierre', () => {
    expect(LIMITES_DE_EXPORTACION).toEqual(LIMITES_PDF_CIERRE);
    expect(LIMITES_DE_EXPORTACION).toEqual({ simultaneos: 2, enEspera: 8, porPersona: 2, porAcademia: 4 });
  });
});
