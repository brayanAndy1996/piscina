// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_BORRAR,
  columnasDe,
  indicesDe,
  llavesForaneasDe,
  politicasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  type AlumnoDeRecuperables,
  AUTORIZADA_EN,
  exigirTablaDeRecuperables,
  type FilaHabilitacion,
  leerHabilitaciones,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { ejecutarTransaccion } from '../../utilidades/pagos';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 1 (crítico, HU-35, RN-23, D-23), en lo que dice la tabla y sus restricciones: la migración `<marca>_clases_recuperables` crea el tipo `estado_clase_recuperable` (`VIGENTE`, `ANULADA`) y la tabla `clases_recuperables` con sus columnas, únicos, llaves compuestas sin cascada, `CHECK`, RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` (sin `DELETE`) y `aquagestion_app` con `SELECT`, `INSERT` y `UPDATE` solo de `usadas`,
// `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`. Se prueba como app y como dueño: cada `CHECK` con su borde, el único parcial y la clave de idempotencia, otra academia (23503) y lo que no puede la app (42501). Las reglas del trigger `clases_recuperables_coherente` están en `modelo-triggers.test.ts`.
// Lecturas estrictas elegidas: (1) lo de catálogo se lee del catálogo; el comportamiento, como dueño y como app, y la RLS solo como app; (2) las llaves se comparan por pares columna -> columna, sin depender del orden de las columnas; (3) un trigger `BEFORE` corre antes que los `CHECK`, así que cada borde de un `CHECK` se prueba con una fila que el trigger acepta (matrícula `FINALIZADA` con las clases no usadas suficientes) y se exige 23514 con una restricción que no es el trigger; los bordes de `usadas` (que el trigger rechaza antes, porque al insertar es 0
// y al actualizar solo sube de uno en uno) se prueban como dueño con el trigger apagado dentro de una transacción que no se confirma si la fila se rechaza; (4) con una matrícula de otro alumno la fila llega a la llave compuesta (23503) o la rechaza antes el trigger (23514): se exige solo que no se inserte; (5) una fila de otra academia con el contexto de A se rechaza por la RLS (42501), por el trigger o por la llave: se exige solo que no se inserte.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];
const TABLA = 'clases_recuperables';
const TRIGGER = 'clases_recuperables_coherente';

describe('criterio 1: la tabla existe', () => {
  it('criterio 1: clases_recuperables y estado_clase_recuperable están en public (la migración de la 018a está aplicada)', async () => {
    await exigirTablaDeRecuperables();
  });

  it('criterio 1: el tipo estado_clase_recuperable tiene exactamente VIGENTE y ANULADA', async () => {
    await exigirTablaDeRecuperables();
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel::text AS valor FROM pg_catalog.pg_enum e
        WHERE e.enumtypid = 'public.estado_clase_recuperable'::regtype ORDER BY e.enumsortorder`,
    );

    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual(['VIGENTE', 'ANULADA']);
  });
});

describe('criterio 1: columnas, claves, únicos, llaves y CHECK', () => {
  beforeEach(exigirTablaDeRecuperables);

  it('criterio 1: tiene las columnas de la spec con su tipo y su nulabilidad, y su id nace con gen_random_uuid()', async () => {
    const columnas = await columnasDe(TABLA);
    const marca = /^timestamp(\(3\))? with time zone$/;
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      alumno_id: { tipo: /^uuid$/, obligatoria: true },
      matricula_origen_id: { tipo: /^uuid$/, obligatoria: true },
      cantidad: { tipo: /^smallint$/, obligatoria: true },
      usadas: { tipo: /^smallint$/, obligatoria: true },
      fecha_limite: { tipo: /^date$/, obligatoria: true },
      motivo: { tipo: /^text$/, obligatoria: true },
      estado: { tipo: /^(public\.)?estado_clase_recuperable$/, obligatoria: true },
      autorizado_por: { tipo: /^uuid$/, obligatoria: true },
      autorizado_en: { tipo: marca, obligatoria: true },
      anulado_por: { tipo: /^uuid$/, obligatoria: false },
      anulado_en: { tipo: marca, obligatoria: false },
      motivo_anulacion: { tipo: /^text$/, obligatoria: false },
      clave_idempotencia: { tipo: /^uuid$/, obligatoria: true },
      actualizado_en: { tipo: marca, obligatoria: true },
    };

    for (const [nombre, regla] of Object.entries(esperado)) {
      const columna = columnas.get(nombre);
      expect(columna, `falta la columna ${nombre}`).toBeDefined();
      expect(columna?.tipo, `tipo de ${nombre}`).toMatch(regla.tipo);
      expect(columna?.obligatoria, `${nombre} obligatoria`).toBe(regla.obligatoria);
    }
    expect(columnas.get('id')?.por_defecto).toMatch(/gen_random_uuid\(\)/);
    expect(columnas.get('usadas')?.por_defecto, 'usadas nace en 0').toMatch(/^0$/);
    const demas = [...columnas.values()].filter(
      (columna) => !(columna.columna in esperado) && columna.obligatoria && columna.por_defecto === null,
    );
    expect(
      demas.map((columna) => columna.columna),
      'columnas obligatorias que la spec no pide',
    ).toEqual([]);
  });

  it('criterio 1: tiene su clave primaria (id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const indices = await indicesDe(TABLA);
    const haciaAcademias = (await llavesForaneasDe(TABLA)).filter((llave) => llave.destino === 'academias');

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 1: tiene los únicos (academia_id, id), (academia_id, id, alumno_id) y clases_recuperables_academia_id_clave_idempotencia_key', async () => {
    const unicos = (await indicesDe(TABLA)).filter((i) => i.unico && !i.primaria);

    expect(
      unicos.some((i) => i.parcial === null && i.columnas.join(',') === 'academia_id,id'),
      'falta UNIQUE (academia_id, id)',
    ).toBe(true);
    expect(
      unicos.some((i) => i.parcial === null && i.columnas.join(',') === 'academia_id,id,alumno_id'),
      'falta UNIQUE (academia_id, id, alumno_id)',
    ).toBe(true);
    const clave = unicos.find((i) => i.nombre === 'clases_recuperables_academia_id_clave_idempotencia_key');
    expect(clave, 'falta clases_recuperables_academia_id_clave_idempotencia_key').toBeDefined();
    expect(clave?.columnas).toEqual(['academia_id', 'clave_idempotencia']);
    expect(clave?.parcial).toBeNull();
    expect(
      unicos.some((i) => i.columnas.join(',') === 'id'),
      'id no puede ser único global',
    ).toBe(false);
  });

  it("criterio 1: tiene el único parcial clases_recuperables_una_por_matricula_key sobre (academia_id, matricula_origen_id) WHERE estado = 'VIGENTE'", async () => {
    const unico = (await indicesDe(TABLA)).find((i) => i.nombre === 'clases_recuperables_una_por_matricula_key');

    expect(unico, 'falta clases_recuperables_una_por_matricula_key').toBeDefined();
    expect(unico?.unico).toBe(true);
    expect(unico?.columnas).toEqual(['academia_id', 'matricula_origen_id']);
    expect(unico?.parcial, "único parcial WHERE estado = 'VIGENTE'").toMatch(
      /\(?\s*\(?"?estado"?\)?(::text)?\s*=\s*'VIGENTE'(::\w+)?\s*\)?/,
    );
  });

  it('criterio 1: las llaves hacia otras tablas son compuestas con academia_id (alumnos, matrículas del mismo alumno y usuarios: autorizado_por y anulado_por) y ninguna borra en cascada', async () => {
    const llaves = (await llavesForaneasDe(TABLA))
      .filter((llave) => llave.destino !== 'academias')
      .map((llave) => {
        const pares = llave.columnas.map((columna, i) => `${columna}->${llave.destinos[i] ?? '?'}`).sort();
        return `${llave.destino}: ${pares.join(',')}`;
      })
      .sort();

    expect(llaves).toEqual(
      [
        'alumnos: academia_id->academia_id,alumno_id->id',
        'matriculas: academia_id->academia_id,alumno_id->alumno_id,matricula_origen_id->id',
        'usuarios: academia_id->academia_id,autorizado_por->id',
        'usuarios: academia_id->academia_id,anulado_por->id',
      ].sort(),
    );
    for (const llave of await llavesForaneasDe(TABLA)) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 1: tiene CHECK sobre cantidad, usadas, motivo, fecha_limite y la anulación', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.clases_recuperables'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of [
      'cantidad',
      'usadas',
      'motivo',
      'fecha_limite',
      'autorizado_en',
      'anulado_por',
      'anulado_en',
      'motivo_anulacion',
    ]) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 1: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablaDeRecuperables);

  it('criterio 1: clases_recuperables tiene la RLS activada y forzada', async () => {
    expect(await rlsDe(TABLA)).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe(TABLA);

    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
    for (const politica of politicas) {
      expect(`${politica.usando ?? ''} ${politica.comprobando ?? ''}`).toMatch(
        /academia_id\s*=\s*\(?\s*(SELECT )?\s*app_academia_actual\(\)/,
      );
    }
  });
});

describe('criterio 1: privilegios exactos de aquagestion_app sobre clases_recuperables', () => {
  beforeEach(exigirTablaDeRecuperables);

  it('criterio 1: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla(TABLA)).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 1: la app puede cambiar exactamente usadas, estado, anulado_por, anulado_en, motivo_anulacion y actualizado_en', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna(TABLA);

    expect(columnas).toBeGreaterThanOrEqual(16);
    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'anulado_en', 'anulado_por', 'estado', 'motivo_anulacion', 'usadas'].sort(),
    );
    for (const nunca of [
      'id',
      'academia_id',
      'alumno_id',
      'matricula_origen_id',
      'cantidad',
      'fecha_limite',
      'motivo',
      'autorizado_por',
      'autorizado_en',
      'clave_idempotencia',
    ]) {
      expect(actualizables, `${nunca} no se actualiza`).not.toContain(nunca);
    }
    expect(conReferences).toEqual([]);
  });

  it('criterio 1: la tabla no tiene triggers de DELETE y tiene clases_recuperables_coherente (BEFORE INSERT OR UPDATE, por fila, SECURITY INVOKER, search_path fijo y sin EXECUTE para PUBLIC)', async () => {
    const triggers = await triggersDe(TABLA);
    for (const trigger of triggers) {
      expect(trigger.tipo & AL_BORRAR, `${trigger.nombre} no es de DELETE`).toBeFalsy();
    }
    const coherente = triggers.find((trigger) => trigger.nombre === TRIGGER);

    expect(coherente, `falta el trigger ${TRIGGER}`).toBeDefined();
    expect(coherente!.tipo & 1, 'por fila').toBeTruthy();
    expect(coherente!.tipo & 2, 'BEFORE').toBeTruthy();
    expect(coherente!.tipo & 4, 'INSERT').toBeTruthy();
    expect(coherente!.tipo & 16, 'UPDATE').toBeTruthy();
    expect(coherente!.habilitado).toBe('O');
    expect(coherente!.security_definer).toBe(false);
    expect(coherente!.configuracion ?? []).toContain('search_path=pg_catalog, public');
    expect(coherente!.ejecuta_public, 'REVOKE ALL … FROM PUBLIC').toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Comportamiento, como dueño y como app
// ---------------------------------------------------------------------------------------------------------------------

const TIPO_DE_COLUMNA: Record<string, string> = {
  id: 'uuid',
  academia_id: 'uuid',
  alumno_id: 'uuid',
  matricula_origen_id: 'uuid',
  cantidad: 'smallint',
  usadas: 'smallint',
  fecha_limite: 'date',
  motivo: 'text',
  estado: 'estado_clase_recuperable',
  autorizado_por: 'uuid',
  autorizado_en: 'timestamptz',
  anulado_por: 'uuid',
  anulado_en: 'timestamptz',
  motivo_anulacion: 'text',
  clave_idempotencia: 'uuid',
  actualizado_en: 'timestamptz',
};

type Columnas = Record<string, unknown>;

async function insertar(rol: RolPruebas, academiaId: string, columnas: Columnas): Promise<void> {
  const todas: Columnas = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarComo(
    rol,
    `INSERT INTO clases_recuperables (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    Object.values(todas),
    { academiaId },
  );
}

async function actualizar(rol: RolPruebas, academiaId: string, id: string, cambios: Columnas): Promise<void> {
  const nombres = Object.keys(cambios);
  const asignaciones = nombres.map((nombre, i) => `${nombre} = $${i + 3}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarComo(
    rol,
    `UPDATE clases_recuperables SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id, ...Object.values(cambios)],
    { academiaId },
  );
}

async function errorDe(operacion: Promise<unknown>): Promise<{ code?: string; constraint?: string } | undefined> {
  try {
    await operacion;
    return undefined;
  } catch (error) {
    return error as { code?: string; constraint?: string };
  }
}

const ANULADA_EN = '2026-12-01T16:00:00.000Z';
const OTRO_INSTANTE = '2026-12-02T16:00:00.000Z';

describe.each(ROLES)('criterio 1: CHECK, únicos y llaves de clases_recuperables, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperables);

  /** Un alumno de A con su matrícula de noviembre `FINALIZADA` (por defecto, 12 clases con 8 usadas: 4 no usadas). */
  const alumno = (opciones: Parameters<typeof sembrarAlumnoDeRecuperables>[1] = {}): Promise<AlumnoDeRecuperables> =>
    sembrarAlumnoDeRecuperables({ e }, opciones);

  /** Una fila válida de A para ese alumno: 2 clases hasta el 31/12/2026, autorizadas el 1/12/2026 (Lima). */
  const fila = (a: AlumnoDeRecuperables, sobre: Columnas = {}): Columnas => ({
    id: randomUUID(),
    alumno_id: a.alumnoId,
    matricula_origen_id: a.matriculaId,
    cantidad: 2,
    usadas: 0,
    fecha_limite: '2026-12-31',
    motivo: 'Enfermedad certificada por el médico',
    estado: 'VIGENTE',
    autorizado_por: e.adminA.id,
    autorizado_en: AUTORIZADA_EN.toISOString(),
    clave_idempotencia: randomUUID(),
    actualizado_en: AUTORIZADA_EN.toISOString(),
    ...sobre,
  });

  async function rechazada(columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerHabilitaciones(e.A.id)).length;
    await expect(insertar(rol, e.A.id, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerHabilitaciones(e.A.id)).toHaveLength(antes);
  }

  /** Rechazada con 23514 por un `CHECK` (la restricción no es el trigger de coherencia). */
  async function rechazadaPorUnCheck(columnas: Columnas): Promise<void> {
    const antes = (await leerHabilitaciones(e.A.id)).length;
    const error = await errorDe(insertar(rol, e.A.id, columnas));
    expect(error?.code, 'debía fallar con 23514').toBe('23514');
    expect(error?.constraint, 'por un CHECK y no por el trigger de coherencia').not.toBe(TRIGGER);
    expect(await leerHabilitaciones(e.A.id)).toHaveLength(antes);
  }

  const guardada = async (id: unknown): Promise<FilaHabilitacion | undefined> =>
    (await leerHabilitaciones(e.A.id)).find((h) => h.id === id);

  it('criterio 1: una fila válida se acepta, con el id y el estado que se dan, y la base fija usadas en 0 si no se da', async () => {
    const a = await alumno();
    const valida = fila(a);
    delete valida['usadas'];

    await insertar(rol, e.A.id, valida);

    expect(await guardada(valida['id'])).toMatchObject({
      alumno_id: a.alumnoId,
      matricula_origen_id: a.matriculaId,
      cantidad: 2,
      usadas: 0,
      fecha_limite: '2026-12-31',
      estado: 'VIGENTE',
      autorizado_por: e.adminA.id,
      anulado_por: null,
      anulado_en: null,
      motivo_anulacion: null,
    });
  });

  it('criterio 1: la base genera el id con gen_random_uuid() si no se da', async () => {
    const a = await alumno();
    const sinId = fila(a);
    delete sinId['id'];

    await insertar(rol, e.A.id, sinId);

    const filas = (await leerHabilitaciones(e.A.id)).filter((h) => h.alumno_id === a.alumnoId);
    expect(filas).toHaveLength(1);
    expect(filas[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('criterio 1: cantidad 0 y 51 se rechazan con 23514 (un CHECK), y 1 y 50 se aceptan', async () => {
    const grande = await alumno({ clasesTotales: 60, clasesUsadas: 0 });
    await rechazadaPorUnCheck(fila(grande, { cantidad: 0 }));
    await rechazadaPorUnCheck(fila(grande, { cantidad: 51 }));

    const uno = await alumno();
    const cincuenta = await alumno({ clasesTotales: 50, clasesUsadas: 0 });
    const filaUno = fila(uno, { cantidad: 1 });
    const filaCincuenta = fila(cincuenta, { cantidad: 50 });
    await insertar(rol, e.A.id, filaUno);
    await insertar(rol, e.A.id, filaCincuenta);

    expect((await guardada(filaUno['id']))?.cantidad).toBe(1);
    expect((await guardada(filaCincuenta['id']))?.cantidad).toBe(50);
  });

  it.each([
    ['de 2 caracteres', 'ab'],
    ['de 201 caracteres', 'a'.repeat(201)],
    ['de solo espacios', '     '],
    ['vacío', ''],
    ['de tres saltos de línea (ningún carácter visible)', '\n\n\n'],
  ])('criterio 1: un motivo %s se rechaza con 23514 (un CHECK)', async (_nombre, motivo) => {
    const a = await alumno();

    await rechazadaPorUnCheck(fila(a, { motivo }));
  });

  it.each([
    ['de 3 caracteres', 'abc'],
    ['de 200 caracteres', 'a'.repeat(200)],
  ])('criterio 1 (límite válido): un motivo %s se acepta', async (_nombre, motivo) => {
    const a = await alumno();
    const valida = fila(a, { motivo });

    await insertar(rol, e.A.id, valida);

    expect((await guardada(valida['id']))?.motivo).toBe(motivo);
  });

  it('criterio 1: una fecha límite posterior a 2100 se rechaza con 23514, y el 31/12/2100 se acepta', async () => {
    const a = await alumno();
    const b = await alumno();

    await rechazadaPorUnCheck(fila(a, { fecha_limite: '2101-01-01' }));
    const valida = fila(b, { fecha_limite: '2100-12-31' });
    await insertar(rol, e.A.id, valida);

    expect((await guardada(valida['id']))?.fecha_limite).toBe('2100-12-31');
  });

  it('criterio 1: la fecha límite no puede ser anterior a la fecha de Lima de autorizado_en (con 2026-12-01T04:59:59.999Z, que es el 30/11 en Lima: 29/11 no, 30/11 sí)', async () => {
    const antes = await alumno();
    const justo = await alumno();
    const instante = '2026-12-01T04:59:59.999Z';

    await rechazadaPorUnCheck(
      fila(antes, { autorizado_en: instante, actualizado_en: instante, fecha_limite: '2026-11-29' }),
    );
    const valida = fila(justo, { autorizado_en: instante, actualizado_en: instante, fecha_limite: '2026-11-30' });
    await insertar(rol, e.A.id, valida);

    expect((await guardada(valida['id']))?.fecha_limite).toBe('2026-11-30');
  });

  it('criterio 1: con autorizado_en 2026-12-01T05:00:00.000Z (1/12 en Lima), la fecha límite del 30/11 se rechaza y la del 1/12 se acepta', async () => {
    const antes = await alumno();
    const justo = await alumno();
    const instante = '2026-12-01T05:00:00.000Z';

    await rechazadaPorUnCheck(
      fila(antes, { autorizado_en: instante, actualizado_en: instante, fecha_limite: '2026-11-30' }),
    );
    const valida = fila(justo, { autorizado_en: instante, actualizado_en: instante, fecha_limite: '2026-12-01' });
    await insertar(rol, e.A.id, valida);

    expect((await guardada(valida['id']))?.fecha_limite).toBe('2026-12-01');
  });

  it('criterio 1: la matrícula de origen debe ser FINALIZADA: una VIGENTE o una CANCELADA se rechazan con 23514 por clases_recuperables_coherente', async () => {
    const vigente = await alumno({ estadoMatricula: 'VIGENTE' });
    const cancelada = await alumno({ estadoMatricula: 'CANCELADA' });

    await rechazada(fila(vigente), '23514', TRIGGER);
    await rechazada(fila(cancelada), '23514', TRIGGER);
  });

  it('criterio 1: la cantidad no puede pasar de las no usadas de la matrícula (4 se acepta, 5 se rechaza con 23514 por el trigger)', async () => {
    const a = await alumno();
    const b = await alumno();

    await rechazada(fila(a, { cantidad: 5 }), '23514', TRIGGER);
    const valida = fila(b, { cantidad: 4 });
    await insertar(rol, e.A.id, valida);

    expect((await guardada(valida['id']))?.cantidad).toBe(4);
  });

  it('criterio 1: con todas las clases usadas (no usadas 0) no se puede habilitar ni una', async () => {
    const a = await alumno({ clasesTotales: 12, clasesUsadas: 12 });

    await rechazada(fila(a, { cantidad: 1 }), '23514', TRIGGER);
  });

  it('criterio 1: la matrícula de origen de otro alumno no se acepta (23503 por la llave compuesta o 23514 por el trigger) y no se inserta', async () => {
    const dueno = await alumno();
    const otro = await alumno();
    const antes = (await leerHabilitaciones(e.A.id)).length;

    const error = await errorDe(insertar(rol, e.A.id, fila(otro, { matricula_origen_id: dueno.matriculaId })));

    expect(['23503', '23514'], 'otro alumno').toContain(error?.code);
    expect(await leerHabilitaciones(e.A.id)).toHaveLength(antes);
  });

  it('criterio 1: al insertar, el estado debe ser VIGENTE y usadas 0 (ANULADA o usadas 1 responden 23514 por el trigger)', async () => {
    const a = await alumno();
    const b = await alumno();

    await rechazada(
      fila(a, { estado: 'ANULADA', anulado_por: e.adminA.id, anulado_en: ANULADA_EN, motivo_anulacion: 'Por error' }),
      '23514',
      TRIGGER,
    );
    await rechazada(fila(b, { usadas: 1 }), '23514', TRIGGER);
  });

  it('criterio 1: dos VIGENTE de la misma matrícula responden 23505 por clases_recuperables_una_por_matricula_key', async () => {
    const a = await alumno();
    await insertar(rol, e.A.id, fila(a));

    await rechazada(fila(a, { cantidad: 1 }), '23505', 'clases_recuperables_una_por_matricula_key');
  });

  it('criterio 1: una ANULADA más una VIGENTE de la misma matrícula se aceptan (y dos ANULADA no chocan)', async () => {
    const a = await alumno();
    const anulada = await sembrarHabilitacion(
      { e },
      { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, estado: 'ANULADA' },
    );
    const nueva = fila(a);

    await insertar(rol, e.A.id, nueva);

    expect((await guardada(nueva['id']))?.estado).toBe('VIGENTE');
    expect((await guardada(anulada.id))?.estado).toBe('ANULADA');
    expect((await leerHabilitaciones(e.A.id)).filter((h) => h.matricula_origen_id === a.matriculaId)).toHaveLength(2);
  });

  it('criterio 1: la misma clave de idempotencia en la misma academia responde 23505 por su único, y en la otra academia se acepta', async () => {
    const a = await alumno();
    const b = await alumno();
    const deB = await alumno({ academia: 'B' });
    const clave = randomUUID();
    await insertar(rol, e.A.id, fila(a, { clave_idempotencia: clave }));

    await rechazada(
      fila(b, { clave_idempotencia: clave }),
      '23505',
      'clases_recuperables_academia_id_clave_idempotencia_key',
    );
    const enB = fila(deB, { autorizado_por: e.adminB.id, clave_idempotencia: clave });
    await insertar(rol, e.B.id, enB);

    expect((await leerHabilitaciones(e.B.id)).some((h) => h.id === enB['id'])).toBe(true);
  });

  it('criterio 1: un usuario (autorizado_por) de otra academia, o inexistente, se rechaza con 23503', async () => {
    const a = await alumno();

    await rechazada(fila(a, { autorizado_por: e.adminB.id }), '23503');
    await rechazada(fila(a, { autorizado_por: randomUUID() }), '23503');
  });

  it('criterio 1: un alumno o una matrícula de otra academia no se inserta (23503, o 23514 si el trigger corre antes)', async () => {
    const deB = await alumno({ academia: 'B' });
    const propio = await alumno();
    const antes = (await leerHabilitaciones(e.A.id)).length;
    const antesB = await leerHabilitaciones(e.B.id);

    for (const sobre of [
      { alumno_id: deB.alumnoId, matricula_origen_id: deB.matriculaId },
      { alumno_id: deB.alumnoId },
      { matricula_origen_id: deB.matriculaId },
      { alumno_id: randomUUID() },
      { matricula_origen_id: randomUUID() },
    ]) {
      const error = await errorDe(insertar(rol, e.A.id, fila(propio, sobre)));
      expect(['23503', '23514'], JSON.stringify(sobre)).toContain(error?.code);
    }
    expect(await leerHabilitaciones(e.A.id)).toHaveLength(antes);
    expect(await leerHabilitaciones(e.B.id)).toEqual(antesB);
  });

  it('criterio 1: usadas sube de una en una (0 a 1, 1 a 2) con actualizado_en, y la fila queda VIGENTE', async () => {
    const a = await alumno();
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, cantidad: 3 });

    await actualizar(rol, e.A.id, h.id, { usadas: 1, actualizado_en: OTRO_INSTANTE });
    await actualizar(rol, e.A.id, h.id, { usadas: 2, actualizado_en: OTRO_INSTANTE });

    expect(await guardada(h.id)).toMatchObject({ usadas: 2, estado: 'VIGENTE', cantidad: 3 });
  });

  it('criterio 1: usadas no sube de a dos, no baja y no pasa de la cantidad (23514)', async () => {
    const a = await alumno();
    const h = await sembrarHabilitacion(
      { e },
      { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, cantidad: 2, usadas: 1 },
    );

    for (const usadas of [3, 0]) {
      const error = await errorDe(actualizar(rol, e.A.id, h.id, { usadas, actualizado_en: OTRO_INSTANTE }));
      expect(error?.code, `usadas = ${usadas}`).toBe('23514');
    }
    await actualizar(rol, e.A.id, h.id, { usadas: 2, actualizado_en: OTRO_INSTANTE });
    const error = await errorDe(actualizar(rol, e.A.id, h.id, { usadas: 3, actualizado_en: OTRO_INSTANTE }));

    expect(error?.code, 'usadas = cantidad + 1').toBe('23514');
    expect((await guardada(h.id))?.usadas).toBe(2);
  });

  it('criterio 1: una VIGENTE pasa a ANULADA con las tres columnas de la anulación (anulado_en igual a autorizado_en se acepta), y queda ANULADA', async () => {
    const a = await alumno();
    const b = await alumno();
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    const igual = await sembrarHabilitacion({ e }, { alumnoId: b.alumnoId, matriculaOrigenId: b.matriculaId });

    await actualizar(rol, e.A.id, h.id, {
      estado: 'ANULADA',
      anulado_por: e.adminA2.id,
      anulado_en: ANULADA_EN,
      motivo_anulacion: 'Se habilitó por error',
      actualizado_en: ANULADA_EN,
    });
    await actualizar(rol, e.A.id, igual.id, {
      estado: 'ANULADA',
      anulado_por: e.adminA.id,
      anulado_en: AUTORIZADA_EN.toISOString(),
      motivo_anulacion: 'abc',
      actualizado_en: AUTORIZADA_EN.toISOString(),
    });

    expect(await guardada(h.id)).toMatchObject({
      estado: 'ANULADA',
      anulado_por: e.adminA2.id,
      motivo_anulacion: 'Se habilitó por error',
    });
    expect((await guardada(h.id))?.anulado_en?.toISOString()).toBe(ANULADA_EN);
    expect(await guardada(igual.id)).toMatchObject({ estado: 'ANULADA', motivo_anulacion: 'abc' });
  });

  it.each([
    ['sin anulado_por', { anulado_por: null }],
    ['sin anulado_en', { anulado_en: null }],
    ['sin motivo de anulación', { motivo_anulacion: null }],
    ['con un motivo de anulación de 2 caracteres', { motivo_anulacion: 'ab' }],
    ['con un motivo de anulación de 201 caracteres', { motivo_anulacion: 'a'.repeat(201) }],
    ['con un motivo de anulación de solo espacios', { motivo_anulacion: '     ' }],
    ['con anulado_en un milisegundo antes de autorizado_en', { anulado_en: '2026-12-01T14:59:59.999Z' }],
  ] as [string, Columnas][])(
    'criterio 1: anular %s se rechaza con 23514 y la fila sigue VIGENTE',
    async (_nombre, sobre) => {
      const a = await alumno();
      const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
      const completa: Columnas = {
        estado: 'ANULADA',
        anulado_por: e.adminA.id,
        anulado_en: ANULADA_EN,
        motivo_anulacion: 'Se habilitó por error',
        actualizado_en: ANULADA_EN,
        ...sobre,
      };

      const error = await errorDe(actualizar(rol, e.A.id, h.id, completa));

      expect(error?.code).toBe('23514');
      expect(await guardada(h.id)).toMatchObject({ estado: 'VIGENTE', anulado_por: null, anulado_en: null });
    },
  );

  it('criterio 1: anular con usadas 1 se rechaza con 23514, y las columnas de la anulación sin estado ANULADA también', async () => {
    const a = await alumno();
    const b = await alumno();
    const conUso = await sembrarHabilitacion(
      { e },
      { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, usadas: 1 },
    );
    const vigente = await sembrarHabilitacion({ e }, { alumnoId: b.alumnoId, matriculaOrigenId: b.matriculaId });
    const anulacion: Columnas = {
      estado: 'ANULADA',
      anulado_por: e.adminA.id,
      anulado_en: ANULADA_EN,
      motivo_anulacion: 'Se habilitó por error',
      actualizado_en: ANULADA_EN,
    };

    expect((await errorDe(actualizar(rol, e.A.id, conUso.id, anulacion)))?.code).toBe('23514');
    const sinEstado = await errorDe(
      actualizar(rol, e.A.id, vigente.id, {
        anulado_por: e.adminA.id,
        anulado_en: ANULADA_EN,
        motivo_anulacion: 'abc',
      }),
    );

    expect(sinEstado?.code).toBe('23514');
    expect(await guardada(conUso.id)).toMatchObject({ estado: 'VIGENTE', usadas: 1 });
    expect(await guardada(vigente.id)).toMatchObject({ estado: 'VIGENTE', anulado_por: null });
  });

  it('criterio 1: una ANULADA no cambia nunca (ni usadas, ni volver a VIGENTE: 23514 por el trigger)', async () => {
    const a = await alumno();
    const h = await sembrarHabilitacion(
      { e },
      { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId, estado: 'ANULADA' },
    );
    const antes = await guardada(h.id);

    for (const cambios of [
      { usadas: 1, actualizado_en: OTRO_INSTANTE },
      { estado: 'VIGENTE', anulado_por: null, anulado_en: null, motivo_anulacion: null, actualizado_en: OTRO_INSTANTE },
      { motivo_anulacion: 'Otro motivo distinto', actualizado_en: OTRO_INSTANTE },
    ] as Columnas[]) {
      const error = await errorDe(actualizar(rol, e.A.id, h.id, cambios));
      expect([error?.code, error?.constraint], JSON.stringify(cambios)).toEqual(['23514', TRIGGER]);
    }
    expect(await guardada(h.id)).toEqual(antes);
  });

  it('criterio 1: otra academia: un id de B con el contexto de A no se actualiza, y una anulación con anulado_por de B responde 23503', async () => {
    const a = await alumno();
    const deB = await alumno({ academia: 'B' });
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    const deLaB = await sembrarHabilitacion(
      { e },
      { academia: 'B', alumnoId: deB.alumnoId, matriculaOrigenId: deB.matriculaId },
    );

    const error = await errorDe(
      actualizar(rol, e.A.id, h.id, {
        estado: 'ANULADA',
        anulado_por: e.adminB.id,
        anulado_en: ANULADA_EN,
        motivo_anulacion: 'Se habilitó por error',
        actualizado_en: ANULADA_EN,
      }),
    );
    await actualizar(rol, e.A.id, deLaB.id, { usadas: 1, actualizado_en: OTRO_INSTANTE });

    expect(error?.code).toBe('23503');
    expect(await guardada(h.id)).toMatchObject({ estado: 'VIGENTE', anulado_por: null });
    expect((await leerHabilitaciones(e.B.id)).find((x) => x.id === deLaB.id)?.usadas, 'la fila de B no cambió').toBe(0);
  });
});

describe('criterio 1: lo que el dueño sí puede cambiar y el trigger no deja, y los bordes de usadas sin el trigger', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperables);

  it.each([
    ['cantidad', { cantidad: 3 }],
    ['fecha_limite', { fecha_limite: '2026-12-30' }],
    ['motivo', { motivo: 'Otro motivo' }],
    ['autorizado_en', { autorizado_en: '2026-12-01T16:00:00.000Z' }],
    ['clave_idempotencia', { clave_idempotencia: randomUUID() }],
  ] as [string, Columnas][])(
    'criterio 1: como dueño, cambiar %s de una habilitación (el trigger no lo deja) responde 23514 por clases_recuperables_coherente',
    async (_columna, cambios) => {
      const a = await sembrarAlumnoDeRecuperables({ e });
      const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });

      const error = await errorDe(
        actualizar('propietario', e.A.id, h.id, { ...cambios, actualizado_en: OTRO_INSTANTE }),
      );

      expect([error?.code, error?.constraint]).toEqual(['23514', TRIGGER]);
      expect((await leerHabilitaciones(e.A.id)).find((x) => x.id === h.id)).toMatchObject({
        cantidad: 2,
        fecha_limite: '2026-12-31',
        motivo: 'Enfermedad certificada por el médico',
      });
    },
  );

  it('criterio 1: como dueño, cambiar alumno_id o matricula_origen_id responde 23514 o 23503, y la fila no cambia', async () => {
    const a = await sembrarAlumnoDeRecuperables({ e });
    const otro = await sembrarAlumnoDeRecuperables({ e });
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });

    for (const cambios of [
      { alumno_id: otro.alumnoId },
      { matricula_origen_id: otro.matriculaId },
      { alumno_id: otro.alumnoId, matricula_origen_id: otro.matriculaId },
    ] as Columnas[]) {
      const error = await errorDe(
        actualizar('propietario', e.A.id, h.id, { ...cambios, actualizado_en: OTRO_INSTANTE }),
      );
      expect(['23514', '23503'], JSON.stringify(cambios)).toContain(error?.code);
    }
    expect((await leerHabilitaciones(e.A.id)).find((x) => x.id === h.id)).toMatchObject({
      alumno_id: a.alumnoId,
      matricula_origen_id: a.matriculaId,
    });
  });

  /** Una transacción como dueño con el trigger apagado: si el `INSERT` o el `UPDATE` se rechaza, todo se revierte (también el `DISABLE`); si no, el último paso lo vuelve a encender. */
  async function sinTrigger(sentencias: { sql: string; valores?: unknown[] }[]): Promise<{ code?: string }> {
    try {
      await ejecutarTransaccion('propietario', { academiaId: e.A.id }, [
        { sql: `ALTER TABLE clases_recuperables DISABLE TRIGGER ${TRIGGER}` },
        ...sentencias,
        { sql: `ALTER TABLE clases_recuperables ENABLE TRIGGER ${TRIGGER}` },
      ]);
      return {};
    } catch (error) {
      return error as { code?: string };
    }
  }

  it('criterio 1: sin el trigger, usadas −1 y cantidad + 1 los rechaza un CHECK con 23514 (y usadas igual a cantidad se acepta)', async () => {
    const a = await sembrarAlumnoDeRecuperables({ e });
    const b = await sembrarAlumnoDeRecuperables({ e });
    const c = await sembrarAlumnoDeRecuperables({ e });
    const insertarConUsadas = (alumno: AlumnoDeRecuperables, usadas: number): { sql: string; valores: unknown[] } => ({
      sql: `INSERT INTO clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por, autorizado_en, clave_idempotencia, actualizado_en)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2, $5::smallint, DATE '2026-12-31', 'Enfermedad', 'VIGENTE', $6::uuid, $7::timestamptz, $8::uuid, $7::timestamptz)`,
      valores: [
        randomUUID(),
        e.A.id,
        alumno.alumnoId,
        alumno.matriculaId,
        usadas,
        e.adminA.id,
        AUTORIZADA_EN.toISOString(),
        randomUUID(),
      ],
    });

    expect((await sinTrigger([insertarConUsadas(a, -1)])).code, 'usadas = -1').toBe('23514');
    expect((await sinTrigger([insertarConUsadas(b, 3)])).code, 'usadas = cantidad + 1').toBe('23514');
    expect(await sinTrigger([insertarConUsadas(c, 2)]), 'usadas = cantidad').toEqual({});
    const filas = await leerHabilitaciones(e.A.id);
    expect(filas.filter((h) => h.alumno_id === a.alumnoId || h.alumno_id === b.alumnoId)).toEqual([]);
    expect(filas.find((h) => h.alumno_id === c.alumnoId)?.usadas).toBe(2);
    expect((await triggersDe(TABLA)).find((t) => t.nombre === TRIGGER)?.habilitado, 'el trigger quedó encendido').toBe(
      'O',
    );
  });
});

describe('criterio 1: privilegios y RLS de clases_recuperables como aquagestion_app', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperables);

  it('criterio 1: DELETE, TRUNCATE y el UPDATE de cantidad, fecha_limite, academia_id, alumno_id, matricula_origen_id, motivo y id fallan con 42501, y la fila queda como estaba', async () => {
    const a = await sembrarAlumnoDeRecuperables({ e });
    const h = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    const antes = await leerHabilitaciones(e.A.id);

    await expect(
      ejecutarComo('app', 'DELETE FROM clases_recuperables WHERE id = $1::uuid', [h.id], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(ejecutarComo('app', 'TRUNCATE clases_recuperables', [], { academiaId: e.A.id })).rejects.toMatchObject(
      {
        code: '42501',
      },
    );
    for (const [columna, valor, tipo] of [
      ['cantidad', 3, 'smallint'],
      ['fecha_limite', '2026-12-30', 'date'],
      ['academia_id', e.B.id, 'uuid'],
      ['alumno_id', randomUUID(), 'uuid'],
      ['matricula_origen_id', randomUUID(), 'uuid'],
      ['motivo', 'Otro motivo', 'text'],
      ['autorizado_por', e.adminA2.id, 'uuid'],
      ['autorizado_en', '2026-12-01T16:00:00.000Z', 'timestamptz'],
      ['clave_idempotencia', randomUUID(), 'uuid'],
      ['id', randomUUID(), 'uuid'],
    ] as const) {
      await expect(
        ejecutarComo(
          'app',
          `UPDATE clases_recuperables SET ${columna} = $2::${tipo} WHERE id = $1::uuid`,
          [h.id, valor],
          { academiaId: e.A.id },
        ),
        `UPDATE de ${columna}`,
      ).rejects.toMatchObject({ code: '42501' });
    }

    expect(await leerHabilitaciones(e.A.id)).toEqual(antes);
  });

  it('criterio 1: con la academia A en el contexto, ninguna fila de B se lee ni se cambia, y no se inserta una fila de B', async () => {
    const a = await sembrarAlumnoDeRecuperables({ e });
    const deB = await sembrarAlumnoDeRecuperables({ e }, { academia: 'B' });
    const deA = await sembrarHabilitacion({ e }, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    const antesA = await leerHabilitaciones(e.A.id);

    const lecturaDeA = await ejecutarComo('app', 'SELECT id FROM clases_recuperables ORDER BY id', [], {
      academiaId: e.A.id,
    });
    const lecturaDeB = await ejecutarComo('app', 'SELECT id FROM clases_recuperables ORDER BY id', [], {
      academiaId: e.B.id,
    });
    const cambio = await ejecutarComo(
      'app',
      `UPDATE clases_recuperables SET actualizado_en = actualizado_en WHERE id = ANY($1::uuid[])`,
      [antesA.map((fila) => fila.id)],
      { academiaId: e.B.id },
    );
    const intento = await errorDe(
      ejecutarComo(
        'app',
        `INSERT INTO clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, fecha_limite, motivo, estado, autorizado_por, autorizado_en, clave_idempotencia, actualizado_en)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2, DATE '2026-12-31', 'Enfermedad', 'VIGENTE', $5::uuid, $6::timestamptz, $7::uuid, $6::timestamptz)`,
        [randomUUID(), e.B.id, deB.alumnoId, deB.matriculaId, e.adminB.id, AUTORIZADA_EN.toISOString(), randomUUID()],
        { academiaId: e.A.id },
      ),
    );

    expect((lecturaDeA.rows as { id: string }[]).map((fila) => fila.id)).toContain(deA.id);
    expect(lecturaDeB.rows, 'B no ve las filas de A').toEqual([]);
    expect(cambio.rowCount, 'el UPDATE de una fila de A con el contexto de B no afecta ninguna fila').toBe(0);
    expect(await leerHabilitaciones(e.A.id)).toEqual(antesA);
    expect(['42501', '23514', '23503'], 'la RLS (42501), el trigger o la llave').toContain(intento?.code);
    expect(await leerHabilitaciones(e.B.id)).toEqual([]);
    const sinContexto = await ejecutarComo('app', 'SELECT id FROM clases_recuperables');
    expect(sinContexto.rows).toEqual([]);
  });
});
