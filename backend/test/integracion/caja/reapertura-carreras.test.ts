// spec: 006-caja (pruebas protegidas)
// Reemplazada por la 030 (spec 030-caja-por-turnos, criterios 7 y 24 y «Pruebas protegidas existentes que cambian»; D-39 punto 5): sin reapertura no hay carreras de reapertura. Las que quedan: intentos de reapertura a la vez (todos 404)
// junto al cierre, a la apertura y al egreso de la misma caja, que nunca dejan una caja cerrada vuelta a abrir, dos cajas abiertas de una persona ni un 500.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_REABIERTA,
  type AppCaja,
  type CajaDePrueba,
  codigoDe,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  cuerpoApertura,
  cuerpoCierre,
  cuerpoEgreso,
  type EscenarioCaja,
  exigirRutasDeCaja,
  leerCajas,
  leerCierres,
  type RespuestaCaja,
  retenerUsuarios,
  rutaCaja,
} from '../../utilidades/caja';
import { rutaReaperturaEliminada } from '../../utilidades/caja-turnos';
import { conRetencion } from '../../utilidades/inscripciones';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterios 7 y 24 (críticos, RN-17, D-39 punto 5), simultáneos: la reapertura no existe (404), así que a la vez que un cierre, una apertura o un egreso de la misma caja nunca cambia nada ni deja dos cajas abiertas de una misma persona.
// La reapertura ya no existe: su 404 responde al instante (no hay ruta, no espera ningún bloqueo), así que no se exige que espere; solo la petición real (cierre, apertura, egreso) pasa por el bloqueo.
// Deterministas: la prueba retiene las filas de los usuarios que piden (la primera sentencia de cada petición es `bloquearActorVigente`), comprueba con `pg_blocking_pids` que esperan y las suelta a la vez. Sin tiempos ni esperas fijas.

describe('la reapertura no existe: carreras (criterios 7 y 24)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '100.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const reabrir = (cookie: string) =>
    ctx.http.post(rutaReaperturaEliminada(caja.id), cookie, { motivo: 'Faltaba registrar un cobro' });
  const estados = (respuestas: RespuestaCaja[]) => respuestas.map((r) => r.status).sort((a, b) => a - b);

  it('criterio 24: un cierre de la caja y dos intentos de reabrirla a la vez: el cierre responde 200 y las reaperturas 404; la caja queda CERRADA con un solo cierre', async () => {
    const { resultados } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [e.adminA.id, e.adminA2.id]),
      enviar: [
        () => ctx.http.post(rutaCaja(caja.id, '/cierre'), cookies.admin, cuerpoCierre({ montoDeclarado: '100.00' })),
        () => reabrir(cookies.admin),
        () => reabrir(cookies.admin2),
      ],
      liberar: 'ROLLBACK',
    });

    expect(estados(resultados), resultados.map((r) => r.texto).join(' | ')).toEqual([200, 404, 404]);
    const cajas = await leerCajas(e.A.id);
    expect(cajas).toHaveLength(1);
    expect(cajas[0]?.estado).toBe('CERRADA');
    expect(await leerCierres(e.A.id)).toHaveLength(1);
    expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_REABIERTA)).toHaveLength(0);
  });

  it('criterio 24: un intento de reabrir la caja ya cerrada y una apertura nueva a la vez: la apertura responde 201 con otra caja, la reapertura 404; queda una caja cerrada y una abierta', async () => {
    await ctx.http.post(rutaCaja(caja.id, '/cierre'), cookies.admin, cuerpoCierre({ montoDeclarado: '100.00' }));

    const { resultados } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [e.adminA.id, e.adminA2.id]),
      enviar: [() => reabrir(cookies.admin2), () => ctx.http.post('/api/cajas', cookies.admin, cuerpoApertura())],
      liberar: 'ROLLBACK',
    });

    expect(estados(resultados), resultados.map((r) => r.texto).join(' | ')).toEqual([201, 404]);
    expect(codigoDe(resultados[0] as RespuestaCaja)).toBe('NO_ENCONTRADO');
    const cajas = await leerCajas(e.A.id);
    expect(cajas.map((c) => c.estado).sort()).toEqual(['ABIERTA', 'CERRADA']);
    expect(cajas.find((c) => c.id === caja.id)?.estado).toBe('CERRADA');
  });

  it('criterio 24: un egreso en la caja ya cerrada y un intento de reabrirla a la vez: el egreso responde 409 CAJA_CERRADA y la reapertura 404; nada cambia', async () => {
    await ctx.http.post(rutaCaja(caja.id, '/cierre'), cookies.admin, cuerpoCierre({ montoDeclarado: '100.00' }));

    const { resultados } = await conRetencion({
      academiaId: e.A.id,
      retener: retenerUsuarios(e.A.id, [e.adminA.id, e.adminA2.id]),
      enviar: [
        () => ctx.http.post(rutaCaja(caja.id, '/egresos'), cookies.admin, cuerpoEgreso()),
        () => reabrir(cookies.admin2),
      ],
      liberar: 'ROLLBACK',
    });

    expect(resultados.map((r) => [r.status, codigoDe(r)])).toEqual([
      [409, 'CAJA_CERRADA'],
      [404, 'NO_ENCONTRADO'],
    ]);
    expect((await leerCajas(e.A.id))[0]?.estado).toBe('CERRADA');
    expect(await leerCierres(e.A.id)).toHaveLength(1);
  });
});
