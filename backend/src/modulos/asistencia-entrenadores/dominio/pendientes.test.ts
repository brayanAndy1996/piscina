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

describe('antes de un cambio, lo del titular en la sesión en curso (criterio 18, a a d)', () => {
  const enCurso = (hora: string, sesiones: SesionDeEntrenador[]) => {
    let id = 0;
    return planificarPendientes({
      ahora: a(hora),
      sesiones,
      particulares: [],
      entrenadores: new Map([['e1', ACTIVO]]),
      conAlumnos: new Set(sesiones.map((s) => claveDeSesion(s.claseId, s.fecha))),
      toleranciaMinutos: 10,
      nuevoId: () => `nueva-${++id}`,
      seVaACambiar: (s) => s.claseId === 'c18:00',
    }).map((pendiente) => `${pendiente.tipo} ${pendiente.sesion.horaInicio}`);
  };
  const primera = () => sesion('17:00', { marca: marca('e1', { id: 'uno' }) });

  it('la seguida en curso se guarda, y solo la de la clase que cambia', () => {
    expect(enCurso('18:30', [primera(), sesion('18:00'), sesion('19:00')])).toEqual(['SEGUIDA 18:00']);
  });

  it('cubierta por un reemplazo, queda la falta del titular; sin nadie, nada', () => {
    const cubierta = sesion('18:00', { marca: marca('e2', { tipo: 'REEMPLAZO', estadoLlegada: null }) });

    expect(enCurso('18:30', [cubierta])).toEqual(['FALTA 18:00']);
    expect(enCurso('18:30', [sesion('18:00')])).toEqual([]);
  });

  it('antes de empezar no se resuelve nada', () => {
    expect(enCurso('17:59:59.999', [sesion('18:00')])).toEqual([]);
  });

  it('a) la que cambió cuando ya había empezado no da falta ni seguida', () => {
    const cambiada = sesion('18:00', { cambiadaYaEmpezada: true });

    expect(enCurso('18:30', [primera(), cambiada])).toEqual([]);
    expect(enCurso('19:00', [primera(), cambiada])).toEqual([]);
  });

  it('d) quien la cubrió y ahora es el titular no tiene falta y la ve registrada', () => {
    const propia = sesion('18:00', { marca: marca('e1', { tipo: 'REEMPLAZO', estadoLlegada: null }) });

    expect(enCurso('19:00', [propia])).toEqual([]);
    expect(estadoDeSesion(propia, { seguida: false, conAlumnos: true, ahora: a('19:00') })).toBe('REGISTRADA');
  });
});

describe('el titular que no estaba y dos sesiones a la misma hora (criterio 18, f a h)', () => {
  const recuperada = (datos: Partial<SesionDeEntrenador> = {}) => sesion('17:00', { claseId: 'recuperada', ...datos });

  it('f y g) sin falta ni seguida para quien no estaba al empezar', () => {
    const marcada = sesion('17:00', { marca: marca('e1', { id: 'uno' }) });
    const sinEl = sesion('18:00', { titularAusente: true });

    expect(planificar('20:00', [marcada, sinEl])).toEqual([]);
    expect(planificar('20:00', [sesion('17:00', { titularAusente: true })])).toEqual([]);
  });

  it('h) sin falta si a esa hora asistió en otra, en cualquier orden y también como reemplazo', () => {
    const conMarca = { marca: marca('e1') };

    expect(planificar('20:00', [sesion('17:00', conMarca), recuperada()])).toEqual([]);
    expect(planificar('20:00', [sesion('17:00'), recuperada(conMarca)])).toEqual([]);
    const cubriendo = recuperada({ titularId: 'e2', marca: marca('e1', { tipo: 'REEMPLAZO', estadoLlegada: null }) });
    expect(planificar('20:00', [sesion('17:00'), cubriendo])).toEqual([]);
  });

  it('h) la seguida que se resuelve después, a la misma hora, también lo hace presente', () => {
    const primera = sesion('17:00', { marca: marca('e1', { id: 'uno' }) });
    const anulada = sesion('18:00', { anuladaPara: ['e1'] });
    const seguida = sesion('18:00', { claseId: 'z18:00' });

    expect(planificar('20:00', [primera, anulada, seguida])).toEqual(['seguida 18:00 PUNTUAL uno']);
  });

  it('h) con la marca a otra hora, la falta sigue', () => {
    const otraHora = sesion('19:00', { marca: marca('e1') });

    expect(planificar('18:00', [sesion('17:00'), otraHora])).toEqual(['falta 17:00']);
  });

  it('h) el día no muestra la falta guardada de quien a esa hora asistió en otra', () => {
    const opciones = { seguida: false, conAlumnos: true, ahora: a('20:00') };
    const conFalta = sesion('17:00', { conFalta: true });

    expect(estadoDeSesion(conFalta, opciones)).toBe('FALTA');
    expect(estadoDeSesion(conFalta, { ...opciones, enOtraALaVez: true })).toBe('SIN_MARCAR');
  });
});
