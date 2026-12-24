// spec: 029-ajustes-pruebas (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 27 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): siembra cupos por hora en los escenarios (20 donde la clase tenía aforo 20), traduce los ids de clase al `horario` de los contratos y deja de escribir `aforo`.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { horarioDeClases } from './cupos-por-hora';
import { ejecutarComo } from './base-datos';
import { type AppCarnet } from './escenario-carnet';
import { prepararEscenarioDeCierre } from './escenario-cierre';
import { ampliarEscenarioDeHorario, type EscenarioDeHorario, instantaneaDeHorario } from './escenario-horario';
import { type Objeto, type RespuestaApi } from './inscripciones';
import {
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from './planes-clases';
import { rutasRegistradas } from './usuarios';

/**
 * Utilidades de las pruebas protegidas del cambio de nivel directo (lote 029, cambio 2, criterios 2.2 a 2.7). Solo usan SQL, HTTP y los contratos públicos de
 * `ajustes.md`: no importan nada de la implementación. Reutilizan el escenario de la 010c (A y B con sus usuarios, el plan de S/ 120.00 de 3 por semana, las
 * clases BASICO de los lunes, miércoles y viernes a las 18:00, el plan de una clase por semana, etc.) y le suman las clases INTERMEDIO que hacen falta para
 * pasar de BASICO a INTERMEDIO. La ruta nueva se exige con un mensaje claro DESPUÉS de sembrar: así la corrida en rojo también valida los sembradores y ninguna
 * prueba pasa por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global).
 */

// ---------------------------------------------------------------------------------------------------------------------
// La ruta
// ---------------------------------------------------------------------------------------------------------------------

export const ACCION_NIVEL = 'NIVEL_CAMBIADO';
export const MOTIVO_DE_NIVEL = 'Superó la evaluación del nivel intermedio';

export const rutaCambioDeNivel = (alumnoId: string): string => `/api/alumnos/${alumnoId}/cambio-de-nivel`;

const RUTA_DEL_CAMBIO = /^POST \/api\/alumnos\/:\w+\/cambio-de-nivel$/;

/** Falla con un mensaje claro si la ruta del cambio de nivel directo no está registrada (la funcionalidad no existe todavía). */
export function exigirRutaDeCambioDeNivel(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  if (!registradas.some((ruta) => RUTA_DEL_CAMBIO.test(ruta))) {
    throw new Error(
      `Falta la funcionalidad del lote 029: ninguna ruta registrada coincide con ${String(RUTA_DEL_CAMBIO)} (cambio de nivel directo).`,
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface EscenarioDeNivel extends EscenarioDeHorario {
  /** Clases INTERMEDIO de A: miércoles y viernes a las 18:00, lunes a las 17:00 y sábado a las 17:00. El lunes de las 18:00 es `e.intermedioLunes`. */
  interMiercoles: ClaseDePrueba;
  interViernes: ClaseDePrueba;
  interLunes17: ClaseDePrueba;
  interSabado17: ClaseDePrueba;
  /** Lunes INTERMEDIO de las 18:00 de B (una clase de otra academia que serviría para el nivel nuevo). */
  interLunesB: ClaseDePrueba;
  /** Un plan de A de una clase por semana (lunes), solo para BASICO: no aplica a INTERMEDIO. */
  planSoloBasico: PlanDePrueba;
}

/**
 * El escenario de la 010c (con la base del cierre de mes, que sirve a las pruebas del cierre), las clases INTERMEDIO y el plan solo BASICO; al final comprueba
 * que la ruta del cambio de nivel existe.
 */
export async function prepararEscenarioDeNivel(ctx: AppCarnet): Promise<EscenarioDeNivel> {
  const base = await ampliarEscenarioDeHorario(ctx, await prepararEscenarioDeCierre(ctx));
  const { e } = base;
  const entrenadorInter = await crearEntrenadorDePrueba(e.A.id);
  const entrenadorInterB = await crearEntrenadorDePrueba(e.B.id);
  const inter = (dia: number, hora: string) =>
    crearClaseDePrueba(
      e.A.id,
      entrenadorInter.id,
      {
        nivel: 'INTERMEDIO',
        dia_semana: dia,
        hora_inicio: hora,
      },
      { cupo: 20 },
    );
  const escenario: EscenarioDeNivel = {
    ...base,
    interMiercoles: await inter(3, '18:00'),
    interViernes: await inter(5, '18:00'),
    interLunes17: await inter(1, '17:00'),
    interSabado17: await inter(6, '17:00'),
    interLunesB: await crearClaseDePrueba(
      e.B.id,
      entrenadorInterB.id,
      {
        nivel: 'INTERMEDIO',
        dia_semana: 1,
        hora_inicio: '18:00',
      },
      { cupo: 20 },
    ),
    planSoloBasico: await crearPlanDePrueba(e.A.id, {
      nombre: 'Plan solo para el nivel básico',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [1],
      franjas_permitidas: ['17:00', '18:00', '19:00'],
      niveles_aplicables: ['BASICO'],
    }),
  };
  exigirRutaDeCambioDeNivel(ctx.app);
  return escenario;
}

/** Las tres clases INTERMEDIO de lunes (18:00), miércoles y viernes: el horario del plan de 3 por semana para el nivel INTERMEDIO. */
export const delIntermedio = (esc: EscenarioDeNivel): string[] => [
  esc.e.intermedioLunes.id,
  esc.interMiercoles.id,
  esc.interViernes.id,
];

/** Las tres clases BASICO de lunes (18:00), miércoles y viernes: las del alumno que crea `crearAlumnoDeHorario` por defecto. */
export const delBasico = (esc: EscenarioDeNivel): string[] => [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id];

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

/** Un cuerpo válido de `cambiarNivelSchema` (BASICO → INTERMEDIO, sin `horario`); `sobre` cambia o agrega campos (`undefined` quita el campo). */
export function cuerpoCambioDeNivel(sobre: Objeto = {}): Objeto {
  const cuerpo: Objeto = { nivelActual: 'BASICO', nivel: 'INTERMEDIO', motivo: MOTIVO_DE_NIVEL, ...sobre };
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** El `horario` opcional del cambio: las clases que tendrá una sola matrícula. */
export const horarioDe = (matriculaId: string, claseIds: readonly string[]): Objeto => ({
  matriculaId,
  horario: horarioDeClases(claseIds),
});

interface ClienteDe {
  http: {
    post(ruta: string, cuerpo?: unknown, opciones?: { cookie?: string }): Promise<RespuestaApi>;
  };
}

/** `POST /api/alumnos/{id}/cambio-de-nivel` con un cuerpo válido (con los cambios de `sobre`). */
export function cambiarNivel(
  ctx: ClienteDe,
  cookie: string | undefined,
  alumnoId: string,
  sobre: Objeto = {},
): Promise<RespuestaApi> {
  return ctx.http.post(rutaCambioDeNivel(alumnoId), cuerpoCambioDeNivel(sobre), { cookie });
}

/** `POST …/cambio-de-nivel` que además cambia las clases de una matrícula (`horario`). */
export function cambiarNivelConHorario(
  ctx: ClienteDe,
  cookie: string | undefined,
  alumnoId: string,
  matriculaId: string,
  claseIds: readonly string[],
  sobre: Objeto = {},
): Promise<RespuestaApi> {
  return cambiarNivel(ctx, cookie, alumnoId, { horario: horarioDe(matriculaId, claseIds), ...sobre });
}

export interface RespuestaDelCambioDeNivel {
  alumno: { id: string; nivel: string };
  matricula: {
    id: string;
    mes: string;
    clases: unknown[];
    clasesTotales: number;
    clasesUsadas: number;
    ocurrenciasRestantes: number;
  } | null;
}

/** La respuesta 200 del cambio; si no lo es, falla con el estado y el cuerpo recibidos. */
export function nivelCambiadoDe(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  estado = 200,
): RespuestaDelCambioDeNivel {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as RespuestaDelCambioDeNivel;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecturas
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaDeNivel {
  id: string;
  nivel: string;
  estado: string;
  actualizado_en: Date;
}

/** `id`, `nivel`, `estado` y `actualizado_en` de los alumnos de una academia, ordenados por id (como dueño). */
export async function nivelesDe(academiaId: string): Promise<FilaDeNivel[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id, nivel::text AS nivel, estado::text AS estado, actualizado_en FROM alumnos WHERE academia_id = $1::uuid ORDER BY id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaDeNivel[];
}

export async function filaDelAlumno(academiaId: string, alumnoId: string): Promise<FilaDeNivel> {
  const fila = (await nivelesDe(academiaId)).find((alumno) => alumno.id === alumnoId);
  if (!fila) throw new Error(`El alumno ${alumnoId} no existe en la academia ${academiaId}.`);
  return fila;
}

/**
 * Todo lo que un rechazo, un 404, un 401 o un 403 no pueden cambiar: lo de la 010c (las dos academias con pagos, caja, matrículas, usuarios, auditoría,
 * asistencias, faltas y las clases de cada matrícula) más el nivel, el estado y `actualizado_en` de cada alumno y las recomendaciones de cambio de nivel.
 */
export async function instantaneaDeNivel(esc: Pick<EscenarioDeNivel, 'e'>): Promise<string> {
  const alumnos: Record<string, unknown> = {};
  for (const academia of [esc.e.A.id, esc.e.B.id]) alumnos[academia] = await nivelesDe(academia);
  const solicitudes: Record<string, unknown> = {};
  for (const academia of [esc.e.A.id, esc.e.B.id]) {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT id, estado::text AS estado, nivel_actual::text AS nivel_actual, nivel_propuesto::text AS nivel_propuesto
         FROM solicitudes_cambio_nivel WHERE academia_id = $1::uuid ORDER BY id`,
      [academia],
      { academiaId: academia },
    );
    solicitudes[academia] = rows;
  }
  return JSON.stringify({ horario: await instantaneaDeHorario(esc), alumnos, solicitudes });
}

/** Un `uuid` que no existe en ninguna academia. */
export const inexistente = (): string => randomUUID();
