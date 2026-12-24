// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo. No cambia ninguna comprobación.
// Actualizada por la 038a (spec 038-cupo-por-hora, «Impacto en especificaciones anteriores» y «Pruebas protegidas que cambian»; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): se retira el trigger `matricula_clases_clase_vigente` con su tabla (la matrícula ya no guarda la clase; la vigencia por mes la comprueba la vista `horarios_con_clase`, criterio 2 de la 038). Queda el CHECK, sin cambios.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hayColumnaAforo } from '../../utilidades/cupos-por-hora';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { conClienteComo, ejecutarComo, limpiarBase, type RolPruebas } from '../../utilidades/base-datos';
import {
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  exigirTablasDePlanesYClases,
} from '../../utilidades/planes-clases';
import { crearClaseConVigencia, leerVigencia } from '../../utilidades/vigencia-clases';

// Criterio 1 (crítico, RN-11, D-40): la migración `vigencia_clases` agrega a `clases` `vigencia_inicio date` y `vigencia_fin date`, nulas y sin valor por defecto (las columnas y el
// UPDATE de la app los fijan A1 y A2, de la 004). El CHECK `clases_vigencia_por_mes` exige que `vigencia_inicio` sea el día 1 de su mes, que `vigencia_fin` sea el último día de su mes y
// que `vigencia_inicio <= vigencia_fin` cuando hay las dos.
// Pruebas como app y como dueño, y con la zona de la sesión en America/Lima y Asia/Tokyo (el CHECK trabaja con `date`, no con la hora): un `vigencia_inicio` del 2027-01-15, un
// `vigencia_fin` del 2027-03-30 o un inicio posterior al fin responden 23514. Las clases existentes quedan con las dos nulas.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const ZONAS = ['America/Lima', 'Asia/Tokyo'] as const;

/**
 * Ejecuta `sql` en una transacción propia con el rol, el contexto de la academia y la zona horaria de la sesión dadas. Confirma si todo va
 * bien; si PostgreSQL responde con un error lo propaga (con su `code`) después de revertir.
 */
async function conZona(
  rol: RolPruebas,
  academiaId: string,
  zona: string,
  sql: string,
  parametros: unknown[],
): Promise<number> {
  return conClienteComo(rol, async (cliente) => {
    await cliente.query('BEGIN');
    try {
      await cliente.query("SELECT set_config('app.academia_id', $1, true)", [academiaId]);
      await cliente.query("SELECT set_config('TimeZone', $1, true)", [zona]);
      const resultado = await cliente.query(sql, parametros);
      await cliente.query('COMMIT');
      return resultado.rowCount ?? 0;
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

/** `clases.aforo` desaparece en la 038b (criterio 16): mientras exista, la inserción a mano la llena. */
async function sqlInsertarClase(): Promise<string> {
  const conAforo = await hayColumnaAforo();
  return `INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, ${conAforo ? 'aforo, ' : ''}activo,
                              vigencia_inicio, vigencia_fin, creado_en, actualizado_en)
     VALUES (gen_random_uuid(), $1::uuid, 'BASICO'::nivel_natacion, $2::smallint, '08:00'::time, '09:00'::time, $3::uuid, ${conAforo ? '30, ' : ''}true,
             $4::date, $5::date, now(), now())`;
}

describe('criterio 1: el CHECK clases_vigencia_por_mes', () => {
  let A: AcademiaDePrueba;
  let entrenadorId: string;

  beforeAll(exigirTablasDePlanesYClases);
  beforeEach(async () => {
    await limpiarBase();
    A = await crearAcademiaDePrueba();
    entrenadorId = (await crearEntrenadorDePrueba(A.id)).id;
  });

  const INVALIDAS: [string, string | null, string | null][] = [
    ['un inicio que no es el día 1 (2027-01-15)', '2027-01-15', null],
    ['un inicio del día 2 (2027-01-02)', '2027-01-02', null],
    ['un inicio del último día del mes (2027-01-31)', '2027-01-31', null],
    ['un fin que no es el último día (2027-03-30)', null, '2027-03-30'],
    ['un fin del día 1 (2027-03-01)', null, '2027-03-01'],
    ['un fin del 28 de febrero de un año bisiesto (2028-02-28)', null, '2028-02-28'],
    ['un inicio posterior al fin (2027-04-01 y 2027-03-31)', '2027-04-01', '2027-03-31'],
    ['un inicio un mes posterior al fin (2027-03-01 y 2027-02-28)', '2027-03-01', '2027-02-28'],
    ['un inicio y un fin que no son de mes (2027-01-01 y 2027-01-15)', '2027-01-01', '2027-01-15'],
  ];
  const VALIDAS: [string, string | null, string | null][] = [
    ['de 2027-01 a 2027-03', '2027-01-01', '2027-03-31'],
    ['solo inicio (2027-01-01)', '2027-01-01', null],
    ['solo fin (2027-03-31)', null, '2027-03-31'],
    ['inicio y fin del mismo mes (febrero de 2027)', '2027-02-01', '2027-02-28'],
    ['un fin del 29 de febrero de un año bisiesto', null, '2028-02-29'],
    ['de 2026-12 a 2026-12 (cambio de año)', '2026-12-01', '2026-12-31'],
    ['sin vigencia', null, null],
  ];

  it('criterio 1: el CHECK se llama clases_vigencia_por_mes y está en la tabla clases', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT conname FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.clases'::regclass AND contype = 'c' AND conname = 'clases_vigencia_por_mes'`,
    );

    expect(rows).toHaveLength(1);
  });

  it('criterio 1: las clases existentes quedan con las dos vigencias nulas (sin valor por defecto)', async () => {
    const clase = await crearClaseDePrueba(A.id, entrenadorId, { dia_semana: 2, hora_inicio: '10:00' });

    expect(await leerVigencia(A.id, clase.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
  });

  describe.each(ROLES)('como %s', (rol) => {
    describe.each(ZONAS)('con la zona de la sesión en %s', (zona) => {
      it.each(INVALIDAS)(
        'criterio 1: al insertar, %s falla con 23514 y no se escribe nada',
        async (_n, inicio, fin) => {
          await expect(
            conZona(rol, A.id, zona, await sqlInsertarClase(), [A.id, 1, entrenadorId, inicio, fin]),
          ).rejects.toMatchObject({
            code: '23514',
          });

          const { rows } = await ejecutarComo(
            'propietario',
            'SELECT count(*)::int AS n FROM clases WHERE academia_id = $1::uuid',
            [A.id],
            {
              academiaId: A.id,
            },
          );
          expect(rows).toEqual([{ n: 0 }]);
        },
      );

      it.each(VALIDAS)('criterio 1: al insertar, %s se acepta', async (_n, inicio, fin) => {
        await conZona(rol, A.id, zona, await sqlInsertarClase(), [A.id, 1, entrenadorId, inicio, fin]);

        const { rows } = await ejecutarComo(
          'propietario',
          `SELECT to_char(vigencia_inicio, 'YYYY-MM-DD') AS vigencia_inicio, to_char(vigencia_fin, 'YYYY-MM-DD') AS vigencia_fin
             FROM clases WHERE academia_id = $1::uuid`,
          [A.id],
          { academiaId: A.id },
        );
        expect(rows).toEqual([{ vigencia_inicio: inicio, vigencia_fin: fin }]);
      });

      it.each(INVALIDAS)('criterio 1: al editar, %s falla con 23514 y la clase no cambia', async (_n, inicio, fin) => {
        const clase = await crearClaseDePrueba(A.id, entrenadorId, { dia_semana: 2, hora_inicio: '10:00' });

        await expect(
          conZona(
            rol,
            A.id,
            zona,
            'UPDATE clases SET vigencia_inicio = $3::date, vigencia_fin = $4::date WHERE academia_id = $1::uuid AND id = $2::uuid',
            [A.id, clase.id, inicio, fin],
          ),
        ).rejects.toMatchObject({ code: '23514' });

        expect(await leerVigencia(A.id, clase.id)).toEqual({ vigencia_inicio: null, vigencia_fin: null });
      });

      it.each(VALIDAS)('criterio 1: al editar, %s se acepta', async (_n, inicio, fin) => {
        const clase = await crearClaseDePrueba(A.id, entrenadorId, { dia_semana: 2, hora_inicio: '10:00' });

        const filas = await conZona(
          rol,
          A.id,
          zona,
          'UPDATE clases SET vigencia_inicio = $3::date, vigencia_fin = $4::date WHERE academia_id = $1::uuid AND id = $2::uuid',
          [A.id, clase.id, inicio, fin],
        );

        expect(filas).toBe(1);
        expect(await leerVigencia(A.id, clase.id)).toEqual({ vigencia_inicio: inicio, vigencia_fin: fin });
      });
    });
  });

  it('criterio 1: la app edita una sola de las dos columnas y el CHECK mira la fila completa (inicio nuevo posterior al fin guardado: 23514)', async () => {
    const clase = await crearClaseConVigencia(A.id, { fin: '2027-01-31' });

    await expect(
      conZona(
        'app',
        A.id,
        'UTC',
        'UPDATE clases SET vigencia_inicio = $3::date WHERE academia_id = $1::uuid AND id = $2::uuid',
        [A.id, clase.id, '2027-02-01'],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    expect(await leerVigencia(A.id, clase.id)).toEqual({ vigencia_inicio: null, vigencia_fin: '2027-01-31' });
  });
});
