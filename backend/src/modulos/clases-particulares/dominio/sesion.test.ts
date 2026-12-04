import { afterEach, describe, expect, it } from 'vitest';
import { decidirPorEstado, decidirSesion, type EntradaDeLaSesion } from './sesion';

const TZ_ORIGINAL = process.env['TZ'];

afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

/** La clase del martes 1/12/2026 de 19:00 a 20:00 de Lima (en UTC, ya es el 2/12). */
const CLASE = { fecha: '2026-12-01', horaInicio: '19:00', duracionMinutos: 60, toleranciaMinutos: 10 };
const en = (instante: string, sobre: Partial<EntradaDeLaSesion> = {}): ReturnType<typeof decidirSesion> =>
  decidirSesion({ ...CLASE, ahora: new Date(instante), ...sobre });

describe('el estado de la clase decide antes que la ventana (criterio 30)', () => {
  it.each([
    ['PAGADA', 'CONTINUAR'],
    ['REALIZADA', 'YA_REGISTRADA'],
    ['AUTORIZADA', 'NO_PAGADA'],
    ['CREADA', 'NO_REGISTRABLE'],
    ['CANCELADA', 'NO_REGISTRABLE'],
  ] as const)('%s responde %s', (estado, esperado) => {
    expect(decidirPorEstado(estado)).toBe(esperado);
  });
});

describe.each(['UTC', 'Asia/Tokyo'])(
  'la ventana de la clase de 19:00 a 20:00 de Lima con TZ=%s (criterio 31)',
  (zona) => {
    const configurar = () => {
      process.env['TZ'] = zona;
    };

    it('un milisegundo antes del inicio, la clase no empieza; antes de medianoche de Lima del día anterior también', () => {
      configurar();
      expect(en('2026-12-01T23:59:59.999Z')).toEqual({ tipo: 'CLASE_NO_INICIADA' });
      expect(en('2026-12-01T04:59:59.999Z')).toEqual({ tipo: 'CLASE_NO_INICIADA' });
    });

    it.each([
      ['2026-12-02T00:00:00.000Z', 'PUNTUAL'],
      ['2026-12-02T00:10:59.999Z', 'PUNTUAL'],
      ['2026-12-02T00:11:00.000Z', 'TARDE'],
      ['2026-12-02T00:59:59.999Z', 'TARDE'],
    ])('durante la clase, a las %s, la llegada es «ahora» y es %s', (instante, estado) => {
      configurar();
      expect(en(instante)).toEqual({
        tipo: 'REGISTRAR',
        llegadaEn: new Date(instante),
        estadoLlegada: estado,
        registroPosterior: false,
        motivo: null,
      });
    });

    it('durante la clase, la hora de llegada y el motivo sobran: se nombran los campos', () => {
      configurar();
      expect(en('2026-12-02T00:30:00.000Z', { horaLlegada: '19:30' })).toEqual({
        tipo: 'CAMPOS_DE_MAS',
        campos: ['horaLlegada'],
      });
      expect(en('2026-12-02T00:30:00.000Z', { motivo: 'Se olvidó de marcar' })).toEqual({
        tipo: 'CAMPOS_DE_MAS',
        campos: ['motivo'],
      });
      expect(en('2026-12-02T00:30:00.000Z', { horaLlegada: '19:30', motivo: 'Se olvidó de marcar' })).toEqual({
        tipo: 'CAMPOS_DE_MAS',
        campos: ['horaLlegada', 'motivo'],
      });
    });

    it('desde el fin (20:00 de Lima) es un registro posterior: sin motivo, MOTIVO_OBLIGATORIO, también sin la hora', () => {
      configurar();
      expect(en('2026-12-02T01:00:00.000Z', { horaLlegada: '19:30' })).toEqual({ tipo: 'MOTIVO_OBLIGATORIO' });
      expect(en('2026-12-02T01:00:00.000Z')).toEqual({ tipo: 'MOTIVO_OBLIGATORIO' });
    });

    it.each(['18:59', '20:00', '00:00', '23:59'])('la hora de llegada %s está fuera de la clase', (hora) => {
      configurar();
      expect(en('2026-12-02T03:00:00.000Z', { horaLlegada: hora, motivo: 'Se olvidó de marcar' })).toEqual({
        tipo: 'HORA_FUERA_DE_LA_CLASE',
      });
    });

    it('el motivo sin la hora de llegada tampoco tiene hora dentro de la clase', () => {
      configurar();
      expect(en('2026-12-02T03:00:00.000Z', { motivo: 'Se olvidó de marcar' })).toEqual({
        tipo: 'HORA_FUERA_DE_LA_CLASE',
      });
    });

    it.each([
      ['19:00', '2026-12-02T00:00:00.000Z', 'PUNTUAL'],
      ['19:10', '2026-12-02T00:10:00.000Z', 'PUNTUAL'],
      ['19:11', '2026-12-02T00:11:00.000Z', 'TARDE'],
      ['19:59', '2026-12-02T00:59:00.000Z', 'TARDE'],
    ])('un registro posterior con la hora de llegada %s: llegada %s, %s', (hora, llegada, estado) => {
      configurar();
      expect(en('2026-12-02T03:00:00.000Z', { horaLlegada: hora, motivo: 'Se olvidó de marcar' })).toEqual({
        tipo: 'REGISTRAR',
        llegadaEn: new Date(llegada),
        estadoLlegada: estado,
        registroPosterior: true,
        motivo: 'Se olvidó de marcar',
      });
    });

    it('con 30 minutos de tolerancia, 19:30 es puntual y 19:31 es tarde; con 0, 19:00 es puntual y 19:01 es tarde', () => {
      configurar();
      const posterior = (hora: string, toleranciaMinutos: number) =>
        en('2026-12-02T03:00:00.000Z', { horaLlegada: hora, motivo: 'Se olvidó de marcar', toleranciaMinutos });
      expect(posterior('19:30', 30)).toMatchObject({ estadoLlegada: 'PUNTUAL' });
      expect(posterior('19:31', 30)).toMatchObject({ estadoLlegada: 'TARDE' });
      expect(posterior('19:00', 0)).toMatchObject({ estadoLlegada: 'PUNTUAL' });
      expect(posterior('19:01', 0)).toMatchObject({ estadoLlegada: 'TARDE' });
    });

    it('una clase de 30 minutos (08:00 a 08:30) termina a las 08:30 de Lima', () => {
      configurar();
      const corta = { horaInicio: '08:00', duracionMinutos: 30 };
      expect(en('2026-12-01T13:29:59.999Z', corta)).toMatchObject({ tipo: 'REGISTRAR', registroPosterior: false });
      expect(en('2026-12-01T13:30:00.000Z', corta)).toEqual({ tipo: 'MOTIVO_OBLIGATORIO' });
    });
  },
);
