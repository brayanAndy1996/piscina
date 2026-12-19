// spec: 030-caja-por-turnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  type CajaDePrueba,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  type EscenarioCaja,
  filaEgresoValida,
  filaIngresoValida,
  insertarFilaCaja,
  leerMovimientos,
} from '../../utilidades/caja';
import { crearCajaCerradaDePrueba, filaAjusteValida } from '../../utilidades/caja-turnos';

// Criterio 3 (crítico, D-39 punto 3): la función `movimientos_caja_solo_caja_abierta()` lee la caja con FOR SHARE y, si la ve:
//   a) si no está ABIERTA, rechaza con 23514 y `movimientos_caja_solo_caja_abierta`;
//   b) si está abierta y `registrado_por` es distinto de su `abierta_por`, rechaza con 23514 y `movimientos_caja_de_quien_abrio`;
//   c) si `concepto = 'AJUSTE'`, la caja `caja_corregida_id` tiene que verse y estar CERRADA; si no, 23514 y `movimientos_caja_ajuste_de_caja_cerrada`.
// Si no ve la caja, deja pasar la fila y deciden la llave (23503) o la RLS (42501). Pruebas como app y como dueño.

const ROLES: readonly RolPruebas[] = ['app', 'propietario'];
const SOLO_ABIERTA = 'movimientos_caja_solo_caja_abierta';
const DE_QUIEN_ABRIO = 'movimientos_caja_de_quien_abrio';
const DE_CAJA_CERRADA = 'movimientos_caja_ajuste_de_caja_cerrada';

describe('criterio 3: cada movimiento entra a la caja de quien lo registra, también en la base', () => {
  let e: EscenarioCaja;
  let cajaS1: CajaDePrueba;
  let cajaAdmin: CajaDePrueba;
  let alumnoId: string;

  beforeEach(async () => {
    e = await crearEscenarioDeCaja();
    alumnoId = (await crearAlumnoDeCaja(e.A.id)).id;
    cajaS1 = await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    cajaAdmin = await crearCajaDePrueba(e.A.id, e.adminA.id);
  });

  describe.each(ROLES)('b) el movimiento es de quien abrió la caja, como %s', (rol) => {
    const insertar = (fila: Record<string, unknown>) => insertarFilaCaja(rol, 'movimientos_caja', e.A.id, fila);

    it('criterio 3 b: un ingreso registrado por otra persona en la caja abierta de S1 falla con 23514 y movimientos_caja_de_quien_abrio', async () => {
      for (const otra of [e.secretariaA2.id, e.adminA.id]) {
        await expect(insertar(filaIngresoValida(cajaS1.id, otra, alumnoId, 1))).rejects.toMatchObject({
          code: '23514',
          constraint: DE_QUIEN_ABRIO,
        });
      }
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
    });

    it('criterio 3 b: un egreso registrado por otra persona en la caja abierta de S1 falla con 23514 y movimientos_caja_de_quien_abrio', async () => {
      await expect(insertar(filaEgresoValida(cajaS1.id, e.adminA.id, 1))).rejects.toMatchObject({
        code: '23514',
        constraint: DE_QUIEN_ABRIO,
      });
      await expect(insertar(filaEgresoValida(cajaAdmin.id, e.secretariaA.id, 1))).rejects.toMatchObject({
        code: '23514',
        constraint: DE_QUIEN_ABRIO,
      });
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
    });

    it('criterio 3 b: cada persona registra en la caja que abrió (control): S1 en la suya y el administrador en la suya', async () => {
      await expect(insertar(filaIngresoValida(cajaS1.id, e.secretariaA.id, alumnoId, 1))).resolves.toBeDefined();
      await expect(insertar(filaEgresoValida(cajaS1.id, e.secretariaA.id, 2))).resolves.toBeDefined();
      await expect(insertar(filaEgresoValida(cajaAdmin.id, e.adminA.id, 1))).resolves.toBeDefined();
      expect(await leerMovimientos(e.A.id)).toHaveLength(3);
    });

    it('criterio 3 a y b: en una caja CERRADA gana la regla de la caja cerrada (movimientos_caja_solo_caja_abierta), sea quien sea quien registre', async () => {
      const cerrada = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA2.id, { fecha: '2026-11-10' });

      for (const quien of [e.secretariaA2.id, e.adminA.id]) {
        await expect(insertar(filaEgresoValida(cerrada.id, quien, 1))).rejects.toMatchObject({
          code: '23514',
          constraint: SOLO_ABIERTA,
        });
      }
    });

    it('criterio 3: si la caja no se ve (otra academia) o no existe, el trigger deja pasar la fila y decide la llave compuesta (23503)', async () => {
      const deB = await crearCajaDePrueba(e.B.id, e.secretariaB.id);

      await expect(insertar(filaEgresoValida(deB.id, e.secretariaB.id, 1))).rejects.toMatchObject({ code: '23503' });
      await expect(insertar(filaEgresoValida(randomUUID(), e.secretariaA.id, 1))).rejects.toMatchObject({
        code: '23503',
      });
    });
  });

  describe.each(ROLES)('c) el ajuste corrige una caja cerrada, como %s', (rol) => {
    const insertar = (fila: Record<string, unknown>) => insertarFilaCaja(rol, 'movimientos_caja', e.A.id, fila);

    it('criterio 3 c: un ajuste de la caja abierta del administrador que corrige una caja CERRADA se acepta (de cualquier persona), ingreso y egreso', async () => {
      const cerradaDeS1 = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA2.id, { fecha: '2026-11-10' });

      await expect(insertar(filaAjusteValida(cajaAdmin.id, e.adminA.id, cerradaDeS1.id, 1))).resolves.toBeDefined();
      await expect(
        insertar(filaAjusteValida(cajaAdmin.id, e.adminA.id, cerradaDeS1.id, 2, { tipo: 'EGRESO', monto: '5.50' })),
      ).resolves.toBeDefined();
      expect(await leerMovimientos(e.A.id)).toHaveLength(2);
    });

    it('criterio 3 c: un ajuste que corrige una caja ABIERTA falla con 23514 y movimientos_caja_ajuste_de_caja_cerrada', async () => {
      await expect(insertar(filaAjusteValida(cajaAdmin.id, e.adminA.id, cajaS1.id, 1))).rejects.toMatchObject({
        code: '23514',
        constraint: DE_CAJA_CERRADA,
      });
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
    });

    it('criterio 3 c: un ajuste que corrige una caja que no existe o es de B falla con 23503 (la llave compuesta decide)', async () => {
      const cerradaDeB = await crearCajaCerradaDePrueba(e.B.id, e.secretariaB.id, { fecha: '2026-11-10' });

      await expect(insertar(filaAjusteValida(cajaAdmin.id, e.adminA.id, cerradaDeB.id, 1))).rejects.toMatchObject({
        code: '23503',
      });
      await expect(insertar(filaAjusteValida(cajaAdmin.id, e.adminA.id, randomUUID(), 1))).rejects.toMatchObject({
        code: '23503',
      });
      expect(await leerMovimientos(e.A.id)).toHaveLength(0);
    });

    it('criterio 3 a y b: el ajuste también entra solo a la caja abierta de quien lo registra', async () => {
      const cerrada = await crearCajaCerradaDePrueba(e.A.id, e.secretariaA2.id, { fecha: '2026-11-10' });
      const otraCerrada = await crearCajaCerradaDePrueba(e.A.id, e.adminA2.id, { fecha: '2026-11-09' });

      // en la caja de S1 (abierta), registrado por el administrador
      await expect(insertar(filaAjusteValida(cajaS1.id, e.adminA.id, cerrada.id, 1))).rejects.toMatchObject({
        code: '23514',
        constraint: DE_QUIEN_ABRIO,
      });
      // en una caja cerrada
      await expect(insertar(filaAjusteValida(otraCerrada.id, e.adminA2.id, cerrada.id, 1))).rejects.toMatchObject({
        code: '23514',
        constraint: SOLO_ABIERTA,
      });
    });
  });

  describe('la función del trigger', () => {
    it('criterio 3: sigue siendo SECURITY INVOKER, con el mismo nombre, y no fija más valor propio que search_path', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT p.prosecdef AS definer, p.proconfig AS config, n.nspname AS esquema, p.prosrc AS fuente
           FROM pg_catalog.pg_trigger t
           JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
          WHERE t.tgrelid = 'public.movimientos_caja'::regclass AND NOT t.tgisinternal AND t.tgname = $1`,
        [SOLO_ABIERTA],
      );

      expect(rows).toHaveLength(1);
      const fila = rows[0] as { definer: boolean; config: string[] | null; esquema: string; fuente: string };
      expect(fila.definer).toBe(false);
      expect(fila.esquema).toBe('public');
      for (const valor of fila.config ?? []) expect(valor).toMatch(/^search_path=/);
      expect(fila.fuente, 'la función conoce las dos reglas nuevas').toContain(DE_QUIEN_ABRIO);
      expect(fila.fuente).toContain(DE_CAJA_CERRADA);
    });
  });
});
