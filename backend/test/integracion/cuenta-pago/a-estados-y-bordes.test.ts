// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { en } from '../../utilidades/escenario-asistencia';
import { enLima } from '../../utilidades/caja';
import { sembrarCobro } from '../../utilidades/cobros';
import { type Escenario039c, prepararEscenario039c } from '../cobro-039c/escenario';
import {
  alumnaCon,
  bloqueosDe,
  cerrarBloqueo,
  comprobarCuenta,
  cuerpo200,
  darCuenta,
  type EstadoDeCuenta,
  fichaDeCuenta,
  fijar,
  sembrarBloqueo,
} from './utilidades-a';

// Criterios 1 (filas 1, 5, 6 y 7) y 2 (críticos, D-43 punto 20, RNF-12): el estado de la cuenta sale en cada petición del reloj, en America/Lima, sin que corra ninguna tarea, y no depende de la zona del proceso. Un bloqueo guardado (la fila abierta de
// `bloqueos_cuenta`) mantiene bloqueada una cuenta que ya pagó; uno cerrado no.

type Paso = [dia: string, hora: string, estado: EstadoDeCuenta, dias: number | null];

const ENERO_PAGADO: Paso[] = [
  ['2027-01-15', '12:00', 'SIN_AVISO', null],
  ['2027-01-31', '23:59:59.999', 'SIN_AVISO', null],
  ['2027-02-01', '00:00:00.000', 'RENUEVA', null],
  ['2027-02-12', '23:59:59.999', 'RENUEVA', null],
  ['2027-02-13', '00:00:00.000', 'POR_BLOQUEAR', 3],
  ['2027-02-13', '23:59:59.999', 'POR_BLOQUEAR', 3],
  ['2027-02-14', '12:00', 'POR_BLOQUEAR', 2],
  ['2027-02-15', '00:00:00.000', 'POR_BLOQUEAR', 1],
  ['2027-02-15', '23:59:59.999', 'POR_BLOQUEAR', 1],
  ['2027-02-16', '00:00:00.000', 'BLOQUEADA', null],
  ['2027-03-30', '12:00', 'BLOQUEADA', null],
];

describe('043a: el estado de la cuenta (criterios 1 y 2)', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function recorrer(pagados: readonly string[], pasos: readonly Paso[]): Promise<void> {
    const ana = await alumnaCon(esc, pagados);
    for (const [dia, hora, estado, dias] of pasos) {
      fijar(ctx, dia, hora);
      await comprobarCuenta(ctx, ana, estado, dias);
    }
    // Leer el estado no guarda nada ni necesita ninguna tarea (DT-1).
    expect(await bloqueosDe(esc.e.A.id)).toEqual([]);
  }

  describe.each(['UTC', 'Asia/Tokyo'])('criterio 2: con el proceso en TZ=%s', (zona) => {
    const original = process.env['TZ'];
    beforeEach(() => {
      process.env['TZ'] = zona;
    });
    afterEach(() => {
      if (original === undefined) delete process.env['TZ'];
      else process.env['TZ'] = original;
    });

    it('con enero de 2027 pagado: aviso el 01/02, 3, 2 y 1 los días 13 a 15 y bloqueada a las 00:00 del 16/02', async () => {
      await recorrer(['2027-01'], ENERO_PAGADO);
    });

    it('con febrero pagado se bloquea el 16/03', async () => {
      await recorrer(
        ['2027-02'],
        [
          ['2027-02-28', '23:59:59.999', 'SIN_AVISO', null],
          ['2027-03-01', '00:00:00.000', 'RENUEVA', null],
          ['2027-03-15', '23:59:59.999', 'POR_BLOQUEAR', 1],
          ['2027-03-16', '00:00:00.000', 'BLOQUEADA', null],
        ],
      );
    });

    it('con diciembre de 2026 pagado se bloquea el 16/01/2027', async () => {
      await recorrer(
        ['2026-12'],
        [
          ['2026-12-31', '23:59:59.999', 'SIN_AVISO', null],
          ['2027-01-01', '00:00:00.000', 'RENUEVA', null],
          ['2027-01-13', '10:00', 'POR_BLOQUEAR', 3],
          ['2027-01-15', '23:59:59.999', 'POR_BLOQUEAR', 1],
          ['2027-01-16', '00:00:00.000', 'BLOQUEADA', null],
        ],
      );
    });
  });

  it('la ficha dice el día en que se bloqueará (bloqueaEl) y lo pagado', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    const instante = enLima('2027-02-13', '10:00');
    const cookies = en(ctx, esc, instante);

    const ficha = cuerpo200(await fichaDeCuenta(ctx, cookies.secretaria, ana.alumnoId));

    expect(ficha).toMatchObject({
      hoy: '2027-02-13',
      estado: 'POR_BLOQUEAR',
      diasParaBloqueo: 3,
      pagadoHasta: '2027-01-31',
      bloqueaEl: '2027-02-16',
    });
  });

  it('un mes FINALIZADA también es un mes pagado', async () => {
    const sembrado = await sembrarCobro({
      academiaId: esc.e.A.id,
      planId: esc.plan100.id,
      claseIds: [esc.lunes07.id],
      desde: { anio: 2027, mes: 1 },
      meses: 1,
      conSolicitud: false,
      estado: 'FINALIZADA',
    });
    const ana = await darCuenta(esc.e.A.id, sembrado.alumnoId, sembrado.dni);

    fijar(ctx, '2027-02-13');
    await comprobarCuenta(ctx, ana, 'POR_BLOQUEAR', 3);
    fijar(ctx, '2027-02-16');
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
  });

  it('un bloqueo guardado mantiene bloqueada una cuenta con el mes pagado, aunque pasen meses', async () => {
    const ana = await alumnaCon(esc, ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
    fijar(ctx, '2027-02-20');
    await comprobarCuenta(ctx, ana, 'SIN_AVISO');

    await sembrarBloqueo(esc.e.A.id, ana.alumnoId);

    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    fijar(ctx, '2027-05-10');
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
  });

  it('un bloqueo guardado y ya cerrado no bloquea', async () => {
    const ana = await alumnaCon(esc, ['2027-01', '2027-02']);
    const bloqueo = await sembrarBloqueo(esc.e.A.id, ana.alumnoId);
    await cerrarBloqueo(esc.e.A.id, bloqueo, esc.e.secretariaA.id);

    fijar(ctx, '2027-02-20');

    await comprobarCuenta(ctx, ana, 'SIN_AVISO');
  });

  it('el bloqueo guardado de una persona no bloquea a otra', async () => {
    const ana = await alumnaCon(esc, ['2027-01', '2027-02']);
    const otra = await alumnaCon(esc, ['2027-01', '2027-02']);
    await sembrarBloqueo(esc.e.A.id, otra.alumnoId);

    fijar(ctx, '2027-02-20');

    await comprobarCuenta(ctx, ana, 'SIN_AVISO');
    await comprobarCuenta(ctx, otra, 'BLOQUEADA');
  });
});
