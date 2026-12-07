import { afterEach, describe, expect, it } from 'vitest';
import { rangoDelListado } from './rango';

// Spec 019, criterio 19 y DT-14: el rango del listado del administrador (M−11 a M+1 por omisión, hasta 36 meses).

const TZ_ORIGINAL = process.env['TZ'];

afterEach(() => {
  if (TZ_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = TZ_ORIGINAL;
});

const NOVIEMBRE = new Date('2026-11-11T15:00:00.000Z');

describe.each(['UTC', 'Asia/Tokyo'])('rangoDelListado, con el proceso en TZ=%s', (zona) => {
  const poner = () => {
    process.env['TZ'] = zona;
  };

  it('sin desde ni hasta, de M−11 a M+1', () => {
    poner();

    expect(rangoDelListado({}, NOVIEMBRE)).toEqual({ ok: true, desde: '2025-12', hasta: '2026-12' });
  });

  it('M es el mes de hoy en Lima: a las 23:59:59.999 del 30/11 es noviembre y a las 00:00 del 1/12 es diciembre', () => {
    poner();

    expect(rangoDelListado({}, new Date('2026-12-01T04:59:59.999Z'))).toEqual({
      ok: true,
      desde: '2025-12',
      hasta: '2026-12',
    });
    expect(rangoDelListado({}, new Date('2026-12-01T05:00:00.000Z'))).toEqual({
      ok: true,
      desde: '2026-01',
      hasta: '2027-01',
    });
    expect(rangoDelListado({}, new Date('2027-01-01T04:59:59.999Z'))).toEqual({
      ok: true,
      desde: '2026-01',
      hasta: '2027-01',
    });
  });

  it('con solo hasta, desde es 12 meses antes (13 meses de ancho)', () => {
    poner();

    expect(rangoDelListado({ hasta: '2026-06' }, NOVIEMBRE)).toEqual({ ok: true, desde: '2025-06', hasta: '2026-06' });
  });

  it('con solo hasta cerca del 2000, desde no baja de 2000-01', () => {
    poner();

    expect(rangoDelListado({ hasta: '2000-05' }, NOVIEMBRE)).toEqual({ ok: true, desde: '2000-01', hasta: '2000-05' });
  });

  it('con solo desde, hasta es M+1', () => {
    poner();

    expect(rangoDelListado({ desde: '2026-01' }, NOVIEMBRE)).toEqual({ ok: true, desde: '2026-01', hasta: '2026-12' });
  });

  it('con los dos, los respeta; exactamente 36 meses vale y 37 no', () => {
    poner();

    expect(rangoDelListado({ desde: '2024-01', hasta: '2026-12' }, NOVIEMBRE)).toEqual({
      ok: true,
      desde: '2024-01',
      hasta: '2026-12',
    });
    expect(rangoDelListado({ desde: '2024-01', hasta: '2027-01' }, NOVIEMBRE)).toMatchObject({
      ok: false,
      campo: 'desde',
    });
  });

  it('con solo desde muy antiguo, el rango hasta M+1 pasa de 36 meses: error en desde', () => {
    poner();

    expect(rangoDelListado({ desde: '2000-01' }, NOVIEMBRE)).toMatchObject({ ok: false, campo: 'desde' });
  });

  it('con solo desde posterior a M+1, el rango queda invertido: error en desde', () => {
    poner();

    expect(rangoDelListado({ desde: '2027-02' }, NOVIEMBRE)).toMatchObject({ ok: false, campo: 'desde' });
    expect(rangoDelListado({ desde: '2026-12' }, NOVIEMBRE)).toEqual({ ok: true, desde: '2026-12', hasta: '2026-12' });
  });

  it('desde posterior a hasta es un error en desde', () => {
    poner();
    const resultado = rangoDelListado({ desde: '2026-05', hasta: '2026-04' }, NOVIEMBRE);

    expect(resultado).toMatchObject({ ok: false, campo: 'desde' });
    if (!resultado.ok) expect(resultado.mensaje).toBeTruthy();
  });
});
