// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`; las asistencias y faltas sembradas llevan `nivel` y `hora_inicio`. No cambia lo que comprueban las pruebas que la usan.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo, type RolPruebas } from './base-datos';
import { enLima } from './caja';
import {
  type AlumnoDeAsistencia,
  en,
  type EscenarioDeAsistencia,
  marcar,
  type OpcionesAlumnoDeAsistencia,
  type ResultadoApi,
  type Via,
} from './escenario-asistencia';
import type { AppCarnet } from './escenario-carnet';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from './escenario-mes-siguiente';
import {
  AHORA_018,
  crearAlumnoDeDiciembreConOrigen,
  crearAlumnoSoloConOrigen,
  exigirTablaDeRecuperables,
  type HabilitacionSembrada,
  type OpcionesDeHabilitacion,
  sembrarHabilitacion,
} from './escenario-recuperables';
import { instantaneaDeTodasLasTablas } from './escenario-panel';
import type { Objeto, RespuestaApi } from './inscripciones';
import { ejecutarTransaccion } from './pagos';
import { rutasRegistradas } from './usuarios';
import { conSesionDeSuClase, sqlHoraDeSesion, sqlNivelDeSesion } from './horarios';

export { camposConError, codigoDe, detallesDe, resumen, sinErroresDelServidor } from './escenario-clases-particulares';
export { AHORA_018, HOY_018, AUTORIZADA_EN, NOVIEMBRE, OCTUBRE, DICIEMBRE } from './escenario-recuperables';

/**
 * Utilidades de las pruebas protegidas de la 018b (agenda de recuperación). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y `plan.md`: no importan nada de la implementación del módulo `recuperables` ni del marcado.
 * Reutilizan el escenario de la 010c y la 010d (A y B con sus usuarios, el plan, las clases —entre ellas el lunes de 19:00 a 20:00 de A—, la caja de hoy abierta y la tarea de faltas) y le suman las comprobaciones de que la tabla `recuperaciones_agendadas`
 * y las rutas de la 018b existen: ninguna prueba pasa por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 *
 * Fechas de las pruebas: el «ahora» por defecto es el miércoles 9/12/2026 a las 10:00 de Lima (`AHORA_018`); la clase de las agendadas de los bordes es el lunes de 19:00 a 20:00 (`lunes19`) del 14/12/2026. Las pruebas del aforo viven el viernes 27/11/2026
 * (`INSTANTES.viernes27` de la 010a: M es noviembre, M−1 octubre y M+1 diciembre) con la clase de los sábados de las 18:00 (`crearPlanYClaseSabado`). Las filas se siembran como dueño de las tablas.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y fechas
// ---------------------------------------------------------------------------------------------------------------------

export const rutaDetalleDeHabilitacion = (id: string): string => `/api/clases-recuperables/${id}`;
export const rutaOfertaDeRecuperacion = (id: string, fecha?: string): string =>
  `/api/clases-recuperables/${id}/oferta${fecha === undefined ? '' : `?fecha=${fecha}`}`;
export const rutaAgendar = (id: string): string => `/api/clases-recuperables/${id}/recuperaciones`;
export const rutaCancelacionDeAgendada = (id: string): string => `/api/recuperaciones-agendadas/${id}/cancelacion`;
export const RUTA_MIS_RECUPERACIONES = '/api/mi-panel/recuperaciones-agendadas';
export const RUTA_RECUPERACIONES_DEL_ENTRENADOR = '/api/mi-horario/recuperaciones';

export const ACCION_AGENDADA = 'RECUPERACION_AGENDADA';
export const ACCION_AGENDADA_CANCELADA = 'RECUPERACION_AGENDADA_CANCELADA';
export const ACCIONES_DE_AGENDA = [ACCION_AGENDADA, ACCION_AGENDADA_CANCELADA] as const;
export const ACCION_POSTERIOR = 'ASISTENCIA_POSTERIOR_REGISTRADA';

export const LUNES_14_DIC = '2026-12-14';
export const LUNES_21_DIC = '2026-12-21';
export const LUNES_7_DIC = '2026-12-07';
export const MIERCOLES_9_DIC = '2026-12-09';
export const MIERCOLES_16_DIC = '2026-12-16';
export const SABADO_28_NOV = '2026-11-28';
export const SABADO_5_DIC = '2026-12-05';
/** El viernes 27/11/2026 a las 10:00 de Lima: el «ahora» de las pruebas del aforo (M noviembre, M+1 diciembre). */
export const VIERNES_27_NOV = enLima('2026-11-27', '10:00');

/** Los instantes del lunes 14/12/2026 en la clase de 19:00 a 20:00 (en Lima), en UTC. */
export const INSTANTES_DEL_14 = {
  unMsAntes: new Date('2026-12-14T23:59:59.999Z'),
  inicio: new Date('2026-12-15T00:00:00.000Z'),
  a1059: new Date('2026-12-15T00:10:59.999Z'),
  a1100: new Date('2026-12-15T00:11:00.000Z'),
  a1930: new Date('2026-12-15T00:30:00.000Z'),
  fin: new Date('2026-12-15T01:00:00.000Z'),
  unMsAntesDelFin: new Date('2026-12-15T00:59:59.999Z'),
} as const;

const RUTAS_DE_LA_018B: readonly RegExp[] = [
  /^GET \/api\/clases-recuperables\/:\w+$/,
  /^GET \/api\/clases-recuperables\/:\w+\/oferta$/,
  /^POST \/api\/clases-recuperables\/:\w+\/recuperaciones$/,
  /^POST \/api\/recuperaciones-agendadas\/:\w+\/cancelacion$/,
  /^GET \/api\/mi-panel\/recuperaciones-agendadas$/,
  /^GET \/api\/mi-horario\/recuperaciones$/,
];

/** Falla con un mensaje claro si la migración de la 018b no está aplicada (la tabla `recuperaciones_agendadas` y el tipo `estado_recuperacion_agendada`). */
export async function exigirTablaDeAgendadas(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.recuperaciones_agendadas') IS NOT NULL AS tabla,
            pg_catalog.to_regtype('public.estado_recuperacion_agendada') IS NOT NULL AS estado`,
  );
  const fila = rows[0] as { tabla: boolean; estado: boolean };
  if (!fila.tabla || !fila.estado) {
    throw new Error(
      'Falta la funcionalidad de la 018b: la migración de `recuperaciones_agendadas` (con el tipo `estado_recuperacion_agendada`) no está aplicada.',
    );
  }
}

/** Falla con un mensaje claro si la tabla de agendadas o alguna de las seis rutas de la 018b no existe. */
export async function exigirFuncionalidadDe018b(app?: NestExpressApplication): Promise<void> {
  await exigirTablaDeRecuperables();
  await exigirTablaDeAgendadas();
  if (app === undefined) return;
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_018B) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 018b: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

/** El escenario de la 010d (que incluye el cierre de mes, el cambio de horario y las clases del sábado, martes y miércoles) más la comprobación de que existen la tabla y las rutas de la 018b. */
export async function prepararEscenarioDe018b(ctx: AppCarnet): Promise<EscenarioMesSiguiente> {
  await exigirFuncionalidadDe018b();
  const esc = await prepararEscenarioDeMesSiguiente(ctx);
  await exigirFuncionalidadDe018b(ctx.app);
  return esc;
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos con su habilitación (sembrados como dueño o creados como el sistema)
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeAlumnoDeAgenda extends OpcionesAlumnoDeAsistencia {
  /** Con la matrícula de diciembre `VIGENTE` (la clase de los lunes de las 18:00 por defecto) además de la de origen de noviembre. Sin ella, el alumno solo tiene la de origen (`ALUMNO_VENCIDO`, el caso típico, DR-8). */
  conDiciembre?: boolean;
  /** Los cambios sobre la habilitación sembrada (`false`: sin habilitación). 2 clases hasta el 31/12/2026 por defecto. */
  habilitacion?: Partial<Omit<OpcionesDeHabilitacion, 'alumnoId' | 'matriculaOrigenId'>> | false;
}

export interface AlumnoDeAgenda extends AlumnoDeAsistencia {
  /** La matrícula de origen (de noviembre, `FINALIZADA`, 12 clases con 8 usadas). */
  origenId: string;
  /** La habilitación sembrada (si no se pidió `habilitacion: false`). */
  h: HabilitacionSembrada;
}

/** Un alumno de A creado como lo hace el sistema (con usuario y QR) con su matrícula de origen y, por defecto, una habilitación `VIGENTE` de 2 clases hasta el 31/12/2026. */
export async function crearAlumnoDeAgenda(
  ctx: AppCarnet,
  esc: EscenarioDeAsistencia,
  opciones: OpcionesDeAlumnoDeAgenda = {},
): Promise<AlumnoDeAgenda> {
  const { conDiciembre, habilitacion, ...delAlumno } = opciones;
  const base =
    conDiciembre === true
      ? await crearAlumnoDeDiciembreConOrigen(ctx, esc, { ...delAlumno, origen: {} })
      : await crearAlumnoSoloConOrigen(ctx, esc, { estadoDelAlumno: 'ALUMNO_VENCIDO', ...delAlumno });
  const origenId = 'origenId' in base ? (base as { origenId: string }).origenId : base.matriculaId;
  const h =
    habilitacion === false
      ? ({} as HabilitacionSembrada)
      : await sembrarHabilitacion(esc, {
          alumnoId: base.alumnoId,
          matriculaOrigenId: origenId,
          academia: base.academiaId === esc.e.B.id ? 'B' : 'A',
          ...habilitacion,
        });
  return { ...base, origenId, h };
}

// ---------------------------------------------------------------------------------------------------------------------
// Agendadas sembradas y leídas (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export type EstadoDeAgendada = 'AGENDADA' | 'CANCELADA';

/** Un alumno sembrado con su matrícula de origen y su habilitación (lo que las pruebas del modelo necesitan para armar una agendada). */
export interface AlumnoDeRecuperablesSembrado {
  alumnoId: string;
  matriculaId: string;
  habilitacionId: string;
}

export interface OpcionesDeAgendada {
  habilitacionId: string;
  alumnoId: string;
  claseId: string;
  /** `AAAA-MM-DD`: el día de la semana de la clase. */
  fecha: string;
  academia?: 'A' | 'B';
  estado?: EstadoDeAgendada;
  agendadaPor?: string;
  /** Por defecto, el 1/12/2026 a las 11:00 de Lima. */
  agendadaEn?: Date;
  canceladaPor?: string;
  canceladaEn?: Date;
  motivoCancelacion?: string;
  claveIdempotencia?: string;
}

export interface AgendadaSembrada {
  id: string;
  academiaId: string;
  habilitacionId: string;
  alumnoId: string;
  claseId: string;
  fecha: string;
  estado: EstadoDeAgendada;
  agendadaEn: Date;
  claveIdempotencia: string;
}

export const AGENDADA_EN = enLima('2026-12-01', '11:00');

/** Siembra una agendada como dueño de las tablas, con el contexto de su academia (el trigger de coherencia vale también para el dueño). */
export async function sembrarAgendada(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  opciones: OpcionesDeAgendada,
): Promise<AgendadaSembrada> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const secretariaId = opciones.agendadaPor ?? (esB ? e.secretariaB.id : e.secretariaA.id);
  const id = randomUUID();
  const estado = opciones.estado ?? 'AGENDADA';
  const agendadaEn = opciones.agendadaEn ?? AGENDADA_EN;
  const canceladaEn = opciones.canceladaEn ?? new Date(agendadaEn.getTime() + 60 * 60 * 1000);
  const claveIdempotencia = opciones.claveIdempotencia ?? randomUUID();
  const pasos: { sql: string; valores?: unknown[] }[] = [
    {
      sql: `INSERT INTO recuperaciones_agendadas (id, academia_id, clase_recuperable_id, alumno_id, clase_id, fecha, estado, asistencia_id, agendada_por, agendada_en, clave_idempotencia, actualizado_en)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::date, 'AGENDADA'::estado_recuperacion_agendada, NULL, $7::uuid, $8::timestamptz, $9::uuid, $8::timestamptz)`,
      valores: [
        id,
        academiaId,
        opciones.habilitacionId,
        opciones.alumnoId,
        opciones.claseId,
        opciones.fecha,
        secretariaId,
        agendadaEn.toISOString(),
        claveIdempotencia,
      ],
    },
  ];
  if (estado === 'CANCELADA') {
    pasos.push({
      sql: `UPDATE recuperaciones_agendadas SET estado = 'CANCELADA'::estado_recuperacion_agendada, cancelada_por = $3::uuid, cancelada_en = $4::timestamptz, motivo_cancelacion = $5::text, actualizado_en = $4::timestamptz
             WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [
        academiaId,
        id,
        opciones.canceladaPor ?? secretariaId,
        canceladaEn.toISOString(),
        opciones.motivoCancelacion ?? 'Se canceló para la prueba',
      ],
    });
  }
  await ejecutarTransaccion('propietario', { academiaId }, pasos);
  return {
    id,
    academiaId,
    habilitacionId: opciones.habilitacionId,
    alumnoId: opciones.alumnoId,
    claseId: opciones.claseId,
    fecha: opciones.fecha,
    estado,
    agendadaEn,
    claveIdempotencia,
  };
}

/**
 * Siembra una agendada ya asistida: la inserta, inserta la asistencia `RECUPERACION` de su clase y fecha (con la matrícula de origen y `llegada_en` a la hora dada) y llena `asistencia_id`; suma 1 a `usadas` de la habilitación. Devuelve el id de la asistencia.
 */
export async function sembrarAgendadaAsistida(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  opciones: OpcionesDeAgendada & { matriculaOrigenId: string; llegadaEn: Date; usuarioId?: string },
): Promise<{ agendada: AgendadaSembrada; asistenciaId: string }> {
  const agendada = await sembrarAgendada(esc, opciones);
  const academiaId = agendada.academiaId;
  const asistenciaId = randomUUID();
  const usuarioId = opciones.usuarioId ?? opciones.agendadaPor ?? esc.e.secretariaA.id;
  await ejecutarTransaccion('propietario', { academiaId }, [
    {
      sql: `INSERT INTO asistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada, registrado_por, registro_posterior, motivo, clave_idempotencia, nivel, hora_inicio)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::date, $7::timestamptz, $7::timestamptz, 'QR'::metodo_asistencia, 'RECUPERACION'::tipo_asistencia, 'PUNTUAL'::estado_llegada, $8::uuid, false, NULL, $9::uuid,
                    ${sqlNivelDeSesion('$5')}, ${sqlHoraDeSesion('$5', '$6')})`,
      valores: [
        asistenciaId,
        academiaId,
        agendada.alumnoId,
        opciones.matriculaOrigenId,
        agendada.claseId,
        agendada.fecha,
        opciones.llegadaEn.toISOString(),
        usuarioId,
        randomUUID(),
      ],
    },
    {
      sql: `UPDATE recuperaciones_agendadas SET asistencia_id = $3::uuid, actualizado_en = $4::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [academiaId, agendada.id, asistenciaId, opciones.llegadaEn.toISOString()],
    },
    {
      sql: `UPDATE clases_recuperables SET usadas = usadas + 1, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [academiaId, agendada.habilitacionId, opciones.llegadaEn.toISOString()],
    },
  ]);
  return { agendada, asistenciaId };
}

export interface FilaAgendada {
  id: string;
  academia_id: string;
  clase_recuperable_id: string;
  alumno_id: string;
  clase_id: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
  estado: EstadoDeAgendada;
  asistencia_id: string | null;
  agendada_por: string;
  agendada_en: Date;
  cancelada_por: string | null;
  cancelada_en: Date | null;
  motivo_cancelacion: string | null;
  clave_idempotencia: string;
  actualizado_en: Date;
}

const COLUMNAS_AGENDADA = `id, academia_id, clase_recuperable_id, alumno_id, clase_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, estado::text AS estado, asistencia_id, agendada_por, agendada_en,
  cancelada_por, cancelada_en, motivo_cancelacion, clave_idempotencia, actualizado_en`;

/** Todas las agendadas de una academia, de la más antigua a la más nueva. */
export async function leerAgendadas(academiaId: string): Promise<FilaAgendada[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_AGENDADA} FROM recuperaciones_agendadas WHERE academia_id = $1::uuid ORDER BY agendada_en, fecha, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaAgendada[];
}

export async function leerAgendadaPorId(academiaId: string, id: string): Promise<FilaAgendada> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_AGENDADA} FROM recuperaciones_agendadas WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id],
    { academiaId },
  );
  expect(rows, `la agendada ${id} existe`).toHaveLength(1);
  return rows[0] as FilaAgendada;
}

/** Las agendadas de un alumno, de la más antigua a la más nueva. */
export async function agendadasDe(academiaId: string, alumnoId: string): Promise<FilaAgendada[]> {
  return (await leerAgendadas(academiaId)).filter((fila) => fila.alumno_id === alumnoId);
}

/** Cuántas filas de `auditoria` de la academia tienen alguna de las acciones de la agenda. */
export async function contarAuditoriaDeAgenda(academiaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM auditoria WHERE academia_id = $1::uuid AND accion = ANY($2::text[])`,
    [academiaId, [...ACCIONES_DE_AGENDA]],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

/**
 * Cuántos alumnos ocupan una clase un día: las matrículas que ocupan cupo en el mes del día (`VIGENTE`, o `RESERVADA` sin vencer en `ahora`) que incluyen la clase más las agendadas `AGENDADA` de la clase con esa fecha (asistidas o no). Es la definición de la spec,
 * calculada aquí con SQL independiente de la implementación.
 */
export async function ocupacionDelDia(
  academiaId: string,
  claseId: string,
  fecha: string,
  ahora: Date,
): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT (SELECT count(*) FROM horarios_con_clase mc JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
              WHERE mc.academia_id = $1::uuid AND mc.clase_id = $2::uuid
                AND m.anio = EXTRACT(YEAR FROM $3::date) AND m.mes = EXTRACT(MONTH FROM $3::date)
                AND (m.estado = 'VIGENTE' OR (m.estado = 'RESERVADA' AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > $4::timestamptz))))::int
          + (SELECT count(*) FROM recuperaciones_agendadas a WHERE a.academia_id = $1::uuid AND a.clase_id = $2::uuid AND a.fecha = $3::date AND a.estado = 'AGENDADA')::int AS n`,
    [academiaId, claseId, fecha, ahora],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

/** Las tablas del negocio de A y de B como un texto, salvo `recuperaciones_agendadas`, `clases_recuperables` y `auditoria` (lo que agendar y cancelar sí escriben): lo que una agenda o un rechazo no pueden cambiar (matrículas, asistencias, faltas, pagos y caja). */
export async function instantaneaSinAgenda(esc: Pick<EscenarioDeAsistencia, 'e'>): Promise<string> {
  const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  delete tablas['recuperaciones_agendadas'];
  delete tablas['clases_recuperables'];
  delete tablas['auditoria'];
  return JSON.stringify(tablas);
}

/** Todas las tablas del negocio de A y de B como un texto (lo que un rechazo, un 404 o un 401 no pueden cambiar). */
export async function instantaneaTotal(esc: Pick<EscenarioDeAsistencia, 'e'>): Promise<string> {
  return JSON.stringify(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]));
}

// ---------------------------------------------------------------------------------------------------------------------
// Escrituras crudas (como dueño o como app), para las pruebas del modelo
// ---------------------------------------------------------------------------------------------------------------------

export type ColumnasDeAgendada = Record<string, unknown>;

const TIPO_DE_COLUMNA: Record<string, string> = {
  id: 'uuid',
  academia_id: 'uuid',
  clase_recuperable_id: 'uuid',
  alumno_id: 'uuid',
  clase_id: 'uuid',
  fecha: 'date',
  estado: 'estado_recuperacion_agendada',
  asistencia_id: 'uuid',
  agendada_por: 'uuid',
  agendada_en: 'timestamptz',
  cancelada_por: 'uuid',
  cancelada_en: 'timestamptz',
  motivo_cancelacion: 'text',
  clave_idempotencia: 'uuid',
  actualizado_en: 'timestamptz',
};

/** Un `INSERT` en `recuperaciones_agendadas` con exactamente las columnas dadas (más `academia_id`), como `rol`, con el contexto de la academia y, si se da, la sesión de la base en `zona`. */
export async function insertarAgendadaCruda(
  rol: RolPruebas,
  academiaId: string,
  columnas: ColumnasDeAgendada,
  zona?: string,
): Promise<void> {
  const todas: ColumnasDeAgendada = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarTransaccion(rol, { academiaId }, [
    ...(zona === undefined ? [] : [{ sql: `SET LOCAL TIME ZONE '${zona.replace(/'/g, '')}'` }]),
    {
      sql: `INSERT INTO recuperaciones_agendadas (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
      valores: Object.values(todas),
    },
  ]);
}

/** Un `UPDATE` de las columnas dadas de una agendada, como `rol` y con el contexto de la academia. */
export async function actualizarAgendadaCruda(
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: ColumnasDeAgendada,
  zona?: string,
): Promise<void> {
  const nombres = Object.keys(cambios);
  const asignaciones = nombres.map((nombre, i) => `${nombre} = $${i + 3}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarTransaccion(rol, { academiaId }, [
    ...(zona === undefined ? [] : [{ sql: `SET LOCAL TIME ZONE '${zona.replace(/'/g, '')}'` }]),
    {
      sql: `UPDATE recuperaciones_agendadas SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [academiaId, id, ...Object.values(cambios)],
    },
  ]);
}

/** `INSERT` directo de una asistencia (con cualquier valor), como `rol`, con el contexto de la academia y la sesión de la base en `zona` si se da. El error de PostgreSQL se propaga tal cual. */
export async function insertarAsistenciaCruda(
  rol: RolPruebas,
  academiaId: string,
  columnas: Record<string, unknown>,
  zona?: string,
): Promise<void> {
  const tipos: Record<string, string> = {
    id: 'uuid',
    alumno_id: 'uuid',
    matricula_id: 'uuid',
    clase_id: 'uuid',
    nivel: 'nivel_natacion',
    hora_inicio: 'time',
    fecha: 'date',
    llegada_en: 'timestamptz',
    registrado_en: 'timestamptz',
    metodo: 'metodo_asistencia',
    tipo: 'tipo_asistencia',
    estado_llegada: 'estado_llegada',
    registrado_por: 'uuid',
    registro_posterior: 'boolean',
    motivo: 'text',
    clave_idempotencia: 'uuid',
  };
  const todas: Record<string, unknown> = await conSesionDeSuClase(academiaId, { academia_id: academiaId, ...columnas });
  const nombres = Object.keys(todas);
  const marcas = nombres.map(
    (nombre, i) => `$${i + 1}::${nombre === 'academia_id' ? 'uuid' : (tipos[nombre] ?? 'text')}`,
  );
  await ejecutarTransaccion(rol, { academiaId }, [
    ...(zona === undefined ? [] : [{ sql: `SET LOCAL TIME ZONE '${zona.replace(/'/g, '')}'` }]),
    {
      sql: `INSERT INTO asistencias (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
      valores: Object.values(todas),
    },
  ]);
}

/** El error de PostgreSQL (`code` y `constraint`) con el que falla la operación, o `undefined` si no falla. */
export async function errorDe(
  operacion: Promise<unknown>,
): Promise<{ code?: string; constraint?: string; message?: string } | undefined> {
  try {
    await operacion;
    return undefined;
  } catch (error) {
    return error as { code?: string; constraint?: string; message?: string };
  }
}

/** Una fila válida de agendada de A para ese alumno y habilitación: el lunes 14/12/2026 en la clase `claseId`, agendada por `secretariaA` el 1/12/2026 a las 11:00 de Lima. */
export function filaDeAgendada(
  e: Pick<EscenarioDeAsistencia['e'], 'secretariaA'>,
  padres: { habilitacionId: string; alumnoId: string; claseId: string },
  sobre: ColumnasDeAgendada = {},
): ColumnasDeAgendada {
  return {
    id: randomUUID(),
    clase_recuperable_id: padres.habilitacionId,
    alumno_id: padres.alumnoId,
    clase_id: padres.claseId,
    fecha: LUNES_14_DIC,
    estado: 'AGENDADA',
    agendada_por: e.secretariaA.id,
    agendada_en: AGENDADA_EN.toISOString(),
    clave_idempotencia: randomUUID(),
    actualizado_en: AGENDADA_EN.toISOString(),
    ...sobre,
  };
}

/** Una asistencia `RECUPERACION` válida para esa agendada (`NEW.matricula_id` es la de origen), con la llegada a las 19:05 de Lima de su fecha. */
export function filaDeAsistenciaDeAgendada(
  padres: { alumnoId: string; matriculaId: string; claseId: string; usuarioId: string },
  sobre: Record<string, unknown> = {},
): Record<string, unknown> {
  const llegada = enLima(LUNES_14_DIC, '19:05');
  return {
    id: randomUUID(),
    alumno_id: padres.alumnoId,
    matricula_id: padres.matriculaId,
    clase_id: padres.claseId,
    fecha: LUNES_14_DIC,
    llegada_en: llegada,
    registrado_en: llegada,
    metodo: 'QR',
    tipo: 'RECUPERACION',
    estado_llegada: 'PUNTUAL',
    registrado_por: padres.usuarioId,
    registro_posterior: false,
    motivo: null,
    clave_idempotencia: randomUUID(),
    ...sobre,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos y peticiones
// ---------------------------------------------------------------------------------------------------------------------

function quitarIndefinidos(cuerpo: Objeto): Objeto {
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** Un cuerpo válido de `agendarRecuperacionSchema`: la clase y la fecha dadas con una clave nueva. `sobre` cambia o agrega campos (`undefined` quita el campo). */
export function cuerpoAgendar(claseId: string, fecha: string, sobre: Objeto = {}): Objeto {
  return quitarIndefinidos({ claseId, fecha, claveIdempotencia: randomUUID(), ...sobre });
}

/** Un cuerpo válido de `cancelarRecuperacionSchema`. */
export const cuerpoCancelacionDeAgendada = (sobre: Objeto = {}): Objeto =>
  quitarIndefinidos({ motivo: 'La familia viaja ese día', ...sobre });

type Cliente = Pick<AppCarnet, 'http'>;

export const agendarApi = (
  ctx: Cliente,
  cookie: string | undefined,
  habilitacionId: string,
  cuerpo: unknown,
): Promise<RespuestaApi> => ctx.http.post(rutaAgendar(habilitacionId), cuerpo, { cookie });

export const cancelarAgendadaApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown = cuerpoCancelacionDeAgendada(),
): Promise<RespuestaApi> => ctx.http.post(rutaCancelacionDeAgendada(id), cuerpo, { cookie });

export const ofertaApi = (
  ctx: Cliente,
  cookie: string | undefined,
  habilitacionId: string,
  fecha?: string,
): Promise<RespuestaApi> => ctx.http.get(rutaOfertaDeRecuperacion(habilitacionId, fecha), { cookie });

export const detalleDeHabilitacionApi = (
  ctx: Cliente,
  cookie: string | undefined,
  habilitacionId: string,
): Promise<RespuestaApi> => ctx.http.get(rutaDetalleDeHabilitacion(habilitacionId), { cookie });

export const misRecuperacionesApi = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_MIS_RECUPERACIONES}${consulta}`, { cookie });

export const recuperacionesDelEntrenadorApi = (
  ctx: Cliente,
  cookie: string | undefined,
  consulta = '',
): Promise<RespuestaApi> => ctx.http.get(`${RUTA_RECUPERACIONES_DEL_ENTRENADOR}${consulta}`, { cookie });

/** El marcado de una agendada (o de lo que sea) por la vía dada, con el reloj de la API y las sesiones del personal firmadas en `instante`. */
export function marcarEn(
  ctx: Pick<AppCarnet, 'http' | 'reloj'>,
  esc: EscenarioDeAsistencia,
  alumno: Pick<AlumnoDeAsistencia, 'alumnoId' | 'contenido'>,
  instante: Date,
  opciones: { via?: Via; sobre?: Objeto; quien?: 'secretaria' | 'admin' | 'entrenador' } = {},
): Promise<RespuestaApi> {
  const cookies = en(ctx, esc, instante);
  return marcar(ctx, opciones.via ?? 'QR', cookies[opciones.quien ?? 'secretaria'], alumno, opciones.sobre ?? {});
}

// ---------------------------------------------------------------------------------------------------------------------
// Lo que devuelve la API
// ---------------------------------------------------------------------------------------------------------------------

export type EstadoVisibleDeAgendada = 'PENDIENTE' | 'ASISTIDA' | 'FALTA' | 'CANCELADA';

/** La recuperación agendada de la API (`recuperacionAgendadaSchema`, la misma forma que las agendadas del detalle). */
export interface RecuperacionAgendadaApi {
  id: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  nivel: string;
  estadoVisible: EstadoVisibleDeAgendada;
}

/** Las claves de `recuperacionAgendadaSchema` (criterios 24, 25 y 38), ordenadas. */
export const CLAVES_DE_LA_AGENDADA = ['estadoVisible', 'fecha', 'horaFin', 'horaInicio', 'id', 'nivel'];
export const CLAVES_DE_LA_OFERTA = ['clases', 'fecha'];
/** Las claves de `misRecuperacionesSchema` (criterio 36), ordenadas. */
export const CLAVES_DE_MIS_RECUPERACIONES = ['hoy', 'recuperaciones'];
export const CLAVES_DE_UNA_DE_MIS_RECUPERACIONES = [
  'entrenador',
  'estadoVisible',
  'fecha',
  'horaFin',
  'horaInicio',
  'nivel',
];
export const CLAVES_DEL_ENTRENADOR_DE_LA_OFERTA = ['apellidos', 'nombres'];
/** Las claves de `recuperacionesDelEntrenadorSchema` (criterio 37), ordenadas. */
export const CLAVES_DE_RECUPERACIONES_DEL_ENTRENADOR = ['hoy', 'recuperaciones'];
export const CLAVES_DEL_ALUMNO_DE_LA_RECUPERACION = ['apellidos', 'nombres'];

/** La `recuperacionAgendada` de una respuesta con el estado esperado; si no lo es, falla con el estado y el cuerpo recibidos. */
export function agendadaDe(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  estado = 201,
): RecuperacionAgendadaApi {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  const agendada = respuesta.body?.['recuperacionAgendada'];
  expect(agendada, 'la respuesta debe traer `recuperacionAgendada`').toBeTruthy();
  return agendada as RecuperacionAgendadaApi;
}

export interface ClaseDeLaOferta {
  id: string;
  horaInicio: string;
  horaFin: string;
  cuposRestantes: number;
  entrenador: { nombres: string; apellidos: string };
  [clave: string]: unknown;
}

/** Las clases de la oferta de una respuesta 200 (`{ fecha, clases }`). */
export function clasesDeLaOferta(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): ClaseDeLaOferta[] {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  return (respuesta.body?.['clases'] ?? []) as ClaseDeLaOferta[];
}

/** Las agendadas del detalle de una habilitación: tolera `agendadas` junto a `claseRecuperable` o dentro de ella (la spec dice «la habilitación con sus agendadas»). */
export function agendadasDelDetalle(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
): RecuperacionAgendadaApi[] {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  const cuerpo = respuesta.body ?? {};
  const dentro = (cuerpo['claseRecuperable'] as Objeto | undefined)?.['agendadas'];
  const lista = (cuerpo['agendadas'] ?? dentro) as RecuperacionAgendadaApi[] | undefined;
  expect(lista, 'el detalle debe traer `agendadas`').toBeDefined();
  return lista ?? [];
}

/** El resultado del marcado (201) de una agendada con `recuperacionAgendada`. */
export type ResultadoDeAgendada = ResultadoApi & { recuperacionAgendada?: { mesOrigen: string; fechaLimite: string } };

/** El resultado del marcado de una respuesta 201 (o 200 si `repetida`), con la clave opcional `recuperacionAgendada`. */
export function resultadoDeAgendada(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  estado = 201,
): ResultadoDeAgendada {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as ResultadoDeAgendada;
}

/** `hh:mm` con o sin segundos. */
export const hora = (valor: string): RegExp => new RegExp(`^${valor}(:00)?$`);

/** Un alumno que no existe, para las pruebas de `404`. */
export const idAjeno = (): string => randomUUID();

/** Una fecha de Lima de un instante. */
export const diaDeLimaDe = (instante: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(instante);

export { AHORA_018 as AHORA_AGENDA };
