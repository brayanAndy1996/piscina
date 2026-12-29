import { describe, expect, it } from 'vitest';
import { ErrorDeApi } from '../../api/cliente';
import { detalleDeMesesSinCupo, horasSinCupo, mensajeDeHorasLlenas } from './mensajes';

const sinCupo = (horas: unknown) =>
  new ErrorDeApi(409, { codigo: 'SIN_CUPO', mensaje: 'Sin cupo.', detalles: { horas } });
const LUNES = { diaSemana: 1, horaInicio: '07:00' };

describe('SIN_CUPO con varios meses (039b, criterio 21)', () => {
  it('sin meses (un cobro de un mes) se dice como siempre y no añade detalle', () => {
    const falla = sinCupo([LUNES]);
    expect(mensajeDeHorasLlenas(horasSinCupo(falla))).toBe('Se llenó: Lunes 07:00 a 08:00. Elige otra opción.');
    expect(detalleDeMesesSinCupo(falla)).toBe('');
  });

  it.each([
    [['2027-02'], 'febrero de 2027'],
    [['2027-02', '2027-03'], 'febrero y marzo de 2027'],
    [['2027-01', '2027-02', '2027-04'], 'enero, febrero y abril de 2027'],
    [['2026-12', '2027-01'], 'diciembre de 2026 y enero de 2027'],
  ])('con los meses %j los nombra', (meses, texto) => {
    const falla = sinCupo([{ ...LUNES, meses }]);
    expect(mensajeDeHorasLlenas(horasSinCupo(falla))).toBe(
      `Se llenó: Lunes 07:00 a 08:00 (${texto}). Elige otra opción.`,
    );
    expect(detalleDeMesesSinCupo(falla)).toBe(` Sin lugar: Lunes 07:00 a 08:00 (${texto}).`);
  });
});
