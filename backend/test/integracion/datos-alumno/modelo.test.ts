// spec: 042-edicion-datos-alumno (pruebas protegidas)
// Actualizada por la 036b (spec 036-auditoria-avanzada, criterio 22 y «Pruebas protegidas existentes que cambian», aprobada por Bryan el 27/12/2026): `cambios_datos_alumno` suma las columnas
// calculadas `valores_antes_visibles` y `valores_despues_visibles` (jsonb, opcionales) y la app pasa de leer cinco columnas a siete. No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  AL_ACTUALIZAR,
  ANTES,
  columnasDe,
  indicesDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  politicasDe,
  POR_FILA,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import {
  type AlumnoSembrado042,
  crearEscenario042,
  filasDelAlumno,
  sembrarAlumno042,
} from '../../utilidades/datos-alumno-042';
import type { EscenarioInscripcion } from '../../utilidades/inscripciones';
import { problemasDeLaPolitica } from '../../utilidades/politicas';
import { dniInventado, leerUsuario, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterios 1 (privilegios y guardas), 2 (`cambios_datos_alumno`) y 3 (consentimientos en recepción), directo en PostgreSQL con el rol de la app.
// Las listas exactas de privilegios de las tablas que ya existían las fijan las pruebas protegidas anteriores que la 042 actualiza.

type Rol = 'propietario' | 'app';

const comoRol = (rol: Rol, academiaId: string, sql: string, parametros: unknown[] = []) =>
  ejecutarComo(rol, sql, parametros, { academiaId });

describe('criterio 1: los dos triggers', () => {
  it.each(['alumnos', 'usuarios'])(
    'criterio 1: %s tiene un trigger BEFORE UPDATE por fila, con función SECURITY INVOKER y search_path fijo',
    async (tabla) => {
      const triggers = await triggersDe(tabla);

      expect(triggers.length, `falta el trigger de la 042 en ${tabla}`).toBeGreaterThanOrEqual(1);
      expect(
        triggers.some((t) => (t.tipo & (POR_FILA | ANTES | AL_ACTUALIZAR)) === (POR_FILA | ANTES | AL_ACTUALIZAR)),
      ).toBe(true);
      for (const t of triggers) {
        expect(t.habilitado, t.nombre).toBe('O');
        expect(t.security_definer, `${t.funcion}: SECURITY INVOKER`).toBe(false);
        expect(
          (t.configuracion ?? []).some((valor) => valor.startsWith('search_path=')),
          `${t.funcion}: search_path fijo`,
        ).toBe(true);
      }
    },
  );
});

describe('criterio 1: lo que la app puede y no puede cambiar en un alumno y en su cuenta', () => {
  let e: EscenarioInscripcion;
  let x: AlumnoSembrado042;
  let cuenta: UsuarioDePrueba;

  beforeEach(async () => {
    e = await crearEscenario042();
    x = await sembrarAlumno042(e);
    cuenta = x.cuenta as UsuarioDePrueba;
  });

  const comoApp = (sql: string, parametros: unknown[] = []) => comoRol('app', e.A.id, sql, parametros);
  const dniDelAlumno = async (id: string) => (await filasDelAlumno(e.A.id, id)).alumno?.['dni'];

  it.each(['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO'] as const)(
    'criterio 1: la app cambia el DNI de un alumno %s',
    async (estado) => {
      const alumno = await sembrarAlumno042(e, { estado });
      const nuevo = dniInventado();

      const resultado = await comoApp('UPDATE alumnos SET dni = $2 WHERE id = $1::uuid', [alumno.id, nuevo]);

      expect(resultado.rowCount).toBe(1);
      expect(await dniDelAlumno(alumno.id)).toBe(nuevo);
    },
  );

  it.each([
    ['con solicitud pendiente', {}],
    ['sin solicitud', { solicitud: 'ninguna' as const }],
  ])('criterio 1: cambiar el DNI de un CLIENTE %s falla con 23514', async (_caso, opciones) => {
    const cliente = await sembrarAlumno042(e, { estado: 'CLIENTE', ...opciones });
    const nuevo = dniInventado();

    await expect(comoApp('UPDATE alumnos SET dni = $2 WHERE id = $1::uuid', [cliente.id, nuevo])).rejects.toMatchObject(
      { code: '23514', message: expect.not.stringContaining(nuevo) as unknown },
    );

    expect(await dniDelAlumno(cliente.id)).toBe(cliente.dni);
  });

  it('criterio 1: la app cambia los nombres y apellidos de una cuenta ALUMNO sin tocar version_token', async () => {
    await comoApp("UPDATE usuarios SET nombres = 'Otra', apellidos = 'Persona Nueva' WHERE id = $1::uuid", [cuenta.id]);

    expect(await leerUsuario(e.A.id, cuenta.id)).toMatchObject({
      nombres: 'Otra',
      apellidos: 'Persona Nueva',
      version_token: 0,
    });
  });

  it('criterio 1: la app cambia el DNI de una cuenta ALUMNO si a la vez sube su version_token', async () => {
    const nuevo = dniInventado();

    await comoApp('UPDATE usuarios SET dni = $2, version_token = version_token + 1 WHERE id = $1::uuid', [
      cuenta.id,
      nuevo,
    ]);

    expect(await leerUsuario(e.A.id, cuenta.id)).toMatchObject({ dni: nuevo, version_token: 1 });
  });

  it.each([
    ['sin tocar version_token', 'UPDATE usuarios SET dni = $2 WHERE id = $1::uuid'],
    [
      'dejando la misma version_token',
      'UPDATE usuarios SET dni = $2, version_token = version_token WHERE id = $1::uuid',
    ],
    ['bajando version_token', 'UPDATE usuarios SET dni = $2, version_token = version_token - 1 WHERE id = $1::uuid'],
  ])('criterio 1: cambiar el DNI de una cuenta ALUMNO %s falla con 23514', async (_caso, sql) => {
    await comoRol('propietario', e.A.id, 'UPDATE usuarios SET version_token = 3 WHERE id = $1::uuid', [cuenta.id]);
    const nuevo = dniInventado();

    await expect(comoApp(sql, [cuenta.id, nuevo])).rejects.toMatchObject({
      code: '23514',
      message: expect.not.stringContaining(nuevo) as unknown,
    });

    expect(await leerUsuario(e.A.id, cuenta.id)).toMatchObject({ dni: x.dni, version_token: 3 });
  });

  it.each(['ADMIN', 'SECRETARIA', 'ENTRENADOR'] as const)(
    'criterio 1: cambiar el DNI, los nombres o los apellidos de una cuenta %s falla con 23514, también subiendo version_token',
    async (rol) => {
      const personal = { ADMIN: e.adminA, SECRETARIA: e.secretariaA, ENTRENADOR: e.entrenadorA }[rol];
      const antes = await leerUsuario(e.A.id, personal.id);
      const intentos: [string, unknown[]][] = [
        ['UPDATE usuarios SET dni = $2, version_token = version_token + 1 WHERE id = $1::uuid', [dniInventado()]],
        ['UPDATE usuarios SET nombres = $2 WHERE id = $1::uuid', ['Cambiado']],
        ['UPDATE usuarios SET apellidos = $2 WHERE id = $1::uuid', ['Cambiado']],
        ['UPDATE usuarios SET nombres = $2, version_token = version_token + 1 WHERE id = $1::uuid', ['Cambiado']],
      ];

      for (const [sql, valores] of intentos) {
        await expect(comoApp(sql, [personal.id, ...valores]), sql).rejects.toMatchObject({ code: '23514' });
      }

      expect(await leerUsuario(e.A.id, personal.id)).toEqual(antes);
    },
  );

  it('criterio 1 (control): el rol, la academia, el id y creado_en de la cuenta y del alumno siguen en 42501', async () => {
    const intentos: [string, unknown[]][] = [
      ["UPDATE usuarios SET rol = 'ADMIN' WHERE id = $1::uuid", [cuenta.id]],
      ['UPDATE usuarios SET academia_id = $2::uuid WHERE id = $1::uuid', [cuenta.id, e.B.id]],
      ['UPDATE usuarios SET id = gen_random_uuid() WHERE id = $1::uuid', [cuenta.id]],
      ['UPDATE usuarios SET creado_en = now() WHERE id = $1::uuid', [cuenta.id]],
      ['UPDATE alumnos SET academia_id = $2::uuid WHERE id = $1::uuid', [x.id, e.B.id]],
      ['UPDATE alumnos SET id = gen_random_uuid() WHERE id = $1::uuid', [x.id]],
      ['UPDATE alumnos SET creado_en = now() WHERE id = $1::uuid', [x.id]],
    ];

    for (const [sql, parametros] of intentos) {
      await expect(comoApp(sql, parametros), sql).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('criterio 1 (control): el dueño de las tablas no está limitado por las guardas', async () => {
    const cliente = await sembrarAlumno042(e, { estado: 'CLIENTE' });
    const nuevo = dniInventado();

    await comoRol('propietario', e.A.id, "UPDATE usuarios SET nombres = 'Renombrada' WHERE id = $1::uuid", [
      e.secretariaA.id,
    ]);
    await comoRol('propietario', e.A.id, 'UPDATE alumnos SET dni = $2 WHERE id = $1::uuid', [cliente.id, nuevo]);

    expect((await leerUsuario(e.A.id, e.secretariaA.id))?.nombres).toBe('Renombrada');
    expect(await dniDelAlumno(cliente.id)).toBe(nuevo);
  });
});

const TABLA = 'cambios_datos_alumno';

async function exigirTabla(): Promise<void> {
  const { rows } = await ejecutarComo('propietario', 'SELECT pg_catalog.to_regclass($1) IS NOT NULL AS existe', [
    `public.${TABLA}`,
  ]);
  expect((rows[0] as { existe: boolean }).existe, `Falta la funcionalidad de la 042: la tabla ${TABLA} no existe`).toBe(
    true,
  );
}

describe('criterio 2: la forma de cambios_datos_alumno', () => {
  beforeEach(exigirTabla);

  it('criterio 2: columnas y tipos, todas obligatorias', async () => {
    const columnas = [...(await columnasDe(TABLA)).values()].map((c) => [c.columna, c.tipo, c.obligatoria]);

    expect(columnas).toEqual([
      ['academia_id', 'uuid', true],
      ['alumno_id', 'uuid', true],
      ['auditoria_id', 'uuid', true],
      ['creado_en', expect.stringMatching(/^timestamp(\(\d\))? with time zone$/) as unknown, true],
      ['id', 'uuid', true],
      ['valores_antes', 'jsonb', true],
      ['valores_antes_visibles', 'jsonb', false],
      ['valores_despues', 'jsonb', true],
      ['valores_despues_visibles', 'jsonb', false],
    ]);
  });

  it('criterio 2: RLS activada y forzada, con políticas solo de SELECT e INSERT en la forma del criterio 132 de 001', async () => {
    expect(await rlsDe(TABLA)).toEqual([{ activada: true, forzada: true }]);
    const politicas = await politicasDe(TABLA);
    expect(politicas.map((p) => p.comando).sort()).toEqual(['a', 'r']);
    expect(politicas.every((p) => p.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
  });

  it('criterio 2: llaves compuestas a alumnos y a auditoria, sin cascada; única por entrada de auditoría; índice por alumno', async () => {
    expect(await llavesCompuestasDe(TABLA)).toEqual([
      'academia_id,alumno_id->alumnos(academia_id,id)',
      'academia_id,auditoria_id->auditoria(academia_id,id)',
    ]);
    for (const llave of await llavesForaneasDe(TABLA)) expect(['a', 'r'], llave.nombre).toContain(llave.al_borrar);
    const indices = await indicesDe(TABLA);
    const unicos = indices.filter((i) => i.unico && i.parcial === null).map((i) => i.columnas.join(','));
    expect(unicos).toContain('academia_id,id');
    expect(unicos).toContain('academia_id,auditoria_id');
    expect(indices.map((i) => i.columnas.join(','))).toContain('academia_id,alumno_id,creado_en');
  });

  it('criterio 2: la app tiene INSERT de la tabla y ningún otro privilegio de tabla entera', async () => {
    expect(await privilegiosDeTabla(TABLA)).toEqual({
      SELECT: false,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 2: la app tiene SELECT solo de id, academia_id, auditoria_id, alumno_id, creado_en y las dos columnas sin salud (036b), y ningún UPDATE ni REFERENCES de columna', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.attname::text AS columna,
              pg_catalog.has_column_privilege('aquagestion_app'::name, a.attrelid, a.attnum, 'SELECT') AS lee,
              pg_catalog.has_column_privilege('aquagestion_app'::name, a.attrelid, a.attnum, 'UPDATE') AS cambia,
              pg_catalog.has_column_privilege('aquagestion_app'::name, a.attrelid, a.attnum, 'REFERENCES') AS referencia
         FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = 'public.cambios_datos_alumno'::regclass AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attname`,
    );
    const filas = rows as { columna: string; lee: boolean; cambia: boolean; referencia: boolean }[];

    expect(filas.filter((f) => f.lee).map((f) => f.columna)).toEqual([
      'academia_id',
      'alumno_id',
      'auditoria_id',
      'creado_en',
      'id',
      'valores_antes_visibles',
      'valores_despues_visibles',
    ]);
    expect(filas.filter((f) => f.cambia || f.referencia)).toEqual([]);
  });
});

describe('criterio 2: lo que la app puede hacer con cambios_datos_alumno', () => {
  let e: EscenarioInscripcion;
  let xa: AlumnoSembrado042;
  let xb: AlumnoSembrado042;

  beforeAll(async () => {
    e = await crearEscenario042();
    xa = await sembrarAlumno042(e);
    xb = await sembrarAlumno042(e, { academia: 'B' });
  });
  beforeEach(exigirTabla);

  async function entradaDeAuditoria(academiaId: string, alumnoId: string): Promise<string> {
    const id = randomUUID();
    await comoRol(
      'propietario',
      academiaId,
      `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad, entidad_id)
       VALUES ($1::uuid, $2::uuid, now(), 'SISTEMA', 'ALUMNO_DATOS_EDITADOS', 'alumno', $3)`,
      [id, academiaId, alumnoId],
    );
    return id;
  }

  interface Fila {
    academiaId?: string;
    alumnoId: string;
    auditoriaId: string;
    antes?: string;
    despues?: string;
  }

  const SQL_INSERTAR = `INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::jsonb, $6::jsonb, now())`;

  const parametros = (fila: Fila): unknown[] => [
    randomUUID(),
    fila.academiaId ?? e.A.id,
    fila.auditoriaId,
    fila.alumnoId,
    fila.antes ?? '{"alumno.telefono": "987654321"}',
    fila.despues ?? '{"alumno.telefono": "911111111"}',
  ];

  const insertar = (rol: Rol, fila: Fila, sufijo = '') =>
    comoRol(rol, e.A.id, `${SQL_INSERTAR} ${sufijo}`, parametros(fila));

  async function filaDeApp(): Promise<{ alumnoId: string; auditoriaId: string }> {
    const fila = { alumnoId: xa.id, auditoriaId: await entradaDeAuditoria(e.A.id, xa.id) };
    await insertar('app', fila);
    return fila;
  }

  it('criterio 2: la app inserta una fila y lee sus cinco columnas sin valores', async () => {
    const { auditoriaId } = await filaDeApp();

    const { rows } = await comoRol(
      'app',
      e.A.id,
      'SELECT id, academia_id, auditoria_id, alumno_id, creado_en FROM cambios_datos_alumno WHERE auditoria_id = $1::uuid',
      [auditoriaId],
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ academia_id: e.A.id, alumno_id: xa.id, auditoria_id: auditoriaId });
  });

  it('criterio 2: como app, leer los valores, SELECT *, UPDATE, DELETE y TRUNCATE fallan con 42501', async () => {
    await filaDeApp();
    const intentos = [
      'SELECT valores_antes FROM cambios_datos_alumno',
      'SELECT valores_despues FROM cambios_datos_alumno',
      'SELECT * FROM cambios_datos_alumno',
      "SELECT id FROM cambios_datos_alumno WHERE valores_antes ? 'alumno.telefono'",
      'SELECT pg_catalog.to_jsonb(t) FROM cambios_datos_alumno t',
      'UPDATE cambios_datos_alumno SET valores_antes = \'{"a": 1}\'::jsonb',
      'UPDATE cambios_datos_alumno SET creado_en = now()',
      'DELETE FROM cambios_datos_alumno',
      'TRUNCATE cambios_datos_alumno',
    ];

    for (const sql of intentos) {
      await expect(comoRol('app', e.A.id, sql), sql).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('criterio 2: como app, un INSERT con RETURNING de los valores falla con 42501', async () => {
    for (const sufijo of ['RETURNING *', 'RETURNING valores_antes', 'RETURNING valores_despues']) {
      const fila = { alumnoId: xa.id, auditoriaId: await entradaDeAuditoria(e.A.id, xa.id) };
      await expect(insertar('app', fila, sufijo), sufijo).rejects.toMatchObject({ code: '42501' });
    }
  });

  it.each(['app', 'propietario'] as const)(
    'criterio 2: como %s, una entrada o un alumno de otra academia falla con 23503 o 42501',
    async (rol) => {
      const propia = await entradaDeAuditoria(e.A.id, xa.id);
      const ajena = await entradaDeAuditoria(e.B.id, xb.id);
      const codigo = { code: expect.stringMatching(/^(23503|42501)$/) as unknown };

      await expect(insertar(rol, { alumnoId: xa.id, auditoriaId: ajena })).rejects.toMatchObject(codigo);
      await expect(insertar(rol, { alumnoId: xb.id, auditoriaId: propia })).rejects.toMatchObject(codigo);
    },
  );

  it('criterio 2: en contexto de A la app no inserta filas de B, y B no ve las de A', async () => {
    const { auditoriaId } = await filaDeApp();
    const ajena = await entradaDeAuditoria(e.B.id, xb.id);

    await expect(insertar('app', { academiaId: e.B.id, alumnoId: xb.id, auditoriaId: ajena })).rejects.toMatchObject({
      code: '42501',
    });
    const sql = 'SELECT id FROM cambios_datos_alumno WHERE auditoria_id = $1::uuid';
    expect((await comoRol('app', e.B.id, sql, [auditoriaId])).rows).toEqual([]);
    expect((await ejecutarComo('app', sql, [auditoriaId])).rows).toEqual([]);
  });

  it('criterio 2: una segunda fila para la misma entrada de auditoría falla con 23505', async () => {
    const fila = await filaDeApp();

    await expect(insertar('app', fila)).rejects.toMatchObject({ code: '23505' });
  });

  it.each([['{}'], ['[]'], ['"texto"'], ['null'], ['7']])(
    'criterio 2: valores_antes o valores_despues igual a %s (no es un objeto con datos) falla con 23514',
    async (valor) => {
      for (const columna of ['antes', 'despues'] as const) {
        const fila = { alumnoId: xa.id, auditoriaId: await entradaDeAuditoria(e.A.id, xa.id), [columna]: valor };
        await expect(insertar('app', fila), columna).rejects.toMatchObject({ code: '23514' });
      }
    },
  );
});

describe('criterio 3: consentimientos registrados en recepción', () => {
  let e: EscenarioInscripcion;
  let x: AlumnoSembrado042;

  beforeAll(async () => {
    e = await crearEscenario042();
    x = await sembrarAlumno042(e);
  });

  const insertar = (
    tipo: string,
    aceptado: boolean,
    origen: { solicitudId?: string | null; registradoPor?: string | null },
  ) =>
    comoRol(
      'app',
      e.A.id,
      `INSERT INTO consentimientos (id, academia_id, alumno_id, solicitud_id, registrado_por, tipo, version, aceptado_en, ip, otorgado_por, aceptado)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::tipo_consentimiento, 'v1-prueba', now(), '203.0.113.7'::inet,
               'APODERADO'::otorgante_consentimiento, $7::boolean)`,
      [randomUUID(), e.A.id, x.id, origen.solicitudId ?? null, origen.registradoPor ?? null, tipo, aceptado],
    );

  const enRecepcion = () => ({ registradoPor: e.secretariaA.id });

  it('criterio 3: se retiró el CHECK consentimientos_recepcion_solo_imagen y sigue consentimientos_origen', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT conname FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.consentimientos'::regclass AND contype = 'c'
          AND conname IN ('consentimientos_origen', 'consentimientos_recepcion_solo_imagen', 'consentimientos_obligatorios_aceptados')
        ORDER BY conname`,
    );

    expect((rows as { conname: string }[]).map((r) => r.conname)).toEqual([
      'consentimientos_obligatorios_aceptados',
      'consentimientos_origen',
    ]);
  });

  it.each(['DATOS_PERSONALES', 'DESLINDE'])(
    'criterio 3: la app registra en recepción un %s aceptado por el apoderado',
    async (tipo) => {
      const resultado = await insertar(tipo, true, enRecepcion());

      expect(resultado.rowCount).toBe(1);
    },
  );

  it.each(['DATOS_PERSONALES', 'DESLINDE'])(
    'criterio 3 (control): un %s con aceptado = false sigue fallando con 23514',
    async (tipo) => {
      await expect(insertar(tipo, false, enRecepcion())).rejects.toMatchObject({ code: '23514' });
    },
  );

  it('criterio 3 (control): consentimientos_origen sigue, IMAGEN puede no aceptarse y no hay UPDATE ni DELETE', async () => {
    await expect(insertar('DATOS_PERSONALES', true, {})).rejects.toMatchObject({ code: '23514' });
    await expect(
      insertar('DESLINDE', true, { solicitudId: x.solicitudId, registradoPor: e.secretariaA.id }),
    ).rejects.toMatchObject({ code: '23514' });
    expect((await insertar('IMAGEN', false, enRecepcion())).rowCount).toBe(1);
    for (const sql of ['UPDATE consentimientos SET aceptado = true', 'DELETE FROM consentimientos']) {
      await expect(comoRol('app', e.A.id, sql), sql).rejects.toMatchObject({ code: '42501' });
    }
  });
});
