import { describe, expect, it } from 'vitest';
import { decidirMarcado, decidirPosterior, type EntradaDeLaDecision, type EntradaDelPosterior } from './validaciones';

// 017a, criterios 13 y 14: el lugar de `CLASE_CERRADA` en las tablas de validaciones del marcado y del registro posterior.

const MATRICULA = { clasesTotales: 12, clasesUsadas: 0, creadaEn: new Date('2026-11-11T15:00:00.000Z') };
const CLASE = { horaInicio: '19:00', horaFin: '20:00' };

const marcado = (sobre: Partial<EntradaDeLaDecision> = {}): EntradaDeLaDecision => ({
  ahora: new Date('2026-12-08T00:10:00.000Z'),
  hoy: '2026-12-07',
  toleranciaMinutos: 10,
  alumnoInactivo: false,
  yaMarcoHoy: false,
  matricula: MATRICULA,
  pagoEnVerificacion: false,
  claseDeHoy: CLASE,
  claseCerrada: true,
  ...sobre,
});

const posterior = (sobre: Partial<EntradaDelPosterior> = {}): EntradaDelPosterior => ({
  ahora: new Date('2026-12-08T01:30:00.000Z'),
  hoy: '2026-12-07',
  fecha: '2026-12-07',
  horaLlegada: '19:10',
  toleranciaMinutos: 10,
  alumnoInactivo: false,
  yaTieneAsistencia: false,
  matricula: MATRICULA,
  clase: CLASE,
  claseCerrada: true,
  ...sobre,
});

describe('decidirMarcado con la clase cerrada (criterio 13)', () => {
  it('una clase cerrada dentro de su ventana responde CLASE_CERRADA', () => {
    expect(decidirMarcado(marcado())).toEqual({ tipo: 'RECHAZO', codigo: 'CLASE_CERRADA' });
  });

  it('va después de FUERA_DE_HORARIO y antes de CLASE_NO_INCLUIDA', () => {
    expect(decidirMarcado(marcado({ ahora: new Date('2026-12-08T01:00:00.000Z') }))).toMatchObject({
      codigo: 'FUERA_DE_HORARIO',
    });
    expect(decidirMarcado(marcado({ claseDeHoy: null }))).toMatchObject({ codigo: 'FUERA_DE_HORARIO' });
    expect(
      decidirMarcado(marcado({ matricula: { ...MATRICULA, creadaEn: new Date('2026-12-08T00:05:00.000Z') } })),
    ).toMatchObject({ codigo: 'CLASE_CERRADA' });
    expect(
      decidirMarcado(
        marcado({
          claseCerrada: false,
          matricula: { ...MATRICULA, creadaEn: new Date('2026-12-08T00:05:00.000Z') },
        }),
      ),
    ).toMatchObject({ codigo: 'CLASE_NO_INCLUIDA' });
  });

  it('los rechazos anteriores siguen ganando', () => {
    expect(decidirMarcado(marcado({ alumnoInactivo: true }))).toMatchObject({ codigo: 'ALUMNO_INACTIVO' });
    expect(decidirMarcado(marcado({ yaMarcoHoy: true }))).toMatchObject({ codigo: 'ASISTENCIA_YA_REGISTRADA' });
    expect(decidirMarcado(marcado({ matricula: { ...MATRICULA, clasesUsadas: 12 } }))).toMatchObject({
      codigo: 'SIN_CLASES_RESTANTES',
    });
  });

  it('sin la clave, o con false, la clase no está cerrada (lo existente no cambia)', () => {
    const sinClave: Record<string, unknown> = { ...marcado() };
    delete sinClave['claseCerrada'];
    expect(decidirMarcado(sinClave as unknown as ReturnType<typeof marcado>)).toMatchObject({
      tipo: 'REGISTRAR',
      estadoLlegada: 'PUNTUAL',
    });
    expect(decidirMarcado(marcado({ claseCerrada: false }))).toMatchObject({ tipo: 'REGISTRAR' });
  });
});

describe('decidirPosterior con la clase cerrada (criterio 14)', () => {
  it('una ocurrencia cerrada responde CLASE_CERRADA', () => {
    expect(decidirPosterior(posterior())).toEqual({ tipo: 'RECHAZO', codigo: 'CLASE_CERRADA' });
  });

  it('va después de FUERA_DE_HORARIO y antes de CLASE_NO_TERMINADA', () => {
    expect(decidirPosterior(posterior({ clase: null }))).toMatchObject({ codigo: 'FUERA_DE_HORARIO' });
    const enCurso = posterior({ ahora: new Date('2026-12-08T00:30:00.000Z') });
    expect(decidirPosterior(enCurso)).toMatchObject({ codigo: 'CLASE_CERRADA' });
    expect(decidirPosterior({ ...enCurso, claseCerrada: false })).toMatchObject({ codigo: 'CLASE_NO_TERMINADA' });
  });

  it('los rechazos anteriores siguen ganando', () => {
    expect(decidirPosterior(posterior({ alumnoInactivo: true }))).toMatchObject({ codigo: 'ALUMNO_INACTIVO' });
    expect(decidirPosterior(posterior({ fecha: '2026-12-08' }))).toMatchObject({ codigo: 'FECHA_NO_PERMITIDA' });
  });

  it('sin cierre, el registro es el de siempre', () => {
    expect(decidirPosterior(posterior({ claseCerrada: false }))).toMatchObject({ tipo: 'REGISTRAR' });
  });
});
