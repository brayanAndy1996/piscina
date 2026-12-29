// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las particulares van de 06:00 a 21:00 (antes de 08:00 a 20:00).
import { afterEach, describe, expect, it } from 'vitest';
import { horaFinDe, horarioPermitido, instantesDeLaClase, motivoDeHorarioNoPermitido, sumarDias } from './horario';

const TZ_ORIGINAL = process.env['TZ'];

afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

describe('el horario permitido de una clase particular (criterio 1, DR-4)', () => {
  it.each([
    ['06:00', 30],
    ['08:00', 30],
    ['08:15', 45],
    ['20:00', 60],
    ['20:30', 30],
    ['19:00', 60],
    ['19:30', 30],
    ['18:00', 120],
  ])('%s con %i minutos se acepta', (hora, duracion) => {
    expect(horarioPermitido(hora, duracion)).toBe(true);
  });

  it.each([
    ['05:45', 60],
    ['10:10', 60],
    ['10:00:30', 60],
    ['9:00', 60],
    ['25:00', 60],
    ['20:15', 60],
    ['20:30', 60],
    ['19:15', 120],
    ['21:00', 30],
    ['23:45', 30],
    ['10:00', 15],
    ['10:00', 135],
    ['10:00', 50],
  ])('%s con %i minutos se rechaza', (hora, duracion) => {
    expect(horarioPermitido(hora, duracion)).toBe(false);
  });

  it('la hora de fin es la de inicio más la duración, sin dar la vuelta a medianoche', () => {
    expect(horaFinDe('19:00', 60)).toBe('20:00');
    expect(horaFinDe('08:15', 45)).toBe('09:00');
    expect(horaFinDe('09:30', 120)).toBe('11:30');
  });
});

describe('el inicio y el fin de la clase en America/Lima (criterio 9)', () => {
  it('la clase de las 19:00 del 1/12/2026 empieza a las 00:00 UTC del 2/12 y termina a la 01:00', () => {
    const { inicio, fin } = instantesDeLaClase('2026-12-01', '19:00', 60);

    expect(inicio.toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(fin.toISOString()).toBe('2026-12-02T01:00:00.000Z');
  });

  it.each(['Asia/Tokyo', 'Pacific/Kiritimati', 'America/New_York', 'UTC'])(
    'no depende de la zona del proceso (TZ=%s)',
    (zona) => {
      process.env['TZ'] = zona;

      const { inicio, fin } = instantesDeLaClase('2026-12-01', '09:00', 90);

      expect(inicio.toISOString()).toBe('2026-12-01T14:00:00.000Z');
      expect(fin.toISOString()).toBe('2026-12-01T15:30:00.000Z');
    },
  );

  it.each(['Asia/Tokyo', 'UTC'])(
    'la clase de las 09:00 del 1/12/2026 se acepta un milisegundo antes de su inicio y es PASADO a la hora exacta (TZ=%s)',
    (zona) => {
      process.env['TZ'] = zona;

      expect(motivoDeHorarioNoPermitido('2026-12-01', '09:00', new Date('2026-12-01T13:59:59.999Z'))).toBeNull();
      expect(motivoDeHorarioNoPermitido('2026-12-01', '09:00', new Date('2026-12-01T14:00:00.000Z'))).toBe('PASADO');
    },
  );

  it('la clase de las 19:00 del 1/12/2026 se acepta hasta las 23:59:59.999Z (en UTC ya es el 2/12 a las 00:00 en el siguiente milisegundo)', () => {
    process.env['TZ'] = 'Asia/Tokyo';

    expect(motivoDeHorarioNoPermitido('2026-12-01', '19:00', new Date('2026-12-01T23:59:59.999Z'))).toBeNull();
    expect(motivoDeHorarioNoPermitido('2026-12-01', '19:00', new Date('2026-12-02T00:00:00.000Z'))).toBe('PASADO');
  });

  it('un día anterior es PASADO y una fecha a más de 366 días de hoy en Lima es DEMASIADO_LEJOS', () => {
    const ahora = new Date('2026-11-11T15:00:00.000Z');

    expect(motivoDeHorarioNoPermitido('2026-11-10', '10:00', ahora)).toBe('PASADO');
    expect(motivoDeHorarioNoPermitido('2027-11-12', '10:00', ahora)).toBeNull();
    expect(motivoDeHorarioNoPermitido('2027-11-13', '10:00', ahora)).toBe('DEMASIADO_LEJOS');
  });

  it('«hoy» es el día de Lima: pasada la medianoche de Lima el límite de 366 días se corre un día', () => {
    expect(motivoDeHorarioNoPermitido('2027-11-12', '10:00', new Date('2026-11-12T04:59:59.999Z'))).toBeNull();
    expect(motivoDeHorarioNoPermitido('2027-11-13', '10:00', new Date('2026-11-12T04:59:59.999Z'))).toBe(
      'DEMASIADO_LEJOS',
    );
    expect(motivoDeHorarioNoPermitido('2027-11-13', '10:00', new Date('2026-11-12T05:00:00.000Z'))).toBeNull();
  });

  it('suma días del calendario a través de los cambios de mes, de año y del 29 de febrero', () => {
    expect(sumarDias('2026-12-30', 3)).toBe('2027-01-02');
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29');
    expect(sumarDias('2027-02-28', 1)).toBe('2027-03-01');
    expect(sumarDias('2026-11-11', 366)).toBe('2027-11-12');
  });
});
