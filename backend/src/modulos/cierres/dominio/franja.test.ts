import { afterEach, describe, expect, it } from 'vitest';
import { ocurrenciaCerrada } from './afectacion';
import { diasEntre, sumarDias, sumarDiasAcotado } from './calendario';
import { intervaloDelCierre, inicioDelCierre, seCruzan, type FranjaDeCierre } from './franja';
import { cierreYaEmpezo, motivoDeCierreNoPermitido } from './permitido';

const TZ_ORIGINAL = process.env['TZ'];

afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

const ZONAS = ['UTC', 'Asia/Tokyo', 'America/Lima', 'Pacific/Kiritimati'];

const franja = (fecha: string, horaInicio: string, horaFin: string): FranjaDeCierre => ({
  fecha,
  todoElDia: false,
  horaInicio,
  horaFin,
});
const todoElDia = (fecha: string): FranjaDeCierre => ({ fecha, todoElDia: true, horaInicio: null, horaFin: null });

describe.each(ZONAS)('la franja de un cierre en Lima, con el proceso en TZ=%s (criterios 7, 8 y 13)', (zona) => {
  it('una franja va de fecha + hora de inicio a fecha + hora de fin en America/Lima', () => {
    process.env['TZ'] = zona;

    const intervalo = intervaloDelCierre(franja('2026-12-07', '19:00', '20:00'));

    expect(intervalo.inicio.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(intervalo.fin.toISOString()).toBe('2026-12-08T01:00:00.000Z');
  });

  it('todo el día va de las 00:00 de la fecha a las 00:00 del día siguiente, en Lima', () => {
    process.env['TZ'] = zona;

    const intervalo = intervaloDelCierre(todoElDia('2026-12-31'));

    expect(intervalo.inicio.toISOString()).toBe('2026-12-31T05:00:00.000Z');
    expect(intervalo.fin.toISOString()).toBe('2027-01-01T05:00:00.000Z');
    expect(inicioDelCierre(todoElDia('2026-12-31')).toISOString()).toBe('2026-12-31T05:00:00.000Z');
  });

  it.each([
    ['la franja de las 10:00 del 7/12', franja('2026-12-07', '10:00', '11:00'), '2026-12-07T14:59:59.999Z', null],
    ['la franja de las 10:00 del 7/12', franja('2026-12-07', '10:00', '11:00'), '2026-12-07T15:00:00.000Z', 'PASADO'],
    ['la franja de las 19:00 del 7/12', franja('2026-12-07', '19:00', '20:00'), '2026-12-07T23:59:59.999Z', null],
    ['la franja de las 19:00 del 7/12', franja('2026-12-07', '19:00', '20:00'), '2026-12-08T00:00:00.000Z', 'PASADO'],
    ['todo el día del 8/12', todoElDia('2026-12-08'), '2026-12-08T04:59:59.999Z', null],
    ['todo el día del 8/12', todoElDia('2026-12-08'), '2026-12-08T05:00:00.000Z', 'PASADO'],
  ])('%s con «ahora» %s: %s', (_nombre, cierre, ahora, esperado) => {
    process.env['TZ'] = zona;

    expect(motivoDeCierreNoPermitido(cierre, new Date(ahora))).toBe(esperado);
  });

  it('hasta 366 días después de hoy en Lima se permite y un día más es DEMASIADO_LEJOS', () => {
    process.env['TZ'] = zona;
    const ahora = new Date('2026-11-11T15:00:00.000Z');

    expect(motivoDeCierreNoPermitido(todoElDia('2027-11-12'), ahora)).toBeNull();
    expect(motivoDeCierreNoPermitido(todoElDia('2027-11-13'), ahora)).toBe('DEMASIADO_LEJOS');
  });

  it('«hoy» es el de Lima: a las 23:30 de Lima del 11/11 (04:30 UTC del 12/11) el tope sigue contando desde el 11/11', () => {
    process.env['TZ'] = zona;
    const ahora = new Date('2026-11-12T04:30:00.000Z');

    expect(motivoDeCierreNoPermitido(todoElDia('2027-11-12'), ahora)).toBeNull();
    expect(motivoDeCierreNoPermitido(todoElDia('2027-11-13'), ahora)).toBe('DEMASIADO_LEJOS');
  });

  it('un cierre ya empezó cuando su inicio no es posterior a «ahora»', () => {
    process.env['TZ'] = zona;
    const cierre = franja('2026-11-23', '18:00', '19:00');

    expect(cierreYaEmpezo(cierre, new Date('2026-11-23T22:59:59.999Z'))).toBe(false);
    expect(cierreYaEmpezo(cierre, new Date('2026-11-23T23:00:00.000Z'))).toBe(true);
  });

  it('la clase de 19:00 a 20:00 del 7/12 está cerrada por 19:00–20:00 y por todo el día, y no por 18:00–19:00 ni 20:00 en adelante', () => {
    process.env['TZ'] = zona;
    const cerrada = (cierre: FranjaDeCierre) => ocurrenciaCerrada('2026-12-07', '19:00', '20:00', [cierre]);

    expect(cerrada(franja('2026-12-07', '19:00', '20:00'))).toBe(true);
    expect(cerrada(todoElDia('2026-12-07'))).toBe(true);
    expect(cerrada(franja('2026-12-07', '08:00', '20:00'))).toBe(true);
    expect(cerrada(franja('2026-12-07', '18:00', '19:00'))).toBe(false);
    expect(cerrada(todoElDia('2026-12-08'))).toBe(false);
    expect(ocurrenciaCerrada('2026-12-07', '19:00', '20:00', [])).toBe(false);
  });
});

describe('seCruzan y el calendario', () => {
  it('dos intervalos [inicio, fin) que solo se tocan no se cruzan', () => {
    const a = { inicio: new Date('2026-12-07T15:00:00Z'), fin: new Date('2026-12-07T17:00:00Z') };
    const b = { inicio: new Date('2026-12-07T17:00:00Z'), fin: new Date('2026-12-07T19:00:00Z') };
    const c = { inicio: new Date('2026-12-07T16:00:00Z'), fin: new Date('2026-12-07T18:00:00Z') };

    expect(seCruzan(a, b)).toBe(false);
    expect(seCruzan(b, a)).toBe(false);
    expect(seCruzan(a, c)).toBe(true);
    expect(seCruzan(c, a)).toBe(true);
  });

  it('suma y cuenta días del calendario sin depender de la zona', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29');
    expect(diasEntre('2026-11-11', '2027-11-12')).toBe(366);
    expect(diasEntre('2026-12-15', '2026-12-14')).toBe(-1);
    expect(sumarDiasAcotado('9999-12-30', 123)).toBe('9999-12-31');
    expect(sumarDiasAcotado('0001-01-02', -123)).toBe('0001-01-01');
  });
});
