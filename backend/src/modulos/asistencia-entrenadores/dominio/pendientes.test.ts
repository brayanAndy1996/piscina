import { describe, expect, it } from 'vitest';
import { a, LUNES, marca, sesion } from './datos-de-prueba';
import { estadoDeSesion } from './estado';
import { planificarPendientes } from './pendientes';
import { claveDeSesion, type SesionDeEntrenador } from './tipos';

const ACTIVO = { activo: true, creadoEn: a('09:00', '2027-01-01') };
const tres = () => [sesion('17:00'), sesion('18:00'), sesion('19:00')];

function planificar(
  hora: string,
  sesiones: SesionDeEntrenador[],
  opciones: { sinAlumnos?: boolean; titular?: typeof ACTIVO } = {},
) {
  let id = 0;
  return planificarPendientes({
    ahora: a(hora),
    sesiones,
    particulares: [],
    entrenadores: new Map([['e1', opciones.titular ?? ACTIVO]]),
    conAlumnos: new Set(opciones.sinAlumnos ? [] : sesiones.map((s) => claveDeSesion(s.claseId, s.fecha))),
    toleranciaMinutos: 10,
    nuevoId: () => `nueva-${++id}`,
  }).map((pendiente) =>
    pendiente.tipo === 'FALTA'
      ? `falta ${pendiente.sesion.horaInicio}`
      : `seguida ${pendiente.sesion.horaInicio} ${pendiente.marca.estadoLlegada} ${pendiente.marca.continuaDe}`,
  );
}

describe('lo pendiente de las sesiones terminadas (criterios 8 y 17)', () => {
  it.each([
    ['17:59:59.999', 0],
    ['18:00', 1],
    ['20:00', 3],
  ])('a las %s hay %i faltas', (hora, cantidad) => {
    expect(planificar(hora, tres())).toHaveLength(cantidad);
  });

  it('las seguidas se encadenan, puntuales aunque la primera fuera tarde', () => {
    const primera = marca('e1', { id: 'uno', llegadaEn: a('17:40'), estadoLlegada: 'TARDE' });

    expect(planificar('20:00', [sesion('17:00', { marca: primera }), sesion('18:00'), sesion('19:00')])).toEqual([
      'seguida 18:00 PUNTUAL uno',
      'seguida 19:00 PUNTUAL nueva-1',
    ]);
  });

  it('con un reemplazo, el titular tiene la falta y no hay seguida desde ahí', () => {
    const cubierta = sesion('17:00', { marca: marca('e2', { tipo: 'REEMPLAZO', estadoLlegada: null }) });

    expect(planificar('19:00', [cubierta, sesion('18:00')])).toEqual(['falta 17:00', 'falta 18:00']);
  });

  it('sin falta: cerrada, sin alumnos, ya registrada, titular inactivo o creado después de empezar', () => {
    expect(planificar('20:00', [sesion('17:00', { cerrada: true })])).toEqual([]);
    expect(planificar('20:00', [sesion('17:00')], { sinAlumnos: true })).toEqual([]);
    expect(planificar('20:00', [sesion('17:00', { conFalta: true })])).toEqual([]);
    expect(planificar('20:00', [sesion('17:00')], { titular: { ...ACTIVO, activo: false } })).toEqual([]);
    expect(planificar('20:00', [sesion('17:00')], { titular: { ...ACTIVO, creadoEn: a('17:01') } })).toEqual([]);
  });

  it('una falta ya registrada se cubre con la seguida', () => {
    const sesiones = [sesion('17:00', { marca: marca('e1', { id: 'uno' }) }), sesion('18:00', { conFalta: true })];

    expect(planificar('20:00', sesiones)).toEqual(['seguida 18:00 PUNTUAL uno']);
  });
});

describe('el estado de una sesión en el día (criterio 21)', () => {
  const estado = (datos: Partial<SesionDeEntrenador>, hora = '17:30', opciones = {}) =>
    estadoDeSesion(sesion('17:00', datos), { seguida: false, conAlumnos: true, ahora: a(hora), ...opciones });

  it('cada estado, en su orden', () => {
    expect(estado({ cerrada: true, marca: marca() })).toBe('CERRADA');
    expect(estado({ marca: marca() })).toBe('REGISTRADA');
    expect(estado({ marca: marca('e2', { tipo: 'REEMPLAZO' }), conFalta: true })).toBe('REEMPLAZADA');
    expect(estado({}, '17:30', { seguida: true })).toBe('SEGUIDA');
    expect(estado({ conFalta: true })).toBe('FALTA');
    expect(estado({}, '17:30', { conAlumnos: false })).toBe('SIN_ALUMNOS');
    expect(estado({}, '16:59')).toBe('PROGRAMADA');
    expect(estado({}, '17:00')).toBe('SIN_MARCAR');
    // Terminada y todavía sin la falta registrada (la tarea corre cada 5 minutos).
    expect(estado({}, '18:01')).toBe('SIN_MARCAR');
    expect(LUNES).toBe('2027-03-08');
  });
});
