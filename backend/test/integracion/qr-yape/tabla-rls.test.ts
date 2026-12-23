// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  actualizarFilaDeQr,
  filaDeQrVacia,
  filaDeQrValida,
  insertarFilaDeQr,
  leerFilaQr,
} from '../../utilidades/escenario-qr-yape';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Criterio 6.1 (crítico, D-23, D-29), la RLS en ejecución como `aquagestion_app`, con filas de A (con QR) y de B (sin QR): cada academia ve y escribe solo la suya; en contexto de plataforma, sin contexto o con la academia vacía no se ve ni se escribe nada; la app no borra ni vacía.

const SIN_QR = { clave: null, version: null, ancho: null, alto: null, bytes: null, sha256: null };

describe('criterio 6.1: RLS de qrs_yape_academia', () => {
  let e: Escenario;
  let C: AcademiaDePrueba;

  beforeEach(async () => {
    e = await crearEscenario();
    C = await crearAcademiaDePrueba({ nombreCorto: 'academia-c', nombre: 'Academia C' });
    await insertarFilaDeQr('propietario', filaDeQrValida(e.A.id, { actualizado_por: e.adminA.id }));
    await insertarFilaDeQr('propietario', filaDeQrVacia(e.B.id));
  });

  const idsDe = async (contexto: { academiaId?: string; plataforma?: boolean }) => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT academia_id::text AS id FROM qrs_yape_academia ORDER BY 1',
      [],
      contexto,
    );
    return (rows as { id: string }[]).map((fila) => fila.id);
  };

  it('criterio 6.1: en el contexto de A se ve solo la fila de A; en el de B, solo la de B', async () => {
    expect(await idsDe({ academiaId: e.A.id })).toEqual([e.A.id]);
    expect(await idsDe({ academiaId: e.B.id })).toEqual([e.B.id]);
  });

  it('criterio 6.1: en contexto de plataforma, sin contexto o con la academia vacía no se ve ninguna fila', async () => {
    expect(await idsDe({ plataforma: true })).toEqual([]);
    expect(await idsDe({})).toEqual([]);
    expect(await idsDe({ academiaId: '' })).toEqual([]);
  });

  it('criterio 6.1: un INSERT para otra academia, desde plataforma o sin contexto falla con 42501', async () => {
    for (const contexto of [{ academiaId: e.A.id }, { plataforma: true }, {}] as const) {
      await expect(
        insertarFilaDeQr('app', filaDeQrValida(C.id), contexto),
        JSON.stringify(contexto),
      ).rejects.toMatchObject({ code: '42501' });
    }
    expect(await leerFilaQr(C.id)).toBeUndefined();
  });

  it('criterio 6.1: un INSERT de la propia academia en su contexto sí se acepta', async () => {
    await insertarFilaDeQr('app', filaDeQrValida(C.id));

    expect((await leerFilaQr(C.id))?.academia_id).toBe(C.id);
  });

  it('criterio 6.1: un UPDATE de la fila de A desde B, desde plataforma o sin contexto afecta 0 filas', async () => {
    const antes = JSON.stringify(await leerFilaQr(e.A.id));

    for (const contexto of [{ academiaId: e.B.id }, { plataforma: true }, {}] as const) {
      expect(await actualizarFilaDeQr('app', e.A.id, SIN_QR, contexto), JSON.stringify(contexto)).toBe(0);
    }

    expect(JSON.stringify(await leerFilaQr(e.A.id))).toBe(antes);
  });

  it('criterio 6.1: la propia academia sí actualiza su fila', async () => {
    expect(await actualizarFilaDeQr('app', e.A.id, SIN_QR)).toBe(1);
    expect((await leerFilaQr(e.A.id))?.clave).toBeNull();
  });

  it('criterio 6.1: mover la fila de A a la academia B desde el contexto de A falla con 42501', async () => {
    await expect(actualizarFilaDeQr('app', e.A.id, { academia_id: e.B.id })).rejects.toMatchObject({ code: '42501' });
  });

  it('criterio 6.1: la app no borra ni vacía la tabla (42501)', async () => {
    for (const sql of ['DELETE FROM qrs_yape_academia', 'TRUNCATE qrs_yape_academia']) {
      await expect(ejecutarComo('app', sql, [], { academiaId: e.A.id }), sql).rejects.toMatchObject({
        code: '42501',
      });
    }
    expect((await leerFilaQr(e.A.id))?.clave).not.toBeNull();
  });
});
