// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  actualizarClaseParticularSchema,
  asignarRecuperacionSchema,
  claseDeMensualidadSchema,
  crearClaseParticularSchema,
  detalleCierreSchema,
  registrarCierreSchema,
  reprogramarClaseParticularSchema,
  resultadoAsistenciaSchema,
  sesionDeReporteSchema,
  solicitudPanelSchema,
} from './index';

// Criterio 14 (crítico en la entrada pública, P3): días de 1 a 6 y horas de 06:00 a 21:00 en los contratos; una particular en domingo, 400 en `fecha`. La recuperación en domingo la decide la API (409 `DOMINGO`),
// así que el contrato la deja pasar; un cierre de todo el día en domingo se acepta.
// Criterios 7, 10 y 12: donde hay un id de clase, las respuestas admiten `null`, y el detalle del cierre lleva `horariosSinClase`.
// Ya fijado en otras protegidas (no se repite): los bloques y días de planes, clases, lote y lista, y la forma del detalle del cierre con `horariosSinClase` vacío.

const DOMINGO = '2026-12-13';
const SABADO = '2026-12-12';
const UUID = () => randomUUID();

const camposDe = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }): string[] =>
  resultado.error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('criterio 14: clases particulares en domingo', () => {
  const alta = (fecha: string) => ({
    claveIdempotencia: UUID(),
    alumnoId: UUID(),
    entrenadorId: UUID(),
    fecha,
    horaInicio: '10:00',
    duracionMinutos: 60,
    precio: '50',
  });
  const reprogramacion = (fecha: string) => ({
    fecha,
    horaInicio: '10:00',
    duracionMinutos: 60,
    entrenadorId: UUID(),
    motivo: 'La persona pidió otro día',
  });

  it.each([
    ['crearClaseParticularSchema', crearClaseParticularSchema, alta],
    ['reprogramarClaseParticularSchema', reprogramarClaseParticularSchema, reprogramacion],
    ['actualizarClaseParticularSchema', actualizarClaseParticularSchema, (fecha: string) => ({ fecha })],
  ] as const)('%s rechaza un domingo en `fecha` y acepta el sábado', (_nombre, esquema, cuerpo) => {
    const domingo = esquema.safeParse(cuerpo(DOMINGO));

    expect(domingo.success).toBe(false);
    expect(camposDe(domingo)).toEqual(['fecha']);
    expect(esquema.safeParse(cuerpo(SABADO)).success).toBe(true);
  });
});

describe('criterio 14: cierres y recuperaciones de 06:00 a 21:00', () => {
  const franja = (horaInicio: string, horaFin: string) => ({
    claveIdempotencia: UUID(),
    fecha: SABADO,
    todoElDia: false,
    horaInicio,
    horaFin,
    motivo: 'FERIADO',
  });

  it.each([
    ['06:00', '07:00'],
    ['20:00', '21:00'],
    ['06:00', '21:00'],
  ])('registrarCierreSchema acepta de %s a %s', (inicio, fin) => {
    expect(registrarCierreSchema.safeParse(franja(inicio, fin)).success).toBe(true);
  });

  it.each([
    ['05:00', '07:00'],
    ['21:00', '22:00'],
    ['20:00', '22:00'],
  ])('registrarCierreSchema rechaza de %s a %s', (inicio, fin) => {
    expect(registrarCierreSchema.safeParse(franja(inicio, fin)).success).toBe(false);
  });

  it('registrarCierreSchema acepta un cierre de todo el día en domingo', () => {
    const cuerpo = { claveIdempotencia: UUID(), fecha: DOMINGO, todoElDia: true, motivo: 'FERIADO' };

    expect(registrarCierreSchema.safeParse(cuerpo).success).toBe(true);
  });

  it.each(['06:00', '20:00'])('asignarRecuperacionSchema acepta las %s', (horaInicio) => {
    expect(asignarRecuperacionSchema.safeParse({ fecha: SABADO, horaInicio }).success).toBe(true);
  });

  it.each(['05:00', '21:00'])('asignarRecuperacionSchema rechaza las %s en `horaInicio`', (horaInicio) => {
    const resultado = asignarRecuperacionSchema.safeParse({ fecha: SABADO, horaInicio });

    expect(camposDe(resultado)).toEqual(['horaInicio']);
  });

  it('asignarRecuperacionSchema deja pasar un domingo: la API responde 409 DOMINGO', () => {
    expect(asignarRecuperacionSchema.safeParse({ fecha: DOMINGO, horaInicio: '10:00' }).success).toBe(true);
  });
});

describe('criterios 7, 10 y 12: la clase puede no existir', () => {
  const horas = { diaSemana: 1, horaInicio: '07:00', horaFin: '08:00' };

  it('la respuesta del marcado admite `clase.id` null', () => {
    const clase = { id: null, nivel: 'BASICO', ...horas };

    expect(resultadoAsistenciaSchema.shape.clase.safeParse(clase).success).toBe(true);
  });

  it('las mensualidades admiten `id` null', () => {
    expect(claseDeMensualidadSchema.safeParse({ id: null, ...horas }).success).toBe(true);
  });

  it('la lista de solicitudes admite `id` null en sus clases', () => {
    const clases = [{ id: null, nivel: 'BASICO', ...horas }];

    expect(solicitudPanelSchema.shape.clases.safeParse(clases).success).toBe(true);
  });

  it('una sesión de R4 admite `clase.id` null y `entrenador` null', () => {
    const clase = { id: null, nivel: 'BASICO', ...horas };

    expect(sesionDeReporteSchema.shape.clase.safeParse(clase).success).toBe(true);
    expect(sesionDeReporteSchema.shape.entrenador.safeParse(null).success).toBe(true);
  });

  it('el detalle de un cierre acepta `horariosSinClase` con sus alumnos', () => {
    const detalle = {
      cierre: {
        id: UUID(),
        fecha: '2026-11-23',
        todoElDia: true,
        horaInicio: null,
        horaFin: null,
        motivo: 'FERIADO',
        detalle: null,
        estado: 'VIGENTE',
        registradoEn: '2026-11-10T15:00:00.000Z',
        anulacion: null,
      },
      clases: [],
      clasesParticulares: [],
      horariosSinClase: [
        {
          nivel: 'BASICO',
          ...horas,
          alumnos: [{ id: UUID(), nombres: 'Ana', apellidos: 'Ríos', pagoPendiente: false }],
        },
      ],
    };

    const resultado = detalleCierreSchema.safeParse(detalle);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });
});
