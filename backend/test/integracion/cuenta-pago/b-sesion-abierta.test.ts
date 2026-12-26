// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { leerUsuario } from '../../utilidades/usuarios';
import {
  CODIGO_BLOQUEO,
  cookieDelIngreso,
  deudor,
  DIA_15,
  DIA_16,
  DIA_PAGO,
  estadoYCodigo,
  exigirReactivada,
  ingresar,
  ir,
  irConCaja,
  pagarEnEfectivo,
  prepararB,
  reactivar,
  seleccion,
} from './utilidades-b';

// Criterio 7 (crítico, D-43 punto 20, RN-29): se decide en cada petición con el reloj. La sesión abierta el 15 a las 23:59 recibe 403 en su primera
// petición del 16 a las 00:00 de Lima; al reactivar, la siguiente petición funciona sin volver a entrar. Bloquear y reactivar no suben
// `version_token` ni cierran sesiones, y vale para todas las sesiones de la cuenta.

describe('la sesión ya abierta (criterio 7)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    ana = await deudor(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cuenta = () => leerUsuario(ana.academiaId, ana.usuarioId);

  /** Dos ingresos de la misma cuenta (el alumno y su apoderado) el 15/12 a las 23:59 de Lima. */
  async function dosSesiones(): Promise<[string, string]> {
    ir(ctx, esc, DIA_15, '23:59');
    const alumno = cookieDelIngreso(await ingresar(ctx, ana.dni));
    const apoderado = cookieDelIngreso(await ingresar(ctx, ana.dni));
    return [alumno, apoderado];
  }

  const panel = (cookie: string) => ctx.http.get('/api/mi-panel', { cookie });

  it('a las 23:59:59.999 del día 15 todavía abre; a las 00:00:00.000 del 16 la misma cookie es 403, en las dos sesiones', async () => {
    const sesiones = await dosSesiones();
    const antes = await cuenta();

    ir(ctx, esc, DIA_15, '23:59:59.999');
    for (const cookie of sesiones) {
      expect((await panel(cookie)).status).toBe(200);
    }

    ir(ctx, esc, DIA_16, '00:00:00.000');
    for (const cookie of sesiones) {
      const respuesta = await panel(cookie);
      expect(estadoYCodigo(respuesta), respuesta.texto.slice(0, 300)).toEqual([403, CODIGO_BLOQUEO]);
      expect((await ctx.http.get('/api/mi-carnet', { cookie })).body?.['codigo']).toBe(CODIGO_BLOQUEO);
      // La sesión sigue viva: no es un 401.
      expect((await ctx.http.get('/api/sesion', { cookie })).status).toBe(200);
    }
    const despues = await cuenta();
    expect(despues?.version_token).toBe(antes?.version_token);
  });

  it('al pagar y reactivar, las mismas cookies vuelven a abrir sin volver a entrar, y version_token no cambia', async () => {
    const sesiones = await dosSesiones();
    const antes = await cuenta();
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    for (const cookie of sesiones) expect((await panel(cookie)).body?.['codigo']).toBe(CODIGO_BLOQUEO);

    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
    expect(pago.status, pago.texto).toBe(201);
    // Pagar no reactiva (criterio 11): las dos sesiones siguen bloqueadas.
    for (const cookie of sesiones) expect((await panel(cookie)).body?.['codigo']).toBe(CODIGO_BLOQUEO);

    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

    for (const cookie of sesiones) {
      const respuesta = await panel(cookie);
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    }
    expect((await cuenta())?.version_token).toBe(antes?.version_token);
  });
});
