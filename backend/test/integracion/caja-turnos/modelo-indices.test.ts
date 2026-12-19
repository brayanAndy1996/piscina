// spec: 030-caja-por-turnos (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AYER,
  type Columnas,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  type EscenarioCaja,
  filaCajaValida,
  HOY,
  insertarFilaCaja,
  leerCajas,
} from '../../utilidades/caja';
import { actualizarFilasCaja } from '../../utilidades/caja';

// Criterio 2 (crítico, D-39 puntos 1 y 2): con `INSERT` o `UPDATE` directos, como app y como dueño:
//   - dos cajas ABIERTA de A con distinto `abierta_por` se aceptan; una segunda ABIERTA del mismo usuario falla con 23505 y la restricción
//     `cajas_una_abierta_por_usuario`;
//   - dos cajas de A con la misma `fecha` se aceptan (del mismo usuario o de otro);
//   - en B, los mismos valores se aceptan.
// Criterio 1 (parte de los índices): ya no existen `cajas_una_abierta_por_academia` ni `cajas_academia_id_fecha_key`.

const ROLES: readonly RolPruebas[] = ['app', 'propietario'];

describe('criterio 2: una caja abierta por persona, no por academia ni por día', () => {
  let e: EscenarioCaja;

  beforeEach(async () => {
    e = await crearEscenarioDeCaja();
  });

  describe.each(ROLES)('INSERT, como %s', (rol) => {
    it('criterio 2: dos cajas ABIERTA de A con distinto abierta_por se aceptan, también con la misma fecha', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id);

      await expect(insertarFilaCaja(rol, 'cajas', e.A.id, filaCajaValida(e.secretariaA2.id))).resolves.toBeDefined();
      await expect(insertarFilaCaja(rol, 'cajas', e.A.id, filaCajaValida(e.adminA.id))).resolves.toBeDefined();

      const filas = await leerCajas(e.A.id);
      expect(filas.filter((caja) => caja.estado === 'ABIERTA')).toHaveLength(3);
      expect(new Set(filas.map((caja) => caja.fecha))).toEqual(new Set([HOY]));
    });

    it('criterio 2: una segunda caja ABIERTA del mismo usuario falla con 23505 (cajas_una_abierta_por_usuario), de la misma fecha o de otra', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id);

      for (const fecha of [HOY, AYER]) {
        await expect(
          insertarFilaCaja(rol, 'cajas', e.A.id, filaCajaValida(e.secretariaA.id, { fecha })),
        ).rejects.toMatchObject({ code: '23505', constraint: 'cajas_una_abierta_por_usuario' });
      }
      expect(await leerCajas(e.A.id)).toHaveLength(1);
    });

    it('criterio 2: el mismo usuario puede tener otra caja el mismo día si la anterior está cerrada (una después de otra)', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id, { estado: 'CERRADA' });

      await expect(insertarFilaCaja(rol, 'cajas', e.A.id, filaCajaValida(e.secretariaA.id))).resolves.toBeDefined();
      await expect(
        insertarFilaCaja(rol, 'cajas', e.A.id, filaCajaValida(e.secretariaA.id, { estado: 'CERRADA' })),
      ).resolves.toBeDefined();

      const filas = await leerCajas(e.A.id);
      expect(filas).toHaveLength(3);
      expect(filas.every((caja) => caja.fecha === HOY)).toBe(true);
      expect(filas.filter((caja) => caja.estado === 'ABIERTA')).toHaveLength(1);
    });

    it('criterio 2: dos cajas CERRADA de la misma fecha, del mismo usuario o de otro, se aceptan', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id, { fecha: AYER, estado: 'CERRADA' });

      await expect(
        insertarFilaCaja(rol, 'cajas', e.A.id, filaCajaValida(e.secretariaA.id, { fecha: AYER, estado: 'CERRADA' })),
      ).resolves.toBeDefined();
      await expect(
        insertarFilaCaja(rol, 'cajas', e.A.id, filaCajaValida(e.adminA.id, { fecha: AYER, estado: 'CERRADA' })),
      ).resolves.toBeDefined();
      expect(await leerCajas(e.A.id)).toHaveLength(3);
    });

    it('criterio 2: la misma clave_idempotencia en dos cajas de la academia sigue fallando con 23505', async () => {
      const primera = await crearCajaDePrueba(e.A.id, e.secretariaA.id);

      await expect(
        insertarFilaCaja(
          rol,
          'cajas',
          e.A.id,
          filaCajaValida(e.adminA.id, { clave_idempotencia: primera.claveIdempotencia }),
        ),
      ).rejects.toMatchObject({ code: '23505' });
    });

    it('criterio 2: en B se aceptan los mismos valores (otra caja abierta de otra persona, la misma fecha) aunque A tenga las suyas; la regla por persona también vale en B', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      await crearCajaDePrueba(e.B.id, e.secretariaB.id);

      await expect(insertarFilaCaja(rol, 'cajas', e.B.id, filaCajaValida(e.adminB.id))).resolves.toBeDefined();
      await expect(insertarFilaCaja(rol, 'cajas', e.B.id, filaCajaValida(e.secretariaB.id))).rejects.toMatchObject({
        code: '23505',
        constraint: 'cajas_una_abierta_por_usuario',
      });
      expect((await leerCajas(e.B.id)).filter((caja) => caja.estado === 'ABIERTA')).toHaveLength(2);
      expect((await leerCajas(e.A.id)).filter((caja) => caja.estado === 'ABIERTA')).toHaveLength(1);
    });
  });

  describe('UPDATE', () => {
    it('criterio 2: cambiar, como dueño, el abierta_por de una caja ABIERTA al de otra persona que ya tiene su caja abierta falla con 23505 (cajas_una_abierta_por_usuario)', async () => {
      await crearCajaDePrueba(e.A.id, e.secretariaA.id);
      const deLaOtra = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);

      const cambios: Columnas = { abierta_por: e.secretariaA.id };
      await expect(
        actualizarFilasCaja('propietario', 'cajas', e.A.id, { id: deLaOtra.id }, cambios),
      ).rejects.toMatchObject({ code: '23505', constraint: 'cajas_una_abierta_por_usuario' });
    });
  });

  describe('en el catálogo (criterio 1)', () => {
    it('criterio 1: existen cajas_una_abierta_por_usuario (único parcial sobre academia_id y abierta_por, solo ABIERTA) y cajas_academia_id_fecha_idx (no único)', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT i.indexname AS nombre, i.indexdef AS definicion
           FROM pg_catalog.pg_indexes i
          WHERE i.schemaname = 'public' AND i.tablename = 'cajas'
          ORDER BY i.indexname`,
      );
      const por = new Map(
        (rows as { nombre: string; definicion: string }[]).map((fila) => [fila.nombre, fila.definicion]),
      );

      const unico = por.get('cajas_una_abierta_por_usuario');
      expect(unico, 'falta el índice cajas_una_abierta_por_usuario').toBeDefined();
      expect(unico).toMatch(/CREATE UNIQUE INDEX/);
      expect(unico).toMatch(/\(academia_id, abierta_por\)/);
      expect(unico).toMatch(/WHERE \(?estado = 'ABIERTA'/);

      const porFecha = por.get('cajas_academia_id_fecha_idx');
      expect(porFecha, 'falta el índice cajas_academia_id_fecha_idx').toBeDefined();
      expect(porFecha).not.toMatch(/UNIQUE/);
      expect(porFecha).toMatch(/\(academia_id, fecha\)/);

      expect(por.has('cajas_una_abierta_por_academia'), 'el índice de una abierta por academia ya no existe').toBe(
        false,
      );
      expect(por.has('cajas_academia_id_fecha_key'), 'la restricción de una caja por día ya no existe').toBe(false);
    });
  });
});
