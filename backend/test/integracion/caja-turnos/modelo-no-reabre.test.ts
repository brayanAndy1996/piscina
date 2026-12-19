// spec: 030-caja-por-turnos (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  actualizarFilasCaja,
  type AppCaja,
  cajaDe,
  type CajaDePrueba,
  cerrarCajaDePrueba,
  cookiesDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  enLima,
  type EscenarioCaja,
  leerCajas,
  leerCierres,
  rutaCaja,
} from '../../utilidades/caja';
import { crearCajaCerradaDePrueba } from '../../utilidades/caja-turnos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 4 (crítico, D-39 punto 5): un trigger BEFORE UPDATE en `cajas`, `cajas_cerrada_no_se_reabre`, rechaza con 23514 (esa restricción) todo UPDATE que
// deje en otro estado una fila que estaba CERRADA, como app y como dueño. Como app, un UPDATE de `reabierto_por`, `reabierto_en` o `motivo_reapertura` en
// `cierres_caja` falla con 42501. Los cierres que ya tenían reapertura se siguen leyendo igual (detalle y PDF de 006b).

const ROLES: readonly RolPruebas[] = ['app', 'propietario'];
const RESTRICCION = 'cajas_cerrada_no_se_reabre';

describe('criterio 4: una caja cerrada no se reabre nunca, también en la base', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cerrada: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cerrada = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA.id, { fecha: '2026-11-10' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  describe('en el catálogo', () => {
    it('criterio 4: cajas tiene el trigger cajas_cerrada_no_se_reabre, BEFORE UPDATE por fila, con una función SECURITY INVOKER sin más valor propio que search_path', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT pg_catalog.pg_get_triggerdef(t.oid) AS definicion, p.prosecdef AS definer, p.proconfig AS config, n.nspname AS esquema
           FROM pg_catalog.pg_trigger t
           JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE t.tgrelid = 'public.cajas'::regclass AND NOT t.tgisinternal AND t.tgname = $1`,
        [RESTRICCION],
      );

      expect(rows, 'falta el trigger cajas_cerrada_no_se_reabre').toHaveLength(1);
      const fila = rows[0] as { definicion: string; definer: boolean; config: string[] | null; esquema: string };
      expect(fila.definicion).toMatch(/BEFORE UPDATE ON (public\.)?cajas/);
      expect(fila.definicion).toMatch(/FOR EACH ROW/);
      expect(fila.definer, 'SECURITY INVOKER').toBe(false);
      expect(fila.esquema).toBe('public');
      for (const valor of fila.config ?? []) expect(valor).toMatch(/^search_path=/);
    });
  });

  describe.each(ROLES)('UPDATE de una caja cerrada, como %s', (rol) => {
    it('criterio 4: pasar una caja CERRADA a ABIERTA falla con 23514 y cajas_cerrada_no_se_reabre, aunque la persona no tenga otra caja abierta', async () => {
      await expect(
        actualizarFilasCaja(rol, 'cajas', e.A.id, { id: cerrada.id }, { estado: 'ABIERTA' }),
      ).rejects.toMatchObject({ code: '23514', constraint: RESTRICCION });

      const filas = await leerCajas(e.A.id);
      expect(filas.find((caja) => caja.id === cerrada.id)?.estado).toBe('CERRADA');
    });

    it('criterio 4: tampoco se reabre si otra persona (o la misma) tiene su caja abierta: decide el trigger, no el índice', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA2.id);

      await expect(
        actualizarFilasCaja(rol, 'cajas', e.A.id, { id: cerrada.id }, { estado: 'ABIERTA' }),
      ).rejects.toMatchObject({ code: '23514', constraint: RESTRICCION });
    });

    it('criterio 4: cerrar una caja ABIERTA sigue siendo posible, y el UPDATE que no cambia el estado de una cerrada también (control)', async () => {
      const abierta = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);

      await expect(
        actualizarFilasCaja(
          rol,
          'cajas',
          e.A.id,
          { id: abierta.id },
          { estado: 'CERRADA', actualizado_en: AHORA_PRUEBAS },
        ),
      ).resolves.toBe(1);
      await expect(
        actualizarFilasCaja(
          rol,
          'cajas',
          e.A.id,
          { id: cerrada.id },
          { estado: 'CERRADA', actualizado_en: AHORA_PRUEBAS },
        ),
      ).resolves.toBe(1);
    });
  });

  describe('la reapertura de los cierres', () => {
    it('criterio 4: como app, un UPDATE de reabierto_por, reabierto_en o motivo_reapertura en cierres_caja falla con 42501', async () => {
      const [cierre] = await leerCierres(e.A.id);
      expect(cierre).toBeDefined();

      for (const cambios of [
        { reabierto_por: e.adminA.id },
        { reabierto_en: enLima('2026-11-10', '19:00') },
        { motivo_reapertura: 'Intento de reabrir' },
        {
          reabierto_por: e.adminA.id,
          reabierto_en: enLima('2026-11-10', '19:00'),
          motivo_reapertura: 'Intento de reabrir',
        },
      ]) {
        await expect(
          actualizarFilasCaja('app', 'cierres_caja', e.A.id, { id: (cierre as { id: string }).id }, cambios),
        ).rejects.toMatchObject({ code: '42501' });
      }
      const [despues] = await leerCierres(e.A.id);
      expect(despues?.reabierto_en).toBeNull();
    });

    it('criterio 4: las columnas se quedan: como dueño se siguen escribiendo, y un cierre con su reapertura se lee igual en el detalle de la caja', async () => {
      // El cierre 1 de la caja ya trae su reapertura (una fila histórica de antes de la 030) y el cierre 2 la cerró de nuevo; la caja nunca vuelve a ABIERTA.
      const caja = await crearCajaDePrueba(e.A.id, e.adminA.id, { fecha: '2026-11-09' });
      await cerrarCajaDePrueba(e.A.id, caja.id, e.adminA.id, { cerradoEn: enLima('2026-11-09', '17:00') });
      await expect(
        actualizarFilasCaja(
          'propietario',
          'cierres_caja',
          e.A.id,
          { caja_id: caja.id, numero: 1 },
          {
            reabierto_por: e.adminA.id,
            reabierto_en: enLima('2026-11-09', '18:00'),
            motivo_reapertura: 'Faltaba contar un sobre',
          },
        ),
      ).resolves.toBe(1);
      await cerrarCajaDePrueba(e.A.id, caja.id, e.adminA.id, {
        cerradoEn: enLima('2026-11-09', '19:00'),
        tardio: true,
      });

      const respuesta = await ctx.http.get(rutaCaja(caja.id), cookiesDeCaja(e).admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const cierres = cajaDe(respuesta).cierres;
      expect(cierres.map((cierre) => cierre.numero)).toEqual([1, 2]);
      expect(cierres[0]?.reapertura).toMatchObject({
        reabiertaPor: { id: e.adminA.id },
        motivo: 'Faltaba contar un sobre',
      });
      expect(cierres[1]?.reapertura).toBeNull();
    });
  });
});
