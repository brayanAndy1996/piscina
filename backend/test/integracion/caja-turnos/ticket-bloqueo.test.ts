// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba, leerMovimientos } from '../../utilidades/caja';
import {
  abrirCajaDeHoy,
  AHORA_007,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  exigirRutasDePagos,
  pagoDe,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { exigirRutasDe007b, rutaAprobacion, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import {
  type AppInscripciones,
  conRetencion,
  crearAppInscripciones,
  type RespuestaApi,
} from '../../utilidades/inscripciones';
import { leerPagos } from '../../utilidades/pagos';
import type { Retenedor } from '../../utilidades/planes-clases';

// Criterio 20 (crítico, HU-07, D-09; regla de carreras de CLAUDE.md): el número de ticket no choca entre cajas. Hoy el `numero_ticket` es seguro porque toda confirmación bloquea la
// única caja abierta de la academia; con varias cajas eso ya no vale. `confirmarPagoEnTransaccion` toma, después de `registrarIngresoEnCaja` y antes de calcular el número, el
// bloqueo consultivo de transacción `'ticket:' || academia_id` (`pg_advisory_xact_lock(hashtextextended('ticket:' || academia_id, 0))`, como el de la apertura). Pruebas:
//   a) la prueba toma ese bloqueo en otra conexión; S1 y el administrador, cada uno con su caja, envían a la vez un cobro en efectivo y una aprobación; las dos quedan esperando
//      (comprobado con `pg_blocking_pids`); al soltar, las dos responden 2xx con tickets consecutivos distintos;
//   b) 10 rondas de 4 confirmaciones simultáneas de 4 personas con su caja: nunca 500 ni 40P01, y los tickets de la academia son 1, 2, 3… sin huecos ni repetidos.

/** Toma el bloqueo consultivo de transacción de los tickets de la academia y lo retiene hasta que la prueba suelta. */
const retenerElTicket = (academiaId: string) => async (retenedor: Retenedor) => {
  await retenedor.consultar('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, 0))', [
    `ticket:${academiaId}`,
  ]);
};

describe('el número de ticket entre cajas distintas (criterio 20)', () => {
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

  const cobrar = (solicitudId: string, cookie: string) =>
    ctx.http.post(rutaCobro(solicitudId), cuerpoCobro('42.00'), { cookie });
  const aprobar = (pagoId: string, cookie: string) => ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });
  const ticketDe = (respuesta: RespuestaApi) => pagoDe(respuesta).numeroTicket;

  it('criterio 20 a: con el bloqueo del ticket retenido, el cobro en efectivo de S1 y la aprobación del administrador (cada uno con su caja) quedan esperando y, al soltar, responden 2xx con los tickets 1 y 2', async () => {
    const deS1 = await abrirCajaDeHoy(e);
    const deAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '0.00' });
    const cliente = await sembrarCobrable(e);
    const enVerificacion = await sembrarEnVerificacion(e);

    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerElTicket(e.A.id),
      enviar: [
        () => cobrar(cliente.solicitudId, cookies.secretaria),
        () => aprobar(enVerificacion.pagoId, cookies.admin),
      ],
      liberar: 'COMMIT',
    });

    expect(todasEsperaron, 'las dos confirmaciones no quedaron esperando el bloqueo del ticket').toBe(true);
    for (const respuesta of resultados) {
      expect(respuesta.status, respuesta.texto).toBeLessThan(300);
      expect(respuesta.status, respuesta.texto).toBeGreaterThanOrEqual(200);
    }
    expect(resultados.map(ticketDe).sort()).toEqual([1, 2]);
    expect((await leerPagos(e.A.id)).map((p) => p.numero_ticket).sort()).toEqual([1, 2]);
    const movimientos = await leerMovimientos(e.A.id);
    expect(movimientos.map((m) => m.caja_id).sort()).toEqual([deS1.id, deAdmin.id].sort());
  });

  it('criterio 20 a: sin retener nada, dos confirmaciones de cajas distintas a la vez también reciben tickets consecutivos y distintos', async () => {
    await abrirCajaDeHoy(e);
    await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
    const primero = await sembrarCobrable(e);
    const segundo = await sembrarCobrable(e);

    const respuestas = await Promise.all([
      cobrar(primero.solicitudId, cookies.secretaria),
      cobrar(segundo.solicitudId, cookies.secretaria2),
    ]);

    for (const respuesta of respuestas) expect(respuesta.status, respuesta.texto).toBe(201);
    expect(respuestas.map(ticketDe).sort()).toEqual([1, 2]);
  });

  it('criterio 20 b: en 10 rondas de 4 confirmaciones simultáneas de 4 personas con su caja (dos cobros en efectivo y dos aprobaciones) nunca hay 500 ni 40P01 y los tickets son 1, 2, 3 y 4 sin huecos ni repetidos', async () => {
    for (let ronda = 1; ronda <= 10; ronda += 1) {
      const escenario = ronda === 1 ? e : await crearEscenarioDePagos();
      const galletas = cookiesDePagos(escenario);
      await abrirCajaDeHoy(escenario);
      await crearCajaDePrueba(escenario.A.id, escenario.secretariaA2.id);
      await crearCajaDePrueba(escenario.A.id, escenario.adminA.id);
      await crearCajaDePrueba(escenario.A.id, escenario.adminA2.id);
      const efectivo1 = await sembrarCobrable(escenario);
      const efectivo2 = await sembrarCobrable(escenario);
      const yape1 = await sembrarEnVerificacion(escenario);
      const yape2 = await sembrarEnVerificacion(escenario);

      const respuestas = await Promise.all([
        ctx.http.post(rutaCobro(efectivo1.solicitudId), cuerpoCobro('42.00'), { cookie: galletas.secretaria }),
        ctx.http.post(rutaCobro(efectivo2.solicitudId), cuerpoCobro('42.00'), { cookie: galletas.secretaria2 }),
        ctx.http.post(rutaAprobacion(yape1.pagoId), {}, { cookie: galletas.admin }),
        ctx.http.post(rutaAprobacion(yape2.pagoId), {}, { cookie: galletas.admin2 }),
      ]);

      const texto = `ronda ${ronda}: ${respuestas.map((r) => `${r.status} ${r.texto}`).join(' | ')}`;
      for (const respuesta of respuestas) {
        expect(respuesta.status, texto).toBeLessThan(500);
        expect(respuesta.status, texto).toBeGreaterThanOrEqual(200);
        expect(respuesta.texto, texto).not.toMatch(/40P01|deadlock|interbloqueo/i);
      }
      expect(respuestas.map(ticketDe).sort(), texto).toEqual([1, 2, 3, 4]);
      expect((await leerPagos(escenario.A.id)).map((p) => p.numero_ticket).sort(), texto).toEqual([1, 2, 3, 4]);
    }
  }, 240_000);
});
