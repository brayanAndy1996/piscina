// spec: 043-pagos-pendientes (pruebas protegidas)
import { rechazoAsistenciaSchema } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { type EscenarioDeAsistencia, cambiarMatricula, rechazoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { ir, irConCaja, pagarEnEfectivo, prepararB, seleccion } from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  comprobarInvariante,
  darPermiso,
  exigirOk,
  exigirRutasDe043b,
  FEBRERO,
  LUN_1,
  LUN_8,
  marcarEn,
  matriculaDe,
  MIE_3,
  ponerEnVerificacion,
  retirar,
  sinPago,
  usadas,
  VIE_5,
} from './utilidades';

// Criterio 28 (crítico, RN-14, RN-15): el orden es `ALUMNO_INACTIVO` → `ASISTENCIA_YA_REGISTRADA` → permiso → `FUERA_DE_HORARIO` → `CLASE_CERRADA` → `HORA_LLENA`. Con el permiso agotado o retirado el
// código es el de hoy y `detalles.permisoSinPago` lleva `{ usadas, tope }`. Con M pagado y sin clases restantes, el permiso no sirve. Un rechazo no consume el tope.

describe('043b: cuándo no pasa (criterio 28)', () => {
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

  const permitir = (tope: number) => darPermiso(ctx, ir(ctx, esc, LUN_1, '10:00').secretaria, ana.alumnoId, tope);

  it('un alumno INACTIVO con permiso: ALUMNO_INACTIVO, aunque ya haya marcado y sea fuera de horario', async () => {
    await permitir(4);
    await asistir(ctx, esc, ana, LUN_1);
    await cambiarAlumno(ana.academiaId, ana.alumnoId, { estado: 'INACTIVO' });

    rechazoDe(await marcarEn(ctx, esc, ana, LUN_1, '19:30'), 'ALUMNO_INACTIVO', 'ROJA');
    rechazoDe(await marcarEn(ctx, esc, ana, MIE_3), 'ALUMNO_INACTIVO', 'ROJA');
    expect(await usadas(ana)).toEqual([1]);
  });

  it.each([1, 4])(
    'ya marcó hoy con un permiso de %i: ASISTENCIA_YA_REGISTRADA, también fuera de su hora, y no consume',
    async (tope) => {
      await permitir(tope);
      await asistir(ctx, esc, ana, LUN_1);

      for (const hora of ['18:30', '19:30']) {
        const detalles = rechazoDe(await marcarEn(ctx, esc, ana, LUN_1, hora), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
        expect(detalles.asistenciaDeHoy).toMatchObject({ horaLlegada: '18:05', estadoLlegada: 'PUNTUAL' });
      }
      expect(await usadas(ana)).toEqual([1]);
      expect(await sinPago(ana)).toHaveLength(1);
    },
  );

  it('agotado: MENSUALIDAD_NO_VIGENTE con permisoSinPago {usadas, tope}, que es parte del contrato', async () => {
    await permitir(2);
    await asistir(ctx, esc, ana, LUN_1);
    await asistir(ctx, esc, ana, MIE_3);

    const detalles = rechazoDe(await marcarEn(ctx, esc, ana, VIE_5), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');

    expect(detalles).toMatchObject({ permisoSinPago: { usadas: 2, tope: 2 } });
    expect(detalles.clases).toBeNull();
    expect(rechazoAsistenciaSchema.safeParse(detalles).success).toBe(true);
    expect(await usadas(ana)).toEqual([2]);
    await comprobarInvariante(ana.academiaId);
  });

  it('agotado y con el pago en verificación: PAGO_EN_VERIFICACION con permisoSinPago', async () => {
    await permitir(1);
    await asistir(ctx, esc, ana, LUN_1);
    await ponerEnVerificacion(esc, ana);

    const detalles = rechazoDe(await marcarEn(ctx, esc, ana, MIE_3), 'PAGO_EN_VERIFICACION', 'ROJA');

    expect(detalles).toMatchObject({ permisoSinPago: { usadas: 1, tope: 1 } });
  });

  it.each(['agotado', 'retirado'] as const)(
    '%s y fuera de su hora: manda el permiso (el código de la mensualidad), no FUERA_DE_HORARIO',
    async (caso) => {
      await permitir(1);
      if (caso === 'agotado') await asistir(ctx, esc, ana, LUN_1);
      else exigirOk(await retirar(ctx, ir(ctx, esc, LUN_1, '10:30').secretaria, ana.alumnoId), 'retirar');

      const detalles = rechazoDe(await marcarEn(ctx, esc, ana, MIE_3, '19:30'), 'MENSUALIDAD_NO_VIGENTE', 'ROJA');

      expect(detalles).toMatchObject({ permisoSinPago: { usadas: caso === 'agotado' ? 1 : 0, tope: 1 } });
    },
  );

  it('con el permiso vigente, fuera de horario va antes que la piscina cerrada y la hora llena', async () => {
    await permitir(4);
    await sembrarCierre(esc, { fecha: LUN_1 });
    await ponerCupo(ana.academiaId, '18:00', null);

    rechazoDe(await marcarEn(ctx, esc, ana, LUN_1, '19:30'), 'FUERA_DE_HORARIO', 'AMARILLA');
    expect(await usadas(ana)).toEqual([0]);
  });

  it('con la piscina cerrada y la hora llena: CLASE_CERRADA', async () => {
    await permitir(4);
    await sembrarCierre(esc, { fecha: LUN_1 });
    await ponerCupo(ana.academiaId, '18:00', null);

    rechazoDe(await marcarEn(ctx, esc, ana, LUN_1), 'CLASE_CERRADA', 'AMARILLA');
    expect(await usadas(ana)).toEqual([0]);
  });

  it.each(['FUERA_DE_HORARIO', 'CLASE_CERRADA', 'HORA_LLENA'] as const)(
    'un rechazo %s no consume el tope: después se usan las dos clases',
    async (codigo) => {
      await permitir(2);
      if (codigo === 'CLASE_CERRADA') await sembrarCierre(esc, { fecha: LUN_1 });
      if (codigo === 'HORA_LLENA') await ponerCupo(ana.academiaId, '18:00', null);

      const hora = codigo === 'FUERA_DE_HORARIO' ? '19:30' : '18:05';
      rechazoDe(await marcarEn(ctx, esc, ana, LUN_1, hora), codigo, codigo === 'HORA_LLENA' ? 'ROJA' : 'AMARILLA');
      if (codigo === 'HORA_LLENA') await ponerCupo(ana.academiaId, '18:00', 20);

      await asistir(ctx, esc, ana, MIE_3);
      await asistir(ctx, esc, ana, VIE_5);
      expect(await usadas(ana)).toEqual([2]);
    },
  );

  it('con el mes pagado y sin clases restantes, el permiso no sirve: SIN_CLASES_RESTANTES', async () => {
    await permitir(4);
    const cookies = await irConCaja(ctx, esc, MIE_3);
    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: FEBRERO }));
    expect(pago.status, pago.texto).toBe(201);
    const matricula = await matriculaDe(ana, FEBRERO);
    await cambiarMatricula(ana.academiaId, matricula.id, { clases_usadas: matricula.totales });

    const detalles = rechazoDe(await marcarEn(ctx, esc, ana, LUN_8), 'SIN_CLASES_RESTANTES', 'ROJA');

    expect(detalles).not.toHaveProperty('permisoSinPago');
    expect(detalles.clases).toEqual({ usadas: 12, totales: 12, restantes: 0 });
    expect(await usadas(ana)).toEqual([0]);
    expect(await sinPago(ana)).toEqual([]);
  });
});
