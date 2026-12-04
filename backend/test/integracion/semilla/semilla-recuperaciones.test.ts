import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias, leerAuditoriaDeAcademia } from '../../utilidades/datos';

// Spec 017b, criterio 38 (prueba no protegida): la semilla deja en `delfines` una recuperación en el cierre de ejemplo del 18/01/2027: la clase Intermedio del lunes de las 19:00 se recupera el sábado
// 23/01/2027 de 10:00 a 11:00, asignada por la administradora de ejemplo y sin auditoría; repetir la semilla no la duplica ni pisa lo cambiado; `tiburones` queda sin recuperaciones.

const TIMEOUT = 120_000;

let almacen: string;
const variables = () => ({
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
  ALMACEN_DIRECTORIO: almacen,
});

interface FilaRecuperacion {
  id: string;
  cierre_fecha: string;
  clase_nivel: string;
  clase_dia: number;
  clase_hora: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  asignada_por_dni: string;
  entrenador_dni: string;
}

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

async function leerRecuperaciones(academiaId: string): Promise<FilaRecuperacion[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT r.id::text AS id, to_char(z.fecha, 'YYYY-MM-DD') AS cierre_fecha, c.nivel::text AS clase_nivel, c.dia_semana::int AS clase_dia,
            to_char(c.hora_inicio, 'HH24:MI') AS clase_hora, to_char(r.fecha, 'YYYY-MM-DD') AS fecha, to_char(r.hora_inicio, 'HH24:MI') AS hora_inicio,
            to_char(r.hora_fin, 'HH24:MI') AS hora_fin, u.dni AS asignada_por_dni, e.dni AS entrenador_dni
       FROM recuperaciones_cierre r
       JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
       JOIN clases c ON c.academia_id = r.academia_id AND c.id = r.clase_id
       JOIN usuarios u ON u.academia_id = r.academia_id AND u.id = r.asignada_por
       JOIN usuarios e ON e.academia_id = c.academia_id AND e.id = c.entrenador_id
      WHERE r.academia_id = $1::uuid ORDER BY r.fecha, r.id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaRecuperacion[];
}

describe('semilla: recuperación de ejemplo (criterio 38)', () => {
  beforeAll(() => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
  });
  afterAll(() => {
    fs.rmSync(almacen, { recursive: true, force: true });
  });
  beforeEach(limpiarBase);

  it(
    'delfines queda con la recuperación del Intermedio del lunes de las 19:00 el 23/01/2027 a las 10:00, de la administradora y sin auditoría; tiburones sin recuperaciones',
    async () => {
      const resultado = ejecutarComando('db:semilla', variables());

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      expect(await leerRecuperaciones(delfinesId)).toEqual([
        expect.objectContaining({
          cierre_fecha: '2027-01-18',
          clase_nivel: 'INTERMEDIO',
          clase_dia: 1,
          clase_hora: '19:00',
          fecha: '2027-01-23',
          hora_inicio: '10:00',
          hora_fin: '11:00',
          asignada_por_dni: '10000001',
          entrenador_dni: '10000003',
        }),
      ]);
      for (const accion of ['RECUPERACION_ASIGNADA', 'RECUPERACION_CAMBIADA']) {
        expect(await leerAuditoriaDeAcademia(delfinesId, accion)).toEqual([]);
      }
      expect(await leerRecuperaciones(await idDe('tiburones'))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no la duplica ni pisa una recuperación cambiada',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const [recuperacion] = await leerRecuperaciones(delfinesId);
      await ejecutarComo(
        'propietario',
        `UPDATE recuperaciones_cierre SET fecha = DATE '2027-01-22', hora_inicio = TIME '08:00', hora_fin = TIME '09:00', actualizado_en = actualizado_en + INTERVAL '1 hour'
          WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [delfinesId, recuperacion?.id],
        { academiaId: delfinesId },
      );

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await leerRecuperaciones(delfinesId)).toEqual([
        expect.objectContaining({ id: recuperacion?.id, fecha: '2027-01-22', hora_inicio: '08:00' }),
      ]);
    },
    TIMEOUT,
  );
});
