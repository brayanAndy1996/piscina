// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 1 y 6; D-43 punto 10): las matrículas se siembran sin las columnas que borra la migración (`es_proporcional`, `clases_por_mes_plan` y las del descuento).
// Actualizada por la 038a (spec 038-cupo-por-hora, criterios 5, 6 y 14; D-43 punto 9, P3 y P4, aprobada por Bryan el 22/12/2026): siembra o lee el horario de la matrícula (`matricula_horarios`, `horarios_con_clase`) en vez de `matricula_clases`. No cambia lo que comprueban las pruebas que la usan.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo, type RolPruebas } from './base-datos';
import { sqlMatriculasConCobro } from './cobros-sql';
import { enLima } from './caja';
import {
  type AlumnoDeAsistencia,
  cambiarMatricula,
  crearAlumnoDeAsistencia,
  type EscenarioDeAsistencia,
  type OpcionesAlumnoDeAsistencia,
} from './escenario-asistencia';
import type { AppCarnet } from './escenario-carnet';
import {
  type AlumnoConMatriculas,
  type EstadoDeAlumno,
  type MesDeCierre,
  NOVIEMBRE,
  prepararEscenarioDeCierre,
  sembrarAlumno,
} from './escenario-cierre';
import type { Objeto, RespuestaApi } from './inscripciones';
import { instantaneaDeTodasLasTablas } from './escenario-panel';
import { ejecutarTransaccion } from './pagos';
import { rutasRegistradas } from './usuarios';
import { insertarHorariosDeClases } from './horarios';

export { camposConError, codigoDe, detallesDe, resumen, sinErroresDelServidor } from './escenario-clases-particulares';
export { DICIEMBRE, ENERO_2027, NOVIEMBRE, OCTUBRE } from './escenario-cierre';

/**
 * Utilidades de las pruebas protegidas de la 018a (clases recuperables). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y `plan.md`: no importan nada de la implementación del módulo `recuperables`, que no existe cuando se escriben.
 * Reutilizan el escenario del cierre de mes de la 010b (A y B con sus usuarios, el plan, las clases, la caja de hoy abierta y `CierreDeMesService`) y le suman las comprobaciones de que la tabla `clases_recuperables` y las cuatro rutas de la 018a existen: ninguna prueba pasa por casualidad con
 * una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 *
 * Fechas de las pruebas: el «ahora» por defecto es el miércoles 9/12/2026 a las 10:00 de Lima (`AHORA_018`): M−1 es noviembre de 2026 y M+1, enero de 2027, así que la fecha límite se acepta del 9/12/2026 al 31/1/2027. Las matrículas y las habilitaciones sembradas se escriben como dueño de
 * las tablas, así que las pruebas no dependen de la hora del día en que corren. Cada caso arma sus propios alumnos: ninguno comparte filas con otro.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y fechas
// ---------------------------------------------------------------------------------------------------------------------

export const rutaRecuperablesDe = (alumnoId: string): string => `/api/alumnos/${alumnoId}/clases-recuperables`;
export const rutaAnulacionDeRecuperables = (id: string): string => `/api/clases-recuperables/${id}/anulacion`;
export const RUTA_MIS_RECUPERABLES = '/api/mi-panel/clases-recuperables';

export const ACCION_RECUPERABLES_HABILITADAS = 'CLASES_RECUPERABLES_HABILITADAS';
export const ACCION_RECUPERABLES_ANULADAS = 'CLASES_RECUPERABLES_ANULADAS';
export const ACCIONES_DE_RECUPERABLES = [ACCION_RECUPERABLES_HABILITADAS, ACCION_RECUPERABLES_ANULADAS] as const;

/** «Ahora» de las pruebas: el miércoles 9/12/2026 a las 10:00 de Lima. */
export const AHORA_018 = enLima('2026-12-09', '10:00');
export const HOY_018 = '2026-12-09';
/** Cuándo se «autorizó» una habilitación sembrada: el 1/12/2026 a las 10:00 de Lima (antes de «ahora»). */
export const AUTORIZADA_EN = enLima('2026-12-01', '10:00');

export const SEPTIEMBRE: MesDeCierre = { anio: 2026, mes: 9 };

const RUTAS_DE_LA_018A: readonly RegExp[] = [
  /^GET \/api\/alumnos\/:\w+\/clases-recuperables$/,
  /^POST \/api\/alumnos\/:\w+\/clases-recuperables$/,
  /^POST \/api\/clases-recuperables\/:\w+\/anulacion$/,
  /^GET \/api\/mi-panel\/clases-recuperables$/,
];

/** Falla con un mensaje claro si la migración de la 018a no está aplicada (la tabla `clases_recuperables` y el tipo `estado_clase_recuperable`). */
export async function exigirTablaDeRecuperables(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.clases_recuperables') IS NOT NULL AS tabla,
            pg_catalog.to_regtype('public.estado_clase_recuperable') IS NOT NULL AS estado`,
  );
  const fila = rows[0] as { tabla: boolean; estado: boolean };
  if (!fila.tabla || !fila.estado) {
    throw new Error(
      'Falta la funcionalidad de la 018a: la migración de `clases_recuperables` (con el tipo `estado_clase_recuperable`) no está aplicada.',
    );
  }
}

/** Falla con un mensaje claro si la tabla de habilitaciones o alguna de las cuatro rutas de la 018a no existe. */
export async function exigirFuncionalidadDe018a(app?: NestExpressApplication): Promise<void> {
  await exigirTablaDeRecuperables();
  if (app === undefined) return;
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_018A) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 018a: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

/** El escenario del cierre de mes (010b) más la comprobación de que existen la tabla y las cuatro rutas de la 018a. El reloj queda en `AHORA_007`: cada prueba lo fija con `sesionesEn`. */
export async function prepararEscenarioDe018a(ctx: AppCarnet): Promise<EscenarioDeAsistencia> {
  await exigirTablaDeRecuperables();
  const esc = await prepararEscenarioDeCierre(ctx);
  await exigirFuncionalidadDe018a(ctx.app);
  return esc;
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos y matrículas de origen sembrados (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export type EstadoDeMatriculaDeOrigen = 'FINALIZADA' | 'VIGENTE' | 'CANCELADA';

export interface OpcionesDeMatriculaDeOrigen {
  alumnoId: string;
  /** La academia del alumno (por defecto, A). */
  academia?: 'A' | 'B';
  /** El mes de la matrícula (por defecto, noviembre de 2026: el M−1 de `AHORA_018`). */
  mes?: MesDeCierre;
  /** `FINALIZADA` por defecto. */
  estado?: EstadoDeMatriculaDeOrigen;
  /** 12 por defecto. */
  clasesTotales?: number;
  /** 8 por defecto: quedan 4 no usadas. */
  clasesUsadas?: number;
  claseIds?: readonly string[];
}

const dos = (n: number): string => String(n).padStart(2, '0');

/**
 * Siembra una matrícula de un mes de un alumno (sin solicitud ni vencimiento, como las que deja la renovación; `creado_en` el 11/11/2026). Se inserta `VIGENTE` con sus clases y pasa a su estado final después (010c, criterio 34: las clases de una matrícula cerrada no se insertan).
 */
export async function sembrarMatriculaDeOrigen(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  opciones: OpcionesDeMatriculaDeOrigen,
): Promise<string> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const planId = esB ? e.planB.id : e.plan.id;
  const mes = opciones.mes ?? NOVIEMBRE;
  const claseIds =
    opciones.claseIds ??
    (esB ? [e.lunesB.id, e.miercolesB.id, e.viernesB.id] : [e.lunes.id, e.miercoles.id, e.viernes.id]);
  const total = opciones.clasesTotales ?? 12;
  const usadas = opciones.clasesUsadas ?? 8;
  const estado = opciones.estado ?? 'FINALIZADA';
  const id = randomUUID();
  const ultimo = new Date(Date.UTC(mes.anio, mes.mes, 0)).getUTCDate();
  const creado = new Date('2026-11-11T15:00:00.000Z');
  const conCobro = sqlMatriculasConCobro(
    `SELECT $1::uuid AS id, $2::uuid AS academia_id, $3::uuid AS alumno_id, $4::uuid AS plan_id, NULL::uuid AS solicitud_id,
            $5::smallint AS anio, $6::smallint AS mes, $7::date AS fecha_inicio, $8::date AS fecha_fin, $9::smallint AS clases_totales,
            $10::smallint AS clases_usadas, 120.00::numeric AS precio_plan, 120.00::numeric AS monto_calculado,
            'VIGENTE'::estado_matricula AS estado, NULL::timestamptz AS reserva_vence_en, $11::timestamptz AS creado_en,
            $11::timestamptz AS actualizado_en`,
  );
  await ejecutarComo(
    'propietario',
    `WITH ${conCobro.ctes} ${conCobro.insertar}`,
    [
      id,
      academiaId,
      opciones.alumnoId,
      planId,
      mes.anio,
      mes.mes,
      `${mes.anio}-${dos(mes.mes)}-01`,
      `${mes.anio}-${dos(mes.mes)}-${dos(ultimo)}`,
      total,
      usadas,
      creado,
    ],
    { academiaId },
  );
  await insertarHorariosDeClases(academiaId, id, claseIds);
  if (estado !== 'VIGENTE') {
    await ejecutarComo(
      'propietario',
      `UPDATE matriculas SET estado = $3::estado_matricula WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [academiaId, id, estado],
      { academiaId },
    );
  }
  return id;
}

export interface OpcionesDeAlumnoDeRecuperables extends Omit<OpcionesDeMatriculaDeOrigen, 'alumnoId' | 'estado'> {
  /** El estado del alumno: `ALUMNO_VENCIDO` por defecto (no renovó, que es el caso típico, DR-8). */
  estado?: EstadoDeAlumno;
  /** El estado de la matrícula de origen (`FINALIZADA` por defecto). */
  estadoMatricula?: EstadoDeMatriculaDeOrigen;
  dni?: string;
  nombres?: string;
  apellidos?: string;
  /** Sin matrícula de origen (el alumno solo existe). */
  sinMatricula?: boolean;
}

export interface AlumnoDeRecuperables extends Omit<AlumnoConMatriculas, 'matriculaIds'> {
  /** La matrícula de origen (vacía si `sinMatricula`). */
  matriculaId: string;
}

/** Un alumno de A (o de B) sin usuario ni QR, con su matrícula de origen sembrada (por defecto, la de noviembre `FINALIZADA` con 4 no usadas). */
export async function sembrarAlumnoDeRecuperables(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  opciones: OpcionesDeAlumnoDeRecuperables = {},
): Promise<AlumnoDeRecuperables> {
  const { estado, estadoMatricula, dni, nombres, apellidos, sinMatricula, ...deLaMatricula } = opciones;
  const alumno = await sembrarAlumno(esc, {
    estado: estado ?? 'ALUMNO_VENCIDO',
    matriculas: [],
    ...(opciones.academia === undefined ? {} : { academia: opciones.academia }),
    ...(dni === undefined ? {} : { dni }),
    nombres: nombres ?? 'Valeria',
    apellidos: apellidos ?? 'Mendoza Salas',
  });
  const matriculaId = sinMatricula
    ? ''
    : await sembrarMatriculaDeOrigen(esc, {
        ...deLaMatricula,
        alumnoId: alumno.alumnoId,
        ...(estadoMatricula === undefined ? {} : { estado: estadoMatricula }),
      });
  return { academiaId: alumno.academiaId, alumnoId: alumno.alumnoId, dni: alumno.dni, matriculaId };
}

/**
 * Un alumno de A creado como lo hace el sistema (un pago confirmado por la API: con usuario y QR), con su matrícula de diciembre de 2026 `VIGENTE` (del 1 al 31/12, 12 clases, ninguna usada) y,
 * si se pide, otra matrícula de origen de noviembre. Sirve a las pruebas del escaneo y del panel del alumno.
 */
export async function crearAlumnoDeDiciembreConOrigen(
  ctx: AppCarnet,
  esc: EscenarioDeAsistencia,
  opciones: OpcionesAlumnoDeAsistencia & { origen?: Omit<OpcionesDeMatriculaDeOrigen, 'alumnoId'> | false } = {},
): Promise<AlumnoDeAsistencia & { origenId: string }> {
  const { origen, ...delAlumno } = opciones;
  const alumno = await crearAlumnoDeAsistencia(ctx, esc, delAlumno);
  await cambiarMatricula(alumno.academiaId, alumno.matriculaId, {
    anio: 2026,
    mes: 12,
    fecha_inicio: '2026-12-01',
    fecha_fin: '2026-12-31',
    estado: 'VIGENTE',
  });
  const origenId =
    origen === false
      ? ''
      : await sembrarMatriculaDeOrigen(esc, {
          ...origen,
          alumnoId: alumno.alumnoId,
          academia: alumno.academiaId === esc.e.B.id ? 'B' : 'A',
        });
  return { ...alumno, origenId };
}

/**
 * Un alumno de A creado como lo hace el sistema (con usuario y QR) cuya única matrícula es la de noviembre `FINALIZADA` (por defecto, 12 clases con 8 usadas): no tiene mensualidad vigente en diciembre. Sirve al panel del alumno y a los rechazos del escaneo.
 */
export async function crearAlumnoSoloConOrigen(
  ctx: AppCarnet,
  esc: EscenarioDeAsistencia,
  opciones: OpcionesAlumnoDeAsistencia & { origen?: Omit<OpcionesDeMatriculaDeOrigen, 'alumnoId'> } = {},
): Promise<AlumnoDeAsistencia> {
  const { origen, ...delAlumno } = opciones;
  const alumno = await crearAlumnoDeAsistencia(ctx, esc, delAlumno);
  await cambiarMatricula(alumno.academiaId, alumno.matriculaId, {
    estado: 'FINALIZADA',
    clases_totales: origen?.clasesTotales ?? 12,
    clases_usadas: origen?.clasesUsadas ?? 8,
  });
  return alumno;
}

// ---------------------------------------------------------------------------------------------------------------------
// Habilitaciones sembradas y leídas (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export type EstadoGuardado = 'VIGENTE' | 'ANULADA';

export interface OpcionesDeHabilitacion {
  alumnoId: string;
  matriculaOrigenId: string;
  /** La academia de la habilitación (por defecto, A). */
  academia?: 'A' | 'B';
  /** 2 por defecto. */
  cantidad?: number;
  /** 0 por defecto; `usadas` > 0 se siembra subiendo de uno en uno (la base no deja otra cosa) y no vale con `ANULADA`. */
  usadas?: number;
  /** `AAAA-MM-DD` (por defecto, el 31/12/2026). */
  fechaLimite?: string;
  motivo?: string;
  estado?: EstadoGuardado;
  autorizadoPor?: string;
  /** Por defecto, el 1/12/2026 a las 10:00 de Lima. */
  autorizadoEn?: Date;
  anuladoPor?: string;
  /** Por defecto, una hora después de autorizarla. */
  anuladoEn?: Date;
  motivoAnulacion?: string;
  claveIdempotencia?: string;
}

export interface HabilitacionSembrada {
  id: string;
  academiaId: string;
  alumnoId: string;
  matriculaOrigenId: string;
  cantidad: number;
  usadas: number;
  fechaLimite: string;
  motivo: string;
  estado: EstadoGuardado;
  autorizadoEn: Date;
  claveIdempotencia: string;
}

/** Siembra una habilitación como dueño de las tablas, con el contexto de su academia (el trigger de coherencia vale también para el dueño). */
export async function sembrarHabilitacion(
  esc: Pick<EscenarioDeAsistencia, 'e'>,
  opciones: OpcionesDeHabilitacion,
): Promise<HabilitacionSembrada> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const adminId = opciones.autorizadoPor ?? (esB ? e.adminB.id : e.adminA.id);
  const id = randomUUID();
  const cantidad = opciones.cantidad ?? 2;
  const usadas = opciones.usadas ?? 0;
  const estado = opciones.estado ?? 'VIGENTE';
  const fechaLimite = opciones.fechaLimite ?? '2026-12-31';
  const motivo = opciones.motivo ?? 'Enfermedad certificada por el médico';
  const autorizadoEn = opciones.autorizadoEn ?? AUTORIZADA_EN;
  const anuladoEn = opciones.anuladoEn ?? new Date(autorizadoEn.getTime() + 60 * 60 * 1000);
  const claveIdempotencia = opciones.claveIdempotencia ?? randomUUID();
  if (estado === 'ANULADA' && usadas > 0) throw new Error('Una habilitación anulada no puede tener clases usadas.');
  const pasos: { sql: string; valores?: unknown[] }[] = [
    {
      sql: `INSERT INTO clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por, autorizado_en,
                                            clave_idempotencia, actualizado_en)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::smallint, 0, $6::date, $7::text, 'VIGENTE'::estado_clase_recuperable, $8::uuid, $9::timestamptz, $10::uuid, $9::timestamptz)`,
      valores: [
        id,
        academiaId,
        opciones.alumnoId,
        opciones.matriculaOrigenId,
        cantidad,
        fechaLimite,
        motivo,
        adminId,
        autorizadoEn.toISOString(),
        claveIdempotencia,
      ],
    },
  ];
  for (let i = 1; i <= usadas; i += 1) {
    pasos.push({
      sql: `UPDATE clases_recuperables SET usadas = $3::smallint, actualizado_en = $4::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [academiaId, id, i, autorizadoEn.toISOString()],
    });
  }
  if (estado === 'ANULADA') {
    pasos.push({
      sql: `UPDATE clases_recuperables SET estado = 'ANULADA'::estado_clase_recuperable, anulado_por = $3::uuid, anulado_en = $4::timestamptz, motivo_anulacion = $5::text, actualizado_en = $4::timestamptz
             WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [
        academiaId,
        id,
        opciones.anuladoPor ?? adminId,
        anuladoEn.toISOString(),
        opciones.motivoAnulacion ?? 'Se anuló para la prueba',
      ],
    });
  }
  await ejecutarTransaccion('propietario', { academiaId }, pasos);
  return {
    id,
    academiaId,
    alumnoId: opciones.alumnoId,
    matriculaOrigenId: opciones.matriculaOrigenId,
    cantidad,
    usadas,
    fechaLimite,
    motivo,
    estado,
    autorizadoEn,
    claveIdempotencia,
  };
}

export interface FilaHabilitacion {
  id: string;
  academia_id: string;
  alumno_id: string;
  matricula_origen_id: string;
  cantidad: number;
  usadas: number;
  /** `AAAA-MM-DD`. */
  fecha_limite: string;
  motivo: string;
  estado: EstadoGuardado;
  autorizado_por: string;
  autorizado_en: Date;
  anulado_por: string | null;
  anulado_en: Date | null;
  motivo_anulacion: string | null;
  clave_idempotencia: string;
  actualizado_en: Date;
}

const COLUMNAS_HABILITACION = `id, academia_id, alumno_id, matricula_origen_id, cantidad::int AS cantidad, usadas::int AS usadas, to_char(fecha_limite, 'YYYY-MM-DD') AS fecha_limite, motivo,
  estado::text AS estado, autorizado_por, autorizado_en, anulado_por, anulado_en, motivo_anulacion, clave_idempotencia, actualizado_en`;

/** Todas las habilitaciones de una academia, de la más antigua a la más nueva. */
export async function leerHabilitaciones(academiaId: string): Promise<FilaHabilitacion[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_HABILITACION} FROM clases_recuperables WHERE academia_id = $1::uuid ORDER BY autorizado_en, fecha_limite, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaHabilitacion[];
}

export async function leerHabilitacionPorId(academiaId: string, id: string): Promise<FilaHabilitacion> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_HABILITACION} FROM clases_recuperables WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id],
    { academiaId },
  );
  expect(rows, `la habilitación ${id} existe`).toHaveLength(1);
  return rows[0] as FilaHabilitacion;
}

/** Las habilitaciones de un alumno, de la más antigua a la más nueva. */
export async function habilitacionesDe(academiaId: string, alumnoId: string): Promise<FilaHabilitacion[]> {
  return (await leerHabilitaciones(academiaId)).filter((fila) => fila.alumno_id === alumnoId);
}

/** Cuántas filas de `auditoria` de la academia tienen alguna de las acciones de la 018. */
export async function contarAuditoriaDeRecuperables(academiaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM auditoria WHERE academia_id = $1::uuid AND accion = ANY($2::text[])`,
    [academiaId, [...ACCIONES_DE_RECUPERABLES]],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

/**
 * Todas las tablas del negocio de A y de B como un texto, salvo `clases_recuperables` y `auditoria` (lo que habilitar y anular sí escriben): lo que una habilitación, una anulación o un rechazo no pueden cambiar (matrículas, asistencias, faltas, cupos, pagos y caja).
 */
export async function instantaneaSinHabilitaciones(esc: Pick<EscenarioDeAsistencia, 'e'>): Promise<string> {
  const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  delete tablas['clases_recuperables'];
  delete tablas['auditoria'];
  return JSON.stringify(tablas);
}

// ---------------------------------------------------------------------------------------------------------------------
// Escrituras crudas (como dueño o como app), para las pruebas del modelo
// ---------------------------------------------------------------------------------------------------------------------

export type ColumnasDeHabilitacion = Record<string, unknown>;

const TIPO_DE_COLUMNA: Record<string, string> = {
  id: 'uuid',
  academia_id: 'uuid',
  alumno_id: 'uuid',
  matricula_origen_id: 'uuid',
  cantidad: 'smallint',
  usadas: 'smallint',
  fecha_limite: 'date',
  motivo: 'text',
  estado: 'estado_clase_recuperable',
  autorizado_por: 'uuid',
  autorizado_en: 'timestamptz',
  anulado_por: 'uuid',
  anulado_en: 'timestamptz',
  motivo_anulacion: 'text',
  clave_idempotencia: 'uuid',
  actualizado_en: 'timestamptz',
};

/** Un `INSERT` en `clases_recuperables` con exactamente las columnas dadas (más `academia_id`), como `rol` y con el contexto de la academia. */
export async function insertarCruda(
  rol: RolPruebas,
  academiaId: string,
  columnas: ColumnasDeHabilitacion,
): Promise<void> {
  const todas: ColumnasDeHabilitacion = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarComo(
    rol,
    `INSERT INTO clases_recuperables (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    Object.values(todas),
    { academiaId },
  );
}

/** Un `UPDATE` de las columnas dadas de una habilitación, como `rol` y con el contexto de la academia. */
export async function actualizarCruda(
  rol: RolPruebas,
  academiaId: string,
  id: string,
  cambios: ColumnasDeHabilitacion,
): Promise<void> {
  const nombres = Object.keys(cambios);
  const asignaciones = nombres.map((nombre, i) => `${nombre} = $${i + 3}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarComo(
    rol,
    `UPDATE clases_recuperables SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id, ...Object.values(cambios)],
    { academiaId },
  );
}

/** El error de PostgreSQL (`code` y `constraint`) con el que falla la operación, o `undefined` si no falla. */
export async function errorDe(
  operacion: Promise<unknown>,
): Promise<{ code?: string; constraint?: string } | undefined> {
  try {
    await operacion;
    return undefined;
  } catch (error) {
    return error as { code?: string; constraint?: string };
  }
}

export const ANULADA_EN = '2026-12-01T16:00:00.000Z';
export const OTRO_INSTANTE = '2026-12-02T16:00:00.000Z';

/** Una fila válida de A para ese alumno: 2 clases hasta el 31/12/2026, autorizadas por `adminA` el 1/12/2026 a las 10:00 de Lima. */
export function filaDeHabilitacion(
  e: Pick<EscenarioDeAsistencia['e'], 'adminA'>,
  alumno: { alumnoId: string; matriculaId: string },
  sobre: ColumnasDeHabilitacion = {},
): ColumnasDeHabilitacion {
  return {
    id: randomUUID(),
    alumno_id: alumno.alumnoId,
    matricula_origen_id: alumno.matriculaId,
    cantidad: 2,
    usadas: 0,
    fecha_limite: '2026-12-31',
    motivo: 'Enfermedad certificada por el médico',
    estado: 'VIGENTE',
    autorizado_por: e.adminA.id,
    autorizado_en: AUTORIZADA_EN.toISOString(),
    clave_idempotencia: randomUUID(),
    actualizado_en: AUTORIZADA_EN.toISOString(),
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

/** Un cuerpo válido de `habilitarRecuperablesSchema`: 2 clases hasta el 31/12/2026, con una clave nueva. `sobre` cambia o agrega campos (`undefined` quita el campo). */
export function cuerpoHabilitacion(sobre: Objeto = {}): Objeto {
  return quitarIndefinidos({
    cantidad: 2,
    fechaLimite: '2026-12-31',
    motivo: 'Enfermedad certificada por el médico',
    claveIdempotencia: randomUUID(),
    ...sobre,
  });
}

/** Un cuerpo válido de `anularRecuperablesSchema`. */
export const cuerpoAnulacionDeRecuperables = (sobre: Objeto = {}): Objeto =>
  quitarIndefinidos({ motivo: 'Se habilitó por error', ...sobre });

type Cliente = Pick<AppCarnet, 'http'>;

export const habilitarApi = (
  ctx: Cliente,
  cookie: string | undefined,
  alumnoId: string,
  cuerpo: unknown = cuerpoHabilitacion(),
): Promise<RespuestaApi> => ctx.http.post(rutaRecuperablesDe(alumnoId), cuerpo, { cookie });

export const anularHabilitacionApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown = cuerpoAnulacionDeRecuperables(),
): Promise<RespuestaApi> => ctx.http.post(rutaAnulacionDeRecuperables(id), cuerpo, { cookie });

export const fichaDeRecuperablesApi = (
  ctx: Cliente,
  cookie: string | undefined,
  alumnoId: string,
  consulta = '',
): Promise<RespuestaApi> => ctx.http.get(`${rutaRecuperablesDe(alumnoId)}${consulta}`, { cookie });

export const misRecuperablesApi = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_MIS_RECUPERABLES}${consulta}`, { cookie });

// ---------------------------------------------------------------------------------------------------------------------
// Lo que devuelve la API
// ---------------------------------------------------------------------------------------------------------------------

export type EstadoVisible = 'VIGENTE' | 'AGOTADA' | 'VENCIDA' | 'ANULADA';

export interface ClaseRecuperableApi {
  id: string;
  mesOrigen: string;
  cantidad: number;
  usadas: number;
  disponibles: number;
  fechaLimite: string;
  motivo: string;
  estadoVisible: EstadoVisible;
  autorizadoEn: string;
  autorizadoPor: { nombres: string; apellidos: string };
  anulacion: { en: string; motivo: string } | null;
}

/** Las claves de `claseRecuperableSchema` (criterios 11 y 14), ordenadas. */
export const CLAVES_DE_LA_CLASE_RECUPERABLE = [
  'anulacion',
  'autorizadoEn',
  'autorizadoPor',
  'cantidad',
  'disponibles',
  'estadoVisible',
  'fechaLimite',
  'id',
  'mesOrigen',
  'motivo',
  'usadas',
];
export const CLAVES_DEL_AUTORIZADOR = ['apellidos', 'nombres'];
export const CLAVES_DE_LA_ANULACION = ['en', 'motivo'];
/** Las claves de `recuperablesDelAlumnoSchema` (criterio 11), ordenadas. */
export const CLAVES_DE_LA_FICHA_DE_RECUPERABLES = ['claseRecuperables', 'hoy', 'mesAnterior'];
export const CLAVES_DEL_MES_ANTERIOR = ['clasesTotales', 'clasesUsadas', 'estado', 'habilitable', 'mes', 'noUsadas'];
/** Las claves de `misRecuperablesSchema` (criterio 13), ordenadas. */
export const CLAVES_DE_MIS_RECUPERABLES = ['claseRecuperables', 'hoy'];
export const CLAVES_DE_UNA_DE_MIS_RECUPERABLES = [
  'cantidad',
  'disponibles',
  'estadoVisible',
  'fechaLimite',
  'mesOrigen',
  'motivo',
  'usadas',
];
/** Las claves de `recuperables` en el resultado y en el rechazo del escaneo (criterio 12). */
export const CLAVES_DE_RECUPERABLES_DEL_ESCANEO = ['disponibles', 'vencenEl'];

export interface FichaDeRecuperablesApi {
  hoy: string;
  mesAnterior: {
    mes: string;
    clasesTotales: number;
    clasesUsadas: number;
    noUsadas: number;
    estado: string;
    habilitable: boolean;
  } | null;
  claseRecuperables: ClaseRecuperableApi[];
}

/** La `claseRecuperable` de una respuesta con el estado esperado; si no lo es, falla con el estado y el cuerpo recibidos. */
export function habilitacionDe(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  estado = 201,
): ClaseRecuperableApi {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  const habilitacion = respuesta.body?.['claseRecuperable'];
  expect(habilitacion, 'la respuesta debe traer `claseRecuperable`').toBeTruthy();
  return habilitacion as ClaseRecuperableApi;
}

/** El cuerpo de la ficha de un alumno (200); si no lo es, falla con el estado y el cuerpo recibidos. */
export function fichaDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): FichaDeRecuperablesApi {
  expect(respuesta.status, `se esperaba 200 y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`).toBe(
    200,
  );
  expect(respuesta.body, 'la respuesta no es un objeto JSON').toBeTruthy();
  return respuesta.body as unknown as FichaDeRecuperablesApi;
}

/** `[estado HTTP, código]` de un 409 y su `detalles`. */
export function rechazoDeRecuperables(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  codigo: string,
): Objeto {
  expect(
    [respuesta.status, respuesta.body?.['codigo']],
    `se esperaba 409 ${codigo} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toEqual([409, codigo]);
  const detalles = respuesta.body?.['detalles'];
  return detalles !== null && typeof detalles === 'object' ? (detalles as Objeto) : {};
}

/** El `Cache-Control` de una respuesta, o `''`. */
export const cacheControlDe = (respuesta: Pick<RespuestaApi, 'cacheControl'>): string => respuesta.cacheControl ?? '';
