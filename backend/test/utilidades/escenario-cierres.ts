// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16, 23, 27 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): siembra cupos por hora en los escenarios (20 donde la clase tenía aforo 20), traduce los ids de clase al `horario` de los contratos y deja de escribir `aforo`.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { asegurarCupo } from './cupos-por-hora';
import { enLima } from './caja';
import {
  type AlumnoDeAsistencia,
  cambiarMatricula,
  crearAlumnoDeAsistencia,
  type OpcionesAlumnoDeAsistencia,
  exigirRutasDe009a,
  exigirTablaDeAsistencias,
} from './escenario-asistencia';
import type { AppCarnet } from './escenario-carnet';
import { exigirRutasDe009b, exigirTablaDeInasistencias, servicioDeFaltas } from './escenario-faltas';
import { type Escenario016, prepararEscenarioDe016 } from './escenario-clases-particulares';
import { AHORA_007 } from './escenario-pagos';
import type { Objeto, RespuestaApi } from './inscripciones';
import { ejecutarTransaccion } from './pagos';
import {
  conLimite,
  crearClaseDePrueba,
  esperarEspera,
  observar,
  abrirRetenedor,
  type ClaseDePrueba,
  type Retenedor,
} from './planes-clases';
import { rutasRegistradas } from './usuarios';

export {
  camposConError,
  codigoDe,
  detallesDe,
  resumen,
  sinErroresDelServidor,
  sinIndefinidos,
} from './escenario-clases-particulares';

/**
 * Utilidades de las pruebas protegidas de la 017a (días de cierre). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y `plan.md`: no importan nada de la implementación de la 017, que no existe cuando se
 * escriben. Reutilizan el escenario de la 016 (A y B con sus usuarios, el plan, las clases grupales de los lunes, miércoles y viernes a las 18:00 y el martes a las 18:00 del entrenador de A, los dos entrenadores
 * más y la caja de hoy abierta) y le suman las clases de los lunes a las 19:00 y de los martes a las 08:00 de A (las de la 009) y las comprobaciones de que la tabla y las cuatro rutas de la 017a existen: ninguna
 * prueba pasa por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 *
 * Fechas de las pruebas (el «ahora» por defecto es el miércoles 11/11/2026 a las 10:00 de Lima, `AHORA_007`): el lunes 16/11 y el lunes 23/11 tienen la clase de las 18:00 de A; el lunes 30/11 también la de las 19:00;
 * el lunes 7/12 y el martes 8/12 son los de los bordes del criterio 8. Los cierres sembrados se escriben como dueño de las tablas (con la fecha de registro del 10/11), así que las pruebas no dependen de la hora del día
 * en que corren: «hacia adelante» (DR-3) se prueba con el reloj fijo.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y constantes
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_CIERRES = '/api/cierres';
export const rutaCierre = (id: string): string => `${RUTA_CIERRES}/${id}`;
export const rutaAnulacionDeCierre = (id: string): string => `${RUTA_CIERRES}/${id}/anulacion`;

export const ACCION_CIERRE_REGISTRADO = 'CIERRE_REGISTRADO';
export const ACCION_CIERRE_ANULADO = 'CIERRE_ANULADO';
export const ACCIONES_DE_CIERRES = [ACCION_CIERRE_REGISTRADO, ACCION_CIERRE_ANULADO] as const;

/** «Ahora» de las pruebas: el miércoles 11/11/2026 a las 10:00 de Lima. */
export const AHORA_017 = AHORA_007;
export const HOY_017 = '2026-11-11';
/** Los lunes de las pruebas. */
export const LUNES_16 = '2026-11-16';
export const LUNES_23 = '2026-11-23';
export const LUNES_30 = '2026-11-30';
export const LUNES_7_DIC = '2026-12-07';
export const MARTES_8_DIC = '2026-12-08';
/** Cuándo se «registró» un cierre sembrado: el 10/11 a las 10:00 de Lima (antes de «ahora»). */
export const REGISTRADO_EN = enLima('2026-11-10', '10:00');

export type MotivoCierre = 'FERIADO' | 'MANTENIMIENTO' | 'OTRO';
export type EstadoCierre = 'VIGENTE' | 'ANULADO';

const RUTAS_DE_LA_017A: readonly RegExp[] = [
  /^GET \/api\/cierres$/,
  /^POST \/api\/cierres$/,
  /^GET \/api\/cierres\/:\w+$/,
  /^POST \/api\/cierres\/:\w+\/anulacion$/,
];

/** Falla con un mensaje claro si la migración de la 017a no está aplicada (la tabla `cierres` y los tipos `motivo_cierre` y `estado_cierre`). */
export async function exigirTablaDeCierres(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.cierres') IS NOT NULL AS tabla,
            pg_catalog.to_regtype('public.motivo_cierre') IS NOT NULL AS motivo,
            pg_catalog.to_regtype('public.estado_cierre') IS NOT NULL AS estado`,
  );
  const fila = rows[0] as { tabla: boolean; motivo: boolean; estado: boolean };
  if (!fila.tabla || !fila.motivo || !fila.estado) {
    throw new Error(
      'Falta la funcionalidad de la 017a: la migración de `cierres` (con los tipos `motivo_cierre` y `estado_cierre`) no está aplicada.',
    );
  }
}

/** Falla con un mensaje claro si la tabla de cierres o alguna de las cuatro rutas de la 017a no existe. */
export async function exigirFuncionalidadDe017a(app?: NestExpressApplication): Promise<void> {
  await exigirTablaDeCierres();
  if (app === undefined) return;
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_017A) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 017a: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface Escenario017 extends Escenario016 {
  /** Lunes BASICO de A de 19:00 a 20:00 del entrenador de A. */
  lunes19: ClaseDePrueba;
  /** Martes BASICO de A de 08:00 a 09:00 del entrenador de A. */
  martes08: ClaseDePrueba;
  /** Lunes BASICO de B de 19:00 a 20:00. */
  lunes19B: ClaseDePrueba;
}

/**
 * El escenario de la 016 (A y B con sus usuarios, el plan, las clases, dos entrenadores más y la caja de hoy abierta), la comprobación de que existen la tabla y las cuatro rutas de la 017a, las rutas y las
 * tablas de la 009 (el marcado, el registro posterior y la tarea de faltas) y las tres clases de la 009: el lunes de 19:00 a 20:00 y el martes de 08:00 a 09:00 de A, y el lunes de 19:00 a 20:00 de B.
 */
const HORAS_DEL_DIA = Array.from({ length: 15 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`);

export async function prepararEscenarioDe017(ctx: AppCarnet): Promise<Escenario017> {
  await exigirTablaDeCierres();
  const esc = await prepararEscenarioDe016(ctx);
  exigirRutasDe009a(ctx.app);
  await exigirTablaDeAsistencias();
  exigirRutasDe009b(ctx.app);
  await exigirTablaDeInasistencias();
  await servicioDeFaltas(ctx.app);
  await exigirFuncionalidadDe017a(ctx.app);
  const { e } = esc;
  const clase = (academiaId: string, entrenadorId: string, dia: number, hora: string) =>
    crearClaseDePrueba(academiaId, entrenadorId, { nivel: 'BASICO', dia_semana: dia, hora_inicio: hora }, { cupo: 20 });
  const clases = {
    lunes19: await clase(e.A.id, e.entrenadorA.id, 1, '19:00'),
    martes08: await clase(e.A.id, e.entrenadorA.id, 2, '08:00'),
    lunes19B: await clase(e.B.id, e.lunesB.entrenador_id, 1, '19:00'),
  };
  // 038b, criterio 30: la recuperación de un cierre exige lugar en la hora destino. Se abren las demás horas (50) sin pisar
  // los cupos que ya sembraron las clases.
  for (const academiaId of [e.A.id, e.B.id]) {
    for (const hora of HORAS_DEL_DIA) await asegurarCupo(academiaId, hora);
  }
  return { ...esc, ...clases };
}

/**
 * Un alumno de A con la matrícula de diciembre de 2026 `VIGENTE` (del 1 al 31/12, 12 clases, ninguna usada, creada el 11/11) y las clases que se pidan (por defecto, el lunes de las 18:00). Sirve para las pruebas
 * del lunes 7/12 y el martes 8/12 de los bordes.
 */
export async function crearAlumnoDeDiciembre(
  ctx: AppCarnet,
  esc: Escenario017,
  opciones: OpcionesAlumnoDeAsistencia = {},
): Promise<AlumnoDeAsistencia> {
  const alumno = await crearAlumnoDeAsistencia(ctx, esc, opciones);
  await cambiarMatricula(alumno.academiaId, alumno.matriculaId, {
    anio: 2026,
    mes: 12,
    fecha_inicio: '2026-12-01',
    fecha_fin: '2026-12-31',
    estado: 'VIGENTE',
  });
  return alumno;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cierres sembrados y leídos (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeCierre {
  /** La academia del cierre (por defecto, A). */
  academia?: 'A' | 'B';
  /** `AAAA-MM-DD` (por defecto, el lunes 16/11/2026). */
  fecha?: string;
  /** Todo el día (sin horas). Por defecto, una franja. */
  todoElDia?: boolean;
  /** `HH:MM` (por defecto, 18:00). */
  horaInicio?: string;
  /** `HH:MM` (por defecto, 19:00). */
  horaFin?: string;
  motivo?: MotivoCierre;
  detalle?: string | null;
  /** `VIGENTE` por defecto. `ANULADO` siembra el cierre vigente y lo anula en la misma transacción (la única transición permitida). */
  estado?: EstadoCierre;
  registradoPor?: string;
  /** Por defecto, el 10/11 a las 10:00 de Lima. */
  registradoEn?: Date;
  /** Cuándo se anuló (por defecto, una hora después de registrarlo). */
  anuladoEn?: Date;
  claveIdempotencia?: string;
}

export interface CierreSembrado {
  id: string;
  academiaId: string;
  fecha: string;
  todoElDia: boolean;
  horaInicio: string | null;
  horaFin: string | null;
  motivo: MotivoCierre;
  detalle: string | null;
  estado: EstadoCierre;
  claveIdempotencia: string;
  registradoEn: Date;
}

/** Siembra un cierre como dueño de las tablas, con el contexto de su academia (sirve con un dueño superusuario o no). */
export async function sembrarCierre(
  esc: Pick<Escenario016, 'e'>,
  opciones: OpcionesDeCierre = {},
): Promise<CierreSembrado> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const adminId = opciones.registradoPor ?? (esB ? e.adminB.id : e.adminA.id);
  const todoElDia = opciones.todoElDia ?? false;
  const id = randomUUID();
  const fecha = opciones.fecha ?? LUNES_16;
  const horaInicio = todoElDia ? null : (opciones.horaInicio ?? '18:00');
  const horaFin = todoElDia ? null : (opciones.horaFin ?? '19:00');
  const motivo = opciones.motivo ?? 'FERIADO';
  const detalle = opciones.detalle === undefined ? null : opciones.detalle;
  const claveIdempotencia = opciones.claveIdempotencia ?? randomUUID();
  const registradoEn = opciones.registradoEn ?? REGISTRADO_EN;
  const anuladoEn = opciones.anuladoEn ?? new Date(registradoEn.getTime() + 60 * 60 * 1000);
  const pasos: { sql: string; valores?: unknown[] }[] = [
    {
      sql: `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, detalle, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
            VALUES ($1::uuid, $2::uuid, $3::date, $4::boolean, $5::time(0), $6::time(0), $7::motivo_cierre, $8::text, 'VIGENTE'::estado_cierre, $9::uuid, $10::timestamptz, $11::uuid, $10::timestamptz)`,
      valores: [
        id,
        academiaId,
        fecha,
        todoElDia,
        horaInicio,
        horaFin,
        motivo,
        detalle,
        adminId,
        registradoEn.toISOString(),
        claveIdempotencia,
      ],
    },
  ];
  if (opciones.estado === 'ANULADO') {
    pasos.push({
      sql: `UPDATE cierres SET estado = 'ANULADO'::estado_cierre, anulado_por = $3::uuid, anulado_en = $4::timestamptz, motivo_anulacion = 'Se anuló para la prueba', actualizado_en = $4::timestamptz
             WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [academiaId, id, adminId, anuladoEn.toISOString()],
    });
  }
  await ejecutarTransaccion('propietario', { academiaId }, pasos);
  return {
    id,
    academiaId,
    fecha,
    todoElDia,
    horaInicio,
    horaFin,
    motivo,
    detalle,
    estado: opciones.estado ?? 'VIGENTE',
    claveIdempotencia,
    registradoEn,
  };
}

/**
 * Siembra `cantidad` cierres vigentes de franjas de una hora de A en una sola sentencia (como dueño): doce por día, de 08:00 a 20:00, desde el 1/1/2027 (con 501 caben en el 11/2/2027).
 * Sirven a la prueba del máximo de 500 de la lista sin sembrar uno por uno. Devuelve los ids.
 */
export async function sembrarCierresEnMasa(esc: Pick<Escenario016, 'e'>, cantidad: number): Promise<string[]> {
  const { e } = esc;
  const { rows } = await ejecutarComo(
    'propietario',
    `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
     SELECT gen_random_uuid(), $1::uuid, DATE '2027-01-01' + (n / 12), false, (TIME '08:00' + (n % 12) * INTERVAL '1 hour')::time(0),
            (TIME '09:00' + (n % 12) * INTERVAL '1 hour')::time(0), 'FERIADO'::motivo_cierre, 'VIGENTE'::estado_cierre, $2::uuid,
            TIMESTAMPTZ '2026-11-10 10:00:00-05', gen_random_uuid(), TIMESTAMPTZ '2026-11-10 10:00:00-05'
       FROM generate_series(0, $3::int - 1) AS n
     RETURNING id`,
    [e.A.id, e.adminA.id, cantidad],
    { academiaId: e.A.id },
  );
  return (rows as { id: string }[]).map((fila) => fila.id);
}

/** Anula un cierre vigente como dueño de las tablas (la única transición permitida), una hora después de registrarse: sirve cuando la API ya no deja anularlo porque empezó. */
export async function anularCierreComoDueno(academiaId: string, id: string): Promise<void> {
  const { rowCount } = await ejecutarComo(
    'propietario',
    `UPDATE cierres SET estado = 'ANULADO'::estado_cierre, anulado_por = registrado_por, anulado_en = registrado_en + INTERVAL '1 hour',
                        motivo_anulacion = 'Se anuló para la prueba', actualizado_en = registrado_en + INTERVAL '1 hour'
      WHERE academia_id = $1::uuid AND id = $2::uuid AND estado = 'VIGENTE'::estado_cierre`,
    [academiaId, id],
    { academiaId },
  );
  expect(rowCount, `el cierre ${id} debía estar vigente`).toBe(1);
}

/** Borra todos los cierres (como dueño, con `TRUNCATE`: la tabla no tiene política de `DELETE`). Sirve a las pruebas que comparten el escenario entre casos y no pueden heredar los cierres del anterior. */
export async function vaciarCierres(): Promise<void> {
  await ejecutarComo('propietario', 'TRUNCATE recuperaciones_cierre, cierres');
}

export interface FilaCierre {
  id: string;
  academia_id: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
  todo_el_dia: boolean;
  /** `HH:MM` o `null`. */
  hora_inicio: string | null;
  hora_fin: string | null;
  motivo: MotivoCierre;
  detalle: string | null;
  estado: EstadoCierre;
  registrado_por: string;
  registrado_en: Date;
  anulado_por: string | null;
  anulado_en: Date | null;
  motivo_anulacion: string | null;
  clave_idempotencia: string;
  actualizado_en: Date;
}

const COLUMNAS_CIERRE = `id, academia_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, todo_el_dia, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin,
  motivo::text AS motivo, detalle, estado::text AS estado, registrado_por, registrado_en, anulado_por, anulado_en, motivo_anulacion, clave_idempotencia, actualizado_en`;

/** Todos los cierres de una academia, del más antiguo al más nuevo. */
export async function leerCierres(academiaId: string): Promise<FilaCierre[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_CIERRE} FROM cierres WHERE academia_id = $1::uuid ORDER BY registrado_en, fecha, hora_inicio NULLS FIRST, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaCierre[];
}

export async function leerCierrePorId(academiaId: string, id: string): Promise<FilaCierre> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_CIERRE} FROM cierres WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id],
    { academiaId },
  );
  expect(rows, `el cierre ${id} existe`).toHaveLength(1);
  return rows[0] as FilaCierre;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos y peticiones
// ---------------------------------------------------------------------------------------------------------------------

function quitarIndefinidos(cuerpo: Objeto): Objeto {
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** Un cuerpo válido de `registrarCierreSchema`: el lunes 23/11/2026 de 18:00 a 19:00, feriado, con una clave nueva. `sobre` cambia o agrega campos (`undefined` quita el campo). */
export function cuerpoCierre(sobre: Objeto = {}): Objeto {
  return quitarIndefinidos({
    claveIdempotencia: randomUUID(),
    fecha: LUNES_23,
    todoElDia: false,
    horaInicio: '18:00',
    horaFin: '19:00',
    motivo: 'FERIADO',
    ...sobre,
  });
}

/** Un cuerpo válido de todo el día (sin horas). */
export function cuerpoCierreTodoElDia(fecha: string, sobre: Objeto = {}): Objeto {
  return cuerpoCierre({ fecha, todoElDia: true, horaInicio: undefined, horaFin: undefined, ...sobre });
}

/** Un cuerpo válido de `anularCierreSchema`. */
export const cuerpoAnulacion = (sobre: Objeto = {}): Objeto =>
  quitarIndefinidos({ motivo: 'El mantenimiento se canceló', ...sobre });

type Cliente = Pick<AppCarnet, 'http'>;

export const registrarCierreApi = (ctx: Cliente, cookie: string | undefined, cuerpo: unknown): Promise<RespuestaApi> =>
  ctx.http.post(RUTA_CIERRES, cuerpo, { cookie });

export const anularCierreApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown = cuerpoAnulacion(),
): Promise<RespuestaApi> => ctx.http.post(rutaAnulacionDeCierre(id), cuerpo, { cookie });

export const listarCierresApi = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_CIERRES}${consulta}`, { cookie });

export const detalleCierreApi = (ctx: Cliente, cookie: string | undefined, id: string): Promise<RespuestaApi> =>
  ctx.http.get(rutaCierre(id), { cookie });

// ---------------------------------------------------------------------------------------------------------------------
// Lo que devuelve la API
// ---------------------------------------------------------------------------------------------------------------------

export interface CierreApi {
  id: string;
  fecha: string;
  todoElDia: boolean;
  horaInicio: string | null;
  horaFin: string | null;
  motivo: MotivoCierre;
  detalle: string | null;
  estado: EstadoCierre;
  registradoEn: string;
  anulacion: { en: string; motivo: string } | null;
}

/** Las claves de `cierreSchema` (criterio 19), ordenadas. */
export const CLAVES_DEL_CIERRE = [
  'anulacion',
  'detalle',
  'estado',
  'fecha',
  'horaFin',
  'horaInicio',
  'id',
  'motivo',
  'registradoEn',
  'todoElDia',
];

/** El `cierre` de una respuesta con el estado esperado; si no lo es, falla con el estado y el cuerpo recibidos. */
export function cierreDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, estado = 201): CierreApi {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  const cierre = respuesta.body?.['cierre'];
  expect(cierre, 'la respuesta debe traer `cierre`').toBeTruthy();
  return cierre as CierreApi;
}

export interface ClaseAfectadaApi {
  id: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  entrenador: { nombres: string; apellidos: string };
  alumnos: { id: string; nombres: string; apellidos: string; pagoPendiente: boolean }[];
}

export interface DetalleDeCierreApi {
  cierre: CierreApi;
  clases: ClaseAfectadaApi[];
  clasesParticulares: Record<string, unknown>[];
}

export function detalleDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): DetalleDeCierreApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as DetalleDeCierreApi;
}

export interface ListaDeCierresApi {
  desde: string;
  hasta: string;
  cierres: (CierreApi & { clasesAfectadas: unknown })[];
  hayMas: boolean;
}

export function listaDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): ListaDeCierresApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as ListaDeCierresApi;
}

// ---------------------------------------------------------------------------------------------------------------------
// El bloqueo consultivo de cierres (DT-4) y las retenciones para las carreras deterministas
// ---------------------------------------------------------------------------------------------------------------------

export type ModoConsultivo = 'EXCLUSIVO' | 'COMPARTIDO';

/**
 * Retiene el bloqueo consultivo `cierres:{academia}` de DT-4 (exclusivo o compartido) en la transacción de la prueba (se usa con `conRetencion` o `abrirRetenedor`): quien lo pida en un modo que choca queda
 * esperando, con la cadena de bloqueos que ve `pg_blocking_pids`. La clave es la del plan (`hashtextextended('cierres:' || academia, 0)`).
 */
export function retenerConsultivoDeCierres(academiaId: string, modo: ModoConsultivo) {
  const funcion = modo === 'EXCLUSIVO' ? 'pg_advisory_xact_lock' : 'pg_advisory_xact_lock_shared';
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar(`SELECT pg_catalog.${funcion}(pg_catalog.hashtextextended('cierres:' || $1::text, 0))`, [
      academiaId,
    ]);
  };
}

/**
 * La respuesta de `peticion`, o un error claro si no llega en `milisegundos`: sirve para comprobar que una operación NO espera un bloqueo que la prueba retiene (por ejemplo, que dos marcados se sirven a la vez
 * con el consultivo compartido retenido).
 */
export async function respuestaAntesDe<T>(peticion: Promise<T>, milisegundos: number, mensaje: string): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const vencida = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error(mensaje)), milisegundos);
  });
  try {
    return await Promise.race([peticion, vencida]);
  } finally {
    clearTimeout(temporizador);
  }
}

/** `true` si la fila (de cualquier tabla de la academia) está bloqueada por otra transacción: `SELECT … FOR NO KEY UPDATE NOWAIT` falla con 55P03. */
export async function filaBloqueada(academiaId: string, tabla: string, id: string): Promise<boolean> {
  try {
    await ejecutarComo(
      'propietario',
      `SELECT id FROM ${tabla} WHERE academia_id = $1::uuid AND id = $2::uuid FOR NO KEY UPDATE NOWAIT`,
      [academiaId, id],
      { academiaId },
    );
    return false;
  } catch (error) {
    if ((error as { code?: string }).code === '55P03') return true;
    throw error;
  }
}

/**
 * Inserta un cierre vigente de A dentro de la transacción de la prueba (la que retiene el bloqueo), sin confirmarlo: quien espere el bloqueo consultivo lo verá solo cuando la prueba confirme. Sirve para probar que el marcado,
 * el registro posterior, la tarea de faltas y las escrituras de particulares leen los cierres DESPUÉS de tomar el compartido. Por defecto, una franja de 19:00 a 20:00 del 7/12/2026.
 */
export function insertarCierreEnRetencion(
  esc: Pick<Escenario016, 'e'>,
  cierre: { fecha?: string; horaInicio?: string; horaFin?: string; todoElDia?: boolean } = {},
) {
  return async (retenedor: Retenedor): Promise<void> => {
    const todoElDia = cierre.todoElDia ?? false;
    await retenedor.consultar(
      `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
       VALUES (gen_random_uuid(), $1::uuid, $2::date, $3::boolean, $4::time(0), $5::time(0), 'FERIADO'::motivo_cierre, 'VIGENTE'::estado_cierre, $6::uuid, $7::timestamptz, gen_random_uuid(), $7::timestamptz)`,
      [
        esc.e.A.id,
        cierre.fecha ?? LUNES_7_DIC,
        todoElDia,
        todoElDia ? null : (cierre.horaInicio ?? '19:00'),
        todoElDia ? null : (cierre.horaFin ?? '20:00'),
        esc.e.adminA.id,
        REGISTRADO_EN.toISOString(),
      ],
    );
  };
}

/** Retiene el consultivo de cierres de A y, con él, inserta un cierre sin confirmar (ver `insertarCierreEnRetencion`). */
export function retenerConsultivoConCierre(
  esc: Pick<Escenario016, 'e'>,
  modo: ModoConsultivo,
  cierre: Parameters<typeof insertarCierreEnRetencion>[1] = {},
) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenerConsultivoDeCierres(esc.e.A.id, modo)(retenedor);
    await insertarCierreEnRetencion(esc, cierre)(retenedor);
  };
}

/**
 * Retiene lo que pide `retener`, envía UNA petición, espera (con `pg_blocking_pids`, sin esperas fijas) a que quede esperando, ejecuta `durante` (para mirar qué filas tiene ya bloqueadas la que espera) y entonces confirma y
 * devuelve su respuesta. Falla con un mensaje claro si la petición respondió sin esperar.
 */
export async function observarMientrasEspera<T>(opciones: {
  academiaId: string;
  retener: (retenedor: Retenedor) => Promise<void>;
  enviar: () => Promise<T>;
  durante?: () => Promise<void>;
}): Promise<T> {
  const retenedor = await abrirRetenedor(opciones.academiaId);
  try {
    await opciones.retener(retenedor);
    const peticion = observar(opciones.enviar());
    const espero = await esperarEspera(
      async () => (await retenedor.sesionesEsperando()) >= 1,
      [peticion],
      'la petición ni respondió ni quedó esperando lo que retuvo la prueba.',
    );
    expect(espero, 'la petición debía quedar esperando lo que retuvo la prueba').toBe(true);
    await opciones.durante?.();
    await retenedor.liberar('COMMIT');
    return await conLimite(peticion.resultado, 'La petición no respondió tras liberar el bloqueo.');
  } finally {
    await retenedor.liberar('ROLLBACK');
  }
}
