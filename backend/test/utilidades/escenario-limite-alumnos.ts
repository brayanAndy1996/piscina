// spec: 049-limite-alumnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { type FilaAuditoria, leerAuditoriaDeAcademia } from './datos';
import { filaValida, insertarFila, llenarClase, type Objeto, type RespuestaApi, rutaPublica } from './inscripciones';
import { dniInventado, rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 049 (límite de alumnos por academia). Solo usan SQL (el modelo de datos de la spec), HTTP y los contratos
 * públicos: no importan nada de la implementación.
 */

export const ACCION_LIMITE = 'LIMITE_DE_ALUMNOS_CAMBIADO';
export const CODIGO_CERRADAS = 'INSCRIPCIONES_CERRADAS';
export const MENSAJE_PUBLICO = 'Por ahora no recibimos inscripciones nuevas.';
export const MENSAJE_RECEPCION = 'La academia llegó a su límite de alumnos. Pide la ampliación a Mybra Tech.';

export const RUTA_CONSUMO = '/api/limite-alumnos';
export const rutaLimite = (academiaId: string): string => `/api/plataforma/academias/${academiaId}/limite-alumnos`;

/** Falla con un mensaje claro si la tabla `limites_alumnos` todavía no existe. */
export async function exigirTabla049(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    "SELECT pg_catalog.to_regclass('public.limites_alumnos') IS NOT NULL AS existe",
  );
  expect((rows[0] as { existe: boolean }).existe, 'Falta la funcionalidad de la 049: la tabla limites_alumnos').toBe(
    true,
  );
}

const RUTAS_DE_LA_049: readonly RegExp[] = [
  /^GET \/api\/plataforma\/academias\/:\w+\/limite-alumnos$/,
  /^PUT \/api\/plataforma\/academias\/:\w+\/limite-alumnos$/,
  /^GET \/api\/limite-alumnos$/,
];

/**
 * Falla con un mensaje claro si las rutas de la 049 no están registradas. Evita que una prueba pase por casualidad (el prefijo `/api/plataforma` ya responde
 * 401 sin sesión aunque la ruta no exista).
 */
export function exigirRutas049(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_049) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 049: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// El límite guardado (SQL con el dueño: el modelo de datos de la spec)
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaLimite {
  academia_id: string;
  limite: number | null;
  creado_en: Date;
  actualizado_en: Date;
}

export async function ponerLimite(academiaId: string, limite: number | null): Promise<void> {
  await ejecutarComo(
    'propietario',
    `INSERT INTO limites_alumnos (academia_id, limite, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::int, TIMESTAMPTZ '2026-11-01 10:00:00-05', TIMESTAMPTZ '2026-11-01 10:00:00-05')
     ON CONFLICT (academia_id) DO UPDATE SET limite = EXCLUDED.limite`,
    [academiaId, limite],
    { academiaId },
  );
}

export async function leerFilaDelLimite(academiaId: string): Promise<FilaLimite | undefined> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT academia_id::text AS academia_id, limite, creado_en, actualizado_en FROM limites_alumnos WHERE academia_id = $1::uuid',
    [academiaId],
    { academiaId },
  );
  return (rows as FilaLimite[])[0];
}

export const cambiosDelLimite = (academiaId: string): Promise<FilaAuditoria[]> =>
  leerAuditoriaDeAcademia(academiaId, ACCION_LIMITE);

// ---------------------------------------------------------------------------------------------------------------------
// Personas y matrículas sembradas
// ---------------------------------------------------------------------------------------------------------------------

export interface Mes {
  anio: number;
  mes: number;
}

/** Con «ahora» el miércoles 11/11/2026 (`AHORA_007`): M es noviembre y M+1, diciembre. */
export const MES_ANTERIOR: Mes = { anio: 2026, mes: 10 };
export const MES_M: Mes = { anio: 2026, mes: 11 };
export const MES_M1: Mes = { anio: 2026, mes: 12 };
export const MES_M2: Mes = { anio: 2027, mes: 1 };
export const MES_M3: Mes = { anio: 2027, mes: 2 };

export interface MatriculaSembrada extends Mes {
  estado?: 'VIGENTE' | 'RESERVADA' | 'CANCELADA' | 'FINALIZADA';
  /** Solo con `RESERVADA` sin solicitud: debe ser `null` (pago en verificación). */
  fechaInicio?: string;
  clasesTotales?: number;
  clasesUsadas?: number;
}

export interface OpcionesPersona {
  /** Estado del alumno (por defecto `ALUMNO_ACTIVO`). */
  estado?: 'CLIENTE' | 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
  dni?: string;
  matriculas?: readonly MatriculaSembrada[];
}

const dos = (n: number): string => String(n).padStart(2, '0');

/** Un alumno de la academia con las matrículas pedidas (sin solicitud: como las que deja una renovación). Devuelve su id. */
export async function sembrarPersona(
  academiaId: string,
  planId: string,
  opciones: OpcionesPersona = {},
): Promise<string> {
  const alumnoId = randomUUID();
  await insertarFila('propietario', 'alumnos', academiaId, {
    ...(await filaValida('alumnos', {})),
    id: alumnoId,
    dni: opciones.dni ?? dniInventado(),
    estado: opciones.estado ?? 'ALUMNO_ACTIVO',
  });
  for (const m of opciones.matriculas ?? []) {
    const ultimo = new Date(Date.UTC(m.anio, m.mes, 0)).getUTCDate();
    await insertarFila('propietario', 'matriculas', academiaId, {
      ...(await filaValida('matriculas', { alumnoId, planId })),
      id: randomUUID(),
      anio: m.anio,
      mes: m.mes,
      fecha_inicio: m.fechaInicio ?? `${m.anio}-${dos(m.mes)}-01`,
      fecha_fin: `${m.anio}-${dos(m.mes)}-${dos(ultimo)}`,
      clases_totales: m.clasesTotales ?? 10,
      clases_usadas: m.clasesUsadas ?? 0,
      estado: m.estado ?? 'VIGENTE',
      reserva_vence_en: null,
    });
  }
  return alumnoId;
}

/** `cantidad` alumnos activos (`ALUMNO_ACTIVO`) con su matrícula `VIGENTE` del mes en la clase dada, sembrados de una sola vez. */
export async function sembrarActivos(
  academiaId: string,
  claseId: string,
  planId: string,
  cantidad: number,
  mes: Mes = MES_M,
): Promise<void> {
  await llenarClase(academiaId, claseId, planId, cantidad, { mes });
  await ejecutarComo(
    'propietario',
    `UPDATE alumnos SET estado = 'ALUMNO_ACTIVO' WHERE academia_id = $1::uuid AND apellidos = 'Para el aforo' AND estado = 'CLIENTE'
        AND id IN (SELECT alumno_id FROM matriculas WHERE academia_id = $1::uuid AND estado = 'VIGENTE')`,
    [academiaId],
    { academiaId },
  );
}

/** Lo que la definición de la spec llama «lugares tomados», contado aquí con SQL propio para comparar en las carreras. */
export async function tomadosDeReferencia(academiaId: string, ahora: Date): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `WITH lima AS (SELECT (($2::timestamptz) AT TIME ZONE 'America/Lima') AS ahora),
          m AS (SELECT (EXTRACT(YEAR FROM ahora)::int * 12 + EXTRACT(MONTH FROM ahora)::int - 1) AS actual FROM lima)
     SELECT count(DISTINCT mt.alumno_id)::int AS n
       FROM matriculas mt
       JOIN alumnos a ON a.academia_id = mt.academia_id AND a.id = mt.alumno_id
      CROSS JOIN m
      WHERE mt.academia_id = $1::uuid AND a.estado <> 'INACTIVO' AND (mt.anio * 12 + mt.mes - 1) >= m.actual
        AND (mt.estado = 'VIGENTE'
             OR (mt.estado = 'RESERVADA' AND a.estado = 'CLIENTE' AND (mt.reserva_vence_en IS NULL OR mt.reserva_vence_en > $2::timestamptz)))`,
    [academiaId, ahora],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lo que dice la API
// ---------------------------------------------------------------------------------------------------------------------

/** Lo mínimo del cliente HTTP (sirve el de la inscripción y el del carnet). */
type Cliente = { http: { get(ruta: string, opciones?: { cookie?: string }): Promise<RespuestaApi> } };

export interface OpcionesFormulario {
  nombreCorto?: string;
  consulta?: string;
  cookie?: string;
}

export function pedirFormulario(ctx: Cliente, opciones: OpcionesFormulario = {}): Promise<RespuestaApi> {
  const { nombreCorto = 'academia-a', consulta = '', cookie } = opciones;
  return ctx.http.get(rutaPublica(nombreCorto, `/inscripcion${consulta}`), { cookie });
}

/** El `recibeInscripciones` del formulario (`undefined` si la API todavía no lo manda). */
export async function recibeInscripciones(ctx: Cliente, opciones: OpcionesFormulario = {}): Promise<unknown> {
  const respuesta = await pedirFormulario(ctx, opciones);
  expect(respuesta.status, respuesta.texto).toBe(200);
  return respuesta.body?.['recibeInscripciones'];
}

/** La academia está llena: el formulario lo dice. Se usa para que una prueba de «nunca se bloquea» no pase en vacío. */
export async function exigirAcademiaLlena(ctx: Cliente, nombreCorto = 'academia-a'): Promise<void> {
  expect(await recibeInscripciones(ctx, { nombreCorto }), 'la academia debe estar llena').toBe(false);
}

/**
 * Los lugares tomados de la academia son exactamente `n`: con un límite igual a `n` no recibe personas nuevas y con `n + 1`, sí. Deja guardado el límite
 * `n + 1` (o 1 si `n` es 0).
 */
export async function exigirTomados(
  ctx: Cliente,
  academiaId: string,
  n: number,
  nombreCorto = 'academia-a',
): Promise<void> {
  if (n > 0) {
    await ponerLimite(academiaId, n);
    expect(await recibeInscripciones(ctx, { nombreCorto }), `con límite ${n} y ${n} tomados está llena`).toBe(false);
  }
  await ponerLimite(academiaId, n + 1);
  expect(await recibeInscripciones(ctx, { nombreCorto }), `con límite ${n + 1} y ${n} tomados hay lugar`).toBe(true);
}

export function exigirRespuesta200(respuesta: RespuestaApi): Objeto {
  expect(respuesta.status, respuesta.texto).toBe(200);
  return respuesta.body as Objeto;
}

/** `activos` que ve el Superadmin (`GET /api/plataforma/academias/{id}/limite-alumnos`). */
export async function activosDePlataforma(ctx: Cliente, academiaId: string, cookie: string): Promise<unknown> {
  return exigirRespuesta200(await ctx.http.get(rutaLimite(academiaId), { cookie }))['activos'];
}

/** El consumo que ve el personal de la academia (`GET /api/limite-alumnos`). */
export async function consumoDe(ctx: Cliente, cookie: string): Promise<Objeto> {
  return exigirRespuesta200(await ctx.http.get(RUTA_CONSUMO, { cookie }));
}
