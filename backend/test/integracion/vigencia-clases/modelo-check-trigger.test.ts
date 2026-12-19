// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { conClienteComo, ejecutarComo, limpiarBase, type RolPruebas } from '../../utilidades/base-datos';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  exigirTablasDePlanesYClases,
} from '../../utilidades/planes-clases';
import { crearClaseConVigencia, crearPlanDeVigencia, leerVigencia } from '../../utilidades/vigencia-clases';

// Criterio 1 (crítico, RN-11, D-40): la migración `vigencia_clases` agrega a `clases` `vigencia_inicio date` y `vigencia_fin date`, nulas y sin valor por defecto (las columnas y el
// UPDATE de la app los fijan A1 y A2, de la 004). El CHECK `clases_vigencia_por_mes` exige que `vigencia_inicio` sea el día 1 de su mes, que `vigencia_fin` sea el último día de su mes y
// que `vigencia_inicio <= vigencia_fin` cuando hay las dos. El trigger `matricula_clases_clase_vigente` (BEFORE INSERT, por fila, SECURITY INVOKER, con `search_path` fijo y sin EXECUTE
// para PUBLIC) rechaza con 23514 una fila de `matricula_clases` cuya clase no está vigente en el mes (`anio`, `mes`) de su matrícula, y cierra por defecto si no ve la clase o la matrícula.
// Pruebas como app y como dueño, y con la zona de la sesión en America/Lima y Asia/Tokyo (el CHECK y el trigger trabajan con `date`, no con la hora). Con v (vigencia de 2027-01 a
// 2027-03): insertar v en una matrícula de 2026-12 o de 2027-04 responde 23514, y en una de 2027-01, no; un `vigencia_inicio` del 2027-01-15, un `vigencia_fin` del 2027-03-30 o un
// inicio posterior al fin responden 23514. Las clases existentes quedan con las dos nulas.
// Lecturas elegidas: (1) el trigger comprueba solo las fechas de vigencia, no `activo` (DT-15 de plan.md; `activo` lo cubre la regla única del criterio 2): una clase inactiva con la
// vigencia de ese mes entra; (2) «no ve la clase o la matrícula» se prueba con una clase de otra academia, una clase que no existe y una matrícula que no existe, y las tres responden
// 23514 (el trigger se dispara antes de las llaves foráneas y de la política de INSERT); (3) la clase v, de A, se siembra sin vigencia y se le fija después como dueño (sin matrículas
// que lo impidan: el trigger es solo de INSERT).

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

const SQL_INSERTAR_CLASE = `INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, aforo, activo,
                                              vigencia_inicio, vigencia_fin, creado_en, actualizado_en)
     VALUES (gen_random_uuid(), $1::uuid, 'BASICO'::nivel_natacion, $2::smallint, '08:00'::time, '09:00'::time, $3::uuid, 30, true,
             $4::date, $5::date, now(), now())`;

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
            conZona(rol, A.id, zona, SQL_INSERTAR_CLASE, [A.id, 1, entrenadorId, inicio, fin]),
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
        await conZona(rol, A.id, zona, SQL_INSERTAR_CLASE, [A.id, 1, entrenadorId, inicio, fin]);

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

describe('criterio 1: el trigger matricula_clases_clase_vigente', () => {
  let A: AcademiaDePrueba;
  let B: AcademiaDePrueba;
  let planId: string;
  let comun: string;
  let v: string;
  let sinVigencia: string;
  let desdeEnero: string;
  let hastaDiciembre: string;
  let inactivaDeEnero: string;
  let claseDeB: string;
  const matriculas: Record<'dic' | 'ene' | 'mar' | 'abr', string> = { dic: '', ene: '', mar: '', abr: '' };

  beforeAll(exigirTablasDePlanesYClases);
  beforeEach(async () => {
    await limpiarBase();
    A = await crearAcademiaDePrueba();
    B = await crearAcademiaDePrueba();
    planId = (await crearPlanDeVigencia(A.id)).id;
    comun = (await crearClaseConVigencia(A.id, { dia: 1, hora: '08:00' })).id;
    v = (await crearClaseConVigencia(A.id, { dia: 2, hora: '08:00', inicio: '2027-01-01', fin: '2027-03-31' })).id;
    sinVigencia = (await crearClaseConVigencia(A.id, { dia: 3, hora: '08:00' })).id;
    desdeEnero = (await crearClaseConVigencia(A.id, { dia: 4, hora: '08:00', inicio: '2027-01-01' })).id;
    hastaDiciembre = (await crearClaseConVigencia(A.id, { dia: 5, hora: '08:00', fin: '2026-12-31' })).id;
    inactivaDeEnero = (
      await crearClaseConVigencia(A.id, {
        dia: 6,
        hora: '08:00',
        inicio: '2027-01-01',
        fin: '2027-03-31',
        activo: false,
      })
    ).id;
    claseDeB = (await crearClaseConVigencia(B.id, { dia: 2, hora: '08:00', inicio: '2027-01-01', fin: '2027-03-31' }))
      .id;
    // Cuatro matrículas de A (de alumnos distintos), cada una con la clase común sin vigencia.
    for (const [clave, mes] of [
      ['dic', { anio: 2026, mes: 12 }],
      ['ene', { anio: 2027, mes: 1 }],
      ['mar', { anio: 2027, mes: 3 }],
      ['abr', { anio: 2027, mes: 4 }],
    ] as const) {
      matriculas[clave] = (await sembrarSolicitud(A.id, { planId, claseIds: [comun], mes })).matriculaId;
    }
  });

  const SQL =
    'INSERT INTO matricula_clases (academia_id, matricula_id, clase_id) VALUES ($1::uuid, $2::uuid, $3::uuid)';
  const meter = (rol: RolPruebas, zona: string, matriculaId: string, claseId: string, academiaId = A.id) =>
    conZona(rol, academiaId, zona, SQL, [A.id, matriculaId, claseId]);
  const clasesDe = async (matriculaId: string): Promise<string[]> => {
    const { rows } = await ejecutarComo(
      'propietario',
      'SELECT clase_id::text AS id FROM matricula_clases WHERE academia_id = $1::uuid AND matricula_id = $2::uuid ORDER BY 1',
      [A.id, matriculaId],
      { academiaId: A.id },
    );
    return (rows as { id: string }[]).map((fila) => fila.id).sort();
  };

  describe.each(ROLES)('como %s', (rol) => {
    describe.each(ZONAS)('con la zona de la sesión en %s', (zona) => {
      it('criterio 1: v (de 2027-01 a 2027-03) entra en una matrícula de 2027-01 y de 2027-03, y no en una de 2026-12 ni de 2027-04 (23514)', async () => {
        await expect(meter(rol, zona, matriculas.dic, v)).rejects.toMatchObject({ code: '23514' });
        await expect(meter(rol, zona, matriculas.abr, v)).rejects.toMatchObject({ code: '23514' });
        expect(await meter(rol, zona, matriculas.ene, v)).toBe(1);
        expect(await meter(rol, zona, matriculas.mar, v)).toBe(1);

        expect(await clasesDe(matriculas.dic)).toEqual([comun]);
        expect(await clasesDe(matriculas.abr)).toEqual([comun]);
        expect(await clasesDe(matriculas.ene)).toEqual([comun, v].sort());
        expect(await clasesDe(matriculas.mar)).toEqual([comun, v].sort());
      });

      it('criterio 1: una clase sin vigencia entra en cualquier mes', async () => {
        for (const mes of ['dic', 'ene', 'abr'] as const)
          expect(await meter(rol, zona, matriculas[mes], sinVigencia)).toBe(1);
      });

      it('criterio 1: una clase solo con inicio (2027-01) no entra en 2026-12 y sí en 2027-01 y 2027-04', async () => {
        await expect(meter(rol, zona, matriculas.dic, desdeEnero)).rejects.toMatchObject({ code: '23514' });
        expect(await meter(rol, zona, matriculas.ene, desdeEnero)).toBe(1);
        expect(await meter(rol, zona, matriculas.abr, desdeEnero)).toBe(1);
      });

      it('criterio 1: una clase solo con fin (2026-12) entra en 2026-12 y no en 2027-01 (23514)', async () => {
        expect(await meter(rol, zona, matriculas.dic, hastaDiciembre)).toBe(1);
        await expect(meter(rol, zona, matriculas.ene, hastaDiciembre)).rejects.toMatchObject({ code: '23514' });
      });

      it('criterio 1 (DT-15): el trigger mira solo las fechas, no `activo`: una clase inactiva con la vigencia de ese mes entra', async () => {
        expect(await meter(rol, zona, matriculas.ene, inactivaDeEnero)).toBe(1);
        await expect(meter(rol, zona, matriculas.dic, inactivaDeEnero)).rejects.toMatchObject({ code: '23514' });
      });

      it('criterio 1: cierra por defecto si no ve la clase (de otra academia o que no existe) o la matrícula (que no existe): 23514', async () => {
        await expect(meter(rol, zona, matriculas.ene, claseDeB)).rejects.toMatchObject({ code: '23514' });
        await expect(meter(rol, zona, matriculas.ene, randomUUID())).rejects.toMatchObject({ code: '23514' });
        await expect(meter(rol, zona, randomUUID(), v)).rejects.toMatchObject({ code: '23514' });

        expect(await clasesDe(matriculas.ene)).toEqual([comun]);
      });
    });
  });

  it('criterio 1: como app con el contexto de B, ni la matrícula ni la clase de A se ven: 23514 (el trigger corre con la política de quien inserta)', async () => {
    await expect(conZona('app', B.id, 'UTC', SQL, [A.id, matriculas.ene, v])).rejects.toMatchObject({
      code: expect.stringMatching(/^(23514|42501)$/) as string,
    });

    expect(await clasesDe(matriculas.ene)).toEqual([comun]);
  });

  describe('lo que dice el catálogo', () => {
    it('criterio 1: es un trigger BEFORE INSERT, por fila, solo de INSERT, activo, sobre matricula_clases', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT (t.tgtype & 1) = 1 AS por_fila, (t.tgtype & 2) = 2 AS antes, (t.tgtype & 4) = 4 AS insertar,
                (t.tgtype & 8) = 8 AS borrar, (t.tgtype & 16) = 16 AS actualizar, (t.tgtype & 32) = 32 AS truncar,
                (t.tgtype & 64) = 64 AS en_lugar_de, t.tgenabled::text AS habilitado, t.tgisinternal AS interno
           FROM pg_catalog.pg_trigger t
          WHERE t.tgrelid = 'public.matricula_clases'::regclass AND t.tgname = 'matricula_clases_clase_vigente'`,
      );

      expect(rows).toEqual([
        {
          por_fila: true,
          antes: true,
          insertar: true,
          borrar: false,
          actualizar: false,
          truncar: false,
          en_lugar_de: false,
          habilitado: 'O',
          interno: false,
        },
      ]);
    });

    it('criterio 1: su función es SECURITY INVOKER, con `search_path` fijo y sin EXECUTE para PUBLIC', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT p.prosecdef AS definidor, p.proconfig AS configuracion,
                NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0) AS sin_public
           FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
          WHERE t.tgrelid = 'public.matricula_clases'::regclass AND t.tgname = 'matricula_clases_clase_vigente'`,
      );

      expect(rows).toHaveLength(1);
      const fila = rows[0] as { definidor: boolean; configuracion: string[] | null; sin_public: boolean };
      expect(fila.definidor, 'SECURITY INVOKER').toBe(false);
      expect(fila.sin_public, 'REVOKE ALL ON FUNCTION … FROM PUBLIC').toBe(true);
      expect(
        (fila.configuracion ?? []).some((valor) => /^search_path=/.test(valor)),
        'search_path fijo',
      ).toBe(true);
    });
  });
});
