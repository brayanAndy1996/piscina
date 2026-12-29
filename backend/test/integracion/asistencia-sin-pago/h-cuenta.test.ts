// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EscenarioDeAsistencia, rechazoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { comprobarCuenta, cuerpo200, fichaDeCuenta } from '../cuenta-pago/utilidades-a';
import {
  aprobar,
  bloqueos,
  exigirReactivada,
  exigirSinPago,
  ir,
  irConCaja,
  pagarEnEfectivo,
  pagoIdDe,
  prepararB,
  reactivar,
  rechazar,
  registrarYape,
  seleccion,
} from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  auditorias,
  auditoriasNuevas,
  darPermiso,
  exigirOk,
  exigirRutasDe043b,
  FEBRERO,
  LUN_1,
  LUN_1_MAR,
  marcarEn,
  MAR_16,
  MIE_10,
  MIE_17,
  retirar,
  SAB_20,
  VIE_12,
  VIE_19,
} from './utilidades';

// Criterio 30 (crítico, D-43 punto 20, P-5): con un permiso vigente la cuenta no se bloquea y muestra `RENUEVA`, también después del día 15. Al usar la última clase, retirarlo o terminar el mes, vuelve la
// regla normal. Activarlo en una cuenta bloqueada la abre mientras dure y cierra el bloqueo guardado, si había. Quien paga con el permiso vigente no necesita reactivación; quien lo agotó, se bloqueó y paga, sí.

describe('043b: el permiso y el bloqueo (criterio 30)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoSinPagar;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutasDe043b(ctx.app);
    esc = await prepararB(ctx);
    ana = await alumno(esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const secretaria = (dia: string, hora = '10:00') => ir(ctx, esc, dia, hora).secretaria;
  const permitir = (tope: number, dia = LUN_1, hora = '10:00') =>
    darPermiso(ctx, secretaria(dia, hora), ana.alumnoId, tope);
  const filas = () => bloqueos(ana.academiaId, ana.alumnoId);

  it('con un permiso vigente, los días 13, 14 y 15 y después del 16 muestra RENUEVA sin cuenta regresiva, y la cuenta sigue abierta', async () => {
    await permitir(4);

    for (const [dia, hora] of [
      ['2027-02-12', '10:00'],
      ['2027-02-13', '10:00'],
      ['2027-02-15', '23:59:59.999'],
      [MAR_16, '00:00:00.000'],
      [SAB_20, '10:00'],
      ['2027-02-28', '23:59:59.999'],
    ] as const) {
      ir(ctx, esc, dia, hora);
      await comprobarCuenta(ctx, ana, 'RENUEVA');
    }
    expect(await filas()).toEqual([]);
  });

  it('la ficha no la da por bloqueada ni ofrece reactivar', async () => {
    await permitir(4);
    const cookie = secretaria(SAB_20);

    const ficha = cuerpo200(await fichaDeCuenta(ctx, cookie, ana.alumnoId));

    expect(ficha).toMatchObject({
      estado: 'RENUEVA',
      diasParaBloqueo: null,
      bloqueadaDesde: null,
      puedeReactivar: false,
    });
  });

  it('un pago en revisión manda sobre el permiso: EN_REVISION', async () => {
    await permitir(4);
    const cookies = await irConCaja(ctx, esc, MIE_10);
    const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
    expect(registro.status, registro.texto).toBe(201);

    ir(ctx, esc, SAB_20);
    await comprobarCuenta(ctx, ana, 'EN_REVISION');
  });

  it('al usar la última clase después del día 15, queda bloqueada en ese instante; antes seguía abierta', async () => {
    await permitir(1);
    ir(ctx, esc, MIE_17, '18:04');
    await comprobarCuenta(ctx, ana, 'RENUEVA');

    await asistir(ctx, esc, ana, MIE_17);

    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    expect(await filas(), 'no se guarda ningún bloqueo hasta que pague').toEqual([]);
  });

  it('al usar la última clase antes del día 13, sigue la regla normal', async () => {
    await permitir(1);

    await asistir(ctx, esc, ana, LUN_1);

    ir(ctx, esc, '2027-02-12');
    await comprobarCuenta(ctx, ana, 'RENUEVA');
    ir(ctx, esc, '2027-02-13');
    await comprobarCuenta(ctx, ana, 'POR_BLOQUEAR', 3);
    ir(ctx, esc, MAR_16, '00:00');
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
  });

  it('al retirarlo después del día 15, queda bloqueada en ese instante', async () => {
    await permitir(4);
    const cookie = secretaria(VIE_19);
    await comprobarCuenta(ctx, ana, 'RENUEVA');

    exigirOk(await retirar(ctx, cookie, ana.alumnoId), 'retirar');

    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
  });

  it('retirado antes del día 13, vuelve la cuenta regresiva', async () => {
    await permitir(4);
    exigirOk(await retirar(ctx, secretaria(VIE_12), ana.alumnoId), 'retirar');

    ir(ctx, esc, '2027-02-14');
    await comprobarCuenta(ctx, ana, 'POR_BLOQUEAR', 2);
  });

  it('terminado el mes, el permiso de febrero ya no la abre', async () => {
    await permitir(4);

    ir(ctx, esc, LUN_1_MAR, '00:00:00.000');

    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
  });

  it('activarlo en una cuenta bloqueada la abre mientras dure, y al agotarlo se vuelve a bloquear', async () => {
    ir(ctx, esc, SAB_20);
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');

    await permitir(1, SAB_20);

    await comprobarCuenta(ctx, ana, 'RENUEVA');
    await asistir(ctx, esc, ana, '2027-02-22');
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
  });

  it('activarlo en una cuenta con un bloqueo guardado lo cierra, con quién y auditoría', async () => {
    const cookies = await irConCaja(ctx, esc, SAB_20);
    const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
    expect(registro.status, registro.texto).toBe(201);
    expect((await rechazar(ctx, cookies.secretaria, pagoIdDe(registro))).status).toBe(200);
    expect(await filas()).toMatchObject([{ reactivada_en: null }]);
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    const antes = await auditorias(ana.academiaId);

    await permitir(4, SAB_20, '11:00');

    const [fila] = await filas();
    expect(fila?.reactivada_en).not.toBeNull();
    expect(fila?.reactivada_por).toBe(esc.e.secretariaA.id);
    expect(await filas()).toHaveLength(1);
    await comprobarCuenta(ctx, ana, 'RENUEVA');
    const nuevas = await auditoriasNuevas(ana.academiaId, antes);
    expect(nuevas.map((n) => n.accion)).toContain('PERMISO_SIN_PAGO_ACTIVADO');
  });

  it('un bloqueo guardado de un mes anterior (pagado y sin reactivar) se cierra al dar el permiso del mes siguiente', async () => {
    const cookies = await irConCaja(ctx, esc, SAB_20);
    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
    expect(pago.status, pago.texto).toBe(201);
    expect(await filas()).toMatchObject([{ reactivada_en: null }]);
    ir(ctx, esc, LUN_1_MAR);
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');

    await permitir(4, LUN_1_MAR);

    expect((await filas())[0]?.reactivada_en).not.toBeNull();
    await comprobarCuenta(ctx, ana, 'RENUEVA');
  });

  it.each(['en efectivo', 'con un Yape aprobado'] as const)(
    'quien paga %s con el permiso vigente después del día 15 no queda bloqueado ni necesita reactivación',
    async (via) => {
      await permitir(4);
      const cookies = await irConCaja(ctx, esc, SAB_20);

      if (via === 'en efectivo') {
        const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
        expect(pago.status, pago.texto).toBe(201);
      } else {
        const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
        expect(registro.status, registro.texto).toBe(201);
        expect(await filas(), 'registrar el comprobante no guarda ningún bloqueo').toEqual([]);
        const aprobado = await aprobar(ctx, cookies.secretaria, pagoIdDe(registro));
        expect(aprobado.status, aprobado.texto).toBe(200);
      }

      expect(await filas()).toEqual([]);
      await comprobarCuenta(ctx, ana, 'SIN_AVISO');
    },
  );

  it('quien agotó el permiso, se bloqueó y paga, sí necesita reactivación', async () => {
    await permitir(1);
    await asistir(ctx, esc, ana, MIE_17);
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    const cookies = await irConCaja(ctx, esc, VIE_19);
    exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'SIN_PAGO');

    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));

    expect(pago.status, pago.texto).toBe(201);
    expect(await filas()).toMatchObject([{ reactivada_en: null }]);
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');
    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);
    await comprobarCuenta(ctx, ana, 'SIN_AVISO');
  });

  it('un rechazo de la lectura no cambia el acceso de la cuenta', async () => {
    await permitir(1);

    rechazoDe(await marcarEn(ctx, esc, ana, MIE_17, '19:30'), 'FUERA_DE_HORARIO', 'AMARILLA');

    await comprobarCuenta(ctx, ana, 'RENUEVA');
  });
});
