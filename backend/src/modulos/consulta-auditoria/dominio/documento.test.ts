import type { FilaDeAuditoria } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { documentoDeAuditoria, filaDelArchivo, MAXIMO_DE_UNA_CELDA } from './documento';

// Spec 036, criterios 26 y 27 (unitarias del dominio, no protegidas): las diez celdas de un registro y el documento.

const fila: FilaDeAuditoria = {
  id: 'x',
  fechaHora: '2027-04-01T04:59:59.999Z',
  quien: { nombre: 'Rosa Alvarez', rol: 'Secretaria', inactivo: true },
  tipo: 'Caja',
  operacion: 'Abrió la caja',
  sobre: null,
  alumno: null,
};
const contenido = { datos: [], motivo: null, hayOtrosDatos: false, desconocidos: [] };

describe('filaDelArchivo', () => {
  it('diez celdas, con la fecha de Lima y «(inactivo)»; lo que no hay, vacío', () => {
    expect(filaDelArchivo(fila, contenido, false)).toEqual([
      '2027-03-31 23:59',
      'Rosa Alvarez (inactivo)',
      'Secretaria',
      'Caja',
      'Abrió la caja',
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it('«Antes» junta solo lo que tiene antes; «Después», todo', () => {
    const datos = [
      { dato: 'Monto', antes: 'S/ 1.00', despues: 'S/ 2.00' },
      { dato: 'Caja', despues: 'Caja del 08/03/2027' },
    ];
    const celdas = filaDelArchivo(fila, { ...contenido, datos }, false);
    expect(celdas.slice(7, 9)).toEqual(['Monto: S/ 1.00', 'Monto: S/ 2.00; Caja: Caja del 08/03/2027']);
  });

  it.each([
    [true, { visible: true, texto: 'Porque sí' } as const, 'Porque sí'],
    [false, { visible: true, texto: 'Porque sí' } as const, 'Ver en el sistema'],
    [false, { visible: false } as const, 'No se muestra'],
    [true, null, null],
  ])('el motivo (en el archivo: %s; %o)', (enElArchivo, motivo, esperado) => {
    expect(filaDelArchivo(fila, { ...contenido, motivo }, enElArchivo)[9]).toBe(esperado);
  });

  it('un texto más largo que una celda de Excel se corta, para no dañar el archivo', () => {
    const datos = [{ dato: 'Detalle', despues: 'a'.repeat(40_000) }];
    const despues = filaDelArchivo(fila, { ...contenido, datos }, false)[8]!;
    expect(despues).toHaveLength(MAXIMO_DE_UNA_CELDA);
    expect(despues.endsWith('…')).toBe(true);
  });
});

describe('documentoDeAuditoria', () => {
  it('una hoja «Auditoría», con el periodo, quién lo generó y el aviso', () => {
    const documento = documentoDeAuditoria(
      {
        desde: '2027-03-01',
        hasta: '2027-03-08',
        instante: '2027-03-08T23:00:00.000Z',
        filtros: [{ etiqueta: 'Tipo', valor: 'Caja' }],
        filas: [],
      },
      { academia: 'Academia A', usuario: { nombres: 'Rosa', apellidos: 'Alvarez' } },
    );
    expect(documento.periodo).toBe('Del 01/03/2027 al 08/03/2027');
    expect(documento.generado).toBe('Generado el 08/03/2027 a las 18:00 (hora de Lima) por Rosa Alvarez');
    expect(documento.aviso).toContain('No lo compartas.');
    expect(documento.hojas.map((h) => h.nombre)).toEqual(['Auditoría']);
    expect(documento.hojas[0]!.tablas[0]!.columnas).toHaveLength(10);
    expect(documento.hojas[0]!.tablas[0]!.vacia).toBe('Sin datos en el periodo');
  });
});
