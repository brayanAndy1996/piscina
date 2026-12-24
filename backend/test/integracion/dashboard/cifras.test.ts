import type { RespuestaDashboard } from '@aquagestion/contratos';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba } from '../../utilidades/academias';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearAlumnoDeCaja, enLima, insertarFilaCaja, sumarMontos } from '../../utilidades/caja';
import { filaAjusteValida } from '../../utilidades/caja-turnos';
import { rutaResumen, resumenDe, sembrarCajaDelDia } from '../../utilidades/caja-resumen-del-dia';
import { fijarConfiguracion } from '../../utilidades/configuracion';
import {
  type AppDashboard,
  crearAppDashboard,
  exigirRutaDelDashboard,
  RUTA_DASHBOARD,
} from '../../utilidades/dashboard';
import { DICIEMBRE, ENERO_2027, NOVIEMBRE, rutaListado, sembrarAlumno } from '../../utilidades/escenario-cierre';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { OCTUBRE, sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { sembrarClase, sembrarPagoDeClase } from '../../utilidades/escenario-clases-particulares';
import { INSTANTES } from '../../utilidades/escenario-renovacion';
import { crearEscenarioDePagos, type EscenarioPagos, instantaneaDeLaAcademia } from '../../utilidades/escenario-pagos';
import { consultar } from '../../utilidades/modulos';
import {
  actualizarPagos,
  crearMatriculaDeApoyo,
  crearPagoConfirmadoConMovimiento,
  filaPagoValida,
  insertarPago,
} from '../../utilidades/pagos';
import { diaYHoraDeClase, ponerCupo } from '../../utilidades/cupos-por-hora';
import { llenarClase, sembrarSolicitud } from '../../utilidades/inscripciones';
import { cookieDeUsuario, crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 35 y 38): la ocupación es por día y hora.
// Criterios 7 a 15 de la 032 (pruebas de integración obligatorias, sin protección): las cifras del dashboard contra PostgreSQL real y comparadas con las pantallas de las que salen (el resumen del día, el listado de mensualidades
// y la ocupación de la semana). El instante base es el viernes 27/11/2026 a las 10:00 de Lima (`diasPorVencer` = 5: «por vencer» empieza el 26/11); los demás instantes los fija cada prueba.

const VIERNES = INSTANTES.viernes27;
const HOY = '2026-11-27';
const AYER = '2026-11-26';

let ctx: AppDashboard;
let e: EscenarioPagos;

beforeAll(async () => {
  ctx = await crearAppDashboard(VIERNES);
});
afterAll(async () => {
  await ctx?.http.cerrar();
});
beforeEach(async () => {
  exigirRutaDelDashboard(ctx.app);
  ctx.reloj.fijar(VIERNES);
  ctx.torcerRls(null);
  e = await crearEscenarioDePagos();
});

/** Pide `ruta` en el instante `ahora` con la sesión de `usuario` (por defecto, el administrador de A). */
function pedir(ahora: Date, usuario: UsuarioDePrueba = e.adminA, ruta: string = RUTA_DASHBOARD) {
  ctx.reloj.fijar(ahora);
  return ctx.http.get(ruta, cookieDeUsuario(usuario, ahora));
}

async function dashboardEn(ahora: Date, usuario: UsuarioDePrueba = e.adminA): Promise<RespuestaDashboard> {
  const respuesta = await pedir(ahora, usuario);
  expect(respuesta.status, respuesta.texto).toBe(200);
  return respuesta.body as unknown as RespuestaDashboard;
}

const montos = (efectivo: string, yape: string, transferencia: string) => ({
  efectivo,
  yape,
  transferencia,
  total: sumarMontos(efectivo, yape, transferencia),
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterios 8 y 9: ingresos del día y del mes, comparados con el resumen del día
// ---------------------------------------------------------------------------------------------------------------------

describe('ingresos del día y del mes (criterios 8 y 9)', () => {
  beforeEach(async () => {
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    // Cajas de hoy: la del administrador (abierta), la de la secretaria (cerrada) y la de otra secretaria (abierta, donde se verifica un Yape).
    const cajaAdmin = await sembrarCajaDelDia(e.A.id, e.adminA.id, {
      fecha: HOY,
      abiertaA: '08:00',
      alumnoId: alumno.id,
      ingresos: [
        { monto: '10.10', metodo: 'EFECTIVO' },
        { monto: '0.10', metodo: 'YAPE' },
      ],
    });
    await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
      fecha: HOY,
      abiertaA: '08:30',
      alumnoId: alumno.id,
      ingresos: [
        { monto: '5.00', metodo: 'EFECTIVO' },
        { monto: '0.20', metodo: 'TRANSFERENCIA' },
      ],
      egresos: ['12.00'],
      cierre: { por: e.secretariaA.id },
    });
    const cajaVerificadora = await sembrarCajaDelDia(e.A.id, e.secretariaA2.id, { fecha: HOY, abiertaA: '09:00' });
    // Un Yape enviado ayer (fecha de la operación 10/11 en la fila) y verificado hoy: entra a la caja de quien lo verificó.
    await crearPagoConfirmadoConMovimiento(e.A.id, {
      cajaId: cajaVerificadora.id,
      alumnoId: alumno.id,
      usuarioId: e.secretariaA2.id,
      metodo: 'YAPE',
      monto: '30.00',
      numeroTicket: 9001,
      registradoEn: enLima(HOY, '09:30'),
    });
    // Un ajuste de ingreso del administrador (corrige la caja cerrada de ayer de la secretaria) y un ajuste de egreso: solo el de ingreso suma.
    const cajaDeAyer = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
      fecha: AYER,
      abiertaA: '08:00',
      cierre: { por: e.secretariaA.id },
    });
    await insertarFilaCaja(
      'propietario',
      'movimientos_caja',
      e.A.id,
      filaAjusteValida(cajaAdmin.id, e.adminA.id, cajaDeAyer.id, 3, {
        monto: '20.00',
        registrado_en: enLima(HOY, '09:40'),
      }),
    );
    await insertarFilaCaja(
      'propietario',
      'movimientos_caja',
      e.A.id,
      filaAjusteValida(cajaAdmin.id, e.adminA.id, cajaDeAyer.id, 4, {
        tipo: 'EGRESO',
        monto: '8.00',
        registrado_en: enLima(HOY, '09:41'),
      }),
    );
    // Una caja abierta ayer que sigue abierta hoy: sus ingresos son de ayer, no de hoy.
    await sembrarCajaDelDia(e.A.id, e.adminA2.id, {
      fecha: AYER,
      abiertaA: '08:00',
      alumnoId: alumno.id,
      ingresos: [{ monto: '500.00', metodo: 'EFECTIVO' }],
    });
    // Un pago por verificar y uno rechazado: no son ingresos.
    for (const [estado, monto] of [
      ['PENDIENTE_VERIFICACION', '99.00'],
      ['RECHAZADO', '77.00'],
    ] as const) {
      const sembrado = await sembrarAlumno(
        { e },
        { academia: 'A', estado: 'CLIENTE', matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }] },
      );
      await insertarPago(
        'propietario',
        e.A.id,
        filaPagoValida(
          e.A.id,
          { alumnoId: sembrado.alumnoId, matriculaId: sembrado.matriculaIds[0] as string, usuarioId: e.secretariaA.id },
          { metodo: 'YAPE', estado, monto },
        ),
      );
    }
    // Otras cajas del mes: el día 1 (cuenta) y el último día del mes anterior, cerrada hoy (no cuenta).
    await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
      fecha: '2026-11-01',
      abiertaA: '08:00',
      alumnoId: alumno.id,
      ingresos: [{ monto: '3.00', metodo: 'EFECTIVO' }],
      cierre: { por: e.secretariaA.id },
    });
    await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
      fecha: '2026-10-31',
      abiertaA: '08:00',
      alumnoId: alumno.id,
      ingresos: [{ monto: '999.00', metodo: 'EFECTIVO' }],
      cierre: { por: e.secretariaA.id, cerradoEn: enLima(HOY, '08:30') },
    });
  });

  it('criterio 8: ingresos.dia suma las cajas abiertas y cerradas de hoy de todas las personas y cada método es igual al resumen del día', async () => {
    const dashboard = await dashboardEn(VIERNES);
    const resumen = resumenDe(await pedir(VIERNES, e.adminA, rutaResumen()));

    // a) abiertas y cerradas; b) el Yape verificado hoy cuenta, el pendiente y el rechazado no; c) el ajuste de ingreso suma, el de egreso y el egreso menor no restan; d) la caja de ayer abierta no aporta.
    expect(dashboard.ingresos.dia).toEqual(montos('35.10', '30.10', '0.20'));
    expect(dashboard.ingresos.dia.total).toBe('65.40');
    expect(dashboard.ingresos.dia.efectivo).toBe(resumen.totales.ingresos.efectivo);
    expect(dashboard.ingresos.dia.yape).toBe(resumen.totales.ingresos.yape);
    expect(dashboard.ingresos.dia.transferencia).toBe(resumen.totales.ingresos.transferencia);
    // f) céntimos exactos: 0.10 y 0.20 suman 0.30.
    expect(sumarMontos(dashboard.ingresos.dia.yape, '-30.00', dashboard.ingresos.dia.transferencia)).toBe('0.30');
  });

  it('criterio 9: ingresos.mes es la suma, día por día del 1 a hoy, del resumen del día; la caja del 31/10 no cuenta y la del día 1 sí', async () => {
    const dashboard = await dashboardEn(VIERNES);

    const porMetodo = { efectivo: '0.00', yape: '0.00', transferencia: '0.00' };
    for (let dia = 1; dia <= 27; dia += 1) {
      const fecha = `2026-11-${String(dia).padStart(2, '0')}`;
      const resumen = resumenDe(await pedir(VIERNES, e.adminA, rutaResumen(fecha)));
      for (const metodo of ['efectivo', 'yape', 'transferencia'] as const) {
        porMetodo[metodo] = sumarMontos(porMetodo[metodo], resumen.totales.ingresos[metodo]);
      }
    }

    expect(dashboard.ingresos.mes).toEqual(montos('538.10', '30.10', '0.20'));
    expect(dashboard.ingresos.mes.efectivo).toBe(porMetodo.efectivo);
    expect(dashboard.ingresos.mes.yape).toBe(porMetodo.yape);
    expect(dashboard.ingresos.mes.transferencia).toBe(porMetodo.transferencia);
  });

  it('un pago por verificar que se rechaza baja la cifra en la lectura siguiente', async () => {
    const antes = await dashboardEn(VIERNES);
    expect(antes.pagosPorVerificar.cantidad).toBe(1);

    await actualizarPagos(
      'propietario',
      e.A.id,
      { estado: 'PENDIENTE_VERIFICACION' },
      {
        estado: 'RECHAZADO',
        verificado_por: e.secretariaA.id,
        verificado_en: enLima(HOY, '09:50'),
        motivo_rechazo: 'No se lee',
      },
    );
    const despues = await dashboardEn(VIERNES);

    expect(despues.pagosPorVerificar).toEqual({ cantidad: 0, monto: '0.00', masAntiguoEn: null });
  });
});

describe('sin cajas hoy (criterio 8 e)', () => {
  it('los cuatro ingresos del día y del mes valen 0.00', async () => {
    const dashboard = await dashboardEn(VIERNES);

    expect(dashboard.ingresos.dia).toEqual(montos('0.00', '0.00', '0.00'));
    expect(dashboard.ingresos.mes).toEqual(montos('0.00', '0.00', '0.00'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 10: fechas en Lima
// ---------------------------------------------------------------------------------------------------------------------

describe('fechas en Lima, también con el proceso en otra zona (criterio 10)', () => {
  const ZONA_ORIGINAL = process.env['TZ'];
  afterEach(() => {
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  describe.each(['UTC', 'Asia/Tokyo'])('con TZ=%s', (zona) => {
    beforeEach(async () => {
      process.env['TZ'] = zona;
      const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
      for (const [fecha, monto] of [
        ['2026-12-01', '10.00'],
        ['2026-12-31', '20.00'],
        ['2027-01-01', '1.50'],
      ] as const) {
        await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
          fecha,
          abiertaA: '08:00',
          alumnoId: alumno.id,
          ingresos: [{ monto, metodo: 'EFECTIVO' }],
          cierre: { por: e.secretariaA.id },
        });
      }
      await sembrarAlumno({ e }, { estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }] });
      await sembrarAlumno(
        { e },
        {
          estado: 'ALUMNO_ACTIVO',
          matriculas: [
            { mes: DICIEMBRE, estado: 'VIGENTE' },
            { mes: ENERO_2027, estado: 'VIGENTE' },
          ],
        },
      );
    });

    it('a) a las 23:59:59.999 del 31/12 de Lima, hoy es 2026-12-31, mes 2026-12 y el mes suma las cajas de diciembre', async () => {
      const dashboard = await dashboardEn(enLima('2026-12-31', '23:59:59.999'));

      expect(dashboard.hoy).toBe('2026-12-31');
      expect(dashboard.mes).toBe('2026-12');
      expect(dashboard.ingresos.dia.total).toBe('20.00');
      expect(dashboard.ingresos.mes.efectivo).toBe('30.00');
      expect(dashboard.alumnos.activos).toBe(2);
    });

    it('b) a las 00:00:00.000 del 01/01/2027 de Lima, hoy es 2027-01-01, mes 2027-01, el mes solo suma las cajas de ese día y los activos son los de enero', async () => {
      const dashboard = await dashboardEn(enLima('2027-01-01', '00:00:00.000'));

      expect(dashboard.hoy).toBe('2027-01-01');
      expect(dashboard.mes).toBe('2027-01');
      expect(dashboard.ingresos.dia.total).toBe('1.50');
      expect(dashboard.ingresos.mes.total).toBe('1.50');
      expect(dashboard.alumnos.activos).toBe(1);
    });

    it('c) a las 21:00 del 30/11 de Lima (02:00 UTC del 01/12), el mes sigue siendo 2026-11', async () => {
      const dashboard = await dashboardEn(enLima('2026-11-30', '21:00'));

      expect(dashboard.hoy).toBe('2026-11-30');
      expect(dashboard.mes).toBe('2026-11');
      expect(dashboard.ingresos.mes.total).toBe('0.00');
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 11: pagos por verificar
// ---------------------------------------------------------------------------------------------------------------------

describe('pagos por verificar (criterio 11)', () => {
  it('cuenta inscripciones, renovaciones y clases particulares pendientes; los confirmados y rechazados no', async () => {
    const mas = new Date('2026-11-20T15:00:00.000Z');
    const nueva = await sembrarAlumno(
      { e },
      { academia: 'A', estado: 'CLIENTE', matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }] },
    );
    const renovacion = await sembrarAlumno(
      { e },
      {
        academia: 'A',
        estado: 'ALUMNO_ACTIVO',
        matriculas: [
          { mes: NOVIEMBRE, estado: 'VIGENTE' },
          { mes: DICIEMBRE, estado: 'RESERVADA' },
        ],
      },
    );
    const pendiente = (alumnoId: string, matriculaId: string, monto: string, registradoEn?: Date) =>
      insertarPago(
        'propietario',
        e.A.id,
        filaPagoValida(
          e.A.id,
          { alumnoId, matriculaId },
          { metodo: 'TRANSFERENCIA', monto },
          registradoEn === undefined
            ? {}
            : { registrado_en: registradoEn, creado_en: registradoEn, actualizado_en: registradoEn },
        ),
      );
    await pendiente(nueva.alumnoId, nueva.matriculaIds[0] as string, '42.00', enLima('2026-11-25', '10:00'));
    await pendiente(renovacion.alumnoId, renovacion.matriculaIds[1] as string, '120.50', mas);
    const clase = await sembrarClase({ e }, { estado: 'AUTORIZADA', precio: '50' });
    await sembrarPagoDeClase({ e }, clase, { monto: '50.00', registradoEn: enLima('2026-11-25', '10:00') });
    const rechazada = await sembrarClase({ e }, { estado: 'AUTORIZADA', precio: '70' });
    await sembrarPagoDeClase({ e }, rechazada, { estado: 'RECHAZADO' });
    const otro = await sembrarAlumno(
      { e },
      { academia: 'A', estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }] },
    );
    const caja = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, { fecha: HOY });
    await crearPagoConfirmadoConMovimiento(e.A.id, {
      cajaId: caja.id,
      alumnoId: otro.alumnoId,
      usuarioId: e.secretariaA.id,
      matriculaId: otro.matriculaIds[0],
      monto: '33.00',
      numeroTicket: 9002,
    });

    const dashboard = await dashboardEn(VIERNES);
    const bandeja = await pedir(VIERNES, e.adminA, '/api/pagos/pendientes');

    expect(dashboard.pagosPorVerificar).toEqual({
      cantidad: 3,
      monto: '212.50',
      masAntiguoEn: mas.toISOString(),
    });
    expect(bandeja.status, bandeja.texto).toBe(200);
  });

  it('sin pendientes: 0, "0.00" y null', async () => {
    const dashboard = await dashboardEn(VIERNES);

    expect(dashboard.pagosPorVerificar).toEqual({ cantidad: 0, monto: '0.00', masAntiguoEn: null });
  });

  it('con 201 pendientes, la cantidad es 201 (la bandeja muestra 200) y el monto es la suma exacta', async () => {
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Con muchos', 'Pagos pendientes');
    const total = 201;
    const lotes = 20;
    for (let desde = 0; desde < total; desde += lotes) {
      await Promise.all(
        Array.from({ length: Math.min(lotes, total - desde) }, async () => {
          const apoyo = await crearMatriculaDeApoyo(e.A.id, alumno.id);
          await insertarPago(
            'propietario',
            e.A.id,
            filaPagoValida(e.A.id, { alumnoId: alumno.id, matriculaId: apoyo.matriculaId }, { monto: '0.10' }),
          );
        }),
      );
    }

    const dashboard = await dashboardEn(VIERNES);
    const bandeja = await pedir(VIERNES, e.adminA, '/api/pagos/pendientes');

    expect(dashboard.pagosPorVerificar.cantidad).toBe(201);
    expect(dashboard.pagosPorVerificar.monto).toBe('20.10');
    expect(bandeja.status, bandeja.texto).toBe(200);
    expect((bandeja.body as { pagos: unknown[] }).pagos).toHaveLength(200);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterios 12 y 13: alumnos activos y por vencer, comparados con el listado de mensualidades
// ---------------------------------------------------------------------------------------------------------------------

describe('alumnos activos (criterio 12)', () => {
  it('cuenta solo a quienes tienen la mensualidad de noviembre pagada, y coincide con AL_DIA + POR_VENCER del listado de mensualidades', async () => {
    const sembrarPendiente = async (alumnoId: string, matriculaId: string) =>
      insertarPago('propietario', e.A.id, filaPagoValida(e.A.id, { alumnoId, matriculaId }, { monto: '120.00' }));

    // a) M VIGENTE con todas las clases usadas: activo.
    await sembrarAlumno(
      { e },
      { estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE', clasesUsadas: 12 }] },
    );
    // b) solo M en verificación: no activo.
    const b = await sembrarAlumno({ e }, { estado: 'CLIENTE', matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }] });
    await sembrarPendiente(b.alumnoId, b.matriculaIds[0] as string);
    // c) M pagada y la renovación de M+1 en verificación: activo.
    const c = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [
          { mes: NOVIEMBRE, estado: 'VIGENTE' },
          { mes: DICIEMBRE, estado: 'RESERVADA' },
        ],
      },
    );
    await sembrarPendiente(c.alumnoId, c.matriculaIds[1] as string);
    // d) solo M+1 pagada, o en verificación: no activo.
    await sembrarAlumno({ e }, { estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }] });
    const d = await sembrarAlumno({ e }, { estado: 'CLIENTE', matriculas: [{ mes: DICIEMBRE, estado: 'RESERVADA' }] });
    await sembrarPendiente(d.alumnoId, d.matriculaIds[0] as string);
    // e) solo M−1 pagada (vencido): no activo.
    await sembrarAlumno({ e }, { estado: 'ALUMNO_VENCIDO', matriculas: [{ mes: OCTUBRE, estado: 'FINALIZADA' }] });
    // f) M RESERVADA de 24 horas sin pago, CANCELADA y reserva vencida: no activos.
    for (const estado of ['PENDIENTE_PAGO', 'PENDIENTE_PAGO_VENCIDA', 'CANCELADA'] as const) {
      await sembrarSolicitud(e.A.id, {
        planId: e.plan.id,
        claseIds: [e.lunes.id],
        estado,
        ahora: VIERNES,
        mes: NOVIEMBRE,
      });
    }
    await sembrarAlumno({ e }, { estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: NOVIEMBRE, estado: 'CANCELADA' }] });
    // g) una persona CLIENTE o un alumno INACTIVO con la matrícula de M: no activos.
    await sembrarAlumno({ e }, { estado: 'CLIENTE', matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }] });
    await sembrarAlumno({ e }, { estado: 'INACTIVO', matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }] });
    // h) dos matrículas de M (una CANCELADA y una VIGENTE): cuenta una vez.
    await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [
          { mes: NOVIEMBRE, estado: 'CANCELADA' },
          { mes: NOVIEMBRE, estado: 'VIGENTE' },
        ],
      },
    );

    // El viernes 27/11 (dentro de «por vencer»), quien tiene noviembre pagado y diciembre en verificación aparece como PENDIENTE_VERIFICACION en el listado (con `siguiente`), pero es activo.
    const dashboard = await dashboardEn(VIERNES);
    const listado = await pedir(VIERNES, e.adminA, rutaListado());
    const filas = (listado.body as { alumnos: { estado: string; siguiente: unknown }[] }).alumnos;
    const delListado = (estado: string, conSiguiente?: boolean) =>
      filas.filter(
        (fila) => fila.estado === estado && (conSiguiente === undefined || (fila.siguiente !== null) === conSiguiente),
      ).length;

    expect(dashboard.alumnos.activos).toBe(3);
    expect(dashboard.alumnos.activos).toBe(
      delListado('AL_DIA') + delListado('POR_VENCER') + delListado('PENDIENTE_VERIFICACION', true),
    );

    // Antes de la ventana de «por vencer» (10/11), activos es exactamente AL_DIA + POR_VENCER del listado.
    const temprano = enLima('2026-11-10', '10:00');
    const dashboardTemprano = await dashboardEn(temprano);
    const totales = ((await pedir(temprano, e.adminA, rutaListado())).body as { totales: Record<string, number> })
      .totales;

    expect(dashboardTemprano.alumnos.activos).toBe(3);
    expect(dashboardTemprano.alumnos.activos).toBe((totales['AL_DIA'] ?? 0) + (totales['POR_VENCER'] ?? 0));
  });
});

describe('alumnos por vencer (criterio 13)', () => {
  const DOMINGO_26 = enLima('2026-12-26', '23:59:59.999');
  const DOMINGO_27 = enLima('2026-12-27', '00:00:00.000');

  beforeEach(async () => {
    // Con diciembre pagado: uno sin enero (por vencer), uno con enero pagado y uno con enero en verificación (ninguno por vencer).
    await sembrarAlumno({ e }, { estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }] });
    await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [
          { mes: DICIEMBRE, estado: 'VIGENTE' },
          { mes: ENERO_2027, estado: 'VIGENTE' },
        ],
      },
    );
    const verificacion = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [
          { mes: DICIEMBRE, estado: 'VIGENTE' },
          { mes: ENERO_2027, estado: 'RESERVADA' },
        ],
      },
    );
    await insertarPago(
      'propietario',
      e.A.id,
      filaPagoValida(e.A.id, { alumnoId: verificacion.alumnoId, matriculaId: verificacion.matriculaIds[1] as string }),
    );
  });

  const porVencerDelListado = async (ahora: Date): Promise<number> => {
    const listado = await pedir(ahora, e.adminA, rutaListado());
    expect(listado.status, listado.texto).toBe(200);
    return (listado.body as { totales: { POR_VENCER: number } }).totales.POR_VENCER;
  };

  it('a) el 26/12 a las 23:59:59.999 de Lima, por vencer es 0 y empieza el 2026-12-27', async () => {
    const dashboard = await dashboardEn(DOMINGO_26);

    expect(dashboard.alumnos).toEqual({ activos: 3, porVencer: 0, porVencerDesde: '2026-12-27' });
    expect(await porVencerDelListado(DOMINGO_26)).toBe(0);
  });

  it('b) el 27/12 a las 00:00 cuenta a quien tiene diciembre pagado y enero ni pagado ni en verificación, igual que el listado', async () => {
    const dashboard = await dashboardEn(DOMINGO_27);

    expect(dashboard.alumnos.porVencer).toBe(1);
    expect(dashboard.alumnos.porVencer).toBe(await porVencerDelListado(DOMINGO_27));
    expect(dashboard.alumnos.porVencer).toBeLessThanOrEqual(dashboard.alumnos.activos);
  });

  it('c) al cambiar diasPorVencer a 10, la lectura siguiente usa 2026-12-22', async () => {
    await fijarConfiguracion(e.A.id, { diasPorVencer: 10 });

    const dashboard = await dashboardEn(enLima('2026-12-22', '08:00'));

    expect(dashboard.alumnos.porVencerDesde).toBe('2026-12-22');
    expect(dashboard.alumnos.porVencer).toBe(1);
  });

  it('d) en febrero de 2027 con diasPorVencer = 15, porVencerDesde es 2027-02-14', async () => {
    await fijarConfiguracion(e.A.id, { diasPorVencer: 15 });

    const dashboard = await dashboardEn(enLima('2027-02-10', '10:00'));

    expect(dashboard.alumnos.porVencerDesde).toBe('2027-02-14');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 14 (038b, criterios 35 y 38): ocupación por hora, comparada con la de la semana de las clases
// ---------------------------------------------------------------------------------------------------------------------

describe('ocupación por hora (criterio 14; 038b)', () => {
  const lunes = () => diaYHoraDeClase(e.lunes.id);
  const delLunes = (dashboard: RespuestaDashboard) =>
    dashboard.ocupacion.horas.find(
      (fila) => fila.diaSemana === lunes().diaSemana && fila.horaInicio === lunes().horaInicio,
    );

  // Solo la hora de la clase del lunes queda abierta, con cupo 20.
  beforeEach(async () => {
    await ejecutarComo('propietario', 'UPDATE cupos_por_hora SET cupo = NULL WHERE academia_id = $1::uuid', [e.A.id], {
      academiaId: e.A.id,
    });
    await ponerCupo(e.A.id, lunes().horaInicio, 20);
  });

  it('a) una hora abierta sale los seis días con 0 ocupados y libres igual al cupo; f) sin horas abiertas ni gente la lista está vacía', async () => {
    const dashboard = await dashboardEn(VIERNES);

    expect(dashboard.ocupacion.horas.map((fila) => fila.diaSemana)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const fila of dashboard.ocupacion.horas) {
      expect(fila).toMatchObject({ horaInicio: lunes().horaInicio, cupo: 20, ocupados: 0, libres: 20 });
    }

    await ponerCupo(e.A.id, lunes().horaInicio, null);
    expect((await dashboardEn(VIERNES)).ocupacion.horas).toEqual([]);
  });

  it('b) cuentan las matrículas de noviembre VIGENTES y las RESERVADAS en verificación o con la reserva sin vencer; no las CANCELADAS, las reservas vencidas ni las de diciembre', async () => {
    const claseIds = [e.lunes.id];
    await sembrarAlumno(
      { e },
      { estado: 'ALUMNO_ACTIVO', claseIds, matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }] },
    );
    const enVerificacion = await sembrarAlumno(
      { e },
      { estado: 'CLIENTE', claseIds, matriculas: [{ mes: NOVIEMBRE, estado: 'RESERVADA' }] },
    );
    await insertarPago(
      'propietario',
      e.A.id,
      filaPagoValida(e.A.id, {
        alumnoId: enVerificacion.alumnoId,
        matriculaId: enVerificacion.matriculaIds[0] as string,
      }),
    );
    for (const estado of ['PENDIENTE_PAGO', 'PENDIENTE_PAGO_VENCIDA', 'CANCELADA'] as const) {
      await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds, estado, ahora: VIERNES, mes: NOVIEMBRE });
    }
    await sembrarAlumno(
      { e },
      { estado: 'ALUMNO_ACTIVO', claseIds, matriculas: [{ mes: NOVIEMBRE, estado: 'CANCELADA' }] },
    );
    await sembrarAlumno(
      { e },
      { estado: 'ALUMNO_ACTIVO', claseIds, matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }] },
    );

    const dashboard = await dashboardEn(VIERNES);

    expect(delLunes(dashboard)).toMatchObject({ ocupados: 3, libres: 17 });
  });

  it('c) una recuperación agendada de un día posterior de noviembre suma; una de un día pasado no', async () => {
    const sembrarAgendadaDe = async (fecha: string) => {
      const alumno = await sembrarAlumnoDeRecuperables({ e }, { mes: OCTUBRE });
      const habilitacion = await sembrarHabilitacion(
        { e },
        {
          alumnoId: alumno.alumnoId,
          matriculaOrigenId: alumno.matriculaId,
          fechaLimite: '2026-12-31',
          autorizadoEn: enLima('2026-11-10', '10:00'),
        },
      );
      await sembrarAgendada(
        { e },
        {
          habilitacionId: habilitacion.id,
          alumnoId: alumno.alumnoId,
          claseId: e.lunes.id,
          fecha,
          agendadaEn: enLima('2026-11-10', '11:00'),
        },
      );
    };
    await sembrarAgendadaDe('2026-11-23');
    await sembrarAgendadaDe('2026-11-30');

    const dashboard = await dashboardEn(VIERNES);

    expect(delLunes(dashboard)).toMatchObject({ ocupados: 1, libres: 19 });
  });

  it('d) la ocupación es de la hora, no de la clase: una hora cerrada sale solo donde tiene gente, con cupo null, aunque su clase esté inactiva', async () => {
    await sembrarAlumno(
      { e },
      { estado: 'ALUMNO_ACTIVO', claseIds: [e.lunes.id], matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }] },
    );
    await ejecutarComo('propietario', 'UPDATE clases SET activo = false WHERE academia_id = $1::uuid', [e.A.id], {
      academiaId: e.A.id,
    });
    await ponerCupo(e.A.id, lunes().horaInicio, null);

    const dashboard = await dashboardEn(VIERNES);

    expect(dashboard.ocupacion.horas).toEqual([
      {
        diaSemana: lunes().diaSemana,
        horaInicio: lunes().horaInicio,
        horaFin: expect.any(String) as string,
        cupo: null,
        ocupados: 1,
        libres: 0,
      },
    ]);
  });

  it('e) libres es igual al de GET /api/clases/ocupacion en cada día y hora; con la ocupación por encima del cupo, libres es 0 y ocupados se muestra tal cual', async () => {
    await llenarClase(e.A.id, e.lunes.id, e.plan.id, 22, { ahora: VIERNES });

    const dashboard = await dashboardEn(VIERNES);
    const semana = await pedir(VIERNES, e.adminA, '/api/clases/ocupacion');

    expect(semana.status, semana.texto).toBe(200);
    expect(dashboard.ocupacion.horas).toEqual(
      (semana.body as { horas: Record<string, unknown>[] }).horas.map(
        ({ diaSemana, horaInicio, horaFin, cupo, ocupados, libres }) => ({
          diaSemana,
          horaInicio,
          horaFin,
          cupo,
          ocupados,
          libres,
        }),
      ),
    );
    expect(delLunes(dashboard)).toMatchObject({ cupo: 20, ocupados: 22, libres: 0 });
  });

  it('las horas salen ordenadas por día y hora de inicio', async () => {
    await ponerCupo(e.A.id, '06:00', 5);
    await ponerCupo(e.A.id, '20:00', 5);

    const dashboard = await dashboardEn(VIERNES);

    const claves = dashboard.ocupacion.horas.map((fila) => `${fila.diaSemana} ${fila.horaInicio}`);
    expect(claves).toHaveLength(18);
    expect(claves).toEqual([...claves].sort());
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 15: respuesta completa
// ---------------------------------------------------------------------------------------------------------------------

describe('respuesta completa (criterio 15)', () => {
  it('una academia recién creada, sin datos, responde 200 con todo en cero, masAntiguoEn null y la lista de clases vacía', async () => {
    const academia = await crearAcademiaDePrueba();
    const admin = await crearUsuarioDePrueba({ academiaId: academia.id, rol: 'ADMIN' });

    const respuesta = await pedir(VIERNES, admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.body).toEqual({
      hoy: HOY,
      mes: '2026-11',
      generadoEn: VIERNES.toISOString(),
      ingresos: { dia: montos('0.00', '0.00', '0.00'), mes: montos('0.00', '0.00', '0.00') },
      alumnos: { activos: 0, porVencer: 0, porVencerDesde: '2026-11-26' },
      pagosPorVerificar: { cantidad: 0, monto: '0.00', masAntiguoEn: null },
      ocupacion: { horas: [] },
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 7: solo lectura, sin bloqueos y una sola foto
// ---------------------------------------------------------------------------------------------------------------------

describe('solo lectura, sin bloqueos y una sola foto (criterio 7)', () => {
  it('con una clase y una caja abierta bloqueadas por otra transacción, el dashboard responde sin esperar', async () => {
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    await sembrarCajaDelDia(e.A.id, e.adminA.id, {
      fecha: HOY,
      alumnoId: alumno.id,
      ingresos: [{ monto: '10.00', metodo: 'EFECTIVO' }],
    });

    let liberar: () => void = () => undefined;
    const retenida = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    let avisarBloqueo: () => void = () => undefined;
    const bloqueado = new Promise<void>((resolver) => {
      avisarBloqueo = resolver;
    });
    const retenedor = ctx.baseDatos().conAcademia(e.A.id, async (tx) => {
      await consultar(tx.cliente, 'SELECT id FROM clases WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE', e.A.id);
      await consultar(
        tx.cliente,
        "SELECT id FROM cajas WHERE academia_id = $1::uuid AND estado = 'ABIERTA' ORDER BY id FOR UPDATE",
        e.A.id,
      );
      avisarBloqueo();
      await retenida;
    });

    try {
      await bloqueado;
      const antes = await instantaneaDeLaAcademia(e.A.id);
      const limite = new Promise<'esperó'>((resolver) => setTimeout(() => resolver('esperó'), 8_000));
      const resultado = await Promise.race([pedir(VIERNES), limite]);

      expect(resultado, 'el dashboard esperó a las filas bloqueadas').not.toBe('esperó');
      expect((resultado as { status: number }).status).toBe(200);
      expect(await instantaneaDeLaAcademia(e.A.id), 'el dashboard no escribe ni audita').toBe(antes);
    } finally {
      liberar();
      await retenedor;
    }
  }, 30_000);

  it('toda la lectura corre en una sola transacción REPEATABLE READ de la academia de la sesión', async () => {
    ctx.torcerRls(e.A.id);

    const respuesta = await pedir(VIERNES);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(ctx.transaccionesTorcidas()).toBe(1);
  });

  it('dos lecturas seguidas sin cambios en la base responden lo mismo (la lectura es idempotente)', async () => {
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Cajera', 'Del cobro');
    await sembrarCajaDelDia(e.A.id, e.adminA.id, { fecha: HOY, alumnoId: alumno.id, ingresos: [{ monto: '1.00' }] });
    await sembrarAlumno({ e }, { estado: 'ALUMNO_ACTIVO', matriculas: [{ mes: NOVIEMBRE, estado: 'VIGENTE' }] });

    const primera = await dashboardEn(VIERNES);
    const segunda = await dashboardEn(VIERNES);

    expect(segunda).toEqual(primera);
  });
});
