import { describe, expect, it } from 'vitest';
import type { CierreDeReporteDeAsistencia, ClaseParticular, ExcepcionDeReporte } from '@aquagestion/contratos';
import type { HoraDeLaSemana } from '../../matriculas';
import {
  armarExcepciones,
  armarOcupacionPorHora,
  cifrasDeClasesParticulares,
  clasesParticularesPorEntrenador,
  filaDeClaseParticular,
  totalesDeCierres,
} from './operacion';

// Spec 034b (criterios 23, 25, 27 y 29): las cifras de R10, R11, R13 y R15, solas y sin tocar la base. Puras: no dependen de la zona del proceso. Las pruebas de integración cubren las rutas y el cuadre
// con las pantallas.

const particular = (cambios: Partial<ClaseParticular> & { entrenadorId?: string } = {}): ClaseParticular => {
  const { entrenadorId = 'e1', ...resto } = cambios;
  return {
    id: '00000000-0000-4000-8000-000000000001',
    alumno: { id: 'a1', nombres: 'Paola', apellidos: 'Quispe Rojas', estado: 'ALUMNO_ACTIVO' },
    entrenador: { id: entrenadorId, nombres: 'Mario', apellidos: 'Castro' },
    fecha: '2026-11-05',
    horaInicio: '10:00',
    horaFin: '11:00',
    duracionMinutos: 60,
    precio: '50.00',
    estado: 'CREADA',
    ultimoPago: null,
    creadaEn: '2026-11-01T15:00:00.000Z',
    autorizadaEn: null,
    cancelacion: null,
    ...resto,
  };
};

const pago = (estado: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO', monto: string) => ({
  id: '00000000-0000-4000-8000-0000000000aa',
  estado,
  metodo: 'EFECTIVO' as const,
  monto,
  numeroTicket: null,
  motivoRechazo: null,
});

describe('R10: las cifras de las clases particulares (criterio 23)', () => {
  const lista = [
    particular({ estado: 'REALIZADA', ultimoPago: pago('CONFIRMADO', '50.10') }),
    particular({ estado: 'PAGADA', ultimoPago: pago('CONFIRMADO', '80.20') }),
    particular({ estado: 'AUTORIZADA', ultimoPago: pago('PENDIENTE_VERIFICACION', '60.00') }),
    particular({ estado: 'AUTORIZADA' }),
    particular({ estado: 'CREADA' }),
    particular({ estado: 'CANCELADA' }),
  ];

  it('cuenta todas las generadas, las que llegaron a autorizarse, las cobradas, las realizadas y las canceladas, y suma lo confirmado con Decimal', () => {
    expect(cifrasDeClasesParticulares(lista)).toEqual({
      generadas: 6,
      autorizadas: 4,
      cobradas: 2,
      realizadas: 1,
      canceladas: 1,
      montoCobrado: '130.30',
    });
  });

  it('una clase en verificación (autorizada con un pago pendiente) no es cobrada ni suma al monto', () => {
    const cifras = cifrasDeClasesParticulares([
      particular({ estado: 'AUTORIZADA', ultimoPago: pago('PENDIENTE_VERIFICACION', '60.00') }),
    ]);
    expect(cifras).toMatchObject({ cobradas: 0, montoCobrado: '0.00' });
  });

  it('suma montos que en coma flotante no cuadrarían (0.10 + 0.20) y sin conjunto da cero', () => {
    expect(
      cifrasDeClasesParticulares([
        particular({ estado: 'PAGADA', ultimoPago: pago('CONFIRMADO', '0.10') }),
        particular({ estado: 'PAGADA', ultimoPago: pago('CONFIRMADO', '0.20') }),
      ]).montoCobrado,
    ).toBe('0.30');
    expect(cifrasDeClasesParticulares([])).toEqual({
      generadas: 0,
      autorizadas: 0,
      cobradas: 0,
      realizadas: 0,
      canceladas: 0,
      montoCobrado: '0.00',
    });
  });

  it('la fila lleva el último pago solo con método, estado y monto, y nunca los ids', () => {
    const fila = filaDeClaseParticular(particular({ estado: 'PAGADA', ultimoPago: pago('CONFIRMADO', '80.20') }));
    expect(fila.pago).toEqual({ metodo: 'EFECTIVO', estado: 'CONFIRMADO', monto: '80.20' });
    expect(Object.keys(fila).sort()).toEqual([
      'alumno',
      'duracionMinutos',
      'entrenador',
      'estado',
      'fecha',
      'horaFin',
      'horaInicio',
      'pago',
      'precio',
    ]);
    expect(fila.alumno).toEqual({ nombres: 'Paola', apellidos: 'Quispe Rojas' });
    expect(filaDeClaseParticular(particular()).pago).toBeNull();
  });

  it('agrupa por la persona del entrenador (dos con el mismo nombre son dos filas) y ordena por apellidos, nombres e id', () => {
    const porEntrenador = clasesParticularesPorEntrenador([
      particular({ entrenadorId: 'e2', estado: 'CANCELADA' }),
      particular({ entrenadorId: 'e1', estado: 'REALIZADA', ultimoPago: pago('CONFIRMADO', '50.00') }),
      particular({ entrenadorId: 'e3', estado: 'CREADA' }),
    ]);
    expect(porEntrenador.map((fila) => fila.generadas)).toEqual([1, 1, 1]);
    expect(porEntrenador.map((fila) => fila.montoCobrado)).toEqual(['50.00', '0.00', '0.00']);
    const ordenados = clasesParticularesPorEntrenador([
      { ...particular({ entrenadorId: 'e1' }), entrenador: { id: 'e1', nombres: 'Zoe', apellidos: 'Aguirre' } },
      { ...particular({ entrenadorId: 'e2' }), entrenador: { id: 'e2', nombres: 'Ana', apellidos: 'Zapata' } },
      { ...particular({ entrenadorId: 'e3' }), entrenador: { id: 'e3', nombres: 'Ana', apellidos: 'Aguirre' } },
    ]);
    expect(ordenados.map((fila) => `${fila.entrenador.apellidos} ${fila.entrenador.nombres}`)).toEqual([
      'Aguirre Ana',
      'Aguirre Zoe',
      'Zapata Ana',
    ]);
  });
});

describe('R11: la ocupación por hora (criterios 25 y 26; 038b, criterio 37)', () => {
  const hora = (cambios: Partial<HoraDeLaSemana>): HoraDeLaSemana => ({
    diaSemana: 1,
    horaInicio: '18:00',
    horaFin: '19:00',
    cupo: 20,
    pagados: 0,
    reservados: 0,
    extras: 0,
    ocupados: 0,
    libres: 20,
    ...cambios,
  });

  it('el porcentaje usa Decimal, una hora cerrada no lo tiene y los totales miden las abiertas', () => {
    const { horas, totales } = armarOcupacionPorHora(
      [
        hora({ pagados: 4, reservados: 2, ocupados: 6, libres: 14 }),
        hora({ diaSemana: 4, pagados: 22, ocupados: 22, libres: 0 }),
        hora({ diaSemana: 6, horaInicio: '10:00', horaFin: '11:00', cupo: null, extras: 6, ocupados: 6, libres: 0 }),
      ],
      {},
    );
    expect(horas.map((fila) => fila.porcentajeOcupacion)).toEqual(['30.0', '110.0', null]);
    expect(totales).toEqual({ horas: 3, cupo: 40, ocupados: 34, libres: 14, porcentajeOcupacion: '70.0' });
  });

  it('los filtros de día y hora se combinan con «y»; sin filas, los totales quedan en cero y sin porcentaje', () => {
    const filas = [hora({}), hora({ diaSemana: 3 }), hora({ diaSemana: 3, horaInicio: '19:00', horaFin: '20:00' })];
    expect(armarOcupacionPorHora(filas, { diaSemana: 3, horaInicio: '18:00' }).horas).toHaveLength(1);
    expect(armarOcupacionPorHora(filas, { horaInicio: '12:00' }).totales).toEqual({
      horas: 0,
      cupo: 0,
      ocupados: 0,
      libres: 0,
      porcentajeOcupacion: null,
    });
  });
});

describe('R13: las excepciones (criterio 27)', () => {
  const persona = { nombres: 'Ana', apellidos: 'Zapata' };
  const recuperable = (fecha: string, hora: string): ExcepcionDeReporte => ({
    fecha,
    hora,
    tipo: 'RECUPERABLE',
    alumno: persona,
    registradoPor: persona,
    motivo: 'Enfermedad',
    detalle: { mesOrigen: '2026-10', cantidad: 2, usadas: 0, fechaLimite: '2026-12-31', estado: 'VIGENTE' },
  });
  const ajuste = (fecha: string, hora: string): ExcepcionDeReporte => ({
    fecha,
    hora,
    tipo: 'AJUSTE_MONTO',
    alumno: persona,
    registradoPor: persona,
    motivo: 'Descuento',
    detalle: {
      mes: '2026-11',
      plan: { nombre: 'Plan' },
      montoCalculado: '120.00',
      montoAnterior: null,
      montoAjustado: '100.00',
    },
  });

  it('se ordenan por fecha, hora e id y se cuentan por tipo', () => {
    const { excepciones, totales } = armarExcepciones([
      { id: 'c', fila: ajuste('2026-11-05', '09:00') },
      { id: 'b', fila: recuperable('2026-11-05', '09:00') },
      { id: 'a', fila: recuperable('2026-11-03', '23:59') },
      { id: 'd', fila: ajuste('2026-11-05', '08:59') },
    ]);
    expect(excepciones.map((fila) => `${fila.fecha} ${fila.hora} ${fila.tipo}`)).toEqual([
      '2026-11-03 23:59 RECUPERABLE',
      '2026-11-05 08:59 AJUSTE_MONTO',
      '2026-11-05 09:00 RECUPERABLE',
      '2026-11-05 09:00 AJUSTE_MONTO',
    ]);
    expect(totales).toEqual({ RECUPERABLE: 2, RECUPERACION: 0, FUERA_HORARIO: 0, AJUSTE_MONTO: 2 });
  });

  it('sin excepciones, todo en cero', () => {
    expect(armarExcepciones([])).toEqual({
      excepciones: [],
      totales: { RECUPERABLE: 0, RECUPERACION: 0, FUERA_HORARIO: 0, AJUSTE_MONTO: 0 },
    });
  });
});

describe('R15: los totales de los cierres (criterio 29)', () => {
  const clase = (recuperada: boolean) => ({
    clase: { id: 'c', nivel: 'BASICO' as const, diaSemana: 1 as const, horaInicio: '18:00', horaFin: '19:00' },
    entrenador: { nombres: 'Mario', apellidos: 'Castro' },
    alumnosAfectados: 3,
    recuperacion: recuperada ? { fecha: '2026-11-21', horaInicio: '10:00', horaFin: '11:00' } : null,
  });
  const cierre = (estado: 'VIGENTE' | 'ANULADO', clases: ReturnType<typeof clase>[]): CierreDeReporteDeAsistencia => ({
    fecha: '2026-11-16',
    todoElDia: true,
    horaInicio: null,
    horaFin: null,
    motivo: 'FERIADO',
    detalle: null,
    estado,
    anulacion: estado === 'ANULADO' ? { en: '2026-11-08T15:00:00.000Z', motivo: 'Se anuló' } : null,
    clases,
  });

  it('cuenta cierres, anulados, clases afectadas y las que tienen y no tienen recuperación; un cierre anulado no suma clases', () => {
    expect(
      totalesDeCierres([
        cierre('VIGENTE', [clase(true), clase(false), clase(false)]),
        cierre('ANULADO', []),
        cierre('VIGENTE', [clase(true)]),
      ]),
    ).toEqual({ cierres: 3, anulados: 1, clasesAfectadas: 4, conRecuperacion: 2, sinRecuperacion: 2 });
    expect(totalesDeCierres([])).toEqual({
      cierres: 0,
      anulados: 0,
      clasesAfectadas: 0,
      conRecuperacion: 0,
      sinRecuperacion: 0,
    });
  });
});
