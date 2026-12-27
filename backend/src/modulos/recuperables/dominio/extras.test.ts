import { describe, expect, it } from 'vitest';
import {
  claseEnLaOfertaDeExtras,
  clasesPorAsignar,
  claveDeSesion,
  decidirExtras,
  type EntradaDeExtras,
  motivoHorarioNoPermitidoParaExtra,
} from './extras';

// Las reglas puras de las clases extra (045a, criterios 4, 6, 7 y 23). No protegidas: las del criterio mismo son las de integración.

// «Ahora»: lunes 22/03/2027 a las 10:00 de Lima.
const AHORA = new Date('2027-03-22T15:00:00.000Z');
const JUEVES = '2027-03-25';
const HASTA = '2027-03-31';
const clase = { nivel: 'BASICO', diaSemana: 4, horaInicio: '18:00', horaFin: '19:00', activo: true } as const;

const cierre = { id: 'c', fecha: JUEVES, todoElDia: true, horaInicio: null, horaFin: null };

const entrada = (sobre: Partial<EntradaDeExtras<typeof cierre>> = {}): EntradaDeExtras<typeof cierre> => ({
  pedidas: [{ claseId: 'a', fecha: JUEVES, clase }],
  ahora: AHORA,
  hasta: HASTA,
  nivelDelAlumno: 'BASICO',
  cierres: [],
  sesiones: new Map(),
  porAsignar: 1,
  cupos: new Map([['18:00', 20]]),
  ocupados: () => 0,
  ...sobre,
});

describe('cuántas faltan (criterio 4)', () => {
  it('las que le quedan menos las pendientes, nunca negativo', () => {
    expect(clasesPorAsignar(12, 5)).toBe(7);
    expect(clasesPorAsignar(5, 5)).toBe(0);
    expect(clasesPorAsignar(1, 5)).toBe(0);
  });
});

describe('el horario de una clase extra (criterios 6 y 7)', () => {
  it('PASADO, FUERA_DEL_MES, DIA_DE_LA_SEMANA y CLASE_INACTIVA, en ese orden', () => {
    expect(motivoHorarioNoPermitidoParaExtra(clase, '2027-02-25', AHORA, HASTA)).toBe('PASADO');
    expect(motivoHorarioNoPermitidoParaExtra(clase, '2027-04-02', AHORA, HASTA)).toBe('FUERA_DEL_MES');
    expect(motivoHorarioNoPermitidoParaExtra(clase, '2027-03-23', AHORA, HASTA)).toBe('DIA_DE_LA_SEMANA');
    expect(motivoHorarioNoPermitidoParaExtra({ ...clase, activo: false }, JUEVES, AHORA, HASTA)).toBe('CLASE_INACTIVA');
    expect(motivoHorarioNoPermitidoParaExtra(clase, JUEVES, AHORA, HASTA)).toBeNull();
  });

  it('el inicio debe ser posterior a «ahora»: 17:59:59.999 sí, 18:00:00.000 no', () => {
    const antes = new Date('2027-03-25T22:59:59.999Z');
    expect(motivoHorarioNoPermitidoParaExtra(clase, JUEVES, antes, HASTA)).toBeNull();
    expect(motivoHorarioNoPermitidoParaExtra(clase, JUEVES, new Date('2027-03-25T23:00:00.000Z'), HASTA)).toBe(
      'PASADO',
    );
  });
});

describe('decidirExtras (criterio 6)', () => {
  it('sin nada que lo impida, asigna', () => {
    expect(decidirExtras(entrada())).toEqual({ tipo: 'ASIGNAR' });
  });

  it('una clase que no existe va primero en su fecha; el orden no depende del pedido', () => {
    const decision = decidirExtras(
      entrada({
        pedidas: [
          { claseId: 'a', fecha: JUEVES, clase: { ...clase, nivel: 'INTERMEDIO' } },
          { claseId: 'b', fecha: '2027-03-23', clase: null },
        ],
      }),
    );
    expect(decision).toMatchObject({ rechazo: { codigo: 'NO_ENCONTRADO' } });
  });

  it('nivel → cierre → sesión a esa hora → de más → sin cupo', () => {
    const llena = { cupos: new Map([['18:00', 0]]), porAsignar: 0 };
    const conSesion = { sesiones: new Map([[claveDeSesion(JUEVES, '18:00'), 'NORMAL' as const]]) };
    const otroNivel = entrada({
      ...llena,
      ...conSesion,
      cierres: [cierre],
      nivelDelAlumno: 'AVANZADO',
    });
    expect(decidirExtras(otroNivel)).toMatchObject({ rechazo: { codigo: 'NIVEL_DISTINTO' } });
    expect(decidirExtras(entrada({ ...llena, ...conSesion, cierres: [cierre] }))).toMatchObject({
      rechazo: { codigo: 'HORARIO_CERRADO' },
    });
    expect(decidirExtras(entrada({ ...llena, ...conSesion }))).toMatchObject({
      rechazo: { codigo: 'ALUMNO_CON_SESION_A_ESA_HORA', sesion: { tipo: 'NORMAL' } },
    });
    expect(decidirExtras(entrada(llena))).toMatchObject({
      rechazo: { codigo: 'CLASES_EXTRA_DE_MAS', porAsignar: 0 },
    });
    expect(decidirExtras(entrada({ ...llena, porAsignar: 1 }))).toMatchObject({
      rechazo: { codigo: 'SIN_CUPO', horas: [{ fecha: JUEVES, horaInicio: '18:00' }] },
    });
  });

  it('dos pedidas a la misma fecha y hora: la segunda choca con la primera', () => {
    const pedida = { claseId: 'a', fecha: JUEVES, clase };
    expect(decidirExtras(entrada({ pedidas: [pedida, pedida], porAsignar: 5 }))).toMatchObject({
      rechazo: { codigo: 'ALUMNO_CON_SESION_A_ESA_HORA' },
    });
  });
});

describe('la oferta (criterio 23)', () => {
  it('ofrece su nivel, sin cerrar ni empezar y sin lo que ya tiene a esa hora, también sin lugar', () => {
    expect(claseEnLaOfertaDeExtras(clase, JUEVES, entrada())).toBe(true);
    expect(claseEnLaOfertaDeExtras(clase, JUEVES, entrada({ cupos: new Map() }))).toBe(true);
    expect(claseEnLaOfertaDeExtras(clase, JUEVES, entrada({ nivelDelAlumno: 'AVANZADO' }))).toBe(false);
    expect(claseEnLaOfertaDeExtras(clase, JUEVES, entrada({ cierres: [cierre] }))).toBe(false);
    expect(
      claseEnLaOfertaDeExtras(
        clase,
        JUEVES,
        entrada({ sesiones: new Map([[claveDeSesion(JUEVES, '18:00'), 'AGENDADA']]) }),
      ),
    ).toBe(false);
  });
});
