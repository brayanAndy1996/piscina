// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerMovimientos } from '../../utilidades/caja';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { renovacionDe } from '../../utilidades/escenario-renovacion';
import { leerAlumnos, leerMatriculas, llenarClase } from '../../utilidades/inscripciones';
import {
  aprobar,
  bloqueos,
  CODIGO_BLOQUEO,
  cookieDeAlumno,
  cookieDelIngreso,
  deudor,
  dia,
  DIA_15,
  DIA_16,
  DIA_PAGO,
  estadoYCodigo,
  exigirAbierta,
  exigirBloqueada,
  ingresar,
  ir,
  irConCaja,
  pagarEnEfectivo,
  pagoIdDe,
  prepararB,
  rechazar,
  registrarYape,
  RUTA_MI_CUENTA,
  seleccion,
  usuarioDe,
} from './utilidades-b';

// Criterio 11 (crítico, D-43 punto 20): pagar no reactiva. Si el alumno estaba bloqueado, en la misma transacción se guarda el bloqueo con su fecha
// de inicio y la cuenta sigue bloqueada hasta que alguien la reactive. Quien paga del 1 al 15, o tiene un pago en revisión desde antes del 16, nunca
// queda bloqueado. Si el pago falla, no se guarda nada. El cobro, el ticket, la caja, las matrículas y el estado del alumno no cambian.
//
// Ana tiene noviembre pagado: el día 16 de deuda es el 16/12 y el pago de la prueba es el de diciembre.

describe('pagar no reactiva (criterio 11)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    ana = await deudor(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const filas = () => bloqueos(ana.academiaId, ana.alumnoId);
  const matriculaDe = async (mes: number) =>
    (await leerMatriculas(ana.academiaId)).find((m) => m.alumno_id === ana.alumnoId && m.mes === mes);

  /** La fila abierta que deja pagar estando bloqueada: desde el 16/12, con noviembre como último mes pagado. */
  async function exigirBloqueoGuardado(): Promise<void> {
    const guardadas = await filas();
    expect(guardadas, 'un solo bloqueo guardado').toHaveLength(1);
    expect(dia(guardadas[0]?.bloqueada_desde ?? null)).toBe(DIA_16);
    expect(dia(guardadas[0]?.pagado_hasta ?? null)).toBe('2026-11-30');
    expect([guardadas[0]?.reactivada_en, guardadas[0]?.reactivada_por]).toEqual([null, null]);
  }

  async function exigirSigueBloqueada(): Promise<void> {
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
    const ingreso = await ingresar(ctx, ana.dni);
    expect(usuarioDe(ingreso)['cuentaBloqueada'], ingreso.texto).toBe(true);
    await exigirBloqueada(ctx, cookieDelIngreso(ingreso));
  }

  it('en efectivo: cobra como siempre (201, ticket, caja, matrícula y estado), guarda el bloqueo y la cuenta sigue bloqueada', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    const movimientosAntes = (await leerMovimientos(ana.academiaId)).length;

    const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));

    const { renovacion, pago } = renovacionDe(respuesta);
    expect([renovacion.estado, pago.estado]).toEqual(['VIGENTE', 'CONFIRMADO']);
    expect(pago.numeroTicket).not.toBeNull();
    expect((await leerMovimientos(ana.academiaId)).length).toBe(movimientosAntes + 1);
    expect((await matriculaDe(12))?.estado).toBe('VIGENTE');
    expect((await leerAlumnos(ana.academiaId)).find((a) => a.id === ana.alumnoId)?.['estado']).toBe('ALUMNO_ACTIVO');
    await exigirBloqueoGuardado();
    await exigirSigueBloqueada();
    const cuenta = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDeAlumno(ctx, ana) });
    expect([cuenta.body?.['estado'], cuenta.body?.['pagoRecibido']]).toEqual(['BLOQUEADA', true]);
  });

  it('pagar no reactiva aunque pasen semanas: en enero sigue bloqueada', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    expect((await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))).status).toBe(201);

    ir(ctx, esc, '2027-01-05');

    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
    expect(await filas()).toHaveLength(1);
  });

  it('al registrar un comprobante ya guarda el bloqueo y no se abre mientras se revisa; aprobarlo tampoco la abre', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);

    const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
    expect(registro.status, registro.texto).toBe(201);
    await exigirBloqueoGuardado();
    await exigirSigueBloqueada();

    const aprobacion = await aprobar(ctx, cookies.secretaria, pagoIdDe(registro));
    expect(aprobacion.status, aprobacion.texto).toBe(200);
    await exigirBloqueoGuardado();
    await exigirSigueBloqueada();
  });

  it('un comprobante rechazado deja el bloqueo guardado y la cuenta bloqueada', async () => {
    const cookies = ir(ctx, esc, DIA_PAGO);
    const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
    expect(registro.status, registro.texto).toBe(201);

    expect((await rechazar(ctx, cookies.secretaria, pagoIdDe(registro))).status).toBe(200);

    await exigirBloqueoGuardado();
    await exigirSigueBloqueada();
  });

  it('quien paga el 15/12 a las 23:59:59.999 nunca queda bloqueado, ni se guarda nada', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_15, '23:59:59.999');
    expect((await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))).status).toBe(201);

    ir(ctx, esc, DIA_16, '00:00:00.000');
    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
    ir(ctx, esc, '2026-12-31', '23:59:59.999');
    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
    expect(await filas()).toEqual([]);
    const cuenta = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDeAlumno(ctx, ana) });
    expect(cuenta.body?.['estado'], cuenta.texto).toBe('SIN_AVISO');
  });

  it('quien paga el 16/12 a las 00:00:00.000 sí queda bloqueado y guardado', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_16, '00:00:00.000');

    expect((await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))).status).toBe(201);

    await exigirBloqueoGuardado();
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
  });

  it('un pago en revisión desde antes del 16 que se aprueba después nunca bloquea ni guarda nada', async () => {
    let cookies = ir(ctx, esc, '2026-12-14');
    const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
    expect(registro.status, registro.texto).toBe(201);

    cookies = await irConCaja(ctx, esc, DIA_PAGO);
    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
    const enRevision = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDeAlumno(ctx, ana) });
    expect(enRevision.body?.['estado'], enRevision.texto).toBe('EN_REVISION');
    expect((await aprobar(ctx, cookies.secretaria, pagoIdDe(registro))).status).toBe(200);

    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
    expect(await filas()).toEqual([]);
  });

  describe('si el pago falla no se guarda nada', () => {
    async function exigirNadaGuardado(): Promise<void> {
      expect(await filas()).toEqual([]);
      await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
    }

    it('sin caja abierta', async () => {
      // La caja abierta es la del 11/11, no la de hoy.
      const cookies = ir(ctx, esc, DIA_PAGO);

      const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(respuesta.body?.['codigo']).not.toBe(CODIGO_BLOQUEO);
      await exigirNadaGuardado();
    });

    it.each(['efectivo', 'comprobante'] as const)('sin cupo, por %s', async (via) => {
      const cookies = await irConCaja(ctx, esc, DIA_PAGO);
      await llenarClase(ana.academiaId, esc.e.lunes.id, esc.e.plan.id, 20, { mes: { anio: 2026, mes: 12 } });

      const respuesta =
        via === 'efectivo'
          ? await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))
          : await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      await exigirNadaGuardado();
    });
  });
});
