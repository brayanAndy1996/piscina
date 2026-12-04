// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { enLima } from './caja';
import { type AlumnoDeAsistencia } from './escenario-asistencia';
import type { AppCarnet } from './escenario-carnet';
import {
  type CierreSembrado,
  type Escenario017,
  exigirTablaDeCierres,
  type OpcionesDeCierre,
  prepararEscenarioDe017,
  sembrarCierre,
} from './escenario-cierres';
import type { Objeto, RespuestaApi } from './inscripciones';
import { rutasRegistradas } from './usuarios';

export { codigoDe, detallesDe, resumen, sinErroresDelServidor, camposConError } from './escenario-cierres';

/**
 * Utilidades de las pruebas protegidas de la 017b (recuperaciones de los días de cierre). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y `plan.md`: no importan nada de la implementación de las recuperaciones, que no existe cuando se escriben.
 * Reutilizan el escenario de la 017a (A y B con sus usuarios, el plan, las clases grupales de A —el lunes de las 18:00, 17:00, 08:00 y 19:00, el martes de las 18:00 y 08:00, el miércoles y el viernes de las 18:00, todas del entrenador de A— y la caja de hoy abierta) y le suman
 * la comprobación de que la tabla `recuperaciones_cierre` y las tres rutas de la 017b existen: ninguna prueba pasa por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 *
 * Fechas de las pruebas (el «ahora» por defecto es el miércoles 11/11/2026 a las 10:00 de Lima): diciembre de 2026 empieza en martes. El cierre de las pruebas es el lunes 7/12 (las clases de los lunes, `lunes19` de 19:00 a 20:00 con la franja 19:00–20:00 o con todo el día)
 * y la recuperación, el sábado 12/12 (el mismo mes, otro día de la semana, sin clases del entrenador). Las recuperaciones y los cierres sembrados se escriben como dueño de las tablas, así que las pruebas no dependen de la hora del día en que corren.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y fechas
// ---------------------------------------------------------------------------------------------------------------------

export const rutaRecuperacion = (cierreId: string, claseId: string): string =>
  `/api/cierres/${cierreId}/recuperaciones/${claseId}`;
export const RUTA_MIS_CIERRES = '/api/mi-panel/cierres';
export const RUTA_CIERRES_DEL_ENTRENADOR = '/api/mi-horario/cierres';

export const ACCION_RECUPERACION_ASIGNADA = 'RECUPERACION_ASIGNADA';
export const ACCION_RECUPERACION_CAMBIADA = 'RECUPERACION_CAMBIADA';
export const ACCIONES_DE_RECUPERACIONES = [ACCION_RECUPERACION_ASIGNADA, ACCION_RECUPERACION_CAMBIADA] as const;

/** Las fechas de diciembre de 2026 de las pruebas (el 1/12 es martes). */
export const MIERCOLES_9_DIC = '2026-12-09';
export const JUEVES_10_DIC = '2026-12-10';
export const SABADO_12_DIC = '2026-12-12';
export const DOMINGO_13_DIC = '2026-12-13';
export const LUNES_14_DIC = '2026-12-14';
export const MARTES_15_DIC = '2026-12-15';
export const JUEVES_31_DIC = '2026-12-31';
export const VIERNES_1_ENE = '2027-01-01';

/** `HH:MM` o `HH:MM:SS` de una hora en punto, como la devuelve la API. */
export const hora = (valor: string): RegExp => new RegExp(`^${valor}(:00)?$`);

const RUTAS_DE_LA_017B: readonly RegExp[] = [
  /^PUT \/api\/cierres\/:\w+\/recuperaciones\/:\w+$/,
  /^GET \/api\/mi-panel\/cierres$/,
  /^GET \/api\/mi-horario\/cierres$/,
];

/** Falla con un mensaje claro si la migración de la 017b no está aplicada (la tabla `recuperaciones_cierre`). */
export async function exigirTablaDeRecuperaciones(): Promise<void> {
  await exigirTablaDeCierres();
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.recuperaciones_cierre') IS NOT NULL AS tabla`,
  );
  if (!(rows[0] as { tabla: boolean }).tabla) {
    throw new Error('Falta la funcionalidad de la 017b: la migración de `recuperaciones_cierre` no está aplicada.');
  }
}

/** Falla con un mensaje claro si la tabla de recuperaciones o alguna de las tres rutas de la 017b no existe. */
export async function exigirFuncionalidadDe017b(app?: NestExpressApplication): Promise<void> {
  await exigirTablaDeRecuperaciones();
  if (app === undefined) return;
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_017B) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 017b: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

/** El escenario de la 017a más la comprobación de que existen la tabla y las tres rutas de la 017b. */
export async function prepararEscenarioDe017b(ctx: AppCarnet): Promise<Escenario017> {
  await exigirTablaDeRecuperaciones();
  const esc = await prepararEscenarioDe017(ctx);
  await exigirFuncionalidadDe017b(ctx.app);
  return esc;
}

// ---------------------------------------------------------------------------------------------------------------------
// Recuperaciones sembradas y leídas (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeRecuperacion {
  cierreId: string;
  claseId: string;
  /** `AAAA-MM-DD` (por defecto, el sábado 12/12/2026). */
  fecha?: string;
  /** `HH:MM` en punto de 08:00 a 19:00 (por defecto, 19:00). */
  horaInicio?: string;
  /** La academia de la recuperación (por defecto, A). */
  academia?: 'A' | 'B';
  asignadaPor?: string;
  /** Por defecto, el 10/11 a las 11:00 de Lima (antes de «ahora»). */
  asignadaEn?: Date;
}

export interface RecuperacionSembrada {
  id: string;
  academiaId: string;
  cierreId: string;
  claseId: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  asignadaEn: Date;
}

const masUnaHora = (horaInicio: string): string => `${String(Number(horaInicio.slice(0, 2)) + 1).padStart(2, '0')}:00`;

/** Siembra una recuperación como dueño de las tablas, con el contexto de su academia (el trigger de coherencia de la 017b vale también para el dueño). */
export async function sembrarRecuperacion(
  esc: Pick<Escenario017, 'e'>,
  opciones: OpcionesDeRecuperacion,
): Promise<RecuperacionSembrada> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const adminId = opciones.asignadaPor ?? (esB ? e.adminB.id : e.adminA.id);
  const id = randomUUID();
  const fecha = opciones.fecha ?? SABADO_12_DIC;
  const horaInicio = opciones.horaInicio ?? '19:00';
  const horaFin = masUnaHora(horaInicio);
  const asignadaEn = opciones.asignadaEn ?? enLima('2026-11-10', '11:00');
  await ejecutarComo(
    'propietario',
    `INSERT INTO recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, $6::time(0), $7::time(0), $8::uuid, $9::timestamptz, $8::uuid, $9::timestamptz)`,
    [
      id,
      academiaId,
      opciones.cierreId,
      opciones.claseId,
      fecha,
      horaInicio,
      horaFin,
      adminId,
      asignadaEn.toISOString(),
    ],
    { academiaId },
  );
  return {
    id,
    academiaId,
    cierreId: opciones.cierreId,
    claseId: opciones.claseId,
    fecha,
    horaInicio,
    horaFin,
    asignadaEn,
  };
}

/**
 * Un cierre del lunes 7/12/2026 y la recuperación de una clase suya el sábado 12/12 (por defecto, la de los lunes de las 19:00 de A, con el cierre de 19:00 a 20:00 y la recuperación de 19:00 a 20:00). `cierre` y `recuperacion` cambian lo
 * sembrado. La clase es afectada por el cierre mientras `cierre` la cruce con su franja.
 */
export async function sembrarCierreConRecuperacion(
  esc: Escenario017,
  opciones: { claseId?: string; cierre?: OpcionesDeCierre; recuperacion?: Partial<OpcionesDeRecuperacion> } = {},
): Promise<{ cierre: CierreSembrado; recuperacion: RecuperacionSembrada; claseId: string }> {
  const claseId = opciones.claseId ?? esc.lunes19.id;
  const cierre = await sembrarCierre(esc, {
    fecha: '2026-12-07',
    horaInicio: '19:00',
    horaFin: '20:00',
    ...opciones.cierre,
  });
  const recuperacion = await sembrarRecuperacion(esc, {
    cierreId: cierre.id,
    claseId,
    academia: cierre.academiaId === esc.e.B.id ? 'B' : 'A',
    ...opciones.recuperacion,
  });
  return { cierre, recuperacion, claseId };
}

export interface FilaRecuperacion {
  id: string;
  academia_id: string;
  cierre_id: string;
  clase_id: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
  /** `HH:MM`. */
  hora_inicio: string;
  hora_fin: string;
  asignada_por: string;
  asignada_en: Date;
  actualizado_por: string;
  actualizado_en: Date;
}

const COLUMNAS_RECUPERACION = `id, academia_id, cierre_id, clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin,
  asignada_por, asignada_en, actualizado_por, actualizado_en`;

/** Todas las recuperaciones de una academia, de la más antigua a la más nueva. */
export async function leerRecuperaciones(academiaId: string): Promise<FilaRecuperacion[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_RECUPERACION} FROM recuperaciones_cierre WHERE academia_id = $1::uuid ORDER BY asignada_en, fecha, hora_inicio, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaRecuperacion[];
}

/** La recuperación de una clase en un cierre, o `undefined`. */
export async function leerRecuperacionDe(
  academiaId: string,
  cierreId: string,
  claseId: string,
): Promise<FilaRecuperacion | undefined> {
  return (await leerRecuperaciones(academiaId)).find(
    (fila) => fila.cierre_id === cierreId && fila.clase_id === claseId,
  );
}

/** Borra todas las recuperaciones y todos los cierres (como dueño, con un solo `TRUNCATE`: la llave de las recuperaciones a los cierres impide truncar `cierres` solo). */
export async function vaciarRecuperacionesYCierres(): Promise<void> {
  await ejecutarComo('propietario', 'TRUNCATE recuperaciones_cierre, cierres');
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos y peticiones
// ---------------------------------------------------------------------------------------------------------------------

function quitarIndefinidos(cuerpo: Objeto): Objeto {
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** Un cuerpo válido de `asignarRecuperacionSchema`: el sábado 12/12/2026 a las 19:00, sin motivo. `sobre` cambia o agrega campos (`undefined` quita el campo). */
export function cuerpoRecuperacion(sobre: Objeto = {}): Objeto {
  return quitarIndefinidos({ fecha: SABADO_12_DIC, horaInicio: '19:00', ...sobre });
}

/** Un cuerpo válido de un cambio: con el motivo que la API exige cuando la clase ya tiene recuperación. */
export const cuerpoCambioDeRecuperacion = (sobre: Objeto = {}): Objeto =>
  cuerpoRecuperacion({ motivo: 'El entrenador pidió otro horario', ...sobre });

type Cliente = Pick<AppCarnet, 'http'>;

export const asignarRecuperacionApi = (
  ctx: Cliente,
  cookie: string | undefined,
  cierreId: string,
  claseId: string,
  cuerpo: unknown = cuerpoRecuperacion(),
): Promise<RespuestaApi> => ctx.http.enviar('PUT', rutaRecuperacion(cierreId, claseId), { cookie, cuerpo });

export const misCierresApi = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_MIS_CIERRES}${consulta}`, { cookie });

export const cierresDelEntrenadorApi = (
  ctx: Cliente,
  cookie: string | undefined,
  consulta = '',
): Promise<RespuestaApi> => ctx.http.get(`${RUTA_CIERRES_DEL_ENTRENADOR}${consulta}`, { cookie });

// ---------------------------------------------------------------------------------------------------------------------
// Lo que devuelve la API
// ---------------------------------------------------------------------------------------------------------------------

export interface RecuperacionApi {
  fecha: string;
  horaInicio: string;
  horaFin: string;
  asignadaEn: string;
  actualizadaEn: string;
}

/** Las claves de `recuperacionSchema` (criterio 26), ordenadas. */
export const CLAVES_DE_LA_RECUPERACION = ['actualizadaEn', 'asignadaEn', 'fecha', 'horaFin', 'horaInicio'];

/** La `recuperacion` de una respuesta 200; si no lo es, falla con el estado y el cuerpo recibidos. */
export function recuperacionDe(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  estado = 200,
): RecuperacionApi {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  const recuperacion = respuesta.body?.['recuperacion'];
  expect(recuperacion, 'la respuesta debe traer `recuperacion`').toBeTruthy();
  return recuperacion as RecuperacionApi;
}

/** Los objetos de una lista (`recuperaciones`, `alumnos`…) de `detalles`; falla si no es una lista. */
export function listaDeDetalles(detalles: Objeto, clave: string): Objeto[] {
  const lista = detalles[clave];
  expect(Array.isArray(lista), `detalles.${clave} debe ser una lista`).toBe(true);
  return lista as Objeto[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos con la recuperación
// ---------------------------------------------------------------------------------------------------------------------

export type AlumnoConRecuperacion = AlumnoDeAsistencia;
