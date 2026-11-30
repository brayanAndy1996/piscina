// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { conTransaccionRevertida, ejecutarComo } from './base-datos';
import { type PoliticaLeida } from './politicas';

/**
 * Lecturas del catálogo de PostgreSQL de las dos tablas de la 013 (criterios 1 y 2). Todo con el catálogo, calificado con `pg_catalog.`; no dependen de qué rol es el
 * dueño de las tablas.
 */

export interface ColumnaLeida {
  columna: string;
  tipo: string;
  obligatoria: boolean;
  por_defecto: string | null;
}

export async function columnasDe(tabla: string): Promise<Map<string, ColumnaLeida>> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT a.attname AS columna, pg_catalog.format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obligatoria,
            pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS por_defecto
       FROM pg_catalog.pg_attribute a
       LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = ('public.' || $1)::regclass AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attname`,
    [tabla],
  );
  return new Map((rows as ColumnaLeida[]).map((fila) => [fila.columna, fila]));
}

export interface IndiceLeido {
  nombre: string;
  unico: boolean;
  primaria: boolean;
  parcial: string | null;
  columnas: string[];
}

export async function indicesDe(tabla: string): Promise<IndiceLeido[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ic.relname AS nombre, i.indisunique AS unico, i.indisprimary AS primaria,
            pg_catalog.pg_get_expr(i.indpred, i.indrelid) AS parcial,
            (SELECT array_agg(a.attname::text ORDER BY k.ord)::text[]
               FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
               JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS columnas
       FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
      WHERE i.indrelid = ('public.' || $1)::regclass`,
    [tabla],
  );
  return rows as IndiceLeido[];
}

export interface LlaveLeida {
  nombre: string;
  columnas: string[];
  destino: string;
  destinos: string[];
  al_borrar: string;
}

export async function llavesForaneasDe(tabla: string): Promise<LlaveLeida[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT c.conname AS nombre, c.confdeltype::text AS al_borrar,
            regexp_replace(c.confrelid::regclass::text, '^public\\.', '') AS destino,
            (SELECT array_agg(a.attname::text ORDER BY k.ord)::text[] FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
               JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columnas,
            (SELECT array_agg(a.attname::text ORDER BY k.ord)::text[] FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
               JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS destinos
       FROM pg_catalog.pg_constraint c WHERE c.conrelid = ('public.' || $1)::regclass AND c.contype = 'f'`,
    [tabla],
  );
  return rows as LlaveLeida[];
}

/** Las llaves foráneas que no van a `academias`, como `columnas->destino(destinos)`, ordenadas. */
export async function llavesCompuestasDe(tabla: string): Promise<string[]> {
  return (await llavesForaneasDe(tabla))
    .filter((llave) => llave.destino !== 'academias')
    .map((llave) => `${llave.columnas.join(',')}->${llave.destino}(${llave.destinos.join(',')})`)
    .sort();
}

export interface TriggerLeido {
  nombre: string;
  tipo: number;
  habilitado: string;
  es_restriccion: boolean;
  funcion: string;
  security_definer: boolean;
  configuracion: string[] | null;
  ejecuta_public: boolean;
}

export async function triggersDe(tabla: string): Promise<TriggerLeido[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT t.tgname AS nombre, t.tgtype::int AS tipo, t.tgenabled::text AS habilitado, t.tgconstraint <> 0 AS es_restriccion,
            p.proname AS funcion, p.prosecdef AS security_definer, p.proconfig AS configuracion,
            coalesce((SELECT bool_or(a.grantee = 0) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a), false) AS ejecuta_public
       FROM pg_catalog.pg_trigger t
       JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = ('public.' || $1)::regclass AND NOT t.tgisinternal`,
    [tabla],
  );
  return rows as TriggerLeido[];
}

/** `tgtype`: 1 = por fila, 2 = BEFORE, 4 = INSERT, 8 = DELETE, 16 = UPDATE. */
export const POR_FILA = 1;
export const ANTES = 2;
export const AL_INSERTAR = 4;
export const AL_BORRAR = 8;
export const AL_ACTUALIZAR = 16;

export async function rlsDe(tabla: string): Promise<{ activada: boolean; forzada: boolean }[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT relrowsecurity AS activada, relforcerowsecurity AS forzada FROM pg_catalog.pg_class
      WHERE oid = ('public.' || $1)::regclass`,
    [tabla],
  );
  return rows as { activada: boolean; forzada: boolean }[];
}

export async function politicasDe(tabla: string): Promise<PoliticaLeida[]> {
  return conTransaccionRevertida('propietario', undefined, async (cliente) => {
    await cliente.query('SET LOCAL search_path = pg_catalog, public');
    const { rows } = await cliente.query(
      `SELECT n.nspname AS esquema, c.relname AS tabla, p.polname AS nombre, p.polcmd::text AS comando,
              p.polpermissive AS permisiva,
              pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS usando,
              pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS comprobando
         FROM pg_catalog.pg_policy p
         JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = $1`,
      [tabla],
    );
    return rows as PoliticaLeida[];
  });
}

export interface PrivilegiosDeTabla {
  SELECT: boolean;
  INSERT: boolean;
  UPDATE: boolean;
  DELETE: boolean;
  TRUNCATE: boolean;
  REFERENCES: boolean;
  TRIGGER: boolean;
}

/** Los privilegios de tabla entera de `aquagestion_app`. */
export async function privilegiosDeTabla(tabla: string): Promise<PrivilegiosDeTabla> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.has_table_privilege('aquagestion_app'::name, ('public.' || $1)::regclass, 'SELECT') AS "SELECT",
            pg_catalog.has_table_privilege('aquagestion_app'::name, ('public.' || $1)::regclass, 'INSERT') AS "INSERT",
            pg_catalog.has_table_privilege('aquagestion_app'::name, ('public.' || $1)::regclass, 'UPDATE') AS "UPDATE",
            pg_catalog.has_table_privilege('aquagestion_app'::name, ('public.' || $1)::regclass, 'DELETE') AS "DELETE",
            pg_catalog.has_table_privilege('aquagestion_app'::name, ('public.' || $1)::regclass, 'TRUNCATE') AS "TRUNCATE",
            pg_catalog.has_table_privilege('aquagestion_app'::name, ('public.' || $1)::regclass, 'REFERENCES') AS "REFERENCES",
            pg_catalog.has_table_privilege('aquagestion_app'::name, ('public.' || $1)::regclass, 'TRIGGER') AS "TRIGGER"`,
    [tabla],
  );
  return rows[0] as PrivilegiosDeTabla;
}

/** Las columnas de la tabla que `aquagestion_app` puede actualizar, y las que tienen `REFERENCES`, ordenadas. */
export async function privilegiosDeColumna(
  tabla: string,
): Promise<{ columnas: number; actualizables: string[]; conReferences: string[] }> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT a.attname AS columna,
            pg_catalog.has_column_privilege('aquagestion_app'::name, c.oid, a.attnum, 'UPDATE') AS puede,
            pg_catalog.has_column_privilege('aquagestion_app'::name, c.oid, a.attnum, 'REFERENCES') AS referencia
       FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
      WHERE c.oid = ('public.' || $1)::regclass AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attname`,
    [tabla],
  );
  const filas = rows as { columna: string; puede: boolean; referencia: boolean }[];
  return {
    columnas: filas.length,
    actualizables: filas.filter((fila) => fila.puede).map((fila) => fila.columna),
    conReferences: filas.filter((fila) => fila.referencia).map((fila) => fila.columna),
  };
}
