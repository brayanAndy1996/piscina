import { describe, expect, it } from 'vitest';
import {
  type AsistenciaParaComparar,
  asistenciaDeLaSesionElegida,
  elegirSesion,
  esAsistenciaDeLaSesion,
  type SesionParaElegir,
} from './sesiones';

// Pruebas del dominio de las sesiones del día (017b, ronda 1, criterio 41, D-33 y P-1). No protegidas: las del criterio mismo son las de integración.

const DIA = '2026-12-09';
const normal = (id: string, inicio: string, fin: string): SesionParaElegir => ({
  id,
  tipo: 'NORMAL',
  hora_inicio: inicio,
  hora_fin: fin,
});
const recuperacion = (id: string, inicio: string, fin: string): SesionParaElegir => ({
  id,
  tipo: 'RECUPERACION',
  hora_inicio: inicio,
  hora_fin: fin,
});
const noIncluida = (sesion: SesionParaElegir): SesionParaElegir => ({ ...sesion, incluida: false });
const asistencia = (tipo: AsistenciaParaComparar['tipo'], claseId: string | null): AsistenciaParaComparar => ({
  tipo,
  clase_id: claseId,
});
const en = (hora: string) => new Date(`${DIA}T${hora}:00-05:00`);

describe('elegirSesion', () => {
  const lunes = recuperacion('lunes', '10:00', '11:00');
  const miercoles = normal('miercoles', '18:00', '19:00');

  it('elige la sesión cuya ventana contiene el instante', () => {
    expect(elegirSesion([lunes, miercoles], DIA, en('10:05'))).toBe(lunes);
    expect(elegirSesion([lunes, miercoles], DIA, en('18:20'))).toBe(miercoles);
  });

  it('la ventana es [inicio, fin): en el fin ya no es esa sesión', () => {
    expect(elegirSesion([lunes, miercoles], DIA, en('11:00'))).toBe(lunes);
    expect(elegirSesion([lunes, miercoles], DIA, en('19:00'))).toBe(lunes);
  });

  it('sin ninguna que lo contenga, la primera; sin sesiones, null', () => {
    expect(elegirSesion([lunes, miercoles], DIA, en('14:00'))).toBe(lunes);
    expect(elegirSesion([], DIA, en('14:00'))).toBeNull();
  });

  it('P-1: con dos que contienen el instante, gana la primera de la lista (la clase normal)', () => {
    const recuperada = recuperacion('lunes', '18:00', '19:00');
    expect(elegirSesion([miercoles, recuperada], DIA, en('18:30'))).toBe(miercoles);
  });
});

describe('elegirSesion con la clase normal no incluida (ronda 2, B-2)', () => {
  it('a la misma hora que una recuperación, cede ante ella aunque sea la primera de la lista', () => {
    const delMiercoles = noIncluida(normal('miercoles', '18:00', '19:00'));
    const recuperada = recuperacion('lunes', '18:00', '19:00');
    expect(elegirSesion([delMiercoles, recuperada], DIA, en('18:30'))).toBe(recuperada);
    expect(elegirSesion([delMiercoles, recuperada], DIA, en('14:00'))).toBe(recuperada);
  });

  it('con dos recuperaciones a esa hora gana la primera (la de fecha cerrada más antigua)', () => {
    const delMiercoles = noIncluida(normal('miercoles', '18:00', '19:00'));
    const primera = recuperacion('viernes', '18:00', '19:00');
    const segunda = recuperacion('lunes', '18:00', '19:00');
    expect(elegirSesion([delMiercoles, primera, segunda], DIA, en('18:30'))).toBe(primera);
  });

  it('sola (sin recuperación a esa hora) se elige igual, para que el marcado responda CLASE_NO_INCLUIDA', () => {
    const delMiercoles = noIncluida(normal('miercoles', '18:00', '19:00'));
    const otraHora = recuperacion('lunes', '10:00', '11:00');
    expect(elegirSesion([delMiercoles], DIA, en('18:30'))).toBe(delMiercoles);
    expect(elegirSesion([otraHora, delMiercoles], DIA, en('18:30'))).toBe(delMiercoles);
  });

  it('incluida (o sin el dato) conserva la preferencia de P-1 por la clase normal', () => {
    const incluida = { ...normal('miercoles', '18:00', '19:00'), incluida: true };
    const sinDato = normal('jueves', '18:00', '19:00');
    const recuperada = recuperacion('lunes', '18:00', '19:00');
    expect(elegirSesion([incluida, recuperada], DIA, en('18:30'))).toBe(incluida);
    expect(elegirSesion([sinDato, recuperada], DIA, en('18:30'))).toBe(sinDato);
  });
});

describe('esAsistenciaDeLaSesion', () => {
  it('la clase normal: cualquier asistencia que no sea PARTICULAR ni RECUPERACION', () => {
    const sesion = normal('miercoles', '18:00', '19:00');
    expect(esAsistenciaDeLaSesion(asistencia('NORMAL', 'miercoles'), sesion)).toBe(true);
    expect(esAsistenciaDeLaSesion(asistencia('FUERA_HORARIO', 'otra'), sesion)).toBe(true);
    expect(esAsistenciaDeLaSesion(asistencia('RECUPERACION', 'lunes'), sesion)).toBe(false);
    expect(esAsistenciaDeLaSesion(asistencia('PARTICULAR', null), sesion)).toBe(false);
  });

  it('la recuperación: solo la RECUPERACION de su clase', () => {
    const sesion = recuperacion('lunes', '10:00', '11:00');
    expect(esAsistenciaDeLaSesion(asistencia('RECUPERACION', 'lunes'), sesion)).toBe(true);
    expect(esAsistenciaDeLaSesion(asistencia('RECUPERACION', 'martes'), sesion)).toBe(false);
    expect(esAsistenciaDeLaSesion(asistencia('NORMAL', 'lunes'), sesion)).toBe(false);
  });
});

describe('asistenciaDeLaSesionElegida', () => {
  const recuperada = recuperacion('lunes', '10:00', '11:00');
  const miercoles = normal('miercoles', '18:00', '19:00');
  const sesiones = [recuperada, miercoles];

  it('la asistencia de otra sesión del día no cuenta para la elegida', () => {
    const delaClase = [asistencia('NORMAL', 'miercoles')];
    expect(asistenciaDeLaSesionElegida(delaClase, sesiones, recuperada)).toBeNull();
    const delaRecuperacion = [asistencia('RECUPERACION', 'lunes')];
    expect(asistenciaDeLaSesionElegida(delaRecuperacion, sesiones, miercoles)).toBeNull();
  });

  it('la asistencia de la propia sesión sí', () => {
    const delaRecuperacion = asistencia('RECUPERACION', 'lunes');
    const delaClase = asistencia('NORMAL', 'miercoles');
    expect(asistenciaDeLaSesionElegida([delaRecuperacion, delaClase], sesiones, recuperada)).toBe(delaRecuperacion);
    expect(asistenciaDeLaSesionElegida([delaRecuperacion, delaClase], sesiones, miercoles)).toBe(delaClase);
  });

  it('P-1: la de otra sesión que empieza a la misma hora cuenta como la de la elegida', () => {
    const a = normal('miercoles', '18:00', '19:00');
    const b = recuperacion('lunes', '18:00', '19:00');
    const delaRecuperacion = asistencia('RECUPERACION', 'lunes');
    expect(asistenciaDeLaSesionElegida([delaRecuperacion], [a, b], a)).toBe(delaRecuperacion);
    const delaClase = asistencia('NORMAL', 'miercoles');
    expect(asistenciaDeLaSesionElegida([delaClase], [a, b], b)).toBe(delaClase);
  });

  it('P-1: una sesión de otra hora no cuenta aunque sea del mismo día', () => {
    const a = normal('miercoles', '18:00', '19:00');
    const b = recuperacion('lunes', '17:00', '18:00');
    expect(asistenciaDeLaSesionElegida([asistencia('RECUPERACION', 'lunes')], [a, b], a)).toBeNull();
  });

  it('sin sesión elegida cuenta la asistencia de la clase normal y no la de una recuperación', () => {
    const delaClase = asistencia('NORMAL', 'miercoles');
    expect(asistenciaDeLaSesionElegida([asistencia('RECUPERACION', 'lunes'), delaClase], [], null)).toBe(delaClase);
    expect(asistenciaDeLaSesionElegida([asistencia('RECUPERACION', 'lunes')], [], null)).toBeNull();
  });
});
