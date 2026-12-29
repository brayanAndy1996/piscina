import { describe, expect, it } from 'vitest';
import { cotizarInscripcion } from './cotizacion';

const LMV18 = [
  { diaSemana: 1, horaInicio: '18:00' },
  { diaSemana: 3, horaInicio: '18:00' },
  { diaSemana: 5, horaInicio: '18:00' },
] as const;
const PLAN = { precio: '120.00', clasesPorMes: 12 };

describe('cotizarInscripcion (005, criterios 9 y 11; 039, criterios 2 y 4)', () => {
  it('a mitad de mes cobra el precio entero y trae todas las clases del plan (11 de noviembre de 2026, 10:00 en Lima: quedan 9 fechas)', () => {
    expect(cotizarInscripcion(PLAN, LMV18, new Date('2026-11-11T15:00:00.000Z'))).toEqual({
      periodo: { desde: '2026-11', hasta: '2026-11', cantidad: 1 },
      fechaInicio: '2026-11-11',
      fechaFin: '2026-11-30',
      clasesRestantes: 9,
      clasesTotales: 12,
      clasesPorMes: 12,
      precioPlan: '120.00',
      monto: '120.00',
    });
  });

  it('el 1 del mes quedan más fechas que las clases del plan: `clasesRestantes` es informativo y las clases son las del plan', () => {
    const cotizacion = cotizarInscripcion(PLAN, LMV18, new Date('2026-11-01T15:00:00.000Z'));

    expect(cotizacion).toMatchObject({ clasesRestantes: 13, clasesTotales: 12, monto: '120.00' });
  });

  it('un precio con céntimos se cobra al sol entero hacia arriba, una sola vez', () => {
    const cotizacion = cotizarInscripcion(
      { precio: '120.50', clasesPorMes: 12 },
      LMV18,
      new Date('2026-11-01T15:00:00.000Z'),
    );

    expect(cotizacion).toMatchObject({ precioPlan: '120.50', monto: '121.00' });
  });

  it('el último día del mes después de la última clase no queda ninguna fecha (0): quien cotiza responde SIN_CLASES_EN_EL_MES', () => {
    const cotizacion = cotizarInscripcion(PLAN, LMV18, new Date('2026-12-01T04:59:59.000Z'));

    expect(cotizacion).toMatchObject({
      periodo: { desde: '2026-11', hasta: '2026-11', cantidad: 1 },
      clasesRestantes: 0,
      clasesTotales: 12,
    });
  });

  it('el mes y la fecha son los de Lima aunque en UTC ya sea otro día', () => {
    const cotizacion = cotizarInscripcion(PLAN, LMV18, new Date('2026-12-01T05:00:00.000Z'));

    expect(cotizacion).toMatchObject({
      periodo: { desde: '2026-12', hasta: '2026-12', cantidad: 1 },
      fechaInicio: '2026-12-01',
      fechaFin: '2026-12-31',
    });
  });
});
