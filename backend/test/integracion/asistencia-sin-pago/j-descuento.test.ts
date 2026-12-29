// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EscenarioDeAsistencia, marcar } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cotizarRenovacion,
  cuerpoCotizacionRenovacion,
  cuerpoEfectivoRenovacion,
  renovacionDe,
  renovarEnEfectivo,
  retenerAlumno,
  sinErroresDelServidor,
} from '../../utilidades/escenario-renovacion';
import { conRetencion, llenarClase } from '../../utilidades/inscripciones';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { leerPagos } from '../../utilidades/pagos';
import { enLima } from '../../utilidades/caja';
import { cuerpo200, fichaDeCuenta } from '../cuenta-pago/utilidades-a';
import {
  aprobar,
  estadoYCodigo,
  ir,
  irConCaja,
  pagarEnEfectivo,
  pagoIdDe,
  prepararB,
  rechazar,
  registrarYape,
  seleccion,
} from '../cuenta-pago/utilidades-b';
import {
  alumno,
  type AlumnoSinPagar,
  asistir,
  auditorias,
  comprobarInvariante,
  darPermiso,
  ENERO,
  exigirRutasDe043b,
  FEBRERO,
  LUN_1,
  LUN_8,
  MARZO,
  matriculaDe,
  meses,
  MIE_3,
  MIE_10,
  permisos,
  SAB_27,
  sinPago,
  usadas,
  VIE_5,
  VIE_26,
} from './utilidades';

// Criterios 33 a 35 (críticos, D-43 P9 y P-6, RN-14): al confirmar el pago de M, en la misma transacción, las asistencias sin pago de M se descuentan de la matrícula; una sola vez; y quien ya asistió puede
// pagar aunque no queden fechas de su horario.

describe('043b: descuento al pagar (criterios 33 a 35)', () => {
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

  const A = () => esc.e.A.id;
  const permitir = (tope = 8, dia = LUN_1) =>
    darPermiso(ctx, ir(ctx, esc, dia, '10:00').secretaria, ana.alumnoId, tope);
  const asistirEn = async (...dias: string[]) => {
    for (const dia of dias) await asistir(ctx, esc, ana, dia);
  };
  const febrero = (sobre: { meses?: number } = {}) => seleccion(esc, { mes: FEBRERO, ...sobre });

  async function cobrar(dia: string, hora = '10:00', sel = febrero()) {
    const cookies = await irConCaja(ctx, esc, dia, hora);
    const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, sel);
    expect(respuesta.status, respuesta.texto).toBe(201);
    return respuesta;
  }

  /** Cada asistencia sin pago quedó descontada (una vez) en la matrícula dada. */
  async function exigirDescontadas(matriculaId: string, cuantas: number) {
    const filas = await sinPago(ana);
    expect(filas).toHaveLength(cuantas);
    for (const fila of filas) {
      expect(fila.matricula_id, `la del ${fila.fecha}`).toBe(matriculaId);
      expect(fila.descontada_en).not.toBeNull();
      expect(fila.matricula_de_la_asistencia).toBeNull();
      expect(fila.tipo).toBe('SIN_PAGO');
    }
  }

  describe('criterio 33', () => {
    it('asistió el 1, 3 y 5 y paga febrero el 8 en efectivo: 3 usadas, le quedan 9 de 12 y las tres descontadas; el monto no cambia', async () => {
      await permitir();
      await asistirEn(LUN_1, MIE_3, VIE_5);

      const pago = await cobrar(LUN_8);

      expect(renovacionDe(pago).pago).toMatchObject({ monto: '120.00' });
      const matricula = await matriculaDe(ana, FEBRERO);
      expect(matricula).toMatchObject({ estado: 'VIGENTE', usadas: 3, totales: 12 });
      await exigirDescontadas(matricula.id, 3);
      expect(await usadas(ana), 'el permiso no cambia al pagar').toEqual([3]);
      await comprobarInvariante(A());

      // La siguiente lectura, ya normal, sigue desde ahí: 12 - 3 - 1 = 8.
      const cookies = ir(ctx, esc, LUN_8, '18:05');
      const lectura = await marcar(ctx, 'QR', cookies.secretaria, ana);
      expect(lectura.status, lectura.texto).toBe(201);
      expect(lectura.body?.['clases']).toEqual({ usadas: 4, totales: 12, restantes: 8 });
    });

    it('con un Yape registrado el 5 y aprobado el 10, cuenta también la del 8; al registrarlo no se descuenta nada', async () => {
      await permitir();
      await asistirEn(LUN_1, MIE_3, VIE_5);
      const cookies = await irConCaja(ctx, esc, VIE_5, '19:30');
      const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, febrero());
      expect(registro.status, registro.texto).toBe(201);
      expect((await sinPago(ana)).every((f) => f.descontada_en === null)).toBe(true);
      expect((await matriculaDe(ana, FEBRERO)).usadas).toBe(0);
      await asistirEn(LUN_8);

      const despues = await irConCaja(ctx, esc, MIE_10);
      const aprobado = await aprobar(ctx, despues.secretaria, pagoIdDe(registro));
      expect(aprobado.status, aprobado.texto).toBe(200);

      const matricula = await matriculaDe(ana, FEBRERO);
      expect(matricula).toMatchObject({ estado: 'VIGENTE', usadas: 4 });
      await exigirDescontadas(matricula.id, 4);
    });

    it('en un cobro de febrero a abril, se descuentan solo en febrero', async () => {
      await permitir();
      await asistirEn(LUN_1, MIE_3, VIE_5);
      const cookies = await irConCaja(ctx, esc, LUN_8);

      const pago = await renovarEnEfectivo(
        ctx,
        cookies.secretaria,
        ana.alumnoId,
        cuerpoEfectivoRenovacion(febrero({ meses: 3 }), '360.00'),
      );

      expect(pago.status, pago.texto).toBe(201);
      const usadasPorMes: number[] = [];
      for (const mes of meses(FEBRERO, 3)) usadasPorMes.push((await matriculaDe(ana, mes)).usadas);
      expect(usadasPorMes).toEqual([3, 0, 0]);
      await exigirDescontadas((await matriculaDe(ana, FEBRERO)).id, 3);
    });

    it('si asistió a más clases que las del plan que paga, se descuentan hasta completarlo', async () => {
      const chico = await crearPlanDePrueba(A(), {
        veces_por_semana: 1,
        clases_por_mes: 4,
        precio: '50.00',
        dias_permitidos: [1, 2, 3, 4, 5],
        franjas_permitidas: ['18:00'],
        niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
      });
      await permitir();
      await asistirEn(LUN_1, MIE_3, VIE_5, LUN_8, MIE_10);
      const cookies = await irConCaja(ctx, esc, MIE_10, '19:30');

      const pago = await renovarEnEfectivo(
        ctx,
        cookies.secretaria,
        ana.alumnoId,
        cuerpoEfectivoRenovacion(
          seleccion(esc, { mes: FEBRERO, planId: chico.id, claseIds: [esc.e.lunes.id] }),
          '50.00',
        ),
      );

      expect(pago.status, pago.texto).toBe(201);
      expect(await matriculaDe(ana, FEBRERO)).toMatchObject({ usadas: 4, totales: 4 });
      // F2 de la ronda 1: pagado el mes, la ficha no anuncia un descuento de la que sobró: ningún pago la descontará.
      const ficha = cuerpo200(await fichaDeCuenta(ctx, cookies.secretaria, ana.alumnoId));
      expect(ficha).not.toHaveProperty('asistenciasSinPago');
      // La que sobró sigue por avisar, pero el permiso de un mes ya pagado no se muestra: no vale (criterio 28).
      const lista = cuerpo200(await ctx.http.get('/api/asistencias/sin-pago', { cookie: cookies.secretaria }));
      expect(lista['alumnos']).toMatchObject([{ alumnoId: ana.alumnoId, permiso: null }]);
    });

    it('pagar solo marzo no descuenta las de febrero', async () => {
      await permitir();
      await asistirEn(LUN_1, MIE_3);

      await cobrar(LUN_8, '10:00', seleccion(esc, { mes: MARZO }));

      expect((await matriculaDe(ana, MARZO)).usadas).toBe(0);
      expect((await sinPago(ana)).map((f) => [f.matricula_id, f.descontada_en])).toEqual([
        [null, null],
        [null, null],
      ]);
    });

    it('las de un mes anterior sin pagar no se descuentan del mes que se paga', async () => {
      const deDiciembre = await alumno(esc, { pagados: ['2026-12'] });
      await darPermiso(ctx, ir(ctx, esc, '2027-01-04', '10:00').secretaria, deDiciembre.alumnoId, 4);
      await asistir(ctx, esc, deDiciembre, '2027-01-04');
      const cookies = await irConCaja(ctx, esc, LUN_1);

      const pago = await pagarEnEfectivo(ctx, cookies.secretaria, deDiciembre.alumnoId, febrero());

      expect(pago.status, pago.texto).toBe(201);
      expect((await matriculaDe(deDiciembre, FEBRERO)).usadas).toBe(0);
      expect((await sinPago(deDiciembre))[0]).toMatchObject({ matricula_id: null, descontada_en: null });
    });

    it.each(['en efectivo', 'al aprobar el Yape'] as const)(
      'la auditoría del pago (%s) suma clasesDescontadas',
      async (via) => {
        await permitir();
        await asistirEn(LUN_1, MIE_3);
        if (via === 'en efectivo') {
          await cobrar(LUN_8);
        } else {
          const cookies = await irConCaja(ctx, esc, LUN_8);
          const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, febrero());
          expect((await aprobar(ctx, cookies.secretaria, pagoIdDe(registro))).status).toBe(200);
        }

        const entradas = await auditorias(A(), via === 'en efectivo' ? 'PAGO_REGISTRADO' : 'PAGO_APROBADO');

        expect(entradas).toHaveLength(1);
        expect(entradas[0]?.datos_despues).toMatchObject({ clasesDescontadas: 2 });
      },
    );

    it('sin asistencias sin pago, la auditoría del pago no lleva clasesDescontadas', async () => {
      await permitir();

      await cobrar(LUN_8);

      const [entrada] = await auditorias(A(), 'PAGO_REGISTRADO');
      expect(entrada?.datos_despues).not.toHaveProperty('clasesDescontadas');
      expect((await matriculaDe(ana, FEBRERO)).usadas).toBe(0);
    });
  });

  describe('criterio 34: una sola vez', () => {
    it('reintentar el pago con la misma clave no vuelve a descontar', async () => {
      await permitir();
      await asistirEn(LUN_1, MIE_3);
      const cookies = await irConCaja(ctx, esc, LUN_8);
      const cuerpo = cuerpoEfectivoRenovacion(febrero(), '120.00');

      const primero = await renovarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, cuerpo);
      const segundo = await renovarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, cuerpo);

      expect([primero.status, segundo.status]).toEqual([201, 200]);
      expect((await matriculaDe(ana, FEBRERO)).usadas).toBe(2);
      expect(await leerPagos(A())).toHaveLength(1);
      expect(await auditorias(A(), 'PAGO_REGISTRADO')).toHaveLength(1);
    });

    it('dos aprobaciones a la vez descuentan una sola vez', async () => {
      await permitir();
      await asistirEn(LUN_1, MIE_3);
      const cookies = await irConCaja(ctx, esc, LUN_8);
      const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, febrero());
      const pagoId = pagoIdDe(registro);

      const { resultados } = await conRetencion({
        academiaId: A(),
        retener: retenerAlumno(A(), ana.alumnoId),
        enviar: [() => aprobar(ctx, cookies.secretaria, pagoId), () => aprobar(ctx, cookies.secretaria, pagoId)],
        enOrden: true,
        liberar: 'COMMIT',
      });

      sinErroresDelServidor(resultados);
      expect(resultados.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
      const matricula = await matriculaDe(ana, FEBRERO);
      expect(matricula.usadas).toBe(2);
      await exigirDescontadas(matricula.id, 2);
    });

    it('un pago rechazado no descuenta nada, y el siguiente pago descuenta todo una vez', async () => {
      await permitir();
      await asistirEn(LUN_1, MIE_3);
      const cookies = await irConCaja(ctx, esc, LUN_8);
      const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, febrero());
      expect((await rechazar(ctx, cookies.secretaria, pagoIdDe(registro))).status).toBe(200);
      expect((await sinPago(ana)).every((f) => f.descontada_en === null && f.matricula_id === null)).toBe(true);
      expect(await usadas(ana)).toEqual([2]);

      await cobrar(MIE_10);

      const matricula = await matriculaDe(ana, FEBRERO);
      expect(matricula.usadas).toBe(2);
      await exigirDescontadas(matricula.id, 2);
    });
  });

  describe('criterio 35: pagar cuando ya no quedan clases', () => {
    const SIN_CLASES = [409, 'SIN_CLASES_EN_EL_MES'];

    it('control: sin asistencias sin pago (con permiso o sin él), renovar febrero el 27 es SIN_CLASES_EN_EL_MES', async () => {
      await permitir();
      const cookies = await irConCaja(ctx, esc, SAB_27);

      const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, febrero());

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual(SIN_CLASES);
    });

    it('con una asistencia sin pago de febrero, la cotización y el cobro pasan y se descuenta', async () => {
      await permitir();
      await asistirEn(VIE_26);
      const cookies = await irConCaja(ctx, esc, SAB_27);

      const cotizacion = await cotizarRenovacion(
        ctx,
        cookies.secretaria,
        ana.alumnoId,
        cuerpoCotizacionRenovacion(febrero()),
      );
      expect(cotizacion.status, cotizacion.texto).toBe(200);
      const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, febrero());

      expect(pago.status, pago.texto).toBe(201);
      expect((await matriculaDe(ana, FEBRERO)).usadas).toBe(1);
    });

    it('lo mismo con un Yape: se registra y se aprueba', async () => {
      await permitir();
      await asistirEn(LUN_1);
      const cookies = await irConCaja(ctx, esc, SAB_27);

      const registro = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, febrero());
      expect(registro.status, registro.texto).toBe(201);
      expect((await aprobar(ctx, cookies.secretaria, pagoIdDe(registro))).status).toBe(200);

      expect((await matriculaDe(ana, FEBRERO)).usadas).toBe(1);
    });

    it('una asistencia sin pago de enero no vale para renovar febrero', async () => {
      const deDiciembre = await alumno(esc, { pagados: ['2026-12'] });
      await darPermiso(ctx, ir(ctx, esc, '2027-01-04', '10:00').secretaria, deDiciembre.alumnoId, 4);
      await asistir(ctx, esc, deDiciembre, '2027-01-04');
      const cookies = await irConCaja(ctx, esc, SAB_27);

      const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, deDiciembre.alumnoId, febrero());

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual(SIN_CLASES);
    });

    it('los demás errores siguen: con la hora llena, SIN_CUPO', async () => {
      await permitir();
      await asistirEn(LUN_1);
      await llenarClase(A(), esc.e.lunes.id, esc.e.plan.id, 20, {
        mes: { anio: 2027, mes: 2 },
        ahora: enLima(SAB_27, '10:00'),
      });
      const cookies = await irConCaja(ctx, esc, SAB_27);

      const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, febrero());

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(await permisos(ana)).toMatchObject([{ usadas: 1 }]);
      expect((await sinPago(ana))[0]?.descontada_en).toBeNull();
    });

    it('las asistencias sin pago de otro alumno no sirven para renovar', async () => {
      await permitir();
      await asistirEn(LUN_1);
      await cobrar(SAB_27);
      expect(await matriculaDe(ana, FEBRERO)).toMatchObject({ usadas: 1 });
      const otro = await alumno(esc, { pagados: [ENERO] });

      const cookies = ir(ctx, esc, SAB_27, '11:00');
      const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, otro.alumnoId, febrero());

      expect(estadoYCodigo(respuesta), 'las asistencias de otro alumno no cuentan').toEqual(SIN_CLASES);
    });
  });
});
