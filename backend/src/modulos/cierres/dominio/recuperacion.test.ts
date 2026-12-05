import { describe, expect, it } from 'vitest';
import {
  horaFinDeLaRecuperacion,
  motivoDeRecuperacionNoPermitida,
  recuperacionYaEmpezo,
  ventanaDeLaRecuperacion,
} from './recuperacion';

// Spec 017b, criterios 23 y 26 (prueba no protegida): la ventana de la recuperación y las tres decisiones de su fecha, exactas en America/Lima.

const AHORA = new Date('2026-12-09T15:00:00.000Z'); // miércoles 9/12/2026 a las 10:00 de Lima

describe('la ventana de la recuperación', () => {
  it('dura una hora y termina en punto', () => {
    expect(horaFinDeLaRecuperacion('08:00')).toBe('09:00');
    expect(horaFinDeLaRecuperacion('19:00')).toBe('20:00');
  });

  it('es [inicio, fin) en America/Lima: el sábado 12/12 de 19:00 a 20:00 va de las 00:00Z a las 01:00Z del domingo', () => {
    const { inicio, fin } = ventanaDeLaRecuperacion('2026-12-12', '19:00');

    expect(inicio.toISOString()).toBe('2026-12-13T00:00:00.000Z');
    expect(fin.toISOString()).toBe('2026-12-13T01:00:00.000Z');
  });

  it('ya empezó a la hora exacta de su inicio y no un milisegundo antes', () => {
    const inicio = ventanaDeLaRecuperacion('2026-12-12', '19:00').inicio;

    expect(recuperacionYaEmpezo('2026-12-12', '19:00', new Date(inicio.getTime() - 1))).toBe(false);
    expect(recuperacionYaEmpezo('2026-12-12', '19:00', inicio)).toBe(true);
  });
});

describe('qué fecha vale para la recuperación', () => {
  const base = { fechaDelCierre: '2026-12-07', diaDeLaClase: 1, fecha: '2026-12-12', horaInicio: '19:00' };

  it('permite un día futuro del mismo mes y de otro día de la semana', () => {
    expect(motivoDeRecuperacionNoPermitida(base, AHORA)).toBeNull();
  });

  it('rechaza lo que ya empezó (PASADO), incluso a la hora exacta, antes que cualquier otro motivo', () => {
    const empieza = ventanaDeLaRecuperacion('2026-12-09', '10:00').inicio;

    expect(motivoDeRecuperacionNoPermitida({ ...base, fecha: '2026-12-09', horaInicio: '10:00' }, empieza)).toBe(
      'PASADO',
    );
    expect(motivoDeRecuperacionNoPermitida({ ...base, fecha: '2026-11-02' }, AHORA)).toBe('PASADO');
  });

  it('rechaza otro mes que el del cierre (OTRO_MES), aunque sea futuro', () => {
    expect(motivoDeRecuperacionNoPermitida({ ...base, fecha: '2027-01-02' }, AHORA)).toBe('OTRO_MES');
  });

  it('rechaza el día de la semana de la clase (DIA_DE_LA_CLASE): el lunes 14/12 para una clase de los lunes', () => {
    expect(motivoDeRecuperacionNoPermitida({ ...base, fecha: '2026-12-14' }, AHORA)).toBe('DIA_DE_LA_CLASE');
  });

  it('el último día del mes cuenta como el mes del cierre y el 31/12 a las 19:00 de Lima sigue siendo diciembre', () => {
    const resultado = motivoDeRecuperacionNoPermitida({ ...base, fecha: '2026-12-31', horaInicio: '19:00' }, AHORA);

    expect(resultado).toBeNull();
  });
});
