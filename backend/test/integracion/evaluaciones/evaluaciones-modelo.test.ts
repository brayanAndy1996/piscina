// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import {
  columnasDe,
  indicesDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  politicasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
} from '../../utilidades/catalogo-evaluaciones';
import { ejecutarComo } from '../../utilidades/base-datos';
import { exigirTablasDe013 } from '../../utilidades/escenario-evaluaciones';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 1 (crítico, HU-21, D-12, D-23), parte del catálogo y de los privilegios: la migración `<marca>_evaluaciones_nivel` crea `evaluaciones` con `id`, `academia_id`, `alumno_id`, `entrenador_id` (`uuid`), `anio` y `mes` (`smallint`),
// `nivel_crol`, `nivel_espalda`, `nivel_pecho`, `nivel_mariposa`, `resistencia` y `respiracion` (`nivel_natacion`, nulos), `tiempo_25m_cs` y `tiempo_50m_cs` (enteros, nulos), `observaciones` (texto, nulo), `creado_en` y `actualizado_en`
// (`timestamptz(3)`); el único `evaluaciones_alumno_mes_entrenador_key` sobre (`academia_id`, `alumno_id`, `anio`, `mes`, `entrenador_id`); las llaves compuestas `(academia_id, alumno_id)` → `alumnos` y `(academia_id, entrenador_id)` →
// `usuarios`, sin borrado en cascada; los `CHECK` (su comportamiento está en `evaluaciones-reglas.test.ts`); la RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de la 001 (criterio 132) y sin `DELETE`;
// y los privilegios de `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de los nueve campos de la evaluación y `actualizado_en`, sin `DELETE`, `TRUNCATE`, `REFERENCES` ni `TRIGGER`.
// Lecturas estrictas elegidas: todo se lee del catálogo y no depende de qué rol es el dueño de las tablas; toda llave foránea que no vaya a `academias` debe ser compuesta y empezar por `academia_id`; «sin borrado en cascada» es que
// ninguna llave tenga `ON DELETE CASCADE`, `SET NULL` ni `SET DEFAULT`; el único se comprueba como índice único (no se exige que sea una `CONSTRAINT UNIQUE`); la lista de columnas que la app puede actualizar es exacta.

describe('criterio 1: la tabla evaluaciones existe', () => {
  it('criterio 1: evaluaciones y solicitudes_cambio_nivel están en public (la migración de la 013 está aplicada)', async () => {
    await exigirTablasDe013();
  });
});

describe('criterio 1: columnas', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 1: evaluaciones tiene las columnas de la spec, con su tipo y su nulabilidad', async () => {
    const columnas = await columnasDe('evaluaciones');
    const nivel = { tipo: /^nivel_natacion$/, obligatoria: false };
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      alumno_id: { tipo: /^uuid$/, obligatoria: true },
      entrenador_id: { tipo: /^uuid$/, obligatoria: true },
      anio: { tipo: /^smallint$/, obligatoria: true },
      mes: { tipo: /^smallint$/, obligatoria: true },
      nivel_crol: nivel,
      nivel_espalda: nivel,
      nivel_pecho: nivel,
      nivel_mariposa: nivel,
      resistencia: nivel,
      respiracion: nivel,
      tiempo_25m_cs: { tipo: /^integer$/, obligatoria: false },
      tiempo_50m_cs: { tipo: /^integer$/, obligatoria: false },
      observaciones: { tipo: /^text$/, obligatoria: false },
      creado_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: true },
      actualizado_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: true },
    };

    for (const [nombre, regla] of Object.entries(esperado)) {
      const columna = columnas.get(nombre);
      expect(columna, `falta la columna ${nombre}`).toBeDefined();
      expect(columna?.tipo, `tipo de ${nombre}`).toMatch(regla.tipo);
      expect(columna?.obligatoria, `${nombre} obligatoria`).toBe(regla.obligatoria);
    }
    const demas = [...columnas.values()].filter(
      (columna) => !(columna.columna in esperado) && columna.obligatoria && columna.por_defecto === null,
    );
    expect(
      demas.map((columna) => columna.columna),
      'columnas obligatorias que la spec no pide',
    ).toEqual([]);
  });
});

describe('criterio 1: claves, único y llaves foráneas', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 1: evaluaciones tiene su clave primaria (id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const primaria = (await indicesDe('evaluaciones')).find((indice) => indice.primaria);
    const haciaAcademias = (await llavesForaneasDe('evaluaciones')).filter((llave) => llave.destino === 'academias');

    expect(primaria?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 1: evaluaciones_alumno_mes_entrenador_key es un único sobre (academia_id, alumno_id, anio, mes, entrenador_id), no parcial', async () => {
    const indice = (await indicesDe('evaluaciones')).find((i) => i.nombre === 'evaluaciones_alumno_mes_entrenador_key');

    expect(indice, 'falta el único evaluaciones_alumno_mes_entrenador_key').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'alumno_id', 'anio', 'mes', 'entrenador_id']);
    expect(indice?.parcial, 'sin predicado: vale para toda evaluación').toBeNull();
  });

  it('criterio 1: tiene las dos llaves compuestas de la spec: el alumno y el entrenador, cada uno junto con la academia', async () => {
    expect(await llavesCompuestasDe('evaluaciones')).toEqual(
      expect.arrayContaining([
        'academia_id,alumno_id->alumnos(academia_id,id)',
        'academia_id,entrenador_id->usuarios(academia_id,id)',
      ]),
    );
  });

  it('criterio 1: toda llave foránea de evaluaciones es compuesta, empieza por academia_id (criterio 12 de 001) y no borra en cascada', async () => {
    const llaves = (await llavesForaneasDe('evaluaciones')).filter((llave) => llave.destino !== 'academias');

    expect(llaves.length).toBeGreaterThanOrEqual(2);
    for (const llave of llaves) {
      expect(llave.columnas[0], `${llave.nombre} empieza por academia_id`).toBe('academia_id');
      expect(llave.columnas.length, `${llave.nombre} es compuesta`).toBeGreaterThanOrEqual(2);
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 1: la tabla tiene al menos los CHECK de la spec (mes, año, tiempos, observaciones y evaluación no vacía)', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.evaluaciones'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of ['mes', 'anio', 'tiempo_25m_cs', 'tiempo_50m_cs', 'observaciones']) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
    expect(definiciones, 'el CHECK de la evaluación no vacía menciona los nueve campos').toMatch(/nivel_crol/);
  });
});

describe('criterio 1: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 1: evaluaciones tiene la RLS activada y forzada', async () => {
    expect(await rlsDe('evaluaciones')).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: evaluaciones tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe('evaluaciones');

    // a = INSERT, r = SELECT, w = UPDATE, d = DELETE.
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

describe('criterio 1: privilegios exactos de aquagestion_app sobre evaluaciones', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 1: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla('evaluaciones')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 1: la app puede cambiar exactamente los nueve campos de la evaluación y actualizado_en (UPDATE por columna) y no tiene REFERENCES en ninguna', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna('evaluaciones');

    expect(columnas).toBeGreaterThanOrEqual(17);
    expect([...actualizables].sort()).toEqual(
      [
        'actualizado_en',
        'nivel_crol',
        'nivel_espalda',
        'nivel_mariposa',
        'nivel_pecho',
        'observaciones',
        'resistencia',
        'respiracion',
        'tiempo_25m_cs',
        'tiempo_50m_cs',
      ].sort(),
    );
    expect(conReferences).toEqual([]);
  });
});
