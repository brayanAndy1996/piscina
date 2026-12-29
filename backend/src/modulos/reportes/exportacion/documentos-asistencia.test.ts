import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type {
  RespuestaAsistenciaAlumno,
  RespuestaAsistenciaGeneral,
  RespuestaMensualidades,
} from '@aquagestion/contratos';
import { extraerTextoPdf } from '../../../../test/utilidades/pdf';
import {
  documentoDeAsistenciaAlumno,
  documentoDeAsistenciaGeneral,
  documentoDeMensualidades,
} from './documentos-asistencia';
import { generarExcelDeReporte } from './excel';
import { generarPdfDeReporte } from './pdf';

// Spec 034a (criterios 31 y 32; DT-7): las funciones de documento de R4, R5 y R7 y las celdas de porcentaje, solas y sin tocar la base. Las pruebas protegidas de integración cubren las rutas y que el
// archivo diga lo mismo que el JSON.

const CLASE = {
  id: '00000000-0000-4000-8000-0000000000c1',
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
} as const;
const ENTRENADOR = { nombres: 'Mario', apellidos: 'Castro' };
const CONTEXTO = { academia: 'Academia A', usuario: { nombres: 'Rosa', apellidos: 'Alvarez' }, etiquetas: {} };

const r4: RespuestaAsistenciaGeneral = {
  reporte: 'ASISTENCIA_GENERAL',
  desde: '2026-10-01',
  hasta: '2026-11-11',
  generadoEn: '2026-11-11T15:00:00.000Z',
  alcance: 'TODO',
  filtros: null,
  sesiones: [
    {
      fecha: '2026-11-02',
      tipo: 'NORMAL',
      clase: CLASE,
      horaInicio: '18:00',
      horaFin: '19:00',
      entrenador: ENTRENADOR,
      asistentes: 3,
      puntuales: 2,
      tardes: 1,
      deOtroHorario: 1,
      recuperando: 0,
      faltas: 1,
    },
    {
      fecha: '2026-11-07',
      tipo: 'RECUPERACION_CIERRE',
      clase: CLASE,
      horaInicio: '10:00',
      horaFin: '11:00',
      entrenador: ENTRENADOR,
      asistentes: 1,
      puntuales: 1,
      tardes: 0,
      deOtroHorario: 0,
      recuperando: 1,
      faltas: 0,
    },
  ],
  porClase: [
    {
      clase: CLASE,
      entrenador: ENTRENADOR,
      sesiones: 2,
      asistentes: 4,
      puntuales: 3,
      tardes: 1,
      deOtroHorario: 1,
      recuperando: 1,
      faltas: 1,
      promedioPorSesion: '2.0',
    },
  ],
  porHora: [
    {
      diaSemana: 1,
      horaInicio: '18:00',
      fechas: 2,
      cupo: 20,
      asistentes: 4,
      promedioPorFecha: '2.0',
      porcentajeOcupacion: '10.0',
    },
  ],
  totales: {
    sesiones: 2,
    asistentes: 4,
    puntuales: 3,
    tardes: 1,
    deOtroHorario: 1,
    recuperando: 1,
    faltas: 1,
    promedioPorSesion: '2.0',
    porcentajeOcupacion: '10.0',
  },
};

async function leer(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return libro;
}

describe('R4: el documento', () => {
  it('tiene «Por clase» con su fila «Total» y «Sesiones», en palabras, sin ids ni códigos crudos', () => {
    const documento = documentoDeAsistenciaGeneral(r4, CONTEXTO);

    expect(documento.hojas.map((h) => h.nombre)).toEqual(['Por clase', 'Sesiones', 'Por hora']);
    // Sin la medida por hora (con filtros de clase, nivel o entrenador) no hay esa hoja (038b, criterio 36).
    expect(documentoDeAsistenciaGeneral({ ...r4, porHora: null }, CONTEXTO).hojas.map((h) => h.nombre)).toEqual([
      'Por clase',
      'Sesiones',
    ]);
    const porClase = documento.hojas[0]?.tablas[0];
    expect(porClase?.filas).toHaveLength(1);
    expect(porClase?.total?.[0]).toBe('Total');
    const sesiones = documento.hojas[1]?.tablas[0];
    expect(sesiones?.filas.map((fila) => fila[3])).toEqual(['Normal', 'Recuperación de cierre']);
    expect(sesiones?.filas[1]?.[2]).toBe('10:00 a 11:00');
    const texto = JSON.stringify(documento);
    expect(texto).not.toContain(CLASE.id);
    expect(texto).not.toMatch(/RECUPERACION_CIERRE|"NORMAL"/);
    expect(documento.alcance).toBeNull();
    expect(documento.periodo).toBe('Del 01/10/2026 al 11/11/2026');
  });

  it('con el alcance SUS_CLASES el encabezado dice de quién son las clases', () => {
    const documento = documentoDeAsistenciaGeneral(
      { ...r4, alcance: 'SUS_CLASES' },
      { ...CONTEXTO, usuario: ENTRENADOR },
    );

    expect(documento.alcance).toBe('Solo las clases de Mario Castro');
  });

  it('sin sesiones, las dos tablas dicen «Sin datos en el periodo» y con filas no lo dicen en ninguna parte', () => {
    const vacio = documentoDeAsistenciaGeneral(
      { ...r4, sesiones: [], porClase: [], porHora: [], totales: { ...r4.totales, sesiones: 0 } },
      CONTEXTO,
    );

    expect(vacio.hojas.flatMap((h) => h.tablas.map((t) => t.vacia))).toEqual([
      'Sin datos en el periodo',
      'Sin datos en el periodo',
      'Sin datos en el periodo',
    ]);
    expect(vacio.hojas[0]?.tablas[0]?.total).toBeNull();
    expect(JSON.stringify(documentoDeAsistenciaGeneral(r4, CONTEXTO))).not.toContain('Sin datos en el periodo');
  });

  it('los filtros van en palabras: la clase y el entrenador por su nombre y nunca su id', () => {
    const documento = documentoDeAsistenciaGeneral(
      { ...r4, filtros: { claseId: CLASE.id, nivel: 'BASICO', horaInicio: '18:00', entrenadorId: CLASE.id } },
      { ...CONTEXTO, etiquetas: { clase: 'Lunes 18:00 a 19:00 (Básico)', entrenador: 'Mario Castro' } },
    );

    expect(documento.filtros).toEqual([
      { etiqueta: 'Nivel', valor: 'Básico' },
      { etiqueta: 'Hora de inicio', valor: '18:00' },
      { etiqueta: 'Clase', valor: 'Lunes 18:00 a 19:00 (Básico)' },
      { etiqueta: 'Entrenador', valor: 'Mario Castro' },
    ]);
  });

  it('el Excel escribe los porcentajes como número con un decimal y el formato 0.0"%", el promedio con 0.0 y la fila «Total» en negrita, y el PDF los dice con su signo', async () => {
    const documento = documentoDeAsistenciaGeneral(r4, CONTEXTO);

    const libro = await leer(await generarExcelDeReporte(documento));

    const hoja = libro.getWorksheet('Por clase') as ExcelJS.Worksheet;
    const celdas: { valor: ExcelJS.CellValue; formato: string; negrita: boolean }[] = [];
    hoja.eachRow((fila) =>
      fila.eachCell((celda) => {
        if (celda.numFmt === '0.0"%"' || celda.numFmt === '0.0')
          celdas.push({ valor: celda.value, formato: celda.numFmt, negrita: celda.font?.bold === true });
      }),
    );
    // Por clase ya no tiene porcentaje en sus filas: solo el total (038b, criterio 36).
    expect(celdas).toEqual([
      { valor: 2, formato: '0.0', negrita: false },
      { valor: 2, formato: '0.0', negrita: true },
      { valor: 10, formato: '0.0"%"', negrita: true },
    ]);
    const pdf = extraerTextoPdf(await generarPdfDeReporte(documento, undefined)).texto;
    expect(pdf).toContain('10.0 %');
    expect(pdf).toContain('Recuperación de cierre');
  });
});

describe('R5: el documento', () => {
  const respuesta: RespuestaAsistenciaAlumno = {
    reporte: 'ASISTENCIA_ALUMNO',
    desde: '2026-10',
    hasta: '2026-11',
    generadoEn: '2026-11-11T15:00:00.000Z',
    alcance: 'TODO',
    filtros: null,
    alumno: { nombres: 'Ana Lucia', apellidos: 'Zapata Quiroz', nivel: 'BASICO', estado: 'ALUMNO_ACTIVO' },
    meses: [
      {
        mes: '2026-10',
        matricula: { clasesTotales: 12, clasesUsadas: 2, clasesRestantes: 10 },
        registros: [
          {
            tipo: 'FALTA',
            fecha: '2026-10-21',
            clase: { horaInicio: '18:00', horaFin: '19:00' },
          },
        ],
        totales: { asistencias: 0, puntuales: 0, tardes: 0, faltas: 1, qr: 0, manuales: 0 },
      },
      {
        mes: '2026-11',
        matricula: null,
        registros: [
          {
            tipo: 'ASISTENCIA',
            fecha: '2026-11-07',
            clase: { horaInicio: '10:00', horaFin: '11:00' },
            horaLlegada: '10:05',
            estadoLlegada: 'PUNTUAL',
            metodo: 'QR',
            registroPosterior: false,
            faltaCubierta: false,
            recuperacion: { fechaCerrada: '2026-11-03' },
          },
          {
            tipo: 'ASISTENCIA',
            fecha: '2026-11-09',
            clase: { horaInicio: '18:00', horaFin: '19:00' },
            horaLlegada: '18:30',
            estadoLlegada: 'TARDE',
            metodo: 'MANUAL',
            registroPosterior: true,
            faltaCubierta: true,
          },
        ],
        totales: { asistencias: 2, puntuales: 1, tardes: 1, faltas: 0, qr: 1, manuales: 1 },
      },
    ],
    totales: { asistencias: 2, puntuales: 1, tardes: 1, faltas: 1, qr: 1, manuales: 1 },
  };

  it('«Resumen» con el alumno y los totales por mes, y «Registros» con todos los meses, en palabras y sin el motivo del registro posterior', () => {
    const documento = documentoDeAsistenciaAlumno(respuesta, CONTEXTO);

    expect(documento.hojas.map((h) => h.nombre)).toEqual(['Resumen', 'Registros']);
    const registros = documento.hojas[1]?.tablas[0];
    expect(registros?.filas).toHaveLength(3);
    expect(registros?.filas.map((f) => [f[2], f[4], f[5]])).toEqual([
      ['Falta', null, null],
      ['Asistencia', 'Puntual', 'Código QR'],
      ['Asistencia', 'Tarde', 'Manual'],
    ]);
    expect(registros?.filas[0]?.[7]).toBe('');
    expect(registros?.filas[1]?.[7]).toBe('Recuperación de cierre (clase del 03/11/2026)');
    expect(registros?.filas[2]?.[6]).toBe('Registro posterior');
    expect(documento.periodo).toBe('De 10/2026 a 11/2026');
    expect(JSON.stringify(documento)).not.toMatch(/PUNTUAL|TARDE|"QR"|"MANUAL"/);
  });

  it('la asistencia y la falta de una clase extra lo dicen en las observaciones (045a, criterio 23)', () => {
    const conExtras: RespuestaAsistenciaAlumno = {
      ...respuesta,
      meses: respuesta.meses.map((mes) => ({
        ...mes,
        registros: mes.registros.map((registro) => ({ ...registro, claseExtra: true as const })),
      })),
    };

    const filas = documentoDeAsistenciaAlumno(conExtras, CONTEXTO).hojas[1]?.tablas[0]?.filas;

    expect(filas?.[0]?.[7]).toBe('Clase extra');
    expect(filas?.[2]?.[7]).toBe('Clase extra; Cubrió una falta');
  });
});

describe('R7: el documento', () => {
  const respuesta: RespuestaMensualidades = {
    reporte: 'MENSUALIDADES',
    desde: '2026-11',
    hasta: '2026-11',
    generadoEn: '2026-11-27T15:00:00.000Z',
    alcance: 'TODO',
    filtros: { estado: 'POR_VENCER' },
    alumnos: [
      {
        alumnoId: '00000000-0000-4000-8000-000000000001',
        nombres: 'Ana',
        apellidos: 'Zapata',
        nivel: 'BASICO',
        estado: 'POR_VENCER',
        mesPagado: true,
        mensualidad: {
          mes: '2026-11',
          plan: { nombre: 'Plan 3 por semana' },
          clases: [{ diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' }],
          clasesUsadas: 3,
          clasesTotales: 12,
        },
        siguiente: { mes: '2026-12', estado: 'EN_VERIFICACION' },
      },
    ],
    totales: { AL_DIA: 0, POR_VENCER: 1, VENCIDO: 0, PENDIENTE_VERIFICACION: 0, conMesPagado: 1 },
  };

  it('«Alumnos» con el estado en palabras y «Totales» con las cantidades; nunca el alumnoId', () => {
    const documento = documentoDeMensualidades(respuesta, CONTEXTO);

    expect(documento.hojas.map((h) => h.nombre)).toEqual(['Alumnos', 'Totales']);
    const fila = documento.hojas[0]?.tablas[0]?.filas[0];
    expect(fila?.slice(0, 5)).toEqual(['Zapata', 'Ana', 'Básico', 'Por vencer', 'Sí']);
    expect(fila?.[7]).toBe('Lunes 18:00 a 19:00');
    expect(fila?.[10]).toBe('Diciembre de 2026: En verificación');
    expect(documento.hojas[1]?.tablas[0]?.filas.map((f) => f[1])).toEqual([0, 1, 0, 0, 1]);
    expect(documento.filtros).toEqual([{ etiqueta: 'Estado', valor: 'Por vencer' }]);
    expect(documento.periodo).toBe('Noviembre de 2026');
    expect(JSON.stringify(documento)).not.toContain('00000000-0000-4000');
  });
});
