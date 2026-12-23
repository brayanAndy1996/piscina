// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 27 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): siembra cupos por hora en los escenarios (20 donde la clase tenía aforo 20), traduce los ids de clase al `horario` de los contratos y deja de escribir `aforo`.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { asegurarCupo } from './cupos-por-hora';
import { conClienteComo, ejecutarComo, type Contexto, type RolPruebas } from './base-datos';
import type { AppCarnet } from './escenario-carnet';
import type { EscenarioMesSiguiente } from './escenario-mes-siguiente';
import { instanteEnLima, type Objeto, type RespuestaApi } from './inscripciones';
import { crearClaseConVigencia } from './vigencia-clases';
import { type ClaseDePrueba, crearPlanDePrueba, type PlanDePrueba } from './planes-clases';
import { crearUsuarioDePrueba, rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 031b (apertura anticipada del mes siguiente). Solo usan SQL, HTTP y los contratos públicos de `spec.md`
 * y `plan.md` (la tabla `aperturas_inscripcion`, las rutas `GET /api/inscripciones/aperturas` y `PUT /api/inscripciones/aperturas/{mes}`): lo que todavía no
 * existe se pide con un mensaje claro de «Falta la funcionalidad de la 031b».
 *
 * Sembradores de catálogo (criterio 14): `sembrarAperturaDeCatalogo(academiaId)` es el sembrador de la tabla para `SEMBRADORES_POR_TABLA` de
 * `sembradores.ts` (prueba protegida de la 001; su cambio es el A1 de la 031b y lo aprueba Bryan: la entrada `'public.aperturas_inscripcion'` solo
 * delega aquí).
 */

export const ACCION_APERTURA = 'APERTURA_INSCRIPCION_ACTUALIZADA';
export const RUTA_APERTURAS = '/api/inscripciones/aperturas';
export const rutaApertura = (mes: string): string => `${RUTA_APERTURAS}/${mes}`;

/** Instantes de Lima de los ejemplos de la spec (el 05/12/2026 es sábado; el 10/12, jueves; el 18/12, viernes; el 01/01/2027, viernes). */
export const T05_DIC = instanteEnLima('2026-12-05', '10:00');
export const T10_DIC = instanteEnLima('2026-12-10', '10:00');
export const T01_ENE = instanteEnLima('2027-01-01', '00:00');

export const DIC_2026 = { anio: 2026, mes: 12 } as const;
export const ENE_2027 = { anio: 2027, mes: 1 } as const;
export const MES_DIC_TEXTO = '2026-12';
export const MES_ENE_TEXTO = '2027-01';
export const MES_FEB_TEXTO = '2027-02';

// ---------------------------------------------------------------------------------------------------------------------
// La tabla
// ---------------------------------------------------------------------------------------------------------------------

/** Falla con un mensaje claro si la tabla `aperturas_inscripcion` no existe todavía (la funcionalidad de la 031b). */
export async function exigirTablaDeAperturas(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'aperturas_inscripcion' AND c.relkind = 'r'`,
  );
  if ((rows[0] as { n: number }).n === 0) {
    throw new Error('Falta la funcionalidad de la 031b: la tabla "aperturas_inscripcion" no existe.');
  }
}

export type FilaDeAperturaLibre = Record<string, unknown>;

const TIPO_DE_COLUMNA: Readonly<Record<string, string>> = {
  id: 'uuid',
  academia_id: 'uuid',
  anio: 'smallint',
  mes: 'smallint',
  abre_el: 'date',
  actualizado_por: 'uuid',
  creado_en: 'timestamptz',
  actualizado_en: 'timestamptz',
};

/** Una fila válida de la academia (enero de 2027 abierto desde el 10/12/2026), con las columnas que dice `spec.md`; `sobre` cambia lo que cada prueba necesita. */
export function filaDeApertura(
  academiaId: string,
  actualizadoPor: string,
  sobre: FilaDeAperturaLibre = {},
): FilaDeAperturaLibre {
  const ahora = new Date('2026-12-01T15:00:00.000Z');
  return {
    id: randomUUID(),
    academia_id: academiaId,
    anio: 2027,
    mes: 1,
    abre_el: '2026-12-10',
    actualizado_por: actualizadoPor,
    creado_en: ahora,
    actualizado_en: ahora,
    ...sobre,
  };
}

export interface OpcionesDeEscritura {
  contexto?: Contexto;
}

/** `INSERT` de una fila (también inválida) con el rol dado. Con el rol `app` sin contexto, el contexto es el de la academia de la fila. */
export async function insertarApertura(rol: RolPruebas, fila: FilaDeAperturaLibre, contexto?: Contexto): Promise<void> {
  const columnas = Object.keys(fila);
  for (const columna of columnas) {
    if (TIPO_DE_COLUMNA[columna] === undefined)
      throw new Error(`Columna desconocida en la utilidad de pruebas: ${columna}`);
  }
  const marcadores = columnas.map((columna, i) => `$${i + 1}::${TIPO_DE_COLUMNA[columna]}`);
  await ejecutarComo(
    rol,
    `INSERT INTO aperturas_inscripcion (${columnas.join(', ')}) VALUES (${marcadores.join(', ')})`,
    columnas.map((columna) => fila[columna]),
    contexto ?? { academiaId: String(fila['academia_id']) },
  );
}

/** `UPDATE` de las filas que cumplen `academia_id` (y `id`, si se da) con el rol y el contexto dados. Devuelve las filas afectadas. */
export async function actualizarApertura(
  rol: RolPruebas,
  academiaId: string,
  cambios: FilaDeAperturaLibre,
  opciones: { id?: string; contexto?: Contexto } = {},
): Promise<number> {
  const columnas = Object.keys(cambios);
  const valores: unknown[] = [academiaId];
  const asignaciones = columnas.map((columna) => {
    valores.push(cambios[columna]);
    return `${columna} = $${valores.length}::${TIPO_DE_COLUMNA[columna] ?? 'text'}`;
  });
  let donde = 'academia_id = $1::uuid';
  if (opciones.id !== undefined) {
    valores.push(opciones.id);
    donde += ` AND id = $${valores.length}::uuid`;
  }
  const resultado = await ejecutarComo(
    rol,
    `UPDATE aperturas_inscripcion SET ${asignaciones.join(', ')} WHERE ${donde}`,
    valores,
    opciones.contexto ?? { academiaId },
  );
  return resultado.rowCount ?? 0;
}

export interface FilaDeAperturaLeida {
  id: string;
  academia_id: string;
  anio: number;
  mes: number;
  abre_el: string | null;
  actualizado_por: string | null;
  creado_en: Date;
  actualizado_en: Date;
}

/** Las filas de una academia (como dueño), con `abre_el` como texto `AAAA-MM-DD`, por año y mes. */
export async function leerAperturas(academiaId: string): Promise<FilaDeAperturaLeida[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id::text AS id, academia_id::text AS academia_id, anio::int AS anio, mes::int AS mes, to_char(abre_el, 'YYYY-MM-DD') AS abre_el,
            actualizado_por::text AS actualizado_por, creado_en, actualizado_en
       FROM aperturas_inscripcion WHERE academia_id = $1::uuid ORDER BY anio, mes`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaDeAperturaLeida[];
}

/** La fila de un mes `AAAA-MM` de una academia, o `undefined`. */
export async function aperturaDe(academiaId: string, mes: string): Promise<FilaDeAperturaLeida | undefined> {
  const [anio, numero] = mes.split('-').map(Number);
  return (await leerAperturas(academiaId)).find((fila) => fila.anio === anio && fila.mes === numero);
}

/** Todo lo que un rechazo no puede cambiar en las aperturas de las academias dadas (con `actualizado_en`) y su auditoría de aperturas. Un texto para comparar. */
export async function instantaneaDeAperturas(academiaIds: readonly string[]): Promise<string> {
  const resultado: Record<string, unknown> = {};
  for (const academiaId of academiaIds) {
    const filas = await ejecutarComo(
      'propietario',
      'SELECT to_jsonb(a) AS fila FROM aperturas_inscripcion a WHERE a.academia_id = $1::uuid ORDER BY a.anio, a.mes',
      [academiaId],
      { academiaId },
    );
    const auditoria = await ejecutarComo(
      'propietario',
      'SELECT accion, entidad, datos_antes, datos_despues FROM auditoria WHERE academia_id = $1::uuid AND accion = $2 ORDER BY fecha_hora, id',
      [academiaId, ACCION_APERTURA],
      { academiaId },
    );
    resultado[academiaId] = {
      filas: (filas.rows as { fila: unknown }[]).map((r) => r.fila),
      auditoria: auditoria.rows,
    };
  }
  return JSON.stringify(resultado);
}

/**
 * Siembra (como dueño) la apertura de un mes `AAAA-MM` con `abre_el` `AAAA-MM-DD` o `null`, hecha por `actualizadoPor` (un usuario de la academia). Si ya existe la
 * fila del mes, la actualiza.
 */
export async function sembrarApertura(
  academiaId: string,
  mes: string,
  abreEl: string | null,
  actualizadoPor: string,
): Promise<void> {
  const [anio, numero] = mes.split('-').map(Number);
  await ejecutarComo(
    'propietario',
    `INSERT INTO aperturas_inscripcion (id, academia_id, anio, mes, abre_el, actualizado_por, creado_en, actualizado_en)
     VALUES (gen_random_uuid(), $1::uuid, $2::smallint, $3::smallint, $4::date, $5::uuid, TIMESTAMPTZ '2026-12-01 10:00:00-05', TIMESTAMPTZ '2026-12-01 10:00:00-05')
     ON CONFLICT (academia_id, anio, mes) DO UPDATE SET abre_el = EXCLUDED.abre_el, actualizado_por = EXCLUDED.actualizado_por`,
    [academiaId, anio, numero, abreEl, actualizadoPor],
    { academiaId },
  );
}

/**
 * El sembrador de catálogo de la tabla (criterio 14: las pruebas de catálogo de la 001 siguen pasando con la tabla nueva). Cada llamada crea un administrador nuevo de
 * la misma academia y deja la apertura de enero de 2027 (`abre_el` `2026-12-10`) hecha por él; si la fila ya existe, la reemplaza (hay una fila por academia y mes).
 */
export async function sembrarAperturaDeCatalogo(academiaId: string): Promise<void> {
  const administrador = await crearUsuarioDePrueba({ academiaId, rol: 'ADMIN' });
  await sembrarApertura(academiaId, MES_ENE_TEXTO, '2026-12-10', administrador.id);
}

/** Ejecuta `trabajo` con una conexión del rol dado y devuelve el código de error de PostgreSQL si falla (o `null`). */
export async function codigoDeErrorSql(trabajo: () => Promise<unknown>): Promise<string | null> {
  try {
    await trabajo();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? 'sin-codigo';
  }
}

/** Ejecuta `sql` con el rol, el contexto de la academia y la zona horaria de la sesión dados (en una transacción propia). Propaga el error de PostgreSQL con su `code`. */
export async function conZonaDeSesion(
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

// ---------------------------------------------------------------------------------------------------------------------
// La API de las aperturas
// ---------------------------------------------------------------------------------------------------------------------

export interface MesDeApertura {
  mes: string;
  abreEl: string | null;
  ventanaDesde: string;
  inscripcionDesde: string;
  abierta: boolean;
}

export interface RespuestaDeAperturas {
  hoy: string;
  meses: MesDeApertura[];
}

type Cliente = Pick<AppCarnet, 'http'>;

export const pedirAperturas = (ctx: Cliente, cookie?: string, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.enviar('GET', `${RUTA_APERTURAS}${consulta}`, { cookie });

export const programarApertura = (
  ctx: Cliente,
  cookie: string | undefined,
  mes: string,
  cuerpo: unknown,
  consulta = '',
): Promise<RespuestaApi> => ctx.http.enviar('PUT', `${rutaApertura(mes)}${consulta}`, { cookie, cuerpo });

/** `{ abreEl }` y nada más. */
export const conAbreEl = (abreEl: string | null): Objeto => ({ abreEl });

/** El cuerpo de un `GET` o un `PUT` exitoso (falla con el estado y el texto recibidos si no es un 200). */
export function aperturasDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): RespuestaDeAperturas {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 400)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as RespuestaDeAperturas;
}

/** Falla con un mensaje claro si las dos rutas de las aperturas no están registradas (la funcionalidad no existe todavía). */
export function exigirRutasDeAperturas(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of [/^GET \/api\/inscripciones\/aperturas$/, /^PUT \/api\/inscripciones\/aperturas\/:\w+$/]) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 031b: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Contratos
// ---------------------------------------------------------------------------------------------------------------------

interface EsquemaDePrueba {
  safeParse(valor: unknown): { success: boolean; error?: unknown };
}

export interface ContratosDe031b {
  aperturasInscripcionSchema: EsquemaDePrueba;
  programarAperturaSchema: EsquemaDePrueba;
  mesesInscripcionSchema: EsquemaDePrueba;
}

/** Los esquemas de `@aquagestion/contratos` que agrega la 031b (criterio 24). Falla con un mensaje claro si faltan. */
export async function cargarContratosDe031b(): Promise<ContratosDe031b> {
  const modulo = (await import('@aquagestion/contratos')) as Record<string, unknown>;
  for (const nombre of ['aperturasInscripcionSchema', 'programarAperturaSchema', 'mesesInscripcionSchema']) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 031b: @aquagestion/contratos no exporta ${nombre}.`);
    }
  }
  return modulo as unknown as ContratosDe031b;
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario de enero de 2027 (criterio 17)
// ---------------------------------------------------------------------------------------------------------------------

export interface EscenarioDeVerano {
  /** El plan «Verano» (S/ 150.00, 12 clases, lunes, miércoles y viernes a las 16:00), vigente desde el 01/01/2027. */
  verano: PlanDePrueba;
  /** Tres clases `BASICO` de los lunes, miércoles y viernes a las 16:00, vigentes de 2027-01 a 2027-03. */
  v: ClaseDePrueba[];
}

/** El plan «Verano» y las tres clases v de A (cada una con su entrenador: un entrenador no da dos clases en el mismo bloque). */
export async function crearVerano(academiaId: string): Promise<EscenarioDeVerano> {
  const verano = await crearPlanDePrueba(academiaId, {
    nombre: 'Verano',
    veces_por_semana: 3,
    clases_por_mes: 12,
    precio: '150.00',
    dias_permitidos: [1, 3, 5],
    franjas_permitidas: ['16:00'],
    niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    vigencia_inicio: '2027-01-01',
    vigencia_fin: null,
  });
  // 038b: la hora de las v queda con cupo 30 (el aforo que tenían las clases).
  await asegurarCupo(academiaId, '16:00', 30);
  const v: ClaseDePrueba[] = [];
  for (const dia of [1, 3, 5]) {
    v.push(
      await crearClaseConVigencia(academiaId, {
        dia,
        hora: '16:00',
        nivel: 'BASICO',
        inicio: '2027-01-01',
        fin: '2027-03-31',
      }),
    );
  }
  return { verano, v };
}

/** El administrador de A del escenario (quien «programa» las aperturas sembradas). */
export const adminDeA = (esc: Pick<EscenarioMesSiguiente, 'e'>): string => esc.e.adminA.id;
