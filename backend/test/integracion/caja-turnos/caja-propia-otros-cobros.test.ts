// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba, leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cobrarEnEfectivoApi,
  cuerpoCobroDeClase,
  type Escenario016,
  instantaneaCompleta,
  prepararEscenarioDe016,
  sembrarClase,
} from '../../utilidades/escenario-clases-particulares';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  prepararEscenarioDeRenovacion,
  registrarRenovacion,
  resumen,
} from '../../utilidades/escenario-renovacion';
import { en } from '../../utilidades/escenario-asistencia';
import { leerPagos } from '../../utilidades/pagos';

// Criterio 15 (crítico, D-39 punto 3, D-04, RN-17), el resto de los cobros: lo mismo con la renovación en efectivo (010a) y con el cobro de una clase particular
// (016a): entran a la caja abierta de quien los hace; sin caja propia, 409 SIN_CAJA_ABIERTA aunque otra persona tenga la suya abierta, y la transacción se revierte.

describe('el cobro de una clase particular entra a la caja de quien cobra (016a, criterio 15)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('criterio 15: el administrador, con su caja abierta junto a la de la secretaria, cobra la clase y el ingreso entra a la caja del administrador', async () => {
    const cajaAdmin = await crearCajaDePrueba(esc.e.A.id, esc.e.adminA.id, { monto_inicial: '0.00' });
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });

    const respuesta = await cobrarEnEfectivoApi(ctx, esc.cookies.admin, clase.id, cuerpoCobroDeClase('50'));

    expect(respuesta.status, respuesta.texto).toBe(201);
    const movimientos = await leerMovimientos(esc.e.A.id);
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0]).toMatchObject({
      caja_id: cajaAdmin.id,
      registrado_por: esc.e.adminA.id,
      concepto: 'CLASE_PARTICULAR',
      metodo: 'EFECTIVO',
      monto: '50.00',
    });
    expect(movimientos[0]?.caja_id).not.toBe(esc.cajaA);
  });

  it('criterio 15: la secretaria dueña de la caja abierta cobra la clase y entra a su caja', async () => {
    await crearCajaDePrueba(esc.e.A.id, esc.e.adminA.id);
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });

    const respuesta = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria, clase.id, cuerpoCobroDeClase('50'));

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await leerMovimientos(esc.e.A.id))[0]).toMatchObject({
      caja_id: esc.cajaA,
      registrado_por: esc.e.secretariaA.id,
    });
  });

  it('criterio 15: S2 sin caja abierta cobra la clase: 409 SIN_CAJA_ABIERTA aunque la secretaria tenga la suya, y no queda pago, movimiento, ticket, clase PAGADA ni auditoría', async () => {
    const clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
    const antes = await instantaneaCompleta(ctx, esc);
    const pagosAntes = (await leerPagos(esc.e.A.id)).length;

    const respuesta = await cobrarEnEfectivoApi(ctx, esc.cookies.secretaria2, clase.id, cuerpoCobroDeClase('50'));

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(respuesta.body?.['codigo']).toBe('SIN_CAJA_ABIERTA');
    expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    expect(await leerPagos(esc.e.A.id)).toHaveLength(pagosAntes);
    expect(await leerMovimientos(esc.e.A.id)).toHaveLength(0);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, 'CAJA_INGRESO_REGISTRADO')).toHaveLength(0);
  });
});

describe('la renovación en efectivo entra a la caja de quien cobra (010a, criterio 15)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('criterio 15: el administrador, con su caja abierta junto a la de la secretaria, renueva en efectivo y el ingreso entra a la caja del administrador', async () => {
    const alumno = await crearAlumnoDeNoviembre(ctx, esc);
    await abrirCajaPara(esc, INSTANTES.viernes27);
    const cajaAdmin = await crearCajaDePrueba(esc.e.A.id, esc.e.adminA.id, {
      fecha: '2026-11-27',
      monto_inicial: '0.00',
    });
    const cookies = en(ctx, esc, INSTANTES.viernes27);

    const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.admin, alumno.alumnoId);

    expect(respuesta.status, respuesta.texto).toBe(201);
    const movimientos = await leerMovimientos(esc.e.A.id);
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0]).toMatchObject({
      caja_id: cajaAdmin.id,
      registrado_por: esc.e.adminA.id,
      concepto: 'MENSUALIDAD',
      metodo: 'EFECTIVO',
      monto: '120.00',
    });
  });

  it('criterio 15: S2 sin caja abierta renueva en efectivo: 409 SIN_CAJA_ABIERTA aunque la secretaria tenga la suya, y no queda pago, movimiento ni auditoría', async () => {
    const alumno = await crearAlumnoDeNoviembre(ctx, esc);
    await abrirCajaPara(esc, INSTANTES.viernes27);
    const cookies = en(ctx, esc, INSTANTES.viernes27);
    const pagosAntes = (await leerPagos(esc.e.A.id)).length;

    const { respuesta } = await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria2, alumno.alumnoId);

    expect(resumen(respuesta)).toEqual([409, 'SIN_CAJA_ABIERTA']);
    expect(await leerPagos(esc.e.A.id)).toHaveLength(pagosAntes);
    expect(await leerMovimientos(esc.e.A.id)).toHaveLength(0);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, 'PAGO_REGISTRADO')).toHaveLength(0);
  });
});
