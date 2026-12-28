// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoSembrado042, crearEscenario042, sembrarAlumno042 } from '../../utilidades/datos-alumno-042';
import type { EscenarioInscripcion } from '../../utilidades/inscripciones';

// Criterio 22 (crítico, Ley 29733, 042 criterio 2): la base solo entrega lo permitido. La app lee dos columnas nuevas, calculadas por la base, con los valores
// anteriores y nuevos SIN los datos de salud; las columnas completas y `SELECT *` siguen en 42501; un campo que la base no conoce impide guardar (23514).
// Nombres de las columnas (plan.md): `valores_antes_visibles` y `valores_despues_visibles`.

type Rol = 'propietario' | 'app';

/** Los cinco datos de salud (spec, «Dato de salud»). */
const SALUD = ['tipoSangre', 'enfermedades', 'alergias', 'medicamentos', 'seguro'].map((c) => `fichaMedica.${c}`);
/** Los 16 datos que no son de salud: con los cinco de arriba, los 21 campos que guarda una edición de la 042. */
const NO_DE_SALUD = [
  ...['dni', 'nombres', 'apellidos', 'fechaNacimiento', 'telefono', 'correo', 'direccion', 'gradoColegio'].map(
    (c) => `alumno.${c}`,
  ),
  'fichaMedica.contactoEmergencia.nombre',
  'fichaMedica.contactoEmergencia.telefono',
  ...['nombres', 'apellidos', 'dni', 'telefono', 'parentesco', 'correo'].map((c) => `apoderado.${c}`),
];

const valores = (campos: readonly string[], cuando: string): Record<string, string | null> =>
  Object.fromEntries(campos.map((campo) => [campo, `${cuando}:${campo}`]));

let e: EscenarioInscripcion;
let x: AlumnoSembrado042;

beforeAll(async () => {
  e = await crearEscenario042();
  x = await sembrarAlumno042(e);
});

const comoRol = (rol: Rol, sql: string, parametros: unknown[] = []) =>
  ejecutarComo(rol, sql, parametros, { academiaId: e.A.id });

async function entradaDeAuditoria(): Promise<string> {
  const id = randomUUID();
  await comoRol(
    'propietario',
    `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad, entidad_id)
     VALUES ($1::uuid, $2::uuid, now(), 'SISTEMA', 'ALUMNO_DATOS_EDITADOS', 'alumno', $3)`,
    [id, e.A.id, x.id],
  );
  return id;
}

const SQL_INSERTAR = `INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
   VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::jsonb, $6::jsonb, now())`;

async function guardar(rol: Rol, antes: unknown, despues: unknown): Promise<string> {
  const id = randomUUID();
  await comoRol(rol, SQL_INSERTAR, [
    id,
    e.A.id,
    await entradaDeAuditoria(),
    x.id,
    JSON.stringify(antes),
    JSON.stringify(despues),
  ]);
  return id;
}

async function visibles(id: string): Promise<{ antes: unknown; despues: unknown }> {
  const { rows } = await comoRol(
    'app',
    'SELECT valores_antes_visibles AS antes, valores_despues_visibles AS despues FROM cambios_datos_alumno WHERE id = $1::uuid',
    [id],
  );
  expect(rows).toHaveLength(1);
  return rows[0] as { antes: unknown; despues: unknown };
}

describe('criterio 22: las dos columnas sin salud', () => {
  it('las calcula la base (columnas generadas y guardadas: también las ediciones ya guardadas quedan con ellas)', async () => {
    const { rows } = await comoRol(
      'propietario',
      `SELECT a.attname::text AS columna, a.attgenerated::text AS generada FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = 'public.cambios_datos_alumno'::regclass AND a.attname LIKE '%\\_visibles' ORDER BY a.attname`,
    );

    expect(rows).toEqual([
      { columna: 'valores_antes_visibles', generada: 's' },
      { columna: 'valores_despues_visibles', generada: 's' },
    ]);
  });

  it.each(['app', 'propietario'] as const)(
    'como %s, con los 21 campos, la app lee los 16 que no son de salud, con su valor anterior y el nuevo',
    async (rol) => {
      const campos = [...NO_DE_SALUD, ...SALUD];
      expect(campos).toHaveLength(21);
      const id = await guardar(rol, valores(campos, 'ANTES'), valores(campos, 'DESPUES'));

      expect(await visibles(id)).toEqual({
        antes: valores(NO_DE_SALUD, 'ANTES'),
        despues: valores(NO_DE_SALUD, 'DESPUES'),
      });
    },
  );

  it('lo vacío (null) se conserva y una edición solo de salud deja un objeto vacío', async () => {
    const conNulos = await guardar(
      'app',
      { 'alumno.correo': null, 'fichaMedica.alergias': 'Penicilina' },
      { 'alumno.correo': 'n@ejemplo.test', 'fichaMedica.alergias': null },
    );
    expect(await visibles(conNulos)).toEqual({
      antes: { 'alumno.correo': null },
      despues: { 'alumno.correo': 'n@ejemplo.test' },
    });

    const soloSalud = valores(SALUD, 'SALUD');
    const id = await guardar('app', soloSalud, soloSalud);
    expect(await visibles(id)).toEqual({ antes: {}, despues: {} });
  });

  it('leer las columnas completas, `SELECT *` o la fila entera siguen en 42501, y las nuevas no se pueden escribir', async () => {
    const id = await guardar('app', { 'fichaMedica.alergias': 'A' }, { 'fichaMedica.alergias': 'B' });
    for (const sql of [
      'SELECT valores_antes FROM cambios_datos_alumno',
      'SELECT valores_despues FROM cambios_datos_alumno',
      'SELECT valores_antes_visibles, valores_antes FROM cambios_datos_alumno',
      'SELECT * FROM cambios_datos_alumno',
      "SELECT valores_antes_visibles FROM cambios_datos_alumno WHERE valores_despues ? 'fichaMedica.alergias'",
      'SELECT pg_catalog.to_jsonb(t) FROM cambios_datos_alumno t',
    ]) {
      await expect(comoRol('app', sql), sql).rejects.toMatchObject({ code: '42501' });
    }
    // Controles: las nuevas sí se leen (no pasa en vacío).
    expect(await visibles(id)).toEqual({ antes: {}, despues: {} });
    for (const columna of ['valores_antes_visibles', 'valores_despues_visibles']) {
      await expect(
        comoRol('app', `UPDATE cambios_datos_alumno SET ${columna} = '{}'::jsonb`),
        columna,
      ).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|428C9)$/) as unknown });
    }
    await expect(
      comoRol(
        'app',
        `INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, valores_antes_visibles, creado_en)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '{"alumno.dni": "1"}', '{"alumno.dni": "2"}', '{"alumno.dni": "3"}', now())`,
        [randomUUID(), e.A.id, await entradaDeAuditoria(), x.id],
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|428C9)$/) as unknown });
  });
});

describe('criterio 22: un campo que la base no conoce impide guardar la edición (23514)', () => {
  const DESCONOCIDOS = [
    'alumno.campoNuevo',
    'alumno.alergias',
    'alergias',
    'dni',
    'fichaMedica.diagnostico',
    'fichaMedica.contactoEmergencia',
    'fichaMedica.contactoEmergencia.parentesco',
    'apoderado.fechaNacimiento',
    'ALUMNO.DNI',
  ];
  const conocido = { 'alumno.telefono': '987654321' };

  it.each(DESCONOCIDOS)(
    'como app y como dueño, «%s» en los valores anteriores o en los nuevos, solo o junto a uno conocido, es 23514 y no guarda nada',
    async (campo) => {
      const raro = { [campo]: 'Canario-campo-desconocido' };
      for (const rol of ['app', 'propietario'] as const) {
        for (const [antes, despues] of [
          [raro, conocido],
          [conocido, raro],
          [{ ...conocido, ...raro }, conocido],
          [conocido, { ...conocido, ...raro }],
        ]) {
          await expect(
            guardar(rol, antes, despues),
            `${rol} ${JSON.stringify([antes, despues])}`,
          ).rejects.toMatchObject({ code: '23514' });
        }
      }
      const { rows } = await comoRol(
        'propietario',
        "SELECT count(*)::int AS n FROM cambios_datos_alumno WHERE valores_antes::text LIKE '%Canario-campo%' OR valores_despues::text LIKE '%Canario-campo%'",
      );
      expect((rows[0] as { n: number }).n).toBe(0);
    },
  );
});
