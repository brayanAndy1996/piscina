import { describe, expect, it } from 'vitest';
import { a, LUNES, marca, particular, sesion } from './datos-de-prueba';
import { decidirLectura, decidirRegistro, fechaPermitida, type EntradaDeRegistro } from './decision';
import type { SesionDeEntrenador } from './tipos';

const tres = () => [sesion('17:00'), sesion('18:00'), sesion('19:00')];

const leer = (hora: string, sesiones: SesionDeEntrenador[] = tres(), entrenadorId = 'e1') =>
  decidirLectura({ ahora: a(hora), fecha: LUNES, entrenadorId, sesiones, particulares: [], cierres: [] });

const marcada = (decision: ReturnType<typeof leer>) => (decision.tipo === 'MARCAR' ? decision.sesion.horaInicio : null);
const codigo = (decision: ReturnType<typeof leer>) => (decision.tipo === 'RECHAZO' ? decision.codigo : null);

describe('qué se marca con una lectura (criterios 7 y 10)', () => {
  it.each([
    ['16:30:00.000', '17:00'],
    ['17:59:59.999', '17:00'],
    ['18:00:00.000', '18:00'],
    ['19:59:59.999', '19:00'],
  ])('a las %s, la de las %s', (hora, clase) => {
    expect(marcada(leer(hora))).toBe(clase);
  });

  it('antes de la ventana: sin clase, con la próxima y desde cuándo', () => {
    expect(leer('16:29:59.999')).toMatchObject({
      tipo: 'RECHAZO',
      codigo: 'SIN_CLASE_AHORA',
      proxima: { horaInicio: '17:00', horaFin: '18:00', desde: '16:30' },
    });
  });

  it('al terminar la última: sin clase y sin próxima', () => {
    expect(leer('20:00')).toMatchObject({ codigo: 'SIN_CLASE_AHORA', proxima: null });
  });

  it('con la marca de la primera, otra lectura responde con esa marca', () => {
    const sesiones = [sesion('17:00', { marca: marca() }), sesion('18:00')];

    expect(leer('18:05', sesiones)).toMatchObject({
      codigo: 'ASISTENCIA_YA_REGISTRADA',
      sesion: { horaInicio: '18:00' },
      marca: { entrenadorId: 'e1' },
    });
  });

  it('cubierta por otro: marca la siguiente; si no tiene otra, CLASE_REEMPLAZADA', () => {
    const cubierta = sesion('17:00', { marca: marca('e2', { tipo: 'REEMPLAZO', estadoLlegada: null }) });

    expect(marcada(leer('17:30', [cubierta, sesion('18:00')]))).toBe('18:00');
    expect(codigo(leer('17:30', [cubierta]))).toBe('CLASE_REEMPLAZADA');
  });

  it('cubriendo a otro a la misma hora que su clase, no se marca la suya', () => {
    const suya = sesion('17:00');
    const ajena = sesion('17:00', {
      claseId: 'otra',
      titularId: 'e2',
      marca: marca('e1', { tipo: 'REEMPLAZO', estadoLlegada: null }),
    });

    expect(codigo(leer('17:05', [suya, ajena]))).toBe('ASISTENCIA_YA_REGISTRADA');
  });

  it('con la piscina cerrada: CLASE_CERRADA', () => {
    const decision = decidirLectura({
      ahora: a('17:05'),
      fecha: LUNES,
      entrenadorId: 'e1',
      sesiones: [sesion('17:00', { cerrada: true })],
      particulares: [],
      cierres: [{ fecha: LUNES, todoElDia: true, horaInicio: null, horaFin: null }],
    });

    expect(codigo(decision)).toBe('CLASE_CERRADA');
  });
});

describe('el registro a mano (criterios 13 a 15)', () => {
  const registrar = (datos: Partial<EntradaDeRegistro> = {}) =>
    decidirRegistro({
      ahora: a('17:20'),
      hoy: LUNES,
      fecha: LUNES,
      entrenadorId: 'e1',
      claseId: 'c17:00',
      reemplazo: false,
      horaLlegada: null,
      toleranciaMinutos: 10,
      sesiones: tres(),
      particulares: [],
      ...datos,
    });
  const rechazo = (datos: Partial<EntradaDeRegistro>) => {
    const decision = registrar(datos);
    return decision.tipo === 'RECHAZO' ? decision.codigo : null;
  };

  it('sin hora, llegó ahora; con 16:55 es puntual; el reemplazo no lleva puntual ni tarde', () => {
    expect(registrar()).toMatchObject({ tipo: 'REGISTRAR', llegadaEn: a('17:20'), estadoLlegada: 'TARDE' });
    expect(registrar({ horaLlegada: '16:55' })).toMatchObject({ estadoLlegada: 'PUNTUAL' });
    expect(registrar({ entrenadorId: 'e2', reemplazo: true })).toMatchObject({ estadoLlegada: null });
  });

  it('se acepta desde 30 minutos antes del bloque; antes, CLASE_NO_INICIADA', () => {
    expect(rechazo({ ahora: a('16:29:59') })).toBe('CLASE_NO_INICIADA');
    expect(registrar({ ahora: a('16:30') }).tipo).toBe('REGISTRAR');
  });

  it.each(['16:29', '17:21', '18:00'])('la llegada a las %s queda fuera', (horaLlegada) => {
    expect(rechazo({ horaLlegada })).toBe('HORA_FUERA_DE_LA_CLASE');
  });

  it('con la clase terminada la hora es obligatoria y va hasta antes del fin', () => {
    const despues = { ahora: a('21:00') };

    expect(rechazo(despues)).toBe('HORA_FUERA_DE_LA_CLASE');
    expect(rechazo({ ...despues, horaLlegada: '18:00' })).toBe('HORA_FUERA_DE_LA_CLASE');
    expect(registrar({ ...despues, horaLlegada: '17:59' }).tipo).toBe('REGISTRAR');
  });

  it('una seguida de hoy ya está registrada; de una fecha que la tarea ya no mira, se puede registrar', () => {
    const sesiones = [sesion('17:00', { marca: marca() }), sesion('18:00')];
    const datos = { sesiones, claseId: 'c18:00', ahora: a('18:30') };

    expect(rechazo(datos)).toBe('CLASE_YA_REGISTRADA');
    expect(registrar({ ...datos, hoy: '2027-03-10', ahora: a('10:00', '2027-03-10'), horaLlegada: '18:00' }).tipo).toBe(
      'REGISTRAR',
    );
  });

  it('ocupado: su clase a esa hora, otra marca suya o una particular', () => {
    const suya = sesion('17:00', { claseId: 'de-e2', titularId: 'e2' });
    const conE2 = { entrenadorId: 'e2', reemplazo: true };

    expect(rechazo({ ...conE2, sesiones: [...tres(), suya] })).toBe('ENTRENADOR_OCUPADO');
    expect(rechazo({ ...conE2, particulares: [particular('17:30', 30, 'e2')] })).toBe('ENTRENADOR_OCUPADO');
    expect(registrar({ ...conE2, particulares: [particular('18:00', 60, 'e2')] }).tipo).toBe('REGISTRAR');
  });
});

describe('hasta cuándo se registra y se anula (criterio 14)', () => {
  it.each([
    ['2027-03-31', '2027-02-01', true],
    ['2027-03-31', '2027-01-31', false],
    ['2027-04-01', '2027-03-01', true],
    ['2027-04-01', '2027-02-28', false],
    ['2027-01-15', '2026-12-01', true],
    ['2027-01-15', '2026-11-30', false],
    ['2027-03-08', '2027-03-09', false],
  ])('con hoy %s, %s: %s', (hoy, fecha, permitida) => {
    expect(fechaPermitida(fecha, hoy)).toBe(permitida);
  });
});
