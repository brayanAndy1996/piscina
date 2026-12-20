import type { MesDeApertura } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { ErrorDeApi } from '../../api/cliente';
import { limitesDeLaApertura, mensajeMesNoPermitido, sePuedeAbrirHoy, textoDeLaApertura } from './aperturas';

// Spec 031b, criterio 25: los textos de la sección «Inscripción anticipada». Solo muestran lo que dice la API.

function mes(extra: Partial<MesDeApertura>): MesDeApertura {
  return {
    mes: '2027-01',
    abreEl: null,
    ventanaDesde: '2026-12-27',
    inscripcionDesde: '2026-12-27',
    abierta: false,
    ...extra,
  };
}

describe('textoDeLaApertura', () => {
  it('sin apertura dice cuándo abre la ventana y cuántos días de diciembre son', () => {
    expect(textoDeLaApertura(mes({}))).toBe(
      'Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre).',
    );
  });

  it('con la apertura ya abierta dice desde cuándo', () => {
    expect(textoDeLaApertura(mes({ abreEl: '2026-12-10', inscripcionDesde: '2026-12-10', abierta: true }))).toBe(
      'Abiertas desde el 10/12.',
    );
  });

  it('con la ventana abierta sin apertura también dice desde cuándo', () => {
    expect(textoDeLaApertura(mes({ abierta: true }))).toBe('Abiertas desde el 27/12.');
  });

  it('una apertura programada para más adelante dice que se abre ese día', () => {
    expect(textoDeLaApertura(mes({ abreEl: '2026-12-20', inscripcionDesde: '2026-12-20' }))).toBe(
      'Las inscripciones para enero se abren el 20/12, la fecha que elegiste.',
    );
  });

  it('una apertura posterior a la ventana avisa que manda la ventana', () => {
    expect(textoDeLaApertura(mes({ abreEl: '2026-12-29' }))).toBe(
      'Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre). La fecha que elegiste, el 29/12, es posterior.',
    );
  });

  it('una apertura igual a la ventana no dice que la fecha elegida es posterior', () => {
    expect(textoDeLaApertura(mes({ abreEl: '2026-12-27' }))).toBe(
      'Las inscripciones para enero se abren el 27/12 (últimos 5 días de diciembre).',
    );
  });

  it('con un solo día de ventana dice «último día» y cuenta el mes de 30 días', () => {
    expect(textoDeLaApertura(mes({ mes: '2026-12', ventanaDesde: '2026-11-30', inscripcionDesde: '2026-11-30' }))).toBe(
      'Las inscripciones para diciembre se abren el 30/11 (último día de noviembre).',
    );
  });
});

describe('límites y «Abrir hoy»', () => {
  it('el campo de fecha admite solo los días del mes anterior, sin mirar el reloj', () => {
    expect(limitesDeLaApertura('2027-01')).toEqual({ min: '2026-12-01', max: '2026-12-31' });
    expect(limitesDeLaApertura('2027-03')).toEqual({ min: '2027-02-01', max: '2027-02-28' });
  });

  it('«Abrir hoy» solo si hoy es del mes anterior y todavía no está abierta', () => {
    expect(sePuedeAbrirHoy(mes({}), '2026-12-18')).toBe(true);
    expect(sePuedeAbrirHoy(mes({ mes: '2027-02', ventanaDesde: '2027-01-27' }), '2026-12-18')).toBe(false);
    expect(sePuedeAbrirHoy(mes({ abierta: true }), '2026-12-28')).toBe(false);
  });
});

describe('mensajeMesNoPermitido', () => {
  it('nombra los meses que dice la API', () => {
    const error = new ErrorDeApi(409, {
      codigo: 'MES_NO_PERMITIDO',
      mensaje: 'x',
      detalles: { mesesPermitidos: ['2027-01', '2027-02'] },
    });
    expect(mensajeMesNoPermitido(error)).toBe(
      'Solo se puede programar la apertura de enero de 2027 y febrero de 2027. Actualizamos la lista.',
    );
  });

  it('sin detalles usa el mensaje de la API', () => {
    expect(
      mensajeMesNoPermitido(new ErrorDeApi(409, { codigo: 'MES_NO_PERMITIDO', mensaje: 'Mensaje de la API' })),
    ).toBe('Mensaje de la API');
  });
});
