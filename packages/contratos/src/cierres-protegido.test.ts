// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 10; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): el detalle del cierre suma `horariosSinClase`. No se quitó ni se cambió nada más.
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 19 (prueba obligatoria): `packages/contratos/src/cierres.ts` (reexportado en el índice): `MOTIVOS_CIERRE`, `ESTADOS_CIERRE`, `registrarCierreSchema`, `anularCierreSchema`, `cierreSchema` (`id`, `fecha`, `todoElDia`, `horaInicio`, `horaFin`, `motivo`, `detalle`, `estado`, `registradoEn`, `anulacion` —`{ en, motivo }` o `null`—), `respuestaCierresSchema` y
// `detalleCierreSchema`. Todos estrictos. Criterio 7: `registrarCierreSchema` es estricto con `claveIdempotencia`, `fecha` `AAAA-MM-DD`, `todoElDia` booleano, `horaInicio` y `horaFin` `HH:MM` —obligatorias sin `todoElDia`, prohibidas con él—, `motivo`, `detalle` opcional de 3 a 200 caracteres visibles, obligatorio con `OTRO`. Criterio 9: `anularCierreSchema` es `{ motivo }` de 3 a 200 caracteres visibles.
// Lecturas estrictas elegidas: (1) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos; (2) aquí solo se fija la forma pública que dicen la spec y el plan: lo que el esquema decide sobre el rango de las horas (08:00 a 20:00 en punto) lo prueba la API (criterio 7 en `registrar.test.ts`), no este archivo; (3) `clasesAfectadas` es un entero no negativo;
// (4) las horas de la respuesta son `HH:MM`; (5) de la clase afectada del detalle solo se fija lo que dice el criterio 12 (la clave `recuperacion` de la 017b no se prueba aquí); (6) `clasesParticulares` se prueba vacía (la spec no fija las claves de la persona y del entrenador).

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; data?: unknown };
}

function exportado<T>(nombre: string): T {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 017a: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as T;
}

const esquema = (nombre: string): Esquema => exportado<Esquema>(nombre);
const vale = (nombre: string, valor: unknown): boolean => esquema(nombre).safeParse(valor).success;

const CLAVE = '6f1c1c0e-8e1a-4f55-9c52-2a4c8d0f7b11';
const ID = '0a3f2c9e-5b7d-4e21-9a6f-1d2c3b4a5f60';

const franja = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
  claveIdempotencia: CLAVE,
  fecha: '2026-12-07',
  todoElDia: false,
  horaInicio: '10:00',
  horaFin: '11:00',
  motivo: 'FERIADO',
  ...sobre,
});

const sin = (objeto: Record<string, unknown>, ...claves: string[]): Record<string, unknown> => {
  const copia = { ...objeto };
  for (const clave of claves) delete copia[clave];
  return copia;
};

const todoElDia = (sobre: Record<string, unknown> = {}): Record<string, unknown> =>
  sin(franja({ todoElDia: true, ...sobre }), 'horaInicio', 'horaFin');

const cierre = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: ID,
  fecha: '2026-12-07',
  todoElDia: false,
  horaInicio: '10:00',
  horaFin: '11:00',
  motivo: 'FERIADO',
  detalle: null,
  estado: 'VIGENTE',
  registradoEn: '2026-11-10T15:00:00.000Z',
  anulacion: null,
  ...sobre,
});

const claseAfectada = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: ID,
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  entrenador: { nombres: 'Mario', apellidos: 'Castro' },
  alumnos: [{ id: CLAVE, nombres: 'Valeria', apellidos: 'Mendoza Salas', pagoPendiente: false }],
  ...sobre,
});

describe('las constantes de los cierres (criterio 19)', () => {
  it('MOTIVOS_CIERRE y ESTADOS_CIERRE son los de los tipos de la base', () => {
    expect([...exportado<readonly string[]>('MOTIVOS_CIERRE')].sort()).toEqual(['FERIADO', 'MANTENIMIENTO', 'OTRO']);
    expect([...exportado<readonly string[]>('ESTADOS_CIERRE')].sort()).toEqual(['ANULADO', 'VIGENTE']);
  });
});

describe('registrarCierreSchema (criterios 7 y 19)', () => {
  it.each([
    ['una franja', franja()],
    ['una franja con detalle', franja({ detalle: 'Cambio del filtro', motivo: 'MANTENIMIENTO' })],
    ['todo el día', todoElDia()],
    ['todo el día con detalle', todoElDia({ detalle: 'Feriado nacional' })],
    ['con OTRO y detalle', franja({ motivo: 'OTRO', detalle: 'Evento de la liga' })],
    ['con detalle de 3 caracteres', franja({ detalle: 'abc' })],
    ['con detalle de 200 caracteres', franja({ detalle: 'x'.repeat(200) })],
  ])('acepta %s', (_nombre, cuerpo) => {
    expect(vale('registrarCierreSchema', cuerpo)).toBe(true);
  });

  it.each([
    ['sin la clave de idempotencia', sin(franja(), 'claveIdempotencia')],
    ['con una clave que no es un identificador', franja({ claveIdempotencia: 'no-es-uuid' })],
    ['sin fecha', sin(franja(), 'fecha')],
    ['con la fecha en otro formato', franja({ fecha: '07/12/2026' })],
    ['con una fecha que no existe', franja({ fecha: '2026-02-30' })],
    ['con la fecha vacía', franja({ fecha: '' })],
    ['sin todoElDia', sin(franja(), 'todoElDia')],
    ['con todoElDia como texto', franja({ todoElDia: 'false' })],
    ['una franja sin horaInicio', sin(franja(), 'horaInicio')],
    ['una franja sin horaFin', sin(franja(), 'horaFin')],
    ['una franja con horas nulas', franja({ horaInicio: null, horaFin: null })],
    ['todo el día con horaInicio', { ...todoElDia(), horaInicio: '10:00' }],
    ['todo el día con horaFin', { ...todoElDia(), horaFin: '11:00' }],
    ['con una hora que no es HH:MM', franja({ horaInicio: '10' })],
    ['con una hora con segundos', franja({ horaInicio: '10:00:00' })],
    ['con una hora imposible', franja({ horaFin: '25:00' })],
    ['sin motivo', sin(franja(), 'motivo')],
    ['con un motivo que no existe', franja({ motivo: 'VACACIONES' })],
    ['con el motivo en minúsculas', franja({ motivo: 'feriado' })],
    ['con OTRO y sin detalle', franja({ motivo: 'OTRO' })],
    ['con OTRO y detalle nulo', franja({ motivo: 'OTRO', detalle: null })],
    ['con OTRO y detalle de solo espacios', franja({ motivo: 'OTRO', detalle: '     ' })],
    ['con detalle de 2 caracteres', franja({ detalle: 'ab' })],
    ['con detalle de 2 caracteres entre espacios', franja({ detalle: '   ab   ' })],
    ['con detalle de 201 caracteres', franja({ detalle: 'x'.repeat(201) })],
    ['con detalle que no es texto', franja({ detalle: 12345 })],
    ['con un campo de más', franja({ estado: 'VIGENTE' })],
    ['con otro campo de más', franja({ academiaId: ID })],
  ])('rechaza %s', (_nombre, cuerpo) => {
    expect(vale('registrarCierreSchema', cuerpo)).toBe(false);
  });
});

describe('anularCierreSchema (criterios 9 y 19)', () => {
  it.each([
    ['un motivo de 3 caracteres', { motivo: 'abc' }],
    ['un motivo de 200 caracteres', { motivo: 'x'.repeat(200) }],
    ['un motivo con espacios en los extremos', { motivo: '  Se canceló el mantenimiento  ' }],
  ])('acepta %s', (_nombre, cuerpo) => {
    expect(vale('anularCierreSchema', cuerpo)).toBe(true);
  });

  it.each([
    ['sin motivo', {}],
    ['un motivo vacío', { motivo: '' }],
    ['un motivo de solo espacios', { motivo: '     ' }],
    ['un motivo de 2 caracteres', { motivo: 'ab' }],
    ['un motivo de 201 caracteres', { motivo: 'x'.repeat(201) }],
    ['un motivo que no es texto', { motivo: 12345 }],
    ['un campo de más', { motivo: 'Se canceló', estado: 'ANULADO' }],
  ])('rechaza %s', (_nombre, cuerpo) => {
    expect(vale('anularCierreSchema', cuerpo)).toBe(false);
  });
});

describe('cierreSchema (criterio 19)', () => {
  it.each([
    ['una franja vigente', cierre()],
    ['un cierre de todo el día', cierre({ todoElDia: true, horaInicio: null, horaFin: null })],
    ['con detalle', cierre({ detalle: 'Cambio del filtro', motivo: 'MANTENIMIENTO' })],
    [
      'un cierre anulado con su anulación { en, motivo }',
      cierre({ estado: 'ANULADO', anulacion: { en: '2026-11-11T15:00:00.000Z', motivo: 'Se canceló' } }),
    ],
  ])('acepta %s', (_nombre, valor) => {
    expect(vale('cierreSchema', valor)).toBe(true);
  });

  const rechazados: [string, Record<string, unknown>][] = [
    ...[
      'id',
      'fecha',
      'todoElDia',
      'horaInicio',
      'horaFin',
      'motivo',
      'detalle',
      'estado',
      'registradoEn',
      'anulacion',
    ].map((clave): [string, Record<string, unknown>] => [`sin ${clave}`, sin(cierre(), clave)]),
    ['con un estado que no existe', cierre({ estado: 'PENDIENTE' })],
    ['con un motivo que no existe', cierre({ motivo: 'VACACIONES' })],
    ['con un id que no es un identificador', cierre({ id: 'uno' })],
    ['con la fecha en otro formato', cierre({ fecha: '07/12/2026' })],
    ['con una anulación incompleta', cierre({ anulacion: { en: '2026-11-11T15:00:00.000Z' } })],
    [
      'con una anulación con un campo de más',
      cierre({ anulacion: { en: '2026-11-11T15:00:00.000Z', motivo: 'Se canceló', por: ID } }),
    ],
    ['con un campo de más', cierre({ registradoPor: ID })],
  ];
  it.each(rechazados)('rechaza %s', (_nombre, valor) => {
    expect(vale('cierreSchema', valor)).toBe(false);
  });
});

describe('respuestaCierresSchema (criterio 19)', () => {
  const lista = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    desde: '2026-11-01',
    hasta: '2027-02-11',
    cierres: [{ ...cierre(), clasesAfectadas: 2 }],
    hayMas: false,
    ...sobre,
  });

  it.each([
    ['una lista con un cierre', lista()],
    ['una lista vacía', lista({ cierres: [] })],
    ['una lista con más resultados', lista({ hayMas: true })],
  ])('acepta %s', (_nombre, valor) => {
    expect(vale('respuestaCierresSchema', valor)).toBe(true);
  });

  it.each([
    ['sin desde', sin(lista(), 'desde')],
    ['sin hasta', sin(lista(), 'hasta')],
    ['sin cierres', sin(lista(), 'cierres')],
    ['sin hayMas', sin(lista(), 'hayMas')],
    ['con un cierre sin clasesAfectadas', lista({ cierres: [cierre()] })],
    ['con clasesAfectadas negativas', lista({ cierres: [{ ...cierre(), clasesAfectadas: -1 }] })],
    ['con una fecha en otro formato', lista({ desde: '01/11/2026' })],
    ['con un campo de más', lista({ total: 1 })],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('respuestaCierresSchema', valor)).toBe(false);
  });
});

describe('detalleCierreSchema (criterios 12 y 19)', () => {
  const detalle = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    cierre: cierre(),
    clases: [claseAfectada()],
    clasesParticulares: [],
    horariosSinClase: [],
    ...sobre,
  });

  it.each([
    ['un detalle con una clase y su alumno', detalle()],
    ['un detalle sin clases', detalle({ clases: [] })],
    ['una clase sin alumnos', detalle({ clases: [claseAfectada({ alumnos: [] })] })],
    [
      'un alumno con el pago pendiente',
      detalle({
        clases: [
          claseAfectada({ alumnos: [{ id: CLAVE, nombres: 'Rita', apellidos: 'Quispe', pagoPendiente: true }] }),
        ],
      }),
    ],
    [
      'un cierre anulado con las listas vacías',
      detalle({
        cierre: cierre({ estado: 'ANULADO', anulacion: { en: '2026-11-11T15:00:00.000Z', motivo: 'Se canceló' } }),
        clases: [],
      }),
    ],
  ])('acepta %s', (_nombre, valor) => {
    expect(vale('detalleCierreSchema', valor)).toBe(true);
  });

  it.each([
    ['sin cierre', sin(detalle(), 'cierre')],
    ['sin clases', sin(detalle(), 'clases')],
    ['sin clasesParticulares', sin(detalle(), 'clasesParticulares')],
    ['con una clase sin entrenador', detalle({ clases: [sin(claseAfectada(), 'entrenador')] })],
    [
      'con un entrenador con el DNI',
      detalle({ clases: [claseAfectada({ entrenador: { nombres: 'Mario', apellidos: 'Castro', dni: '12345678' } })] }),
    ],
    [
      'con un alumno con el DNI',
      detalle({
        clases: [
          claseAfectada({
            alumnos: [{ id: CLAVE, nombres: 'Valeria', apellidos: 'Mendoza', pagoPendiente: false, dni: '12345678' }],
          }),
        ],
      }),
    ],
    [
      'con un alumno sin pagoPendiente',
      detalle({ clases: [claseAfectada({ alumnos: [{ id: CLAVE, nombres: 'Valeria', apellidos: 'Mendoza' }] })] }),
    ],
    ['con una clase con un campo de más', detalle({ clases: [claseAfectada({ aforo: 20 })] })],
    ['con un campo de más', detalle({ aviso: 'x' })],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('detalleCierreSchema', valor)).toBe(false);
  });
});
