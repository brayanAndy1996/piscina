import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias, leerAuditoriaDeAcademia } from '../../utilidades/datos';

// Spec 018a, criterio 16 (prueba no protegida): la semilla deja en `delfines` una alumna activa con su matrícula del mes anterior `FINALIZADA` y con clases no usadas, y una habilitación `VIGENTE`
// autorizada por la administradora de ejemplo, sin auditoría; repetir la semilla no la duplica ni pisa lo editado (por ejemplo, anulado); `tiburones` queda sin habilitaciones.
// Ajustada por la ronda 1 de la 018b (F2, criterio 40): la fecha límite de la habilitación de ejemplo es el último día del mes siguiente (DR-2) y no el del mes en curso, para que la agendada de ejemplo
// siempre tenga un día hábil; antes la prueba exigía `fecha_limite_en_el_mes`.

const TIMEOUT = 120_000;

let almacen: string;
const variables = () => ({
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
  ALMACEN_DIRECTORIO: almacen,
});

interface FilaHabilitacion {
  id: string;
  alumno_dni: string;
  alumno_estado: string;
  cantidad: number;
  usadas: number;
  estado: string;
  autorizado_por_dni: string;
  matricula_estado: string;
  matricula_mes_anterior: boolean;
  no_usadas: number;
  fecha_limite_ultimo_dia_del_mes_siguiente: boolean;
}

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

async function leerHabilitaciones(academiaId: string): Promise<FilaHabilitacion[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT h.id::text AS id, a.dni AS alumno_dni, a.estado::text AS alumno_estado, h.cantidad::int AS cantidad, h.usadas::int AS usadas, h.estado::text AS estado,
            u.dni AS autorizado_por_dni, m.estado::text AS matricula_estado,
            (m.anio * 12 + m.mes) = (EXTRACT(YEAR FROM (h.autorizado_en AT TIME ZONE 'America/Lima'))::int * 12 + EXTRACT(MONTH FROM (h.autorizado_en AT TIME ZONE 'America/Lima'))::int - 1) AS matricula_mes_anterior,
            (m.clases_totales - m.clases_usadas)::int AS no_usadas,
            h.fecha_limite = (date_trunc('month', (h.autorizado_en AT TIME ZONE 'America/Lima')::date) + INTERVAL '2 months - 1 day')::date AS fecha_limite_ultimo_dia_del_mes_siguiente
       FROM clases_recuperables h
       JOIN alumnos a ON a.academia_id = h.academia_id AND a.id = h.alumno_id
       JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_origen_id
       JOIN usuarios u ON u.academia_id = h.academia_id AND u.id = h.autorizado_por
      WHERE h.academia_id = $1::uuid ORDER BY h.id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaHabilitacion[];
}

describe('semilla: clase recuperable de ejemplo (criterio 16)', () => {
  beforeAll(() => {
    almacen = fs.mkdtempSync(path.join(os.tmpdir(), 'aquagestion-semilla-'));
  });
  afterAll(() => {
    fs.rmSync(almacen, { recursive: true, force: true });
  });
  beforeEach(limpiarBase);

  it(
    'delfines queda con una habilitación VIGENTE de una alumna activa con su matrícula del mes anterior FINALIZADA y no usadas, de la administradora y sin auditoría; tiburones sin habilitaciones',
    async () => {
      const resultado = ejecutarComando('db:semilla', variables());

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      const habilitaciones = await leerHabilitaciones(delfinesId);
      expect(habilitaciones).toEqual([
        expect.objectContaining({
          alumno_dni: '20000004',
          alumno_estado: 'ALUMNO_VENCIDO',
          usadas: 0,
          estado: 'VIGENTE',
          autorizado_por_dni: '10000001',
          matricula_estado: 'FINALIZADA',
          matricula_mes_anterior: true,
          fecha_limite_ultimo_dia_del_mes_siguiente: true,
        }),
      ]);
      const [habilitacion] = habilitaciones;
      expect(habilitacion?.cantidad).toBeGreaterThan(0);
      expect(habilitacion?.cantidad).toBeLessThanOrEqual(habilitacion?.no_usadas ?? 0);
      for (const accion of ['CLASES_RECUPERABLES_HABILITADAS', 'CLASES_RECUPERABLES_ANULADAS']) {
        expect(await leerAuditoriaDeAcademia(delfinesId, accion)).toEqual([]);
      }
      expect(await leerHabilitaciones(await idDe('tiburones'))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no la duplica ni pisa una habilitación anulada',
    async () => {
      expect(ejecutarComando('db:semilla', variables()).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const [habilitacion] = await leerHabilitaciones(delfinesId);
      await ejecutarComo(
        'propietario',
        `UPDATE clases_recuperables SET estado = 'ANULADA'::estado_clase_recuperable, anulado_por = autorizado_por, anulado_en = autorizado_en + INTERVAL '1 hour',
                                        motivo_anulacion = 'Se anuló en la prueba', actualizado_en = autorizado_en + INTERVAL '1 hour'
          WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [delfinesId, habilitacion?.id],
        { academiaId: delfinesId },
      );

      const segunda = ejecutarComando('db:semilla', variables());

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await leerHabilitaciones(delfinesId)).toEqual([
        expect.objectContaining({ id: habilitacion?.id, estado: 'ANULADA' }),
      ]);
    },
    TIMEOUT,
  );
});
