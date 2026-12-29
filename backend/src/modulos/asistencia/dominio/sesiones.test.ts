import { describe, expect, it } from 'vitest';
import {
  type AsistenciaParaComparar,
  asistenciaDeLaSesionElegida,
  autorizadaSinSesionPorVenir,
  elegirSesion,
  esAsistenciaDeLaSesion,
  type SesionParaElegir,
  soloRecuperableConPlanCompleto,
  sinExtrasQuitadas,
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
const asistencia = (tipo: AsistenciaParaComparar['tipo'], horaInicio: string | null): AsistenciaParaComparar => ({
  tipo,
  hora_inicio: horaInicio,
});
const en = (hora: string) => new Date(`${DIA}T${hora}:00-05:00`);

describe('elegirSesion', () => {
  const lunes = recuperacion('lunes', '10:00', '11:00');
  const miercoles = normal('miercoles', '18:00', '19:00');

  it('elige la sesión cuya ventana contiene el instante', () => {
    expect(elegirSesion([lunes, miercoles], DIA, en('10:05'))).toBe(lunes);
    expect(elegirSesion([lunes, miercoles], DIA, en('18:20'))).toBe(miercoles);
  });

  it('la ventana es [inicio, fin): en el fin ya no es esa sesión, sino la próxima o, sin ninguna, la última', () => {
    expect(elegirSesion([lunes, miercoles], DIA, en('11:00'))).toBe(miercoles);
    expect(elegirSesion([lunes, miercoles], DIA, en('19:00'))).toBe(miercoles);
  });

  it('045a: sin ninguna en curso, la próxima; antes de todas, la primera; sin sesiones, null', () => {
    expect(elegirSesion([lunes, miercoles], DIA, en('07:00'))).toBe(lunes);
    expect(elegirSesion([lunes, miercoles], DIA, en('14:00'))).toBe(miercoles);
    expect(elegirSesion([], DIA, en('14:00'))).toBeNull();
  });

  it('045a: la última, a igual hora, la primera por prioridad', () => {
    const recuperada = recuperacion('lunes', '18:00', '19:00');
    expect(elegirSesion([miercoles, recuperada], DIA, en('20:00'))).toBe(miercoles);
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

describe('esAsistenciaDeLaSesion (045a: una por hora)', () => {
  it('la de la misma hora de inicio, sea del tipo que sea; nunca una particular', () => {
    const sesion = normal('miercoles', '18:00', '19:00');
    expect(esAsistenciaDeLaSesion(asistencia('NORMAL', '18:00'), sesion)).toBe(true);
    expect(esAsistenciaDeLaSesion(asistencia('FUERA_HORARIO', '18:00'), sesion)).toBe(true);
    expect(esAsistenciaDeLaSesion(asistencia('RECUPERACION', '18:00'), sesion)).toBe(true);
    expect(esAsistenciaDeLaSesion(asistencia('NORMAL', '19:00'), sesion)).toBe(false);
    expect(esAsistenciaDeLaSesion(asistencia('PARTICULAR', null), sesion)).toBe(false);
  });
});

describe('asistenciaDeLaSesionElegida', () => {
  const recuperada = recuperacion('lunes', '10:00', '11:00');
  const miercoles = normal('miercoles', '18:00', '19:00');

  it('la asistencia de otra hora del día no cuenta para la elegida', () => {
    expect(asistenciaDeLaSesionElegida([asistencia('NORMAL', '18:00')], recuperada)).toBeNull();
    expect(asistenciaDeLaSesionElegida([asistencia('RECUPERACION', '10:00')], miercoles)).toBeNull();
  });

  it('la de la hora de la sesión sí', () => {
    const delaRecuperacion = asistencia('RECUPERACION', '10:00');
    const delaClase = asistencia('NORMAL', '18:00');
    expect(asistenciaDeLaSesionElegida([delaRecuperacion, delaClase], recuperada)).toBe(delaRecuperacion);
    expect(asistenciaDeLaSesionElegida([delaRecuperacion, delaClase], miercoles)).toBe(delaClase);
  });

  it('sin sesión elegida cuenta la asistencia de grupo que no es RECUPERACION', () => {
    const delaClase = asistencia('NORMAL', '18:00');
    expect(asistenciaDeLaSesionElegida([asistencia('RECUPERACION', '10:00'), delaClase], null)).toBe(delaClase);
    expect(asistenciaDeLaSesionElegida([asistencia('RECUPERACION', '10:00')], null)).toBeNull();
  });
});

describe('autorizadaSinSesionPorVenir (045a, criterio 12)', () => {
  const sesiones = [normal('miercoles', '18:00', '19:00')];
  const autorizada = asistencia('FUERA_HORARIO', '19:00');

  it('después de todas las sesiones cuenta la autorizada', () => {
    expect(autorizadaSinSesionPorVenir([autorizada], sesiones, DIA, en('19:35'))).toBe(autorizada);
  });

  it('con una sesión en curso o por venir, no; tampoco una normal', () => {
    expect(autorizadaSinSesionPorVenir([autorizada], sesiones, DIA, en('17:00'))).toBeNull();
    expect(autorizadaSinSesionPorVenir([autorizada], sesiones, DIA, en('18:30'))).toBeNull();
    expect(autorizadaSinSesionPorVenir([asistencia('NORMAL', '08:00')], sesiones, DIA, en('19:35'))).toBeNull();
  });
});

describe('sinExtrasQuitadas (045a, criterio 16)', () => {
  const clase = normal('clase', '18:00', '19:00');
  const extra: SesionParaElegir = { id: 'extra', tipo: 'AGENDADA', hora_inicio: '19:00', hora_fin: '20:00' };
  const quitada: SesionParaElegir = { ...extra, id: 'quitada', quitada: true };

  it('una quitada cuenta solo dentro de su hora, sin incluir el final', () => {
    expect(sinExtrasQuitadas([clase, quitada], DIA, en('18:59'))).toEqual([clase]);
    expect(sinExtrasQuitadas([clase, quitada], DIA, en('19:00'))).toEqual([clase, quitada]);
    expect(sinExtrasQuitadas([clase, quitada], DIA, en('20:00'))).toEqual([clase]);
  });

  it('nunca tapa otra sesión a su misma hora', () => {
    expect(sinExtrasQuitadas([clase, quitada, extra], DIA, en('19:05'))).toEqual([clase, extra]);
  });
});

describe('soloRecuperableConPlanCompleto (045, criterio 14, O1 y O2)', () => {
  const cierre = recuperacion('cierre', '18:00', '19:00');
  const extra: SesionParaElegir = { id: 'extra', tipo: 'AGENDADA', hora_inicio: '18:00', hora_fin: '19:00' };
  const recuperable: SesionParaElegir = { ...extra, id: 'recuperable', agendada: {} };

  it('con el plan completo, la recuperación de cierre cede ante la recuperable de su hora', () => {
    const sesiones = soloRecuperableConPlanCompleto([cierre, recuperable], true);
    expect(sesiones).toEqual([recuperable]);
    expect(elegirSesion(sesiones, DIA, en('18:05'))).toBe(recuperable);
  });

  it('con clases por usar no cambia nada: gana la recuperación de cierre', () => {
    expect(soloRecuperableConPlanCompleto([cierre, recuperable], false)).toEqual([cierre, recuperable]);
  });

  it('sin recuperable a esa hora se queda: ni una extra ni una recuperable de otra hora la quitan', () => {
    const otraHora: SesionParaElegir = { ...recuperable, hora_inicio: '19:00', hora_fin: '20:00' };
    expect(soloRecuperableConPlanCompleto([cierre, extra, otraHora], true)).toEqual([cierre, extra, otraHora]);
  });

  it('la clase normal también cede, con o sin recuperación de cierre; la extra conserva su orden', () => {
    const clase = normal('clase', '18:00', '19:00');
    const otraClase = normal('otra', '19:00', '20:00');
    expect(soloRecuperableConPlanCompleto([clase, recuperable, otraClase], true)).toEqual([recuperable, otraClase]);
    expect(soloRecuperableConPlanCompleto([clase, cierre, extra, recuperable], true)).toEqual([extra, recuperable]);
    expect(soloRecuperableConPlanCompleto([clase, recuperable], false)).toEqual([clase, recuperable]);
  });
});
