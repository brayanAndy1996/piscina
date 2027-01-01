// spec: 038-cupo-por-hora (pruebas protegidas)
// Actualizada por la 039c (spec 039-cobro, criterios 29, 30 y 37; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): los cuerpos piden `meses` y el formulario trae `mesEnCurso` y `horas[].mesesSinCupo`.
// Actualizada por la 049 (spec 049-limite-alumnos, criterio 17; D-47): la respuesta de ejemplo del formulario lleva `recibeInscripciones`. No se quitó ni se cambió nada más.
import { describe, expect, it } from 'vitest';
import { respuestaFormularioInscripcionSchema } from './inscripcion';
import { VERSION_CONSENTIMIENTOS } from './index';

// 038c, criterio 44 (crítico, entrada pública): cada plan de `GET /api/a/{nombreCorto}/inscripcion` suma `vigenciaInicio` (`AAAA-MM-DD`
// o `null`) y `meses` (`AAAA-MM`, puede estar vacío). La respuesta sigue siendo estricta. Se comprueba sobre el esquema de la respuesta
// del formulario, que es el contrato que fija el criterio.

const textos = { DATOS_PERSONALES: 'a', DESLINDE: 'b', IMAGEN: 'c' };

const PLAN = {
  id: '7f3c1c52-9f43-4a1e-9a55-1d2f4b0c6a10',
  nombre: 'Plan 3 por semana',
  vecesPorSemana: 3,
  clasesPorMes: 12,
  duracionMinutos: 60,
  precio: '120.00',
  diasPermitidos: [1, 3, 5],
  franjasPermitidas: ['18:00'],
  nivelesAplicables: ['BASICO'],
  vigenciaInicio: null as unknown,
  meses: ['2026-12'] as unknown,
};

const acepta = (plan: Record<string, unknown>): boolean =>
  respuestaFormularioInscripcionSchema.safeParse({
    academia: { nombre: 'Los Delfines', telefono: null },
    mes: '2026-12',
    hoy: '2026-12-22',
    mesEnCurso: { mes: '2026-12', enLinea: false, aviso: 'UNA_SEMANA' },
    recibeInscripciones: true,
    planes: [plan],
    horas: [],
    consentimientos: { version: VERSION_CONSENTIMIENTOS, textos, textosMenor: textos },
  }).success;

describe('criterio 44: `vigenciaInicio` y `meses` en los planes del formulario público', () => {
  it.each<[string, Record<string, unknown>]>([
    ['sin fecha de inicio y con un mes', {}],
    ['con fecha de inicio y sin ningún mes', { vigenciaInicio: '2027-03-01', meses: [] }],
    ['con dos meses y cambio de año', { meses: ['2026-12', '2027-01'] }],
  ])('acepta un plan %s', (_nombre, sobre) => {
    expect(acepta({ ...PLAN, ...sobre })).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([
    ['sin `meses`', { meses: undefined }],
    ['con `meses` en null', { meses: null }],
    ['con un mes como texto suelto', { meses: '2026-12' }],
    ['con el mes 13', { meses: ['2026-13'] }],
    ['con una fecha en vez de un mes', { meses: ['2026-12-01'] }],
    ['sin `vigenciaInicio`', { vigenciaInicio: undefined }],
    ['con `vigenciaInicio` vacío', { vigenciaInicio: '' }],
    ['con un mes en `vigenciaInicio`', { vigenciaInicio: '2027-01' }],
    ['con el fin de la vigencia (no es público)', { vigenciaFin: null }],
    ['con el estado (no es público)', { estado: 'PROGRAMADO' }],
  ])('rechaza un plan %s', (_nombre, sobre) => {
    // Control: el mismo plan bien escrito se acepta, así que el rechazo es por lo que cambia la fila.
    expect(acepta(PLAN), 'el plan con `vigenciaInicio` y `meses` debe aceptarse').toBe(true);
    expect(acepta({ ...PLAN, ...sobre })).toBe(false);
  });
});
