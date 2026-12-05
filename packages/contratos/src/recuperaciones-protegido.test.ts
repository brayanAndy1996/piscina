// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 38 (prueba obligatoria): en `cierres.ts`: `asignarRecuperacionSchema` (`{ fecha, horaInicio, motivo? }`), `recuperacionSchema` (`{ fecha, horaInicio, horaFin, asignadaEn, actualizadaEn }`), `misCierresSchema` (`{ hoy, cierres }` del criterio 36) y `cierresDelEntrenadorSchema` (`{ hoy, cierres }` del criterio 37); `recuperacion` y `clasesSinRecuperacion` en el detalle y la lista; en `asistencia.ts`, `recuperacion?` en `resultadoAsistenciaSchema` (`{ fecha,
// horaInicio, horaFin, fechaCerrada }`) y en los registros de `asistenciaDelMesSchema` (`{ fechaCerrada }`). Todos estrictos.
// Lecturas estrictas elegidas: (1) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos; (2) aquí solo se fija la forma pública que dicen la spec y el plan: qué horas acepta la API (en punto, de 08:00 a 19:00) lo prueba la API, salvo que `horaInicio` con minutos no es una hora de la recuperación; (3) las horas de la respuesta son `HH:MM`, las
// fechas `AAAA-MM-DD` y los instantes ISO; (4) la forma de cada clase de `cierresDelEntrenadorSchema` no está en la especificación: de ese esquema solo se fija que existe, que es estricto, que acepta `{ hoy, cierres: [] }` y que rechaza lo que no es un objeto con esas dos claves; (5) la forma de `recuperacion` y `clasesSinRecuperacion` en `detalleCierreSchema` y `respuestaCierresSchema` se fija con la de `recuperacionSchema` y un entero no
// negativo, y NO se exige que falten a los objetos que las 017a ya tenían (el esquema puede dejarlas opcionales); (6) `recuperacion` en `resultadoAsistenciaSchema` y en los registros del mes es opcional (sin recuperación, la clave no aparece).

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; data?: unknown };
}

function exportado<T>(nombre: string): T {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 017b: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as T;
}

const esquema = (nombre: string): Esquema => exportado<Esquema>(nombre);
const vale = (nombre: string, valor: unknown): boolean => esquema(nombre).safeParse(valor).success;

const ID = '0a3f2c9e-5b7d-4e21-9a6f-1d2c3b4a5f60';

const sin = (objeto: Record<string, unknown>, ...claves: string[]): Record<string, unknown> => {
  const copia = { ...objeto };
  for (const clave of claves) delete copia[clave];
  return copia;
};

const recuperacion = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
  fecha: '2026-12-12',
  horaInicio: '19:00',
  horaFin: '20:00',
  asignadaEn: '2026-11-10T15:00:00.000Z',
  actualizadaEn: '2026-11-10T15:00:00.000Z',
  ...sobre,
});

describe('asignarRecuperacionSchema (criterios 26 y 38)', () => {
  const cuerpo = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    fecha: '2026-12-12',
    horaInicio: '19:00',
    ...sobre,
  });

  it('acepta la fecha y la hora, con motivo o sin él', () => {
    expect(vale('asignarRecuperacionSchema', cuerpo())).toBe(true);
    expect(vale('asignarRecuperacionSchema', cuerpo({ motivo: 'Se cambia por el torneo' }))).toBe(true);
    expect(vale('asignarRecuperacionSchema', cuerpo({ horaInicio: '08:00' }))).toBe(true);
    expect(vale('asignarRecuperacionSchema', cuerpo({ motivo: 'abc' }))).toBe(true);
    expect(vale('asignarRecuperacionSchema', cuerpo({ motivo: 'm'.repeat(200) }))).toBe(true);
  });

  it.each([
    ['sin fecha', sin(cuerpo(), 'fecha')],
    ['sin horaInicio', sin(cuerpo(), 'horaInicio')],
    ['con la fecha en otro formato', cuerpo({ fecha: '12/12/2026' })],
    ['con una fecha que no existe', cuerpo({ fecha: '2026-02-30' })],
    ['con la fecha como número', cuerpo({ fecha: 20261212 })],
    ['con una hora con minutos (19:30)', cuerpo({ horaInicio: '19:30' })],
    ['con una hora con segundos', cuerpo({ horaInicio: '19:00:00' })],
    ['con una hora que no es hora', cuerpo({ horaInicio: '25:00' })],
    ['con un motivo de dos caracteres', cuerpo({ motivo: 'ab' })],
    ['con un motivo de 201 caracteres', cuerpo({ motivo: 'm'.repeat(201) })],
    ['con un motivo de espacios invisibles', cuerpo({ motivo: '⠀⠀⠀⠀' })],
    ['con un motivo que no es texto', cuerpo({ motivo: 7 })],
    ['con horaFin', cuerpo({ horaFin: '20:00' })],
    ['con la academia', cuerpo({ academiaId: ID })],
    ['con el actor', cuerpo({ usuarioId: ID })],
  ])('rechaza el cuerpo %s', (_nombre, valor) => {
    expect(vale('asignarRecuperacionSchema', valor)).toBe(false);
  });
});

describe('recuperacionSchema (criterios 26 y 38)', () => {
  it('acepta la recuperación con sus cinco campos', () => {
    expect(vale('recuperacionSchema', recuperacion())).toBe(true);
  });

  it.each([
    ['sin fecha', sin(recuperacion(), 'fecha')],
    ['sin horaInicio', sin(recuperacion(), 'horaInicio')],
    ['sin horaFin', sin(recuperacion(), 'horaFin')],
    ['sin asignadaEn', sin(recuperacion(), 'asignadaEn')],
    ['sin actualizadaEn', sin(recuperacion(), 'actualizadaEn')],
    ['con la fecha en otro formato', recuperacion({ fecha: '12/12/2026' })],
    ['con una hora mal escrita', recuperacion({ horaInicio: '7:00' })],
    ['con un instante que no es ISO', recuperacion({ asignadaEn: 'ayer' })],
    ['con un id', recuperacion({ id: ID })],
    ['con el actor', recuperacion({ asignadaPor: ID })],
    ['con el motivo', recuperacion({ motivo: 'Se cambió' })],
  ])('rechaza la recuperación %s', (_nombre, valor) => {
    expect(vale('recuperacionSchema', valor)).toBe(false);
  });
});

describe('misCierresSchema (criterios 36 y 38)', () => {
  const clase = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    diaSemana: 1,
    horaInicio: '19:00',
    horaFin: '20:00',
    nivel: 'BASICO',
    ...sobre,
  });
  const elemento = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    fecha: '2026-12-07',
    todoElDia: false,
    horaInicio: '19:00',
    horaFin: '20:00',
    motivo: 'FERIADO',
    detalle: null,
    clase: clase(),
    recuperacion: { fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00' },
    ...sobre,
  });
  const respuesta = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    hoy: '2026-12-05',
    cierres: [elemento()],
    ...sobre,
  });

  it('acepta una lista con la recuperación, sin ella, de todo el día y vacía', () => {
    expect(vale('misCierresSchema', respuesta())).toBe(true);
    expect(vale('misCierresSchema', respuesta({ cierres: [elemento({ recuperacion: null })] }))).toBe(true);
    expect(
      vale(
        'misCierresSchema',
        respuesta({
          cierres: [elemento({ todoElDia: true, horaInicio: null, horaFin: null, detalle: 'Feriado local' })],
        }),
      ),
    ).toBe(true);
    expect(vale('misCierresSchema', respuesta({ cierres: [] }))).toBe(true);
  });

  it.each([
    ['sin hoy', sin(respuesta(), 'hoy')],
    ['sin cierres', sin(respuesta(), 'cierres')],
    ['con un campo de más', respuesta({ alumnoId: ID })],
    ['con un elemento con un id', respuesta({ cierres: [elemento({ id: ID })] })],
    ['con un elemento sin recuperacion', respuesta({ cierres: [sin(elemento(), 'recuperacion')] })],
    ['con un elemento sin clase', respuesta({ cierres: [sin(elemento(), 'clase')] })],
    ['con un elemento con un campo de más', respuesta({ cierres: [elemento({ estado: 'VIGENTE' })] })],
    ['con una clase con un id', respuesta({ cierres: [elemento({ clase: clase({ id: ID }) })] })],
    ['con una clase con el entrenador', respuesta({ cierres: [elemento({ clase: clase({ entrenador: 'Mario' }) })] })],
    [
      'con una recuperación con un id',
      respuesta({
        cierres: [elemento({ recuperacion: { fecha: '2026-12-12', horaInicio: '19:00', horaFin: '20:00', id: ID } })],
      }),
    ],
    ['con una recuperación incompleta', respuesta({ cierres: [elemento({ recuperacion: { fecha: '2026-12-12' } })] })],
    ['con un motivo que no existe', respuesta({ cierres: [elemento({ motivo: 'LLUVIA' })] })],
    ['con un día de la semana fuera de 1 a 7', respuesta({ cierres: [elemento({ clase: clase({ diaSemana: 8 }) })] })],
    ['con un nivel que no existe', respuesta({ cierres: [elemento({ clase: clase({ nivel: 'EXPERTO' }) })] })],
    ['con hoy en otro formato', respuesta({ hoy: '05/12/2026' })],
  ])('rechaza la respuesta %s', (_nombre, valor) => {
    expect(vale('misCierresSchema', valor)).toBe(false);
  });
});

describe('cierresDelEntrenadorSchema (criterios 37 y 38)', () => {
  it('existe, acepta { hoy, cierres: [] } y es estricto', () => {
    expect(vale('cierresDelEntrenadorSchema', { hoy: '2026-12-09', cierres: [] })).toBe(true);
    expect(vale('cierresDelEntrenadorSchema', { hoy: '2026-12-09', cierres: [], entrenadorId: ID })).toBe(false);
  });

  it.each([
    ['null', null],
    ['un objeto vacío', {}],
    ['sin hoy', { cierres: [] }],
    ['sin cierres', { hoy: '2026-12-09' }],
    ['con hoy en otro formato', { hoy: '9/12/2026', cierres: [] }],
    ['con cierres que no es una lista', { hoy: '2026-12-09', cierres: {} }],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('cierresDelEntrenadorSchema', valor)).toBe(false);
  });
});

describe('la lista y el detalle de los cierres con recuperaciones (criterios 11, 12 y 38)', () => {
  const cierre = {
    id: ID,
    fecha: '2026-12-07',
    todoElDia: false,
    horaInicio: '19:00',
    horaFin: '20:00',
    motivo: 'FERIADO',
    detalle: null,
    estado: 'VIGENTE',
    registradoEn: '2026-11-10T15:00:00.000Z',
    anulacion: null,
  };
  const lista = (elemento: Record<string, unknown>): Record<string, unknown> => ({
    desde: '2026-12-01',
    hasta: '2027-03-11',
    cierres: [elemento],
    hayMas: false,
  });
  const clase = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: ID,
    nivel: 'BASICO',
    diaSemana: 1,
    horaInicio: '19:00',
    horaFin: '20:00',
    entrenador: { nombres: 'Mario', apellidos: 'Castro' },
    alumnos: [{ id: randomUUID(), nombres: 'Valeria', apellidos: 'Mendoza Salas', pagoPendiente: false }],
    ...sobre,
  });
  const detalle = (claseAfectada: Record<string, unknown>): Record<string, unknown> => ({
    cierre,
    clases: [claseAfectada],
    clasesParticulares: [],
  });

  it('la lista acepta clasesSinRecuperacion como entero no negativo y lo rechaza negativo, fraccionario o texto', () => {
    expect(vale('respuestaCierresSchema', lista({ ...cierre, clasesAfectadas: 2, clasesSinRecuperacion: 1 }))).toBe(
      true,
    );
    expect(vale('respuestaCierresSchema', lista({ ...cierre, clasesAfectadas: 0, clasesSinRecuperacion: 0 }))).toBe(
      true,
    );
    for (const malo of [-1, 1.5, '1', null]) {
      expect(
        vale('respuestaCierresSchema', lista({ ...cierre, clasesAfectadas: 2, clasesSinRecuperacion: malo })),
        String(malo),
      ).toBe(false);
    }
  });

  it('el detalle acepta la clase con su recuperación o con null, y rechaza una recuperación con campos de más o incompleta', () => {
    expect(vale('detalleCierreSchema', detalle(clase({ recuperacion: recuperacion() })))).toBe(true);
    expect(vale('detalleCierreSchema', detalle(clase({ recuperacion: null })))).toBe(true);
    for (const mala of [
      recuperacion({ id: ID }),
      recuperacion({ asignadaPor: ID }),
      sin(recuperacion(), 'horaFin'),
      sin(recuperacion(), 'fecha'),
      'por definir',
      7,
    ]) {
      expect(vale('detalleCierreSchema', detalle(clase({ recuperacion: mala }))), JSON.stringify(mala)).toBe(false);
    }
  });
});

describe('la asistencia de una recuperación (criterios 29, 34 y 38)', () => {
  const alumno = { id: randomUUID(), nombres: 'Valeria', apellidos: 'Mendoza Salas', nivel: 'BASICO', foto: null };
  const resultado = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    asistencia: {
      id: randomUUID(),
      fecha: '2026-12-12',
      horaLlegada: '19:05',
      llegadaEn: '2026-12-13T00:05:00.000Z',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
    },
    alumno,
    clase: { id: randomUUID(), nivel: 'BASICO', diaSemana: 1, horaInicio: '19:00', horaFin: '20:00' },
    clases: { usadas: 1, totales: 12, restantes: 11 },
    repetida: false,
    ...sobre,
  });
  const delResultado = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    fecha: '2026-12-12',
    horaInicio: '19:00',
    horaFin: '20:00',
    fechaCerrada: '2026-12-07',
    ...sobre,
  });

  it('resultadoAsistenciaSchema acepta la clave recuperacion y sigue aceptando el resultado sin ella', () => {
    expect(vale('resultadoAsistenciaSchema', resultado())).toBe(true);
    expect(vale('resultadoAsistenciaSchema', resultado({ recuperacion: delResultado() }))).toBe(true);
  });

  it.each([
    ['con un campo de más', delResultado({ clase: 'x' })],
    ['sin fechaCerrada', sin(delResultado(), 'fechaCerrada')],
    ['sin fecha', sin(delResultado(), 'fecha')],
    ['sin horaInicio', sin(delResultado(), 'horaInicio')],
    ['sin horaFin', sin(delResultado(), 'horaFin')],
    ['con la fecha en otro formato', delResultado({ fechaCerrada: '7/12/2026' })],
    ['nula', null],
    ['como texto', 'recuperación'],
  ])('resultadoAsistenciaSchema rechaza una recuperacion %s', (_nombre, valor) => {
    expect(vale('resultadoAsistenciaSchema', resultado({ recuperacion: valor }))).toBe(false);
  });

  const clase = { horaInicio: '10:00', horaFin: '11:00' };
  const consulta = (registros: unknown[]): Record<string, unknown> => ({
    mes: '2026-12',
    matricula: { clasesTotales: 12, clasesUsadas: 1, clasesRestantes: 11 },
    registros,
  });
  const asistencia = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    tipo: 'ASISTENCIA',
    fecha: '2026-12-12',
    clase,
    horaLlegada: '10:05',
    estadoLlegada: 'PUNTUAL',
    metodo: 'QR',
    registroPosterior: false,
    faltaCubierta: false,
    ...sobre,
  });
  const falta = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    tipo: 'FALTA',
    fecha: '2026-12-12',
    clase,
    ...sobre,
  });

  it('asistenciaDelMesSchema acepta recuperacion { fechaCerrada } en la asistencia y en la falta, y sigue aceptando los registros sin ella', () => {
    expect(vale('asistenciaDelMesSchema', consulta([asistencia(), falta()]))).toBe(true);
    expect(
      vale(
        'asistenciaDelMesSchema',
        consulta([
          asistencia({ recuperacion: { fechaCerrada: '2026-12-07' } }),
          falta({ recuperacion: { fechaCerrada: '2026-12-07' } }),
        ]),
      ),
    ).toBe(true);
  });

  it.each([
    ['vacía', {}],
    ['con un campo de más', { fechaCerrada: '2026-12-07', fecha: '2026-12-12' }],
    ['con la fecha en otro formato', { fechaCerrada: '7/12/2026' }],
    ['nula', null],
  ])('asistenciaDelMesSchema rechaza una recuperacion %s, en la asistencia y en la falta', (_nombre, valor) => {
    expect(vale('asistenciaDelMesSchema', consulta([asistencia({ recuperacion: valor })]))).toBe(false);
    expect(vale('asistenciaDelMesSchema', consulta([falta({ recuperacion: valor })]))).toBe(false);
  });
});
