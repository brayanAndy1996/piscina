// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 3 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): los movimientos sembrados (el cobro confirmado y la aprobación de una clase particular) los registra quien abrió la caja (la base lo exige),
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14): las particulares sembradas en masa saltan el domingo (van al lunes a las 09:00, antes de la de ese día). No cambia lo que comprueban las pruebas que la usan.
// y con varias cajas abiertas se siembra en la de la secretaria. No cambia lo que comprueban las pruebas que las usan.
// A4 aprobado por Bryan el 03/12/2026: la siembra de REALIZADA lleva su asistencia (criterio 29).
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import {
  cerrarCajaDePrueba,
  crearCajaDePrueba,
  enLima,
  filaIngresoValida,
  leerCajas,
  sqlDeInsercionCaja,
} from './caja';
import { en } from './escenario-asistencia';
import { instantaneaDeTodasLasTablas } from './escenario-panel';
import { type AppCarnet, type EscenarioDelCarnet, prepararEscenarioDelCarnet } from './escenario-carnet';
import { AHORA_007 } from './escenario-pagos';
import { datosDeComprobante, rutaAprobacion, rutaRechazo } from './escenario-pagos-007b';
import {
  conRetencion,
  crearAlumnoSolo,
  type Libre,
  type Objeto,
  type RespuestaApi,
  type SolicitudSembrada,
} from './inscripciones';
import { archivosBajo, type OpcionesSubida, png, subirFoto } from './inscripciones-005b';
import { ejecutarTransaccion, filaPagoValida, type MetodoDePago } from './pagos';
import { crearEntrenadorDePrueba, type Retenedor } from './planes-clases';
import { dniInventado, rutasRegistradas, type UsuarioDePrueba } from './usuarios';

/**
 * Utilidades de las pruebas protegidas de la 016a (clases particulares: crear, autorizar y cobrar). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y `plan.md`: no
 * importan nada de la implementación de la 016, que no existe cuando se escriben. Reutilizan el escenario del carnet (A y B con sus usuarios, el plan de S/ 120.00, las clases
 * grupales de los lunes, miércoles y viernes a las 18:00 y el martes a las 18:00 del entrenador de A, y la caja de hoy abierta en las dos academias) y le suman un segundo
 * entrenador de A y un entrenador de B. El «ahora» por defecto es el miércoles 11/11/2026, 10:00 en Lima (`AHORA_007`).
 *
 * Fechas de las pruebas: el martes 15/12/2026 (`FECHA_CLASE`) a las 10:00 es una hora sin ninguna clase grupal del entrenador de A (sus clases del martes son a las 18:00).
 * Todas las lecturas filtran por `academia_id` y fijan el contexto de la academia: sirven con un dueño superusuario (CI) y con uno que no lo es (nube).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y constantes
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_CLASES = '/api/clases-particulares';
export const RUTA_PERSONAS = `${RUTA_CLASES}/personas`;
export const RUTA_POR_COBRAR = `${RUTA_CLASES}/por-cobrar`;
export const rutaClase = (id: string): string => `${RUTA_CLASES}/${id}`;
export const rutaAutorizacion = (id: string): string => `${RUTA_CLASES}/${id}/autorizacion`;
export const rutaReprogramacion = (id: string): string => `${RUTA_CLASES}/${id}/reprogramacion`;
export const rutaCancelacion = (id: string): string => `${RUTA_CLASES}/${id}/cancelacion`;
export const rutaPagoEfectivoDeClase = (id: string): string => `${RUTA_CLASES}/${id}/pago-efectivo`;
export const rutaComprobanteDeClase = (id: string): string => `${RUTA_CLASES}/${id}/comprobante`;
export const RUTA_PENDIENTES = '/api/pagos/pendientes';

export const ACCION_CLASE_CREADA = 'CLASE_PARTICULAR_CREADA';
export const ACCION_CLASE_ACTUALIZADA = 'CLASE_PARTICULAR_ACTUALIZADA';
export const ACCION_CLASE_AUTORIZADA = 'CLASE_PARTICULAR_AUTORIZADA';
export const ACCION_CLASE_REPROGRAMADA = 'CLASE_PARTICULAR_REPROGRAMADA';
export const ACCION_CLASE_CANCELADA = 'CLASE_PARTICULAR_CANCELADA';
export const ACCIONES_DE_GESTION = [
  ACCION_CLASE_CREADA,
  ACCION_CLASE_ACTUALIZADA,
  ACCION_CLASE_AUTORIZADA,
  ACCION_CLASE_REPROGRAMADA,
  ACCION_CLASE_CANCELADA,
] as const;
export const ACCION_PAGO_REGISTRADO = 'PAGO_REGISTRADO';
export const ACCION_PAGO_COMPROBANTE_REGISTRADO = 'PAGO_COMPROBANTE_REGISTRADO';
export const ACCION_PAGO_APROBADO = 'PAGO_APROBADO';
export const ACCION_PAGO_RECHAZADO = 'PAGO_RECHAZADO';
export const ACCION_CAJA_INGRESO = 'CAJA_INGRESO_REGISTRADO';

export type EstadoClase = 'CREADA' | 'AUTORIZADA' | 'PAGADA' | 'REALIZADA' | 'CANCELADA';
export const ESTADOS_DE_CLASE: readonly EstadoClase[] = ['CREADA', 'AUTORIZADA', 'PAGADA', 'REALIZADA', 'CANCELADA'];

/** «Ahora» de las pruebas: el miércoles 11/11/2026 a las 10:00 de Lima. */
export const AHORA_016 = AHORA_007;
export const HOY_016 = '2026-11-11';
export const AYER_016 = '2026-11-10';
/** El martes 15/12/2026. */
export const FECHA_CLASE = '2026-12-15';
export const HORA_CLASE = '10:00';
/** Cuándo se «creó» una clase sembrada: ayer a las 10:00 de Lima (antes de «ahora»). */
export const CREADA_EN = enLima(AYER_016, '10:00');

const RUTAS_DE_LA_016A: readonly RegExp[] = [
  /^POST \/api\/clases-particulares\/personas$/,
  /^GET \/api\/clases-particulares$/,
  /^POST \/api\/clases-particulares$/,
  /^PATCH \/api\/clases-particulares\/:\w+$/,
  /^POST \/api\/clases-particulares\/:\w+\/autorizacion$/,
  /^POST \/api\/clases-particulares\/:\w+\/reprogramacion$/,
  /^POST \/api\/clases-particulares\/:\w+\/cancelacion$/,
  /^GET \/api\/clases-particulares\/por-cobrar$/,
  /^POST \/api\/clases-particulares\/:\w+\/pago-efectivo$/,
  /^PUT \/api\/clases-particulares\/:\w+\/comprobante$/,
];

/**
 * Falla con un mensaje claro si la migración de la 016a no está aplicada (la tabla `clases_particulares` y la columna `pagos.clase_particular_id`) o, con `app`, si alguna de
 * las diez rutas nuevas no está registrada. Evita que una prueba pase por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global).
 */
export async function exigirFuncionalidadDe016(app?: NestExpressApplication): Promise<void> {
  await exigirTablaDeClasesParticulares();
  if (app === undefined) return;
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_016A) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 016a: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

/** Falla con un mensaje claro si la migración de la 016a no está aplicada. */
export async function exigirTablaDeClasesParticulares(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.clases_particulares') IS NOT NULL AS tabla,
            EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                     WHERE a.attrelid = 'public.pagos'::regclass AND a.attname = 'clase_particular_id' AND NOT a.attisdropped) AS columna`,
  );
  const fila = rows[0] as { tabla: boolean; columna: boolean };
  if (!fila.tabla || !fila.columna) {
    throw new Error(
      'Falta la funcionalidad de la 016a: la migración de `clases_particulares` y de la columna `pagos.clase_particular_id` no está aplicada.',
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface Escenario016 extends EscenarioDelCarnet {
  /** Un segundo entrenador activo de A (sin clases grupales). */
  entrenadorA2: UsuarioDePrueba;
  /** Un entrenador activo de B. */
  entrenadorB: UsuarioDePrueba;
}

/**
 * El escenario del carnet (A y B con sus usuarios, el plan, las clases y la caja de hoy abierta), un segundo entrenador de A y uno de B. Exige la tabla y las diez rutas de la
 * 016a: ninguna prueba pasa con una ruta inexistente.
 */
export async function prepararEscenarioDe016(ctx: AppCarnet): Promise<Escenario016> {
  await exigirFuncionalidadDe016();
  const esc = await prepararEscenarioDelCarnet(ctx);
  await exigirFuncionalidadDe016(ctx.app);
  return {
    ...esc,
    entrenadorA2: await crearEntrenadorDePrueba(esc.e.A.id, { nombres: 'Rafael', apellidos: 'Montes' }),
    entrenadorB: await crearEntrenadorDePrueba(esc.e.B.id, { nombres: 'Sonia', apellidos: 'Paredes' }),
  };
}

/** Los inicios de sesión del escenario firmados para un instante: fija el reloj de la API en `instante` (ver `en` de la 009). */
export const sesionesEn = (ctx: Pick<AppCarnet, 'reloj'>, esc: EscenarioDelCarnet, instante: Date) =>
  en(ctx, esc, instante);

/** Cierra la caja abierta de A (la prueba de «sin caja abierta»). */
export async function cerrarCajaDeA(esc: Pick<EscenarioDelCarnet, 'e'>): Promise<void> {
  for (const caja of await leerCajas(esc.e.A.id)) {
    if (caja.estado === 'ABIERTA') await cerrarCajaDePrueba(esc.e.A.id, caja.id, esc.e.secretariaA.id);
  }
}

/** Cierra la caja abierta de A y abre la de otro día (`fecha`): el cobro responde `CAJA_DE_OTRO_DIA`. */
export async function dejarSoloLaCajaDe(esc: Pick<EscenarioDelCarnet, 'e'>, fecha: string): Promise<string> {
  await cerrarCajaDeA(esc);
  return (await crearCajaDePrueba(esc.e.A.id, esc.e.secretariaA.id, { fecha, monto_inicial: '100.00' })).id;
}

// ---------------------------------------------------------------------------------------------------------------------
// Personas
// ---------------------------------------------------------------------------------------------------------------------

export type EstadoDePersona = 'CLIENTE' | 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';

export interface PersonaSembrada {
  id: string;
  academiaId: string;
  dni: string;
  nombres: string;
  apellidos: string;
  estado: EstadoDePersona;
}

/** Una persona de la academia (un cliente por defecto) con un DNI inventado, sembrada como dueño. */
export async function sembrarPersona(
  academiaId: string,
  opciones: { estado?: EstadoDePersona; nombres?: string; apellidos?: string; dni?: string; nivel?: string } = {},
): Promise<PersonaSembrada> {
  const dni = opciones.dni ?? dniInventado();
  const nombres = opciones.nombres ?? 'Valeria';
  const apellidos = opciones.apellidos ?? 'Mendoza Salas';
  const estado = opciones.estado ?? 'CLIENTE';
  const id = await crearAlumnoSolo(academiaId, {
    dni,
    nombres,
    apellidos,
    estado,
    ...(opciones.nivel === undefined ? {} : { nivel: opciones.nivel }),
  });
  return { id, academiaId, dni, nombres, apellidos, estado };
}

export interface FilaPersona {
  id: string;
  estado: string;
  usuario_id: string | null;
  qr_token: string | null;
  nombres: string;
  apellidos: string;
}

export async function leerPersona(academiaId: string, id: string): Promise<FilaPersona> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id, estado::text AS estado, usuario_id, qr_token, nombres, apellidos FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id],
    { academiaId },
  );
  expect(rows, `la persona ${id} existe`).toHaveLength(1);
  return rows[0] as FilaPersona;
}

// ---------------------------------------------------------------------------------------------------------------------
// Clases sembradas y leídas (como dueño)
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeClase {
  /** La academia de la clase (por defecto, A). */
  academia?: 'A' | 'B';
  /** La persona (por defecto, un cliente nuevo de la academia). */
  alumnoId?: string;
  /** El entrenador (por defecto, el de A o el de B). */
  entrenadorId?: string;
  fecha?: string;
  /** `HH:MM`. */
  horaInicio?: string;
  duracionMinutos?: number;
  /** Soles enteros como texto (por defecto, `"50"`). */
  precio?: string;
  /** Por defecto, `AUTORIZADA`. `PAGADA` y `REALIZADA` siembran, en la misma transacción, su pago confirmado y su ingreso en la caja abierta. */
  estado?: EstadoClase;
  /** El método del pago confirmado de una `PAGADA` o `REALIZADA` (por defecto, efectivo). */
  metodo?: MetodoDePago;
  /** Cuándo se creó (por defecto, ayer a las 10:00 de Lima: `fechaOperacion` mínima del comprobante es entonces `AYER_016`). */
  creadaEn?: Date;
  claveIdempotencia?: string;
  motivoCancelacion?: string;
}

export interface ClaseSembrada {
  id: string;
  academiaId: string;
  alumnoId: string;
  entrenadorId: string;
  fecha: string;
  horaInicio: string;
  duracionMinutos: number;
  precio: string;
  estado: EstadoClase;
  claveIdempotencia: string;
  creadaEn: Date;
  /** El pago confirmado de una `PAGADA` o `REALIZADA`. */
  pagoId: string | null;
}

export type Paso = { sql: string; valores?: unknown[] };

const SQL_INSERTAR_CLASE = `INSERT INTO clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en,
                                    autorizada_por, autorizada_en, cancelada_por, cancelada_en, motivo_cancelacion, clave_idempotencia, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, $6::time(0), $7::smallint, $8::numeric, $9::estado_clase_particular, $10::uuid, $11::timestamptz,
             $12::uuid, $13::timestamptz, $14::uuid, $15::timestamptz, $16::text, $17::uuid, $18::timestamptz)`;

/**
 * A4 (criterio 29 de la 016b): una clase `REALIZADA` tiene su asistencia (`asistencias.clase_particular_id`), que el trigger diferido `clases_particulares_asistencia_coherente`
 * comprueba al confirmar. Devuelve el paso que inserta esa asistencia (`PARTICULAR`, `MANUAL`, puntual, con la llegada en el inicio de la clase y sin matrícula ni clase grupal)
 * para ejecutarlo en la misma transacción que pasa la clase a `REALIZADA`, antes de ese `UPDATE`. Mientras la columna no exista (la migración de la 016b aún no está aplicada), no
 * devuelve ningún paso y la siembra queda como antes de la 016b.
 */
export async function pasosDeAsistenciaDeRealizada(
  clase: { id: string; academiaId: string; alumnoId: string; fecha: string; horaInicio: string },
  registradoPor: string,
): Promise<Paso[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                     WHERE a.attrelid = 'public.asistencias'::regclass AND a.attname = 'clase_particular_id' AND NOT a.attisdropped) AS columna`,
  );
  if (!(rows[0] as { columna: boolean }).columna) return [];
  const llegada = enLima(clase.fecha, clase.horaInicio);
  return [
    {
      sql: `INSERT INTO asistencias (id, academia_id, alumno_id, matricula_id, clase_id, clase_particular_id, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada,
                                     registrado_por, registro_posterior, motivo, clave_idempotencia)
            VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, NULL, $4::uuid, $5::date, $6::timestamptz, $6::timestamptz, 'MANUAL'::metodo_asistencia, 'PARTICULAR'::tipo_asistencia,
                    'PUNTUAL'::estado_llegada, $7::uuid, false, NULL, $8::uuid)`,
      valores: [
        randomUUID(),
        clase.academiaId,
        clase.alumnoId,
        clase.id,
        clase.fecha,
        llegada.toISOString(),
        registradoPor,
        randomUUID(),
      ],
    },
  ];
}

const masMinutos = (instante: Date, minutos: number): Date => new Date(instante.getTime() + minutos * 60_000);

/**
 * Siembra una clase particular como dueño. `CREADA`, `AUTORIZADA` y `CANCELADA` se escriben directo (con la autorización y la cancelación que sus `CHECK` piden: el
 * administrador de la academia). `PAGADA` y `REALIZADA` nacen `AUTORIZADA`, reciben su pago `CONFIRMADO` y el ingreso en la caja abierta de la academia y pasan al estado final,
 * todo en una transacción (las restricciones diferidas se comprueban al confirmar).
 */
export async function sembrarClase(
  esc: Pick<Escenario016, 'e'> & { entrenadorB?: UsuarioDePrueba },
  opciones: OpcionesDeClase = {},
): Promise<ClaseSembrada> {
  const { e } = esc;
  const esB = opciones.academia === 'B';
  const academiaId = esB ? e.B.id : e.A.id;
  const adminId = esB ? e.adminB.id : e.adminA.id;
  const entrenadorId =
    opciones.entrenadorId ?? (esB ? (esc.entrenadorB?.id ?? e.lunesB.entrenador_id) : e.entrenadorA.id);
  const alumnoId = opciones.alumnoId ?? (await sembrarPersona(academiaId)).id;
  const estado = opciones.estado ?? 'AUTORIZADA';
  const id = randomUUID();
  const fecha = opciones.fecha ?? FECHA_CLASE;
  const horaInicio = opciones.horaInicio ?? HORA_CLASE;
  const duracionMinutos = opciones.duracionMinutos ?? 60;
  const precio = opciones.precio ?? '50';
  const claveIdempotencia = opciones.claveIdempotencia ?? randomUUID();
  const creadaEn = opciones.creadaEn ?? CREADA_EN;
  const autorizadaEn = masMinutos(creadaEn, 60);
  const motivo = opciones.motivoCancelacion ?? 'La persona avisó que no puede venir';
  const inicial: EstadoClase = estado === 'PAGADA' || estado === 'REALIZADA' ? 'AUTORIZADA' : estado;
  const autorizada = inicial !== 'CREADA' && inicial !== 'CANCELADA';
  const cancelada = inicial === 'CANCELADA';
  const pasos: Paso[] = [
    {
      sql: SQL_INSERTAR_CLASE,
      valores: [
        id,
        academiaId,
        alumnoId,
        entrenadorId,
        fecha,
        horaInicio,
        duracionMinutos,
        precio,
        inicial,
        adminId,
        creadaEn.toISOString(),
        autorizada ? adminId : null,
        autorizada ? autorizadaEn.toISOString() : null,
        cancelada ? adminId : null,
        cancelada ? autorizadaEn.toISOString() : null,
        cancelada ? motivo : null,
        claveIdempotencia,
        creadaEn.toISOString(),
      ],
    },
  ];
  let pagoId: string | null = null;
  if (estado === 'PAGADA' || estado === 'REALIZADA') {
    const abiertas = (await leerCajas(academiaId)).filter((c) => c.estado === 'ABIERTA');
    // Con varias cajas abiertas (una por persona, 030), la de la secretaria de la academia si la hay.
    const caja =
      abiertas.find((c) => c.abierta_por === esc.e.secretariaA.id || c.abierta_por === esc.e.secretariaB.id) ??
      abiertas[0];
    if (caja === undefined) throw new Error('Para sembrar una clase pagada la academia necesita una caja abierta.');
    const instante = enLima(HOY_016, '09:30');
    const confirmacion = await pasosDeConfirmacion(esc, { id, academiaId, alumnoId, precio }, caja.id, {
      metodo: opciones.metodo ?? 'EFECTIVO',
      instante,
    });
    pagoId = confirmacion.pagoId;
    pasos.push(...confirmacion.pasos, {
      sql: `UPDATE clases_particulares SET estado = 'PAGADA'::estado_clase_particular, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [academiaId, id, instante.toISOString()],
    });
    if (estado === 'REALIZADA') {
      pasos.push(...(await pasosDeAsistenciaDeRealizada({ id, academiaId, alumnoId, fecha, horaInicio }, adminId)), {
        sql: `UPDATE clases_particulares SET estado = 'REALIZADA'::estado_clase_particular, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid`,
        valores: [academiaId, id, instante.toISOString()],
      });
    }
  }
  await ejecutarTransaccion('propietario', { academiaId }, pasos);
  return {
    id,
    academiaId,
    alumnoId,
    entrenadorId,
    fecha,
    horaInicio,
    duracionMinutos,
    precio,
    estado,
    claveIdempotencia,
    creadaEn,
    pagoId,
  };
}

/**
 * Siembra, como dueño y en una sola sentencia, `cantidad` clases de A (`CREADA` o `AUTORIZADA`) de una misma persona y del entrenador de A, una por día desde el 1/1/2027 a las
 * 10:00 (60 minutos, S/ 50). Sirven para probar los topes de las listas sin sembrar una por una. Devuelve los ids en el orden de la fecha.
 */
export async function sembrarClasesEnMasa(
  esc: Pick<Escenario016, 'e'>,
  cantidad: number,
  estado: 'CREADA' | 'AUTORIZADA' = 'AUTORIZADA',
): Promise<string[]> {
  const { e } = esc;
  const alumnoId = (await sembrarPersona(e.A.id, { nombres: 'Persona', apellidos: 'De la masa' })).id;
  const { rows } = await ejecutarComo(
    'propietario',
    `INSERT INTO clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en,
                                      autorizada_por, autorizada_en, clave_idempotencia, actualizado_en)
     SELECT gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, DATE '2027-01-01' + n + (extract(isodow FROM DATE '2027-01-01' + n) = 7)::int,
            CASE WHEN extract(isodow FROM DATE '2027-01-01' + n) = 7 THEN TIME '09:00' ELSE TIME '10:00' END, 60, 50, $5::estado_clase_particular, $4::uuid,
            TIMESTAMPTZ '2026-11-10 10:00:00-05',
            CASE WHEN $5 = 'AUTORIZADA' THEN $4::uuid END, CASE WHEN $5 = 'AUTORIZADA' THEN TIMESTAMPTZ '2026-11-10 11:00:00-05' END,
            gen_random_uuid(), TIMESTAMPTZ '2026-11-10 10:00:00-05'
       FROM generate_series(0, $6::int - 1) AS n
     RETURNING id, fecha, hora_inicio::text AS hora`,
    [e.A.id, alumnoId, e.entrenadorA.id, e.adminA.id, estado, cantidad],
    { academiaId: e.A.id },
  );
  return (rows as { id: string; fecha: Date; hora: string }[])
    .sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.hora.localeCompare(b.hora))
    .map((fila) => fila.id);
}

async function siguienteTicket(academiaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT (coalesce(max(numero_ticket), 0) + 1)::int AS n FROM pagos WHERE academia_id = $1::uuid',
    [academiaId],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

async function siguienteNumeroDeMovimiento(academiaId: string, cajaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT (coalesce(max(numero), 0) + 1)::int AS n FROM movimientos_caja WHERE academia_id = $1::uuid AND caja_id = $2::uuid',
    [academiaId, cajaId],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

export interface FilaClase {
  id: string;
  academia_id: string;
  alumno_id: string;
  entrenador_id: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
  /** `HH:MM`. */
  hora_inicio: string;
  duracion_minutos: number;
  precio: string;
  estado: EstadoClase;
  creado_por: string;
  creado_en: Date;
  autorizada_por: string | null;
  autorizada_en: Date | null;
  cancelada_por: string | null;
  cancelada_en: Date | null;
  motivo_cancelacion: string | null;
  clave_idempotencia: string;
  actualizado_en: Date;
}

const COLUMNAS_CLASE = `id, academia_id, alumno_id, entrenador_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora_inicio, 'HH24:MI') AS hora_inicio,
  duracion_minutos::int AS duracion_minutos, precio::text AS precio, estado::text AS estado, creado_por, creado_en, autorizada_por, autorizada_en, cancelada_por,
  cancelada_en, motivo_cancelacion, clave_idempotencia, actualizado_en`;

/** Todas las clases particulares de una academia, de la más antigua a la más nueva. */
export async function leerClases(academiaId: string): Promise<FilaClase[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_CLASE} FROM clases_particulares WHERE academia_id = $1::uuid ORDER BY creado_en, fecha, hora_inicio, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaClase[];
}

export async function leerClasePorId(academiaId: string, id: string): Promise<FilaClase> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_CLASE} FROM clases_particulares WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id],
    { academiaId },
  );
  expect(rows, `la clase ${id} existe`).toHaveLength(1);
  return rows[0] as FilaClase;
}

/** Cambia columnas de una clase como dueño (los valores van tal cual al `SET`); sirve para armar casos que la API no produce. */
export async function cambiarClase(academiaId: string, id: string, cambios: Libre): Promise<void> {
  const columnas = Object.keys(cambios);
  const asignaciones = columnas.map((columna, i) => `${columna} = $${i + 3}`);
  await ejecutarComo(
    'propietario',
    `UPDATE clases_particulares SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id, ...columnas.map((columna) => cambios[columna])],
    { academiaId },
  );
}

/** Cambia el estado del entrenador (por ejemplo `INACTIVO`) como dueño. */
export async function fijarEstadoDeUsuario(
  academiaId: string,
  id: string,
  estado: 'ACTIVO' | 'INACTIVO',
): Promise<void> {
  await ejecutarComo(
    'propietario',
    `UPDATE usuarios SET estado = $3::estado_usuario, version_token = version_token + 1 WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id, estado],
    { academiaId },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Pagos de una clase
// ---------------------------------------------------------------------------------------------------------------------

const TIPO_DE_COLUMNA_DE_PAGO: Readonly<Record<string, string>> = {
  id: 'uuid',
  academia_id: 'uuid',
  alumno_id: 'uuid',
  matricula_id: 'uuid',
  clase_particular_id: 'uuid',
  concepto: 'concepto_movimiento_caja',
  metodo: 'metodo_pago',
  estado: 'estado_pago',
  monto: 'numeric',
  numero_operacion: 'text',
  numero_operacion_normalizado: 'text',
  fecha_operacion: 'date',
  comprobante_clave: 'text',
  ip_origen: 'inet',
  registrado_por: 'uuid',
  verificado_por: 'uuid',
  registrado_en: 'timestamptz',
  verificado_en: 'timestamptz',
  motivo_rechazo: 'text',
  numero_ticket: 'integer',
  clave_idempotencia: 'uuid',
  creado_en: 'timestamptz',
  actualizado_en: 'timestamptz',
};

/** El `INSERT` de una fila de `pagos` con las columnas de la 007 y la `clase_particular_id` de la 016 (cualquier valor, también inválido). */
export function sqlInsertarPagoDeClase(academiaId: string, columnas: Libre): { sql: string; valores: unknown[] } {
  const todas: Libre = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => {
    const tipo = TIPO_DE_COLUMNA_DE_PAGO[nombre];
    if (tipo === undefined) throw new Error(`Columna desconocida en la utilidad de pruebas de la 016: ${nombre}`);
    return `$${i + 1}::${tipo}`;
  });
  return {
    sql: `INSERT INTO pagos (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    valores: Object.values(todas),
  };
}

export interface PagoDeClaseSembrado {
  id: string;
  numeroOperacion: string | null;
}

export interface OpcionesDePagoDeClase {
  estado?: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO';
  metodo?: MetodoDePago;
  /** Por defecto, el precio de la clase con dos decimales. */
  monto?: string;
  numeroTicket?: number;
  numeroOperacion?: string;
  registradoEn?: Date;
  motivoRechazo?: string;
  claveIdempotencia?: string;
  /** Cambios o columnas extra sobre la fila (también inválidos). */
  sobre?: Libre;
}

/** El normalizado de un número de operación sembrado (criterio 38 de la 007): sin separadores (espacios, guiones, puntos, barras), en mayúsculas y sin ceros a la izquierda; «000» queda «0». */
function normalizadoDeSembrador(escrito: string): string {
  const limpio = escrito
    .replace(/[\s\-./_]/g, '')
    .toUpperCase()
    .replace(/^0+/, '');
  return limpio === '' ? '0' : limpio;
}

/**
 * Una fila de `pagos` de una clase particular, lista para insertar: por defecto, un Yape `PENDIENTE_VERIFICACION` por el precio de la clase, con su número de operación y su
 * comprobante inventados y `registrado_por` la secretaria de la academia. `CONFIRMADO` lleva `verificado_por` y su ticket; `RECHAZADO`, su motivo.
 */
export function filaDePagoDeClase(
  esc: Pick<Escenario016, 'e'>,
  clase: Pick<ClaseSembrada, 'id' | 'academiaId' | 'alumnoId' | 'precio'>,
  opciones: OpcionesDePagoDeClase = {},
): Libre {
  const { e } = esc;
  const secretariaId = clase.academiaId === e.A.id ? e.secretariaA.id : e.secretariaB.id;
  const estado = opciones.estado ?? 'PENDIENTE_VERIFICACION';
  const registradoEn = opciones.registradoEn ?? enLima(HOY_016, '09:40');
  return filaPagoValida(
    clase.academiaId,
    { alumnoId: clase.alumnoId, matriculaId: '', usuarioId: secretariaId },
    {
      metodo: opciones.metodo ?? 'YAPE',
      estado,
      monto: opciones.monto ?? `${clase.precio}.00`,
      numeroTicket: opciones.numeroTicket,
    },
    {
      id: randomUUID(),
      matricula_id: null,
      clase_particular_id: clase.id,
      concepto: 'CLASE_PARTICULAR',
      registrado_por: secretariaId,
      registrado_en: registradoEn,
      creado_en: registradoEn,
      actualizado_en: registradoEn,
      ...(estado === 'CONFIRMADO' ? { verificado_en: registradoEn } : {}),
      ...(estado === 'RECHAZADO'
        ? {
            verificado_en: masMinutos(registradoEn, 5),
            motivo_rechazo: opciones.motivoRechazo ?? 'La imagen no se lee',
          }
        : {}),
      ...(opciones.numeroOperacion === undefined
        ? {}
        : {
            numero_operacion: opciones.numeroOperacion,
            numero_operacion_normalizado: normalizadoDeSembrador(opciones.numeroOperacion),
          }),
      ...(opciones.claveIdempotencia === undefined ? {} : { clave_idempotencia: opciones.claveIdempotencia }),
      ...opciones.sobre,
    },
  );
}

/**
 * Las sentencias (en orden) que confirman un pago de una clase: el pago `CONFIRMADO` y su ingreso en la caja `cajaId` con el siguiente número de la caja. No cambian la clase
 * (la prueba agrega su `UPDATE` a `PAGADA` en la misma transacción). El ticket es el siguiente de la academia.
 */
/** Quién abrió la caja `cajaId` (o `porOmision` si no se encuentra): el que registra sus movimientos. */
async function quienAbrioLaCaja(academiaId: string, cajaId: string, porOmision: string): Promise<string> {
  return (await leerCajas(academiaId)).find((c) => c.id === cajaId)?.abierta_por ?? porOmision;
}

export async function pasosDeConfirmacion(
  esc: Pick<Escenario016, 'e'>,
  clase: Pick<ClaseSembrada, 'id' | 'academiaId' | 'alumnoId' | 'precio'>,
  cajaId: string,
  opciones: { metodo?: MetodoDePago; instante?: Date; monto?: string } = {},
): Promise<{ pasos: Paso[]; pagoId: string }> {
  const { e } = esc;
  // El movimiento lo registra quien abrió la caja (la base lo exige, 030): por omisión la secretaria de la academia.
  const secretariaId = await quienAbrioLaCaja(
    clase.academiaId,
    cajaId,
    clase.academiaId === e.A.id ? e.secretariaA.id : e.secretariaB.id,
  );
  const metodo = opciones.metodo ?? 'EFECTIVO';
  const instante = opciones.instante ?? enLima(HOY_016, '09:30');
  const monto = opciones.monto ?? `${clase.precio}.00`;
  const pago = filaDePagoDeClase(esc, clase, {
    estado: 'CONFIRMADO',
    metodo,
    monto,
    numeroTicket: await siguienteTicket(clase.academiaId),
    registradoEn: instante,
  });
  const numero = await siguienteNumeroDeMovimiento(clase.academiaId, cajaId);
  const movimiento = filaIngresoValida(cajaId, secretariaId, clase.alumnoId, numero, {
    pago_id: pago['id'],
    metodo,
    monto,
    concepto: 'CLASE_PARTICULAR',
    registrado_en: instante,
  });
  return {
    pagoId: pago['id'] as string,
    pasos: [
      sqlInsertarPagoDeClase(clase.academiaId, pago),
      sqlDeInsercionCaja('movimientos_caja', clase.academiaId, movimiento),
    ],
  };
}

/**
 * Las sentencias (en orden) que aprueban un pago pendiente de una clase: el `UPDATE` del pago a `CONFIRMADO` (con quién, cuándo y el siguiente ticket de la academia) y su ingreso
 * en la caja `cajaId`. No cambian la clase (la prueba agrega su `UPDATE` a `PAGADA` en la misma transacción).
 */
export async function pasosDeAprobacion(
  esc: Pick<Escenario016, 'e'>,
  clase: Pick<ClaseSembrada, 'id' | 'academiaId' | 'alumnoId' | 'precio'>,
  pagoId: string,
  cajaId: string,
  opciones: { metodo?: MetodoDePago; instante?: Date } = {},
): Promise<Paso[]> {
  const { e } = esc;
  // El movimiento lo registra quien abrió la caja (la base lo exige, 030): por omisión la secretaria de la academia.
  const secretariaId = await quienAbrioLaCaja(
    clase.academiaId,
    cajaId,
    clase.academiaId === e.A.id ? e.secretariaA.id : e.secretariaB.id,
  );
  const instante = opciones.instante ?? enLima(HOY_016, '09:50');
  const numero = await siguienteNumeroDeMovimiento(clase.academiaId, cajaId);
  const movimiento = filaIngresoValida(cajaId, secretariaId, clase.alumnoId, numero, {
    pago_id: pagoId,
    metodo: opciones.metodo ?? 'YAPE',
    monto: `${clase.precio}.00`,
    concepto: 'CLASE_PARTICULAR',
    registrado_en: instante,
  });
  return [
    {
      sql: `UPDATE pagos SET estado = 'CONFIRMADO'::estado_pago, verificado_por = $3::uuid, verificado_en = $4::timestamptz,
                   numero_ticket = (SELECT coalesce(max(numero_ticket), 0) + 1 FROM pagos WHERE academia_id = $1::uuid), actualizado_en = $4::timestamptz
             WHERE academia_id = $1::uuid AND id = $2::uuid`,
      valores: [clase.academiaId, pagoId, secretariaId, instante.toISOString()],
    },
    sqlDeInsercionCaja('movimientos_caja', clase.academiaId, movimiento),
  ];
}

/**
 * Siembra, como dueño, un pago de una clase `AUTORIZADA`: `PENDIENTE_VERIFICACION` (un Yape por defecto, con su número de operación y su comprobante) o `RECHAZADO` (con su
 * motivo). Un pago `CONFIRMADO` necesita su ingreso: se siembra con `sembrarClase({ estado: 'PAGADA' })`.
 */
export async function sembrarPagoDeClase(
  esc: Pick<Escenario016, 'e'>,
  clase: Pick<ClaseSembrada, 'id' | 'academiaId' | 'alumnoId' | 'precio'>,
  opciones: Omit<OpcionesDePagoDeClase, 'estado'> & { estado?: 'PENDIENTE_VERIFICACION' | 'RECHAZADO' } = {},
): Promise<PagoDeClaseSembrado> {
  const fila = filaDePagoDeClase(esc, clase, opciones);
  const { sql, valores } = sqlInsertarPagoDeClase(clase.academiaId, fila);
  await ejecutarTransaccion('propietario', { academiaId: clase.academiaId }, [{ sql, valores }]);
  return { id: fila['id'] as string, numeroOperacion: (fila['numero_operacion'] as string | null) ?? null };
}

export interface FilaPagoDeClase {
  id: string;
  alumno_id: string;
  matricula_id: string | null;
  clase_particular_id: string | null;
  concepto: string;
  metodo: string;
  estado: string;
  monto: string;
  numero_operacion: string | null;
  numero_operacion_normalizado: string | null;
  fecha_operacion: string | null;
  comprobante_clave: string | null;
  registrado_por: string | null;
  verificado_por: string | null;
  registrado_en: Date;
  verificado_en: Date | null;
  motivo_rechazo: string | null;
  numero_ticket: number | null;
  clave_idempotencia: string;
}

const COLUMNAS_PAGO = `id, alumno_id, matricula_id, clase_particular_id, concepto::text AS concepto, metodo::text AS metodo, estado::text AS estado, monto::text AS monto,
  numero_operacion, numero_operacion_normalizado, fecha_operacion::text AS fecha_operacion, comprobante_clave, registrado_por, verificado_por, registrado_en, verificado_en,
  motivo_rechazo, numero_ticket, clave_idempotencia`;

/** Todos los pagos de la academia que son de una clase particular, del más antiguo al más nuevo. */
export async function leerPagosDeClases(academiaId: string): Promise<FilaPagoDeClase[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_PAGO} FROM pagos WHERE academia_id = $1::uuid AND clase_particular_id IS NOT NULL ORDER BY registrado_en, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaPagoDeClase[];
}

export async function leerPagosDeClase(academiaId: string, claseId: string): Promise<FilaPagoDeClase[]> {
  return (await leerPagosDeClases(academiaId)).filter((pago) => pago.clase_particular_id === claseId);
}

/** El pago de una clase por su id. */
export async function leerPagoDeClase(academiaId: string, pagoId: string): Promise<FilaPagoDeClase> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_PAGO} FROM pagos WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, pagoId],
    { academiaId },
  );
  expect(rows, `el pago ${pagoId} existe`).toHaveLength(1);
  return rows[0] as FilaPagoDeClase;
}

export interface FilaMovimientoDePago {
  id: string;
  caja_id: string;
  numero: number;
  tipo: string;
  concepto: string;
  metodo: string;
  monto: string;
  alumno_id: string | null;
  pago_id: string | null;
  registrado_por: string;
}

/** Los movimientos de caja de la academia que son ingresos de un pago de clase particular. */
export async function leerIngresosDeClases(academiaId: string): Promise<FilaMovimientoDePago[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT m.id, m.caja_id, m.numero::int AS numero, m.tipo::text AS tipo, m.concepto::text AS concepto, m.metodo::text AS metodo, m.monto::text AS monto, m.alumno_id,
            m.pago_id, m.registrado_por
       FROM movimientos_caja m JOIN pagos p ON p.academia_id = m.academia_id AND p.id = m.pago_id
      WHERE m.academia_id = $1::uuid AND p.clase_particular_id IS NOT NULL ORDER BY m.caja_id, m.numero, m.id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaMovimientoDePago[];
}

/**
 * La invariante de la 016 (criterios 3 y 26): una clase `PAGADA` o `REALIZADA` tiene exactamente un pago `CONFIRMADO`; ninguna otra tiene uno; una `CREADA` o `CANCELADA` no
 * tiene un pago abierto; nunca hay más de un pago abierto por clase; y cada pago confirmado tiene su ingreso de caja.
 */
export async function comprobarInvariantesDeClases(academiaId: string): Promise<void> {
  const clases = await leerClases(academiaId);
  const pagos = await leerPagosDeClases(academiaId);
  const ingresos = await leerIngresosDeClases(academiaId);
  for (const clase of clases) {
    const suyos = pagos.filter((pago) => pago.clase_particular_id === clase.id);
    const confirmados = suyos.filter((pago) => pago.estado === 'CONFIRMADO');
    const abiertos = suyos.filter((pago) => pago.estado !== 'RECHAZADO');
    expect(
      abiertos.length,
      `la clase ${clase.id} (${clase.estado}) tiene a lo sumo un pago abierto`,
    ).toBeLessThanOrEqual(1);
    if (clase.estado === 'PAGADA' || clase.estado === 'REALIZADA') {
      expect(confirmados, `la clase ${clase.estado} ${clase.id} tiene exactamente un pago confirmado`).toHaveLength(1);
    } else {
      expect(confirmados, `la clase ${clase.estado} ${clase.id} no tiene pago confirmado`).toHaveLength(0);
    }
    if (clase.estado === 'CREADA' || clase.estado === 'CANCELADA') {
      expect(abiertos, `la clase ${clase.estado} ${clase.id} no tiene pago abierto`).toHaveLength(0);
    }
  }
  for (const pago of pagos.filter((p) => p.estado === 'CONFIRMADO')) {
    expect(
      ingresos.filter((movimiento) => movimiento.pago_id === pago.id),
      `el pago confirmado ${pago.id} tiene su ingreso en la caja`,
    ).toHaveLength(1);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos y peticiones
// ---------------------------------------------------------------------------------------------------------------------

/** Quita las claves con valor `undefined` (así una prueba quita un campo con `{ campo: undefined }`). */
export function sinIndefinidos(cuerpo: Objeto): Objeto {
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** Un cuerpo válido de `crearClaseParticularSchema`: el martes 15/12/2026 a las 10:00, 60 minutos, S/ 50, sin autorizar y con una clave nueva. */
export function cuerpoAlta(alumnoId: string, entrenadorId: string, sobre: Objeto = {}): Objeto {
  return sinIndefinidos({
    claveIdempotencia: randomUUID(),
    alumnoId,
    entrenadorId,
    fecha: FECHA_CLASE,
    horaInicio: HORA_CLASE,
    duracionMinutos: 60,
    precio: '50',
    ...sobre,
  });
}

/** Un cuerpo válido de `reprogramarClaseParticularSchema`: la misma fecha una hora más tarde, con motivo. */
export function cuerpoReprogramacion(entrenadorId: string, sobre: Objeto = {}): Objeto {
  return sinIndefinidos({
    fecha: FECHA_CLASE,
    horaInicio: '11:30',
    duracionMinutos: 60,
    entrenadorId,
    motivo: 'La persona pidió otro horario',
    ...sobre,
  });
}

export const cuerpoCancelacion = (sobre: Objeto = {}): Objeto => ({ motivo: 'La persona no puede asistir', ...sobre });

type Cliente = Pick<AppCarnet, 'http'>;

export const crearClaseApi = (ctx: Cliente, cookie: string | undefined, cuerpo: unknown): Promise<RespuestaApi> =>
  ctx.http.post(RUTA_CLASES, cuerpo, { cookie });

export const editarClaseApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown,
): Promise<RespuestaApi> => ctx.http.enviar('PATCH', rutaClase(id), { cookie, cuerpo });

export const autorizarClaseApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown = {},
): Promise<RespuestaApi> => ctx.http.post(rutaAutorizacion(id), cuerpo, { cookie });

export const reprogramarClaseApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown,
): Promise<RespuestaApi> => ctx.http.post(rutaReprogramacion(id), cuerpo, { cookie });

export const cancelarClaseApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown,
): Promise<RespuestaApi> => ctx.http.post(rutaCancelacion(id), cuerpo, { cookie });

export const listarClasesApi = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_CLASES}${consulta}`, { cookie });

export const porCobrarApi = (ctx: Cliente, cookie: string | undefined): Promise<RespuestaApi> =>
  ctx.http.get(RUTA_POR_COBRAR, { cookie });

export const buscarPersonasApi = (ctx: Cliente, cookie: string | undefined, texto: unknown): Promise<RespuestaApi> =>
  ctx.http.post(RUTA_PERSONAS, { texto }, { cookie });

/** Un cuerpo válido de `cobrarEnEfectivoSchema` con una clave nueva. */
export const cuerpoCobroDeClase = (montoMostrado: string, sobre: Objeto = {}): Objeto =>
  sinIndefinidos({ claveIdempotencia: randomUUID(), montoMostrado, ...sobre });

export const cobrarEnEfectivoApi = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown,
): Promise<RespuestaApi> => ctx.http.post(rutaPagoEfectivoDeClase(id), cuerpo, { cookie });

export const aprobarPagoApi = (ctx: Cliente, cookie: string | undefined, pagoId: string): Promise<RespuestaApi> =>
  ctx.http.post(rutaAprobacion(pagoId), {}, { cookie });

export const rechazarPagoApi = (
  ctx: Cliente,
  cookie: string | undefined,
  pagoId: string,
  motivo = 'La imagen no se lee',
): Promise<RespuestaApi> => ctx.http.post(rutaRechazo(pagoId), { motivo }, { cookie });

export const bandejaApi = (ctx: Cliente, cookie: string | undefined): Promise<RespuestaApi> =>
  ctx.http.get(RUTA_PENDIENTES, { cookie });

/** Los datos de `X-Pago-Datos` de una clase de S/ 50: un Yape de hoy con una clave nueva y un número que no se repite (`sobre` los cambia; `undefined` quita el campo). */
export const datosDeComprobanteDeClase = (sobre: Objeto = {}): Objeto =>
  datosDeComprobante({ monto: '50.00', fechaOperacion: HOY_016, ...sobre });

export interface OpcionesDelComprobanteDeClase extends Omit<OpcionesSubida, 'token'> {
  /** La cookie de la sesión (sin ella, la petición va sin sesión). */
  cookie?: string;
  /** Los datos de `X-Pago-Datos`: un objeto (se manda como JSON ASCII), un texto tal cual, una lista (la cabecera repetida) o `null` para no mandar la cabecera. Por omisión, datos válidos. */
  datos?: Objeto | string | readonly string[] | null;
}

/**
 * `PUT /api/clases-particulares/{id}/comprobante` crudo (la imagen como cuerpo binario y los datos en `X-Pago-Datos`). Sin `cuerpo`, un PNG válido de 100 × 100 y, sin `tipo`,
 * `image/png`. Devuelve la respuesta en cuanto llega, aunque la API no lea el cuerpo (401, 403 y 413 no lo leen).
 */
export function subirComprobanteDeClase(
  ctx: Pick<AppCarnet, 'app'>,
  claseId: string,
  opciones: OpcionesDelComprobanteDeClase = {},
): Promise<RespuestaApi> {
  const { cookie, datos, headers, cuerpo, ruta, ...resto } = opciones;
  const todas: Record<string, string> = { ...headers };
  if (cookie) todas['cookie'] = cookie;
  if (datos !== null) {
    const valor = datos === undefined ? datosDeComprobanteDeClase() : datos;
    // Una lista manda la cabecera repetida (Node la escribe en dos líneas); `subirFoto` solo declara cadenas.
    todas['x-pago-datos'] = (
      typeof valor === 'string' || Array.isArray(valor) ? valor : jsonAsciiDeClase(valor)
    ) as string;
  }
  return subirFoto(ctx, 'sin-uso', {
    ...resto,
    cuerpo: cuerpo ?? png(100, 100),
    ruta: ruta ?? rutaComprobanteDeClase(claseId),
    headers: todas,
  });
}

/** `JSON.stringify` con todo lo que no es ASCII escapado como `\uXXXX` (una cabecera HTTP solo lleva ASCII). */
function jsonAsciiDeClase(valor: unknown): string {
  return JSON.stringify(valor).replaceAll(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Todas las tablas del negocio de A y de B y los archivos del almacén, como un texto: lo que un rechazo no puede cambiar. */
export async function instantaneaCompleta(
  ctx: Pick<AppCarnet, 'raiz'>,
  esc: Pick<EscenarioDelCarnet, 'e'>,
): Promise<string> {
  return JSON.stringify({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosBajo(ctx.raiz),
  });
}

/**
 * Lo mismo que `instantaneaCompleta`, sin la fila del usuario `actorId` (la que la propia prueba cambia a propósito al desactivarlo o subir su versión de token): lo que un
 * rechazo no puede cambiar.
 */
export async function instantaneaSinActor(
  ctx: Pick<AppCarnet, 'raiz'>,
  esc: Pick<EscenarioDelCarnet, 'e'>,
  actorId: string,
): Promise<string> {
  const tablas = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  tablas['usuarios'] = (tablas['usuarios'] ?? []).filter(
    (fila) => (JSON.parse(fila) as { id?: string }).id !== actorId,
  );
  return JSON.stringify({ tablas, archivos: archivosBajo(ctx.raiz) });
}

/** Todas las tablas del negocio de una academia (y las que no tienen `academia_id`), como un texto: lo que una operación de otra academia no puede cambiar. */
export async function instantaneaDeLaAcademia(academiaId: string): Promise<string> {
  return JSON.stringify(await instantaneaDeTodasLasTablas([{ id: academiaId }]));
}

// ---------------------------------------------------------------------------------------------------------------------
// Respuestas
// ---------------------------------------------------------------------------------------------------------------------

export interface ClaseApi {
  id: string;
  alumno: { id: string; nombres: string; apellidos: string; estado: string };
  entrenador: { id: string; nombres: string; apellidos: string };
  fecha: string;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  precio: string;
  estado: EstadoClase;
  ultimoPago: {
    id: string;
    estado: string;
    metodo: string;
    monto: string;
    numeroTicket: number | null;
    motivoRechazo: string | null;
  } | null;
  creadaEn: string;
  autorizadaEn: string | null;
  cancelacion: { en: string; motivo: string } | null;
}

/** Las claves de `claseParticularSchema`, ordenadas. */
export const CLAVES_DE_LA_CLASE = [
  'alumno',
  'autorizadaEn',
  'cancelacion',
  'creadaEn',
  'duracionMinutos',
  'entrenador',
  'estado',
  'fecha',
  'horaFin',
  'horaInicio',
  'id',
  'precio',
  'ultimoPago',
];

/** La `claseParticular` de una respuesta `{ claseParticular }` o `{ pago, claseParticular }` (falla con el cuerpo recibido si no viene). */
export function claseDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): ClaseApi {
  const clase = respuesta.body?.['claseParticular'];
  expect(
    clase,
    `la respuesta (HTTP ${respuesta.status}) no trae "claseParticular": ${respuesta.texto.slice(0, 400)}`,
  ).toBeTruthy();
  return clase as ClaseApi;
}

export interface PagoApi {
  id: string;
  estado: string;
  metodo: string;
  concepto: string;
  monto: string;
  registradoEn: string;
  verificadoEn: string | null;
  numeroOperacion: string | null;
  fechaOperacion: string | null;
  motivoRechazo: string | null;
  numeroTicket: number | null;
}

/** El `pago` de una respuesta `{ pago, … }` (falla con el cuerpo recibido si no viene). */
export function pagoDeRespuesta(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): PagoApi {
  const pago = respuesta.body?.['pago'];
  expect(pago, `la respuesta (HTTP ${respuesta.status}) no trae "pago": ${respuesta.texto.slice(0, 400)}`).toBeTruthy();
  return pago as PagoApi;
}

/** Las claves de `pagoSchema`, ordenadas. */
export const CLAVES_DEL_PAGO = [
  'concepto',
  'estado',
  'fechaOperacion',
  'id',
  'metodo',
  'monto',
  'motivoRechazo',
  'numeroOperacion',
  'numeroTicket',
  'registradoEn',
  'verificadoEn',
];

export function codigoDe(respuesta: Pick<RespuestaApi, 'body'>): string | undefined {
  const codigo = respuesta.body?.['codigo'];
  return typeof codigo === 'string' ? codigo : undefined;
}

export function detallesDe(respuesta: Pick<RespuestaApi, 'body'>): Objeto {
  const detalles = respuesta.body?.['detalles'];
  return detalles !== null && typeof detalles === 'object' ? (detalles as Objeto) : {};
}

/** `[estado HTTP, código]`, para comparar con `toEqual([409, 'CLASE_PARTICULAR_NO_EDITABLE'])`. */
export const resumen = (respuesta: Pick<RespuestaApi, 'status' | 'body'>): [number, string | undefined] => [
  respuesta.status,
  codigoDe(respuesta),
];

/** Los campos de `detalles.errores` de una respuesta 400. */
export function camposConError(respuesta: Pick<RespuestaApi, 'body'>): string[] {
  const errores = detallesDe(respuesta)['errores'];
  return Array.isArray(errores) ? errores.map((error) => String((error as { campo?: unknown }).campo)) : [];
}

/** Ninguna respuesta es un error del servidor (5xx) ni menciona un interbloqueo (`40P01`, `deadlock`). */
export function sinErroresDelServidor(respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[]): void {
  for (const respuesta of respuestas) {
    expect(respuesta.status, `HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 300)}`).toBeLessThan(500);
    expect(respuesta.texto).not.toMatch(/40P01|deadlock|interbloqueo/i);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Retenciones para las carreras deterministas (se usan con `conRetencion` de `inscripciones.ts`)
// ---------------------------------------------------------------------------------------------------------------------

/** Retiene con `SELECT … FOR UPDATE` la fila de la clase: quien la pida bloqueada (cobro, comprobante, cancelación, reprogramación, aprobación…) queda esperando. */
export function retenerClase(academiaId: string, claseId: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar(
      'SELECT id FROM clases_particulares WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE',
      [academiaId, claseId],
    );
  };
}

/** Retiene con `SELECT … FOR UPDATE` los pagos de la clase (en el orden de `id`). */
export function retenerPagosDeClase(academiaId: string, claseId: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar(
      'SELECT id FROM pagos WHERE academia_id = $1::uuid AND clase_particular_id = $2::uuid ORDER BY id FOR UPDATE',
      [academiaId, claseId],
    );
  };
}

/** Retiene con `SELECT … FOR UPDATE` la fila de un usuario (el entrenador de un alta o de una reprogramación, o quien la desactiva): quien la pida bloqueada queda esperando. */
export function retenerUsuario(academiaId: string, usuarioId: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar('SELECT id FROM usuarios WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
      academiaId,
      usuarioId,
    ]);
  };
}

/** Retiene con `SELECT … FOR UPDATE` la fila del alumno. */
export function retenerPersona(academiaId: string, alumnoId: string) {
  return async (retenedor: Retenedor): Promise<void> => {
    await retenedor.consultar('SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
      academiaId,
      alumnoId,
    ]);
  };
}

/**
 * Envía las operaciones a la vez mientras la prueba retiene `retener`: espera (con `pg_blocking_pids`) a que todas queden esperando, suelta con `COMMIT` y devuelve las
 * respuestas en el orden de `enviar` (cada una se envía cuando la anterior ya quedó esperando). Sin 5xx ni interbloqueo en ninguna.
 */
export async function cruce(
  academiaId: string,
  retener: (retenedor: Retenedor) => Promise<void>,
  enviar: readonly (() => Promise<RespuestaApi>)[],
): Promise<RespuestaApi[]> {
  const { resultados, todasEsperaron } = await conRetencion({
    academiaId,
    retener,
    enviar,
    enOrden: true,
    liberar: 'COMMIT',
  });
  expect(todasEsperaron, 'las operaciones debían quedar esperando lo que retuvo la prueba').toBe(true);
  sinErroresDelServidor(resultados);
  return resultados;
}

/** Una solicitud de A sembrada para el mismo alumno que otra clase: se usa para cruzar el cobro de una particular con el de una solicitud de la misma persona. */
export type SolicitudDeLaPersona = Pick<SolicitudSembrada, 'solicitudId' | 'alumnoId' | 'matriculaId'>;
