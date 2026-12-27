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
