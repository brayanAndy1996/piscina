// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterio 14 (prueba obligatoria): `packages/contratos/src/recuperables.ts` (reexportado en el índice): `ESTADOS_CLASE_RECUPERABLE`, `ESTADOS_VISIBLES_RECUPERABLE`, `habilitarRecuperablesSchema`, `anularRecuperablesSchema`, `claseRecuperableSchema`, `recuperablesDelAlumnoSchema` y `misRecuperablesSchema`; en `asistencia.ts`, `recuperables?` en `resultadoAsistenciaSchema` y `rechazoAsistenciaSchema`; en `permisos.ts`, las dos filas (esas dos filas las prueba `permisos.test.ts`, actualizada por la A2). Todos estrictos.
// Lecturas estrictas elegidas: (1) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos; (2) `ESTADOS_CLASE_RECUPERABLE` es exactamente `VIGENTE` y `ANULADA` (en ese orden, el del tipo de la base) y `ESTADOS_VISIBLES_RECUPERABLE` tiene los cuatro (`VIGENTE`, `AGOTADA`, `VENCIDA` y `ANULADA`), sin importar el orden; (3) las fechas son `AAAA-MM-DD`, los meses `AAAA-MM` (`mesSchema` de la 005), las horas `HH:MM` y los instantes, ISO; (4) `habilitarRecuperablesSchema` lleva `cantidad` entero de 1 a 50, `fechaLimite`, `motivo` de 3 a 200 caracteres
// visibles y `claveIdempotencia` UUID; `anularRecuperablesSchema`, solo `motivo`; (5) en la respuesta, `anulacion` es `{ en, motivo }` o `null` y `autorizadoPor` es `{ nombres, apellidos }`; (6) `mesAnterior` de la ficha es `{ mes, clasesTotales, clasesUsadas, noUsadas, estado, habilitable }` o `null`; (7) `misRecuperablesSchema` no lleva `id`, `autorizadoEn`, `autorizadoPor` ni `anulacion` (y los rechaza como claves de más); (8) `recuperables` en el resultado y en el rechazo del marcado es opcional y `{ disponibles, vencenEl }` estricto (disponibles entero no negativo).

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; data?: unknown };
}

function exportado<T>(nombre: string): T {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 018a: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as T;
}

const esquema = (nombre: string): Esquema => exportado<Esquema>(nombre);
const vale = (nombre: string, valor: unknown): boolean => esquema(nombre).safeParse(valor).success;

const sin = (objeto: Record<string, unknown>, ...claves: string[]): Record<string, unknown> => {
  const copia = { ...objeto };
  for (const clave of claves) delete copia[clave];
  return copia;
};

describe('las constantes de estados (criterio 14)', () => {
  it('ESTADOS_CLASE_RECUPERABLE es VIGENTE y ANULADA', () => {
    expect([...exportado<readonly string[]>('ESTADOS_CLASE_RECUPERABLE')]).toEqual(['VIGENTE', 'ANULADA']);
  });

  it('ESTADOS_VISIBLES_RECUPERABLE tiene los cuatro estados visibles', () => {
    expect([...exportado<readonly string[]>('ESTADOS_VISIBLES_RECUPERABLE')].sort()).toEqual([
      'AGOTADA',
      'ANULADA',
      'VENCIDA',
      'VIGENTE',
    ]);
  });
});

describe('habilitarRecuperablesSchema (criterios 5 y 14)', () => {
  const cuerpo = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    cantidad: 2,
    fechaLimite: '2026-12-31',
    motivo: 'Enfermedad certificada por el médico',
    claveIdempotencia: randomUUID(),
    ...sobre,
  });

  it('acepta el cuerpo completo, con los bordes de la cantidad (1 y 50) y del motivo (3 y 200 caracteres)', () => {
    expect(vale('habilitarRecuperablesSchema', cuerpo())).toBe(true);
    expect(vale('habilitarRecuperablesSchema', cuerpo({ cantidad: 1 }))).toBe(true);
    expect(vale('habilitarRecuperablesSchema', cuerpo({ cantidad: 50 }))).toBe(true);
    expect(vale('habilitarRecuperablesSchema', cuerpo({ motivo: 'abc' }))).toBe(true);
    expect(vale('habilitarRecuperablesSchema', cuerpo({ motivo: 'm'.repeat(200) }))).toBe(true);
    expect(vale('habilitarRecuperablesSchema', cuerpo({ fechaLimite: '2027-01-31' }))).toBe(true);
  });

  it.each([
    ['sin cantidad', sin(cuerpo(), 'cantidad')],
    ['sin fecha límite', sin(cuerpo(), 'fechaLimite')],
    ['sin motivo', sin(cuerpo(), 'motivo')],
    ['sin clave', sin(cuerpo(), 'claveIdempotencia')],
    ['cantidad 0', cuerpo({ cantidad: 0 })],
    ['cantidad 51', cuerpo({ cantidad: 51 })],
    ['cantidad negativa', cuerpo({ cantidad: -1 })],
    ['cantidad decimal', cuerpo({ cantidad: 1.5 })],
    ['cantidad como texto', cuerpo({ cantidad: '2' })],
    ['cantidad nula', cuerpo({ cantidad: null })],
    ['fecha límite con otro formato', cuerpo({ fechaLimite: '31/12/2026' })],
    ['fecha límite imposible', cuerpo({ fechaLimite: '2026-02-30' })],
    ['fecha límite con hora', cuerpo({ fechaLimite: '2026-12-31T10:00:00Z' })],
    ['motivo de 2 caracteres', cuerpo({ motivo: 'ab' })],
    ['motivo de 201 caracteres', cuerpo({ motivo: 'm'.repeat(201) })],
    ['motivo de solo espacios', cuerpo({ motivo: '      ' })],
    ['motivo numérico', cuerpo({ motivo: 123 })],
    ['clave que no es UUID', cuerpo({ claveIdempotencia: 'abc' })],
    ['un campo de más (academiaId)', cuerpo({ academiaId: randomUUID() })],
    ['un campo de más (estado)', cuerpo({ estado: 'VIGENTE' })],
    ['un campo de más (usadas)', cuerpo({ usadas: 0 })],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('habilitarRecuperablesSchema', valor)).toBe(false);
  });

  it.each([null, 'texto', 42, [], undefined])('rechaza %s', (valor) => {
    expect(vale('habilitarRecuperablesSchema', valor)).toBe(false);
  });
});

describe('anularRecuperablesSchema (criterios 8 y 14)', () => {
  it('acepta un motivo de 3 a 200 caracteres visibles', () => {
    expect(vale('anularRecuperablesSchema', { motivo: 'Se habilitó por error' })).toBe(true);
    expect(vale('anularRecuperablesSchema', { motivo: 'abc' })).toBe(true);
    expect(vale('anularRecuperablesSchema', { motivo: 'm'.repeat(200) })).toBe(true);
  });

  it.each([
    ['sin motivo', {}],
    ['motivo de 2 caracteres', { motivo: 'ab' }],
    ['motivo de 201 caracteres', { motivo: 'm'.repeat(201) }],
    ['motivo de solo espacios', { motivo: '     ' }],
    ['motivo numérico', { motivo: 12 }],
    ['un campo de más', { motivo: 'Se habilitó por error', estado: 'ANULADA' }],
    ['una clave de idempotencia (no la lleva)', { motivo: 'Se habilitó por error', claveIdempotencia: randomUUID() }],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('anularRecuperablesSchema', valor)).toBe(false);
  });
});

const habilitacion = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: randomUUID(),
  mesOrigen: '2026-11',
  cantidad: 3,
  usadas: 1,
  disponibles: 2,
  fechaLimite: '2026-12-20',
  motivo: 'Viaje por trabajo',
  estadoVisible: 'VIGENTE',
  autorizadoEn: '2026-12-09T15:00:00.000Z',
  autorizadoPor: { nombres: 'Lucía', apellidos: 'Paredes' },
  anulacion: null,
  ...sobre,
});

describe('claseRecuperableSchema (criterios 5, 8, 11 y 14)', () => {
  it('acepta una habilitación vigente y una anulada con su anulación', () => {
    expect(vale('claseRecuperableSchema', habilitacion())).toBe(true);
    expect(
      vale(
        'claseRecuperableSchema',
        habilitacion({
          estadoVisible: 'ANULADA',
          disponibles: 0,
          usadas: 0,
          anulacion: { en: '2026-12-10T15:00:00.000Z', motivo: 'Se habilitó por error' },
        }),
      ),
    ).toBe(true);
  });

  it.each(['VIGENTE', 'AGOTADA', 'VENCIDA', 'ANULADA'])('acepta el estado visible %s', (estadoVisible) => {
    expect(vale('claseRecuperableSchema', habilitacion({ estadoVisible }))).toBe(true);
  });

  it.each([
    ['sin id', sin(habilitacion(), 'id')],
    ['sin mesOrigen', sin(habilitacion(), 'mesOrigen')],
    ['sin cantidad', sin(habilitacion(), 'cantidad')],
    ['sin usadas', sin(habilitacion(), 'usadas')],
    ['sin disponibles', sin(habilitacion(), 'disponibles')],
    ['sin fechaLimite', sin(habilitacion(), 'fechaLimite')],
    ['sin motivo', sin(habilitacion(), 'motivo')],
    ['sin estadoVisible', sin(habilitacion(), 'estadoVisible')],
    ['sin autorizadoEn', sin(habilitacion(), 'autorizadoEn')],
    ['sin autorizadoPor', sin(habilitacion(), 'autorizadoPor')],
    ['sin anulacion (es null, no falta)', sin(habilitacion(), 'anulacion')],
    ['un id que no es UUID', habilitacion({ id: 'abc' })],
    ['un estado visible desconocido', habilitacion({ estadoVisible: 'PENDIENTE' })],
    ['un mes con otro formato', habilitacion({ mesOrigen: 'noviembre' })],
    ['una fecha límite con otro formato', habilitacion({ fechaLimite: '20/12/2026' })],
    ['disponibles negativos', habilitacion({ disponibles: -1 })],
    ['un autorizadoEn que no es un instante', habilitacion({ autorizadoEn: 'ayer' })],
    [
      'un autorizador con el DNI (clave de más)',
      habilitacion({ autorizadoPor: { nombres: 'L', apellidos: 'P', dni: '1' } }),
    ],
    ['una anulación sin motivo', habilitacion({ anulacion: { en: '2026-12-10T15:00:00.000Z' } })],
    [
      'una anulación con quién (clave de más)',
      habilitacion({ anulacion: { en: '2026-12-10T15:00:00.000Z', motivo: 'abc', por: 'x' } }),
    ],
    ['una clave de más (alumnoId)', habilitacion({ alumnoId: randomUUID() })],
    ['una clave de más (academiaId)', habilitacion({ academiaId: randomUUID() })],
    ['una clave de más (matriculaOrigenId)', habilitacion({ matriculaOrigenId: randomUUID() })],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('claseRecuperableSchema', valor)).toBe(false);
  });
});

describe('recuperablesDelAlumnoSchema (criterios 11 y 14)', () => {
  const mesAnterior = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    mes: '2026-11',
    clasesTotales: 12,
    clasesUsadas: 8,
    noUsadas: 4,
    estado: 'FINALIZADA',
    habilitable: true,
    ...sobre,
  });
  const ficha = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    hoy: '2026-12-09',
    mesAnterior: mesAnterior(),
    claseRecuperables: [habilitacion()],
    ...sobre,
  });

  it('acepta la ficha con el mes anterior y habilitaciones, con el mes anterior nulo y con la lista vacía', () => {
    expect(vale('recuperablesDelAlumnoSchema', ficha())).toBe(true);
    expect(vale('recuperablesDelAlumnoSchema', ficha({ mesAnterior: null }))).toBe(true);
    expect(vale('recuperablesDelAlumnoSchema', ficha({ claseRecuperables: [] }))).toBe(true);
    expect(
      vale(
        'recuperablesDelAlumnoSchema',
        ficha({ mesAnterior: mesAnterior({ estado: 'VIGENTE', habilitable: false }) }),
      ),
    ).toBe(true);
  });

  it.each([
    ['sin hoy', sin(ficha(), 'hoy')],
    ['sin mesAnterior (es null, no falta)', sin(ficha(), 'mesAnterior')],
    ['sin claseRecuperables', sin(ficha(), 'claseRecuperables')],
    ['un hoy con otro formato', ficha({ hoy: '9/12/2026' })],
    ['una habilitación inválida en la lista', ficha({ claseRecuperables: [sin(habilitacion(), 'id')] })],
    ['un mes anterior sin habilitable', ficha({ mesAnterior: sin(mesAnterior(), 'habilitable') })],
    ['un mes anterior sin noUsadas', ficha({ mesAnterior: sin(mesAnterior(), 'noUsadas') })],
    ['un mes anterior con noUsadas negativas', ficha({ mesAnterior: mesAnterior({ noUsadas: -1 }) })],
    ['un mes anterior con una clave de más', ficha({ mesAnterior: mesAnterior({ matriculaId: randomUUID() }) })],
    ['una clave de más (alumno)', ficha({ alumno: { nombres: 'A' } })],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('recuperablesDelAlumnoSchema', valor)).toBe(false);
  });
});

describe('misRecuperablesSchema (criterios 13 y 14)', () => {
  const propia = (sobre: Record<string, unknown> = {}): Record<string, unknown> =>
    sin(habilitacion(sobre), 'id', 'autorizadoEn', 'autorizadoPor', 'anulacion');

  it('acepta { hoy, claseRecuperables } con habilitaciones sin id, sin autorizador y sin anulación, y con la lista vacía', () => {
    expect(vale('misRecuperablesSchema', { hoy: '2026-12-09', claseRecuperables: [propia()] })).toBe(true);
    expect(vale('misRecuperablesSchema', { hoy: '2026-12-09', claseRecuperables: [] })).toBe(true);
    expect(
      vale('misRecuperablesSchema', {
        hoy: '2026-12-09',
        claseRecuperables: [propia({ estadoVisible: 'VENCIDA', disponibles: 0 })],
      }),
    ).toBe(true);
  });

  it.each([
    ['con el id', { hoy: '2026-12-09', claseRecuperables: [{ ...propia(), id: randomUUID() }] }],
    [
      'con quién autorizó',
      { hoy: '2026-12-09', claseRecuperables: [{ ...propia(), autorizadoPor: { nombres: 'L', apellidos: 'P' } }] },
    ],
    ['con la anulación', { hoy: '2026-12-09', claseRecuperables: [{ ...propia(), anulacion: null }] }],
    [
      'con autorizadoEn',
      { hoy: '2026-12-09', claseRecuperables: [{ ...propia(), autorizadoEn: '2026-12-09T15:00:00.000Z' }] },
    ],
    ['sin hoy', { claseRecuperables: [propia()] }],
    ['sin claseRecuperables', { hoy: '2026-12-09' }],
    ['una habilitación sin motivo', { hoy: '2026-12-09', claseRecuperables: [sin(propia(), 'motivo')] }],
    ['una habilitación sin mesOrigen', { hoy: '2026-12-09', claseRecuperables: [sin(propia(), 'mesOrigen')] }],
    ['un estado visible desconocido', { hoy: '2026-12-09', claseRecuperables: [propia({ estadoVisible: 'X' })] }],
    ['una clave de más', { hoy: '2026-12-09', claseRecuperables: [], alumnoId: randomUUID() }],
  ])('rechaza %s', (_nombre, valor) => {
    expect(vale('misRecuperablesSchema', valor)).toBe(false);
  });
});

describe('recuperables en resultadoAsistenciaSchema y rechazoAsistenciaSchema (criterios 12 y 14)', () => {
  const alumno = { id: randomUUID(), nombres: 'Valeria', apellidos: 'Mendoza', nivel: 'BASICO', foto: null };
  const resultado = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    asistencia: {
      id: randomUUID(),
      fecha: '2026-12-14',
      horaLlegada: '18:05',
      llegadaEn: '2026-12-14T23:05:00.000Z',
      estadoLlegada: 'PUNTUAL',
      metodo: 'QR',
      registroPosterior: false,
    },
    alumno,
    clase: { id: randomUUID(), nivel: 'BASICO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
    clases: { usadas: 1, totales: 12, restantes: 11 },
    repetida: false,
    ...sobre,
  });
  const rechazo = (sobre: Record<string, unknown> = {}): Record<string, unknown> => ({
    alerta: 'ROJA',
    alumno,
    claseDeHoy: { horaInicio: '18:00', horaFin: '19:00' },
    asistenciaDeHoy: null,
    clases: { usadas: 12, totales: 12, restantes: 0 },
    ...sobre,
  });

  it.each([
    ['resultadoAsistenciaSchema', resultado],
    ['rechazoAsistenciaSchema', rechazo],
  ] as const)('%s: acepta con y sin recuperables (la clave es opcional)', (nombre, armar) => {
    expect(vale(nombre, armar())).toBe(true);
    expect(vale(nombre, armar({ recuperables: { disponibles: 2, vencenEl: '2026-12-20' } }))).toBe(true);
    expect(vale(nombre, armar({ recuperables: { disponibles: 50, vencenEl: '2027-01-31' } }))).toBe(true);
  });

  it.each([
    ['resultadoAsistenciaSchema', resultado],
    ['rechazoAsistenciaSchema', rechazo],
  ] as const)('%s: rechaza una forma incorrecta de recuperables', (nombre, armar) => {
    for (const recuperables of [
      null,
      {},
      { disponibles: 2 },
      { vencenEl: '2026-12-20' },
      { disponibles: '2', vencenEl: '2026-12-20' },
      { disponibles: 1.5, vencenEl: '2026-12-20' },
      { disponibles: -1, vencenEl: '2026-12-20' },
      { disponibles: 2, vencenEl: '20/12/2026' },
      { disponibles: 2, vencenEl: '2026-12-20', mesOrigen: '2026-11' },
    ]) {
      expect(vale(nombre, armar({ recuperables })), JSON.stringify(recuperables)).toBe(false);
    }
  });

  it.each([
    ['resultadoAsistenciaSchema', resultado],
    ['rechazoAsistenciaSchema', rechazo],
  ] as const)('%s: sigue siendo estricto con cualquier otra clave', (nombre, armar) => {
    expect(vale(nombre, armar({ recuperaciones: { disponibles: 2, vencenEl: '2026-12-20' } }))).toBe(false);
  });
});
