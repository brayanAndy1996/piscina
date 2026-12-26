// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarPagoPendiente } from '../../utilidades/cobros';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarClase, sembrarPagoDeClase } from '../../utilidades/escenario-clases-particulares';
import { enLima } from '../../utilidades/caja';
import { leerPagos } from '../../utilidades/pagos';
import { aprobar, rechazar } from '../cobro-039b/escenario';
import { type Escenario039c, irA, prepararEscenario039c, renovar, sembrar } from '../cobro-039c/escenario';
import { type Alumna, alumnaCon, bloqueosDe, comprobarCuenta, fijar } from './utilidades-a';

// Criterio 5 (crítico, P-3, RN-04, RN-28): un pago `PENDIENTE_VERIFICACION` de una mensualidad del alumno, de cualquier mes, deja la cuenta abierta con `EN_REVISION` mientras se debe; al aprobarlo, `SIN_AVISO` sin reactivar nada; al rechazarlo, vuelve la
// regla de los días (y si ya pasó el día 15, se bloquea en ese instante). El de una clase particular, en revisión o confirmado, no cambia nada. «Ana» tiene enero de 2027 pagado: el 10/02 es su día 10 y el 20/02, el 20.

describe('043a: pago en revisión, aprobado, rechazado y clase particular (criterio 5)', () => {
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

  const pagoPendiente = async (alumnoId: string): Promise<string> => {
    const pendientes = (await leerPagos(esc.e.A.id)).filter(
      (p) => p.alumno_id === alumnoId && p.estado === 'PENDIENTE_VERIFICACION',
    );
    expect(pendientes).toHaveLength(1);
    return (pendientes[0] as { id: string }).id;
  };

  /** Recepción registra un Yape de febrero el `dia` (por la API) y devuelve el pago. */
  async function yapeDeFebrero(ana: Alumna, dia: string): Promise<string> {
    const cookies = await irA(ctx, esc, dia);
    const respuesta = await renovar(ctx, esc, cookies.secretaria, ana.alumnoId, { mes: '2027-02', via: 'YAPE' });
    expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(201);
    return pagoPendiente(ana.alumnoId);
  }

  it('un Yape registrado el 10/02 y sin resolver el 20/02: EN_REVISION y la cuenta abierta', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    fijar(ctx, '2027-02-10');
    await comprobarCuenta(ctx, ana, 'RENUEVA');

    await yapeDeFebrero(ana, '2027-02-10');

    for (const [dia, hora] of [
      ['2027-02-10', '10:00'],
      ['2027-02-13', '10:00'],
      ['2027-02-16', '00:00:00.000'],
      ['2027-02-20', '10:00'],
    ] as const) {
      fijar(ctx, dia, hora);
      await comprobarCuenta(ctx, ana, 'EN_REVISION');
    }
    expect(await bloqueosDe(esc.e.A.id)).toEqual([]);
  });

  it('si se aprueba el 20/02, SIN_AVISO sin reactivar nada', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    const pagoId = await yapeDeFebrero(ana, '2027-02-10');
    const cookies = await irA(ctx, esc, '2027-02-20');
    await comprobarCuenta(ctx, ana, 'EN_REVISION');

    const respuesta = await aprobar(ctx, cookies.secretaria, pagoId);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);

    const cuenta = await comprobarCuenta(ctx, ana, 'SIN_AVISO');
    expect(cuenta['pagadoHasta']).toBe('2027-02-28');
    expect(await bloqueosDe(esc.e.A.id)).toEqual([]);
  });

  it('si se rechaza el 20/02, la cuenta queda bloqueada en ese instante', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    const pagoId = await yapeDeFebrero(ana, '2027-02-10');
    const cookies = await irA(ctx, esc, '2027-02-20');
    await comprobarCuenta(ctx, ana, 'EN_REVISION');

    const respuesta = await rechazar(ctx, cookies.secretaria, pagoId);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);

    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    expect(await bloqueosDe(esc.e.A.id)).toEqual([]);
  });

  it('si se rechaza el 11/02, sigue en RENUEVA y se bloquea el 16/02 como siempre', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    const pagoId = await yapeDeFebrero(ana, '2027-02-10');
    const cookies = await irA(ctx, esc, '2027-02-11');

    const respuesta = await rechazar(ctx, cookies.secretaria, pagoId);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);

    await comprobarCuenta(ctx, ana, 'RENUEVA');
    fijar(ctx, '2027-02-15', '23:59:59.999');
    await comprobarCuenta(ctx, ana, 'POR_BLOQUEAR', 1);
    fijar(ctx, '2027-02-16', '00:00:00.000');
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
  });

  it('cuenta un pago en revisión de cualquier mes: el de un mes futuro', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    const abril = await sembrar(esc, {
      desde: { anio: 2027, mes: 4 },
      meses: 1,
      conSolicitud: false,
      alumnoId: ana.alumnoId,
    });
    await sembrarPagoPendiente(abril, { fechaOperacion: '2027-02-18' });

    fijar(ctx, '2027-02-20');

    await comprobarCuenta(ctx, ana, 'EN_REVISION');
  });

  it('un pago en revisión de un mes que ya terminó sigue contando hasta que alguien lo resuelva', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    await yapeDeFebrero(ana, '2027-02-10');

    fijar(ctx, '2027-04-20');

    await comprobarCuenta(ctx, ana, 'EN_REVISION');
  });

  it('el pago en revisión de otro alumno no abre la cuenta de Ana', async () => {
    const ana = await alumnaCon(esc, ['2027-01']);
    const otra = await alumnaCon(esc, ['2027-01']);
    await yapeDeFebrero(otra, '2027-02-10');

    fijar(ctx, '2027-02-20');

    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    await comprobarCuenta(ctx, otra, 'EN_REVISION');
  });

  describe('una clase particular no cambia nada', () => {
    const claseParticular = (alumnoId: string) => sembrarClase(esc, { alumnoId, fecha: '2027-02-25' });

    it('con su Yape en revisión, los días siguen contando', async () => {
      const ana = await alumnaCon(esc, ['2027-01']);
      const clase = await claseParticular(ana.alumnoId);
      await sembrarPagoDeClase(esc, clase, { registradoEn: enLima('2027-02-03', '10:00') });

      for (const [dia, estado, dias] of [
        ['2027-02-05', 'RENUEVA', null],
        ['2027-02-14', 'POR_BLOQUEAR', 2],
        ['2027-02-20', 'BLOQUEADA', null],
      ] as const) {
        fijar(ctx, dia);
        await comprobarCuenta(ctx, ana, estado, dias);
      }
    });

    it('con su pago confirmado, tampoco cubre ningún día', async () => {
      const ana = await alumnaCon(esc, ['2027-01']);
      const clase = await claseParticular(ana.alumnoId);
      const pago = await sembrarPagoDeClase(esc, clase, { registradoEn: enLima('2027-02-03', '10:00') });
      const cookies = await irA(ctx, esc, '2027-02-04');
      const respuesta = await aprobar(ctx, cookies.secretaria, pago.id);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);

      fijar(ctx, '2027-02-05');
      const cuenta = await comprobarCuenta(ctx, ana, 'RENUEVA');
      expect(cuenta['pagadoHasta']).toBe('2027-01-31');
      fijar(ctx, '2027-02-20');
      await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    });
  });
});
