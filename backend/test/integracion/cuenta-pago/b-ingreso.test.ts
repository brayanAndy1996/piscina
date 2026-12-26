// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarDni } from '../../utilidades/datos-alumno-042-dni';
import { actualizarUsuario, CLAVE_COMUN, dniInventado, leerUsuario } from '../../utilidades/usuarios';
import {
  cookieDelIngreso,
  deudor,
  DIA_15,
  DIA_16,
  DIA_PAGO,
  estadoYCodigo,
  exigirBloqueada,
  exigirReactivada,
  ingresar,
  ir,
  irConCaja,
  pagarEnEfectivo,
  prepararB,
  reactivar,
  seleccion,
  usuarioDe,
} from './utilidades-b';

// Criterios 8 y 9 (críticos, HU-05, RNF-04, D-07): una cuenta bloqueada entra (200, cookie, `usuario.cuentaBloqueada: true`; la clave solo aparece si
// lo está), las credenciales malas siguen siendo el 401 de siempre, y el bloqueo por intentos fallidos (423 `CUENTA_BLOQUEADA`) es independiente
// del bloqueo por falta de pago.

const CLAVES_DE_HOY = ['academia', 'apellidos', 'debeCambiarClave', 'id', 'nombres', 'rol'];

describe('el ingreso de una cuenta bloqueada (criterios 8 y 9)', () => {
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

  /** Un ingreso correcto de Ana que debe decir que su cuenta está bloqueada. */
  async function exigirIngresoBloqueado(dni = ana.dni, clave = CLAVE_COMUN) {
    const ingreso = await ingresar(ctx, dni, clave);
    expect(ingreso.status, ingreso.texto).toBe(200);
    expect(usuarioDe(ingreso)['cuentaBloqueada'], ingreso.texto).toBe(true);
    return ingreso;
  }

  describe('criterio 8', () => {
    it('entra con 200 y su cookie, con `cuentaBloqueada: true` también en GET /api/sesion', async () => {
      ir(ctx, esc, DIA_16, '00:00');

      const ingreso = await exigirIngresoBloqueado();
      const sesion = await ctx.http.get('/api/sesion', { cookie: cookieDelIngreso(ingreso) });

      expect(Object.keys(usuarioDe(ingreso)).sort()).toEqual([...CLAVES_DE_HOY, 'cuentaBloqueada'].sort());
      expect(sesion.status).toBe(200);
      expect(usuarioDe(sesion)['cuentaBloqueada']).toBe(true);
    });

    it('la clave no aparece mientras no esté bloqueada: antes del 16, después de reactivar y en el personal', async () => {
      ir(ctx, esc, DIA_15, '23:59:59.999');
      const antes = await ingresar(ctx, ana.dni);
      expect(antes.status, antes.texto).toBe(200);
      expect(Object.keys(usuarioDe(antes)).sort()).toEqual(CLAVES_DE_HOY);
      const sesionAntes = await ctx.http.get('/api/sesion', { cookie: cookieDelIngreso(antes) });
      expect(Object.keys(usuarioDe(sesionAntes)).sort()).toEqual(CLAVES_DE_HOY);

      const cookies = await irConCaja(ctx, esc, DIA_PAGO);
      const personal = await ingresar(ctx, esc.e.secretariaA.dni, esc.e.secretariaA.clave);
      expect(personal.status, personal.texto).toBe(200);
      expect(Object.keys(usuarioDe(personal)).sort()).toEqual(CLAVES_DE_HOY);

      await exigirIngresoBloqueado();
      expect((await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))).status).toBe(201);
      exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

      const despues = await ingresar(ctx, ana.dni);
      expect(Object.keys(usuarioDe(despues)).sort()).toEqual(CLAVES_DE_HOY);
    });

    it('con la contraseña equivocada o un DNI que no existe, el mismo 401 de siempre: no revela que alguien debe', async () => {
      ir(ctx, esc, DIA_16);
      const equivocada = await ingresar(ctx, ana.dni, 'Clave-Equivocada-2026');
      const inexistente = await ingresar(ctx, dniInventado(), 'Clave-Equivocada-2026');

      expect(estadoYCodigo(equivocada)).toEqual([401, 'CREDENCIALES_INVALIDAS']);
      expect([equivocada.status, equivocada.body]).toEqual([inexistente.status, inexistente.body]);
      expect(equivocada.headers.get('set-cookie')).toBeNull();
      // Premisa: la cuenta sí está bloqueada.
      await exigirIngresoBloqueado();
    });
  });

  describe('criterio 9', () => {
    it('423 CUENTA_BLOQUEADA sigue siendo el de intentos fallidos y va primero; esperar los minutos no quita el de falta de pago', async () => {
      ir(ctx, esc, DIA_16, '10:00');
      for (let i = 1; i <= 4; i += 1) {
        expect((await ingresar(ctx, ana.dni, 'Clave-Equivocada-2026')).status).toBe(401);
      }
      const quinto = await ingresar(ctx, ana.dni, 'Clave-Equivocada-2026');
      expect(estadoYCodigo(quinto)).toEqual([423, 'CUENTA_BLOQUEADA']);
      const conLaBuena = await ingresar(ctx, ana.dni);
      expect(estadoYCodigo(conLaBuena)).toEqual([423, 'CUENTA_BLOQUEADA']);
      expect(conLaBuena.headers.get('set-cookie')).toBeNull();

      ir(ctx, esc, DIA_16, '10:16');
      await exigirIngresoBloqueado();
    });

    it('reactivar no toca los intentos fallidos, `bloqueado_hasta` ni el estado del usuario', async () => {
      const cookies = await irConCaja(ctx, esc, DIA_PAGO);
      const hasta = new Date(ctx.reloj.ahora().getTime() + 10 * 60 * 1000);
      await actualizarUsuario(ana.academiaId, ana.usuarioId, { intentos_fallidos: 3, bloqueado_hasta: hasta });
      const antes = await cuenta();
      expect((await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))).status).toBe(201);

      exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

      expect(await cuenta()).toEqual(antes);
      // El bloqueo por intentos sigue puesto aunque la cuenta ya no deba.
      expect(estadoYCodigo(await ingresar(ctx, ana.dni))).toEqual([423, 'CUENTA_BLOQUEADA']);
    });

    it('restablecer la contraseña no quita el bloqueo por falta de pago', async () => {
      const cookies = ir(ctx, esc, DIA_16);
      const respuesta = await ctx.http.post(
        `/api/usuarios/${ana.usuarioId}/restablecer-clave`,
        {},
        { cookie: cookies.admin },
      );
      expect(respuesta.status, respuesta.texto).toBeLessThan(300);

      const ingreso = await exigirIngresoBloqueado(ana.dni, ana.dni);

      expect(usuarioDe(ingreso)['debeCambiarClave']).toBe(true);
    });

    it('cambiar el DNI (042) no quita el bloqueo por falta de pago', async () => {
      const cookies = ir(ctx, esc, DIA_16);
      const nuevo = dniInventado();
      await cambiarDni(ctx.app, ana.alumnoId, cookies.secretaria, nuevo);

      const ingreso = await exigirIngresoBloqueado(nuevo);

      await exigirBloqueada(ctx, cookieDelIngreso(ingreso));
    });

    it('un usuario desactivado sigue en 403 USUARIO_INACTIVO', async () => {
      ir(ctx, esc, DIA_16);
      await exigirIngresoBloqueado();
      await actualizarUsuario(ana.academiaId, ana.usuarioId, { estado: 'INACTIVO' });

      const ingreso = await ingresar(ctx, ana.dni);

      expect(estadoYCodigo(ingreso)).toEqual([403, 'USUARIO_INACTIVO']);
      expect(ingreso.headers.get('set-cookie')).toBeNull();
    });
  });
});
