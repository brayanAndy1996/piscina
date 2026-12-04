import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias, leerAuditoriaDeAcademia } from '../../utilidades/datos';

// Spec 017, criterio 21 (prueba no protegida): la semilla deja en `delfines` un cierre `FERIADO` de todo el día el lunes 18/01/2027 (una fecha futura fija con clases de la semilla), vigente,
// registrado por la administradora de ejemplo y sin auditoría; repetirla no lo duplica ni pisa lo editado (por ejemplo, anulado); `tiburones` queda sin cierres.

const TIMEOUT = 120_000;

let almacen: string;
const variables = () => ({
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
  ALMACEN_DIRECTORIO: almacen,
});

interface FilaCierre {
  id: string;
  fecha: string;
  todo_el_dia: boolean;
  hora_inicio: string | null;
  hora_fin: string | null;
  motivo: string;
  detalle: string | null;
  estado: string;
  registrado_por_dni: string;
  motivo_anulacion: string | null;
}

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

async function leerCierres(academiaId: string): Promise<FilaCierre[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT c.id::text AS id, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.todo_el_dia, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
            to_char(c.hora_fin, 'HH24:MI') AS hora_fin, c.motivo::text AS motivo, c.detalle, c.estado::text AS estado, u.dni AS registrado_por_dni,
            c.motivo_anulacion
       FROM cierres c JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.registrado_por
      WHERE c.academia_id = $1::uuid ORDER BY c.fecha, c.id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaCierre[];
}

describe('semilla: cierres de ejemplo (criterio 21)', () => {
  beforeAll(() => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
  });
  afterAll(() => {
    fs.rmSync(almacen, { recursive: true, force: true });
  });
  beforeEach(limpiarBase);

  it(
    'delfines queda con un cierre FERIADO de todo el día el 18/01/2027, vigente, de la administradora y sin auditoría; tiburones sin cierres',
    async () => {
      const resultado = ejecutarComando('db:semilla', variables());

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      expect(await leerCierres(delfinesId)).toEqual([
        expect.objectContaining({
          fecha: '2027-01-18',
          todo_el_dia: true,
          hora_inicio: null,
          hora_fin: null,
          motivo: 'FERIADO',
          estado: 'VIGENTE',
          registrado_por_dni: '10000001',
          motivo_anulacion: null,
        }),
      ]);
      for (const accion of ['CIERRE_REGISTRADO', 'CIERRE_ANULADO']) {
        expect(await leerAuditoriaDeAcademia(delfinesId, accion)).toEqual([]);
      }
      expect(await leerCierres(await idDe('tiburones'))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla con el cierre vigente no falla ni lo duplica',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await leerCierres(await idDe('delfines'))).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    'el cierre cae en un día con clases de la semilla (lunes) y repetir la semilla no lo duplica ni pisa uno anulado',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT count(*)::int AS n FROM clases WHERE academia_id = $1::uuid AND activo AND dia_semana = EXTRACT(ISODOW FROM DATE '2027-01-18')::int`,
        [delfinesId],
        { academiaId: delfinesId },
      );
      expect((rows[0] as { n: number }).n).toBeGreaterThan(0);
      const [cierre] = await leerCierres(delfinesId);
      await ejecutarComo(
        'propietario',
        `UPDATE cierres SET estado = 'ANULADO'::estado_cierre, anulado_por = registrado_por, anulado_en = registrado_en + INTERVAL '1 hour',
                            motivo_anulacion = 'Se anuló en la prueba', actualizado_en = registrado_en + INTERVAL '1 hour'
          WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [delfinesId, cierre?.id],
        { academiaId: delfinesId },
      );

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await leerCierres(delfinesId)).toEqual([
        expect.objectContaining({ id: cierre?.id, estado: 'ANULADO', motivo_anulacion: 'Se anuló en la prueba' }),
      ]);
    },
    TIMEOUT,
  );
});
