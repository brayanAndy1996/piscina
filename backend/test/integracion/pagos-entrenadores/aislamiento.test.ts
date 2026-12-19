// spec: 019-pagos-entrenadores (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 18 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): el pago desde caja sale de la caja del administrador que paga, así que la caja de A de las pruebas la abre el administrador. Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type CajaDePrueba, crearCajaDePrueba, instantaneaDeCaja } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { leerPagosEntrenadores, sembrarPagoExterno } from '../../utilidades/pagos-entrenadores';
import {
  type AppPagos,
  anularPago,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoDesdeCaja,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  estadoYCodigo,
  exigirRutasDePagosEntrenadores,
  instantaneaDeAcademia,
  instantaneaDeLasDos,
  listarPagos,
  pagoDe,
  pagosDe,
  registrarPago,
  sembrarIngresoEnCaja,
  verMisPagos,
} from '../../utilidades/pagos-entrenadores-api';
import {
  AHORA_PRUEBAS,
  CLAVE_COMUN,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  dniInventado,
} from '../../utilidades/usuarios';

// Criterio 5 (crítico, D-23, D-28): dados pagos y cajas en A y en B, con un ADMIN de A:
//   - un `entrenadorId` de un entrenador de B responde 409 ENTRENADOR_NO_VALIDO, con el mismo cuerpo, byte a byte, que un id que no existe;
//   - la anulación del id de un pago de B responde 404 NO_ENCONTRADO, con el mismo cuerpo que un id que no existe y que uno que no es UUID;
//   - el listado nunca trae pagos de B, aunque se filtre por el id de un entrenador de B (lista vacía), y un parámetro `academiaId` responde 400;
//   - un pago desde caja nunca usa la caja de B: si A no tiene caja abierta y B sí, responde 409 SIN_CAJA_ABIERTA;
//   - un cuerpo con `academiaId`, `cajaId` o `movimientoCajaId` responde 400 sin escribir.
// La persona P (mismo DNI, D-28) es entrenadora en A y en B, con pagos en las dos: con la sesión de A, GET /api/mis-pagos trae solo los de A. Con la
// transacción de A, la lectura de pagos con el id de usuario de P en B no devuelve filas (RLS). Las filas y la auditoría de B no cambian.

describe('criterio 5: aislamiento entre academias', () => {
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

  /** La caja abierta de hoy de B con efectivo para pagar, con un ingreso en efectivo. */
  async function cajaAbiertaDeB(): Promise<CajaDePrueba> {
    const caja = await crearCajaDePrueba(e.B.id, e.secretariaB.id, { monto_inicial: '500.00' });
    await sembrarIngresoEnCaja(e.B.id, caja, e.secretariaB.id, '100.00');
    return caja;
  }

  describe('el entrenador', () => {
    it('criterio 5: un entrenadorId de B responde 409 ENTRENADOR_NO_VALIDO, con el mismo cuerpo byte a byte que un id que no existe, y no escribe', async () => {
      await cajaAbiertaDeB();
      const antes = await estado();

      const deB = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.entrenadorB.id));
      const inexistente = await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(randomUUID()));

      expect(estadoYCodigo(deB), deB.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      expect(estadoYCodigo(inexistente), inexistente.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      expect(deB.texto).toBe(inexistente.texto);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 5: lo mismo desde caja (con la caja de A abierta) y con el administrador de B como "entrenador"', async () => {
      await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
      const antes = await estado();

      const inexistente = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(randomUUID()));
      for (const ajeno of [e.entrenadorB, e.adminB]) {
        const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(ajeno.id));

        expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
        expect(respuesta.texto).toBe(inexistente.texto);
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 5: el administrador de B tampoco puede pagarle al entrenador de A: 409 ENTRENADOR_NO_VALIDO, el mismo cuerpo y sin escribir', async () => {
      const antes = await estado();

      const respuesta = await registrarPago(ctx, cookies.adminB, cuerpoPagoExterno(e.e1.id));
      const inexistente = await registrarPago(ctx, cookies.adminB, cuerpoPagoExterno(randomUUID()));

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      expect(respuesta.texto).toBe(inexistente.texto);
      expect(await estado()).toEqual(antes);
    });
  });

  describe('la anulación', () => {
    it('criterio 5: anular el pago de B responde 404 NO_ENCONTRADO, con el mismo cuerpo que un id que no existe y que uno que no es UUID, y no cambia nada', async () => {
      const deB = await sembrarPagoExterno(e.B.id, e.entrenadorB.id, e.adminB.id);
      await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id);
      const antes = await estado();

      const ajeno = await anularPago(ctx, cookies.admin, deB.id);
      const inexistente = await anularPago(ctx, cookies.admin, randomUUID());
      const noEsUuid = await anularPago(ctx, cookies.admin, 'no-es-un-uuid');

      for (const respuesta of [ajeno, inexistente, noEsUuid]) {
        expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([404, 'NO_ENCONTRADO']);
        expect(respuesta.texto).toBe(ajeno.texto);
      }
      expect(await estado()).toEqual(antes);
      expect((await leerPagosEntrenadores(e.B.id))[0]?.estado).toBe('CANCELADO');
    });
  });

  describe('el listado', () => {
    it('criterio 5: nunca trae pagos de B: con pagos en las dos academias, el ADMIN de A lista solo los suyos y su respuesta no nombra nada de B', async () => {
      const deA = await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id, { concepto: 'Sueldo de A noviembre' });
      const deB = await sembrarPagoExterno(e.B.id, e.entrenadorB.id, e.adminB.id, {
        concepto: 'Sueldo secreto de B',
      });

      const respuesta = await listarPagos(ctx, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(pagosDe(respuesta).map((pago) => pago.id)).toEqual([deA.id]);
      expect(respuesta.texto).not.toContain(deB.id);
      expect(respuesta.texto).not.toContain('Sueldo secreto de B');
      expect(respuesta.texto).not.toContain('Raúl');
    });

    it('criterio 5: filtrar por el id de un entrenador de B devuelve la lista vacía (200), igual que con un id que no existe', async () => {
      await sembrarPagoExterno(e.B.id, e.entrenadorB.id, e.adminB.id);
      await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id);

      const deB = await listarPagos(ctx, cookies.admin, `?entrenadorId=${e.entrenadorB.id}`);
      const inexistente = await listarPagos(ctx, cookies.admin, `?entrenadorId=${randomUUID()}`);

      for (const respuesta of [deB, inexistente]) {
        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(pagosDe(respuesta)).toEqual([]);
      }
      expect(deB.texto).toBe(inexistente.texto);
    });

    it('criterio 5: un parámetro academiaId responde 400 SOLICITUD_INVALIDA y no cambia nada', async () => {
      await sembrarPagoExterno(e.B.id, e.entrenadorB.id, e.adminB.id);
      const antes = await estado();

      for (const consulta of [
        `?academiaId=${e.B.id}`,
        `?academiaId=${e.A.id}`,
        `?entrenadorId=${e.e1.id}&academiaId=${e.B.id}`,
      ]) {
        const respuesta = await listarPagos(ctx, cookies.admin, consulta);

        expect(estadoYCodigo(respuesta), `${consulta}: ${respuesta.texto}`).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await estado()).toEqual(antes);
    });
  });

  describe('la caja', () => {
    it('criterio 5: un pago desde caja nunca usa la caja de B: si A no tiene caja abierta y B sí, responde 409 SIN_CAJA_ABIERTA y la caja de B no cambia', async () => {
      await cajaAbiertaDeB();
      const antes = await estado();

      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(e.e1.id));

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'SIN_CAJA_ABIERTA']);
      expect(await estado()).toEqual(antes);
      expect(await leerPagosEntrenadores(e.A.id)).toHaveLength(0);
    });

    it('criterio 5: con cajas abiertas en las dos academias, el egreso entra a la caja de A y la de B queda igual', async () => {
      const cajaA = await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
      await cajaAbiertaDeB();
      const deBAntes = await instantaneaDeAcademia(e.B.id);

      const respuesta = await registrarPago(ctx, cookies.admin, cuerpoPagoDesdeCaja(e.e1.id));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).movimientoCaja?.cajaId).toBe(cajaA.id);
      expect(await instantaneaDeAcademia(e.B.id)).toBe(deBAntes);
    });
  });

  describe('el cuerpo no elige la academia ni la caja', () => {
    it.each([
      ['academiaId', () => ({ academiaId: e.B.id })],
      ['cajaId', () => ({ cajaId: randomUUID() })],
      ['movimientoCajaId', () => ({ movimientoCajaId: randomUUID() })],
    ])(
      'criterio 5: un cuerpo con %s responde 400 SOLICITUD_INVALIDA sin escribir, en el pago externo y en el pago desde caja',
      async (_campo, extra) => {
        await crearCajaDePrueba(e.A.id, e.adminA.id, { monto_inicial: '500.00' });
        await cajaAbiertaDeB();
        const antes = await estado();

        const externo = await registrarPago(ctx, cookies.admin, { ...cuerpoPagoExterno(e.e1.id), ...extra() });
        const deCaja = await registrarPago(ctx, cookies.admin, { ...cuerpoPagoDesdeCaja(e.e1.id), ...extra() });

        for (const respuesta of [externo, deCaja]) {
          expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 5: anular con un cuerpo que trae academiaId responde 400 SOLICITUD_INVALIDA y no cambia el pago', async () => {
      const pago = await sembrarPagoExterno(e.A.id, e.e1.id, e.adminA.id);
      const antes = await estado();

      const respuesta = await anularPago(ctx, cookies.admin, pago.id, {
        motivo: 'Monto equivocado',
        academiaId: e.B.id,
      });

      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await estado()).toEqual(antes);
    });
  });

  describe('la persona con el mismo DNI en dos academias (D-28)', () => {
    it('criterio 5: P es entrenadora en A y en B con pagos en las dos: con la sesión de A, mis pagos trae solo los de A (y con la de B, solo los de B)', async () => {
      const dni = dniInventado();
      const pA = await crearUsuarioDePrueba({
        academiaId: e.A.id,
        rol: 'ENTRENADOR',
        dni,
        clave: CLAVE_COMUN,
        nombres: 'Paula',
        apellidos: 'Peña Rojas',
      });
      const pB = await crearUsuarioDePrueba({
        academiaId: e.B.id,
        rol: 'ENTRENADOR',
        dni,
        clave: CLAVE_COMUN,
        nombres: 'Paula',
        apellidos: 'Peña Rojas',
      });
      const deA = await sembrarPagoExterno(e.A.id, pA.id, e.adminA.id, { concepto: 'Pago de P en A' });
      const deB1 = await sembrarPagoExterno(e.B.id, pB.id, e.adminB.id, { concepto: 'Pago de P en B uno' });
      const deB2 = await sembrarPagoExterno(e.B.id, pB.id, e.adminB.id, { concepto: 'Pago de P en B dos' });
      const deBAntes = await instantaneaDeAcademia(e.B.id);

      const conLaSesionDeA = await verMisPagos(ctx, cookieDeUsuario(pA, AHORA_PRUEBAS));
      const conLaSesionDeB = await verMisPagos(ctx, cookieDeUsuario(pB, AHORA_PRUEBAS));

      expect(conLaSesionDeA.status, conLaSesionDeA.texto).toBe(200);
      expect(pagosDe<{ id: string }>(conLaSesionDeA).map((pago) => pago.id)).toEqual([deA.id]);
      expect(conLaSesionDeA.texto).not.toContain('Pago de P en B');
      expect(conLaSesionDeB.status, conLaSesionDeB.texto).toBe(200);
      expect(
        pagosDe<{ id: string }>(conLaSesionDeB)
          .map((pago) => pago.id)
          .sort(),
      ).toEqual([deB1.id, deB2.id].sort());
      expect(conLaSesionDeB.texto).not.toContain('Pago de P en A');
      expect(await instantaneaDeAcademia(e.B.id), 'las filas y la auditoría de B no cambian').toBe(deBAntes);
    });

    it('criterio 5: con la transacción de A, la lectura de pagos con el id de usuario de P en B no devuelve filas (RLS), y con la de B sí', async () => {
      const dni = dniInventado();
      const pB = await crearUsuarioDePrueba({ academiaId: e.B.id, rol: 'ENTRENADOR', dni });
      await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ENTRENADOR', dni });
      await sembrarPagoExterno(e.B.id, pB.id, e.adminB.id);

      const conA = await ejecutarComo(
        'app',
        'SELECT id FROM pagos_entrenadores WHERE entrenador_id = $1::uuid',
        [pB.id],
        { academiaId: e.A.id },
      );
      const conB = await ejecutarComo(
        'app',
        'SELECT id FROM pagos_entrenadores WHERE entrenador_id = $1::uuid',
        [pB.id],
        { academiaId: e.B.id },
      );

      expect(conA.rows, 'la transacción de A no ve los pagos de B').toHaveLength(0);
      expect(conB.rows, 'control: la transacción de B sí los ve').toHaveLength(1);
    });
  });

  it('criterio 5: nada de lo anterior toca las filas ni la auditoría de B (control de la instantánea)', async () => {
    await sembrarPagoExterno(e.B.id, e.entrenadorB.id, e.adminB.id);
    await cajaAbiertaDeB();
    const antes = {
      pagos: await leerPagosEntrenadores(e.B.id),
      caja: await instantaneaDeCaja(e.B.id),
      auditoria: await leerAuditoriaDeAcademia(e.B.id),
    };

    await registrarPago(ctx, cookies.admin, cuerpoPagoExterno(e.e1.id));
    await anularPago(ctx, cookies.admin, randomUUID());
    await listarPagos(ctx, cookies.admin);

    expect({
      pagos: await leerPagosEntrenadores(e.B.id),
      caja: await instantaneaDeCaja(e.B.id),
      auditoria: await leerAuditoriaDeAcademia(e.B.id),
    }).toEqual(antes);
  });
});
