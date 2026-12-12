// Pruebas de la hora de Lima de los escenarios (spec 026, criterio 30 y casos límite): la franja en curso, la franja pico sembrada, la
// medianoche y el fin de mes, siempre en America/Lima y sin depender de la zona de quien corre.
import { describe, expect, it } from 'vitest';
import {
  comprobarCajaYMes,
  comprobarFranjaPico,
  enLima,
  franjaEnCurso,
  horaParaSembrarYCorrerQr,
  minutosParaFinDeMes,
  minutosParaMedianoche,
} from '../../carga/lib/hora.mjs';

// Lima es UTC-5 todo el año: 10:05 en Lima es 15:05 UTC. El 11 de diciembre de 2026 es viernes.
const lima = (fecha, hora, minuto = 0, segundo = 0) =>
  new Date(
    `${fecha}T${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}:${String(segundo).padStart(2, '0')}-05:00`,
  );

describe('enLima', () => {
  it('da la fecha, la hora y el día de la semana de Lima aunque el servidor esté en UTC', () => {
    const l = enLima(new Date('2026-12-11T03:30:00Z'));
    expect(l).toMatchObject({ fecha: '2026-12-10', hora: 22, minuto: 30, diaSemana: 4 });
  });

  it('el domingo es 7 y la medianoche es la hora 0', () => {
    expect(enLima(lima('2026-12-13', 0, 0)).diaSemana).toBe(7);
    expect(enLima(lima('2026-12-13', 0, 0)).hora).toBe(0);
  });
});

describe('franjaEnCurso', () => {
  it('lunes a sábado de 08:00 a 19:59 hay una franja con los minutos que le quedan', () => {
    expect(franjaEnCurso(lima('2026-12-11', 10, 5))).toMatchObject({ hora: 10, diaSemana: 5, fecha: '2026-12-11' });
    expect(franjaEnCurso(lima('2026-12-11', 10, 5)).minutosRestantes).toBeCloseTo(55, 5);
    expect(franjaEnCurso(lima('2026-12-11', 8, 0))).not.toBeNull();
    expect(franjaEnCurso(lima('2026-12-11', 19, 59))).not.toBeNull();
  });

  it('no hay franja antes de las 08:00, desde las 20:00 ni el domingo', () => {
    expect(franjaEnCurso(lima('2026-12-11', 7, 59))).toBeNull();
    expect(franjaEnCurso(lima('2026-12-11', 20, 0))).toBeNull();
    expect(franjaEnCurso(lima('2026-12-13', 10, 0))).toBeNull();
  });
});

describe('horaParaSembrarYCorrerQr', () => {
  it('sirve con una franja en curso y al menos 20 minutos por delante', () => {
    expect(horaParaSembrarYCorrerQr(lima('2026-12-11', 10, 5)).ok).toBe(true);
    expect(horaParaSembrarYCorrerQr(lima('2026-12-11', 19, 40, 0)).ok).toBe(true);
  });

  it('se niega con menos de 20 minutos, fuera de horario y en domingo, y dice la hora de Lima', () => {
    for (const instante of [
      lima('2026-12-11', 19, 41),
      lima('2026-12-11', 7, 30),
      lima('2026-12-13', 10, 0),
      lima('2026-12-11', 22, 18),
    ]) {
      const r = horaParaSembrarYCorrerQr(instante);
      expect(r.ok).toBe(false);
      expect(r.mensaje).toContain('hora de Lima');
      expect(r.mensaje).toContain('19:40');
      expect(r.mensaje).not.toContain('son las');
    }
    expect(horaParaSembrarYCorrerQr(lima('2026-12-11', 0, 1)).mensaje).toContain('ahora es viernes 00:01');
  });
});

describe('comprobarFranjaPico (criterio 30)', () => {
  const franja = { diaSemana: 5, hora: 10, fecha: '2026-12-11' };

  it('sirve dentro de la franja con al menos 15 minutos', () => {
    const r = comprobarFranjaPico(lima('2026-12-11', 10, 20), franja);
    expect(r.ok).toBe(true);
    expect(r.minutosRestantes).toBeCloseTo(40, 5);
    expect(comprobarFranjaPico(lima('2026-12-11', 10, 45, 0), franja).ok).toBe(true);
  });

  it('se niega con menos de 15 minutos, antes de la franja, en otra hora u otro día', () => {
    expect(comprobarFranjaPico(lima('2026-12-11', 10, 46), franja).ok).toBe(false);
    expect(comprobarFranjaPico(lima('2026-12-11', 9, 50), franja).ok).toBe(false);
    expect(comprobarFranjaPico(lima('2026-12-11', 11, 5), franja).ok).toBe(false);
    expect(comprobarFranjaPico(lima('2026-12-12', 10, 5), franja).ok).toBe(false);
  });

  it('la siembra sin franja pico se niega y explica cuándo sembrar', () => {
    const r = comprobarFranjaPico(lima('2026-12-11', 22, 0), null);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toContain('19:40');
  });
});

describe('medianoche y fin de mes de Lima', () => {
  it('cuenta los minutos que faltan', () => {
    expect(minutosParaMedianoche(lima('2026-12-11', 23, 0))).toBeCloseTo(60, 5);
    expect(minutosParaMedianoche(lima('2026-12-11', 23, 15, 30))).toBeCloseTo(44.5, 5);
    expect(minutosParaFinDeMes(lima('2026-12-31', 22, 0))).toBeCloseTo(120, 5);
    expect(minutosParaFinDeMes(lima('2026-12-30', 22, 0))).toBeCloseTo(120 + 24 * 60, 5);
  });

  it('un escenario con caja no empieza con menos de 45 minutos para la medianoche ni menos de 2 horas para el fin de mes', () => {
    expect(comprobarCajaYMes(lima('2026-12-11', 23, 16)).ok).toBe(false);
    expect(comprobarCajaYMes(lima('2026-12-11', 23, 10)).ok).toBe(true);
    expect(comprobarCajaYMes(lima('2026-12-31', 22, 1)).ok).toBe(false);
    expect(comprobarCajaYMes(lima('2026-12-15', 10, 0)).ok).toBe(true);
  });
});
