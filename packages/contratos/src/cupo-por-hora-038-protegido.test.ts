// spec: 038-cupo-por-hora (pruebas protegidas)
// Actualizada por la 039c (spec 039-cobro, criterios 29, 30 y 37; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): los cuerpos piden `meses` y el formulario trae `mesEnCurso` y `horas[].mesesSinCupo`.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 17; D-47): la respuesta de ejemplo del formulario lleva `recibeInscripciones`. No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterios 17, 23, 24, 27 y 31 (críticos): los contratos del cupo por hora y del horario por día y hora. Los esquemas se piden por su nombre
// al índice del paquete (no importa en qué archivo vivan) y se comprueba antes que existan, para que la prueba falle con un mensaje claro.

interface Resultado {
  success: boolean;
  error?: { issues: { path: PropertyKey[] }[] };
}
interface Esquema {
  safeParse(valor: unknown): Resultado;
}

function esquema(nombre: string): Esquema {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 038b: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as Esquema;
}

const acepta = (nombre: string, valor: unknown) => esquema(nombre).safeParse(valor).success;
const hora = (diaSemana: number, horaInicio = '07:00') => ({ diaSemana, horaInicio });
const ID = randomUUID();

describe('criterio 23: horarioElegidoSchema', () => {
  it('acepta de 1 a 6 elementos, uno por día, con horas distintas por día y los bordes 06:00 y 20:00', () => {
    expect(acepta('horarioElegidoSchema', [hora(1)])).toBe(true);
    expect(acepta('horarioElegidoSchema', [hora(1, '06:00'), hora(6, '20:00')])).toBe(true);
    expect(
      acepta(
        'horarioElegidoSchema',
        [1, 2, 3, 4, 5, 6].map((d) => hora(d)),
      ),
    ).toBe(true);
  });

  it.each<[string, unknown]>([
    ['vacío', []],
    ['siete elementos', [1, 2, 3, 4, 5, 6, 1].map((d) => hora(d))],
    ['dos del mismo día', [hora(1, '07:00'), hora(1, '08:00')]],
    ['el mismo dos veces', [hora(1), hora(1)]],
    ['domingo', [hora(7)]],
    ['día 0', [hora(0)]],
    ['05:00', [hora(1, '05:00')]],
    ['21:00', [hora(1, '21:00')]],
    ['07:30', [hora(1, '07:30')]],
    ['sin hora', [{ diaSemana: 1 }]],
    ['sin día', [{ horaInicio: '07:00' }]],
    ['una clave de más (claseId)', [{ ...hora(1), claseId: ID }]],
    ['una clave de más (nivel)', [{ ...hora(1), nivel: 'BASICO' }]],
    ['ids de clase', [ID]],
    ['no es una lista', hora(1)],
    ['null', null],
  ])('rechaza %s', (_nombre, valor) => {
    expect(acepta('horarioElegidoSchema', valor)).toBe(false);
  });
});

const comunes = { planId: ID, horario: [hora(1)], meses: 1 };
const CUERPOS: [string, Record<string, unknown>][] = [
  ['cotizarInscripcionSchema', { ...comunes, nivel: 'BASICO' }],
  ['cotizarRenovacionSchema', { ...comunes, mes: '2026-12' }],
  ['renovarEnEfectivoSchema', { ...comunes, mes: '2026-12', claveIdempotencia: ID, montoMostrado: '40.00' }],
  [
    'datosRenovacionComprobanteSchema',
    {
      ...comunes,
      mes: '2026-12',
      claveIdempotencia: ID,
      metodo: 'YAPE',
      numeroOperacion: '123456',
      monto: '40.00',
      fechaOperacion: '2026-11-11',
    },
  ],
  ['cambiarHorarioSchema', { horario: [hora(1)], motivo: 'Pidió otra hora' }],
  [
    'cambiarNivelSchema',
    {
      nivelActual: 'BASICO',
      nivel: 'INTERMEDIO',
      motivo: 'Aprobó la evaluación',
      horario: { matriculaId: ID, horario: [hora(1)] },
    },
  ],
];

describe('criterio 23: `horario` reemplaza a `claseIds` en todos los cuerpos', () => {
  it.each(CUERPOS)('%s acepta `horario`', (nombre, cuerpo) => {
    expect(esquema(nombre).safeParse(cuerpo).error?.issues ?? []).toEqual([]);
  });

  it.each(CUERPOS)('%s rechaza `claseIds` en lugar de `horario`, y junto a él', (nombre, cuerpo) => {
    const anidado = cuerpo['horario'] as { matriculaId?: string };
    const conIds =
      anidado.matriculaId === undefined
        ? { ...cuerpo, horario: undefined, claseIds: [ID] }
        : { ...cuerpo, horario: { matriculaId: anidado.matriculaId, claseIds: [ID] } };
    expect(acepta(nombre, conIds)).toBe(false);
    expect(acepta(nombre, { ...cuerpo, claseIds: [ID] })).toBe(false);
  });
});

describe('criterio 17: guardarCuposPorHoraSchema (PUT)', () => {
  const fila = (horaInicio: string, cupo: unknown) => ({ horaInicio, cupo });

  it('acepta de 1 a 15 horas, con cupo de 1 a 500 o nulo, y `confirmarCupoMenor` opcional', () => {
    expect(acepta('guardarCuposPorHoraSchema', { cupos: [fila('07:00', 1)] })).toBe(true);
    expect(acepta('guardarCuposPorHoraSchema', { cupos: [fila('06:00', 500), fila('20:00', null)] })).toBe(true);
    expect(
      acepta('guardarCuposPorHoraSchema', {
        cupos: contratos.BLOQUES.map((b) => fila(b, 30)),
        confirmarCupoMenor: true,
      }),
    ).toBe(true);
    expect(acepta('guardarCuposPorHoraSchema', { cupos: [fila('07:00', 30)], confirmarCupoMenor: false })).toBe(true);
  });

  it.each<[string, unknown]>([
    ['cupo 0', { cupos: [fila('07:00', 0)] }],
    ['cupo 501', { cupos: [fila('07:00', 501)] }],
    ['cupo 50.5', { cupos: [fila('07:00', 50.5)] }],
    ['cupo como texto', { cupos: [fila('07:00', '50')] }],
    ['sin cupo', { cupos: [{ horaInicio: '07:00' }] }],
    ['07:30', { cupos: [fila('07:30', 30)] }],
    ['21:00', { cupos: [fila('21:00', 30)] }],
    ['una hora repetida', { cupos: [fila('07:00', 30), fila('07:00', 31)] }],
    ['ninguna hora', { cupos: [] }],
    ['dieciséis', { cupos: [...contratos.BLOQUES.map((b) => fila(b, 30)), fila('07:00', 30)] }],
    ['sin cupos', {}],
    ['confirmación como texto', { cupos: [fila('07:00', 30)], confirmarCupoMenor: 'true' }],
    ['una clave de más', { cupos: [fila('07:00', 30)], academiaId: ID }],
    ['una clave de más en una hora', { cupos: [{ ...fila('07:00', 30), inscritos: 0 }] }],
  ])('rechaza %s', (_nombre, valor) => {
    expect(acepta('guardarCuposPorHoraSchema', valor)).toBe(false);
  });
});

describe('criterio 17: cuposPorHoraSchema (la respuesta del GET y del PUT)', () => {
  const fila = { horaInicio: '07:00', horaFin: '08:00', cupo: 30, inscritos: 12 };

  it('acepta `cupos` con cupo o nulo y los inscritos', () => {
    expect(acepta('cuposPorHoraSchema', { cupos: [fila, { ...fila, horaInicio: '08:00', cupo: null }] })).toBe(true);
  });

  it.each<[string, unknown]>([
    ['sin inscritos', { cupos: [{ horaInicio: '07:00', horaFin: '08:00', cupo: 30 }] }],
    ['inscritos negativos', { cupos: [{ ...fila, inscritos: -1 }] }],
    ['una clave de más (quién lo escribió)', { cupos: [{ ...fila, actualizadoPor: ID }] }],
    ['una clave de más en la raíz', { cupos: [fila], academiaId: ID }],
  ])('rechaza %s', (_nombre, valor) => {
    expect(acepta('cuposPorHoraSchema', { cupos: [fila] })).toBe(true);
    expect(acepta('cuposPorHoraSchema', valor)).toBe(false);
  });
});

describe('criterio 24: el formulario público trae `horas` y no `clases`', () => {
  const formulario = (sobre: Record<string, unknown>) => ({
    academia: { nombre: 'Los Delfines', telefono: null },
    mes: '2026-12',
    hoy: '2026-11-27',
    mesEnCurso: { mes: '2026-11', enLinea: false, aviso: 'UNA_SEMANA' },
    recibeInscripciones: true,
    planes: [],
    horas: [],
    consentimientos: {
      version: contratos.VERSION_CONSENTIMIENTOS,
      textos: { DATOS_PERSONALES: 'a', DESLINDE: 'b', IMAGEN: 'c' },
      textosMenor: { DATOS_PERSONALES: 'a', DESLINDE: 'b', IMAGEN: 'c' },
    },
    ...sobre,
  });
  const libre = { ...hora(1), cuposRestantes: 0, mesesSinCupo: [] };

  it('acepta `horas` con día, hora y cupos restantes (también 0)', () => {
    expect(acepta('respuestaFormularioInscripcionSchema', formulario({ horas: [libre] }))).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([
    ['`clases` de más', { clases: [] }],
    ['el cupo de la hora', { horas: [{ ...libre, cupo: 30 }] }],
    ['la ocupación', { horas: [{ ...libre, ocupados: 3 }] }],
    ['el entrenador', { horas: [{ ...libre, entrenador: 'Mario' }] }],
    ['un id', { horas: [{ ...libre, id: ID }] }],
  ])('rechaza %s', (_nombre, sobre) => {
    expect(acepta('respuestaFormularioInscripcionSchema', formulario({}))).toBe(true);
    expect(acepta('respuestaFormularioInscripcionSchema', formulario(sobre))).toBe(false);
  });
});

describe('criterio 31 y contrato: lo que se retira', () => {
  it.each(['AFORO_MINIMO', 'AFORO_MAXIMO', 'claseIdsSchema', 'clasePublicaSchema'])('%s ya no se exporta', (nombre) => {
    expect((contratos as unknown as Record<string, unknown>)[nombre]).toBeUndefined();
  });

  it('actualizarClaseSchema rechaza `aforo` y `confirmarAforoMenor`', () => {
    expect(acepta('actualizarClaseSchema', { activo: false })).toBe(true);
    expect(acepta('actualizarClaseSchema', { activo: false, aforo: 30 })).toBe(false);
    expect(acepta('actualizarClaseSchema', { activo: false, confirmarAforoMenor: true })).toBe(false);
  });
});
