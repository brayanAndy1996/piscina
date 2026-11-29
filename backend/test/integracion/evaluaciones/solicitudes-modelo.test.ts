// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  ANTES,
  columnasDe,
  indicesDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  politicasDe,
  POR_FILA,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { ejecutarComo } from '../../utilidades/base-datos';
import { exigirTablasDe013 } from '../../utilidades/escenario-evaluaciones';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 2 (crítico, HU-21, D-07, D-23), parte del catálogo y de los privilegios: la misma migración crea el tipo `estado_solicitud_cambio_nivel` (`PENDIENTE`, `APROBADA`, `RECHAZADA`) y la tabla `solicitudes_cambio_nivel` con `id`, `academia_id`,
// `alumno_id`, `entrenador_id` (`uuid`), `nivel_actual` y `nivel_propuesto` (`nivel_natacion`), `motivo` (texto), `estado`, `resuelta_por` (`uuid`, nulo), `resuelta_en` (`timestamptz(3)`, nulo), `motivo_rechazo` (texto, nulo), `creado_en` y `actualizado_en`; el único
// parcial `solicitudes_cambio_nivel_una_pendiente_key` sobre (`academia_id`, `alumno_id`) donde `estado = 'PENDIENTE'`; las llaves compuestas hacia `alumnos` (el alumno) y hacia `usuarios` (quien recomienda y quien resuelve), sin borrado en cascada; los `CHECK` y el trigger
// `solicitudes_cambio_nivel_se_resuelve_una_vez` (`BEFORE UPDATE`, por fila, función `SECURITY INVOKER`, `search_path` fijo y sin `EXECUTE` para `PUBLIC`, como el de `inasistencias`; su comportamiento está en `solicitudes-reglas.test.ts`); la RLS activada y forzada con
// políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de la 001 y sin `DELETE`; y los privilegios de `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de `estado`, `resuelta_por`, `resuelta_en`, `motivo_rechazo` y `actualizado_en`.
// Lecturas estrictas elegidas: todo se lee del catálogo; el predicado del único parcial se lee con `pg_get_expr` y debe nombrar `estado` y `'PENDIENTE'`; las tres llaves hacia `usuarios` y `alumnos` deben existir tal cual y toda otra llave que no vaya a `academias` debe ser también
// compuesta y empezar por `academia_id`; la lista de columnas que la app puede actualizar es exacta.

describe('criterio 2: el tipo y la tabla existen', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 2: estado_solicitud_cambio_nivel tiene exactamente PENDIENTE, APROBADA y RECHAZADA', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel AS valor
         FROM pg_catalog.pg_type t
         JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
         JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'estado_solicitud_cambio_nivel'
        ORDER BY e.enumlabel`,
    );

    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual(['APROBADA', 'PENDIENTE', 'RECHAZADA']);
  });
});

describe('criterio 2: columnas', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 2: solicitudes_cambio_nivel tiene las columnas de la spec, con su tipo y su nulabilidad (la resolución es nula)', async () => {
    const columnas = await columnasDe('solicitudes_cambio_nivel');
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      alumno_id: { tipo: /^uuid$/, obligatoria: true },
      entrenador_id: { tipo: /^uuid$/, obligatoria: true },
      nivel_actual: { tipo: /^nivel_natacion$/, obligatoria: true },
      nivel_propuesto: { tipo: /^nivel_natacion$/, obligatoria: true },
      motivo: { tipo: /^text$/, obligatoria: true },
      estado: { tipo: /^estado_solicitud_cambio_nivel$/, obligatoria: true },
      resuelta_por: { tipo: /^uuid$/, obligatoria: false },
      resuelta_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: false },
      motivo_rechazo: { tipo: /^text$/, obligatoria: false },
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

describe('criterio 2: claves, único parcial y llaves foráneas', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 2: solicitudes_cambio_nivel tiene su clave primaria (id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const primaria = (await indicesDe('solicitudes_cambio_nivel')).find((indice) => indice.primaria);
    const haciaAcademias = (await llavesForaneasDe('solicitudes_cambio_nivel')).filter(
      (llave) => llave.destino === 'academias',
    );

    expect(primaria?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 2: solicitudes_cambio_nivel_una_pendiente_key es un único parcial sobre (academia_id, alumno_id) donde el estado es PENDIENTE', async () => {
    const indice = (await indicesDe('solicitudes_cambio_nivel')).find(
      (i) => i.nombre === 'solicitudes_cambio_nivel_una_pendiente_key',
    );

    expect(indice, 'falta el único solicitudes_cambio_nivel_una_pendiente_key').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'alumno_id']);
    expect(indice?.parcial, 'es parcial: solo vale para las PENDIENTE').toMatch(/estado/);
    expect(indice?.parcial).toMatch(/'PENDIENTE'/);
  });

  it('criterio 2: tiene las tres llaves compuestas de la spec: el alumno, quien recomienda y quien resuelve, cada uno junto con la academia', async () => {
    const llaves = await llavesCompuestasDe('solicitudes_cambio_nivel');

    expect(llaves).toEqual(
      expect.arrayContaining([
        'academia_id,alumno_id->alumnos(academia_id,id)',
        'academia_id,entrenador_id->usuarios(academia_id,id)',
        'academia_id,resuelta_por->usuarios(academia_id,id)',
      ]),
    );
  });

  it('criterio 2: toda llave foránea de solicitudes_cambio_nivel es compuesta, empieza por academia_id (criterio 12 de 001) y no borra en cascada', async () => {
    const llaves = (await llavesForaneasDe('solicitudes_cambio_nivel')).filter(
      (llave) => llave.destino !== 'academias',
    );

    expect(llaves.length).toBeGreaterThanOrEqual(3);
    for (const llave of llaves) {
      expect(llave.columnas[0], `${llave.nombre} empieza por academia_id`).toBe('academia_id');
      expect(llave.columnas.length, `${llave.nombre} es compuesta`).toBeGreaterThanOrEqual(2);
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 2: la tabla tiene CHECK sobre los niveles, el motivo, el motivo del rechazo y la coherencia de la resolución', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.solicitudes_cambio_nivel'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of [
      'nivel_propuesto',
      'nivel_actual',
      'motivo',
      'motivo_rechazo',
      'resuelta_por',
      'resuelta_en',
      'estado',
    ]) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 2: el trigger de la resolución', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 2: solicitudes_cambio_nivel tiene el trigger solicitudes_cambio_nivel_se_resuelve_una_vez, BEFORE UPDATE por fila, habilitado y solo para UPDATE', async () => {
    const trigger = (await triggersDe('solicitudes_cambio_nivel')).find(
      (t) => t.nombre === 'solicitudes_cambio_nivel_se_resuelve_una_vez',
    );

    expect(trigger, 'falta el trigger solicitudes_cambio_nivel_se_resuelve_una_vez').toBeDefined();
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'BEFORE').toBeTruthy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'no es de INSERT').toBeFalsy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.es_restriccion, 'un trigger común, no de restricción').toBe(false);
    expect(trigger!.habilitado, 'habilitado siempre (también para el dueño)').toBe('O');
  });

  it('criterio 2: la función del trigger es SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC (como la de inasistencias)', async () => {
    const trigger = (await triggersDe('solicitudes_cambio_nivel')).find(
      (t) => t.nombre === 'solicitudes_cambio_nivel_se_resuelve_una_vez',
    );

    expect(trigger, 'falta el trigger solicitudes_cambio_nivel_se_resuelve_una_vez').toBeDefined();
    expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
    expect(
      (trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor)),
      `${trigger!.funcion} fija su search_path`,
    ).toBe(true);
    expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
  });
});

describe('criterio 2: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 2: solicitudes_cambio_nivel tiene la RLS activada y forzada', async () => {
    expect(await rlsDe('solicitudes_cambio_nivel')).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 2: solicitudes_cambio_nivel tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe('solicitudes_cambio_nivel');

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

describe('criterio 2: privilegios exactos de aquagestion_app sobre solicitudes_cambio_nivel', () => {
  beforeEach(exigirTablasDe013);

  it('criterio 2: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla('solicitudes_cambio_nivel')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 2: la app puede cambiar exactamente estado, resuelta_por, resuelta_en, motivo_rechazo y actualizado_en (UPDATE por columna) y no tiene REFERENCES en ninguna', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna('solicitudes_cambio_nivel');

    expect(columnas).toBeGreaterThanOrEqual(13);
    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'estado', 'motivo_rechazo', 'resuelta_en', 'resuelta_por'].sort(),
    );
    expect(conReferences).toEqual([]);
  });
});
