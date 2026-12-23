// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCION_CAJA_CERRADA,
  centimos,
  crearCajaDePrueba,
  cuerpoCierre,
  cuerpoEgreso,
  leerCajas,
  leerMovimientos,
  montoTexto,
  retenerCaja,
  rutaCaja,
  totalesDeCaja,
} from '../../utilidades/caja';
import { desglose, leerCierresConDesglose } from '../../utilidades/cierre-040-c';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  detallesDeRespuesta,
  type EscenarioPagos,
  exigirRutasDePagos,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { exigirRutasDe007b, rutaAprobacion, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import { type AppInscripciones, conRetencion, crearAppInscripciones } from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 10 (crítico, RN-17, 006 criterio 33): `ultimoMovimientoVisto` vale para los tres métodos. Un egreso, un cobro en efectivo o la
// aprobación de un Yape en la caja de S1 mientras cuenta dan 409 CAJA_CAMBIO aunque lo declarado coincida con el esperado nuevo; si el cierre
// entra primero, la operación responde 409 y no queda nada en la caja cerrada. En 10 rondas simultáneas nunca hay 500.

describe('el cierre contra un egreso, un cobro y la aprobación de un Yape (criterio 10)', () => {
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

  interface Declarado {
    efectivo: Record<string, number>;
    yape: string;
  }

  const enviarCierre = (
    cajaId: string,
    declarado: Declarado,
    opciones: { visto?: number; clave?: string; cookie?: string; observacion?: string } = {},
  ) =>
    ctx.http.post(
      rutaCaja(cajaId, '/cierre'),
      cuerpoCierre({
        claveIdempotencia: opciones.clave ?? randomUUID(),
        desglose: desglose(declarado.efectivo),
        declaradoYape: declarado.yape,
        declaradoTransferencia: '0',
        recibidoPor: 'Rosa Alvarez',
        ultimoMovimientoVisto: opciones.visto ?? 0,
        ...(opciones.observacion === undefined ? {} : { observacion: opciones.observacion }),
      }),
      { cookie: opciones.cookie ?? cookies.secretaria },
    );

  interface Operacion {
    nombre: string;
    /** El status cuando la operación entra antes que el cierre. */
    status: number;
    /** El código de 409 cuando el cierre entra primero. */
    codigoSiVaDespues: string;
    /** Lo que coincide con el esperado nuevo, después de la operación. */
    declaradoNuevo: Declarado;
    /** Prepara los datos y devuelve cómo enviar la operación (la caja ya existe). */
    preparar: (cajaId: string) => Promise<{
      enviar: () => Promise<{ status: number; body: Record<string, unknown> | null; texto: string }>;
      comprobarSinEfecto: () => Promise<void>;
    }>;
  }

  const OPERACIONES: readonly Operacion[] = [
    {
      nombre: 'un egreso',
      status: 201,
      codigoSiVaDespues: 'CAJA_CERRADA',
      // 100.00 - 10.00 = 90.00
      declaradoNuevo: { efectivo: { billete50: 1, billete20: 2 }, yape: '0' },
      preparar: (cajaId) =>
        Promise.resolve({
          enviar: () =>
            ctx.http.post(rutaCaja(cajaId, '/egresos'), cuerpoEgreso({ monto: '10.00' }), {
              cookie: cookies.secretaria,
            }),
          comprobarSinEfecto: async () => {
            expect(await leerMovimientos(e.A.id), 'ningún movimiento del egreso').toHaveLength(0);
          },
        }),
    },
    {
      nombre: 'un cobro en efectivo',
      status: 201,
      codigoSiVaDespues: 'SIN_CAJA_ABIERTA',
      // 100.00 + 42.00 = 142.00
      declaradoNuevo: { efectivo: { billete100: 1, billete20: 2, moneda2: 1 }, yape: '0' },
      preparar: async () => {
        const cliente = await sembrarCobrable(e);
        return {
          enviar: () =>
            ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('42.00'), { cookie: cookies.secretaria }),
          comprobarSinEfecto: async () => {
            expect(await leerMovimientos(e.A.id), 'ningún movimiento del cobro').toHaveLength(0);
            expect(await leerPagos(e.A.id), 'ningún pago').toHaveLength(0);
          },
        };
      },
    },
    {
      nombre: 'la aprobación de un Yape',
      status: 200,
      codigoSiVaDespues: 'SIN_CAJA_ABIERTA',
      declaradoNuevo: { efectivo: { billete100: 1 }, yape: '42.00' },
      preparar: async () => {
        const cliente = await sembrarEnVerificacion(e);
        return {
          enviar: () => ctx.http.post(rutaAprobacion(cliente.pagoId), {}, { cookie: cookies.secretaria }),
          comprobarSinEfecto: async () => {
            expect(await leerMovimientos(e.A.id), 'ningún movimiento de la aprobación').toHaveLength(0);
            const pago = (await leerPagos(e.A.id)).find((p) => p.id === cliente.pagoId);
            expect(pago?.estado).toBe('PENDIENTE_VERIFICACION');
          },
        };
      },
    },
  ];

  describe.each(OPERACIONES)('$nombre primero, después el cierre', (operacion) => {
    it('criterio 10: la operación entra, el cierre responde 409 CAJA_CAMBIO aunque lo declarado coincida con el esperado nuevo, sin escribir; reintentado con el último movimiento, cierra cuadrando', async () => {
      const caja = await abrirCajaDeHoy(e);
      const { enviar } = await operacion.preparar(caja.id);
      const clave = randomUUID();

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: e.A.id,
        retener: retenerCaja(e.A.id, caja.id),
        enviar: [enviar, () => enviarCierre(caja.id, operacion.declaradoNuevo, { clave })],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'las dos peticiones no quedaron esperando la fila de la caja').toBe(true);
      const [primera, cierre] = resultados;
      expect(primera?.status, primera?.texto).toBe(operacion.status);
      expect(cierre?.status, cierre?.texto).toBe(409);
      expect(codigoDeRespuesta(cierre as NonNullable<typeof cierre>)).toBe('CAJA_CAMBIO');
      expect(detallesDeRespuesta(cierre as NonNullable<typeof cierre>)).toEqual({ ultimoMovimiento: 1 });
      expect(await leerCierresConDesglose(e.A.id), 'ningún cierre').toHaveLength(0);
      expect((await leerCajas(e.A.id))[0]?.estado).toBe('ABIERTA');
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_CERRADA)).toHaveLength(0);

      const reintento = await enviarCierre(caja.id, operacion.declaradoNuevo, { clave, visto: 1 });

      expect(reintento.status, reintento.texto).toBe(200);
      expect(await leerCierresConDesglose(e.A.id)).toMatchObject([
        { diferencia: '0.00', diferencia_yape: '0.00', diferencia_transferencia: '0.00', movimientos_hasta: 1 },
      ]);
    });
  });

  describe.each(OPERACIONES)('el cierre primero, después $nombre', (operacion) => {
    it('criterio 10: el cierre responde 200, la operación 409 y no queda nada en la caja cerrada', async () => {
      const caja = await abrirCajaDeHoy(e);
      const { enviar, comprobarSinEfecto } = await operacion.preparar(caja.id);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: e.A.id,
        retener: retenerCaja(e.A.id, caja.id),
        enviar: [() => enviarCierre(caja.id, { efectivo: { billete100: 1 }, yape: '0' }), enviar],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

      expect(todasEsperaron, 'las dos peticiones no quedaron esperando la fila de la caja').toBe(true);
      const [cierre, despues] = resultados;
      expect(cierre?.status, cierre?.texto).toBe(200);
      expect(despues?.status, despues?.texto).toBe(409);
      expect(codigoDeRespuesta(despues as NonNullable<typeof despues>)).toBe(operacion.codigoSiVaDespues);
      await comprobarSinEfecto();
      expect(await leerCierresConDesglose(e.A.id)).toHaveLength(1);
    });
  });

  it('criterio 10 y 006 criterio 33: con el último movimiento visto viejo y una diferencia solo en Yape sin observación, responde CAJA_CAMBIO (antes que el 400 de la observación)', async () => {
    const caja = await abrirCajaDeHoy(e);
    const cliente = await sembrarEnVerificacion(e);
    expect((await ctx.http.post(rutaAprobacion(cliente.pagoId), {}, { cookie: cookies.secretaria })).status).toBe(200);

    const respuesta = await enviarCierre(caja.id, { efectivo: { billete100: 1 }, yape: '10' });

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(codigoDeRespuesta(respuesta)).toBe('CAJA_CAMBIO');
  });

  it('criterio 10: en 10 rondas de cierre, egreso y aprobación de un Yape a la vez nunca hay 500, y cada cierre guarda la suma de los movimientos hasta movimientosHasta', async () => {
    const rondas = 10;
    for (let ronda = 0; ronda < rondas; ronda += 1) {
      const usuaria = await crearUsuarioDePrueba({
        academiaId: e.A.id,
        rol: 'SECRETARIA',
        clave: 'Clave-Comun-2026',
        nombres: `Ronda ${ronda}`,
        apellidos: 'Paredes',
      });
      const cookie = cookieDeUsuario(usuaria, AHORA_007);
      const caja = await crearCajaDePrueba(e.A.id, usuaria.id, { monto_inicial: '100.00' });
      const cliente = await sembrarEnVerificacion(e);

      const [cierre, egreso, aprobacion] = await Promise.all([
        enviarCierre(
          caja.id,
          { efectivo: { billete100: 1 }, yape: '0' },
          { cookie, observacion: 'Conteo de la ronda' },
        ),
        ctx.http.post(rutaCaja(caja.id, '/egresos'), cuerpoEgreso({ monto: '10.00' }), { cookie }),
        ctx.http.post(rutaAprobacion(cliente.pagoId), {}, { cookie }),
      ]);

      const texto = `ronda ${ronda}: ${cierre.status} ${cierre.texto} | ${egreso.status} ${egreso.texto} | ${aprobacion.status} ${aprobacion.texto}`;
      expect([200, 409], texto).toContain(cierre.status);
      expect([201, 409], texto).toContain(egreso.status);
      expect([200, 409], texto).toContain(aprobacion.status);
      if (cierre.status === 409) expect(codigoDeRespuesta(cierre), texto).toBe('CAJA_CAMBIO');
      if (egreso.status === 409) expect(codigoDeRespuesta(egreso), texto).toBe('CAJA_CERRADA');
      if (aprobacion.status === 409) expect(codigoDeRespuesta(aprobacion), texto).toBe('SIN_CAJA_ABIERTA');

      const movimientos = (await leerMovimientos(e.A.id)).filter((m) => m.caja_id === caja.id);
      const vigente = (await leerCierresConDesglose(e.A.id)).find((c) => c.caja_id === caja.id);
      if (cierre.status === 200) {
        expect(vigente, texto).toBeDefined();
        const hasta = vigente?.movimientos_hasta ?? 0;
        expect(
          movimientos.filter((m) => m.numero > hasta),
          texto,
        ).toEqual([]);
        const totales = await totalesDeCaja(e.A.id, caja.id, hasta);
        const esperado = montoTexto(
          centimos('100.00') + centimos(totales.ingresosEfectivo) - centimos(totales.egresosEfectivo),
        );
        expect(vigente?.esperado_efectivo, texto).toBe(esperado);
        expect(vigente?.ingresos_yape, texto).toBe(totales.ingresosYape);
        expect(vigente?.diferencia_yape, texto).toBe(montoTexto(-centimos(totales.ingresosYape)));
        expect(vigente?.diferencia, texto).toBe(montoTexto(centimos('100.00') - centimos(esperado)));
      } else {
        expect(vigente, texto).toBeUndefined();
      }
    }
  }, 120_000);
});
