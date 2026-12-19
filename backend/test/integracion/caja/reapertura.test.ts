// spec: 006-caja (pruebas protegidas)
// Reemplazada por la 030 (spec 030-caja-por-turnos, criterios 4, 7 y 24 y «Pruebas protegidas existentes que cambian»; D-39 punto 5): la reapertura se eliminó. Donde esta prueba comprobaba que el administrador reabría una
// caja cerrada, ahora comprueba lo contrario: `POST /api/cajas/{id}/reapertura` responde 404 a cualquier rol, la caja sigue CERRADA con su cierre, y la base rechaza reabrirla (`cajas_cerrada_no_se_reabre`).
// Un error descubierto después del cierre se corrige con un ajuste del administrador (`caja-turnos/ajuste-*`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_CAJA_REABIERTA,
  actualizarFilasCaja,
  AYER,
  type AppCaja,
  type CajaDePrueba,
  cerrarCajaDePrueba,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  enLima,
  type EscenarioCaja,
  instantaneaDeCaja,
  leerCajas,
  leerCierres,
} from '../../utilidades/caja';
import { rutaReaperturaEliminada } from '../../utilidades/caja-turnos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterios 7 y 24 (D-39 punto 5): no hay reapertura. `POST /api/cajas/{id}/reapertura` responde 404 NO_ENCONTRADO a cualquier rol con sesión (también al administrador), igual que PATCH en esa dirección, sin escribir ni auditar;
// la caja cerrada sigue CERRADA con su cierre, aunque tenga movimientos; una caja abierta tampoco se «reabre»; la base no deja pasar una caja de CERRADA a ABIERTA, ni como app ni como dueño.

describe('la reapertura ya no existe (criterios 4, 7 y 24)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cerrada: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    const alumno = await crearAlumnoDeCaja(e.A.id);
    cerrada = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER, monto_inicial: '100.00' });
    await crearIngresoDePrueba(e.A.id, cerrada.id, e.secretariaA.id, alumno.id, {
      monto: '42.00',
      registrado_en: enLima(AYER, '10:00'),
    });
    await crearEgresoDePrueba(e.A.id, cerrada.id, e.secretariaA.id, {
      monto: '10.00',
      registrado_en: enLima(AYER, '11:00'),
    });
    await cerrarCajaDePrueba(e.A.id, cerrada.id, e.secretariaA.id, { cerradoEn: enLima(AYER, '18:00') });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function estado() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
    };
  }

  it.each(['admin', 'secretaria', 'entrenador', 'alumno'] as const)(
    'criterio 7: POST y PATCH /api/cajas/{id}/reapertura responden 404 NO_ENCONTRADO al rol %s sobre una caja cerrada, sin escribir ni auditar',
    async (rol) => {
      const antes = await estado();

      const post = await ctx.http.post(rutaReaperturaEliminada(cerrada.id), cookies[rol], {
        motivo: 'Faltaba registrar un cobro',
      });
      const patch = await ctx.http.patch(rutaReaperturaEliminada(cerrada.id), cookies[rol], {
        motivo: 'Faltaba registrar un cobro',
      });

      for (const respuesta of [post, patch]) {
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
      }
      expect(await estado()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_REABIERTA)).toHaveLength(0);
    },
  );

  it('criterio 24: la caja cerrada sigue CERRADA con su único cierre tras el intento de reabrirla, y sus movimientos no cambian', async () => {
    await ctx.http.post(rutaReaperturaEliminada(cerrada.id), cookies.admin, { motivo: 'Faltaba registrar un cobro' });

    const cajas = await leerCajas(e.A.id);
    expect(cajas).toHaveLength(1);
    expect(cajas[0]?.estado).toBe('CERRADA');
    const cierres = await leerCierres(e.A.id);
    expect(cierres).toHaveLength(1);
    expect(cierres[0]).toMatchObject({ numero: 1, reabierto_por: null, reabierto_en: null, motivo_reapertura: null });
  });

  it('criterio 7: el 404 de la reapertura es el mismo con una caja abierta, con un id que no existe y con uno que no es UUID: la ruta no existe', async () => {
    const abierta = await crearCajaDePrueba(e.A.id, e.adminA.id);

    const respuestas = [
      await ctx.http.post(rutaReaperturaEliminada(abierta.id), cookies.admin, { motivo: 'Faltaba registrar un cobro' }),
      await ctx.http.post(rutaReaperturaEliminada('00000000-0000-4000-8000-000000000000'), cookies.admin, {
        motivo: 'Faltaba registrar un cobro',
      }),
      await ctx.http.post(rutaReaperturaEliminada('no-es-un-uuid'), cookies.admin, {
        motivo: 'Faltaba registrar un cobro',
      }),
      await ctx.http.post(rutaReaperturaEliminada(cerrada.id), cookies.admin, {}),
    ];

    for (const respuesta of respuestas) expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
    expect((await leerCajas(e.A.id)).find((caja) => caja.id === abierta.id)?.estado).toBe('ABIERTA');
  });

  it.each(['app', 'propietario'] as const)(
    'criterio 4: como %s, pasar la caja CERRADA a ABIERTA falla con 23514 (cajas_cerrada_no_se_reabre) y la caja sigue cerrada',
    async (rol) => {
      await expect(
        actualizarFilasCaja(rol, 'cajas', e.A.id, { id: cerrada.id }, { estado: 'ABIERTA' }),
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'cajas_cerrada_no_se_reabre',
      });

      expect((await leerCajas(e.A.id))[0]?.estado).toBe('CERRADA');
    },
  );
});
