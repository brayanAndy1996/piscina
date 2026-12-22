import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type {
  RespuestaCierresYRecuperaciones,
  RespuestaClasesParticularesDeReporte,
  RespuestaExcepciones,
  RespuestaOcupacionDeAforo,
} from '@aquagestion/contratos';
import { extraerTextoPdf } from '../../../../test/utilidades/pdf';
import {
  documentoDeCierresYRecuperaciones,
  documentoDeClasesParticulares,
  documentoDeExcepciones,
  documentoDeOcupacionDeAforo,
} from './documentos-operacion';
import { generarExcelDeReporte } from './excel';
import { generarPdfDeReporte } from './pdf';

// Spec 034b (criterios 31 y 32): las funciones de documento de R10, R11, R13 y R15, solas y sin tocar la base. Las pruebas protegidas de integración cubren las rutas y que el archivo diga lo mismo que el JSON.

const CLASE = {
  id: '00000000-0000-4000-8000-0000000000c1',
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
} as const;
const ENTRENADOR = { nombres: 'Mario', apellidos: 'Castro' };
const ALUMNO = { nombres: 'Paola', apellidos: 'Quispe Rojas' };
const CONTEXTO = {
  academia: 'Academia A',
  usuario: { nombres: 'Rosa', apellidos: 'Alvarez' },
  etiquetas: { entrenador: 'Mario Castro' },
};
const CABECERA = { generadoEn: '2026-11-11T15:00:00.000Z', alcance: 'TODO' } as const;

describe('R10: el documento', () => {
  const respuesta: RespuestaClasesParticularesDeReporte = {
    ...CABECERA,
    reporte: 'CLASES_PARTICULARES',
    desde: '2026-11-01',
    hasta: '2026-12-31',
    filtros: { entrenadorId: '00000000-0000-4000-8000-0000000000e1', estado: 'PAGADA' },
    clases: [
      {
        fecha: '2026-11-14',
        horaInicio: '11:00',
        horaFin: '12:00',
        duracionMinutos: 60,
        alumno: ALUMNO,
        entrenador: ENTRENADOR,
        estado: 'PAGADA',
        precio: '80.00',
        pago: { metodo: 'YAPE', estado: 'CONFIRMADO', monto: '80.00' },
      },
      {
        fecha: '2026-11-25',
        horaInicio: '09:00',
        horaFin: '10:00',
        duracionMinutos: 60,
        alumno: ALUMNO,
        entrenador: ENTRENADOR,
        estado: 'AUTORIZADA',
        precio: '45.00',
        pago: null,
      },
    ],
    porEntrenador: [
      {
        entrenador: ENTRENADOR,
        generadas: 2,
        autorizadas: 2,
        cobradas: 1,
        realizadas: 0,
        canceladas: 0,
        montoCobrado: '80.00',
      },
    ],
    totales: { generadas: 2, autorizadas: 2, cobradas: 1, realizadas: 0, canceladas: 0, montoCobrado: '80.00' },
  };

  it('«Clases» con los estados en palabras y los montos como moneda, y «Por entrenador» con su fila «Total»; los filtros en palabras y sin ids', () => {
    const documento = documentoDeClasesParticulares(respuesta, CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Clases', 'Por entrenador']);
    const [primera, segunda] = documento.hojas[0]?.tablas[0]?.filas ?? [];
    expect(primera).toEqual([
      '2026-11-14',
      '11:00 a 12:00',
      60,
      'Paola Quispe Rojas',
      'Mario Castro',
      'Pagada',
      '80.00',
      'Yape',
      'Confirmado',
      '80.00',
    ]);
    expect(segunda?.slice(5)).toEqual(['Autorizada', '45.00', null, null, null]);
    expect(documento.hojas[1]?.tablas[0]?.total).toEqual(['Total', 2, 2, 1, 0, 0, '80.00']);
    expect(documento.filtros).toEqual([
      { etiqueta: 'Entrenador', valor: 'Mario Castro' },
      { etiqueta: 'Estado', valor: 'Pagada' },
    ]);
    expect(JSON.stringify(documento)).not.toContain('00000000-0000-4000');
  });

  it('el Excel guarda los montos como números con formato de soles y el PDF dice el estado', async () => {
    const documento = documentoDeClasesParticulares(respuesta, CONTEXTO);

    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load((await generarExcelDeReporte(documento)) as unknown as Parameters<typeof libro.xlsx.load>[0]);
    const hoja = libro.getWorksheet('Clases');
    const celdas: ExcelJS.Cell[] = [];
    hoja?.eachRow((fila) => fila.eachCell((celda) => celdas.push(celda)));
    const montos = celdas.filter((celda) => celda.numFmt === '"S/ "#,##0.00').map((celda) => celda.value);
    expect(montos).toEqual([80, 80, 45]);
    const pdf = extraerTextoPdf(await generarPdfDeReporte(documento, undefined)).texto;
    expect(pdf).toContain('Autorizada');
    expect(pdf).toContain('14/11/2026');
  });
});

describe('R11: el documento', () => {
  const respuesta: RespuestaOcupacionDeAforo = {
    ...CABECERA,
    reporte: 'OCUPACION_AFORO',
    desde: '2026-11',
    hasta: '2026-11',
    filtros: null,
    clases: [
      {
        clase: CLASE,
        entrenador: ENTRENADOR,
        aforo: 20,
        pagados: 4,
        reservados: 2,
        extras: 0,
        ocupados: 6,
        libres: 14,
        porcentajeOcupacion: '30.0',
      },
      {
        clase: { ...CLASE, id: '00000000-0000-4000-8000-0000000000c2', diaSemana: 4 },
        entrenador: ENTRENADOR,
        aforo: 20,
        pagados: 22,
        reservados: 0,
        extras: 0,
        ocupados: 22,
        libres: 0,
        porcentajeOcupacion: '110.0',
      },
    ],
    totales: { clases: 2, aforo: 40, ocupados: 28, libres: 14, porcentajeOcupacion: '70.0' },
  };

  it('«Clases» con los porcentajes como celdas de porcentaje y la fila «Total» con las cantidades', () => {
    const documento = documentoDeOcupacionDeAforo(respuesta, CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Clases']);
    const tabla = documento.hojas[0]?.tablas[0];
    expect(tabla?.columnas.filter((columna) => columna.tipo === 'porcentaje').map((columna) => columna.titulo)).toEqual(
      ['Ocupación'],
    );
    expect(tabla?.filas[0]).toEqual([
      'Lunes',
      '18:00 a 19:00',
      'Básico',
      'Mario Castro',
      1,
      20,
      4,
      2,
      0,
      6,
      14,
      '30.0',
    ]);
    expect(tabla?.total).toEqual(['Total', null, null, null, 2, 40, 26, 2, 0, 28, 14, '70.0']);
    expect(documento.periodo).toBe('Noviembre de 2026');
    expect(JSON.stringify(documento)).not.toContain('00000000-0000-4000');
  });
});

describe('R13: el documento', () => {
  const respuesta: RespuestaExcepciones = {
    ...CABECERA,
    reporte: 'EXCEPCIONES',
    desde: '2026-10-01',
    hasta: '2026-11-11',
    filtros: null,
    excepciones: [
      {
        fecha: '2026-11-01',
        hora: '10:00',
        tipo: 'RECUPERABLE',
        alumno: ALUMNO,
        registradoPor: ENTRENADOR,
        motivo: 'Enfermedad certificada',
        detalle: { mesOrigen: '2026-10', cantidad: 2, usadas: 1, fechaLimite: '2026-12-31', estado: 'VIGENTE' },
      },
      {
        fecha: '2026-11-02',
        hora: '11:00',
        tipo: 'RECUPERACION',
        alumno: ALUMNO,
        registradoPor: ENTRENADOR,
        motivo: null,
        detalle: { clase: CLASE, fecha: '2026-11-04', estado: 'ASISTIDA' },
      },
      {
        fecha: '2026-11-03',
        hora: '18:05',
        tipo: 'FUERA_HORARIO',
        alumno: ALUMNO,
        registradoPor: ENTRENADOR,
        motivo: 'Cambio de horario autorizado',
        detalle: { clase: CLASE, horaLlegada: '18:05' },
      },
      {
        fecha: '2026-11-05',
        hora: '09:00',
        tipo: 'AJUSTE_MONTO',
        alumno: ALUMNO,
        registradoPor: ENTRENADOR,
        motivo: 'Segundo ajuste',
        detalle: {
          mes: '2026-11',
          plan: { nombre: 'Plan 3 por semana' },
          montoCalculado: '120.00',
          montoAnterior: '100.00',
          montoAjustado: '90.00',
        },
      },
    ],
    totales: { RECUPERABLE: 1, RECUPERACION: 1, FUERA_HORARIO: 1, AJUSTE_MONTO: 1 },
  };

  it('«Excepciones» con el tipo y el detalle en palabras y los tres montos del ajuste como moneda; «Totales» con las cantidades por tipo', () => {
    const documento = documentoDeExcepciones(respuesta, CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Excepciones', 'Totales']);
    const filas = documento.hojas[0]?.tablas[0]?.filas ?? [];
    expect(filas.map((fila) => fila[2])).toEqual([
      'Clase recuperable',
      'Recuperación agendada',
      'Otro horario',
      'Ajuste de monto',
    ]);
    expect(filas[0]?.[6]).toBe('Clases de octubre de 2026: 2 (usadas: 1), hasta el 31/12/2026; Vigente');
    expect(filas[1]?.[6]).toBe('Lunes 18:00 a 19:00 (Básico) el 04/11/2026; Asistida');
    expect(filas[2]?.[6]).toBe('Lunes 18:00 a 19:00 (Básico); llegó a las 18:05');
    expect(filas[3]?.slice(7)).toEqual(['120.00', '100.00', '90.00']);
    expect(filas[0]?.slice(7)).toEqual([null, null, null]);
    expect(filas[1]?.[5]).toBeNull();
    expect(documento.hojas[1]?.tablas[0]?.filas.map((fila) => fila[1])).toEqual([1, 1, 1, 1]);
    expect(JSON.stringify(documento)).not.toMatch(/RECUPERABLE|AJUSTE_MONTO|00000000-0000-4000/);
  });

  it('el primer ajuste no tiene monto anterior: la celda queda vacía', () => {
    const primero = {
      ...respuesta,
      excepciones: [
        {
          ...(respuesta.excepciones[3] as RespuestaExcepciones['excepciones'][number]),
          detalle: {
            mes: '2026-11',
            plan: { nombre: 'Plan' },
            montoCalculado: '120.00',
            montoAnterior: null,
            montoAjustado: '100.00',
          },
        },
      ],
    } as RespuestaExcepciones;
    const fila = documentoDeExcepciones(primero, CONTEXTO).hojas[0]?.tablas[0]?.filas[0];
    expect(fila?.slice(7)).toEqual(['120.00', null, '100.00']);
  });
});

describe('R15: el documento', () => {
  const respuesta: RespuestaCierresYRecuperaciones = {
    ...CABECERA,
    reporte: 'CIERRES_RECUPERACIONES',
    desde: '2026-11-01',
    hasta: '2026-11-30',
    filtros: null,
    cierres: [
      {
        fecha: '2026-11-16',
        todoElDia: true,
        horaInicio: null,
        horaFin: null,
        motivo: 'FERIADO',
        detalle: 'Feriado local',
        estado: 'VIGENTE',
        anulacion: null,
        clases: [
          {
            clase: CLASE,
            entrenador: ENTRENADOR,
            alumnosAfectados: 3,
            recuperacion: { fecha: '2026-11-21', horaInicio: '10:00', horaFin: '11:00' },
          },
          {
            clase: { ...CLASE, horaInicio: '19:00', horaFin: '20:00' },
            entrenador: ENTRENADOR,
            alumnosAfectados: 0,
            recuperacion: null,
          },
        ],
      },
      {
        fecha: '2026-11-19',
        todoElDia: false,
        horaInicio: '12:00',
        horaFin: '13:00',
        motivo: 'MANTENIMIENTO',
        detalle: null,
        estado: 'ANULADO',
        anulacion: { en: '2026-11-08T15:00:00.000Z', motivo: 'Se anuló para la prueba' },
        clases: [],
      },
    ],
    totales: { cierres: 2, anulados: 1, clasesAfectadas: 2, conRecuperacion: 1, sinRecuperacion: 1 },
  };

  it('«Cierres» con una fila por cierre (todo el día, franja, estado y anulación en palabras) y los totales; «Clases afectadas» con la cantidad de alumnos y la recuperación', () => {
    const documento = documentoDeCierresYRecuperaciones(respuesta, CONTEXTO);

    expect(documento.hojas.map((hoja) => hoja.nombre)).toEqual(['Cierres', 'Clases afectadas']);
    const [vigente, anulado] = documento.hojas[0]?.tablas[0]?.filas ?? [];
    expect(vigente).toEqual(['2026-11-16', 'Todo el día', 'Feriado', 'Feriado local', 'Vigente', null, null, 2, 1]);
    expect(anulado).toEqual([
      '2026-11-19',
      '12:00 a 13:00',
      'Mantenimiento',
      null,
      'Anulado',
      '2026-11-08 10:00',
      'Se anuló para la prueba',
      0,
      0,
    ]);
    expect(documento.hojas[0]?.tablas[1]?.filas.map((fila) => fila[1])).toEqual([2, 1, 2, 1, 1]);
    const afectadas = documento.hojas[1]?.tablas[0]?.filas ?? [];
    expect(afectadas).toHaveLength(2);
    expect(afectadas[0]).toEqual([
      '2026-11-16',
      'Todo el día',
      'Lunes',
      '18:00 a 19:00',
      'Básico',
      'Mario Castro',
      3,
      '2026-11-21',
      '10:00 a 11:00',
    ]);
    expect(afectadas[1]?.slice(6)).toEqual([0, null, 'Sin recuperación']);
    expect(JSON.stringify(documento)).not.toMatch(/FERIADO|ANULADO|00000000-0000-4000/);
  });

  it('un periodo sin cierres dice «Sin datos en el periodo» en el PDF', async () => {
    const vacia: RespuestaCierresYRecuperaciones = {
      ...respuesta,
      cierres: [],
      totales: { cierres: 0, anulados: 0, clasesAfectadas: 0, conRecuperacion: 0, sinRecuperacion: 0 },
    };

    const pdf = extraerTextoPdf(
      await generarPdfDeReporte(documentoDeCierresYRecuperaciones(vacia, CONTEXTO), undefined),
    ).texto;

    expect(pdf).toContain('Sin datos en el periodo');
  });
});
