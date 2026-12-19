// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja abierta del administrador que paga, así que la caja de las pruebas la abre el administrador. Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { crearEntrenadorDePrueba, leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_REGISTRADO,
  type AppPagos,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoDesdeCaja,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  estadoYCodigo,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  pagoDe,
  registrarPago,
} from '../../utilidades/pagos-entrenadores-api';
import { actualizarUsuario, AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 11 (crítico, HU-39; criterio 7 de 004): un `entrenadorId` que no existe, que es de otra academia o que es de un usuario de A con rol ADMIN,
// SECRETARIA o ALUMNO (también el propio administrador) responde 409 ENTRENADOR_NO_VALIDO, con el mismo cuerpo byte a byte en los cinco casos, sin
// escribir ni auditar. Un entrenador INACTIVO se acepta (DR-9: por ejemplo, su liquidación al salir). Orden del registro: 400 del esquema -> 401 (actor
// vigente) -> clave (200 o 409 CLAVE_YA_USADA) -> ENTRENADOR_NO_VALIDO -> 400 de `fechaPago` o `periodo` frente a hoy -> solo desde caja: SIN_CAJA_ABIERTA ->
// CAJA_DE_OTRO_DIA -> EFECTIVO_INSUFICIENTE -> 201.
// Lecturas estrictas elegidas: la igualdad «byte a byte» compara el texto de la respuesta (el estado y el cuerpo) de los cinco casos entre sí.

describe('criterio 11: el entrenador del pago', () => {
  let ctx: AppPagos;
  let e: EscenarioPagosEntrenadores;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppPagosEntrenadores();
  });
  beforeEach(async () => {
    exigirRutasDePagosEntrenadores(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDePagosEntrenadores();
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const estado = () => instantaneaDeLasDos(e);

  describe('no válido: 409 ENTRENADOR_NO_VALIDO con el mismo cuerpo en los cinco casos', () => {
    /** Los ids que no son de un entrenador de A: no existe, de B, y los usuarios de A con otro rol (también el propio administrador). */
    const casos = (): [string, string][] => [
      ['un id que no existe', randomUUID()],
      ['un entrenador de otra academia (B)', e.entrenadorB.id],
      ['el administrador de A', e.adminA.id],
      ['la secretaria de A', e.secretariaA.id],
      ['un alumno de A', e.alumnoA.id],
    ];

    it.each(['EXTERNO', 'DESDE_CAJA'] as const)(
      'criterio 11: con origen %s, los cinco casos responden 409 ENTRENADOR_NO_VALIDO con el mismo cuerpo byte a byte, sin escribir ni auditar',
      async (origen) => {
        await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
        const antes = await estado();
        const textos: string[] = [];

        for (const [nombre, id] of casos()) {
          const cuerpo = origen === 'EXTERNO' ? cuerpoPagoExterno(id) : cuerpoPagoDesdeCaja(id);
          const respuesta = await registrarPago(ctx, cookies.admin, cuerpo);

          expect(estadoYCodigo(respuesta), `${nombre}: ${respuesta.texto}`).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
          textos.push(respuesta.texto);
        }

        expect(new Set(textos).size, 'el cuerpo es el mismo, byte a byte, en los cinco casos').toBe(1);
        expect(await estado()).toEqual(antes);
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO)).toHaveLength(0);
      },
    );

    it('criterio 11: el entrenador se decide antes que la caja: con un entrenador no válido y sin caja abierta, 409 ENTRENADOR_NO_VALIDO y no SIN_CAJA_ABIERTA', async () => {
      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(randomUUID()));

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
    });
  });

  describe('un entrenador INACTIVO se acepta (DR-9)', () => {
    it.each(['EXTERNO', 'DESDE_CAJA'] as const)(
      'criterio 11: con origen %s, un entrenador desactivado recibe su pago: 201 y el entrenador sale con activo false',
      async (origen) => {
        const inactivo = await crearEntrenadorDePrueba(e.A.id, {
          nombres: 'Sofía',
          apellidos: 'Lara Vidal',
          estado: 'INACTIVO',
        });
        await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
        const cuerpo = origen === 'EXTERNO' ? cuerpoPagoExterno(inactivo.id) : cuerpoPagoDesdeCaja(inactivo.id);

        const respuesta = await registrarPago(ctx, cookies.admin, cuerpo);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(pagoDe(respuesta).entrenador).toEqual({
          id: inactivo.id,
          nombres: 'Sofía',
          apellidos: 'Lara Vidal',
          activo: false,
        });
        const filas = await leerPagosEntrenadores(e.A.id);
        expect(filas).toHaveLength(1);
        expect(filas[0]?.entrenador_id).toBe(inactivo.id);
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO)).toHaveLength(1);
      },
    );

    it('criterio 11: un entrenador activo que luego se desactiva sigue recibiendo pagos y el que se reactiva también', async () => {
      const primero = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id));
      await actualizarUsuario(e.A.id, e.e1.id, { estado: 'INACTIVO', version_token: 1 });

      const desactivado = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id));
      await actualizarUsuario(e.A.id, e.e1.id, { estado: 'ACTIVO', version_token: 2 });
      const reactivado = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id));

      expect([primero.status, desactivado.status, reactivado.status]).toEqual([201, 201, 201]);
      expect(pagoDe(primero).entrenador.activo).toBe(true);
      expect(pagoDe(desactivado).entrenador.activo).toBe(false);
      expect(pagoDe(reactivado).entrenador.activo).toBe(true);
      expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(3);
    });
  });
});
