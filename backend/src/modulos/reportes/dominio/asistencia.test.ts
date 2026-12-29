import { afterEach, describe, expect, it } from 'vitest';
import type { RegistroDeAsistencia, RegistroDeFalta } from '@aquagestion/contratos';
import type { SesionLeida } from '../../asistencia';
import {
  armarAsistenciaGeneral,
  mesesDelPeriodo,
  porcentajeDeTexto,
  promedioDeTexto,
  totalesDelPeriodo,
  totalesDeRegistros,
} from './asistencia';

// Spec 034 (criterios 14 a 16 y 19): sesiones, sumas por clase, promedios y porcentajes con `Decimal`, y los totales de R5. Puras: no dependen de la zona del proceso.

const sesion = (cambios: Partial<SesionLeida> = {}): SesionLeida => ({
  fecha: '2026-11-02',
  claseId: '00000000-0000-4000-8000-000000000001',
  nivel: 'BASICO',
  diaSemana: 1,
  claseHoraInicio: '18:00',
  claseHoraFin: '19:00',
  horaInicio: '18:00',
  horaFin: '19:00',
  deRecuperacionDeCierre: false,
  entrenadorNombres: 'Mario',
  entrenadorApellidos: 'Castro',
  asistentes: 0,
  puntuales: 0,
  tardes: 0,
  deOtroHorario: 0,
  recuperando: 0,
  faltas: 0,
  ...cambios,
});

describe('porcentajes y promedios con un decimal (criterio 16, DT-7)', () => {
  it('redondea la mitad hacia arriba, sin coma flotante', () => {
    expect(porcentajeDeTexto(9, 20)).toBe('45.0');
    expect(porcentajeDeTexto(15, 20)).toBe('75.0');
    expect(porcentajeDeTexto(1, 3)).toBe('33.3');
    expect(porcentajeDeTexto(2, 3)).toBe('66.7');
    // 1 de 8 = 12.5 %; 1 de 16 = 6.25 → 6.3 (mitad hacia arriba); 1 de 32 = 3.125 → 3.1.
    expect(porcentajeDeTexto(1, 8)).toBe('12.5');
    expect(porcentajeDeTexto(1, 16)).toBe('6.3');
    expect(porcentajeDeTexto(1, 32)).toBe('3.1');
    // 1 de 1 600 = 0.0625 → 0.1: con coma flotante, 0.0625 * 1000 sería 62.5 pero 1.005 * 1000 se corta; con Decimal, no.
    expect(porcentajeDeTexto(1, 1600)).toBe('0.1');
  });

  it('con un total en cero, "0.0" y no un error', () => {
    expect(porcentajeDeTexto(0, 0)).toBe('0.0');
    expect(promedioDeTexto(0, 0)).toBe('0.0');
  });

  it('un porcentaje de más de 100 se muestra tal cual (cupo cambiado, 14)', () => {
    expect(porcentajeDeTexto(25, 20)).toBe('125.0');
  });

  it('el promedio por sesión', () => {
    expect(promedioDeTexto(24, 2)).toBe('12.0');
    expect(promedioDeTexto(1, 8)).toBe('0.1');
    expect(promedioDeTexto(3, 8)).toBe('0.4');
  });
});

describe('R4: sesiones, por clase y totales (criterios 15 y 16)', () => {
  afterEach(() => {
    delete process.env['TZ'];
  });

  it('el ejemplo de la spec: cupo 20 con dos lunes de 15 y 9 asistentes a las 18:00 da promedio 12.0 y 60.0 % (24 × 100 ÷ 40)', () => {
    const resultado = armarAsistenciaGeneral(
      [
        sesion({ fecha: '2026-11-02', asistentes: 15, puntuales: 10, tardes: 5 }),
        sesion({ fecha: '2026-11-09', asistentes: 9, puntuales: 9, faltas: 2 }),
      ],
      new Map([['18:00', 20]]),
    );

    expect(resultado.porClase).toHaveLength(1);
    expect(resultado.porClase[0]).toMatchObject({
      sesiones: 2,
      asistentes: 24,
      puntuales: 19,
      tardes: 5,
      faltas: 2,
      promedioPorSesion: '12.0',
    });
    expect(resultado.porHora).toEqual([
      {
        diaSemana: 1,
        horaInicio: '18:00',
        fechas: 2,
        cupo: 20,
        asistentes: 24,
        promedioPorFecha: '12.0',
        porcentajeOcupacion: '60.0',
      },
    ]);
    expect(resultado.totales).toMatchObject({
      sesiones: 2,
      asistentes: 24,
      promedioPorSesion: '12.0',
      porcentajeOcupacion: '60.0',
    });
  });

  it('las clases van en el orden de la grilla (día, hora, nivel e id), los totales suman todas las sesiones y la ocupación mide solo las horas abiertas', () => {
    const lunes18 = '00000000-0000-4000-8000-000000000001';
    const lunes19 = '00000000-0000-4000-8000-000000000003';
    const miercoles = '00000000-0000-4000-8000-000000000002';
    const sesiones = [
      sesion({ claseId: miercoles, diaSemana: 3, fecha: '2026-11-04', asistentes: 5, puntuales: 5 }),
      sesion({
        claseId: lunes19,
        nivel: 'INTERMEDIO',
        claseHoraInicio: '19:00',
        horaInicio: '19:00',
        asistentes: 10,
        puntuales: 10,
      }),
      sesion({ claseId: lunes18, asistentes: 4, puntuales: 4 }),
    ];
    // Las 19:00 están cerradas: su fila no tiene porcentaje y sus asistentes no entran en el total.
    const resultado = armarAsistenciaGeneral(sesiones, new Map([['18:00', 20]]));

    expect(resultado.porClase.map((c) => c.clase.id)).toEqual([lunes18, lunes19, miercoles]);
    expect(resultado.porHora?.map((hora) => [hora.diaSemana, hora.horaInicio, hora.porcentajeOcupacion])).toEqual([
      [1, '18:00', '20.0'],
      [1, '19:00', null],
      [3, '18:00', '25.0'],
    ]);
    expect(resultado.totales.asistentes).toBe(19);
    expect(resultado.totales.porcentajeOcupacion).toBe(porcentajeDeTexto(9, 40));
    expect(resultado.totales.promedioPorSesion).toBe('6.3');
    // Con un filtro de clase, nivel o entrenador no se mide la hora (criterio 36).
    const filtrado = armarAsistenciaGeneral(sesiones, null);
    expect(filtrado.porHora).toBeNull();
    expect(filtrado.totales.porcentajeOcupacion).toBeNull();
  });

  it('una recuperación de cierre es una sesión con su tipo y sus horas; el otro horario y la recuperación agendada van aparte pero cuentan entre los asistentes', () => {
    const resultado = armarAsistenciaGeneral(
      [
        sesion({
          deRecuperacionDeCierre: true,
          horaInicio: '10:00',
          horaFin: '11:00',
          asistentes: 1,
          puntuales: 1,
          recuperando: 1,
          faltas: 1,
        }),
        sesion({ fecha: '2026-11-09', asistentes: 3, puntuales: 2, tardes: 1, deOtroHorario: 1, recuperando: 1 }),
      ],
      null,
    );

    expect(resultado.sesiones[0]).toMatchObject({ tipo: 'RECUPERACION_CIERRE', horaInicio: '10:00', horaFin: '11:00' });
    expect(resultado.sesiones[1]).toMatchObject({ tipo: 'NORMAL', deOtroHorario: 1, recuperando: 1 });
    for (const s of resultado.sesiones) expect(s.asistentes).toBe(s.puntuales + s.tardes);
    expect(resultado.totales).toMatchObject({
      sesiones: 2,
      asistentes: 4,
      deOtroHorario: 1,
      recuperando: 2,
      faltas: 1,
    });
  });

  it('sin sesiones todo está en cero y no hay clases', () => {
    const resultado = armarAsistenciaGeneral([], new Map());

    expect(resultado.sesiones).toEqual([]);
    expect(resultado.porClase).toEqual([]);
    expect(resultado.porHora).toEqual([]);
    expect(resultado.totales).toEqual({
      sesiones: 0,
      asistentes: 0,
      puntuales: 0,
      tardes: 0,
      deOtroHorario: 0,
      recuperando: 0,
      faltas: 0,
      promedioPorSesion: '0.0',
      porcentajeOcupacion: null,
    });
  });

  it('no depende de la zona del proceso (también con TZ=Asia/Tokyo): la fecha y las horas llegan ya en Lima y salen tal cual', () => {
    process.env['TZ'] = 'Asia/Tokyo';
    const resultado = armarAsistenciaGeneral(
      [sesion({ fecha: '2026-12-31', horaInicio: '19:00', horaFin: '20:00' })],
      null,
    );

    expect(resultado.sesiones[0]).toMatchObject({ fecha: '2026-12-31', horaInicio: '19:00', horaFin: '20:00' });
  });
});

describe('R5: totales del mes y del periodo (criterio 19)', () => {
  const asistencia = (cambios: Partial<RegistroDeAsistencia> = {}): RegistroDeAsistencia => ({
    tipo: 'ASISTENCIA',
    fecha: '2026-11-02',
    clase: { horaInicio: '18:00', horaFin: '19:00' },
    horaLlegada: '18:02',
    estadoLlegada: 'PUNTUAL',
    metodo: 'QR',
    registroPosterior: false,
    faltaCubierta: false,
    ...cambios,
  });
  const falta: RegistroDeFalta = {
    tipo: 'FALTA',
    fecha: '2026-11-09',
    clase: { horaInicio: '18:00', horaFin: '19:00' },
  };

  it('cuenta asistencias, puntuales, tardes, faltas sin cubrir y el método', () => {
    const totales = totalesDeRegistros([
      asistencia(),
      asistencia({ estadoLlegada: 'TARDE', metodo: 'MANUAL', registroPosterior: true, faltaCubierta: true }),
      asistencia({ fueraDeHorario: true }),
      falta,
    ]);

    expect(totales).toEqual({ asistencias: 3, puntuales: 2, tardes: 1, faltas: 1, qr: 2, manuales: 1 });
  });

  it('el periodo suma los meses', () => {
    const octubre = totalesDeRegistros([asistencia(), falta]);
    const noviembre = totalesDeRegistros([asistencia({ metodo: 'MANUAL' })]);

    expect(totalesDelPeriodo([{ totales: octubre }, { totales: noviembre }])).toEqual({
      asistencias: 2,
      puntuales: 2,
      tardes: 0,
      faltas: 1,
      qr: 1,
      manuales: 1,
    });
  });

  it('los meses del periodo, en orden y cruzando el año', () => {
    expect(mesesDelPeriodo('2026-10', '2026-11')).toEqual(['2026-10', '2026-11']);
    expect(mesesDelPeriodo('2026-11', '2026-11')).toEqual(['2026-11']);
    expect(mesesDelPeriodo('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(mesesDelPeriodo('2026-01', '2026-12')).toHaveLength(12);
  });
});
