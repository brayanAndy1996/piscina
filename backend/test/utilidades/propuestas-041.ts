// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ejecutarComo, type RolPruebas } from './base-datos';
import { ponerHorario } from './dia-y-hora';
import { type AlumnoDeAsistencia } from './escenario-asistencia';
import { type AppCarnet } from './escenario-carnet';
import {
  AHORA_012,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  OCTUBRE_012,
  prepararEscenarioDelEntrenador,
  rutaMiAlumno,
  sesionesDe012,
} from './escenario-entrenador';
import {
  CREADA_EN,
  cuerpoEvaluacion,
  cuerpoRecomendacion,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaRecomendar,
} from './escenario-evaluaciones';
import { type Objeto, type RespuestaApi } from './inscripciones';
import { type ClaseDePrueba, crearClaseDePrueba } from './planes-clases';
import { cookieDeUsuario, crearUsuarioDePrueba, rutasRegistradas, type UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 041a (ficha limitada, propuestas y aprobaciones). Solo usan SQL, HTTP y el contrato de `spec.md`: no importan
 * nada de la implementación nueva. Reutilizan el escenario de la 012 (A y B, E1 y E2 con sus clases) y el cuerpo de la evaluación de la 013.
 *
 * FIRMAS
 *
 * Escenario (el reloj queda en `AHORA_012`, domingo 15/11/2026 a las 10:00 de Lima; las clases nunca caen en domingo):
 *   sembrarEscenario041(ctx: AppCarnet): Promise<Escenario041>
 *     esc.e.A / esc.e.B (academias), esc.e.adminA (AD), esc.e.secretariaA (S), esc.E1, esc.E2, esc.E3 (sin clases), esc.c1, esc.c1b, esc.c2, esc.c2b,
 *     esc.x1 (clase c1 de E1), esc.x2 (clase c2 de E2), esc.sinEntrenador (lunes 07:00, sin clase), esc.vencido (`ALUMNO_VENCIDO`, matrícula de octubre
 *     `FINALIZADA` en c2), esc.cliente (`CLIENTE`, en c1), esc.inactivo (`INACTIVO`, en c1), esc.EB (entrenador de B), esc.cB, esc.xB (alumno de B en cB).
 *     Todos menores (nacidos el 10/03/2014), con apoderado, ficha médica (`fichaDe041(clave)`) y cuenta de `ALUMNO`.
 *   sesiones041(ctx, esc, instante?) -> { admin, secretaria, e1, e2, e3, eb, adminB, secretariaB, ... (las de `sesionesDe012`) }
 *   cookieDelAlumno041(alumno, instante?) -> cookie de ese alumno
 *
 * Exigencias (falla con un mensaje claro; llamar DESPUÉS de sembrar):
 *   exigirTablasDe041(): Promise<void>
 *   exigirRutasDe041(app): void
 *
 * Tablas, como dueño (todas aceptan un estado válido; como la base solo deja insertar `PENDIENTE`, se inserta y luego se resuelve):
 *   insertarPropuestaEvaluacion({ academiaId, alumnoId, entrenadorId, estado?, anio?, mes?, campos?, resueltaPor?, resueltaEn?, motivoRechazo?,
 *     creadoEn?, id? }): Promise<string>                       estado: PENDIENTE | CONFIRMADA | RECHAZADA | REEMPLAZADA
 *   insertarComentario({ academiaId, alumnoId, entrenadorId, texto?, estado?, resueltaPor?, resueltaEn?, motivoRechazo?, anuladaPor?, anuladaEn?,
 *     motivoAnulacion?, claveIdempotencia?, creadoEn?, id? }): Promise<string>   estado: PENDIENTE | CONFIRMADA | RECHAZADA | ANULADA
 *   leerPropuestas(academiaId, { alumnoId?, entrenadorId? }?): Promise<FilaPropuesta[]>   (por creado_en e id)
 *   leerComentarios(academiaId, { alumnoId?, entrenadorId? }?): Promise<FilaComentario[]> (por creado_en e id)
 *
 * SQL directo (pruebas del modelo, con cualquier valor; el error de PostgreSQL se propaga con su `code`):
 *   filaPropuestaValida(padres, sobre?), filaComentarioValida(padres, sobre?) -> columnas (una `PENDIENTE` válida; `undefined` quita la columna)
 *   insertarFilaDe041(tabla, rol, academiaId, columnas, opciones?): Promise<void>
 *   actualizarFilaDe041(tabla, rol, academiaId, id, cambios, opciones?): Promise<number>
 *
 * Cuerpos: cuerpoEvaluacion(sobre?), cuerpoRecomendacion(sobre?) (los de la 013), cuerpoComentario(sobre?), cuerpoMotivo(sobre?)
 *
 * Rutas: RUTA_BUSCAR, RUTA_MIS_PROPUESTAS, RUTA_APROBACIONES, RUTA_COMENTARIOS_DEL_PANEL, rutaMiAlumno, rutaEvaluaciones, rutaEvaluacion,
 *   rutaRecomendar, rutaMisComentarios(alumnoId), rutaComentariosDelPersonal(alumnoId), rutaAprobacionDe(tipo, id), rutaRechazoDe(tipo, id),
 *   rutaAnulacionDe(comentarioId)
 *
 * Atajos HTTP (ctx, cookie, ...): buscarAlumnos(texto | cuerpo), leerFicha(alumnoId), leerEvaluaciones041(alumnoId), enviarEvaluacion(alumnoId, cuerpo?),
 *   recomendarNivel(alumnoId, cuerpo?), leerMisComentarios(alumnoId), comentar(alumnoId, cuerpo?), leerMisPropuestas(), leerBandeja(tipo?),
 *   aprobarPropuesta(tipo, id, cuerpo?), rechazarPropuesta(tipo, id, cuerpo?), anularComentario(id, cuerpo?), leerComentariosDelPersonal(alumnoId),
 *   leerComentariosDelPanel()
 */

export {
  AHORA_012,
  cuerpoEvaluacion,
  cuerpoRecomendacion,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaMiAlumno,
  rutaRecomendar,
};

// ---------------------------------------------------------------------------------------------------------------------
// Rutas del contrato
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_BUSCAR = '/api/mis-alumnos/buscar';
export const RUTA_MIS_PROPUESTAS = '/api/mis-propuestas';
export const RUTA_APROBACIONES = '/api/aprobaciones';
export const RUTA_COMENTARIOS_DEL_PANEL = '/api/mi-panel/comentarios';
export const rutaMisComentarios = (alumnoId: string): string => `/api/mis-alumnos/${alumnoId}/comentarios`;
export const rutaComentariosDelPersonal = (alumnoId: string): string => `/api/alumnos/${alumnoId}/comentarios`;

export type TipoDeRuta = 'evaluaciones' | 'comentarios' | 'fotos';
export const rutaAprobacionDe = (tipo: TipoDeRuta, id: string): string =>
  `${RUTA_APROBACIONES}/${tipo}/${id}/aprobacion`;
export const rutaRechazoDe = (tipo: TipoDeRuta, id: string): string => `${RUTA_APROBACIONES}/${tipo}/${id}/rechazo`;
export const rutaAnulacionDe = (comentarioId: string): string =>
  `${RUTA_APROBACIONES}/comentarios/${comentarioId}/anulacion`;

// ---------------------------------------------------------------------------------------------------------------------
// Exigencias (la funcionalidad no existe todavía)
// ---------------------------------------------------------------------------------------------------------------------

const RUTAS_DE_LA_041A: readonly [string, RegExp][] = [
  ['POST /api/mis-alumnos/buscar', /^POST \/api\/mis-alumnos\/buscar$/],
  ['GET /api/mis-alumnos/{id}/comentarios', /^GET \/api\/mis-alumnos\/:\w+\/comentarios$/],
  ['POST /api/mis-alumnos/{id}/comentarios', /^POST \/api\/mis-alumnos\/:\w+\/comentarios$/],
  ['GET /api/mis-propuestas', /^GET \/api\/mis-propuestas$/],
  ['GET /api/aprobaciones', /^GET \/api\/aprobaciones$/],
  [
    'POST /api/aprobaciones/evaluaciones/{id}/aprobacion',
    /^POST \/api\/aprobaciones\/(evaluaciones|:\w+)\/:\w+\/aprobacion$/,
  ],
  ['POST /api/aprobaciones/comentarios/{id}/rechazo', /^POST \/api\/aprobaciones\/(comentarios|:\w+)\/:\w+\/rechazo$/],
  ['POST /api/aprobaciones/comentarios/{id}/anulacion', /^POST \/api\/aprobaciones\/comentarios\/:\w+\/anulacion$/],
  ['GET /api/alumnos/{id}/comentarios', /^GET \/api\/alumnos\/:\w+\/comentarios$/],
  ['GET /api/mi-panel/comentarios', /^GET \/api\/mi-panel\/comentarios$/],
];

/** Falla con un mensaje claro si alguna de las rutas nuevas de la 041a no está registrada. */
export function exigirRutasDe041(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const [nombre, patron] of RUTAS_DE_LA_041A) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 041a: no está registrada la ruta ${nombre}.`);
    }
  }
}

const FALTA_LA_MIGRACION =
  'Falta la funcionalidad de la 041a: la migración _propuestas_del_entrenador (propuestas_evaluacion y comentarios_alumno) no está aplicada';

/** Falla con un mensaje claro si la migración de la 041a todavía no creó las dos tablas. */
export async function exigirTablasDe041(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.propuestas_evaluacion') IS NOT NULL AS propuestas,
            pg_catalog.to_regclass('public.comentarios_alumno') IS NOT NULL AS comentarios`,
  );
  const fila = rows[0] as { propuestas: boolean; comentarios: boolean };
  if (!fila.propuestas || !fila.comentarios) throw new Error(`${FALTA_LA_MIGRACION}.`);
}

async function conMensajeDe041<T>(trabajo: () => Promise<T>): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (
      (code === '42P01' || code === '42704') &&
      /propuestas_evaluacion|comentarios_alumno|estado_propuesta/.test(message ?? '')
    ) {
      throw new Error(`${FALTA_LA_MIGRACION}.`, { cause: error });
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Las dos tablas
// ---------------------------------------------------------------------------------------------------------------------

export type TablaDe041 = 'propuestas_evaluacion' | 'comentarios_alumno';
export type Columnas041 = Record<string, unknown>;

export interface OpcionesDeEscritura041 {
  contexto?: { academiaId?: string; plataforma?: boolean | string };
}

const contextoDe = (academiaId: string, opciones: OpcionesDeEscritura041) =>
  'contexto' in opciones ? opciones.contexto : { academiaId };

export async function insertarFilaDe041(
  tabla: TablaDe041,
  rol: RolPruebas,
  academiaId: string,
  columnas: Columnas041,
  opciones: OpcionesDeEscritura041 = {},
): Promise<void> {
  const todas: Columnas041 = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  await conMensajeDe041(() =>
    ejecutarComo(
      rol,
      `INSERT INTO ${tabla} (${nombres.join(', ')}) VALUES (${nombres.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(todas),
      contextoDe(academiaId, opciones),
    ),
  );
}

export async function actualizarFilaDe041(
  tabla: TablaDe041,
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: Columnas041,
  opciones: OpcionesDeEscritura041 = {},
): Promise<number> {
  const columnas = Object.keys(cambios);
  const resultado = await conMensajeDe041(() =>
    ejecutarComo(
      rol,
      `UPDATE ${tabla} SET ${columnas.map((columna, i) => `${columna} = $${i + 1}`).join(', ')} WHERE id = $${columnas.length + 1}`,
      [...Object.values(cambios), id],
      contextoDe(academiaId, opciones),
    ),
  );
  return resultado.rowCount ?? 0;
}

export interface PadresDeLaPropuesta {
  alumnoId: string;
  entrenadorId: string;
}

function sinIndefinidos(fila: Columnas041): Columnas041 {
  for (const [clave, valor] of Object.entries(fila)) if (valor === undefined) delete fila[clave];
  return fila;
}

/** Una propuesta de evaluación `PENDIENTE` válida de noviembre de 2026 (crol `INTERMEDIO` y el resto nulo). */
export function filaPropuestaValida(padres: PadresDeLaPropuesta, sobre: Columnas041 = {}): Columnas041 {
  return sinIndefinidos({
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
    estado: 'PENDIENTE',
    resuelta_por: null,
    resuelta_en: null,
    motivo_rechazo: null,
    creado_en: CREADA_EN,
    actualizado_en: CREADA_EN,
    ...sobre,
  });
}

/** Un comentario `PENDIENTE` válido, con una clave de idempotencia nueva. */
export function filaComentarioValida(padres: PadresDeLaPropuesta, sobre: Columnas041 = {}): Columnas041 {
  return sinIndefinidos({
    id: randomUUID(),
    alumno_id: padres.alumnoId,
    entrenador_id: padres.entrenadorId,
    texto: 'Mejoró mucho su respiración',
    estado: 'PENDIENTE',
    resuelta_por: null,
    resuelta_en: null,
    motivo_rechazo: null,
    anulada_por: null,
    anulada_en: null,
    motivo_anulacion: null,
    clave_idempotencia: randomUUID(),
    creado_en: CREADA_EN,
    actualizado_en: CREADA_EN,
    ...sobre,
  });
}

/** Alguien de la academia que puede resolver (la base exige que sea de la misma academia). */
async function quienResuelve(academiaId: string): Promise<string> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id FROM usuarios WHERE academia_id = $1::uuid AND rol IN ('ADMIN', 'SECRETARIA') ORDER BY rol DESC, id LIMIT 1`,
    [academiaId],
    { academiaId },
  );
  const fila = rows[0] as { id: string } | undefined;
  if (fila === undefined) throw new Error('No hay quien resuelva en la academia: indica `resueltaPor`.');
  return fila.id;
}

export interface DatosDeResolucion {
  resueltaPor?: string;
  resueltaEn?: Date;
  motivoRechazo?: string;
}

export interface DatosDePropuestaEvaluacion extends DatosDeResolucion {
  academiaId: string;
  alumnoId: string;
  entrenadorId: string;
  estado?: 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'REEMPLAZADA';
  anio?: number;
  mes?: number;
  /** Columnas de contenido (`nivel_crol`, `tiempo_25m_cs`, `observaciones`...) sobre las de `filaPropuestaValida`. */
  campos?: Columnas041;
  creadoEn?: Date;
  id?: string;
}

const DESPUES_DE_CREADA = 60 * 60 * 1000;

/** Siembra una propuesta de evaluación en el estado pedido (por defecto `PENDIENTE`) y devuelve su id. */
export async function insertarPropuestaEvaluacion(datos: DatosDePropuestaEvaluacion): Promise<string> {
  const { academiaId, estado = 'PENDIENTE', creadoEn = CREADA_EN, id = randomUUID() } = datos;
  await insertarFilaDe041(
    'propuestas_evaluacion',
    'propietario',
    academiaId,
    filaPropuestaValida(datos, {
      id,
      anio: datos.anio ?? 2026,
      mes: datos.mes ?? 11,
      creado_en: creadoEn,
      actualizado_en: creadoEn,
      ...datos.campos,
    }),
  );
  if (estado === 'PENDIENTE') return id;
  const resueltaEn = datos.resueltaEn ?? new Date(creadoEn.getTime() + DESPUES_DE_CREADA);
  const cambios: Columnas041 = { estado, actualizado_en: resueltaEn };
  if (estado !== 'REEMPLAZADA') {
    cambios['resuelta_por'] = datos.resueltaPor ?? (await quienResuelve(academiaId));
    cambios['resuelta_en'] = resueltaEn;
  }
  if (estado === 'RECHAZADA') cambios['motivo_rechazo'] = datos.motivoRechazo ?? 'Falta revisar la respiración';
  await actualizarFilaDe041('propuestas_evaluacion', 'propietario', academiaId, id, cambios);
  return id;
}

export interface DatosDeComentario extends DatosDeResolucion {
  academiaId: string;
  alumnoId: string;
  entrenadorId: string;
  texto?: string;
  estado?: 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'ANULADA';
  anuladaPor?: string;
  anuladaEn?: Date;
  motivoAnulacion?: string;
  claveIdempotencia?: string;
  creadoEn?: Date;
  id?: string;
}

/** Siembra un comentario en el estado pedido (por defecto `PENDIENTE`) y devuelve su id. */
export async function insertarComentario(datos: DatosDeComentario): Promise<string> {
  const { academiaId, estado = 'PENDIENTE', creadoEn = CREADA_EN, id = randomUUID() } = datos;
  await insertarFilaDe041(
    'comentarios_alumno',
    'propietario',
    academiaId,
    filaComentarioValida(datos, {
      id,
      ...(datos.texto === undefined ? {} : { texto: datos.texto }),
      ...(datos.claveIdempotencia === undefined ? {} : { clave_idempotencia: datos.claveIdempotencia }),
      creado_en: creadoEn,
      actualizado_en: creadoEn,
    }),
  );
  if (estado === 'PENDIENTE') return id;
  const resueltaEn = datos.resueltaEn ?? new Date(creadoEn.getTime() + DESPUES_DE_CREADA);
  const resueltaPor = datos.resueltaPor ?? (await quienResuelve(academiaId));
  await actualizarFilaDe041('comentarios_alumno', 'propietario', academiaId, id, {
    estado: estado === 'RECHAZADA' ? 'RECHAZADA' : 'CONFIRMADA',
    resuelta_por: resueltaPor,
    resuelta_en: resueltaEn,
    motivo_rechazo: estado === 'RECHAZADA' ? (datos.motivoRechazo ?? 'No corresponde al alumno') : null,
    actualizado_en: resueltaEn,
  });
  if (estado === 'ANULADA') {
    const anuladaEn = datos.anuladaEn ?? new Date(resueltaEn.getTime() + DESPUES_DE_CREADA);
    await actualizarFilaDe041('comentarios_alumno', 'propietario', academiaId, id, {
      estado: 'ANULADA',
      anulada_por: datos.anuladaPor ?? resueltaPor,
      anulada_en: anuladaEn,
      motivo_anulacion: datos.motivoAnulacion ?? 'Se escribió en el alumno equivocado',
      actualizado_en: anuladaEn,
    });
  }
  return id;
}

export interface FiltroDe041 {
  alumnoId?: string;
  entrenadorId?: string;
}

export interface FilaPropuesta {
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
  estado: string;
  resuelta_por: string | null;
  resuelta_en: Date | null;
  motivo_rechazo: string | null;
  creado_en: Date;
  actualizado_en: Date;
}

export interface FilaComentario {
  id: string;
  academia_id: string;
  alumno_id: string;
  entrenador_id: string;
  texto: string;
  estado: string;
  resuelta_por: string | null;
  resuelta_en: Date | null;
  motivo_rechazo: string | null;
  anulada_por: string | null;
  anulada_en: Date | null;
  motivo_anulacion: string | null;
  clave_idempotencia: string;
  creado_en: Date;
  actualizado_en: Date;
}

async function leerDe<T>(tabla: TablaDe041, columnas: string, academiaId: string, filtro: FiltroDe041): Promise<T[]> {
  const { rows } = await conMensajeDe041(() =>
    ejecutarComo(
      'propietario',
      `SELECT ${columnas} FROM ${tabla}
        WHERE academia_id = $1::uuid AND ($2::uuid IS NULL OR alumno_id = $2) AND ($3::uuid IS NULL OR entrenador_id = $3)
        ORDER BY creado_en, id`,
      [academiaId, filtro.alumnoId ?? null, filtro.entrenadorId ?? null],
      { academiaId },
    ),
  );
  return rows as T[];
}

export const leerPropuestas = (academiaId: string, filtro: FiltroDe041 = {}): Promise<FilaPropuesta[]> =>
  leerDe<FilaPropuesta>(
    'propuestas_evaluacion',
    `id, academia_id, alumno_id, entrenador_id, anio::int AS anio, mes::int AS mes, nivel_crol::text AS nivel_crol,
     nivel_espalda::text AS nivel_espalda, nivel_pecho::text AS nivel_pecho, nivel_mariposa::text AS nivel_mariposa,
     resistencia::text AS resistencia, respiracion::text AS respiracion, tiempo_25m_cs, tiempo_50m_cs, observaciones,
     estado::text AS estado, resuelta_por, resuelta_en, motivo_rechazo, creado_en, actualizado_en`,
    academiaId,
    filtro,
  );

export const leerComentarios = (academiaId: string, filtro: FiltroDe041 = {}): Promise<FilaComentario[]> =>
  leerDe<FilaComentario>(
    'comentarios_alumno',
    `id, academia_id, alumno_id, entrenador_id, texto, estado::text AS estado, resuelta_por, resuelta_en, motivo_rechazo,
     anulada_por, anulada_en, motivo_anulacion, clave_idempotencia, creado_en, actualizado_en`,
    academiaId,
    filtro,
  );

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export type AlumnoDe041 = 'X1' | 'X2' | 'SinEntrenador' | 'Vencido' | 'Cliente' | 'Inactivo' | 'XB';

/** Lo que dice la ficha médica de cada alumno del escenario. */
export const fichaDe041 = (clave: AlumnoDe041) => ({
  alergias: `Alergia Unica ${clave} 041`,
  enfermedades: `Enfermedad Unica ${clave} 041`,
  medicamentos: `Medicamento Unico ${clave} 041`,
});

const NOMBRES_041: Record<AlumnoDe041, { nombres: string; apellidos: string }> = {
  X1: { nombres: 'Ximena', apellidos: 'Primera Zq' },
  X2: { nombres: 'Xavier', apellidos: 'Segunda Zq' },
  SinEntrenador: { nombres: 'Sofia', apellidos: 'Sinprofesor Zq' },
  Vencido: { nombres: 'Victor', apellidos: 'Vencido Zq' },
  Cliente: { nombres: 'Carla', apellidos: 'Cliente Zq' },
  Inactivo: { nombres: 'Ines', apellidos: 'Inactiva Zq' },
  XB: { nombres: 'Beatriz', apellidos: 'Forastera Zq' },
};

export interface Escenario041 extends EscenarioDelEntrenador {
  x1: AlumnoDeAsistencia;
  x2: AlumnoDeAsistencia;
  sinEntrenador: AlumnoDeAsistencia;
  vencido: AlumnoDeAsistencia;
  cliente: AlumnoDeAsistencia;
  inactivo: AlumnoDeAsistencia;
  EB: UsuarioDePrueba;
  cB: ClaseDePrueba;
  xB: AlumnoDeAsistencia;
}

export async function sembrarEscenario041(ctx: AppCarnet): Promise<Escenario041> {
  const esc = await prepararEscenarioDelEntrenador(ctx);
  const EB = await crearUsuarioDePrueba({
    academiaId: esc.e.B.id,
    rol: 'ENTRENADOR',
    nombres: 'Berta',
    apellidos: 'EntrenadoraDeBeZq',
  });
  const cB = await crearClaseDePrueba(esc.e.B.id, EB.id, {
    nivel: 'AVANZADO',
    dia_semana: 1,
    hora_inicio: '18:00',
    aforo: 20,
  });
  const alumno = async (
    clave: AlumnoDe041,
    opciones: Omit<Parameters<typeof crearAlumnoDe012>[1], 'nombres' | 'apellidos'>,
  ): Promise<AlumnoDeAsistencia> => {
    const creado = await crearAlumnoDe012(esc, { conApoderado: true, ...NOMBRES_041[clave], ...opciones });
    const ficha = fichaDe041(clave);
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET alergias = $3, enfermedades = $4, medicamentos = $5 WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [creado.academiaId, creado.alumnoId, ficha.alergias, ficha.enfermedades, ficha.medicamentos],
      { academiaId: creado.academiaId },
    );
    return creado;
  };
  const x1 = await alumno('X1', { claseIds: [esc.c1.id] });
  const x2 = await alumno('X2', { claseIds: [esc.c2.id] });
  const sinEntrenador = await alumno('SinEntrenador', { claseIds: [esc.c1.id] });
  await ponerHorario(sinEntrenador.academiaId, sinEntrenador.matriculaId, [
    { dia: 1, hora: '07:00', nivel: 'AVANZADO' },
  ]);
  const vencido = await alumno('Vencido', {
    claseIds: [esc.c2.id],
    mes: OCTUBRE_012,
    matricula: 'FINALIZADA',
    estadoDelAlumno: 'ALUMNO_VENCIDO',
  });
  const cliente = await alumno('Cliente', { claseIds: [esc.c1.id], estadoDelAlumno: 'CLIENTE' });
  const inactivo = await alumno('Inactivo', { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });
  const xB = await alumno('XB', { claseIds: [cB.id], academia: 'B' });
  ctx.reloj.fijar(AHORA_012);
  return { ...esc, x1, x2, sinEntrenador, vencido, cliente, inactivo, EB, cB, xB };
}

/** Las sesiones de `sesionesDe012` más la del entrenador de B, firmadas para `instante` (que también queda en el reloj). */
export function sesiones041(ctx: Pick<AppCarnet, 'reloj'>, esc: Escenario041, instante: Date = AHORA_012) {
  return { ...sesionesDe012(ctx, esc, instante), eb: cookieDeUsuario(esc.EB, instante) };
}

export const cookieDelAlumno041 = (alumno: AlumnoDeAsistencia, instante: Date = AHORA_012): string =>
  cookieDeUsuario({ id: alumno.usuarioId, academiaId: alumno.academiaId, rol: 'ALUMNO' }, instante);

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos y atajos HTTP
// ---------------------------------------------------------------------------------------------------------------------

export function cuerpoComentario(sobre: Objeto = {}): Objeto {
  return sinIndefinidos({ texto: 'Mejoró mucho su respiración', claveIdempotencia: randomUUID(), ...sobre });
}

export function cuerpoMotivo(sobre: Objeto = {}): Objeto {
  return sinIndefinidos({ motivo: 'Todavía no domina la respiración', ...sobre });
}

type Http = Pick<AppCarnet, 'http'>;
type Respuesta = Promise<RespuestaApi>;

export const buscarAlumnos = (ctx: Http, cookie: string | undefined, texto: string | Objeto): Respuesta =>
  ctx.http.post(RUTA_BUSCAR, typeof texto === 'string' ? { texto } : texto, { cookie });
export const leerFicha = (ctx: Http, cookie: string | undefined, alumnoId: string): Respuesta =>
  ctx.http.get(rutaMiAlumno(alumnoId), { cookie });
export const leerEvaluaciones041 = (ctx: Http, cookie: string | undefined, alumnoId: string): Respuesta =>
  ctx.http.get(rutaEvaluaciones(alumnoId), { cookie });
export const enviarEvaluacion = (
  ctx: Http,
  cookie: string | undefined,
  alumnoId: string,
  cuerpo: unknown = cuerpoEvaluacion(),
): Respuesta => ctx.http.enviar('PUT', rutaEvaluacion(alumnoId), { cookie, cuerpo });
export const recomendarNivel = (
  ctx: Http,
  cookie: string | undefined,
  alumnoId: string,
  cuerpo: unknown = cuerpoRecomendacion(),
): Respuesta => ctx.http.post(rutaRecomendar(alumnoId), cuerpo, { cookie });
export const leerMisComentarios = (ctx: Http, cookie: string | undefined, alumnoId: string): Respuesta =>
  ctx.http.get(rutaMisComentarios(alumnoId), { cookie });
export const comentar = (
  ctx: Http,
  cookie: string | undefined,
  alumnoId: string,
  cuerpo: unknown = cuerpoComentario(),
): Respuesta => ctx.http.post(rutaMisComentarios(alumnoId), cuerpo, { cookie });
export const leerMisPropuestas = (ctx: Http, cookie: string | undefined): Respuesta =>
  ctx.http.get(RUTA_MIS_PROPUESTAS, { cookie });
export const leerBandeja = (ctx: Http, cookie: string | undefined, tipo?: string): Respuesta =>
  ctx.http.get(tipo === undefined ? RUTA_APROBACIONES : `${RUTA_APROBACIONES}?tipo=${tipo}`, { cookie });
export const aprobarPropuesta = (
  ctx: Http,
  cookie: string | undefined,
  tipo: TipoDeRuta,
  id: string,
  cuerpo?: unknown,
): Respuesta => ctx.http.post(rutaAprobacionDe(tipo, id), cuerpo, { cookie });
export const rechazarPropuesta = (
  ctx: Http,
  cookie: string | undefined,
  tipo: TipoDeRuta,
  id: string,
  cuerpo: unknown = cuerpoMotivo(),
): Respuesta => ctx.http.post(rutaRechazoDe(tipo, id), cuerpo, { cookie });
export const anularComentario = (
  ctx: Http,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown = cuerpoMotivo(),
): Respuesta => ctx.http.post(rutaAnulacionDe(id), cuerpo, { cookie });
export const leerComentariosDelPersonal = (ctx: Http, cookie: string | undefined, alumnoId: string): Respuesta =>
  ctx.http.get(rutaComentariosDelPersonal(alumnoId), { cookie });
export const leerComentariosDelPanel = (ctx: Http, cookie: string | undefined): Respuesta =>
  ctx.http.get(RUTA_COMENTARIOS_DEL_PANEL, { cookie });
