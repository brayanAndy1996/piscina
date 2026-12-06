// spec: 018-clases-recuperables (pruebas protegidas)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { exigirTablaDeAgendadas } from '../../utilidades/escenario-agenda';

// Criterio 40 (prueba obligatoria, 018b), la semilla: `delfines` queda con una recuperación agendada `AGENDADA` de la habilitación `VIGENTE` de la 018a (la de la alumna `20000004`), en una clase activa de su nivel, en un día de hoy en adelante de Lima y no posterior a la fecha límite, sin auditoría; repetir la semilla no la duplica ni pisa lo editado (por ejemplo, cancelada); `tiburones` queda sin agendadas.
// Lecturas estrictas elegidas: (1) «como en el criterio 16» es lo mismo que prueba `semilla-recuperables.test.ts` para la habilitación: la alumna es `20000004`, la autoriza la administradora `10000001`, y sin auditoría de `RECUPERACION_AGENDADA` ni de su cancelación; (2) la fecha de la agendada es la de hoy en Lima o posterior (la semilla corre cualquier día) y cae en el día de la semana de su clase; (3) la agendada la hizo un usuario de `delfines` (no se exige cuál); (4) la semilla no inventa el nivel: la clase es del nivel de la alumna.

const TIMEOUT = 120_000;

let almacen: string;
const variables = () => ({
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
  ALMACEN_DIRECTORIO: almacen,
});

interface FilaAgendada {
  id: string;
  alumno_dni: string;
  estado: string;
  asistencia_id: string | null;
  habilitacion_estado: string;
  clase_activa: boolean;
  clase_nivel: string;
  alumno_nivel: string;
  dia_semana_coincide: boolean;
  desde_hoy: boolean;
  dentro_del_limite: boolean;
  agendada_por_de_la_academia: boolean;
}

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

async function leerAgendadas(academiaId: string): Promise<FilaAgendada[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT r.id::text AS id, a.dni AS alumno_dni, r.estado::text AS estado, r.asistencia_id::text AS asistencia_id, h.estado::text AS habilitacion_estado,
            c.activo AS clase_activa, c.nivel::text AS clase_nivel, a.nivel::text AS alumno_nivel,
            (EXTRACT(ISODOW FROM r.fecha)::int = c.dia_semana) AS dia_semana_coincide,
            (r.fecha >= (now() AT TIME ZONE 'America/Lima')::date) AS desde_hoy,
            (r.fecha <= h.fecha_limite) AS dentro_del_limite,
            EXISTS (SELECT 1 FROM usuarios u WHERE u.academia_id = r.academia_id AND u.id = r.agendada_por) AS agendada_por_de_la_academia
       FROM recuperaciones_agendadas r
       JOIN alumnos a ON a.academia_id = r.academia_id AND a.id = r.alumno_id
       JOIN clases c ON c.academia_id = r.academia_id AND c.id = r.clase_id
       JOIN clases_recuperables h ON h.academia_id = r.academia_id AND h.id = r.clase_recuperable_id
      WHERE r.academia_id = $1::uuid ORDER BY r.id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaAgendada[];
}

describe('semilla: recuperación agendada de ejemplo (criterio 40)', () => {
  beforeAll(() => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
  });
  afterAll(() => {
    fs.rmSync(almacen, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await limpiarBase();
    await exigirTablaDeAgendadas();
  });

  it(
    'delfines queda con una agendada AGENDADA de la habilitación de la alumna 20000004, en una clase activa de su nivel, desde hoy y dentro de la fecha límite, sin auditoría; tiburones sin agendadas',
    async () => {
      const resultado = ejecutarComando('db:semilla', variables());

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      expect(await leerAgendadas(delfinesId)).toEqual([
        expect.objectContaining({
          alumno_dni: '20000004',
          estado: 'AGENDADA',
          asistencia_id: null,
          habilitacion_estado: 'VIGENTE',
          clase_activa: true,
          dia_semana_coincide: true,
          desde_hoy: true,
          dentro_del_limite: true,
          agendada_por_de_la_academia: true,
        }),
      ]);
      const [agendada] = await leerAgendadas(delfinesId);
      expect(agendada?.clase_nivel).toBe(agendada?.alumno_nivel);
      for (const accion of ['RECUPERACION_AGENDADA', 'RECUPERACION_AGENDADA_CANCELADA']) {
        expect(await leerAuditoriaDeAcademia(delfinesId, accion)).toEqual([]);
      }
      expect(await leerAgendadas(await idDe('tiburones'))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no la duplica ni pisa una agendada cancelada',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const [agendada] = await leerAgendadas(delfinesId);
      await ejecutarComo(
        'propietario',
        `UPDATE recuperaciones_agendadas SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = agendada_por, cancelada_en = agendada_en + INTERVAL '1 hour',
                                             motivo_cancelacion = 'Se canceló en la prueba', actualizado_en = agendada_en + INTERVAL '1 hour'
          WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [delfinesId, agendada?.id],
        { academiaId: delfinesId },
      );

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await leerAgendadas(delfinesId)).toEqual([
        expect.objectContaining({ id: agendada?.id, estado: 'CANCELADA' }),
      ]);
    },
    TIMEOUT,
  );
});
