// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { marcar, rechazoDe, type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { comprobarCuenta } from '../cuenta-pago/utilidades-a';
import { estadoYCodigo, ir, irConCaja, pagarEnEfectivo, prepararB, seleccion } from '../cuenta-pago/utilidades-b';
import {
  activar,
  alumno,
  type AlumnoSinPagar,
  asistir,
  auditorias,
  auditoriasNuevas,
  comprobarInvariante,
  darPermiso,
  DOM_28,
  exigirOk,
  exigirRutasDe043b,
  FEBRERO,
  LUN_1,
  LUN_1_MAR,
  LUN_8,
  marcarEn,
  MIE_3,
  permisos,
  resultadoSinPago,
  retirar,
  sinPago,
  VIE_5,
} from './utilidades';

// Criterio 24 (crítico, P-2): `DELETE` sobre la misma ruta retira el permiso (deja de valer en la siguiente lectura, conserva lo asistido y audita; repetirlo es 200 sin escribir); se puede volver a activar con
// sus `usadas`; el permiso de febrero vale hasta el 28/02 a las 23:59:59.999 y el 01/03 a las 00:00 ya no; pagar M lo deja sin efecto sin tocarlo.

describe('043b: retirar y vencer el permiso (criterio 24)', () => {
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
    await darPermiso(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, ana.alumnoId, 4);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const secretaria = (dia: string, hora = '10:00') => ir(ctx, esc, dia, hora).secretaria;

  it('retirarlo responde 200, deja de valer en la siguiente lectura, conserva lo asistido y audita', async () => {
    await asistir(ctx, esc, ana, LUN_1);
    const asistidas = await sinPago(ana);
    const registro = await auditorias(ana.academiaId);

    exigirOk(await retirar(ctx, secretaria(LUN_1, '19:00'), ana.alumnoId), 'retirar');

    const [fila] = await permisos(ana);
    expect(fila).toMatchObject({ tope: 4, usadas: 1, retirado_por: esc.e.secretariaA.id });
    expect(fila?.retirado_en).not.toBeNull();
    expect(await sinPago(ana)).toEqual(asistidas);
    const nuevas = await auditoriasNuevas(ana.academiaId, registro);
    expect(nuevas).toMatchObject([{ actor_id: esc.e.secretariaA.id }]);
    const detalles = rechazoDe(await marcarEn(ctx, esc, ana, MIE_3), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
    expect(detalles).toMatchObject({ permisoSinPago: { usadas: 1, tope: 4 } });
    await comprobarInvariante(ana.academiaId);
  });

  it('retirarlo dos veces es 200 sin escribir ni auditar', async () => {
    exigirOk(await retirar(ctx, secretaria(LUN_1, '11:00'), ana.alumnoId), 'retirar');
    const [filas, registro] = [await permisos(ana), await auditorias(ana.academiaId)];

    exigirOk(await retirar(ctx, secretaria(MIE_3), ana.alumnoId), 'retirar otra vez');

    expect(await permisos(ana)).toEqual(filas);
    expect(await auditoriasNuevas(ana.academiaId, registro)).toEqual([]);
  });

  it('el admin también lo retira', async () => {
    exigirOk(await retirar(ctx, ir(ctx, esc, LUN_1, '11:00').admin, ana.alumnoId), 'retirar');
    expect(await permisos(ana)).toMatchObject([{ retirado_por: esc.e.adminA.id }]);
  });

  it('se vuelve a activar con sus usadas: sigue la misma fila y el escáner vuelve a dejar pasar', async () => {
    await asistir(ctx, esc, ana, LUN_1);
    exigirOk(await retirar(ctx, secretaria(LUN_1, '19:00'), ana.alumnoId), 'retirar');

    await darPermiso(ctx, secretaria(MIE_3), ana.alumnoId, 4);

    expect(await permisos(ana)).toMatchObject([{ tope: 4, usadas: 1, retirado_en: null, retirado_por: null }]);
    expect(resultadoSinPago(await marcarEn(ctx, esc, ana, MIE_3)).sinPago).toEqual({ usadas: 2, tope: 4 });
    await comprobarInvariante(ana.academiaId);
  });

  it('retirado, no se puede volver a activar con un tope menor que lo usado', async () => {
    await asistir(ctx, esc, ana, LUN_1);
    await asistir(ctx, esc, ana, MIE_3);
    exigirOk(await retirar(ctx, secretaria(MIE_3, '19:00'), ana.alumnoId), 'retirar');

    const respuesta = await activar(ctx, secretaria(VIE_5), ana.alumnoId, 1);

    expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'TOPE_MENOR_A_LO_USADO']);
    expect(await permisos(ana)).toMatchObject([{ tope: 4, usadas: 2 }]);
    expect((await permisos(ana))[0]?.retirado_en).not.toBeNull();
  });

  it('el permiso de febrero vale hasta el 28/02 a las 23:59:59.999 y el 01/03 a las 00:00 ya no', async () => {
    ir(ctx, esc, DOM_28, '23:59:59.999');
    await comprobarCuenta(ctx, ana, 'RENUEVA');

    ir(ctx, esc, LUN_1_MAR, '00:00:00.000');
    await comprobarCuenta(ctx, ana, 'BLOQUEADA');

    const detalles = rechazoDe(await marcarEn(ctx, esc, ana, LUN_1_MAR), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
    expect(detalles, 'no hay permiso de marzo').not.toHaveProperty('permisoSinPago');
    expect(await permisos(ana)).toMatchObject([{ mes: 2, usadas: 0 }]);
  });

  it('el mes siguiente, activarlo otra vez crea el de marzo desde cero y el de febrero queda como estaba', async () => {
    await asistir(ctx, esc, ana, LUN_1);
    const [deFebrero] = await permisos(ana);

    await darPermiso(ctx, secretaria(LUN_1_MAR), ana.alumnoId, 2);

    const filas = await permisos(ana);
    expect(filas).toMatchObject([
      { mes: 2, usadas: 1 },
      { mes: 3, tope: 2, usadas: 0 },
    ]);
    expect(filas[0]).toEqual(deFebrero);
    expect(resultadoSinPago(await marcarEn(ctx, esc, ana, LUN_1_MAR)).sinPago).toEqual({ usadas: 1, tope: 2 });
  });

  it('pagar el mes lo deja sin efecto sin tocarlo: el escáner vuelve a la mensualidad', async () => {
    await asistir(ctx, esc, ana, LUN_1);
    const [antes] = await permisos(ana);
    const cookies = await irConCaja(ctx, esc, VIE_5);

    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));

    expect(pago.status, pago.texto).toBe(201);
    expect(await permisos(ana)).toEqual([antes]);
    const cookiesDespues = ir(ctx, esc, LUN_8, '18:05');
    const resultado = resultadoSinPago(await marcar(ctx, 'QR', cookiesDespues.secretaria, ana));
    expect(resultado).not.toHaveProperty('sinPago');
    expect(resultado.clases).toEqual({ usadas: 2, totales: 12, restantes: 10 });
  });
});
