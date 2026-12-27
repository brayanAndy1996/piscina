import { describe, expect, it } from 'vitest';
import { a, LUNES } from './datos-de-prueba';
import { armarSesiones, type AsistenciaGuardada, type ClaseBase, type DatosDeSesiones } from './sesiones';

const clase: ClaseBase = {
  id: 'c1',
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '17:00',
  horaFin: '18:00',
  entrenadorId: 'e1',
  activo: true,
  vigenciaInicio: null,
  vigenciaFin: null,
  creadoEn: a('09:00', '2027-01-01'),
  cambiadaEn: a('09:00', '2027-01-01'),
};

const armar = (datos: Partial<DatosDeSesiones> = {}) =>
  armarSesiones({
    fechas: [LUNES],
    clases: [clase],
    recuperaciones: [],
    cierres: [],
    asistencias: [],
    faltas: [],
    titulares: new Map(),
    ...datos,
  });

const asistencia: AsistenciaGuardada = {
  id: 'm1',
  entrenadorId: 'e1',
  claseId: 'c1',
  fecha: LUNES,
  horaInicio: '17:00',
  horaFin: '18:00',
  tipo: 'TITULAR',
  llegadaEn: a('16:55'),
  estadoLlegada: 'PUNTUAL',
  metodo: 'QR',
  motivo: null,
  registradoPor: 'secretaria',
  continuaDe: null,
  anulada: false,
};

describe('qué es una sesión («Definiciones»)', () => {
  it('la clase activa y vigente en su día, creada antes de empezar', () => {
    expect(armar()).toHaveLength(1);
    expect(armar({ fechas: ['2027-03-09'] })).toEqual([]);
    expect(armar({ clases: [{ ...clase, activo: false }] })).toEqual([]);
    expect(armar({ clases: [{ ...clase, vigenciaFin: '2027-02-28' }] })).toEqual([]);
    expect(armar({ clases: [{ ...clase, creadoEn: a('17:00') }] })).toEqual([]);
  });

  it('su recuperación de cierre, con las horas de la recuperación', () => {
    const recuperacion = { claseId: 'c1', fecha: '2027-03-13', horaInicio: '10:00', horaFin: '11:00' };

    expect(armar({ fechas: ['2027-03-13'], recuperaciones: [recuperacion] })).toMatchObject([
      { fecha: '2027-03-13', horaInicio: '10:00', horaFin: '11:00', titularId: 'e1' },
    ]);
  });

  it('lo guardado queda, con su titular, aunque la clase cambie de entrenador o se desactive', () => {
    const otra = { ...clase, entrenadorId: 'e2', activo: false };

    expect(armar({ clases: [otra], asistencias: [asistencia] })).toMatchObject([
      { titularId: 'e1', marca: { id: 'm1' } },
    ]);
    expect(armar({ clases: [otra], faltas: [{ ...asistencia }] })).toMatchObject([{ titularId: 'e1', conFalta: true }]);
  });

  it('una anulada no hace sesión ni titular, pero se recuerda a quién se le anuló', () => {
    const anulada = { ...asistencia, anulada: true };

    expect(armar({ clases: [{ ...clase, activo: false }], asistencias: [anulada] })).toEqual([]);
    expect(armar({ asistencias: [anulada] })).toMatchObject([{ marca: null, anuladaPara: ['e1'] }]);
  });

  it('un cierre que se cruza la marca como cerrada; uno que empieza al terminar, no', () => {
    const cierre = { fecha: LUNES, todoElDia: false, horaInicio: '17:30', horaFin: '18:30' };

    expect(armar({ cierres: [cierre] })[0]?.cerrada).toBe(true);
    expect(armar({ cierres: [{ ...cierre, horaInicio: '18:00' }] })[0]?.cerrada).toBe(false);
  });
});

describe('desde cuándo valen el entrenador, el estado y la vigencia (criterio 18, a)', () => {
  it.each<[string, boolean]>([
    ['16:59:59.999', false],
    ['17:00:00.000', true],
    ['17:30', true],
  ])('cambiada a las %s: ya empezada, %s', (hora, esperado) => {
    expect(armar({ clases: [{ ...clase, cambiadaEn: a(hora) }] })).toMatchObject([{ cambiadaYaEmpezada: esperado }]);
  });

  it('con algo guardado del titular, el titular ya no se lee de la clase', () => {
    const cambiada = { ...clase, entrenadorId: 'e2', cambiadaEn: a('17:30') };

    for (const datos of [{ asistencias: [asistencia] }, { faltas: [{ ...asistencia }] }]) {
      expect(armar({ clases: [cambiada], ...datos })).toMatchObject([{ titularId: 'e1', cambiadaYaEmpezada: false }]);
    }
  });
});

describe('el titular que no estaba (criterio 18, f y g)', () => {
  const titulares = (activo: boolean, bajaEn: string | null, reactivadoEn: string | null) =>
    new Map([
      [
        'e1',
        {
          activo,
          bajaEn: bajaEn === null ? null : a(bajaEn),
          reactivadoEn: reactivadoEn === null ? null : a(reactivadoEn),
        },
      ],
    ]);

  it.each<[string, boolean, string | null, string | null, boolean]>([
    ['activo sin cambios', true, null, null, false],
    ['de baja justo antes de empezar', false, '16:59:59.999', null, true],
    ['de baja justo al empezar: estaba en curso', false, '17:00:00.000', null, false],
    ['de baja después', false, '17:30', null, false],
    ['inactivo desde antes de lo que se lee', false, null, null, true],
    ['reactivado justo antes de empezar', true, null, '16:59:59.999', false],
    ['reactivado justo al empezar', true, null, '17:00:00.000', true],
    ['reactivado después', true, null, '18:30', true],
    ['reactivado y vuelto a desactivar después de empezar', false, '17:30', '16:00', false],
  ])('%s', (_caso, activo, bajaEn, reactivadoEn, ausente) => {
    expect(armar({ titulares: titulares(activo, bajaEn, reactivadoEn) })).toMatchObject([{ titularAusente: ausente }]);
  });
});
