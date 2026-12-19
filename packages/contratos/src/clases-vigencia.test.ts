import { describe, expect, it } from 'vitest';
import {
  actualizarClaseSchema,
  claseSchema,
  crearClaseSchema,
  crearClasesLoteSchema,
  detallesVigenciaConInscritosSchema,
  MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA,
  respuestaClasesLoteSchema,
} from './clases';

// Spec 031a, criterio 11 (prueba obligatoria): la vigencia de las clases en los esquemas del contrato.

const ENTRENADOR = '3f2b8f0e-6a6c-4c1e-9a53-0d1c2b3a4e5f';
const CLASE = { nivel: 'BASICO', diaSemana: 1, horaInicio: '08:00', entrenadorId: ENTRENADOR, aforo: 30 };
const LOTE = { nivel: 'BASICO', diasSemana: [1, 3], horaInicio: '08:00', entrenadorId: ENTRENADOR, aforo: 30 };
const RESPUESTA = {
  id: ENTRENADOR,
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '08:00',
  horaFin: '09:00',
  aforo: 30,
  activo: true,
  vigenciaInicio: null,
  vigenciaFin: null,
  entrenador: { id: ENTRENADOR, nombres: 'Mario', apellidos: 'Castro', activo: true },
};

function campoConError(resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] {
  return (resultado.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe.each([
  ['crearClaseSchema', crearClaseSchema, CLASE],
  ['crearClasesLoteSchema', crearClasesLoteSchema, LOTE],
] as const)('%s con la vigencia', (_nombre, esquema, base) => {
  it('sin la vigencia, valen igual que antes (las dos son opcionales)', () => {
    expect(esquema.safeParse(base).success).toBe(true);
  });

  it.each([
    ['las dos', { vigenciaInicio: '2027-01', vigenciaFin: '2027-03' }],
    ['solo el inicio', { vigenciaInicio: '2027-01' }],
    ['solo el fin', { vigenciaFin: '2026-12' }],
    ['las dos nulas', { vigenciaInicio: null, vigenciaFin: null }],
    ['inicio y fin del mismo mes', { vigenciaInicio: '2027-02', vigenciaFin: '2027-02' }],
    ['de un año al otro', { vigenciaInicio: '2026-12', vigenciaFin: '2027-01' }],
  ])('acepta %s', (_caso, vigencia) => {
    expect(esquema.safeParse({ ...base, ...vigencia }).success).toBe(true);
  });

  it.each([
    ['una fecha completa', { vigenciaInicio: '2027-01-01' }, 'vigenciaInicio'],
    ['un mes imposible', { vigenciaFin: '2027-13' }, 'vigenciaFin'],
    ['el mes cero', { vigenciaInicio: '2027-00' }, 'vigenciaInicio'],
    ['un número', { vigenciaFin: 202703 }, 'vigenciaFin'],
    ['un texto vacío', { vigenciaInicio: '' }, 'vigenciaInicio'],
  ])('rechaza %s en el campo', (_caso, vigencia, campo) => {
    const resultado = esquema.safeParse({ ...base, ...vigencia });
    expect(resultado.success).toBe(false);
    expect(campoConError(resultado)).toEqual([campo]);
  });

  it('rechaza un fin anterior al inicio, con el error en `vigenciaFin`', () => {
    const resultado = esquema.safeParse({ ...base, vigenciaInicio: '2027-03', vigenciaFin: '2027-01' });

    expect(resultado.success).toBe(false);
    expect(campoConError(resultado)).toEqual(['vigenciaFin']);
    expect(resultado.error?.issues[0]?.message).toBe(MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA);
  });

  it('sigue siendo estricto: no admite otras claves de vigencia', () => {
    expect(esquema.safeParse({ ...base, vigencia: '2027-01' }).success).toBe(false);
  });
});

describe('actualizarClaseSchema con la vigencia', () => {
  it('la vigencia sola cuenta como «un campo de la clase», también `null`', () => {
    expect(actualizarClaseSchema.safeParse({ vigenciaInicio: '2027-01' }).success).toBe(true);
    expect(actualizarClaseSchema.safeParse({ vigenciaFin: '2027-03' }).success).toBe(true);
    expect(actualizarClaseSchema.safeParse({ vigenciaInicio: null, vigenciaFin: null }).success).toBe(true);
  });

  it('sin ningún campo sigue rechazando, y `confirmarAforoMenor` no cuenta', () => {
    expect(actualizarClaseSchema.safeParse({}).success).toBe(false);
    expect(actualizarClaseSchema.safeParse({ confirmarAforoMenor: true }).success).toBe(false);
  });

  it('se combina con el aforo y con el entrenador', () => {
    expect(actualizarClaseSchema.safeParse({ aforo: 40, vigenciaInicio: '2027-01' }).success).toBe(true);
    expect(actualizarClaseSchema.safeParse({ entrenadorId: ENTRENADOR, vigenciaFin: null }).success).toBe(true);
  });

  it('rechaza el fin anterior al inicio cuando vienen los dos, en `vigenciaFin`; con uno solo no puede decidir', () => {
    const invertida = actualizarClaseSchema.safeParse({ vigenciaInicio: '2027-03', vigenciaFin: '2027-01' });

    expect(invertida.success).toBe(false);
    expect(campoConError(invertida)).toEqual(['vigenciaFin']);
    expect(actualizarClaseSchema.safeParse({ vigenciaFin: '2020-01' }).success).toBe(true);
  });

  it.each([
    ['una fecha completa', { vigenciaInicio: '2027-01-01' }],
    ['un mes imposible', { vigenciaFin: '2027-13' }],
    ['un número', { vigenciaFin: 202703 }],
  ])('rechaza %s', (_caso, cuerpo) => {
    expect(actualizarClaseSchema.safeParse(cuerpo).success).toBe(false);
  });
});

describe('claseSchema con la vigencia', () => {
  it('lleva siempre `vigenciaInicio` y `vigenciaFin`, nulas si no hay', () => {
    expect(claseSchema.safeParse(RESPUESTA).success).toBe(true);
    expect(claseSchema.safeParse({ ...RESPUESTA, vigenciaInicio: '2027-01', vigenciaFin: '2027-03' }).success).toBe(
      true,
    );

    const sinInicio: Record<string, unknown> = { ...RESPUESTA };
    delete sinInicio['vigenciaInicio'];
    const sinFin: Record<string, unknown> = { ...RESPUESTA };
    delete sinFin['vigenciaFin'];
    expect(claseSchema.safeParse(sinInicio).success).toBe(false);
    expect(claseSchema.safeParse(sinFin).success).toBe(false);
  });

  it('rechaza una vigencia que no es un mes `AAAA-MM`', () => {
    expect(claseSchema.safeParse({ ...RESPUESTA, vigenciaInicio: '2027-01-01' }).success).toBe(false);
    expect(claseSchema.safeParse({ ...RESPUESTA, vigenciaFin: 'marzo' }).success).toBe(false);
  });

  it('la respuesta del lote también la lleva en cada clase', () => {
    expect(respuestaClasesLoteSchema.safeParse({ clases: [RESPUESTA] }).success).toBe(true);
    const sinFin: Record<string, unknown> = { ...RESPUESTA };
    delete sinFin['vigenciaFin'];
    expect(respuestaClasesLoteSchema.safeParse({ clases: [sinFin] }).success).toBe(false);
  });
});

describe('detallesVigenciaConInscritosSchema (409 VIGENCIA_CON_INSCRITOS)', () => {
  it('trae los meses `AAAA-MM` que la vigencia deja fuera', () => {
    expect(detallesVigenciaConInscritosSchema.safeParse({ meses: ['2026-12', '2027-01'] }).success).toBe(true);
    expect(detallesVigenciaConInscritosSchema.safeParse({ meses: [] }).success).toBe(false);
    expect(detallesVigenciaConInscritosSchema.safeParse({ meses: ['2026-13'] }).success).toBe(false);
    expect(detallesVigenciaConInscritosSchema.safeParse({ meses: ['2026-12'], extra: 1 }).success).toBe(false);
  });
});
