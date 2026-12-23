// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterio 36; D-43): suma los estados `PENDIENTE` y `RECHAZADA`, las columnas `resuelta_por`, `resuelta_en` y `motivo_rechazo` (con su llave compuesta y su `UPDATE` por columna) y las transiciones nuevas; una `VISIBLE` lleva quién y cuándo la aprobó. No se quitó ninguna comprobación.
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
import { exigirModeloDe041b, exigirTablasDe014 } from '../../utilidades/escenario-multimedia';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 1 (crítico, RN-19, D-23), parte del catálogo y de los privilegios: la migración `<marca>_multimedia` crea los tipos `tipo_multimedia` (solo `FOTO`; la 014b agrega `VIDEO`, DT-19) y `estado_multimedia` (`SUBIENDO`, `VISIBLE`, `ELIMINADA`, `DESCARTADA`) y la tabla `multimedia`
// con `id`, `academia_id`, `alumno_id`, `subido_por` (`uuid`), `tipo`, `anio` y `mes` (`smallint`), `estado` (por defecto `SUBIENDO`), `archivo_clave` y `miniatura_clave` (texto), `ancho` y `alto` (`smallint`), `clave_idempotencia` (`uuid`), `creado_en`, `actualizado_en` (`timestamptz(3)`),
// `eliminada_en` (nula), `eliminada_por` (nula) y `archivos_borrados_en` (nula); `UNIQUE (academia_id, id)` (criterio 12 de 001); los únicos `multimedia_archivo_clave_key` y `multimedia_miniatura_clave_key`; el único parcial `multimedia_clave_idempotencia_key` sobre (`academia_id`, `subido_por`,
// `clave_idempotencia`) donde `estado <> 'DESCARTADA'`; las llaves compuestas hacia `alumnos` (`academia_id`, `alumno_id`) y hacia `usuarios` (`subido_por` y `eliminada_por`), sin cascada; los `CHECK` (su comportamiento está en `multimedia-reglas.test.ts`); el trigger `multimedia_estados`
// (`BEFORE INSERT OR UPDATE`, por fila, `SECURITY INVOKER`, `search_path` fijo, sin `EXECUTE` para `PUBLIC`); la RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001 y sin `DELETE`; y los privilegios de `aquagestion_app`: `SELECT`, `INSERT` y `UPDATE` solo de
// `estado`, `eliminada_en`, `eliminada_por`, `archivos_borrados_en` y `actualizado_en`, sin `DELETE`, `TRUNCATE`, `REFERENCES` ni `TRIGGER`.
// Lecturas estrictas elegidas: todo se lee del catálogo y no depende de qué rol es el dueño de las tablas; toda llave foránea que no vaya a `academias` debe ser compuesta y empezar por `academia_id`; los dos únicos de las claves se exigen por su nombre y deben incluir su columna (la spec no dice si
// llevan también la academia); el predicado del único parcial se lee con `pg_get_expr` y debe nombrar `estado` y `DESCARTADA`; la lista de columnas que la app puede actualizar es exacta.

async function etiquetasDelTipo(tipo: string): Promise<string[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT e.enumlabel AS valor
       FROM pg_catalog.pg_type t
       JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
       JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typname = $1
      ORDER BY e.enumlabel`,
    [tipo],
  );
  return (rows as { valor: string }[]).map((fila) => fila.valor);
}

describe('criterio 1: la tabla y los tipos existen', () => {
  it('criterio 1: multimedia y consentimientos.registrado_por están en public (la migración de la 014 está aplicada)', async () => {
    await exigirTablasDe014();
  });

  it('criterio 1 y 041b, criterio 36: tipo_multimedia tiene solo FOTO (DT-19) y estado_multimedia tiene exactamente SUBIENDO, PENDIENTE, VISIBLE, RECHAZADA, ELIMINADA y DESCARTADA', async () => {
    await exigirModeloDe041b();

    expect(await etiquetasDelTipo('tipo_multimedia')).toEqual(['FOTO']);
    expect(await etiquetasDelTipo('estado_multimedia')).toEqual([
      'DESCARTADA',
      'ELIMINADA',
      'PENDIENTE',
      'RECHAZADA',
      'SUBIENDO',
      'VISIBLE',
    ]);
  });
});

describe('criterio 1: columnas', () => {
  beforeEach(exigirTablasDe014);

  it('criterio 1: multimedia tiene las columnas de la spec, con su tipo y su nulabilidad', async () => {
    await exigirModeloDe041b();
    const columnas = await columnasDe('multimedia');
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      alumno_id: { tipo: /^uuid$/, obligatoria: true },
      subido_por: { tipo: /^uuid$/, obligatoria: true },
      tipo: { tipo: /^tipo_multimedia$/, obligatoria: true },
      anio: { tipo: /^smallint$/, obligatoria: true },
      mes: { tipo: /^smallint$/, obligatoria: true },
      estado: { tipo: /^estado_multimedia$/, obligatoria: true },
      archivo_clave: { tipo: /^text$/, obligatoria: true },
      miniatura_clave: { tipo: /^text$/, obligatoria: true },
      ancho: { tipo: /^smallint$/, obligatoria: true },
      alto: { tipo: /^smallint$/, obligatoria: true },
      clave_idempotencia: { tipo: /^uuid$/, obligatoria: true },
      creado_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: true },
      actualizado_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: true },
      eliminada_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: false },
      eliminada_por: { tipo: /^uuid$/, obligatoria: false },
      archivos_borrados_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: false },
      resuelta_por: { tipo: /^uuid$/, obligatoria: false },
      resuelta_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: false },
      motivo_rechazo: { tipo: /^(text|character varying\(\d+\))$/, obligatoria: false },
    };

    for (const [nombre, regla] of Object.entries(esperado)) {
      const columna = columnas.get(nombre);
      expect(columna, `falta la columna ${nombre}`).toBeDefined();
      expect(columna?.tipo, `tipo de ${nombre}`).toMatch(regla.tipo);
      expect(columna?.obligatoria, `${nombre} obligatoria`).toBe(regla.obligatoria);
    }
    expect(columnas.get('estado')?.por_defecto, 'una fila nueva nace SUBIENDO').toMatch(/'SUBIENDO'/);
    const demas = [...columnas.values()].filter(
      (columna) => !(columna.columna in esperado) && columna.obligatoria && columna.por_defecto === null,
    );
    expect(
      demas.map((columna) => columna.columna),
      'columnas obligatorias que la spec no pide',
    ).toEqual([]);
  });
});

describe('criterio 1: claves, únicos y llaves foráneas', () => {
  beforeEach(exigirTablasDe014);

  it('criterio 1: multimedia tiene su clave primaria (id), UNIQUE (academia_id, id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const indices = await indicesDe('multimedia');
    const haciaAcademias = (await llavesForaneasDe('multimedia')).filter((llave) => llave.destino === 'academias');

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(
      indices.some((i) => i.unico && i.parcial === null && i.columnas.join(',') === 'academia_id,id'),
      'falta UNIQUE (academia_id, id)',
    ).toBe(true);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it.each([
    ['multimedia_archivo_clave_key', 'archivo_clave'],
    ['multimedia_miniatura_clave_key', 'miniatura_clave'],
  ])('criterio 1: %s es un único (no parcial) que incluye %s', async (nombre, columna) => {
    const indice = (await indicesDe('multimedia')).find((i) => i.nombre === nombre);

    expect(indice, `falta el único ${nombre}`).toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toContain(columna);
    expect(indice?.parcial, 'sin predicado: vale para toda foto').toBeNull();
  });

  it('criterio 1: multimedia_clave_idempotencia_key es un único parcial sobre (academia_id, subido_por, clave_idempotencia) donde estado <> DESCARTADA', async () => {
    const indice = (await indicesDe('multimedia')).find((i) => i.nombre === 'multimedia_clave_idempotencia_key');

    expect(indice, 'falta el único multimedia_clave_idempotencia_key').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'subido_por', 'clave_idempotencia']);
    expect(indice?.parcial, 'es parcial: no vale para las DESCARTADA').toMatch(/estado/);
    expect(indice?.parcial).toMatch(/DESCARTADA/);
  });

  it('criterio 1 y 041b, criterio 36: tiene las llaves compuestas de la spec: el alumno, quien sube, quien elimina y quien resuelve, cada uno junto con la academia', async () => {
    await exigirModeloDe041b();
    expect(await llavesCompuestasDe('multimedia')).toEqual(
      expect.arrayContaining([
        'academia_id,alumno_id->alumnos(academia_id,id)',
        'academia_id,eliminada_por->usuarios(academia_id,id)',
        'academia_id,resuelta_por->usuarios(academia_id,id)',
        'academia_id,subido_por->usuarios(academia_id,id)',
      ]),
    );
  });

  it('criterio 1: toda llave foránea de multimedia es compuesta, empieza por academia_id (criterio 12 de 001) y no borra en cascada', async () => {
    const llaves = (await llavesForaneasDe('multimedia')).filter((llave) => llave.destino !== 'academias');

    expect(llaves.length).toBeGreaterThanOrEqual(4);
    for (const llave of llaves) {
      expect(llave.columnas[0], `${llave.nombre} empieza por academia_id`).toBe('academia_id');
      expect(llave.columnas.length, `${llave.nombre} es compuesta`).toBeGreaterThanOrEqual(2);
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 1: la tabla tiene CHECK sobre el mes, el año, el ancho, el alto, las dos claves y eliminada_*/archivos_borrados_en', async () => {
    await exigirModeloDe041b();
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.multimedia'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of [
      'mes',
      'anio',
      'ancho',
      'alto',
      'archivo_clave',
      'miniatura_clave',
      'eliminada_en',
      'eliminada_por',
      'archivos_borrados_en',
      'resuelta_por',
      'resuelta_en',
      'motivo_rechazo',
    ]) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 1: el trigger multimedia_estados', () => {
  beforeEach(exigirTablasDe014);

  it('criterio 1: multimedia tiene el trigger multimedia_estados, BEFORE INSERT OR UPDATE por fila, habilitado y sin DELETE', async () => {
    const trigger = (await triggersDe('multimedia')).find((t) => t.nombre === 'multimedia_estados');

    expect(trigger, 'falta el trigger multimedia_estados').toBeDefined();
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'BEFORE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'también de INSERT (lección de F-1 de la 013)').toBeTruthy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.es_restriccion, 'un trigger común, no de restricción').toBe(false);
    expect(trigger!.habilitado, 'habilitado siempre (también para el dueño)').toBe('O');
  });

  it('criterio 1: la función del trigger es SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const trigger = (await triggersDe('multimedia')).find((t) => t.nombre === 'multimedia_estados');

    expect(trigger, 'falta el trigger multimedia_estados').toBeDefined();
    expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
    expect(
      (trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor)),
      `${trigger!.funcion} fija su search_path`,
    ).toBe(true);
    expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
  });
});

describe('criterio 1: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablasDe014);

  it('criterio 1: multimedia tiene la RLS activada y forzada', async () => {
    expect(await rlsDe('multimedia')).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: multimedia tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe('multimedia');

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

describe('criterio 1: privilegios exactos de aquagestion_app sobre multimedia', () => {
  beforeEach(exigirTablasDe014);

  it('criterio 1: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla('multimedia')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 1 y 041b, criterio 36: la app puede cambiar exactamente estado, eliminada_en, eliminada_por, archivos_borrados_en, actualizado_en, resuelta_por, resuelta_en y motivo_rechazo (UPDATE por columna) y no tiene REFERENCES en ninguna', async () => {
    await exigirModeloDe041b();
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna('multimedia');

    expect(columnas).toBeGreaterThanOrEqual(21);
    expect([...actualizables].sort()).toEqual(
      [
        'actualizado_en',
        'archivos_borrados_en',
        'eliminada_en',
        'eliminada_por',
        'estado',
        'resuelta_por',
        'resuelta_en',
        'motivo_rechazo',
      ].sort(),
    );
    expect(conReferences).toEqual([]);
  });
});
