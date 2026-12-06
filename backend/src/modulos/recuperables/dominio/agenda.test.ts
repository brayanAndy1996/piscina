import { describe, expect, it } from 'vitest';
import {
  cierreDeLaOcurrencia,
  claseEnLaOferta,
  cuposRestantesDelDia,
  cupoDelDia,
  decidirAgenda,
  decidirCancelacion,
  estadoVisibleDeLaAgendada,
  type EntradaDeAgendar,
  motivoHorarioNoPermitido,
  motivoNoDisponible,
  ofertaPermitida,
} from './agenda';

// «Ahora»: miércoles 9/12/2026 a las 10:00 de Lima (15:00 UTC). La clase de los lunes de 19:00 a 20:00 del 14/12/2026 empieza a las 2026-12-15T00:00:00.000Z.
const AHORA = new Date('2026-12-09T15:00:00.000Z');
const HOY = '2026-12-09';
const LUNES_14 = '2026-12-14';

const clase = (sobre: Partial<EntradaDeAgendar<never>['clase']> = {}): EntradaDeAgendar<never>['clase'] => ({
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '19:00',
  horaFin: '20:00',
  activo: true,
  aforo: 20,
  ...sobre,
});

const cierreDe = (horaInicio: string, horaFin: string) => ({
  id: 'c1',
  fecha: LUNES_14,
  todoElDia: false,
  horaInicio,
  horaFin,
});

const entrada = (sobre: Partial<EntradaDeAgendar<ReturnType<typeof cierreDe>>> = {}) =>
  ({
    alumnoInactivo: false,
    habilitacion: { estado: 'VIGENTE', cantidad: 2, usadas: 0, fechaLimite: '2026-12-31' },
    apartadas: 0,
    ahora: AHORA,
    hoy: HOY,
    fecha: LUNES_14,
    clase: clase(),
    nivelDelAlumno: 'BASICO',
    cierres: [],
    sesionDelDia: null,
    ocupacion: { matriculas: 0, agendadas: 0, reservas: 0, esMesSiguiente: false },
    ...sobre,
  }) satisfies EntradaDeAgendar<ReturnType<typeof cierreDe>>;

describe('el cupo de una clase un día (criterio 21)', () => {
  it('aforo menos matrículas del mes y menos agendadas del día', () => {
    expect(cupoDelDia(20, { matriculas: 19, agendadas: 0, reservas: 0, esMesSiguiente: false })).toBe(1);
    expect(cupoDelDia(20, { matriculas: 19, agendadas: 1, reservas: 0, esMesSiguiente: false })).toBe(0);
  });

  it('las reservas de prioridad solo restan en el mes siguiente', () => {
    expect(cupoDelDia(20, { matriculas: 10, agendadas: 0, reservas: 4, esMesSiguiente: false })).toBe(10);
    expect(cupoDelDia(20, { matriculas: 10, agendadas: 0, reservas: 4, esMesSiguiente: true })).toBe(6);
  });

  it('lo que se muestra nunca es negativo, aunque se haya bajado el aforo', () => {
    const ocupacion = { matriculas: 22, agendadas: 0, reservas: 0, esMesSiguiente: false };
    expect(cupoDelDia(20, ocupacion)).toBe(-2);
    expect(cuposRestantesDelDia(20, ocupacion)).toBe(0);
  });
});

describe('por qué una habilitación no admite una agenda (criterio 25)', () => {
  const h = (
    sobre: Partial<Parameters<typeof motivoNoDisponible>[0]> = {},
  ): Parameters<typeof motivoNoDisponible>[0] => ({
    estado: 'VIGENTE',
    cantidad: 2,
    usadas: 0,
    fechaLimite: '2026-12-31',
    ...sobre,
  });

  it('con lugar y fecha dentro del límite, ninguno', () => {
    expect(motivoNoDisponible(h(), 0, HOY, LUNES_14)).toBeNull();
    expect(motivoNoDisponible(h({ fechaLimite: LUNES_14 }), 0, HOY, LUNES_14)).toBeNull();
  });

  it('el orden es ANULADA, VENCIDA, SIN_DISPONIBLES y FECHA_LIMITE', () => {
    expect(motivoNoDisponible(h({ estado: 'ANULADA', usadas: 2 }), 0, HOY, LUNES_14)).toBe('ANULADA');
    expect(motivoNoDisponible(h({ fechaLimite: '2026-12-08', usadas: 2 }), 0, HOY, '2026-12-21')).toBe('VENCIDA');
    expect(motivoNoDisponible(h({ fechaLimite: '2026-12-15', usadas: 2 }), 0, HOY, '2026-12-21')).toBe(
      'SIN_DISPONIBLES',
    );
    expect(motivoNoDisponible(h({ fechaLimite: '2026-12-15' }), 0, HOY, '2026-12-21')).toBe('FECHA_LIMITE');
  });

  it('las agendadas que apartan restan: con 1 de 1 apartada ya no hay disponibles', () => {
    expect(motivoNoDisponible(h({ cantidad: 1 }), 1, HOY, LUNES_14)).toBe('SIN_DISPONIBLES');
    expect(motivoNoDisponible(h({ cantidad: 2, usadas: 1 }), 1, HOY, LUNES_14)).toBe('SIN_DISPONIBLES');
    expect(motivoNoDisponible(h({ cantidad: 2 }), 1, HOY, LUNES_14)).toBeNull();
  });
});

describe('el horario permitido, en America/Lima (criterios 25 y 27)', () => {
  it('se acepta un milisegundo antes del inicio y es PASADO desde el inicio', () => {
    expect(motivoHorarioNoPermitido(clase(), LUNES_14, new Date('2026-12-14T23:59:59.999Z'))).toBeNull();
    expect(motivoHorarioNoPermitido(clase(), LUNES_14, new Date('2026-12-15T00:00:00.000Z'))).toBe('PASADO');
  });

  it('PASADO gana a DIA_DE_LA_SEMANA y este a CLASE_INACTIVA', () => {
    expect(motivoHorarioNoPermitido(clase({ activo: false }), '2026-12-08', AHORA)).toBe('PASADO');
    expect(motivoHorarioNoPermitido(clase({ activo: false }), '2026-12-15', AHORA)).toBe('DIA_DE_LA_SEMANA');
    expect(motivoHorarioNoPermitido(clase({ activo: false }), LUNES_14, AHORA)).toBe('CLASE_INACTIVA');
  });

  it('no depende de la zona del proceso: la hora de una clase de las 19:00 es la de Lima', () => {
    const antes = process.env['TZ'];
    process.env['TZ'] = 'Asia/Tokyo';
    try {
      expect(motivoHorarioNoPermitido(clase(), LUNES_14, new Date('2026-12-14T23:59:59.999Z'))).toBeNull();
      expect(motivoHorarioNoPermitido(clase(), LUNES_14, new Date('2026-12-15T00:00:00.000Z'))).toBe('PASADO');
    } finally {
      if (antes === undefined) delete process.env['TZ'];
      else process.env['TZ'] = antes;
    }
  });
});

describe('la decisión de agendar (criterio 25)', () => {
  it('agenda cuando todo está en orden', () => {
    expect(decidirAgenda(entrada())).toEqual({ tipo: 'AGENDAR' });
  });

  it('el alumno inactivo gana a todo', () => {
    const decision = decidirAgenda(
      entrada({ alumnoInactivo: true, habilitacion: { estado: 'ANULADA', cantidad: 1, usadas: 1, fechaLimite: HOY } }),
    );
    expect(decision).toEqual({ tipo: 'RECHAZO', rechazo: { codigo: 'ALUMNO_INACTIVO' } });
  });

  it('el orden: habilitación, horario, nivel, cierre, sesión del día y cupo', () => {
    const llena = { matriculas: 20, agendadas: 0, reservas: 0, esMesSiguiente: false };
    const sesion = { tipo: 'NORMAL', horaInicio: '18:00', horaFin: '19:00' } as const;
    const cierre = cierreDe('19:00', '20:00');
    const todo = entrada({
      habilitacion: { estado: 'VIGENTE', cantidad: 1, usadas: 1, fechaLimite: '2026-12-31' },
      clase: clase({ activo: false, nivel: 'INTERMEDIO' }),
      cierres: [cierre],
      sesionDelDia: sesion,
      ocupacion: llena,
    });
    const codigos: string[] = [];
    const paso = (sobre: Parameters<typeof entrada>[0]) => {
      const decision = decidirAgenda(entrada(sobre));
      codigos.push(decision.tipo === 'RECHAZO' ? decision.rechazo.codigo : 'AGENDAR');
    };
    paso(todo);
    paso({ ...todo, habilitacion: entrada().habilitacion });
    paso({ ...todo, habilitacion: entrada().habilitacion, clase: clase({ nivel: 'INTERMEDIO' }) });
    paso({ ...todo, habilitacion: entrada().habilitacion, clase: clase() });
    paso({ ...todo, habilitacion: entrada().habilitacion, clase: clase(), cierres: [] });
    paso({ ...todo, habilitacion: entrada().habilitacion, clase: clase(), cierres: [], sesionDelDia: null });
    expect(codigos).toEqual([
      'RECUPERABLE_NO_DISPONIBLE',
      'HORARIO_NO_PERMITIDO',
      'NIVEL_DISTINTO',
      'HORARIO_CERRADO',
      'ALUMNO_CON_SESION_ESE_DIA',
      'SIN_CUPO',
    ]);
  });

  it('el rechazo por cierre lleva el cierre y el de la sesión, la sesión', () => {
    const cierre = cierreDe('19:30', '20:30');
    expect(decidirAgenda(entrada({ cierres: [cierre] }))).toEqual({
      tipo: 'RECHAZO',
      rechazo: { codigo: 'HORARIO_CERRADO', cierre },
    });
    const sesion = { tipo: 'AGENDADA', horaInicio: '19:00', horaFin: '20:00' } as const;
    expect(decidirAgenda(entrada({ sesionDelDia: sesion }))).toEqual({
      tipo: 'RECHAZO',
      rechazo: { codigo: 'ALUMNO_CON_SESION_ESE_DIA', sesion },
    });
  });

  it('un cierre que termina cuando empieza la clase (o empieza cuando termina) no la cierra', () => {
    expect(cierreDeLaOcurrencia(LUNES_14, clase(), [cierreDe('18:00', '19:00')])).toBeNull();
    expect(cierreDeLaOcurrencia(LUNES_14, clase(), [cierreDe('20:00', '21:00')])).toBeNull();
    expect(cierreDeLaOcurrencia(LUNES_14, clase(), [cierreDe('18:59', '19:01')])).not.toBeNull();
  });
});

describe('la oferta del día (criterio 24)', () => {
  const h = { estado: 'VIGENTE', cantidad: 2, usadas: 0, fechaLimite: '2026-12-15' } as const;

  it('está permitida entre hoy y la fecha límite, ambos incluidos', () => {
    expect(ofertaPermitida(h, 0, HOY, HOY)).toBe(true);
    expect(ofertaPermitida(h, 0, HOY, '2026-12-15')).toBe(true);
    expect(ofertaPermitida(h, 0, HOY, '2026-12-08')).toBe(false);
    expect(ofertaPermitida(h, 0, HOY, '2026-12-16')).toBe(false);
  });

  it('está vacía sin disponibles o con la habilitación anulada', () => {
    expect(ofertaPermitida({ ...h, usadas: 2 }, 0, HOY, LUNES_14)).toBe(false);
    expect(ofertaPermitida(h, 2, HOY, LUNES_14)).toBe(false);
    expect(ofertaPermitida({ ...h, estado: 'ANULADA' }, 0, HOY, LUNES_14)).toBe(false);
  });

  it('una clase entra si es activa, del día y del nivel, sin empezar ni estar cerrada', () => {
    expect(claseEnLaOferta(clase(), 'BASICO', LUNES_14, AHORA, [])).toBe(true);
    expect(claseEnLaOferta(clase({ nivel: 'AVANZADO' }), 'BASICO', LUNES_14, AHORA, [])).toBe(false);
    expect(claseEnLaOferta(clase({ activo: false }), 'BASICO', LUNES_14, AHORA, [])).toBe(false);
    expect(claseEnLaOferta(clase(), 'BASICO', LUNES_14, AHORA, [cierreDe('19:00', '20:00')])).toBe(false);
    expect(claseEnLaOferta(clase({ diaSemana: 3, horaInicio: '10:00' }), 'BASICO', HOY, AHORA, [])).toBe(false);
  });
});

describe('el estado visible de la agendada (criterio 24)', () => {
  const a = (sobre: Partial<Parameters<typeof estadoVisibleDeLaAgendada>[0]> = {}) => ({
    estado: 'AGENDADA' as const,
    asistida: false,
    fecha: LUNES_14,
    horaFin: '20:00',
    ...sobre,
  });

  it('PENDIENTE antes de que termine su clase y FALTA desde el fin, sin asistencia', () => {
    expect(estadoVisibleDeLaAgendada(a(), new Date('2026-12-15T00:59:59.999Z'))).toBe('PENDIENTE');
    expect(estadoVisibleDeLaAgendada(a(), new Date('2026-12-15T01:00:00.000Z'))).toBe('FALTA');
  });

  it('ASISTIDA y CANCELADA no dependen de la hora', () => {
    expect(estadoVisibleDeLaAgendada(a({ asistida: true }), new Date('2030-01-01T00:00:00.000Z'))).toBe('ASISTIDA');
    expect(estadoVisibleDeLaAgendada(a({ estado: 'CANCELADA' }), AHORA)).toBe('CANCELADA');
  });
});

describe('la decisión de cancelar (criterio 26)', () => {
  const a = (sobre: Partial<Parameters<typeof decidirCancelacion>[0]> = {}) => ({
    estado: 'AGENDADA' as const,
    asistida: false,
    fecha: LUNES_14,
    horaInicio: '19:00',
    ...sobre,
  });

  it('cancela hasta un milisegundo antes del inicio y después responde RECUPERACION_YA_EMPEZO', () => {
    expect(decidirCancelacion(a(), new Date('2026-12-14T23:59:59.999Z'))).toEqual({ tipo: 'CANCELAR' });
    expect(decidirCancelacion(a(), new Date('2026-12-15T00:00:00.000Z'))).toEqual({
      tipo: 'RECHAZO',
      codigo: 'RECUPERACION_YA_EMPEZO',
    });
  });

  it('ya cancelada gana a todo y asistida gana a «ya empezó»', () => {
    const tarde = new Date('2026-12-20T00:00:00.000Z');
    expect(decidirCancelacion(a({ estado: 'CANCELADA', asistida: true }), tarde)).toEqual({ tipo: 'YA_CANCELADA' });
    expect(decidirCancelacion(a({ asistida: true }), tarde)).toEqual({
      tipo: 'RECHAZO',
      codigo: 'RECUPERACION_ASISTIDA',
    });
  });
});
