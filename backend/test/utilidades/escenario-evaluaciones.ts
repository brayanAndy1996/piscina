// spec: 013-evaluaciones-nivel (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 1 y 6; D-43 punto 10): las matrículas se siembran sin las columnas que borra la migración (`es_proporcional`, `clases_por_mes_plan` y las del descuento).
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 12 y 13; D-43, P6): suma `propuestasDe`, que lee las versiones que envía el entrenador. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo, type RolPruebas } from './base-datos';
import { type AlumnoDeAsistencia } from './escenario-asistencia';
import { AHORA_012, type EscenarioDelEntrenador } from './escenario-entrenador';
import { type Objeto } from './inscripciones';
import { insertarFila } from './inscripciones';
import { rutasRegistradas } from './usuarios';
import { insertarHorariosDeClases } from './horarios';

/**
 * Utilidades de las pruebas protegidas de la 013 (evaluaciones, nivel por estilo y cambio de nivel). Solo usan SQL, HTTP y los contratos públicos de `spec.md`: no
 * importan nada de la implementación nueva. Reutilizan el escenario de la 012 (A y B con sus usuarios, dos entrenadores con clases propias, planes de una y de dos
 * clases por semana) y le suman las rutas, el cuerpo de cada petición y el acceso directo a las dos tablas nuevas (como dueño o como app, con el contexto de la
 * academia). Lo que todavía no existe (las dos tablas y las rutas) se exige con un mensaje claro y DESPUÉS de sembrar, para que la corrida en rojo también
 * valide los sembradores: ninguna prueba pasa por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_BANDEJA = '/api/cambios-de-nivel';
export const RUTA_MI_PROGRESO = '/api/mi-panel/progreso';
export const rutaEvaluaciones = (alumnoId: string): string => `/api/mis-alumnos/${alumnoId}/evaluaciones`;
export const rutaEvaluacion = (alumnoId: string): string => `/api/mis-alumnos/${alumnoId}/evaluacion`;
export const rutaRecomendar = (alumnoId: string): string => `/api/mis-alumnos/${alumnoId}/recomendacion-nivel`;
export const rutaAprobar = (solicitudId: string): string => `/api/cambios-de-nivel/${solicitudId}/aprobacion`;
export const rutaRechazar = (solicitudId: string): string => `/api/cambios-de-nivel/${solicitudId}/rechazo`;
export const rutaProgresoDelPersonal = (alumnoId: string): string => `/api/alumnos/${alumnoId}/progreso`;

const RUTAS_DE_LA_013: readonly RegExp[] = [
  /^GET \/api\/mis-alumnos\/:\w+\/evaluaciones$/,
  /^PUT \/api\/mis-alumnos\/:\w+\/evaluacion$/,
  /^POST \/api\/mis-alumnos\/:\w+\/recomendacion-nivel$/,
  /^GET \/api\/cambios-de-nivel$/,
  /^POST \/api\/cambios-de-nivel\/:\w+\/aprobacion$/,
  /^POST \/api\/cambios-de-nivel\/:\w+\/rechazo$/,
  /^GET \/api\/alumnos\/:\w+\/progreso$/,
  /^GET \/api\/mi-panel\/progreso$/,
];

/** Falla con un mensaje claro si alguna de las rutas de la 013 no está registrada (la funcionalidad no existe todavía). */
export function exigirRutasDe013(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_013) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 013: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

/** Falla con un mensaje claro si la migración de la 013 todavía no creó las dos tablas. */
export async function exigirTablasDe013(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.evaluaciones') IS NOT NULL AS evaluaciones,
            pg_catalog.to_regclass('public.solicitudes_cambio_nivel') IS NOT NULL AS solicitudes`,
  );
  const fila = rows[0] as { evaluaciones: boolean; solicitudes: boolean };
  expect(
    fila.evaluaciones,
    'Falta la funcionalidad de la 013: la migración de la tabla evaluaciones no está aplicada',
  ).toBe(true);
  expect(
    fila.solicitudes,
    'Falta la funcionalidad de la 013: la migración de la tabla solicitudes_cambio_nivel no está aplicada',
  ).toBe(true);
}

/** Las dos comprobaciones juntas: se llama al final del `beforeEach`, después de sembrar. */
export async function exigirFuncionalidadDe013(ctx: { app: NestExpressApplication }): Promise<void> {
  await exigirTablasDe013();
  exigirRutasDe013(ctx.app);
}

const FALTA_LA_TABLA = new Set(['42P01', '42704']);

/** Convierte «no existe la tabla» en un mensaje claro de funcionalidad pendiente. */
export async function conMensajeDe013<T>(trabajo: () => Promise<T>): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (
      code !== undefined &&
      FALTA_LA_TABLA.has(code) &&
      /evaluaciones|solicitudes_cambio_nivel|estado_solicitud_cambio_nivel/.test(message ?? '')
    ) {
      throw new Error('Falta la funcionalidad de la 013: la migración de las tablas nuevas no está aplicada.', {
        cause: error,
      });
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Constantes del escenario
// ---------------------------------------------------------------------------------------------------------------------

export { AHORA_012 };
export const MES_ACTUAL = '2026-11';
export const NIVELES = ['BASICO', 'INTERMEDIO', 'AVANZADO'] as const;
export const ESTILOS = ['crol', 'espalda', 'pecho', 'mariposa'] as const;
export const CREADA_EN = new Date('2026-11-10T15:00:00.000Z');

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos de las peticiones (contratos de `spec.md`, «Contrato»)
// ---------------------------------------------------------------------------------------------------------------------

/** Un cuerpo válido de `guardarEvaluacionSchema` para noviembre de 2026; `sobre` cambia o agrega campos (`undefined` quita el campo). */
export function cuerpoEvaluacion(sobre: Objeto = {}): Objeto {
  const cuerpo: Objeto = {
    mes: MES_ACTUAL,
    crol: 'INTERMEDIO',
    espalda: 'BASICO',
    pecho: null,
    mariposa: null,
    resistencia: 'INTERMEDIO',
    respiracion: 'BASICO',
    tiempo25m: 1845,
    tiempo50m: 4020,
    observaciones: 'Mejoró la patada en crol',
    ...sobre,
  };
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** Un cuerpo válido de `recomendarNivelSchema`. */
export function cuerpoRecomendacion(sobre: Objeto = {}): Objeto {
  const cuerpo: Objeto = {
    nivelPropuesto: 'INTERMEDIO',
    motivo: 'Domina los cuatro estilos del nivel',
    ...sobre,
  };
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** Un cuerpo válido de `rechazarCambioNivelSchema`. */
export function cuerpoRechazo(sobre: Objeto = {}): Objeto {
  const cuerpo: Objeto = { motivo: 'Todavía no domina la respiración', ...sobre };
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** Los diez campos del cuerpo del `PUT` que se guardan (todos menos `mes`), con la columna de la base que los guarda. */
export const COLUMNA_DEL_CAMPO = {
  crol: 'nivel_crol',
  espalda: 'nivel_espalda',
  pecho: 'nivel_pecho',
  mariposa: 'nivel_mariposa',
  resistencia: 'resistencia',
  respiracion: 'respiracion',
  tiempo25m: 'tiempo_25m_cs',
  tiempo50m: 'tiempo_50m_cs',
  observaciones: 'observaciones',
} as const;

export type CampoDeLaEvaluacion = keyof typeof COLUMNA_DEL_CAMPO;

// ---------------------------------------------------------------------------------------------------------------------
// Las dos tablas (como dueño o como app, con el contexto de la academia)
// ---------------------------------------------------------------------------------------------------------------------

export type Columnas = Record<string, unknown>;

export interface OpcionesDeEscritura {
  contexto?: { academiaId?: string; plataforma?: boolean | string };
}

function contextoDe(academiaId: string, opciones: OpcionesDeEscritura) {
  return 'contexto' in opciones ? opciones.contexto : { academiaId };
}

const TIPO_DE_COLUMNA: Readonly<Record<string, string>> = {
  id: 'uuid',
  academia_id: 'uuid',
  alumno_id: 'uuid',
  entrenador_id: 'uuid',
  anio: 'smallint',
  mes: 'smallint',
  nivel_crol: 'nivel_natacion',
  nivel_espalda: 'nivel_natacion',
  nivel_pecho: 'nivel_natacion',
  nivel_mariposa: 'nivel_natacion',
  resistencia: 'nivel_natacion',
  respiracion: 'nivel_natacion',
  tiempo_25m_cs: 'integer',
  tiempo_50m_cs: 'integer',
  observaciones: 'text',
  nivel_actual: 'nivel_natacion',
  nivel_propuesto: 'nivel_natacion',
  motivo: 'text',
  estado: 'estado_solicitud_cambio_nivel',
  resuelta_por: 'uuid',
  resuelta_en: 'timestamptz',
  motivo_rechazo: 'text',
  creado_en: 'timestamptz',
  actualizado_en: 'timestamptz',
};

function tipoDe(columna: string): string {
  const tipo = TIPO_DE_COLUMNA[columna];
  if (tipo === undefined) throw new Error(`Columna desconocida en la utilidad de pruebas de la 013: ${columna}`);
  return tipo;
}

async function insertarEn(
  tabla: 'evaluaciones' | 'solicitudes_cambio_nivel',
  rol: RolPruebas,
  academiaId: string,
  columnas: Columnas,
  opciones: OpcionesDeEscritura,
): Promise<void> {
  const todas: Columnas = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${tipoDe(nombre)}`);
  await conMensajeDe013(() =>
    ejecutarComo(
      rol,
      `INSERT INTO ${tabla} (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
      Object.values(todas),
      contextoDe(academiaId, opciones),
    ),
  );
}

async function actualizarEn(
  tabla: 'evaluaciones' | 'solicitudes_cambio_nivel',
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: Columnas,
  opciones: OpcionesDeEscritura,
): Promise<number> {
  const columnas = Object.keys(cambios);
  const asignaciones = columnas.map((columna, i) => `${columna} = $${i + 1}::${tipoDe(columna)}`);
  const resultado = await conMensajeDe013(() =>
    ejecutarComo(
      rol,
      `UPDATE ${tabla} SET ${asignaciones.join(', ')} WHERE id = $${columnas.length + 1}::uuid`,
      [...Object.values(cambios), id],
      contextoDe(academiaId, opciones),
    ),
  );
  return resultado.rowCount ?? 0;
}

// ---- evaluaciones ----

export interface FilaEvaluacion {
  id: string;
  academia_id: string;
  alumno_id: string;
  entrenador_id: string;
  anio: number;
  mes: number;
  nivel_crol: string | null;
  nivel_espalda: string | null;
  nivel_pecho: string | null;
  nivel_mariposa: string | null;
  resistencia: string | null;
  respiracion: string | null;
  tiempo_25m_cs: number | null;
  tiempo_50m_cs: number | null;
  observaciones: string | null;
  creado_en: Date;
  actualizado_en: Date;
}

export interface PadresDeLaEvaluacion {
  alumnoId: string;
  entrenadorId: string;
}

/** Una evaluación válida de noviembre de 2026 (con `nivel_crol` y la observación; el resto nulo), con sus fechas fijas. */
export function filaEvaluacionValida(padres: PadresDeLaEvaluacion, sobre: Columnas = {}): Columnas {
  const fila: Columnas = {
    id: randomUUID(),
    alumno_id: padres.alumnoId,
    entrenador_id: padres.entrenadorId,
    anio: 2026,
    mes: 11,
    nivel_crol: 'INTERMEDIO',
    nivel_espalda: null,
    nivel_pecho: null,
    nivel_mariposa: null,
    resistencia: null,
    respiracion: null,
    tiempo_25m_cs: null,
    tiempo_50m_cs: null,
    observaciones: null,
    creado_en: CREADA_EN,
    actualizado_en: CREADA_EN,
    ...sobre,
  };
  for (const [clave, valor] of Object.entries(fila)) if (valor === undefined) delete fila[clave];
  return fila;
}

/** `INSERT` directo en `evaluaciones` (con cualquier valor, también inválido); el error de PostgreSQL (con su `code` y su `constraint`) se propaga tal cual. */
export function insertarEvaluacion(
  rol: RolPruebas,
  academiaId: string,
  columnas: Columnas,
  opciones: OpcionesDeEscritura = {},
): Promise<void> {
  return insertarEn('evaluaciones', rol, academiaId, columnas, opciones);
}

/** `UPDATE` directo de una evaluación por id; devuelve las filas afectadas. */
export function actualizarEvaluacion(
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: Columnas,
  opciones: OpcionesDeEscritura = {},
): Promise<number> {
  return actualizarEn('evaluaciones', rol, academiaId, id, cambios, opciones);
}

/** Las evaluaciones de una academia (como dueño, filtrando por su `academia_id`), por mes, entrenador e id. */
export async function leerEvaluaciones(academiaId: string): Promise<FilaEvaluacion[]> {
  const { rows } = await conMensajeDe013(() =>
    ejecutarComo(
      'propietario',
      `SELECT id, academia_id, alumno_id, entrenador_id, anio::int AS anio, mes::int AS mes,
              nivel_crol::text AS nivel_crol, nivel_espalda::text AS nivel_espalda, nivel_pecho::text AS nivel_pecho,
              nivel_mariposa::text AS nivel_mariposa, resistencia::text AS resistencia, respiracion::text AS respiracion,
              tiempo_25m_cs, tiempo_50m_cs, observaciones, creado_en, actualizado_en
         FROM evaluaciones WHERE academia_id = $1::uuid ORDER BY anio, mes, entrenador_id, id`,
      [academiaId],
      { academiaId },
    ),
  );
  return rows as FilaEvaluacion[];
}

/** Las evaluaciones de un alumno en un mes (`anio`, `mes`), de cualquier entrenador. */
export async function evaluacionesDe(
  academiaId: string,
  alumnoId: string,
  anio = 2026,
  mes = 11,
): Promise<FilaEvaluacion[]> {
  return (await leerEvaluaciones(academiaId)).filter(
    (fila) => fila.alumno_id === alumnoId && fila.anio === anio && fila.mes === mes,
  );
}

/**
 * Historia 041a (criterios 12 y 13): el `PUT` del entrenador ya no escribe en `evaluaciones` sino en `propuestas_evaluacion`, una fila por versión. Las versiones de un
 * alumno en un mes (como dueño, con `estado`), de la más antigua a la más nueva; `contenidoDeLaFila` sirve igual. Falla con un mensaje claro si falta la tabla.
 */
export async function propuestasDe(
  academiaId: string,
  alumnoId: string,
  anio = 2026,
  mes = 11,
): Promise<(FilaEvaluacion & { estado: string })[]> {
  try {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT id, academia_id, alumno_id, entrenador_id, anio::int AS anio, mes::int AS mes,
              nivel_crol::text AS nivel_crol, nivel_espalda::text AS nivel_espalda, nivel_pecho::text AS nivel_pecho,
              nivel_mariposa::text AS nivel_mariposa, resistencia::text AS resistencia, respiracion::text AS respiracion,
              tiempo_25m_cs, tiempo_50m_cs, observaciones, estado::text AS estado, creado_en, actualizado_en
         FROM propuestas_evaluacion
        WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3 AND mes = $4 ORDER BY creado_en, id`,
      [academiaId, alumnoId, anio, mes],
      { academiaId },
    );
    return rows as (FilaEvaluacion & { estado: string })[];
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (code === '42P01' && /propuestas_evaluacion/.test(message ?? '')) {
      throw new Error('Falta la funcionalidad de la 041a: la tabla propuestas_evaluacion no existe.', { cause: error });
    }
    throw error;
  }
}

/** El contenido de una fila con los nombres del cuerpo del `PUT` (para compararlo con lo que se mandó). */
export function contenidoDeLaFila(fila: FilaEvaluacion): Record<CampoDeLaEvaluacion, string | number | null> {
  const contenido = {} as Record<CampoDeLaEvaluacion, string | number | null>;
  for (const [campo, columna] of Object.entries(COLUMNA_DEL_CAMPO) as [CampoDeLaEvaluacion, keyof FilaEvaluacion][]) {
    contenido[campo] = fila[columna] as string | number | null;
  }
  return contenido;
}

/** Los nueve campos de un cuerpo del `PUT` (sin `mes`), para comparar con `contenidoDeLaFila`. */
export function camposDelCuerpo(cuerpo: Objeto): Record<CampoDeLaEvaluacion, unknown> {
  const campos = {} as Record<CampoDeLaEvaluacion, unknown>;
  for (const campo of Object.keys(COLUMNA_DEL_CAMPO) as CampoDeLaEvaluacion[]) campos[campo] = cuerpo[campo] ?? null;
  return campos;
}

// ---- solicitudes_cambio_nivel ----

export interface FilaSolicitud {
  id: string;
  academia_id: string;
  alumno_id: string;
  entrenador_id: string;
  nivel_actual: string;
  nivel_propuesto: string;
  motivo: string;
  estado: string;
  resuelta_por: string | null;
  resuelta_en: Date | null;
  motivo_rechazo: string | null;
  creado_en: Date;
  actualizado_en: Date;
}

export interface PadresDeLaSolicitud {
  alumnoId: string;
  entrenadorId: string;
}

/** Una recomendación `PENDIENTE` válida: del nivel `AVANZADO` al `INTERMEDIO`, con un motivo y sus fechas fijas. */
export function filaSolicitudValida(padres: PadresDeLaSolicitud, sobre: Columnas = {}): Columnas {
  const fila: Columnas = {
    id: randomUUID(),
    alumno_id: padres.alumnoId,
    entrenador_id: padres.entrenadorId,
    nivel_actual: 'AVANZADO',
    nivel_propuesto: 'INTERMEDIO',
    motivo: 'Mejoró su técnica en crol',
    estado: 'PENDIENTE',
    resuelta_por: null,
    resuelta_en: null,
    motivo_rechazo: null,
    creado_en: CREADA_EN,
    actualizado_en: CREADA_EN,
    ...sobre,
  };
  for (const [clave, valor] of Object.entries(fila)) if (valor === undefined) delete fila[clave];
  return fila;
}

/** `INSERT` directo en `solicitudes_cambio_nivel` (con cualquier valor, también inválido); el error de PostgreSQL se propaga tal cual. */
export function insertarSolicitud(
  rol: RolPruebas,
  academiaId: string,
  columnas: Columnas,
  opciones: OpcionesDeEscritura = {},
): Promise<void> {
  return insertarEn('solicitudes_cambio_nivel', rol, academiaId, columnas, opciones);
}

/** `UPDATE` directo de una recomendación por id; devuelve las filas afectadas. */
export function actualizarSolicitud(
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: Columnas,
  opciones: OpcionesDeEscritura = {},
): Promise<number> {
  return actualizarEn('solicitudes_cambio_nivel', rol, academiaId, id, cambios, opciones);
}

/** Las recomendaciones de una academia (como dueño, filtrando por su `academia_id`), de la más antigua a la más nueva. */
export async function leerSolicitudes(academiaId: string): Promise<FilaSolicitud[]> {
  const { rows } = await conMensajeDe013(() =>
    ejecutarComo(
      'propietario',
      `SELECT id, academia_id, alumno_id, entrenador_id, nivel_actual::text AS nivel_actual, nivel_propuesto::text AS nivel_propuesto,
              motivo, estado::text AS estado, resuelta_por, resuelta_en, motivo_rechazo, creado_en, actualizado_en
         FROM solicitudes_cambio_nivel WHERE academia_id = $1::uuid ORDER BY creado_en, id`,
      [academiaId],
      { academiaId },
    ),
  );
  return rows as FilaSolicitud[];
}

export async function solicitudesDe(academiaId: string, alumnoId: string): Promise<FilaSolicitud[]> {
  return (await leerSolicitudes(academiaId)).filter((fila) => fila.alumno_id === alumnoId);
}

export async function solicitudPorId(academiaId: string, id: string): Promise<FilaSolicitud | undefined> {
  return (await leerSolicitudes(academiaId)).find((fila) => fila.id === id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Sembradores del escenario de la 013 (como dueño, sin pasar por la API)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Una recomendación `PENDIENTE` del entrenador al alumno (nivel actual `AVANZADO`, el de los alumnos de la 012, y nivel propuesto `INTERMEDIO`, salvo que
 * `sobre` diga otra cosa). Devuelve su id.
 */
export async function crearRecomendacionPendiente(
  academiaId: string,
  padres: PadresDeLaSolicitud,
  sobre: Columnas = {},
): Promise<string> {
  const fila = filaSolicitudValida(padres, sobre);
  await insertarSolicitud('propietario', academiaId, fila);
  return fila['id'] as string;
}

/** Una evaluación de noviembre sembrada: la de `entrenadorId` para el alumno, con `sobre` sobre los valores de `filaEvaluacionValida`. Devuelve su id. */
export async function crearEvaluacionSembrada(
  academiaId: string,
  padres: PadresDeLaEvaluacion,
  sobre: Columnas = {},
): Promise<string> {
  const fila = filaEvaluacionValida(padres, sobre);
  await insertarEvaluacion('propietario', academiaId, fila);
  return fila['id'] as string;
}

/** Una matrícula `VIGENTE` de diciembre de 2026 en las clases dadas (como la de una renovación ya pagada). Devuelve su id. */
export async function agregarMatriculaDeDiciembre(
  esc: EscenarioDelEntrenador,
  alumno: AlumnoDeAsistencia,
  claseIds: readonly string[],
): Promise<string> {
  const matriculaId = randomUUID();
  await insertarFila('propietario', 'matriculas', alumno.academiaId, {
    id: matriculaId,
    alumno_id: alumno.alumnoId,
    plan_id: esc.e.plan.id,
    anio: 2026,
    mes: 12,
    fecha_inicio: '2026-12-01',
    fecha_fin: '2026-12-31',
    clases_totales: 12,
    clases_usadas: 0,
    precio_plan: '120.00',
    monto_calculado: '120.00',
    estado: 'VIGENTE',
    reserva_vence_en: null,
    creado_en: new Date('2026-11-11T15:00:00.000Z'),
    actualizado_en: new Date('2026-11-11T15:00:00.000Z'),
  });
  await insertarHorariosDeClases(alumno.academiaId, matriculaId, claseIds);
  return matriculaId;
}

/** El nivel general de un alumno (como dueño). */
export async function nivelDelAlumno(academiaId: string, alumnoId: string): Promise<string> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT nivel::text AS nivel FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, alumnoId],
    { academiaId },
  );
  return (rows[0] as { nivel: string }).nivel;
}

/** Cambia el nivel general de un alumno directamente en la base (como dueño), para armar un caso. */
export async function fijarNivelDelAlumno(academiaId: string, alumnoId: string, nivel: string): Promise<void> {
  await ejecutarComo(
    'propietario',
    'UPDATE alumnos SET nivel = $3::nivel_natacion WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, alumnoId, nivel],
    { academiaId },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Lectura de las respuestas
// ---------------------------------------------------------------------------------------------------------------------

/** El campo `detalles` de una respuesta de error, o `undefined`. */
export function detallesDe(respuesta: { body: Objeto | null }): Record<string, unknown> | undefined {
  const detalles = respuesta.body?.['detalles'];
  return detalles !== null && typeof detalles === 'object' ? (detalles as Record<string, unknown>) : undefined;
}

/** Estado y código de una respuesta, para comparar de una vez. */
export function resumen(respuesta: { status: number; body: Objeto | null }): [number, unknown] {
  return [respuesta.status, respuesta.body?.['codigo']];
}

/** Los textos de las filas de una tabla de la instantánea que contienen `texto` (para comprobar que algo no se escribió). */
export function filasConTexto(instantanea: Record<string, string[]>, tabla: string, texto: string): string[] {
  return (instantanea[tabla] ?? []).filter((fila) => fila.includes(texto));
}

/** `instantaneaDeTodasLasTablas` sin las tablas que una prueba espera que cambien. */
export function sinTablas(instantanea: Record<string, string[]>, tablas: readonly string[]): Record<string, string[]> {
  const resultado: Record<string, string[]> = {};
  for (const [tabla, filas] of Object.entries(instantanea)) if (!tablas.includes(tabla)) resultado[tabla] = filas;
  return resultado;
}

/** Solo algunas tablas de la instantánea. */
export function soloTablas(instantanea: Record<string, string[]>, tablas: readonly string[]): Record<string, string[]> {
  const resultado: Record<string, string[]> = {};
  for (const tabla of tablas) resultado[tabla] = instantanea[tabla] ?? [];
  return resultado;
}
