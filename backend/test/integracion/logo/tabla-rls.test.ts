// spec: 022-logo-academia (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  actualizarFilaDeLogo,
  filaDeLogoValida,
  filaDeLogoVacia,
  insertarFilaDeLogo,
  leerFilaLogo,
} from '../../utilidades/escenario-logo';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 1 (crítico, D-23, D-29), la RLS en ejecución, como `aquagestion_app` y con filas de A (con logo) y de B (sin logo): en contexto de A, `SELECT` devuelve solo la fila de A; en el de B, solo la de B; en contexto de plataforma, sin contexto o con la
// academia vacía no devuelve filas (D-29); pedir la fila de B desde A (por su `academia_id`) no devuelve nada; un `INSERT` con la `academia_id` de otra academia (o sin su contexto) falla con 42501; un `UPDATE` de la fila de B desde A (o desde
// plataforma, o sin contexto) afecta 0 filas; mover la fila a otra academia falla con 42501; `DELETE` y `TRUNCATE` fallan con 42501 (la app no tiene ese privilegio). Las filas se leen como dueño filtrando por `academia_id`.

describe('criterio 1: RLS de logos_academia', () => {
  let e: Escenario;
  let C: AcademiaDePrueba;

  beforeEach(async () => {
    e = await crearEscenario();
    C = await crearAcademiaDePrueba({ nombreCorto: 'academia-c', nombre: 'Academia C' });
    await insertarFilaDeLogo('propietario', filaDeLogoValida(e.A.id, { actualizado_por: e.adminA.id }));
    await insertarFilaDeLogo('propietario', filaDeLogoVacia(e.B.id));
  });

  const idsDe = async (contexto: { academiaId?: string; plataforma?: boolean | string }) => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id::text AS id FROM logos_academia ORDER BY 1',
      [],
      contexto,
    );
    return (rows as { id: string }[]).map((fila) => fila.id);
  };

  describe('SELECT', () => {
    it('criterio 1: en contexto de A devuelve solo la fila de A; en el de B, solo la de B', async () => {
      expect(await idsDe({ academiaId: e.A.id })).toEqual([e.A.id]);
      expect(await idsDe({ academiaId: e.B.id })).toEqual([e.B.id]);
    });

    it('criterio 1: en contexto de plataforma, sin contexto o con la academia vacía devuelve 0 filas (el Superadmin no ve el logo, D-29)', async () => {
      expect(await idsDe({ plataforma: true })).toEqual([]);
      expect(await idsDe({})).toEqual([]);
      expect(await idsDe({ academiaId: '' })).toEqual([]);
    });

    it('criterio 1: en contexto de plataforma y de A a la vez solo se ve la de A (la marca de plataforma no abre nada)', async () => {
      expect(await idsDe({ plataforma: true, academiaId: e.A.id })).toEqual([e.A.id]);
    });

    it('criterio 1: en contexto de A, pedir la fila de B por su academia_id no devuelve nada', async () => {
      const { rows } = await ejecutarComo(
        'app',
        'SELECT academia_id FROM logos_academia WHERE academia_id = $1::uuid',
        [e.B.id],
        { academiaId: e.A.id },
      );

      expect(rows).toEqual([]);
    });
  });

  describe('INSERT', () => {
    it('criterio 1: un INSERT con la academia_id de otra academia en contexto de A falla con 42501 y la otra academia no recibe nada', async () => {
      await expect(insertarFilaDeLogo('app', filaDeLogoValida(C.id), { academiaId: e.A.id })).rejects.toMatchObject({
        code: '42501',
      });

      expect(await leerFilaLogo(C.id)).toBeUndefined();
    });

    it('criterio 1: en contexto de plataforma o sin contexto, un INSERT falla con 42501', async () => {
      for (const contexto of [{ plataforma: true }, {}] as const) {
        await expect(
          insertarFilaDeLogo('app', filaDeLogoValida(C.id), contexto),
          JSON.stringify(contexto),
        ).rejects.toMatchObject({
          code: '42501',
        });
      }
      expect(await leerFilaLogo(C.id)).toBeUndefined();
    });

    it('criterio 1: un INSERT de la propia academia en su contexto sí se acepta (control)', async () => {
      await insertarFilaDeLogo('app', filaDeLogoValida(C.id));

      expect((await leerFilaLogo(C.id))?.academia_id).toBe(C.id);
    });
  });

  describe('UPDATE', () => {
    it('criterio 1: desde el contexto de A, quitar el logo de B afecta 0 filas y la fila de B sigue igual', async () => {
      const antes = JSON.stringify(await leerFilaLogo(e.B.id));

      const afectadas = await actualizarFilaDeLogo(
        'app',
        e.B.id,
        { clave: null, version: null, ancho: null, alto: null, bytes: null },
        { academiaId: e.A.id },
      );

      expect(afectadas).toBe(0);
      expect(JSON.stringify(await leerFilaLogo(e.B.id))).toBe(antes);
    });

    it('criterio 1: desde el contexto de A, cambiar la fila de A (que sí tiene logo) a una sin logo afecta 1 fila', async () => {
      const afectadas = await actualizarFilaDeLogo('app', e.A.id, {
        clave: null,
        version: null,
        ancho: null,
        alto: null,
        bytes: null,
      });

      expect(afectadas).toBe(1);
      expect((await leerFilaLogo(e.A.id))?.clave).toBeNull();
    });

    it('criterio 1: en contexto de plataforma o sin contexto, un UPDATE de la fila de A afecta 0 filas', async () => {
      const antes = JSON.stringify(await leerFilaLogo(e.A.id));

      for (const contexto of [{ plataforma: true }, {}] as const) {
        const afectadas = await actualizarFilaDeLogo(
          'app',
          e.A.id,
          { clave: null, version: null, ancho: null, alto: null, bytes: null },
          contexto,
        );
        expect(afectadas, JSON.stringify(contexto)).toBe(0);
      }
      expect(JSON.stringify(await leerFilaLogo(e.A.id))).toBe(antes);
    });

    it('criterio 1: mover la fila de A a la academia B desde el contexto de A falla con 42501 (WITH CHECK)', async () => {
      await expect(actualizarFilaDeLogo('app', e.A.id, { academia_id: e.B.id })).rejects.toMatchObject({
        code: '42501',
      });
    });
  });

  describe('DELETE y TRUNCATE', () => {
    it('criterio 1: la app no puede borrar una fila ni vaciar la tabla (sin privilegio): 42501, y las filas siguen', async () => {
      for (const sql of ['DELETE FROM logos_academia WHERE academia_id = $1::uuid', 'DELETE FROM logos_academia']) {
        await expect(
          ejecutarComo('app', sql, sql.includes('$1') ? [e.A.id] : [], { academiaId: e.A.id }),
          sql,
        ).rejects.toMatchObject({ code: '42501' });
      }
      await expect(ejecutarComo('app', 'TRUNCATE logos_academia', [], { academiaId: e.A.id })).rejects.toMatchObject({
        code: '42501',
      });

      expect((await leerFilaLogo(e.A.id))?.clave).not.toBeNull();
      expect(await leerFilaLogo(e.B.id)).toBeDefined();
    });
  });
});
