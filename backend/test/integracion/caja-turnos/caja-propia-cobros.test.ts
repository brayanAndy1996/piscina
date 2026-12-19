// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cajaDe, cerrarCajaDePrueba, crearCajaDePrueba, leerCajas, leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  exigirRutasDePagos,
  instantaneaDeLaAcademia,
  pagoDe,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { exigirRutasDe007b, rutaAprobacion, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import {
  type AppInscripciones,
  crearAppInscripciones,
  leerAlumnos,
  leerMatriculas,
} from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { leerUsuarios } from '../../utilidades/usuarios';

// Criterio 15 (crítico, D-39 punto 3, D-04, RN-17): los cobros y las verificaciones entran a la caja de quien los hace. Por la API:
//   - S1 cobra una inscripción en efectivo (007a): el movimiento entra a la caja de S1, aunque S2 y el administrador tengan las suyas abiertas;
//   - el administrador aprueba un Yape (007b): entra a la caja del administrador, con método YAPE, sin sumar al efectivo (D-04);
//   - S2 sin caja abierta cobra o aprueba: 409 SIN_CAJA_ABIERTA aunque S1 tenga la suya abierta, y la transacción completa se revierte (no queda pago confirmado,
//     cuenta, carnet, matrícula vigente, movimiento ni auditoría).
// El registro del comprobante por recepción (023a) y el rechazo no tocan la caja, como hoy. (La renovación y la clase particular, en
// `caja-propia-otros-cobros.test.ts`.) Criterio 9 (parte): un cobro en A nunca usa una caja de B, aunque la persona de A no tenga caja y B tenga varias abiertas.

describe('los cobros y las verificaciones entran a la caja de quien los hace (criterio 15)', () => {
  let ctx: AppInscripciones;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    exigirRutasDe007b(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cobrar = (solicitudId: string, cuerpo: Record<string, unknown>, cookie: string) =>
    ctx.http.post(rutaCobro(solicitudId), cuerpo, { cookie });
  const aprobar = (pagoId: string, cookie: string) => ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });
  const cajaActual = (cookie: string) => ctx.http.get('/api/cajas/actual', { cookie });

  /** Las tres cajas abiertas de A: la de la secretaria S1, la de S2 y la del administrador. */
  async function abrirLasTres() {
    return {
      s1: await abrirCajaDeHoy(e),
      s2: await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { monto_inicial: '50.00' }),
      admin: await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '0.00' }),
    };
  }

  describe('el efectivo de la recepción (007a)', () => {
    it('criterio 15: S1 cobra una inscripción en efectivo: el movimiento entra a la caja de S1 (con S1 como quien lo registra) y las cajas de S2 y del administrador siguen sin movimientos', async () => {
      const cajas = await abrirLasTres();
      const cliente = await sembrarCobrable(e);

      const respuesta = await cobrar(cliente.solicitudId, cuerpoCobro('42.00'), cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const movimientos = await leerMovimientos(e.A.id);
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({
        caja_id: cajas.s1.id,
        registrado_por: e.secretariaA.id,
        tipo: 'INGRESO',
        concepto: 'INSCRIPCION',
        metodo: 'EFECTIVO',
        monto: '42.00',
        pago_id: pagoDe(respuesta).id,
      });
      expect(cajaDe(await cajaActual(cookies.secretaria)).resumen.esperado.efectivo).toBe('142.00');
      expect(cajaDe(await cajaActual(cookies.secretaria2)).movimientos).toEqual([]);
      expect(cajaDe(await cajaActual(cookies.admin)).movimientos).toEqual([]);
    });

    it.each([
      ['el administrador', 'admin', 'adminA'],
      ['la otra secretaria', 'secretaria2', 'secretariaA2'],
    ] as const)(
      'criterio 15: %s cobra en efectivo y el movimiento entra a SU caja, no a la de S1',
      async (_nombre, cookie, usuario) => {
        const cajas = await abrirLasTres();
        const cliente = await sembrarCobrable(e);

        const respuesta = await cobrar(cliente.solicitudId, cuerpoCobro('42.00'), cookies[cookie]);

        expect(respuesta.status, respuesta.texto).toBe(201);
        const movimientos = await leerMovimientos(e.A.id);
        expect(movimientos).toHaveLength(1);
        expect(movimientos[0]).toMatchObject({
          caja_id: usuario === 'adminA' ? cajas.admin.id : cajas.s2.id,
          registrado_por: e[usuario].id,
        });
        expect(movimientos[0]?.caja_id).not.toBe(cajas.s1.id);
      },
    );

    it('criterio 15: S2 sin caja abierta cobra: 409 SIN_CAJA_ABIERTA aunque S1 tenga la suya abierta, y no queda nada: ni pago confirmado, ni cuenta, ni matrícula vigente, ni movimiento, ni auditoría', async () => {
      await abrirCajaDeHoy(e);
      const cliente = await sembrarCobrable(e);
      const antes = await instantaneaDeLaAcademia(e.A.id);
      const pagosAntes = await leerPagos(e.A.id);
      const usuariosAntes = await leerUsuarios(e.A.id);

      const respuesta = await cobrar(cliente.solicitudId, cuerpoCobro('42.00'), cookies.secretaria2);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDeRespuesta(respuesta)).toBe('SIN_CAJA_ABIERTA');
      expect(await instantaneaDeLaAcademia(e.A.id)).toBe(antes);
      expect(await leerPagos(e.A.id)).toEqual(pagosAntes);
      expect((await leerPagos(e.A.id)).filter((p) => p.estado === 'CONFIRMADO')).toHaveLength(0);
      expect(await leerUsuarios(e.A.id)).toHaveLength(usuariosAntes.length);
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
      expect((await leerMatriculas(e.A.id)).filter((m) => m.estado === 'VIGENTE')).toHaveLength(0);
      expect((await leerAlumnos(e.A.id)).filter((a) => a.estado !== 'CLIENTE')).toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(e.A.id, 'CAJA_INGRESO_REGISTRADO')).toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(e.A.id, 'PAGO_REGISTRADO')).toHaveLength(0);
    });

    it('criterio 15: el administrador sin caja abierta tampoco cobra aunque la secretaria tenga la suya: 409 SIN_CAJA_ABIERTA sin escribir', async () => {
      await abrirCajaDeHoy(e);
      const cliente = await sembrarCobrable(e);
      const antes = await instantaneaDeLaAcademia(e.A.id);

      const respuesta = await cobrar(cliente.solicitudId, cuerpoCobro('42.00'), cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDeRespuesta(respuesta)).toBe('SIN_CAJA_ABIERTA');
      expect(await instantaneaDeLaAcademia(e.A.id)).toBe(antes);
    });

    it('criterio 15: con la caja de S1 cerrada y la de S2 abierta, S1 no cobra (SIN_CAJA_ABIERTA) y S2 sí', async () => {
      const s1 = await abrirCajaDeHoy(e);
      const s2 = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
      await cerrarCajaDePrueba(e.A.id, s1.id, e.secretariaA.id);
      const cliente = await sembrarCobrable(e);

      const deS1 = await cobrar(cliente.solicitudId, cuerpoCobro('42.00'), cookies.secretaria);
      const deS2 = await cobrar(cliente.solicitudId, cuerpoCobro('42.00'), cookies.secretaria2);

      expect(deS1.status, deS1.texto).toBe(409);
      expect(codigoDeRespuesta(deS1)).toBe('SIN_CAJA_ABIERTA');
      expect(deS2.status, deS2.texto).toBe(201);
      expect((await leerMovimientos(e.A.id))[0]?.caja_id).toBe(s2.id);
    });

    it('criterio 9 (aislamiento): un cobro en A nunca usa una caja de B, aunque la secretaria de A no tenga caja y B tenga varias abiertas', async () => {
      await crearCajaDePrueba(e.B.id, e.secretariaB.id);
      await crearCajaDePrueba(e.B.id, e.adminB.id);
      const cliente = await sembrarCobrable(e);
      const antesB = await instantaneaDeLaAcademia(e.B.id);

      const respuesta = await cobrar(cliente.solicitudId, cuerpoCobro('42.00'), cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDeRespuesta(respuesta)).toBe('SIN_CAJA_ABIERTA');
      expect(await instantaneaDeLaAcademia(e.B.id)).toBe(antesB);
      expect(await leerMovimientos(e.B.id)).toHaveLength(0);
      expect((await leerCajas(e.B.id)).filter((caja) => caja.estado === 'ABIERTA')).toHaveLength(2);
    });
  });

  describe('Yape y transferencia verificados (007b)', () => {
    it('criterio 15: el administrador aprueba un Yape: entra a la caja del administrador con método YAPE, sin sumar al efectivo, y la caja de S1 no cambia', async () => {
      const cajas = await abrirLasTres();
      const cliente = await sembrarEnVerificacion(e);

      const respuesta = await aprobar(cliente.pagoId, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const movimientos = await leerMovimientos(e.A.id);
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({
        caja_id: cajas.admin.id,
        registrado_por: e.adminA.id,
        tipo: 'INGRESO',
        metodo: 'YAPE',
        monto: '42.00',
        pago_id: cliente.pagoId,
      });
      const deAdmin = cajaDe(await cajaActual(cookies.admin));
      expect(deAdmin.resumen.ingresos).toEqual({ efectivo: '0.00', yape: '42.00', transferencia: '0.00' });
      expect(deAdmin.resumen.esperado).toEqual({ efectivo: '0.00', yape: '42.00', transferencia: '0.00' });
      expect(cajaDe(await cajaActual(cookies.secretaria)).movimientos).toEqual([]);
    });

    it('criterio 15: la secretaria S2 aprueba una transferencia: entra a la caja de S2 con método TRANSFERENCIA', async () => {
      const cajas = await abrirLasTres();
      const cliente = await sembrarEnVerificacion(e, { metodo: 'TRANSFERENCIA' });

      const respuesta = await aprobar(cliente.pagoId, cookies.secretaria2);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const movimientos = await leerMovimientos(e.A.id);
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({
        caja_id: cajas.s2.id,
        registrado_por: e.secretariaA2.id,
        metodo: 'TRANSFERENCIA',
      });
    });

    it('criterio 15: S2 sin caja abierta aprueba: 409 SIN_CAJA_ABIERTA aunque S1 tenga la suya, y no queda ningún cambio (el pago sigue pendiente, sin cuenta ni movimiento ni auditoría)', async () => {
      await abrirCajaDeHoy(e);
      const cliente = await sembrarEnVerificacion(e);
      const antes = await instantaneaDeLaAcademia(e.A.id);

      const respuesta = await aprobar(cliente.pagoId, cookies.secretaria2);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(codigoDeRespuesta(respuesta)).toBe('SIN_CAJA_ABIERTA');
      expect(await instantaneaDeLaAcademia(e.A.id)).toBe(antes);
      expect((await leerPagos(e.A.id)).find((p) => p.id === cliente.pagoId)?.estado).toBe('PENDIENTE_VERIFICACION');
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
      expect(await leerAuditoriaDeAcademia(e.A.id, 'PAGO_APROBADO')).toHaveLength(0);
    });

    it('criterio 15: rechazar un comprobante no toca la caja: se puede rechazar sin caja propia abierta', async () => {
      await abrirCajaDeHoy(e);
      const cliente = await sembrarEnVerificacion(e);
      const antesCajas = JSON.stringify(await leerCajas(e.A.id));

      const respuesta = await ctx.http.post(
        `/api/pagos/${cliente.pagoId}/rechazo`,
        { motivo: 'La imagen no se lee' },
        { cookie: cookies.secretaria2 },
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(JSON.stringify(await leerCajas(e.A.id))).toBe(antesCajas);
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
    });
  });
});
