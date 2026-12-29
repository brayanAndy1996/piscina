// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterios 18 y 23 y «Pruebas protegidas existentes que cambian»; D-39 puntos 3 y 6): la caja de las pruebas es la del administrador que paga; la cierran él y el otro administrador (puede cerrar la de otra persona, P1); la secretaria ya no la cierra ni la ve. Lo demás no cambia.
// Actualizada por la 040 (spec 040-cierre-caja, criterios 7 y 9): el cierre declara además el Yape de la caja (80.00) para que siga cuadrando. No se quitó ni se cambió nada más.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type CajaDePrueba,
  cajaDe,
  crearCajaDePrueba,
  cuerpoCierre,
  HOY,
  instantaneaDeCaja,
  leerCierres,
  rutaCaja,
} from '../../utilidades/caja';
import { rutaPdf } from '../../utilidades/caja-historial';
import { extraerTextoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import {
  type AppPagos,
  anularPago,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoDesdeCaja,
  type EscenarioPagosEntrenadores,
  exigirRutasDePagosEntrenadores,
  pagoDe,
  registrarPago,
  sembrarIngresoEnCaja,
} from '../../utilidades/pagos-entrenadores-api';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 17 (crítico, HU-39: «el pago aparece en su cierre»; HU-27): con un pago desde caja de '300.00' en C: el cierre de C cuenta los 300.00 en
// `egresos.efectivo` y en el esperado (criterios 27 a 29 de 006), el detalle de C (GET /api/cajas/{id}, 006b) lo muestra, y el PDF del cierre lo lista con
// su descripción. Anular después el pago (criterio 18) no cambia el resumen de C ni un cierre ya hecho.
// Lecturas estrictas elegidas: (1) C empieza con S/ 400.00, tiene un ingreso en efectivo de S/ 100.00 (n.º 1) y uno por Yape de S/ 80.00 (n.º 2): el pago es el
// n.º 3 y el esperado en efectivo queda en S/ 200.00; (2) el PDF se lee como texto con los espacios y los saltos de línea juntos, porque la descripción puede
// partirse en dos líneas dentro de su celda; (3) «no cambia un cierre ya hecho» es que la caja, sus movimientos y sus cierres quedan idénticos en la base y que
// el detalle y el texto del PDF son los mismos.

const DESCRIPCION = 'Pago a entrenador: Mario Castro Vega (11/2026)';

describe('criterio 17: el pago desde caja aparece en el cierre, el detalle y el PDF', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
    caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '400.00' });
    await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '100.00', 'EFECTIVO');
    await sembrarIngresoEnCaja(e.A.id, caja, e.adminA.id, '80.00', 'YAPE');
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function pagar300(): Promise<string> {
    const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(e.e1.id, { monto: '300.00' }));
    expect(respuesta.status, respuesta.texto).toBe(201);
    return pagoDe(respuesta).id;
  }

  const cerrar = (cookie: string, montoDeclarado = '200.00', observacion?: string) =>
    ctx.http.post(
      rutaCaja(caja.id, '/cierre'),
      cookie,
      cuerpoCierre({
        montoDeclarado,
        declaradoYape: '80.00',
        ultimoMovimientoVisto: 3,
        ...(observacion === undefined ? {} : { observacion }),
      }),
    );
  const detalle = () => ctx.http.get(rutaCaja(caja.id), cookies.admin);
  const textoDelPdf = async (numero = 1) => {
    const respuesta = await ctx.http.get(rutaPdf(caja.id, numero), cookies.admin);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.headers.get('content-type')).toBe('application/pdf');
    expect(tieneFormaDePdf(respuesta.cuerpo), 'el PDF empieza con %PDF- y termina con %%EOF').toBe(true);
    return extraerTextoPdf(respuesta.cuerpo).texto.replace(/\s+/g, ' ');
  };

  describe('el cierre', () => {
    it.each(['admin', 'admin2'] as const)(
      'criterio 17: el %s cierra la caja: los 300.00 cuentan en egresos.efectivo y en el esperado, y el cierre queda con la foto',
      async (rol) => {
        await pagar300();

        const respuesta = await cerrar(cookies[rol]);

        expect(respuesta.status, respuesta.texto).toBe(200);
        const cerrada = cajaDe(respuesta);
        expect(cerrada).toMatchObject({ id: caja.id, estado: 'CERRADA', fecha: HOY, montoInicial: '400.00' });
        expect(cerrada.resumen).toEqual({
          ingresos: { efectivo: '100.00', yape: '80.00', transferencia: '0.00' },
          egresos: { efectivo: '300.00' },
          esperado: { efectivo: '200.00', yape: '80.00', transferencia: '0.00' },
          ultimoMovimiento: 3,
        });
        expect(cerrada.cierres).toHaveLength(1);
        expect(cerrada.cierres[0]).toMatchObject({
          numero: 1,
          montoInicial: '400.00',
          ingresos: { efectivo: '100.00', yape: '80.00', transferencia: '0.00' },
          egresos: { efectivo: '300.00' },
          esperado: { efectivo: '200.00', yape: '80.00', transferencia: '0.00' },
          montoDeclarado: '200.00',
          diferencia: '0.00',
          resultado: 'CUADRA',
          movimientosHasta: 3,
        });
        const filas = await leerCierres(e.A.id);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          caja_id: caja.id,
          movimientos_hasta: 3,
          monto_inicial: '400.00',
          ingresos_efectivo: '100.00',
          ingresos_yape: '80.00',
          egresos_efectivo: '300.00',
          esperado_efectivo: '200.00',
          monto_declarado: '200.00',
          diferencia: '0.00',
        });
      },
    );

    it('criterio 17: si el cierre declara lo que habría sin el pago (S/ 500.00), el pago ya cuenta: sobran S/ 300.00 contra lo esperado de S/ 200.00', async () => {
      await pagar300();

      const respuesta = await cerrar(cookies.admin, '500.00', 'Devolvieron el pago al cajón');

      expect(respuesta.status, respuesta.texto).toBe(200);
      const cierre = cajaDe(respuesta).cierres[0];
      expect(cierre).toMatchObject({
        esperado: { efectivo: '200.00', yape: '80.00', transferencia: '0.00' },
        egresos: { efectivo: '300.00' },
        diferencia: '300.00',
        resultado: 'SOBRANTE',
      });
    });
  });

  describe('el detalle de la caja', () => {
    it('criterio 17: GET /api/cajas/{id} muestra el pago como el movimiento n.º 3 con su descripción, concepto PAGO_ENTRENADOR y alumno null, antes y después del cierre', async () => {
      await pagar300();

      const antes = cajaDe(await detalle());
      expect((await cerrar(cookies.admin)).status).toBe(200);
      const despues = cajaDe(await detalle());

      for (const caja of [antes, despues]) {
        const movimiento = caja.movimientos.find((m) => m.concepto === 'PAGO_ENTRENADOR');
        expect(movimiento).toMatchObject({
          numero: 3,
          tipo: 'EGRESO',
          metodo: 'EFECTIVO',
          monto: '300.00',
          descripcion: DESCRIPCION,
          alumno: null,
        });
        expect(caja.resumen.egresos.efectivo).toBe('300.00');
        expect(caja.resumen.esperado.efectivo).toBe('200.00');
      }
      expect(despues.estado).toBe('CERRADA');
      expect(despues.cierres[0]?.egresos.efectivo).toBe('300.00');
    });
  });

  describe('el PDF del cierre', () => {
    it('criterio 17: el PDF del cierre lista el pago con su descripción y su monto', async () => {
      await pagar300();
      expect((await cerrar(cookies.admin)).status).toBe(200);

      const texto = await textoDelPdf();

      expect(texto).toContain(DESCRIPCION);
      expect(texto).toContain('300.00');
      expect(texto, 'el DNI nunca sale en el PDF').not.toContain(e.e1.dni);
      expect(texto).not.toContain(e.adminA.dni);
    });
  });

  describe('anular el pago después (criterio 18) no cambia la caja ni un cierre ya hecho', () => {
    it('criterio 17: anular un pago de una caja ya cerrada no cambia nada de la caja (movimientos, resumen, cierre), ni el detalle ni el PDF', async () => {
      const pagoId = await pagar300();
      expect((await cerrar(cookies.admin)).status).toBe(200);
      const cajaAntes = await instantaneaDeCaja(e.A.id);
      const detalleAntes = cajaDe(await detalle());
      const pdfAntes = await textoDelPdf();

      const anulado = await anularPago(ctx, cookies.admin, pagoId);

      expect(anulado.status, anulado.texto).toBe(200);
      expect(pagoDe(anulado).estado).toBe('ANULADO');
      expect(await instantaneaDeCaja(e.A.id), 'la caja, sus movimientos y su cierre no cambian').toBe(cajaAntes);
      expect(cajaDe(await detalle())).toEqual(detalleAntes);
      expect(await textoDelPdf()).toBe(pdfAntes);
    });

    it('criterio 17: anular un pago de la caja abierta no cambia su resumen: los 300.00 siguen en egresos y el cierre posterior los cuenta', async () => {
      const pagoId = await pagar300();
      const actualAntes = cajaDe(await ctx.http.get('/api/cajas/actual', cookies.admin));
      const cajaAntes = await instantaneaDeCaja(e.A.id);

      const anulado = await anularPago(ctx, cookies.admin, pagoId);

      expect(anulado.status, anulado.texto).toBe(200);
      expect(await instantaneaDeCaja(e.A.id), 'ningún movimiento nuevo ni cambiado: no hay reversa').toBe(cajaAntes);
      const actualDespues = cajaDe(await ctx.http.get('/api/cajas/actual', cookies.admin));
      expect(actualDespues).toEqual(actualAntes);
      expect(actualDespues.resumen.egresos.efectivo).toBe('300.00');
      expect(actualDespues.resumen.esperado.efectivo).toBe('200.00');
      const cierre = await cerrar(cookies.admin);
      expect(cierre.status, cierre.texto).toBe(200);
      expect(cajaDe(cierre).cierres[0]).toMatchObject({
        egresos: { efectivo: '300.00' },
        esperado: { efectivo: '200.00', yape: '80.00', transferencia: '0.00' },
      });
    });
  });
});
