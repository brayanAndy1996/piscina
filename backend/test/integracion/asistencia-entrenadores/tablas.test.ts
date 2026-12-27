// spec: 035-asistencia-entrenadores (pruebas protegidas)
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas, urlPropietarioPruebas } from '../../utilidades/base-datos';
import {
  asistencias,
  type Columnas,
  enLima,
  type Escenario035,
  exigirTablas,
  filaDeAsistencia,
  filaDeFalta,
  FORMATO_TOKEN,
  insertar,
  LUNES,
  LUNES_SIGUIENTE,
  qrs,
  sembrarBase,
  sembrarQr,
  TABLAS,
  tokenAleatorio,
} from './utilidades';

// Criterios 1 y 2 (críticos, D-23, HU-17, RN-22): las tres tablas, con llaves compuestas sin cascada, RLS activada y forzada, los privilegios mínimos de la app,
// el trigger de la anulación y lo que la base garantiza (una asistencia válida por clase y fecha y por entrenador, fecha y hora; una falta por clase y fecha; la clave;
// los CHECK). Se prueba como app y como dueño.
// Nombres fijados por estas pruebas (la especificación no los da): las columnas de abajo; la anulación es `anulada_en`, `anulada_por` y `motivo_anulacion`.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

const COLUMNAS: Readonly<Record<string, readonly string[]>> = {
  qr_entrenadores: ['academia_id', 'clave_idempotencia', 'entrenador_id', 'generado_en', 'token'],
  asistencias_entrenador: [
    'academia_id',
    'anulada_en',
    'anulada_por',
    'clase_id',
    'clave_idempotencia',
    'continua_de',
    'entrenador_id',
    'estado_llegada',
    'fecha',
    'hora_fin',
    'hora_inicio',
    'id',
    'llegada_en',
    'metodo',
    'motivo',
    'motivo_anulacion',
    'registrado_en',
    'registrado_por',
    'tipo',
  ],
  faltas_entrenador: [
    'academia_id',
    'clase_id',
    'entrenador_id',
    'fecha',
    'hora_fin',
    'hora_inicio',
    'id',
    'registrada_en',
  ],
};

async function preparar(): Promise<Escenario035> {
  await exigirTablas();
  return sembrarBase({ conAlumnos: false });
}

async function codigoDeError(trabajo: Promise<unknown>): Promise<string | undefined> {
  try {
    await trabajo;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

describe('criterio 1: la forma de las tres tablas', () => {
  beforeEach(exigirTablas);

  it.each(TABLAS)('criterio 1: %s tiene sus columnas, con academia_id', async (tabla) => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY column_name`,
      [tabla],
    );

    expect((rows as { column_name: string }[]).map((f) => f.column_name)).toEqual(
      expect.arrayContaining([...(COLUMNAS[tabla] ?? [])]),
    );
  });

  it.each(TABLAS)('criterio 1: %s tiene la RLS activada y forzada', async (tabla) => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = ('public.' || $1)::regclass`,
      [tabla],
    );

    expect(rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
  });

  it.each(TABLAS)(
    'criterio 1: las llaves foráneas de %s llevan academia_id (salvo la de la academia) y ninguna borra ni actualiza en cascada',
    async (tabla) => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT c.conname, c.confrelid::regclass::text AS destino, c.confdeltype, c.confupdtype,
                (SELECT array_agg(a.attname::text) FROM unnest(c.conkey) k JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k) AS columnas
           FROM pg_constraint c WHERE c.conrelid = ('public.' || $1)::regclass AND c.contype = 'f'`,
        [tabla],
      );
      const llaves = rows as {
        conname: string;
        destino: string;
        confdeltype: string;
        confupdtype: string;
        columnas: string[];
      }[];

      expect(llaves.length).toBeGreaterThan(0);
      for (const llave of llaves) {
        expect(llave.columnas, llave.conname).toContain('academia_id');
        if (llave.destino !== 'academias') expect(llave.columnas.length, llave.conname).toBeGreaterThan(1);
        expect(['a', 'r'], `${llave.conname}: ON DELETE`).toContain(llave.confdeltype);
        expect(['a', 'r'], `${llave.conname}: ON UPDATE`).toContain(llave.confupdtype);
      }
    },
  );

  it('criterio 1: el tipo tipo_asistencia_entrenador es TITULAR o REEMPLAZO', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel::text AS etiqueta FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'tipo_asistencia_entrenador' ORDER BY 1`,
    );

    expect((rows as { etiqueta: string }[]).map((f) => f.etiqueta)).toEqual(['REEMPLAZO', 'TITULAR']);
  });
});

describe('criterio 1: la app no borra ni cambia lo que no debe, y solo ve su academia', () => {
  let esc: Escenario035;
  const ids = { A: { asistencia: '', falta: '' }, B: { asistencia: '', falta: '' } };

  beforeEach(async () => {
    esc = await preparar();
    for (const academia of ['A', 'B'] as const) {
      const clase = academia === 'A' ? esc.c1 : esc.claseB;
      await sembrarQr(clase.academiaId, clase.entrenadorId);
      const asistencia = filaDeAsistencia(esc, clase);
      const falta = filaDeFalta(clase);
      await insertar('propietario', 'asistencias_entrenador', clase.academiaId, asistencia);
      await insertar('propietario', 'faltas_entrenador', clase.academiaId, falta);
      ids[academia] = { asistencia: asistencia['id'] as string, falta: falta['id'] as string };
    }
  });

  const comoApp = (sql: string, parametros: unknown[] = [], academiaId: string | null = esc.A.id) =>
    ejecutarComo('app', sql, parametros, academiaId === null ? {} : { academiaId });

  it.each(TABLAS)('criterio 1: como app, DELETE en %s falla con 42501', async (tabla) => {
    expect(await codigoDeError(comoApp(`DELETE FROM ${tabla}`))).toBe('42501');
  });

  it.each([
    ['faltas_entrenador', 'fecha = fecha'],
    ['faltas_entrenador', 'entrenador_id = entrenador_id'],
    ['qr_entrenadores', 'entrenador_id = entrenador_id'],
    ['qr_entrenadores', 'academia_id = academia_id'],
    ['asistencias_entrenador', 'llegada_en = llegada_en'],
    ['asistencias_entrenador', 'entrenador_id = entrenador_id'],
    ['asistencias_entrenador', 'tipo = tipo'],
    ['asistencias_entrenador', 'motivo = motivo'],
  ])('criterio 1: como app, UPDATE %s SET %s falla con 42501', async (tabla, asignacion) => {
    expect(await codigoDeError(comoApp(`UPDATE ${tabla} SET ${asignacion}`))).toBe('42501');
  });

  it('criterio 1: como app en A solo se ven las filas de A; sin contexto o en plataforma, ninguna', async () => {
    for (const tabla of TABLAS) {
      const sql = `SELECT DISTINCT academia_id::text AS a FROM ${tabla}`;
      expect((await comoApp(sql)).rows, tabla).toEqual([{ a: esc.A.id }]);
      expect((await comoApp(sql, [], esc.B.id)).rows, tabla).toEqual([{ a: esc.B.id }]);
      expect((await comoApp(sql, [], null)).rows, tabla).toEqual([]);
      expect((await ejecutarComo('app', sql, [], { plataforma: true })).rows, tabla).toEqual([]);
    }
  });

  it('criterio 1: como app en A no se insertan filas con la academia de B (42501) ni se cambian las de B', async () => {
    const clase = esc.claseB;
    const nuevas: [string, Columnas][] = [
      [
        'asistencias_entrenador',
        filaDeAsistencia(esc, clase, { fecha: LUNES_SIGUIENTE, llegada_en: enLima(LUNES_SIGUIENTE, '16:55') }),
      ],
      ['faltas_entrenador', filaDeFalta(clase, { fecha: LUNES_SIGUIENTE })],
      [
        'qr_entrenadores',
        { entrenador_id: clase.entrenadorId, token: tokenAleatorio(), generado_en: enLima(LUNES, '10:00') },
      ],
    ];
    for (const [tabla, fila] of nuevas) {
      const todas = Object.entries({ academia_id: esc.B.id, ...fila });
      const sql = `INSERT INTO ${tabla} (${todas.map(([n]) => n).join(', ')}) VALUES (${todas.map((_, i) => `$${i + 1}`).join(', ')})`;
      expect(
        await codigoDeError(
          comoApp(
            sql,
            todas.map(([, v]) => v),
          ),
        ),
        tabla,
      ).toBe('42501');
    }
    const antes = JSON.stringify([await asistencias(esc.B.id), await qrs(esc.B.id)]);
    const anulacion = await comoApp(
      `UPDATE asistencias_entrenador SET anulada_en = now(), anulada_por = $1::uuid, motivo_anulacion = 'Desde otra academia' WHERE id = $2::uuid`,
      [esc.secretaria.id, ids.B.asistencia],
    );
    const token = await comoApp('UPDATE qr_entrenadores SET token = $1 WHERE academia_id = $2::uuid', [
      tokenAleatorio(),
      esc.B.id,
    ]);

    expect([anulacion.rowCount, token.rowCount]).toEqual([0, 0]);
    expect(JSON.stringify([await asistencias(esc.B.id), await qrs(esc.B.id)])).toBe(antes);
  });

  it('criterio 1: como app en A se puede anular una asistencia de A y regenerar un token de A', async () => {
    const anulacion = await comoApp(
      `UPDATE asistencias_entrenador SET anulada_en = now(), anulada_por = $1::uuid, motivo_anulacion = 'Se leyó a otro' WHERE id = $2::uuid`,
      [esc.secretaria.id, ids.A.asistencia],
    );
    const token = await comoApp(
      'UPDATE qr_entrenadores SET token = $1, generado_en = now(), clave_idempotencia = $2::uuid WHERE entrenador_id = $3::uuid',
      [tokenAleatorio(), randomUUID(), esc.e1.id],
    );

    expect([anulacion.rowCount, token.rowCount]).toEqual([1, 1]);
  });

  it('criterio 1: las llaves compuestas impiden usar un entrenador o una clase de B en una fila de A (23503)', async () => {
    const casos: [string, Columnas][] = [
      ['asistencias_entrenador', filaDeAsistencia(esc, esc.c2, { entrenador_id: esc.e1B.id })],
      ['asistencias_entrenador', filaDeAsistencia(esc, esc.c2, { clase_id: esc.claseB.id })],
      ['asistencias_entrenador', filaDeAsistencia(esc, esc.c2, { registrado_por: esc.secretariaB.id })],
      ['faltas_entrenador', filaDeFalta(esc.c2, { entrenador_id: esc.e1B.id })],
      ['faltas_entrenador', filaDeFalta(esc.c2, { clase_id: esc.claseB.id })],
      ['qr_entrenadores', { entrenador_id: esc.e1B.id, token: tokenAleatorio(), generado_en: enLima(LUNES, '10:00') }],
    ];

    for (const [tabla, fila] of casos) {
      expect(await codigoDeError(insertar('propietario', tabla, esc.A.id, fila)), JSON.stringify(fila)).toBe('23503');
    }
  });
});

describe('criterio 1: el trigger deja anular una sola vez y no cambiar nada más, también al dueño (23514)', () => {
  let esc: Escenario035;
  let id: string;

  beforeEach(async () => {
    esc = await preparar();
    const fila = filaDeAsistencia(esc, esc.c1);
    id = fila['id'] as string;
    await insertar('propietario', 'asistencias_entrenador', esc.A.id, fila);
  });

  const actualizar = (rol: RolPruebas, asignaciones: string, parametros: unknown[] = []) =>
    ejecutarComo(rol, `UPDATE asistencias_entrenador SET ${asignaciones} WHERE id = $1::uuid`, [id, ...parametros], {
      academiaId: esc.A.id,
    });

  const ANULAR = `anulada_en = TIMESTAMPTZ '2027-03-08 17:30:00-05', anulada_por = $2::uuid, motivo_anulacion = 'Se leyó a otro'`;

  it('criterio 1: como dueño no se cambia ninguna otra columna de una asistencia', async () => {
    const otras = [
      `llegada_en = llegada_en + interval '1 minute'`,
      `estado_llegada = 'TARDE'`,
      `fecha = fecha + 1`,
      `hora_inicio = '18:00'`,
      `hora_fin = '20:00'`,
      `tipo = 'REEMPLAZO'`,
      `metodo = 'MANUAL'`,
      `motivo = 'Otro motivo'`,
      `clave_idempotencia = gen_random_uuid()`,
      `registrado_en = now()`,
      `registrado_por = '${esc.admin.id}'`,
      `entrenador_id = '${esc.e2.id}'`,
      `clase_id = '${esc.c2.id}'`,
    ];

    for (const asignacion of otras) {
      expect(await codigoDeError(actualizar('propietario', asignacion)), asignacion).toBe('23514');
    }
  });

  it.each(ROLES)(
    'criterio 1: como %s se anula una vez; anular de nuevo, deshacer o cambiar la anulación falla',
    async (rol) => {
      expect((await actualizar(rol, ANULAR, [esc.secretaria.id])).rowCount).toBe(1);

      expect(await codigoDeError(actualizar(rol, ANULAR.replace('17:30', '17:31'), [esc.secretaria.id]))).toBe('23514');
      expect(await codigoDeError(actualizar(rol, `motivo_anulacion = 'Corregido'`))).toBe('23514');
      expect(
        await codigoDeError(actualizar(rol, 'anulada_en = NULL, anulada_por = NULL, motivo_anulacion = NULL')),
      ).toBe('23514');
    },
  );

  it('criterio 1: como dueño no se anula cambiando otra columna a la vez', async () => {
    expect(
      await codigoDeError(
        actualizar('propietario', `${ANULAR}, llegada_en = llegada_en + interval '1 minute'`, [esc.secretaria.id]),
      ),
    ).toBe('23514');
  });
});

describe.each(ROLES)('criterio 2: una clase, un entrenador, en la base (como %s)', (rol) => {
  let esc: Escenario035;

  beforeEach(async () => {
    esc = await preparar();
  });

  const insertarEn = (fila: Columnas, academiaId = esc.A.id) =>
    codigoDeError(insertar(rol, 'asistencias_entrenador', academiaId, fila));

  const anular = async (id: unknown) => {
    await ejecutarComo(
      rol,
      `UPDATE asistencias_entrenador SET anulada_en = now(), anulada_por = $1::uuid, motivo_anulacion = 'Se leyó a otro' WHERE id = $2::uuid`,
      [esc.secretaria.id, id],
      { academiaId: esc.A.id },
    );
  };

  it('como mucho una válida por clase y fecha (23505); una anulada no cuenta', async () => {
    const primera = filaDeAsistencia(esc, esc.c1);
    expect(await insertarEn(primera)).toBeUndefined();
    const otra = () => filaDeAsistencia(esc, esc.c1, { entrenador_id: esc.e2.id });

    expect(await insertarEn(otra())).toBe('23505');
    await anular(primera['id']);
    expect(await insertarEn(otra())).toBeUndefined();
  });

  it('como mucho una válida por entrenador, fecha y hora de inicio (23505); una anulada no cuenta', async () => {
    const primera = filaDeAsistencia(esc, esc.c1);
    expect(await insertarEn(primera)).toBeUndefined();
    const enOtraClase = () => filaDeAsistencia(esc, esc.c2, { hora_inicio: '17:00', hora_fin: '18:00' });

    expect(await insertarEn(enOtraClase())).toBe('23505');
    await anular(primera['id']);
    expect(await insertarEn(enOtraClase())).toBeUndefined();
  });

  it('otra fecha, otra hora u otra academia no chocan; la clave no se repite en la academia (23505)', async () => {
    const primera = filaDeAsistencia(esc, esc.c1);
    const clave = primera['clave_idempotencia'];
    expect(await insertarEn(primera)).toBeUndefined();

    expect(await insertarEn(filaDeAsistencia(esc, esc.c2))).toBeUndefined();
    expect(await insertarEn(filaDeAsistencia(esc, esc.c1, { fecha: LUNES_SIGUIENTE }))).toBeUndefined();
    expect(await insertarEn(filaDeAsistencia(esc, esc.c3, { clave_idempotencia: clave }))).toBe('23505');
    expect(
      await insertarEn(filaDeAsistencia(esc, esc.claseB, { clave_idempotencia: clave }), esc.B.id),
    ).toBeUndefined();
  });

  it('como mucho una falta por clase y fecha (23505)', async () => {
    const insertarFalta = (fila: Columnas) => codigoDeError(insertar(rol, 'faltas_entrenador', esc.A.id, fila));
    expect(await insertarFalta(filaDeFalta(esc.c1))).toBeUndefined();

    expect(await insertarFalta(filaDeFalta(esc.c1, { entrenador_id: esc.e2.id }))).toBe('23505');
    expect(await insertarFalta(filaDeFalta(esc.c1, { fecha: LUNES_SIGUIENTE }))).toBeUndefined();
    expect(await insertarFalta(filaDeFalta(esc.c2))).toBeUndefined();
  });

  const MANUAL = { metodo: 'MANUAL', motivo: 'Olvidó su celular' };
  const REEMPLAZO = { ...MANUAL, tipo: 'REEMPLAZO', estado_llegada: null };

  it.each<[string, Columnas]>([
    ['a mano sin motivo', { metodo: 'MANUAL', motivo: null }],
    ['a mano con un motivo de 2 caracteres', { ...MANUAL, motivo: 'no' }],
    ['a mano con un motivo de 201 caracteres', { ...MANUAL, motivo: 'a'.repeat(201) }],
    ['por QR de reemplazo', { tipo: 'REEMPLAZO', estado_llegada: null }],
    ['por QR con motivo', { motivo: 'Olvidó su celular' }],
    ['un reemplazo puntual', { ...REEMPLAZO, estado_llegada: 'PUNTUAL' }],
    ['un reemplazo tarde', { ...REEMPLAZO, estado_llegada: 'TARDE' }],
    ['sin clave y sin ser una seguida', { clave_idempotencia: null }],
    ['anulada solo con la fecha', { anulada_en: new Date('2027-03-08T23:00:00Z') }],
    ['anulada solo con el motivo', { motivo_anulacion: 'Se leyó a otro' }],
  ])('CHECK: %s responde 23514', async (_nombre, sobre) => {
    expect(await insertarEn(filaDeAsistencia(esc, esc.c1, sobre))).toBe('23514');
  });

  it.each<[string, Columnas]>([
    ['a mano con un motivo de 3 caracteres', { ...MANUAL, motivo: 'ola' }],
    ['a mano con un motivo de 200 caracteres', { ...MANUAL, motivo: 'a'.repeat(200) }],
    ['un reemplazo a mano sin puntual ni tarde', REEMPLAZO],
  ])('CHECK: %s se acepta', async (_nombre, sobre) => {
    expect(await insertarEn(filaDeAsistencia(esc, esc.c1, sobre))).toBeUndefined();
  });

  it('CHECK: una seguida va sin clave y con continua_de', async () => {
    const origen = filaDeAsistencia(esc, esc.c1);
    expect(await insertarEn(origen)).toBeUndefined();

    expect(
      await insertarEn(filaDeAsistencia(esc, esc.c2, { clave_idempotencia: null, continua_de: origen['id'] })),
    ).toBeUndefined();
  });

  it('CHECK: una anulación a medias responde 23514', async () => {
    const fila = filaDeAsistencia(esc, esc.c1);
    await insertarEn(fila);

    for (const asignacion of [
      'anulada_en = now()',
      `anulada_en = now(), motivo_anulacion = 'Se leyó a otro'`,
      `anulada_en = now(), anulada_por = '${esc.secretaria.id}'`,
      `anulada_por = '${esc.secretaria.id}', motivo_anulacion = 'Se leyó a otro'`,
    ]) {
      const intento = ejecutarComo(
        rol,
        `UPDATE asistencias_entrenador SET ${asignacion} WHERE id = $1::uuid`,
        [fila['id']],
        { academiaId: esc.A.id },
      );
      expect(await codigoDeError(intento), asignacion).toBe('23514');
    }
  });

  it('el QR: token de 43 caracteres base64url, único por academia y uno por entrenador', async () => {
    const qr = (academiaId: string, entrenadorId: string, token: string) =>
      codigoDeError(
        insertar(rol, 'qr_entrenadores', academiaId, {
          entrenador_id: entrenadorId,
          token,
          generado_en: enLima(LUNES, '10:00'),
        }),
      );
    const token = tokenAleatorio();
    expect(token).toMatch(FORMATO_TOKEN);

    for (const malo of [
      token.slice(1),
      `${token}a`,
      `+${token.slice(1)}`,
      `/${token.slice(1)}`,
      `=${token.slice(1)}`,
    ]) {
      expect(await qr(esc.A.id, esc.e1.id, malo), malo).toBe('23514');
    }
    expect(await qr(esc.A.id, esc.e1.id, token)).toBeUndefined();
    expect(await qr(esc.A.id, esc.e2.id, token)).toBe('23505');
    expect(await qr(esc.A.id, esc.e1.id, tokenAleatorio())).toBe('23505');
    expect(await qr(esc.B.id, esc.e1B.id, token)).toBeUndefined();
  });
});

describe('criterio 3: la migración da un QR a los entrenadores que ya existen', () => {
  function sqlDeLaMigracion(): string {
    const carpeta = path.resolve(__dirname, '..', '..', '..', 'prisma', 'migrations');
    const nombre = fs.readdirSync(carpeta).find((entrada) => /^\d+_asistencia_entrenadores$/.test(entrada));
    if (!nombre)
      throw new Error(
        'Falta la funcionalidad de la 035a: no existe la migración backend/prisma/migrations/<marca>_asistencia_entrenadores.',
      );
    return fs.readFileSync(path.join(carpeta, nombre, 'migration.sql'), 'utf8');
  }

  it('criterio 3: como dueño y con la RLS forzada, cada entrenador de A y de B (también el inactivo) recibe su token; los demás roles, no', async () => {
    const sql = sqlDeLaMigracion();
    const esc = await preparar();
    await ejecutarComo(
      'propietario',
      `UPDATE usuarios SET estado = 'INACTIVO' WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.A.id, esc.e2.id],
      { academiaId: esc.A.id },
    );
    const cliente = new pg.Client({ connectionString: urlPropietarioPruebas() });
    await cliente.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query("SET LOCAL lock_timeout = '10s'");
      // Se vuelve al estado de antes de la migración (todo dentro de la transacción, que se revierte al final).
      const { rows: funciones } = await cliente.query<{ funcion: string }>(
        `SELECT DISTINCT tgfoid::regprocedure::text AS funcion FROM pg_trigger
          WHERE tgrelid = 'public.asistencias_entrenador'::regclass AND NOT tgisinternal`,
      );
      await cliente.query('DROP TABLE asistencias_entrenador, faltas_entrenador, qr_entrenadores');
      for (const { funcion } of funciones) await cliente.query(`DROP FUNCTION ${funcion}`);
      await cliente.query('DROP TYPE tipo_asistencia_entrenador');

      await cliente.query(sql);

      const leer = async (academiaId: string) => {
        await cliente.query("SELECT set_config('app.academia_id', $1, true)", [academiaId]);
        const { rows } = await cliente.query<{ entrenador_id: string; token: string }>(
          'SELECT entrenador_id, token FROM qr_entrenadores WHERE academia_id = $1::uuid',
          [academiaId],
        );
        return rows;
      };
      const deA = await leer(esc.A.id);
      const deB = await leer(esc.B.id);

      expect(deA.map((f) => f.entrenador_id).sort()).toEqual([esc.e1.id, esc.e2.id].sort());
      expect(deB.map((f) => f.entrenador_id)).toEqual([esc.e1B.id]);
      const tokens = [...deA, ...deB].map((f) => f.token);
      for (const token of tokens) {
        expect(token).toMatch(FORMATO_TOKEN);
        expect(Buffer.from(token, 'base64url')).toHaveLength(32);
      }
      expect(new Set(tokens).size).toBe(3);
    } finally {
      await cliente.query('ROLLBACK').catch(() => undefined);
      await cliente.end();
    }
  });
});
