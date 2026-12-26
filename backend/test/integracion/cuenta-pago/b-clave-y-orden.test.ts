// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { actualizarUsuario, CLAVE_COMUN, fijarEstadoDeAcademia, leerUsuario } from '../../utilidades/usuarios';
import {
  CODIGO_BLOQUEO,
  cookieDeAlumno,
  cookieDelIngreso,
  deudor,
  DIA_16,
  estadoYCodigo,
  exigirBloqueada,
  ingresar,
  ir,
  prepararB,
  RUTA_MI_CUENTA,
  usuarioDe,
} from './utilidades-b';

// Criterio 10 (crítico, D-43 punto 20): una cuenta bloqueada cambia su contraseña con las reglas de hoy y sigue bloqueada; con el cambio
// obligatorio pendiente responde primero `CAMBIO_DE_CLAVE_OBLIGATORIO`, incluso en `mi-cuenta`. Orden: sesión → academia → cambio de clave →
// cuenta bloqueada → permiso.

const NUEVA = 'Otra-Clave-Nueva-2026';

describe('la contraseña y el orden de las comprobaciones con la cuenta bloqueada (criterio 10)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoDeAsistencia;
  let cookie: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    ana = await deudor(ctx, esc);
    ir(ctx, esc, DIA_16);
    cookie = cookieDeAlumno(ctx, ana);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cambiar = (claveActual: string, claveNueva: string, conCookie = cookie) =>
    ctx.http.post('/api/sesion/clave', { claveActual, claveNueva }, { cookie: conCookie });

  it('con las reglas de hoy: rechaza la actual equivocada, el DNI y una igual a la actual, sin cambiar nada', async () => {
    const antes = await leerUsuario(ana.academiaId, ana.usuarioId);

    for (const [actual, nueva] of [
      ['Clave-Equivocada-2026', NUEVA],
      [CLAVE_COMUN, ana.dni],
      [CLAVE_COMUN, CLAVE_COMUN],
      [CLAVE_COMUN, 'corta'],
    ] as const) {
      const respuesta = await cambiar(actual, nueva);
      expect(respuesta.status, `${actual} -> ${nueva}: ${respuesta.texto}`).toBeGreaterThanOrEqual(400);
      expect(respuesta.body?.['codigo']).not.toBe(CODIGO_BLOQUEO);
    }
    expect((await leerUsuario(ana.academiaId, ana.usuarioId))?.clave_hash).toBe(antes?.clave_hash);
    await exigirBloqueada(ctx, cookie);
  });

  it('cambia la contraseña y sigue bloqueada, con la sesión nueva y al volver a entrar', async () => {
    const respuesta = await cambiar(CLAVE_COMUN, NUEVA);
    expect(respuesta.status, respuesta.texto).toBe(200);
    const nueva = respuesta.headers.get('set-cookie')?.split(';')[0] as string;

    await exigirBloqueada(ctx, nueva);
    const ingreso = await ingresar(ctx, ana.dni, NUEVA);
    expect(usuarioDe(ingreso)['cuentaBloqueada'], ingreso.texto).toBe(true);
    await exigirBloqueada(ctx, cookieDelIngreso(ingreso));
  });

  it('con el cambio obligatorio pendiente responde primero CAMBIO_DE_CLAVE_OBLIGATORIO, incluso en mi-cuenta; después, el bloqueo', async () => {
    await actualizarUsuario(ana.academiaId, ana.usuarioId, { debe_cambiar_clave: true });

    for (const ruta of ['/api/mi-panel', RUTA_MI_CUENTA, '/api/mi-academia', '/api/no-existe', '/api/usuarios']) {
      const respuesta = await ctx.http.get(ruta, { cookie });
      expect(estadoYCodigo(respuesta), ruta).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
    }
    const cambio = await cambiar(CLAVE_COMUN, NUEVA);
    expect(cambio.status, cambio.texto).toBe(200);
    const nueva = cambio.headers.get('set-cookie')?.split(';')[0] as string;

    await exigirBloqueada(ctx, nueva);
    const cuenta = await ctx.http.get(RUTA_MI_CUENTA, { cookie: nueva });
    expect(cuenta.status, cuenta.texto).toBe(200);
    expect(cuenta.body?.['estado']).toBe('BLOQUEADA');
  });

  it('sin sesión es 401 y con la academia suspendida 403 ACADEMIA_SUSPENDIDA, antes que el bloqueo; el bloqueo va antes que el permiso', async () => {
    expect(estadoYCodigo(await ctx.http.get('/api/mi-panel'))).toEqual([401, 'NO_AUTENTICADO']);
    expect(estadoYCodigo(await ctx.http.get('/api/usuarios'))).toEqual([401, 'NO_AUTENTICADO']);

    await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
    for (const ruta of ['/api/mi-panel', '/api/usuarios', RUTA_MI_CUENTA]) {
      expect(estadoYCodigo(await ctx.http.get(ruta, { cookie })), ruta).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
    }
    await fijarEstadoDeAcademia(esc.e.A.id, 'ACTIVA');

    // Sobre rutas que la cuenta no tiene permitidas por su rol, el bloqueo responde antes que el permiso.
    for (const ruta of ['/api/usuarios', '/api/cajas', `/api/alumnos/${ana.alumnoId}/ficha`]) {
      const respuesta = await ctx.http.get(ruta, { cookie });
      expect(estadoYCodigo(respuesta), ruta).toEqual([403, CODIGO_BLOQUEO]);
    }
  });
});
