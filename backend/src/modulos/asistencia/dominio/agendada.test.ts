import { describe, expect, it } from 'vitest';
import { elegirSesion, esAsistenciaDeLaSesion, type SesionParaElegir } from './sesiones';
import { decidirMarcado, decidirPosterior, type EntradaDeLaDecision, type EntradaDelPosterior } from './validaciones';

// Pruebas del dominio de la recuperación agendada en el marcado (018b, criterios 28, 30 y 34). No protegidas: las del criterio mismo son las de integración.

const DIA = '2026-12-14';
const LUNES_19_05 = new Date('2026-12-15T00:05:00.000Z');

describe('elegirSesion con una agendada', () => {
  const normal = (incluida: boolean): SesionParaElegir => ({
    id: 'n',
    tipo: 'NORMAL',
    hora_inicio: '19:00',
    hora_fin: '20:00',
    incluida,
  });
  const agendada: SesionParaElegir = { id: 'a', tipo: 'AGENDADA', hora_inicio: '19:00', hora_fin: '20:00' };

  it('a la misma hora gana la clase normal incluida', () => {
    expect(elegirSesion([normal(true), agendada], DIA, LUNES_19_05)?.id).toBe('n');
  });

  it('una clase normal no incluida cede ante la agendada de la misma hora', () => {
    expect(elegirSesion([normal(false), agendada], DIA, LUNES_19_05)?.id).toBe('a');
  });

  it('sola, una clase normal no incluida se queda (el marcado responderá CLASE_NO_INCLUIDA)', () => {
    expect(elegirSesion([normal(false)], DIA, LUNES_19_05)?.id).toBe('n');
  });

  it('045a: la asistencia de una agendada es la de su hora', () => {
    expect(esAsistenciaDeLaSesion({ tipo: 'RECUPERACION', hora_inicio: '19:00' }, agendada)).toBe(true);
    expect(esAsistenciaDeLaSesion({ tipo: 'RECUPERACION', hora_inicio: '17:00' }, agendada)).toBe(false);
  });
});

describe('decidirMarcado con una sesión agendada', () => {
  const base: EntradaDeLaDecision = {
    ahora: LUNES_19_05,
    hoy: DIA,
    toleranciaMinutos: 10,
    alumnoInactivo: false,
    yaMarcoHoy: false,
    matricula: null,
    pagoEnVerificacion: true,
    claseDeHoy: { horaInicio: '19:00', horaFin: '20:00' },
    sesionAgendada: true,
  };

  it('no mira la mensualidad: sin matrícula y con un pago en verificación registra puntual', () => {
    expect(decidirMarcado(base)).toEqual({ tipo: 'REGISTRAR', estadoLlegada: 'PUNTUAL' });
  });

  it('no aplica SIN_CLASES_RESTANTES ni CLASE_NO_INCLUIDA de una matrícula', () => {
    const agotada = { clasesTotales: 12, clasesUsadas: 12, creadaEn: new Date('2026-12-15T00:30:00.000Z') };
    expect(decidirMarcado({ ...base, matricula: agotada, pagoEnVerificacion: false })).toEqual({
      tipo: 'REGISTRAR',
      estadoLlegada: 'PUNTUAL',
    });
  });

  it('valen ALUMNO_INACTIVO, ASISTENCIA_YA_REGISTRADA, FUERA_DE_HORARIO y CLASE_CERRADA, en ese orden', () => {
    expect(decidirMarcado({ ...base, alumnoInactivo: true, yaMarcoHoy: true })).toMatchObject({
      codigo: 'ALUMNO_INACTIVO',
    });
    expect(decidirMarcado({ ...base, yaMarcoHoy: true })).toMatchObject({ codigo: 'ASISTENCIA_YA_REGISTRADA' });
    expect(decidirMarcado({ ...base, ahora: new Date('2026-12-15T01:00:00.000Z') })).toMatchObject({
      codigo: 'FUERA_DE_HORARIO',
    });
    expect(decidirMarcado({ ...base, claseCerrada: true })).toMatchObject({ codigo: 'CLASE_CERRADA' });
  });

  it('sin la marca de agendada vale la mensualidad de la 009', () => {
    expect(decidirMarcado({ ...base, sesionAgendada: false })).toMatchObject({ codigo: 'PAGO_EN_VERIFICACION' });
  });

  describe('la defensa SIN_CLASES_RESTANTES del criterio 43 (DT-28)', () => {
    it('con la habilitación sin unidades responde SIN_CLASES_RESTANTES', () => {
      expect(decidirMarcado({ ...base, agendadaSinUnidades: true })).toMatchObject({
        tipo: 'RECHAZO',
        codigo: 'SIN_CLASES_RESTANTES',
      });
    });

    it('se decide al final: ALUMNO_INACTIVO, ASISTENCIA_YA_REGISTRADA, FUERA_DE_HORARIO y CLASE_CERRADA ganan', () => {
      const sinUnidades = { ...base, agendadaSinUnidades: true };
      expect(decidirMarcado({ ...sinUnidades, alumnoInactivo: true })).toMatchObject({ codigo: 'ALUMNO_INACTIVO' });
      expect(decidirMarcado({ ...sinUnidades, yaMarcoHoy: true })).toMatchObject({
        codigo: 'ASISTENCIA_YA_REGISTRADA',
      });
      expect(decidirMarcado({ ...sinUnidades, ahora: new Date('2026-12-15T01:00:00.000Z') })).toMatchObject({
        codigo: 'FUERA_DE_HORARIO',
      });
      expect(decidirMarcado({ ...sinUnidades, claseCerrada: true })).toMatchObject({ codigo: 'CLASE_CERRADA' });
    });

    it('sin la marca de agendada no cambia nada: la mensualidad de la 009 decide', () => {
      expect(decidirMarcado({ ...base, sesionAgendada: false, agendadaSinUnidades: true })).toMatchObject({
        codigo: 'PAGO_EN_VERIFICACION',
      });
    });
  });
});

describe('decidirPosterior con una sesión agendada', () => {
  const base: EntradaDelPosterior = {
    ahora: new Date('2026-12-15T01:30:00.000Z'),
    hoy: DIA,
    fecha: DIA,
    horaLlegada: '19:05',
    toleranciaMinutos: 10,
    alumnoInactivo: false,
    yaTieneAsistencia: false,
    matricula: null,
    clase: { horaInicio: '19:00', horaFin: '20:00' },
    sesionAgendada: { cantidad: 2, usadas: 0, apartadas: 0 },
  };

  it('no exige mensualidad y registra con la hora de llegada', () => {
    expect(decidirPosterior(base)).toEqual({
      tipo: 'REGISTRAR',
      estadoLlegada: 'PUNTUAL',
      llegadaEn: new Date('2026-12-15T00:05:00.000Z'),
    });
  });

  it('SIN_CLASES_RESTANTES: usadas más apartadas por otras agendadas alcanzan la cantidad', () => {
    expect(decidirPosterior({ ...base, sesionAgendada: { cantidad: 2, usadas: 1, apartadas: 1 } })).toMatchObject({
      codigo: 'SIN_CLASES_RESTANTES',
    });
    expect(decidirPosterior({ ...base, sesionAgendada: { cantidad: 2, usadas: 1, apartadas: 0 } }).tipo).toBe(
      'REGISTRAR',
    );
  });

  it('antes de las unidades valen la fecha, el inactivo y la asistencia ya registrada; después, la clase sin terminar y la hora fuera', () => {
    expect(decidirPosterior({ ...base, alumnoInactivo: true })).toMatchObject({ codigo: 'ALUMNO_INACTIVO' });
    expect(decidirPosterior({ ...base, yaTieneAsistencia: true })).toMatchObject({
      codigo: 'ASISTENCIA_YA_REGISTRADA',
    });
    expect(decidirPosterior({ ...base, ahora: new Date('2026-12-15T00:59:59.999Z') })).toMatchObject({
      codigo: 'CLASE_NO_TERMINADA',
    });
    expect(decidirPosterior({ ...base, horaLlegada: '20:00' })).toMatchObject({ codigo: 'HORA_FUERA_DE_LA_CLASE' });
  });
});

describe('una clase extra (045a, criterio 14)', () => {
  const matricula = { clasesTotales: 12, clasesUsadas: 0, creadaEn: new Date('2026-12-15T00:30:00.000Z') };
  const base: EntradaDeLaDecision = {
    ahora: LUNES_19_05,
    hoy: DIA,
    toleranciaMinutos: 10,
    alumnoInactivo: false,
    yaMarcoHoy: false,
    matricula,
    pagoEnVerificacion: false,
    claseDeHoy: { horaInicio: '19:00', horaFin: '20:00' },
    claseExtra: true,
  };

  it('no mira CLASE_NO_INCLUIDA (creada la matrícula después de empezar), pero sí la mensualidad y las clases', () => {
    expect(decidirMarcado(base).tipo).toBe('REGISTRAR');
    expect(decidirMarcado({ ...base, claseExtra: false })).toMatchObject({ codigo: 'CLASE_NO_INCLUIDA' });
    expect(decidirMarcado({ ...base, matricula: null })).toMatchObject({ codigo: 'MENSUALIDAD_NO_VIGENTE' });
    expect(decidirMarcado({ ...base, matricula: { ...matricula, clasesUsadas: 12 } })).toMatchObject({
      codigo: 'SIN_CLASES_RESTANTES',
    });
  });
});
