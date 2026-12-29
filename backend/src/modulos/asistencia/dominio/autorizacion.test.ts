import { describe, expect, it } from 'vitest';
import { cuposLibres, decidirAutorizacion, type EntradaDeLaAutorizacion, motivoDeClaseNoEnCurso } from './autorizacion';
import { estadoDeLlegada } from './llegada';
import { instanteEnLima } from './ventana';

// Pruebas del dominio de la autorización fuera de horario (020, criterios 4, 5 y 19). No protegidas: las del criterio mismo son las de integración.

const HOY = '2026-12-14'; // lunes
const A_LAS_1930 = instanteEnLima(HOY, '19:30');

/** El alumno de la escena: su clase normal de los lunes de 18:00 a 19:00, con 12 clases y 3 usadas; C, la clase de los lunes de 19:00 a 20:00, activa, con cupo 20 en su hora y 5 lugares ocupados. */
const base: EntradaDeLaAutorizacion = {
  ahora: A_LAS_1930,
  hoy: HOY,
  diaIsoDeHoy: 1,
  toleranciaMinutos: 10,
  alumnoInactivo: false,
  yaTieneAsistenciaAEsaHora: false,
  matricula: { clasesTotales: 12, clasesUsadas: 3 },
  pagoEnVerificacion: false,
  sesionesDeHoy: [{ horaInicio: '18:00', horaFin: '19:00' }],
  clase: { activo: true, diaSemana: 1, horaInicio: '19:00', horaFin: '20:00' },
  cupo: 20,
  claseCerrada: false,
  ocupacion: 5,
};

const con = (cambios: Partial<EntradaDeLaAutorizacion>): EntradaDeLaAutorizacion => ({ ...base, ...cambios });

describe('cuposLibres', () => {
  it('es el cupo menos la ocupación', () => {
    expect(cuposLibres(20, 5)).toBe(15);
    expect(cuposLibres(20, 19)).toBe(1);
  });

  it('nunca es negativo: con la clase llena o por encima del cupo es 0', () => {
    expect(cuposLibres(20, 20)).toBe(0);
    expect(cuposLibres(20, 23)).toBe(0);
  });
});

describe('motivoDeClaseNoEnCurso', () => {
  const clase = base.clase;

  it('una clase activa, de hoy y con «ahora» dentro de [inicio, fin) está en curso', () => {
    expect(motivoDeClaseNoEnCurso(clase, HOY, 1, A_LAS_1930)).toBeNull();
  });

  it('el borde: a las 19:00:00.000 está en curso; a las 18:59:59.999 no empieza; a las 19:59:59.999 está en curso; a las 20:00:00.000 ya terminó', () => {
    expect(motivoDeClaseNoEnCurso(clase, HOY, 1, new Date('2026-12-15T00:00:00.000Z'))).toBeNull();
    expect(motivoDeClaseNoEnCurso(clase, HOY, 1, new Date('2026-12-14T23:59:59.999Z'))).toBe('NO_EMPIEZA');
    expect(motivoDeClaseNoEnCurso(clase, HOY, 1, new Date('2026-12-15T00:59:59.999Z'))).toBeNull();
    expect(motivoDeClaseNoEnCurso(clase, HOY, 1, new Date('2026-12-15T01:00:00.000Z'))).toBe('YA_TERMINO');
  });

  it('el orden de los motivos: inactiva, otro día, no empieza y ya terminó', () => {
    expect(
      motivoDeClaseNoEnCurso({ ...clase, activo: false, diaSemana: 2 }, HOY, 1, instanteEnLima(HOY, '20:30')),
    ).toBe('CLASE_INACTIVA');
    expect(motivoDeClaseNoEnCurso({ ...clase, diaSemana: 2 }, HOY, 1, instanteEnLima(HOY, '20:30'))).toBe('OTRO_DIA');
    expect(motivoDeClaseNoEnCurso(clase, HOY, 1, instanteEnLima(HOY, '17:00'))).toBe('NO_EMPIEZA');
    expect(motivoDeClaseNoEnCurso(clase, HOY, 1, instanteEnLima(HOY, '20:30'))).toBe('YA_TERMINO');
  });
});

describe('decidirAutorizacion', () => {
  it('con todo en orden registra, con el estado de llegada contra el inicio de C', () => {
    expect(decidirAutorizacion(base)).toEqual({ tipo: 'REGISTRAR', estadoLlegada: 'TARDE' });
    expect(decidirAutorizacion(con({ ahora: instanteEnLima(HOY, '19:05') }))).toEqual({
      tipo: 'REGISTRAR',
      estadoLlegada: 'PUNTUAL',
    });
  });

  it('D-11: con la tolerancia de 10 minutos, 19:10:59.999 de Lima es puntual y 19:11:00.000 es tarde (se compara por minuto)', () => {
    const inicio = instanteEnLima(HOY, '19:00');
    expect(estadoDeLlegada(new Date('2026-12-15T00:10:59.999Z'), inicio, 10)).toBe('PUNTUAL');
    expect(estadoDeLlegada(new Date('2026-12-15T00:11:00.000Z'), inicio, 10)).toBe('TARDE');
    expect(decidirAutorizacion(con({ ahora: new Date('2026-12-15T00:10:59.999Z') }))).toEqual({
      tipo: 'REGISTRAR',
      estadoLlegada: 'PUNTUAL',
    });
    expect(decidirAutorizacion(con({ ahora: new Date('2026-12-15T00:11:00.000Z') }))).toEqual({
      tipo: 'REGISTRAR',
      estadoLlegada: 'TARDE',
    });
  });

  it('a) el alumno inactivo', () => {
    expect(decidirAutorizacion(con({ alumnoInactivo: true }))).toEqual({ tipo: 'RECHAZO', codigo: 'ALUMNO_INACTIVO' });
  });

  it('b) ya tiene una asistencia hoy', () => {
    expect(decidirAutorizacion(con({ yaTieneAsistenciaAEsaHora: true }))).toEqual({
      tipo: 'RECHAZO',
      codigo: 'ASISTENCIA_YA_REGISTRADA',
    });
  });

  it('c) y d) sin matrícula del día: con un pago en verificación, PAGO_EN_VERIFICACION; sin él, MENSUALIDAD_NO_VIGENTE', () => {
    expect(decidirAutorizacion(con({ matricula: null, pagoEnVerificacion: true }))).toEqual({
      tipo: 'RECHAZO',
      codigo: 'PAGO_EN_VERIFICACION',
    });
    expect(decidirAutorizacion(con({ matricula: null }))).toEqual({
      tipo: 'RECHAZO',
      codigo: 'MENSUALIDAD_NO_VIGENTE',
    });
  });

  it('e) sin clases restantes: con las 12 usadas rechaza; con 11 usadas todavía registra', () => {
    expect(decidirAutorizacion(con({ matricula: { clasesTotales: 12, clasesUsadas: 12 } }))).toEqual({
      tipo: 'RECHAZO',
      codigo: 'SIN_CLASES_RESTANTES',
    });
    expect(decidirAutorizacion(con({ matricula: { clasesTotales: 12, clasesUsadas: 11 } })).tipo).toBe('REGISTRAR');
  });

  it('f) alguna sesión suya contiene «ahora»: EN_SU_HORARIO con la hora de esa sesión (el borde: a las 19:00:00 la suya ya terminó)', () => {
    expect(decidirAutorizacion(con({ ahora: instanteEnLima(HOY, '18:30') }))).toEqual({
      tipo: 'EN_SU_HORARIO',
      sesion: { horaInicio: '18:00', horaFin: '19:00' },
    });
    expect(decidirAutorizacion(con({ ahora: instanteEnLima(HOY, '19:00') })).tipo).toBe('REGISTRAR');
    expect(
      decidirAutorizacion(
        con({
          sesionesDeHoy: [
            { horaInicio: '08:00', horaFin: '09:00' },
            { horaInicio: '19:00', horaFin: '20:00' },
          ],
        }),
      ),
    ).toEqual({ tipo: 'EN_SU_HORARIO', sesion: { horaInicio: '19:00', horaFin: '20:00' } });
  });

  it('g) la clase no está en curso, con el motivo', () => {
    expect(decidirAutorizacion(con({ clase: { ...base.clase, activo: false } }))).toEqual({
      tipo: 'CLASE_NO_EN_CURSO',
      motivo: 'CLASE_INACTIVA',
    });
    expect(decidirAutorizacion(con({ clase: { ...base.clase, diaSemana: 2 } }))).toEqual({
      tipo: 'CLASE_NO_EN_CURSO',
      motivo: 'OTRO_DIA',
    });
    expect(decidirAutorizacion(con({ sesionesDeHoy: [], ahora: instanteEnLima(HOY, '17:00') }))).toEqual({
      tipo: 'CLASE_NO_EN_CURSO',
      motivo: 'NO_EMPIEZA',
    });
    expect(decidirAutorizacion(con({ ahora: instanteEnLima(HOY, '20:00') }))).toEqual({
      tipo: 'CLASE_NO_EN_CURSO',
      motivo: 'YA_TERMINO',
    });
  });

  it('h) la ocurrencia de C está cerrada', () => {
    expect(decidirAutorizacion(con({ claseCerrada: true }))).toEqual({ tipo: 'HORARIO_CERRADO' });
  });

  it('i) sin cupo: con 20 de 20 rechaza; con 19 de 20 registra', () => {
    expect(decidirAutorizacion(con({ ocupacion: 20 }))).toEqual({ tipo: 'SIN_CUPO' });
    expect(decidirAutorizacion(con({ ocupacion: 25 }))).toEqual({ tipo: 'SIN_CUPO' });
    expect(decidirAutorizacion(con({ ocupacion: 19 })).tipo).toBe('REGISTRAR');
  });

  it('el primer caso que aplica gana: cada paso gana a todos los que van después', () => {
    // Todo mal a la vez, de a hacia i: se quita un fallo por vez, empezando por el primero.
    const todoMal: EntradaDeLaAutorizacion = {
      ...base,
      ahora: instanteEnLima(HOY, '18:30'),
      alumnoInactivo: true,
      yaTieneAsistenciaAEsaHora: true,
      matricula: null,
      pagoEnVerificacion: true,
      claseCerrada: true,
      ocupacion: 20,
      clase: { ...base.clase, activo: false },
    };
    const orden = [
      decidirAutorizacion(todoMal),
      decidirAutorizacion({ ...todoMal, alumnoInactivo: false }),
      decidirAutorizacion({ ...todoMal, alumnoInactivo: false, yaTieneAsistenciaAEsaHora: false }),
      decidirAutorizacion({
        ...todoMal,
        alumnoInactivo: false,
        yaTieneAsistenciaAEsaHora: false,
        pagoEnVerificacion: false,
      }),
      decidirAutorizacion({
        ...todoMal,
        alumnoInactivo: false,
        yaTieneAsistenciaAEsaHora: false,
        matricula: { clasesTotales: 12, clasesUsadas: 12 },
      }),
      decidirAutorizacion({
        ...todoMal,
        alumnoInactivo: false,
        yaTieneAsistenciaAEsaHora: false,
        matricula: { clasesTotales: 12, clasesUsadas: 0 },
      }),
      decidirAutorizacion({
        ...todoMal,
        alumnoInactivo: false,
        yaTieneAsistenciaAEsaHora: false,
        matricula: { clasesTotales: 12, clasesUsadas: 0 },
        ahora: instanteEnLima(HOY, '19:30'),
      }),
      decidirAutorizacion({
        ...todoMal,
        alumnoInactivo: false,
        yaTieneAsistenciaAEsaHora: false,
        matricula: { clasesTotales: 12, clasesUsadas: 0 },
        ahora: instanteEnLima(HOY, '19:30'),
        clase: base.clase,
      }),
      decidirAutorizacion({
        ...todoMal,
        alumnoInactivo: false,
        yaTieneAsistenciaAEsaHora: false,
        matricula: { clasesTotales: 12, clasesUsadas: 0 },
        ahora: instanteEnLima(HOY, '19:30'),
        clase: base.clase,
        claseCerrada: false,
      }),
    ].map((decision) => (decision.tipo === 'RECHAZO' ? decision.codigo : decision.tipo));
    expect(orden).toEqual([
      'ALUMNO_INACTIVO',
      'ASISTENCIA_YA_REGISTRADA',
      'PAGO_EN_VERIFICACION',
      'MENSUALIDAD_NO_VIGENTE',
      'SIN_CLASES_RESTANTES',
      'EN_SU_HORARIO',
      'CLASE_NO_EN_CURSO',
      'HORARIO_CERRADO',
      'SIN_CUPO',
    ]);
  });
});
