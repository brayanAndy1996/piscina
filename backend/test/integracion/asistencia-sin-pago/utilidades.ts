// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { mesMas, sembrarCobro, sembrarPagoPendiente, textoDeMes } from '../../utilidades/cobros';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type EscenarioDeAsistencia,
  marcar,
  resultadoDe,
  type ResultadoApi,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, fijarQr, type RespuestaCarnet } from '../../utilidades/escenario-carnet';
import { crearAlumnoSolo, type Objeto } from '../../utilidades/inscripciones';
import { dniInventado, rutasRegistradas } from '../../utilidades/usuarios';
import { darCuenta } from '../cuenta-pago/utilidades-a';
import { ir } from '../cuenta-pago/utilidades-b';

/**
 * Utilidades de las pruebas protegidas de la 043b (asistencia sin pago, criterios 22 a 37). Solo SQL, HTTP y contratos públicos.
 *
 * FECHAS. El alumno de casi todas las pruebas tiene ENERO de 2027 pagado y asiste (sin pagar) en FEBRERO de 2027, como en el criterio 25: su horario es
 * lunes, miércoles y viernes a las 18:00 (plan de S/ 120.00 y 12 clases). El 01/02/2027 es lunes, el 27/02 sábado, el 28/02 domingo y el 01/03 lunes.
 * El cupo de la piscina a las 18:00 es 20.
 */

export const ENERO = '2027-01';
export const FEBRERO = '2027-02';
export const MARZO = '2027-03';
export const LUN_1 = '2027-02-01';
export const MAR_2 = '2027-02-02';
export const MIE_3 = '2027-02-03';
export const VIE_5 = '2027-02-05';
export const LUN_8 = '2027-02-08';
export const MIE_10 = '2027-02-10';
export const VIE_12 = '2027-02-12';
export const LUN_15 = '2027-02-15';
export const MAR_16 = '2027-02-16';
export const MIE_17 = '2027-02-17';
export const VIE_19 = '2027-02-19';
export const SAB_20 = '2027-02-20';
export const LUN_22 = '2027-02-22';
export const VIE_26 = '2027-02-26';
export const SAB_27 = '2027-02-27';
export const DOM_28 = '2027-02-28';
export const LUN_1_MAR = '2027-03-01';

export const RUTA_SIN_PAGO = '/api/asistencias/sin-pago';
export const rutaPermiso = (alumnoId: string): string => `/api/alumnos/${alumnoId}/permiso-sin-pago`;
export const rutaAviso = (alumnoId: string): string => `/api/alumnos/${alumnoId}/asistencias-sin-pago/aviso`;

const RUTAS_DE_LA_043B: readonly RegExp[] = [
  /^PUT \/api\/alumnos\/:\w+\/permiso-sin-pago$/,
  /^DELETE \/api\/alumnos\/:\w+\/permiso-sin-pago$/,
  /^GET \/api\/asistencias\/sin-pago$/,
  /^POST \/api\/alumnos\/:\w+\/asistencias-sin-pago\/aviso$/,
];

/** Falla con un mensaje claro si las rutas de la 043b no existen: así ningún 401 o 404 pasa por casualidad con una ruta inexistente. */
export function exigirRutasDe043b(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of RUTAS_DE_LA_043B) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 043b: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

const FALTAN_TABLAS =
  'Falta la funcionalidad de la 043b: las tablas permisos_sin_pago y asistencias_sin_pago no existen.';

/** `ejecutarComo` del dueño que convierte «no existe la tabla o el valor» en un mensaje de funcionalidad pendiente. */
export async function consultar<T>(academiaId: string, sql: string, valores: unknown[] = []): Promise<T[]> {
  try {
    const { rows } = await ejecutarComo('propietario', sql, valores, { academiaId });
    return rows as T[];
  } catch (error) {
    const { code } = error as { code?: string };
    if (code === '42P01' || code === '22P02') throw new Error(FALTAN_TABLAS, { cause: error });
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Alumnos
// ---------------------------------------------------------------------------------------------------------------------

export interface AlumnoSinPagar {
  academiaId: string;
  alumnoId: string;
  usuarioId: string;
  dni: string;
  token: string;
  contenido: string;
  matriculaIds: string[];
}

export interface OpcionesDeAlumno {
  /** Los meses pagados (`VIGENTE`); por defecto, solo enero de 2027. Con `[]`, un alumno sin ninguna matrícula. */
  pagados?: readonly string[];
  academia?: 'A' | 'B';
  /** El horario (por defecto, lunes, miércoles y viernes a las 18:00 de su academia). */
  claseIds?: readonly string[];
  dni?: string;
  estado?: string;
  nombres?: string;
  apellidos?: string;
}

const mesDe = (texto: string) => ({ anio: Number(texto.slice(0, 4)), mes: Number(texto.slice(5, 7)) });

export const horarioDe = (esc: EscenarioDeAsistencia, academia: 'A' | 'B' = 'A'): string[] =>
  academia === 'B'
    ? [esc.e.lunesB.id, esc.e.miercolesB.id, esc.e.viernesB.id]
    : [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id];

/** Un alumno (`ALUMNO_ACTIVO`) con cuenta y QR y los meses pagados pedidos. */
export async function alumno(esc: EscenarioDeAsistencia, opciones: OpcionesDeAlumno = {}): Promise<AlumnoSinPagar> {
  const academia = opciones.academia ?? 'A';
  const academiaId = academia === 'B' ? esc.e.B.id : esc.e.A.id;
  const planId = academia === 'B' ? esc.e.planB.id : esc.e.plan.id;
  const pagados = [...(opciones.pagados ?? [ENERO])].sort();
  const estado = opciones.estado ?? 'ALUMNO_ACTIVO';
  const dni = opciones.dni ?? dniInventado();
  const datos = {
    nombres: opciones.nombres ?? 'Ana',
    apellidos: opciones.apellidos ?? 'Torres Vela',
  };
  let alumnoId: string | undefined;
  const matriculaIds: string[] = [];
  if (pagados.length === 0) {
    alumnoId = await crearAlumnoSolo(academiaId, { ...datos, dni, estado });
  }
  for (const mes of pagados) {
    const cobro = await sembrarCobro({
      academiaId,
      planId,
      claseIds: opciones.claseIds ?? horarioDe(esc, academia),
      desde: mesDe(mes),
      meses: 1,
      conSolicitud: false,
      estado: 'VIGENTE',
      estadoAlumno: estado,
      clasesTotales: 12,
      precioPlan: '120.00',
      creadoEn: enLima('2026-12-28', '10:00'),
      dni,
      ...datos,
      ...(alumnoId ? { alumnoId } : {}),
    });
    alumnoId = cobro.alumnoId;
    matriculaIds.push(...cobro.matriculaIds);
  }
  const id = alumnoId as string;
  const cuenta = await darCuenta(academiaId, id, dni);
  const token = randomBytes(32).toString('base64url');
  // Un `CLIENTE` no puede tener QR (008, `alumnos_cliente_sin_qr`).
  if (estado !== 'CLIENTE') await fijarQr(academiaId, id, { token });
  return { academiaId, alumnoId: id, usuarioId: cuenta.usuarioId, dni, token, contenido: `AQ1:${token}`, matriculaIds };
}

/** Deja al alumno con `mes` en verificación: matrícula `RESERVADA` con ese horario y un Yape `PENDIENTE_VERIFICACION`. */
export async function ponerEnVerificacion(
  esc: EscenarioDeAsistencia,
  a: AlumnoSinPagar,
  opciones: { mes?: string; claseIds?: readonly string[] } = {},
): Promise<{ matriculaId: string; pagoId: string }> {
  const cobro = await sembrarCobro({
    academiaId: a.academiaId,
    planId: esc.e.plan.id,
    claseIds: opciones.claseIds ?? horarioDe(esc),
    desde: mesDe(opciones.mes ?? FEBRERO),
    meses: 1,
    conSolicitud: false,
    estado: 'RESERVADA',
    clasesTotales: 12,
    precioPlan: '120.00',
    creadoEn: enLima('2027-01-25', '10:00'),
    alumnoId: a.alumnoId,
    dni: a.dni,
  });
  const { pagoId } = await sembrarPagoPendiente(cobro, { fechaOperacion: '2027-01-25' });
  return { matriculaId: cobro.matriculaIds[0] as string, pagoId };
}

/** Los `cantidad` meses seguidos desde `desde`. */
export const meses = (desde: string, cantidad: number): string[] =>
  Array.from({ length: cantidad }, (_, i) => textoDeMes(mesMas(mesDe(desde), i)));

// ---------------------------------------------------------------------------------------------------------------------
// El permiso
// ---------------------------------------------------------------------------------------------------------------------

type Cliente = Pick<AppCarnet, 'http'>;

export const activarCrudo = (ctx: Cliente, cookie: string | undefined, alumnoId: string, cuerpo: unknown) =>
  ctx.http.enviar('PUT', rutaPermiso(alumnoId), { cookie, cuerpo });

export const activar = (ctx: Cliente, cookie: string | undefined, alumnoId: string, tope: unknown) =>
  activarCrudo(ctx, cookie, alumnoId, { tope });

export const retirar = (ctx: Cliente, cookie: string | undefined, alumnoId: string) =>
  ctx.http.enviar('DELETE', rutaPermiso(alumnoId), { cookie });

export function exigirOk(respuesta: RespuestaCarnet, que: string): Objeto {
  expect(respuesta.status, `${que}: HTTP ${respuesta.status} ${respuesta.texto.slice(0, 400)}`).toBe(200);
  return respuesta.body as Objeto;
}

/** Activa (o cambia) el permiso de M y exige 200 con él. */
export async function darPermiso(ctx: Cliente, cookie: string, alumnoId: string, tope: number): Promise<Objeto> {
  const cuerpo = exigirOk(await activar(ctx, cookie, alumnoId, tope), `activar el permiso de ${tope}`);
  expect(cuerpo, 'el PUT responde 200 con el permiso').toMatchObject({ tope });
  return cuerpo;
}

export interface FilaPermiso {
  id: string;
  anio: number;
  mes: number;
  tope: number;
  usadas: number;
  concedido_por: string;
  concedido_en: Date;
  retirado_por: string | null;
  retirado_en: Date | null;
  actualizado_en: Date;
}

export const permisos = (a: Pick<AlumnoSinPagar, 'academiaId' | 'alumnoId'>): Promise<FilaPermiso[]> =>
  consultar<FilaPermiso>(
    a.academiaId,
    `SELECT id::text AS id, anio::int AS anio, mes::int AS mes, tope::int AS tope, usadas::int AS usadas, concedido_por::text AS concedido_por,
            concedido_en, retirado_por::text AS retirado_por, retirado_en, actualizado_en
       FROM permisos_sin_pago WHERE academia_id = $1::uuid AND alumno_id = $2::uuid ORDER BY anio, mes`,
    [a.academiaId, a.alumnoId],
  );

export async function usadas(a: Pick<AlumnoSinPagar, 'academiaId' | 'alumnoId'>): Promise<number[]> {
  return (await permisos(a)).map((p) => p.usadas);
}

export interface FilaSinPago {
  asistencia_id: string;
  fecha: string;
  permiso_id: string;
  matricula_de_la_asistencia: string | null;
  tipo: string;
  avisado_por: string | null;
  avisado_en: Date | null;
  matricula_id: string | null;
  descontada_en: Date | null;
}

/** Las asistencias sin pago del alumno con su fila de detalle, por fecha. */
export const sinPago = (a: Pick<AlumnoSinPagar, 'academiaId' | 'alumnoId'>): Promise<FilaSinPago[]> =>
  consultar<FilaSinPago>(
    a.academiaId,
    `SELECT s.asistencia_id::text AS asistencia_id, x.fecha::text AS fecha, s.permiso_id::text AS permiso_id, x.matricula_id::text AS matricula_de_la_asistencia,
            x.tipo::text AS tipo, s.avisado_por::text AS avisado_por, s.avisado_en, s.matricula_id::text AS matricula_id, s.descontada_en
       FROM asistencias_sin_pago s JOIN asistencias x ON x.academia_id = s.academia_id AND x.id = s.asistencia_id
      WHERE s.academia_id = $1::uuid AND s.alumno_id = $2::uuid ORDER BY x.fecha`,
    [a.academiaId, a.alumnoId],
  );

/**
 * «`usadas` es siempre el número de asistencias de ese permiso» (criterio 29), ningún permiso pasa de su tope y toda asistencia `SIN_PAGO` tiene su fila
 * (criterio 22), en toda la academia.
 */
export async function comprobarInvariante(academiaId: string): Promise<void> {
  const descuadrados = await consultar<Objeto>(
    academiaId,
    `SELECT p.id::text AS id, p.tope::int AS tope, p.usadas::int AS usadas, count(s.asistencia_id)::int AS asistencias
       FROM permisos_sin_pago p LEFT JOIN asistencias_sin_pago s ON s.academia_id = p.academia_id AND s.permiso_id = p.id
      WHERE p.academia_id = $1::uuid
      GROUP BY p.id, p.tope, p.usadas
     HAVING p.usadas <> count(s.asistencia_id) OR p.usadas > p.tope`,
    [academiaId],
  );
  expect(descuadrados, 'usadas = asistencias del permiso, y nunca más que el tope').toEqual([]);
  const sueltas = await consultar<Objeto>(
    academiaId,
    `SELECT x.id::text AS id FROM asistencias x
      WHERE x.academia_id = $1::uuid AND x.tipo::text = 'SIN_PAGO'
        AND NOT EXISTS (SELECT 1 FROM asistencias_sin_pago s WHERE s.academia_id = x.academia_id AND s.asistencia_id = x.id)`,
    [academiaId],
  );
  expect(sueltas, 'toda asistencia SIN_PAGO tiene su fila de detalle').toEqual([]);
}

// ---------------------------------------------------------------------------------------------------------------------
// El escáner
// ---------------------------------------------------------------------------------------------------------------------

export interface ResultadoSinPago extends ResultadoApi {
  sinPago?: { usadas: number; tope: number };
  recuperacionAgendada?: { mesOrigen: string; fechaLimite: string };
}

export function resultadoSinPago(respuesta: RespuestaCarnet | Parameters<typeof resultadoDe>[0], estado = 201) {
  return resultadoDe(respuesta, estado) as ResultadoSinPago;
}

/** Marca (por QR, salvo que se pida otra vía) en ese día y hora de Lima con la secretaria de la academia del alumno. */
export function marcarEn(
  ctx: AppCarnet,
  esc: EscenarioDeAsistencia,
  a: AlumnoSinPagar,
  dia: string,
  hora = '18:05',
  via: Via = 'QR',
  sobre: Objeto = {},
) {
  const cookies = ir(ctx, esc, dia, hora);
  const cookie = a.academiaId === esc.e.B.id ? cookies.secretariaB : cookies.secretaria;
  return marcar(ctx, via, cookie, a, sobre);
}

/** Una asistencia sin pago que tiene que salir bien. */
export async function asistir(
  ctx: AppCarnet,
  esc: EscenarioDeAsistencia,
  a: AlumnoSinPagar,
  dia: string,
  hora = '18:05',
): Promise<ResultadoSinPago> {
  const resultado = resultadoSinPago(await marcarEn(ctx, esc, a, dia, hora));
  expect(resultado.sinPago, `asistencia sin pago del ${dia}`).toBeDefined();
  return resultado;
}

// ---------------------------------------------------------------------------------------------------------------------
// Matrículas, auditoría y ocupación
// ---------------------------------------------------------------------------------------------------------------------

export interface FilaMatriculaDelMes {
  id: string;
  estado: string;
  usadas: number;
  totales: number;
}

export async function matriculaDe(
  a: Pick<AlumnoSinPagar, 'academiaId' | 'alumnoId'>,
  mes: string,
): Promise<FilaMatriculaDelMes> {
  const filas = await consultar<FilaMatriculaDelMes>(
    a.academiaId,
    `SELECT id::text AS id, estado::text AS estado, clases_usadas::int AS usadas, clases_totales::int AS totales FROM matriculas
      WHERE academia_id = $1::uuid AND alumno_id = $2::uuid AND anio = $3::int AND mes = $4::int AND estado::text <> 'CANCELADA'`,
    [a.academiaId, a.alumnoId, mesDe(mes).anio, mesDe(mes).mes],
  );
  expect(filas, `una matrícula de ${mes}`).toHaveLength(1);
  return filas[0] as FilaMatriculaDelMes;
}

export const auditorias = (academiaId: string, accion?: string) => leerAuditoriaDeAcademia(academiaId, accion);

/** Las entradas de auditoría nuevas desde que se tomó la foto `antes`. */
export async function auditoriasNuevas(academiaId: string, antes: readonly { id: string }[]) {
  const conocidas = new Set(antes.map((fila) => fila.id));
  return (await auditorias(academiaId)).filter((fila) => !conocidas.has(fila.id));
}

/** La ocupación de (día, hora) del mes de hoy según R11 (`GET /api/reportes/ocupacion-aforo`); sin fila, todo en 0. */
export async function ocupacionR11(ctx: AppCarnet, cookie: string, diaSemana = 1, horaInicio = '18:00') {
  const respuesta = await ctx.http.get(
    `/api/reportes/ocupacion-aforo?diaSemana=${diaSemana}&horaInicio=${horaInicio}`,
    { cookie },
  );
  const cuerpo = exigirOk(respuesta, 'R11');
  const fila = (cuerpo['horas'] as Objeto[])[0];
  return {
    ocupados: (fila?.['ocupados'] ?? 0) as number,
    extras: (fila?.['extras'] ?? 0) as number,
  };
}

export const idInexistente = (): string => randomUUID();
