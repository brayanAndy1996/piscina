import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cambiarDescuento, leerDescuentos } from '../../utilidades/escenario-descuentos';

// Spec 015, criterio 36 (prueba no protegida): la semilla deja en `delfines` dos códigos de ejemplo, `BIENVENIDA10` (10 %, todo 2026 y 2027, 100 usos, uno por alumno, todos
// los planes) y `VERANO20` (S/ 20, de enero a marzo de 2027, 50 usos, solo un plan de ejemplo), sin auditoría; repetirla no los duplica ni pisa lo editado; `tiburones` queda sin códigos.

const TIMEOUT = 120_000;

let almacen: string;
const variables = () => ({
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
  ALMACEN_DIRECTORIO: almacen,
});

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

describe('semilla: códigos de descuento de ejemplo (criterio 36)', () => {
  beforeAll(() => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
  });
  afterAll(() => {
    fs.rmSync(almacen, { recursive: true, force: true });
  });
  beforeEach(limpiarBase);

  it(
    'delfines queda con BIENVENIDA10 y VERANO20 con sus valores, creados por la administradora y sin auditoría; tiburones sin códigos',
    async () => {
      const resultado = ejecutarComando('db:semilla', variables());

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      const codigos = await leerDescuentos(delfinesId);
      expect(codigos.map((c) => c.codigo).sort()).toEqual(['BIENVENIDA10', 'VERANO20']);
      const bienvenida = codigos.find((c) => c.codigo === 'BIENVENIDA10');
      const verano = codigos.find((c) => c.codigo === 'VERANO20');
      expect(bienvenida).toMatchObject({
        tipo: 'PORCENTAJE',
        valor: '10.00',
        fecha_inicio: '2026-01-01',
        fecha_fin: '2027-12-31',
        usos_maximos: 100,
        usos_por_alumno: 1,
        plan_ids: null,
        activo: true,
      });
      expect(verano).toMatchObject({
        tipo: 'MONTO_FIJO',
        valor: '20.00',
        fecha_inicio: '2027-01-01',
        fecha_fin: '2027-03-31',
        usos_maximos: 50,
        usos_por_alumno: null,
        activo: true,
      });
      expect(verano?.plan_ids).toHaveLength(1);
      const planes = await ejecutarComo(
        'propietario',
        `SELECT id::text AS id, nombre FROM planes WHERE academia_id = $1::uuid`,
        [delfinesId],
        { academiaId: delfinesId },
      );
      expect(
        (planes.rows as { id: string; nombre: string }[]).find((p) => p.id === verano?.plan_ids?.[0])?.nombre,
      ).toBe('3 veces por semana');
      const administradora = await ejecutarComo(
        'propietario',
        `SELECT id::text AS id FROM usuarios WHERE academia_id = $1::uuid AND dni = '10000001'`,
        [delfinesId],
        { academiaId: delfinesId },
      );
      expect(bienvenida?.creado_por).toBe((administradora.rows[0] as { id: string }).id);
      expect(await leerAuditoriaDeAcademia(delfinesId, 'DESCUENTO_CREADO')).toEqual([]);
      expect(await leerDescuentos(await idDe('tiburones'))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no duplica los códigos ni pisa uno editado',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const [bienvenida] = (await leerDescuentos(delfinesId)).filter((c) => c.codigo === 'BIENVENIDA10');
      await cambiarDescuento(delfinesId, bienvenida?.id ?? '', { valor: '25', usos_maximos: 7, activo: false });

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      const codigos = await leerDescuentos(delfinesId);
      expect(codigos).toHaveLength(2);
      expect(codigos.find((c) => c.codigo === 'BIENVENIDA10')).toMatchObject({
        valor: '25.00',
        usos_maximos: 7,
        activo: false,
      });
    },
    TIMEOUT,
  );
});
