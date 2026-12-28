// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import { LazyModuleLoader } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { FaltasTarea } from '../../../src/modulos/asistencia/faltas.tarea';
import { TareasAsistenciaModule } from '../../../src/modulos/asistencia';
import { type AcademiaDePrueba, crearAcademiaDePrueba } from '../../utilidades/academias';
import { ejecutarComo, limpiarBase, type RolPruebas } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { sembrarCobro } from '../../utilidades/cobros';
import { asegurarCupo } from '../../utilidades/cupos-por-hora';
import { type AppCarnet } from '../../utilidades/escenario-carnet';
import { type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import { crearPlanDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';
import {
  cookieDeUsuario,
  crearUsuarioDePrueba,
  type RolUsuario,
  rutasRegistradas,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

/**
 * Utilidades de las pruebas protegidas de la 035a (asistencia de los entrenadores: marcar). Solo usan SQL, HTTP y los contratos públicos de
 * `specs/035-asistencia-entrenadores/spec.md`: no importan nada de la implementación de los servicios. Lo único que se carga es la tarea programada
 * `faltas` que ya existe (`FaltasTarea`, criterio 17), para correr una vuelta con el instante del `RELOJ`.
 *
 * Fechas: marzo de 2027 empieza en lunes. E1 (Mario Quispe) tiene los lunes c1 de 17:00 a 18:00, c2 de 18:00 a 19:00 y c3 de 19:00 a 20:00;
 * E2 (Lucía Flores) no tiene clases; en B, E1B tiene el lunes de 17:00 a 18:00. Todo se crea con `creado_en` del 1/1/2027: ninguna prueba depende
 * del día ni de la hora en que corre.
 */

export { enLima };

export const LUNES = '2027-03-08';
export const MARTES = '2027-03-09';
export const MIERCOLES = '2027-03-10';
export const SABADO = '2027-03-13';
export const LUNES_SIGUIENTE = '2027-03-15';
export const CREADO_EN = enLima('2027-01-01', '09:00');

export const ZONAS = ['UTC', 'Asia/Tokyo'] as const;

export const PREFIJO = 'AQE1:';
export const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const tokenAleatorio = (): string => randomBytes(32).toString('base64url');

export const RUTA_QR = '/api/asistencias-entrenadores/qr';
export const RUTA_MANUAL = '/api/asistencias-entrenadores/manual';
export const RUTA_DIA = '/api/asistencias-entrenadores';
export const RUTA_MI_QR = '/api/mi-horario/qr';
export const rutaAnulacion = (id: string): string => `/api/asistencias-entrenadores/${id}/anulacion`;
export const rutaRegenerar = (entrenadorId: string): string =>
  `/api/asistencias-entrenadores/entrenadores/${entrenadorId}/qr`;

export const ACCION_REGISTRADA = 'ASISTENCIA_ENTRENADOR_REGISTRADA';
export const ACCION_ANULADA = 'ASISTENCIA_ENTRENADOR_ANULADA';
export const ACCION_QR_REGENERADO = 'QR_ENTRENADOR_REGENERADO';

export const MOTIVO = 'Olvidó su celular';

// ---------------------------------------------------------------------------------------------------------------------
// Lo que todavía no existe: se exige con un mensaje claro
// ---------------------------------------------------------------------------------------------------------------------

export const TABLAS = ['qr_entrenadores', 'asistencias_entrenador', 'faltas_entrenador'] as const;

export async function exigirTablas(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT t.nombre FROM unnest($1::text[]) AS t(nombre) WHERE pg_catalog.to_regclass('public.' || t.nombre) IS NULL`,
    [[...TABLAS]],
  );
  const faltan = (rows as { nombre: string }[]).map((fila) => fila.nombre);
  expect(faltan, 'Falta la funcionalidad de la 035a: la migración no creó estas tablas').toEqual([]);
}

const RUTAS_DE_LA_035A: readonly RegExp[] = [
  /^GET \/api\/mi-horario\/qr$/,
  /^POST \/api\/asistencias-entrenadores\/qr$/,
  /^POST \/api\/asistencias-entrenadores\/manual$/,
  /^POST \/api\/asistencias-entrenadores\/:\w+\/anulacion$/,
  /^GET \/api\/asistencias-entrenadores$/,
  /^POST \/api\/asistencias-entrenadores\/entrenadores\/:\w+\/qr$/,
];

/** Sin esto, el 401 del guardia global o el 404 de una ruta que no existe harían pasar pruebas por casualidad. */
export function exigirRutas(app: NestExpressApplication): void {
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  const faltan = RUTAS_DE_LA_035A.filter((patron) => !registradas.some((ruta) => patron.test(ruta))).map(String);
  expect(faltan, 'Falta la funcionalidad de la 035a: estas rutas no están registradas').toEqual([]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface Clase {
  id: string;
  academiaId: string;
  entrenadorId: string;
  nivel: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

export interface Escenario035 {
  A: AcademiaDePrueba;
  B: AcademiaDePrueba;
  admin: UsuarioDePrueba;
  secretaria: UsuarioDePrueba;
  e1: UsuarioDePrueba;
  e2: UsuarioDePrueba;
  alumnoUsuario: UsuarioDePrueba;
  adminB: UsuarioDePrueba;
  secretariaB: UsuarioDePrueba;
  e1B: UsuarioDePrueba;
  planA: PlanDePrueba;
  planB: PlanDePrueba;
  /** Las clases de E1 de los lunes, por hora de inicio (`'17:00'`, `'18:00'`, `'19:00'`). */
  clases: Record<string, Clase>;
  c1: Clase;
  c2: Clase;
  c3: Clase;
  claseB: Clase;
  /** Contenido del QR (`AQE1:` + token) de cada entrenador. */
  qr: { e1: string; e2: string; e1B: string };
}

export async function crearUsuario(
  academiaId: string,
  rol: RolUsuario,
  nombres: string,
  apellidos: string,
  sobre: { dni?: string; creadoEn?: Date } = {},
): Promise<UsuarioDePrueba> {
  const usuario = await crearUsuarioDePrueba({
    academiaId,
    rol,
    nombres,
    apellidos,
    clave: 'Clave-Comun-2026',
    ...(sobre.dni === undefined ? {} : { dni: sobre.dni }),
  });
  await ejecutarComo(
    'propietario',
    'UPDATE usuarios SET creado_en = $3::timestamptz, actualizado_en = $3::timestamptz WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, usuario.id, sobre.creadoEn ?? CREADO_EN],
    { academiaId },
  );
  return usuario;
}

const masUnaHora = (hora: string): string => `${String(Number(hora.slice(0, 2)) + 1).padStart(2, '0')}:00`;

export async function crearClase(
  academiaId: string,
  entrenadorId: string,
  hora: string,
  sobre: { dia?: number; nivel?: string; creadoEn?: Date; activo?: boolean } = {},
): Promise<Clase> {
  const id = randomUUID();
  const clase: Clase = {
    id,
    academiaId,
    entrenadorId,
    nivel: sobre.nivel ?? 'BASICO',
    diaSemana: sobre.dia ?? 1,
    horaInicio: hora,
    horaFin: masUnaHora(hora),
  };
  await ejecutarComo(
    'propietario',
    `INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, activo, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::nivel_natacion, $4::smallint, $5::time(0), $6::time(0), $7::uuid, $8::boolean, $9::timestamptz, $9::timestamptz)`,
    [
      id,
      academiaId,
      clase.nivel,
      clase.diaSemana,
      clase.horaInicio,
      clase.horaFin,
      entrenadorId,
      sobre.activo ?? true,
      sobre.creadoEn ?? CREADO_EN,
    ],
    { academiaId },
  );
  await asegurarCupo(academiaId, hora, 30);
  return clase;
}

export interface Alumno035 {
  alumnoId: string;
  matriculaId: string;
}

/** Un alumno con la mensualidad de marzo de 2027 (por defecto `VIGENTE`) y el horario de las clases dadas. */
export async function sembrarAlumno(
  esc: Pick<Escenario035, 'A' | 'B' | 'planA' | 'planB'>,
  claseIds: readonly string[],
  sobre: { academia?: 'A' | 'B'; estado?: 'VIGENTE' | 'RESERVADA' | 'FINALIZADA' | 'CANCELADA'; mes?: number } = {},
): Promise<Alumno035> {
  const esB = sobre.academia === 'B';
  const cobro = await sembrarCobro({
    academiaId: esB ? esc.B.id : esc.A.id,
    planId: esB ? esc.planB.id : esc.planA.id,
    claseIds,
    desde: { anio: 2027, mes: sobre.mes ?? 3 },
    meses: 1,
    conSolicitud: false,
    estado: sobre.estado ?? 'VIGENTE',
    estadoAlumno: 'ALUMNO_ACTIVO',
    clasesTotales: 12,
    creadoEn: enLima('2027-02-20', '10:00'),
  });
  return { alumnoId: cobro.alumnoId, matriculaId: cobro.matriculaIds[0] as string };
}

export interface OpcionesDeEscenario {
  /** Las horas de los lunes en las que E1 tiene clase (por defecto, las tres). */
  horas?: readonly string[];
  /** Sin alumnos, ninguna sesión «tiene alumnos» (P-4). */
  conAlumnos?: boolean;
}

/** Solo lo que ya existe en el sistema (sirve para comprobar la siembra antes de la migración de la 035a). */
export async function sembrarBase(opciones: OpcionesDeEscenario = {}): Promise<Escenario035> {
  await limpiarBase();
  const A = await crearAcademiaDePrueba({ nombreCorto: 'academia-a', nombre: 'Academia A' });
  const B = await crearAcademiaDePrueba({ nombreCorto: 'academia-b', nombre: 'Academia B' });
  const admin = await crearUsuario(A.id, 'ADMIN', 'Ana', 'Ramos');
  const secretaria = await crearUsuario(A.id, 'SECRETARIA', 'Sofia', 'Huaman');
  const e1 = await crearUsuario(A.id, 'ENTRENADOR', 'Mario', 'Quispe');
  const e2 = await crearUsuario(A.id, 'ENTRENADOR', 'Lucia', 'Flores');
  const alumnoUsuario = await crearUsuario(A.id, 'ALUMNO', 'Beto', 'Salas');
  const adminB = await crearUsuario(B.id, 'ADMIN', 'Bruno', 'Vega');
  const secretariaB = await crearUsuario(B.id, 'SECRETARIA', 'Berta', 'Luna');
  const e1B = await crearUsuario(B.id, 'ENTRENADOR', 'Fabian', 'Zegarra');
  const columnasPlan = {
    nombre: 'Plan 3 por semana',
    precio: '120.00',
    dias_permitidos: [1, 3, 5],
    franjas_permitidas: ['17:00', '18:00', '19:00'],
    niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
  };
  const planA = await crearPlanDePrueba(A.id, columnasPlan);
  const planB = await crearPlanDePrueba(B.id, columnasPlan);
  const clases: Record<string, Clase> = {};
  for (const hora of opciones.horas ?? ['17:00', '18:00', '19:00']) {
    clases[hora] = await crearClase(A.id, e1.id, hora);
  }
  const claseB = await crearClase(B.id, e1B.id, '17:00');
  const esc: Escenario035 = {
    A,
    B,
    admin,
    secretaria,
    e1,
    e2,
    alumnoUsuario,
    adminB,
    secretariaB,
    e1B,
    planA,
    planB,
    clases,
    c1: clases['17:00'] as Clase,
    c2: clases['18:00'] as Clase,
    c3: clases['19:00'] as Clase,
    claseB,
    qr: { e1: '', e2: '', e1B: '' },
  };
  if (opciones.conAlumnos ?? true) {
    const ids = Object.values(clases).map((clase) => clase.id);
    if (ids.length > 0) await sembrarAlumno(esc, ids);
    await sembrarAlumno(esc, [claseB.id], { academia: 'B' });
  }
  return esc;
}

/** Escribe el QR de un entrenador como dueño (los usuarios sembrados no pasan por el servicio). Devuelve su contenido. */
export async function sembrarQr(academiaId: string, entrenadorId: string, token = tokenAleatorio()): Promise<string> {
  await ejecutarComo(
    'propietario',
    `INSERT INTO qr_entrenadores (academia_id, entrenador_id, token, generado_en) VALUES ($1::uuid, $2::uuid, $3, $4::timestamptz)`,
    [academiaId, entrenadorId, token, CREADO_EN],
    { academiaId },
  );
  return `${PREFIJO}${token}`;
}

export async function prepararEscenario(
  ctx: Pick<AppCarnet, 'app'>,
  opciones: OpcionesDeEscenario & { sinRutas?: boolean } = {},
): Promise<Escenario035> {
  await exigirTablas();
  if (!opciones.sinRutas) exigirRutas(ctx.app);
  const esc = await sembrarBase(opciones);
  esc.qr = {
    e1: await sembrarQr(esc.A.id, esc.e1.id),
    e2: await sembrarQr(esc.A.id, esc.e2.id),
    e1B: await sembrarQr(esc.B.id, esc.e1B.id),
  };
  return esc;
}

/** Fija el `RELOJ` en `instante` y devuelve las sesiones de todos, firmadas para ese instante. */
export function en(ctx: Pick<AppCarnet, 'reloj'>, esc: Escenario035, instante: Date) {
  ctx.reloj.fijar(instante);
  const cookie = (usuario: UsuarioDePrueba) => cookieDeUsuario(usuario, instante);
  return {
    admin: cookie(esc.admin),
    secretaria: cookie(esc.secretaria),
    e1: cookie(esc.e1),
    e2: cookie(esc.e2),
    alumno: cookie(esc.alumnoUsuario),
    adminB: cookie(esc.adminB),
    secretariaB: cookie(esc.secretariaB),
    e1B: cookie(esc.e1B),
  };
}

/** `en` con la fecha del lunes de ejemplo y una hora de Lima. */
export const alas = (ctx: Pick<AppCarnet, 'reloj'>, esc: Escenario035, hora: string, fecha = LUNES) =>
  en(ctx, esc, enLima(fecha, hora));

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

type Cliente = Pick<AppCarnet, 'http'>;

function limpio(cuerpo: Objeto): Objeto {
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

export const leer = (
  ctx: Cliente,
  cookie: string | undefined,
  contenido: string,
  sobre: Objeto = {},
): Promise<RespuestaApi> =>
  ctx.http.post(RUTA_QR, limpio({ contenido, claveIdempotencia: randomUUID(), ...sobre }), { cookie });

export interface DatosManual {
  entrenadorId: string;
  claseId: string;
  fecha?: string;
  horaLlegada?: string;
  reemplazo?: boolean;
  motivo?: string;
  claveIdempotencia?: string;
}

export const cuerpoManual = (datos: DatosManual): Objeto =>
  limpio({ fecha: LUNES, reemplazo: false, motivo: MOTIVO, claveIdempotencia: randomUUID(), ...datos });

export const manual = (ctx: Cliente, cookie: string | undefined, datos: DatosManual): Promise<RespuestaApi> =>
  ctx.http.post(RUTA_MANUAL, cuerpoManual(datos), { cookie });

export const anular = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: Objeto = { motivo: 'Se leyó a otra persona' },
): Promise<RespuestaApi> => ctx.http.post(rutaAnulacion(id), cuerpo, { cookie });

export const regenerar = (
  ctx: Cliente,
  cookie: string | undefined,
  entrenadorId: string,
  sobre: Objeto = {},
): Promise<RespuestaApi> =>
  ctx.http.post(
    rutaRegenerar(entrenadorId),
    limpio({ motivo: 'Perdió su QR', claveIdempotencia: randomUUID(), ...sobre }),
    { cookie },
  );

export const elDia = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_DIA}${consulta}`, { cookie });

export const miQr = (ctx: Cliente, cookie: string | undefined, consulta = ''): Promise<RespuestaApi> =>
  ctx.http.get(`${RUTA_MI_QR}${consulta}`, { cookie });

// ---------------------------------------------------------------------------------------------------------------------
// Respuestas (criterios 6 a 16 y «Contrato»)
// ---------------------------------------------------------------------------------------------------------------------

export interface Resultado {
  entrenador: { id: string; nombres: string; apellidos: string };
  asistencia: {
    id: string;
    fecha: string;
    horaLlegada: string;
    tipo: string;
    estadoLlegada: string | null;
    metodo: string;
  };
  clase: { id: string; nivel: string; horaInicio: string; horaFin: string };
  continuaHasta: string | null;
  repetida: boolean;
}

export interface Rechazo {
  alerta: string;
  entrenador: Objeto | null;
  clase: Objeto | null;
  asistencia: Objeto | null;
  reemplazadoPor: Objeto | null;
  proxima: { horaInicio: string; horaFin: string; desde: string } | null;
}

export const CLAVES_DEL_RESULTADO = ['asistencia', 'clase', 'continuaHasta', 'entrenador', 'repetida'];
export const CLAVES_DEL_ENTRENADOR = ['apellidos', 'id', 'nombres'];
export const CLAVES_DE_LA_ASISTENCIA = ['estadoLlegada', 'fecha', 'horaLlegada', 'id', 'metodo', 'tipo'];
export const CLAVES_DE_LA_CLASE = ['horaFin', 'horaInicio', 'id', 'nivel'];
export const CLAVES_DEL_RECHAZO = ['alerta', 'asistencia', 'clase', 'entrenador', 'proxima', 'reemplazadoPor'];

export function codigo(respuesta: Pick<RespuestaApi, 'body'>): string | undefined {
  const valor = respuesta.body?.['codigo'];
  return typeof valor === 'string' ? valor : undefined;
}

export function resultado(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, estado = 201): Resultado {
  expect(
    respuesta.status,
    `se esperaba ${estado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toBe(estado);
  return respuesta.body as unknown as Resultado;
}

/** Un 409 con ese código; devuelve sus `detalles`. */
export function rechazo(
  respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>,
  esperado: string,
  alerta?: 'ROJA' | 'AMARILLA',
): Rechazo {
  expect(
    [respuesta.status, codigo(respuesta)],
    `se esperaba 409 ${esperado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toEqual([409, esperado]);
  const detalles = respuesta.body?.['detalles'] as Rechazo | undefined;
  if (alerta !== undefined) expect(detalles?.alerta, `la alerta de ${esperado}`).toBe(alerta);
  return detalles as Rechazo;
}

/** Un 409 con ese código, tenga o no `detalles` (los rechazos del registro a mano). */
export function conflicto(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, esperado: string): void {
  expect(
    [respuesta.status, codigo(respuesta)],
    `se esperaba 409 ${esperado} y fue HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 500)}`,
  ).toEqual([409, esperado]);
}

export function sinErrores(respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[]): void {
  for (const respuesta of respuestas) {
    expect(respuesta.status, `HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 300)}`).toBeLessThan(500);
    expect(respuesta.texto).not.toMatch(/40P01|deadlock|interbloqueo/i);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Lecturas directas (como dueño, con el contexto de la academia)
// ---------------------------------------------------------------------------------------------------------------------

async function filas<T>(academiaId: string, sql: string): Promise<T[]> {
  const { rows } = await ejecutarComo('propietario', sql, [academiaId], { academiaId });
  return rows as T[];
}

export interface FilaAsistencia {
  id: string;
  entrenador_id: string;
  clase_id: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  tipo: string;
  llegada_en: Date;
  estado_llegada: string | null;
  metodo: string;
  motivo: string | null;
  registrado_por: string;
  registrado_en: Date;
  clave_idempotencia: string | null;
  continua_de: string | null;
  anulada_en: Date | null;
  anulada_por: string | null;
  motivo_anulacion: string | null;
}

export const asistencias = (academiaId: string): Promise<FilaAsistencia[]> =>
  filas<FilaAsistencia>(
    academiaId,
    `SELECT id, entrenador_id, clase_id, fecha::text AS fecha, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin,
            tipo::text AS tipo, llegada_en, estado_llegada::text AS estado_llegada, metodo::text AS metodo, motivo, registrado_por, registrado_en,
            clave_idempotencia, continua_de, anulada_en, anulada_por, motivo_anulacion
       FROM asistencias_entrenador WHERE academia_id = $1::uuid ORDER BY fecha, hora_inicio, registrado_en, id`,
  );

export const validas = async (academiaId: string): Promise<FilaAsistencia[]> =>
  (await asistencias(academiaId)).filter((fila) => fila.anulada_en === null);

/** Las asistencias válidas como texto `entrenador clase fecha tipo llegada`, para compararlas de una vez. */
export async function resumenDeValidas(esc: Escenario035, academiaId = esc.A.id): Promise<string[]> {
  return (await validas(academiaId)).map(
    (f) => `${nombreDe(esc, f.entrenador_id)} ${f.fecha} ${f.hora_inicio} ${f.tipo} ${f.estado_llegada ?? '-'}`,
  );
}

export interface FilaFalta {
  id: string;
  entrenador_id: string;
  clase_id: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  registrada_en: Date;
}

export const faltas = (academiaId: string): Promise<FilaFalta[]> =>
  filas<FilaFalta>(
    academiaId,
    `SELECT id, entrenador_id, clase_id, fecha::text AS fecha, to_char(hora_inicio, 'HH24:MI') AS hora_inicio, to_char(hora_fin, 'HH24:MI') AS hora_fin, registrada_en
       FROM faltas_entrenador WHERE academia_id = $1::uuid ORDER BY fecha, hora_inicio, id`,
  );

export function nombreDe(esc: Escenario035, usuarioId: string): string {
  const conocidos = { e1: esc.e1, e2: esc.e2, e1B: esc.e1B, admin: esc.admin, secretaria: esc.secretaria };
  const encontrado = Object.entries(conocidos).find(([, usuario]) => usuario.id === usuarioId);
  return encontrado ? encontrado[0] : usuarioId;
}

/** Las faltas como texto `entrenador fecha hora`. */
export async function resumenDeFaltas(esc: Escenario035, academiaId = esc.A.id): Promise<string[]> {
  return (await faltas(academiaId)).map((f) => `${nombreDe(esc, f.entrenador_id)} ${f.fecha} ${f.hora_inicio}`);
}

export interface FilaQr {
  entrenador_id: string;
  token: string;
  generado_en: Date;
  clave_idempotencia: string | null;
}

export const qrs = (academiaId: string): Promise<FilaQr[]> =>
  filas<FilaQr>(
    academiaId,
    `SELECT entrenador_id, token, generado_en, clave_idempotencia FROM qr_entrenadores WHERE academia_id = $1::uuid ORDER BY entrenador_id`,
  );

export async function qrDe(academiaId: string, entrenadorId: string): Promise<FilaQr | undefined> {
  return (await qrs(academiaId)).find((fila) => fila.entrenador_id === entrenadorId);
}

/** Todo lo que un rechazo no puede cambiar de la asistencia de los entrenadores, de A y de B. */
export async function instantanea(esc: Escenario035): Promise<string> {
  const de = async (academiaId: string) => ({
    asistencias: await asistencias(academiaId),
    faltas: await faltas(academiaId),
    qrs: await qrs(academiaId),
    auditoria: await filas(academiaId, 'SELECT * FROM auditoria WHERE academia_id = $1::uuid ORDER BY fecha_hora, id'),
  });
  return JSON.stringify({ A: await de(esc.A.id), B: await de(esc.B.id) });
}

// ---------------------------------------------------------------------------------------------------------------------
// Siembras directas: asistencias, faltas, cierres, recuperaciones y clases particulares
// ---------------------------------------------------------------------------------------------------------------------

export type Columnas = Record<string, unknown>;

/** `INSERT` con los nombres de columna dados (los valores `undefined` se omiten); el error de PostgreSQL se propaga. */
export async function insertar(rol: RolPruebas, tabla: string, academiaId: string, columnas: Columnas): Promise<void> {
  const todas = Object.entries({ academia_id: academiaId, ...columnas }).filter(([, valor]) => valor !== undefined);
  await ejecutarComo(
    rol,
    `INSERT INTO ${tabla} (${todas.map(([nombre]) => nombre).join(', ')}) VALUES (${todas.map((_, i) => `$${i + 1}`).join(', ')})`,
    todas.map(([, valor]) => valor),
    { academiaId },
  );
}

/** Una asistencia válida de titular por QR del lunes 8/03 a las 16:55 para la clase dada; `sobre` cambia columnas (`undefined` las quita). */
export function filaDeAsistencia(esc: Escenario035, clase: Clase, sobre: Columnas = {}): Columnas {
  return {
    id: randomUUID(),
    entrenador_id: clase.entrenadorId,
    clase_id: clase.id,
    fecha: LUNES,
    hora_inicio: clase.horaInicio,
    hora_fin: clase.horaFin,
    tipo: 'TITULAR',
    llegada_en: enLima(LUNES, '16:55'),
    estado_llegada: 'PUNTUAL',
    metodo: 'QR',
    registrado_por: clase.academiaId === esc.B.id ? esc.secretariaB.id : esc.secretaria.id,
    registrado_en: enLima(LUNES, '16:55'),
    clave_idempotencia: randomUUID(),
    ...sobre,
  };
}

export function filaDeFalta(clase: Clase, sobre: Columnas = {}): Columnas {
  return {
    id: randomUUID(),
    entrenador_id: clase.entrenadorId,
    clase_id: clase.id,
    fecha: LUNES,
    hora_inicio: clase.horaInicio,
    hora_fin: clase.horaFin,
    registrada_en: enLima(LUNES, '20:00'),
    ...sobre,
  };
}

export const SQL_CIERRE = `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
  VALUES ($1::uuid, $2::uuid, $3::date, $4::boolean, $5::time(0), $6::time(0), 'FERIADO', 'VIGENTE', $7::uuid, $8::timestamptz, gen_random_uuid(), $8::timestamptz)`;

/** Un cierre vigente de A; sin `desde` y `hasta`, todo el día. */
export async function sembrarCierre(
  esc: Escenario035,
  fecha: string,
  franja?: { desde: string; hasta: string },
): Promise<string> {
  const id = randomUUID();
  await ejecutarComo(
    'propietario',
    SQL_CIERRE,
    [id, esc.A.id, fecha, franja === undefined, franja?.desde ?? null, franja?.hasta ?? null, esc.admin.id, CREADO_EN],
    { academiaId: esc.A.id },
  );
  return id;
}

export async function anularCierre(esc: Escenario035, id: string): Promise<void> {
  await ejecutarComo(
    'propietario',
    `UPDATE cierres SET estado = 'ANULADO', anulado_por = $3::uuid, anulado_en = $4::timestamptz, motivo_anulacion = 'Se anuló', actualizado_en = $4::timestamptz
      WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [esc.A.id, id, esc.admin.id, CREADO_EN],
    { academiaId: esc.A.id },
  );
}

export async function sembrarRecuperacion(
  esc: Escenario035,
  cierreId: string,
  clase: Clase,
  fecha: string,
  hora: string,
): Promise<void> {
  await insertar('propietario', 'recuperaciones_cierre', esc.A.id, {
    id: randomUUID(),
    cierre_id: cierreId,
    clase_id: clase.id,
    fecha,
    hora_inicio: hora,
    hora_fin: masUnaHora(hora),
    asignada_por: esc.admin.id,
    asignada_en: CREADO_EN,
    actualizado_por: esc.admin.id,
    actualizado_en: CREADO_EN,
  });
}

/** Una clase particular de `entrenadorId`, con un alumno nuevo (`CREADA` o `CANCELADA`). */
export async function sembrarParticular(
  esc: Escenario035,
  entrenadorId: string,
  hora: string,
  sobre: { fecha?: string; minutos?: number; cancelada?: boolean } = {},
): Promise<void> {
  const { alumnoId } = await sembrarAlumno(esc, [], { mes: 1, estado: 'FINALIZADA' });
  await insertar('propietario', 'clases_particulares', esc.A.id, {
    id: randomUUID(),
    alumno_id: alumnoId,
    entrenador_id: entrenadorId,
    fecha: sobre.fecha ?? LUNES,
    hora_inicio: hora,
    duracion_minutos: sobre.minutos ?? 60,
    precio: '50.00',
    estado: sobre.cancelada ? 'CANCELADA' : 'CREADA',
    creado_por: esc.admin.id,
    creado_en: CREADO_EN,
    cancelada_por: sobre.cancelada ? esc.admin.id : undefined,
    cancelada_en: sobre.cancelada ? CREADO_EN : undefined,
    motivo_cancelacion: sobre.cancelada ? 'Se canceló' : undefined,
    clave_idempotencia: randomUUID(),
    actualizado_en: CREADO_EN,
  });
}

/** Hace fallar (`P0001`) todo `INSERT` en `tabla` de la academia; devuelve la función que quita el disparador. */
export async function forzarFalla(tabla: string, academiaId: string): Promise<() => Promise<void>> {
  const funcion = `zz_falla_035_${academiaId.replaceAll('-', '').slice(0, 12)}`;
  await ejecutarComo(
    'propietario',
    `CREATE FUNCTION public.${funcion}() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
     AS $$ BEGIN RAISE EXCEPTION 'Falla forzada por la prueba' USING ERRCODE = 'P0001'; END $$`,
  );
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER ${funcion} BEFORE INSERT ON public.${tabla} FOR EACH ROW
       WHEN (NEW.academia_id = '${academiaId}'::uuid) EXECUTE FUNCTION public.${funcion}()`,
  );
  return async () => {
    await ejecutarComo('propietario', `DROP TRIGGER IF EXISTS ${funcion} ON public.${tabla}`);
    await ejecutarComo('propietario', `DROP FUNCTION IF EXISTS public.${funcion}()`);
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// La tarea programada `faltas` (criterio 17)
// ---------------------------------------------------------------------------------------------------------------------

const tareas = new WeakMap<NestExpressApplication, FaltasTarea>();

/**
 * La tarea programada `faltas` que ya existe, cargada en la aplicación de pruebas (con `TAREAS_PROGRAMADAS=inactivas`) con `LazyModuleLoader`:
 * así no hay `@Cron` ni vuelta de arranque, y cada vuelta la lanza la prueba con `alCumplirse()`.
 */
async function tareaDeFaltas(app: NestExpressApplication): Promise<FaltasTarea> {
  let tarea = tareas.get(app);
  if (!tarea) {
    const modulo = await app.get(LazyModuleLoader).load(() => TareasAsistenciaModule);
    tarea = modulo.get<FaltasTarea>(FaltasTarea);
    tareas.set(app, tarea);
  }
  return tarea;
}

/** Una vuelta de la tarea con el `RELOJ` en `instante`. */
export async function vuelta(ctx: Pick<AppCarnet, 'app' | 'reloj'>, instante: Date): Promise<void> {
  ctx.reloj.fijar(instante);
  await (await tareaDeFaltas(ctx.app)).alCumplirse();
}
