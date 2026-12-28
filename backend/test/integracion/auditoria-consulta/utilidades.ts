// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearCajaDePrueba, crearIngresoDePrueba } from '../../utilidades/caja';
import { filaValida, insertarFila, sembrarSolicitud } from '../../utilidades/inscripciones';
import { insertarHorariosDeClases } from '../../utilidades/horarios';
import { filaPagoValida, insertarPago } from '../../utilidades/pagos';
import { crearClaseDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import { type AppReportes, crearAppReportes, type RespuestaReporte } from '../../utilidades/reportes';
import {
  cookieDeUsuario,
  crearEscenario,
  crearUsuarioDePrueba,
  dniInventado,
  type Escenario,
  rutasRegistradas,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

/**
 * Utilidades de las pruebas protegidas de la 036a (spec 036-auditoria-avanzada). Solo usan SQL, HTTP y los contratos de la spec: no importan nada del
 * módulo de consulta. Los registros de auditoría se siembran como dueño, con la forma exacta de `datos_antes` y `datos_despues` que guarda hoy cada
 * servicio. Lo que se fija aquí y la spec no dice (nombres de los datos, formatos, forma de la respuesta) está en los comentarios de cada prueba.
 */

export const enLima = (fecha: string, hora = '10:00:00.000'): Date => new Date(`${fecha}T${hora}-05:00`);
/** Lunes 8 de marzo de 2027 a las 18:00 de Lima. */
export const AHORA_036 = enLima('2027-03-08', '18:00:00.000');
/** Instante por defecto de los registros sembrados: el mismo día a las 10:00. */
export const HECHO_EN = enLima('2027-03-08', '10:00:00.000');
export const IP_036 = '192.0.2.10';
export const RUTA_AUDITORIA = '/api/auditoria';
export const MARZO = 'desde=2027-03-01&hasta=2027-03-08';

export const TIPOS_036 = [
  'Caja',
  'Pagos',
  'Ajustes de monto',
  'Horarios y clases del alumno',
  'Asistencia',
  'Inscripciones',
  'Datos del alumno',
  'Aprobaciones',
  'Clases particulares',
  'Planes, clases y cierres',
  'Configuración',
  'Usuarios y contraseñas',
  'Consultas y descargas',
  'Otras',
] as const;

export const NOMBRE_DESCONOCIDA = 'Operación sin descripción';

export type Objeto = Record<string, unknown>;
export type { RespuestaReporte };

// ---------------------------------------------------------------------------------------------------------------------
// La aplicación y las peticiones
// ---------------------------------------------------------------------------------------------------------------------

export function crearApp036(ahora: Date = AHORA_036): Promise<AppReportes> {
  return crearAppReportes({ ahora });
}

export async function cerrarApp036(ctx: AppReportes | undefined): Promise<void> {
  await ctx?.http.cerrar();
  await ctx?.app.close();
}

/** Falla con un mensaje claro si las tres lecturas de la 036a no están registradas (la funcionalidad no existe todavía). */
export function exigirRutas036(app: NestExpressApplication): void {
  const rutas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta.replace(/:\w+/g, ':x')}`);
  const faltan = ['GET /api/auditoria', 'GET /api/auditoria/opciones', 'GET /api/auditoria/:x'].filter(
    (ruta) => !rutas.includes(ruta),
  );
  expect(faltan, 'Falta la funcionalidad de la 036a: estas rutas no están registradas').toEqual([]);
}

export const cookieDe = (usuario: UsuarioDePrueba, ahora: Date = AHORA_036): string => cookieDeUsuario(usuario, ahora);

export interface Persona {
  nombre: string;
  rol: string | null;
  inactivo: boolean;
}
export interface AlumnoDeFila {
  id: string;
  nombres: string;
  apellidos: string;
  inactivo: boolean;
}
export interface Fila {
  id: string;
  fechaHora: string;
  quien: Persona;
  tipo: string;
  operacion: string;
  sobre: string | null;
  alumno: AlumnoDeFila | null;
}
export interface DatoApi {
  dato: string;
  antes?: string;
  despues: string;
}
export interface Detalle extends Fila {
  ip: string | null;
  datos: DatoApi[];
  motivo: { visible: true; texto: string } | { visible: false } | null;
  hayOtrosDatos: boolean;
  tieneDatosAnteriores: boolean;
}
export interface Lista {
  desde: string;
  hasta: string;
  operaciones: Fila[];
  hayMas: boolean;
}

export const CLAVES_DE_FILA = ['alumno', 'fechaHora', 'id', 'operacion', 'quien', 'sobre', 'tipo'];
export const CLAVES_DE_LISTA = ['desde', 'hasta', 'hayMas', 'operaciones'];
export const CLAVES_DE_DETALLE = [...CLAVES_DE_FILA, 'datos', 'hayOtrosDatos', 'ip', 'motivo', 'tieneDatosAnteriores'];

export const pedirAuditoria = (
  ctx: AppReportes,
  cookie: string | undefined,
  consulta = '',
): Promise<RespuestaReporte> => ctx.http.get(consulta ? `${RUTA_AUDITORIA}?${consulta}` : RUTA_AUDITORIA, cookie);
export const pedirDetalle = (ctx: AppReportes, cookie: string | undefined, id: string): Promise<RespuestaReporte> =>
  ctx.http.get(`${RUTA_AUDITORIA}/${id}`, cookie);
export const pedirOpciones = (ctx: AppReportes, cookie: string | undefined, consulta = ''): Promise<RespuestaReporte> =>
  ctx.http.get(`${RUTA_AUDITORIA}/opciones${consulta ? `?${consulta}` : ''}`, cookie);

export function listaDe(respuesta: Pick<RespuestaReporte, 'status' | 'body' | 'texto'>): Lista {
  expect(respuesta.status, respuesta.texto).toBe(200);
  return respuesta.body as unknown as Lista;
}
export function detalleDe(respuesta: Pick<RespuestaReporte, 'status' | 'body' | 'texto'>): Detalle {
  expect(respuesta.status, respuesta.texto).toBe(200);
  return respuesta.body as unknown as Detalle;
}

export async function detalle(ctx: AppReportes, cookie: string, id: string): Promise<Detalle> {
  return detalleDe(await pedirDetalle(ctx, cookie, id));
}

/** Todas las filas de la lista, siguiendo las páginas con `despuesDe`. */
export async function todasLasFilas(ctx: AppReportes, cookie: string, consulta = ''): Promise<Fila[]> {
  const filas: Fila[] = [];
  let despuesDe = '';
  for (let pagina = 0; pagina < 40; pagina += 1) {
    const partes = [consulta, despuesDe].filter(Boolean).join('&');
    const lista = listaDe(await pedirAuditoria(ctx, cookie, partes));
    filas.push(...lista.operaciones);
    if (!lista.hayMas) return filas;
    despuesDe = `despuesDe=${lista.operaciones.at(-1)!.id}`;
  }
  throw new Error('La lista no termina: demasiadas páginas.');
}

export async function filaDe(ctx: AppReportes, cookie: string, id: string, consulta = ''): Promise<Fila> {
  const fila = (await todasLasFilas(ctx, cookie, consulta)).find((f) => f.id === id);
  expect(fila, `el registro ${id} no sale en la lista`).toBeDefined();
  return fila!;
}

// ---------------------------------------------------------------------------------------------------------------------
// Los registros sembrados
// ---------------------------------------------------------------------------------------------------------------------

export interface Registro {
  academiaId: string;
  accion: string;
  id?: string;
  fechaHora?: Date;
  actorTipo?: 'USUARIO' | 'SUPERADMIN' | 'SISTEMA' | 'PUBLICO';
  actorId?: string | null;
  entidad?: string;
  entidadId?: string | null;
  antes?: unknown;
  despues?: unknown;
  motivo?: string | null;
  ip?: string | null;
}

const comoJson = (valor: unknown): string | null =>
  valor === undefined || valor === null ? null : JSON.stringify(valor);

/** Inserta un registro como dueño (lo que haría un servicio) y devuelve su id. */
export async function sembrar(r: Registro): Promise<string> {
  const id = r.id ?? randomUUID();
  await ejecutarComo(
    'propietario',
    `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id, datos_antes, datos_despues, motivo, ip)
     VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::tipo_actor, $5::uuid, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12::inet)`,
    [
      id,
      r.academiaId,
      r.fechaHora ?? HECHO_EN,
      r.actorTipo ?? 'USUARIO',
      r.actorId ?? null,
      r.accion,
      r.entidad ?? 'prueba',
      r.entidadId ?? null,
      comoJson(r.antes),
      comoJson(r.despues),
      r.motivo ?? null,
      r.ip === undefined ? IP_036 : r.ip,
    ],
    { academiaId: r.academiaId },
  );
  return id;
}

export async function contarRegistros(academiaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT count(*)::int AS n FROM auditoria WHERE academia_id = $1::uuid',
    [academiaId],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

export const sql = async <T = Objeto>(academiaId: string, texto: string, valores: unknown[] = []): Promise<T[]> =>
  (await ejecutarComo('propietario', texto, valores, { academiaId })).rows as T[];

// ---------------------------------------------------------------------------------------------------------------------
// Un alumno con un objeto de cada clase sobre él
// ---------------------------------------------------------------------------------------------------------------------

export interface AlumnoCompleto {
  academiaId: string;
  alumnoId: string;
  dni: string;
  nombres: string;
  apellidos: string;
  usuario: UsuarioDePrueba;
  codigo: string;
  solicitudId: string;
  cobroId: string;
  matriculaId: string;
  pagoId: string;
  clasePartId: string;
  pagoParticularId: string;
  movimientoId: string;
  asistenciaId: string;
  recuperableId: string;
  cambioNivelId: string;
  evaluacionId: string;
  comentarioId: string;
  multimediaId: string;
  consentimientoId: string;
}

export interface Padres {
  academiaId: string;
  planId: string;
  claseId: string;
  entrenadorId: string;
  /** Quien registra (una persona del personal). */
  personalId: string;
  /** La caja abierta donde entran los ingresos. */
  cajaId: string;
}

export async function crearAlumnoConTodo(
  p: Padres,
  datos: { nombres: string; apellidos: string; dni?: string },
): Promise<AlumnoCompleto> {
  const { academiaId } = p;
  const dni = datos.dni ?? dniInventado();
  const solicitud = await sembrarSolicitud(academiaId, {
    planId: p.planId,
    claseIds: [p.claseId],
    nombres: datos.nombres,
    apellidos: datos.apellidos,
    dni,
    ahora: AHORA_036,
    mes: { anio: 2027, mes: 3 },
    estadoAlumno: 'ALUMNO_ACTIVO',
  });
  const { alumnoId, matriculaId, solicitudId } = solicitud;
  const usuario = await crearUsuarioDePrueba({
    academiaId,
    rol: 'ALUMNO',
    nombres: datos.nombres,
    apellidos: datos.apellidos,
    dni,
  });
  await sql(academiaId, 'UPDATE alumnos SET usuario_id = $1::uuid WHERE id = $2::uuid', [usuario.id, alumnoId]);
  const [conCobro] = await sql<{ cobro_id: string }>(
    academiaId,
    'SELECT cobro_id FROM matriculas WHERE id = $1::uuid',
    [matriculaId],
  );
  const cobroId = conCobro!.cobro_id;

  const pago = filaPagoValida(academiaId, { alumnoId, matriculaId }, { monto: '130.00' });
  await insertarPago('propietario', academiaId, pago);

  const clasePartId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por,
                                      creado_en, autorizada_por, autorizada_en, clave_idempotencia, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, DATE '2027-03-12', TIME '10:00', 60, 50, 'AUTORIZADA', $5::uuid, TIMESTAMPTZ '2027-03-01 10:00-05',
             $5::uuid, TIMESTAMPTZ '2027-03-01 10:00-05', $6::uuid, TIMESTAMPTZ '2027-03-01 10:00-05')`,
    [clasePartId, academiaId, alumnoId, p.entrenadorId, p.personalId, randomUUID()],
  );
  const pagoParticularId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO pagos (id, academia_id, alumno_id, clase_particular_id, concepto, metodo, estado, monto, numero_operacion,
                        numero_operacion_normalizado, fecha_operacion, comprobante_clave, registrado_en, clave_idempotencia, creado_en,
                        actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'CLASE_PARTICULAR', 'YAPE', 'PENDIENTE_VERIFICACION', 50, $5, $5, DATE '2027-03-01', $6,
             TIMESTAMPTZ '2027-03-01 10:00-05', $7::uuid, TIMESTAMPTZ '2027-03-01 10:00-05', TIMESTAMPTZ '2027-03-01 10:00-05')`,
    [
      pagoParticularId,
      academiaId,
      alumnoId,
      clasePartId,
      dniInventado(),
      `academias/${academiaId}/pagos/${pagoParticularId}/comprobante-${randomUUID()}.jpg`,
      randomUUID(),
    ],
  );

  const movimiento = await crearIngresoDePrueba(academiaId, p.cajaId, p.personalId, alumnoId);

  const asistenciaId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO asistencias (id, academia_id, alumno_id, matricula_id, clase_id, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada,
                              registrado_por, registro_posterior, clave_idempotencia, nivel, hora_inicio)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, DATE '2027-03-01', TIMESTAMPTZ '2027-03-01 18:05-05', TIMESTAMPTZ '2027-03-01 18:05-05',
             'QR', 'NORMAL', 'PUNTUAL', $6::uuid, false, $7::uuid, 'BASICO', '18:00')`,
    [asistenciaId, academiaId, alumnoId, matriculaId, p.claseId, p.personalId, randomUUID()],
  );

  // La habilitación nace sobre un mes anterior cerrado (una matrícula propia de febrero).
  const origenId = randomUUID();
  await insertarFila('propietario', 'matriculas', academiaId, {
    ...(await filaValida('matriculas', { alumnoId, planId: p.planId })),
    id: origenId,
    anio: 2027,
    mes: 2,
    fecha_inicio: '2027-02-01',
    fecha_fin: '2027-02-28',
    clases_totales: 8,
    clases_usadas: 5,
    precio_plan: '120.00',
    monto_calculado: '120.00',
    estado: 'VIGENTE',
  });
  await insertarHorariosDeClases(academiaId, origenId, [p.claseId]);
  await sql(academiaId, "UPDATE matriculas SET estado = 'FINALIZADA' WHERE id = $1::uuid", [origenId]);
  const recuperableId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO clases_recuperables (id, academia_id, alumno_id, matricula_origen_id, cantidad, usadas, fecha_limite, motivo, estado, autorizado_por,
                                      autorizado_en, clave_idempotencia, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2, 0, DATE '2027-03-31', 'Sembrada para la prueba', 'VIGENTE', $5::uuid,
             TIMESTAMPTZ '2027-03-01 10:00-05', $6::uuid, TIMESTAMPTZ '2027-03-01 10:00-05')`,
    [recuperableId, academiaId, alumnoId, origenId, p.personalId, randomUUID()],
  );

  const cambioNivelId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO solicitudes_cambio_nivel (id, academia_id, alumno_id, entrenador_id, nivel_actual, nivel_propuesto, motivo, estado, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'BASICO', 'INTERMEDIO', 'Recomendación sembrada', 'PENDIENTE', now(), now())`,
    [cambioNivelId, academiaId, alumnoId, p.entrenadorId],
  );
  const evaluacionId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO propuestas_evaluacion (id, academia_id, alumno_id, entrenador_id, anio, mes, nivel_crol, estado, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 2027, 3, 'INTERMEDIO', 'PENDIENTE', now(), now())`,
    [evaluacionId, academiaId, alumnoId, p.entrenadorId],
  );
  const comentarioId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO comentarios_alumno (id, academia_id, alumno_id, entrenador_id, texto, estado, clave_idempotencia, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'Comentario sembrado', 'PENDIENTE', $5::uuid, now(), now())`,
    [comentarioId, academiaId, alumnoId, p.entrenadorId, randomUUID()],
  );
  const multimediaId = randomUUID();
  const carpeta = `academias/${academiaId}/alumnos/${alumnoId}/multimedia`;
  await sql(
    academiaId,
    `INSERT INTO multimedia (id, academia_id, alumno_id, subido_por, tipo, anio, mes, estado, archivo_clave, miniatura_clave, ancho, alto,
                             clave_idempotencia, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'FOTO', 2027, 2, 'SUBIENDO', $5, $6, 800, 600, $7::uuid, now(), now())`,
    [
      multimediaId,
      academiaId,
      alumnoId,
      p.entrenadorId,
      `${carpeta}/foto-${randomUUID()}.jpg`,
      `${carpeta}/miniatura-${randomUUID()}.jpg`,
      randomUUID(),
    ],
  );
  const consentimientoId = randomUUID();
  await sql(
    academiaId,
    `INSERT INTO consentimientos (id, academia_id, alumno_id, registrado_por, tipo, version, aceptado_en, otorgado_por, aceptado)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'IMAGEN', 'v1', now(), 'TITULAR', true)`,
    [consentimientoId, academiaId, alumnoId, p.personalId],
  );

  return {
    academiaId,
    alumnoId,
    dni,
    nombres: datos.nombres,
    apellidos: datos.apellidos,
    usuario,
    codigo: solicitud.codigo,
    solicitudId,
    cobroId,
    matriculaId,
    pagoId: pago['id'] as string,
    clasePartId,
    pagoParticularId,
    movimientoId: movimiento.id,
    asistenciaId,
    recuperableId,
    cambioNivelId,
    evaluacionId,
    comentarioId,
    multimediaId,
    consentimientoId,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// El escenario
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A y B (las de la 002). En A: `adminA` (Rosa Alvarez), `secretariaA` (Lucia Benites), el entrenador Mario Castro y la entrenadora Paola Rios,
 * el «Plan dos veces», la clase del lunes a las 18:00, la caja abierta del 08/03/2027 (la de la secretaria), otra cerrada del 05/03/2027 y el
 * alumno Camila Huaman con un objeto de cada clase.
 */
export interface Escenario036 extends Escenario {
  paola: UsuarioDePrueba;
  planId: string;
  claseId: string;
  cajaId: string;
  cajaCorregidaId: string;
  cierreId: string;
  pagoEntrenadorId: string;
  asistenciaEntrenadorId: string;
  x: AlumnoCompleto;
}

export async function crearEscenario036(): Promise<Escenario036> {
  const e = await crearEscenario();
  const paola = await crearUsuarioDePrueba({
    academiaId: e.A.id,
    rol: 'ENTRENADOR',
    nombres: 'Paola',
    apellidos: 'Rios',
  });
  const plan = await crearPlanDePrueba(e.A.id, { nombre: 'Plan dos veces' });
  const clase = await crearClaseDePrueba(
    e.A.id,
    e.entrenadorA.id,
    { nivel: 'BASICO', dia_semana: 1, hora_inicio: '18:00' },
    { cupo: 20 },
  );
  const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, {
    fecha: '2027-03-08',
    abierta_en: enLima('2027-03-08', '09:00:00.000'),
  });
  const cajaCorregida = await crearCajaDePrueba(e.A.id, e.adminA.id, {
    fecha: '2027-03-05',
    abierta_en: enLima('2027-03-05', '09:00:00.000'),
    estado: 'CERRADA',
  });
  const cierreId = randomUUID();
  await sql(
    e.A.id,
    `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
     VALUES ($1::uuid, $2::uuid, DATE '2027-03-12', true, 'MANTENIMIENTO', 'VIGENTE', $3::uuid, TIMESTAMPTZ '2027-03-01 10:00-05', $4::uuid,
             TIMESTAMPTZ '2027-03-01 10:00-05')`,
    [cierreId, e.A.id, e.adminA.id, randomUUID()],
  );
  const pagoEntrenadorId = randomUUID();
  await sql(
    e.A.id,
    `INSERT INTO pagos_entrenadores (id, academia_id, entrenador_id, periodo, monto, fecha_pago, concepto, origen, estado, registrado_por, registrado_en,
                                     clave_idempotencia, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, DATE '2027-02-01', 1200.00, DATE '2027-03-05', 'Sueldo de febrero', 'EXTERNO', 'CANCELADO', $4::uuid,
             TIMESTAMPTZ '2027-03-05 10:00-05', $5::uuid, TIMESTAMPTZ '2027-03-05 10:00-05')`,
    [pagoEntrenadorId, e.A.id, e.entrenadorA.id, e.adminA.id, randomUUID()],
  );
  const asistenciaEntrenadorId = randomUUID();
  await sql(
    e.A.id,
    `INSERT INTO asistencias_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, tipo, llegada_en, estado_llegada,
                                         metodo, registrado_por, registrado_en, clave_idempotencia)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '2027-03-08', '18:00', '19:00', 'TITULAR', TIMESTAMPTZ '2027-03-08 17:55-05', 'PUNTUAL', 'QR',
             $5::uuid, TIMESTAMPTZ '2027-03-08 17:55-05', $6::uuid)`,
    [asistenciaEntrenadorId, e.A.id, e.entrenadorA.id, clase.id, e.secretariaA.id, randomUUID()],
  );
  const x = await crearAlumnoConTodo(
    {
      academiaId: e.A.id,
      planId: plan.id,
      claseId: clase.id,
      entrenadorId: e.entrenadorA.id,
      personalId: e.secretariaA.id,
      cajaId: caja.id,
    },
    { nombres: 'Camila', apellidos: 'Huaman' },
  );
  return {
    ...e,
    paola,
    planId: plan.id,
    claseId: clase.id,
    cajaId: caja.id,
    cajaCorregidaId: cajaCorregida.id,
    cierreId,
    pagoEntrenadorId,
    asistenciaEntrenadorId,
    x,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Comprobaciones del detalle
// ---------------------------------------------------------------------------------------------------------------------

export interface Esperado {
  dato: string | RegExp;
  antes?: string | RegExp;
  despues?: string | RegExp;
  /** El registro solo guarda el «antes»: vale como valor (sin «antes») o como «antes» con después «Sin dato». */
  soloAntes?: boolean;
  alternativas?: { antes?: string | RegExp; despues: string | RegExp }[];
}

const coincide = (valor: string | undefined, esperado: string | RegExp): boolean =>
  valor !== undefined && (typeof esperado === 'string' ? valor === esperado : esperado.test(valor));

function casa(d: DatoApi, e: Esperado): boolean {
  if (!coincide(d.dato, e.dato)) return false;
  if (e.alternativas) return e.alternativas.some((a) => casa(d, { dato: e.dato, ...a }));
  if (e.soloAntes) {
    return (
      (d.antes === undefined && coincide(d.despues, e.despues!)) ||
      (coincide(d.antes, e.despues!) && d.despues === 'Sin dato')
    );
  }
  if (e.antes === undefined) return d.antes === undefined && coincide(d.despues, e.despues!);
  return coincide(d.antes, e.antes) && coincide(d.despues, e.despues!);
}

/** Cada dato esperado está una vez; sin `flexible`, no hay ningún otro. El orden no importa. */
export function esperarDatos(recibidos: DatoApi[], esperados: readonly Esperado[], flexible = false): void {
  const pendientes = [...recibidos];
  for (const esperado of esperados) {
    const indice = pendientes.findIndex((d) => casa(d, esperado));
    expect(
      indice,
      `falta el dato ${String(esperado.dato)} (${String(esperado.antes ?? '-')} → ${String(esperado.despues ?? '-')}) en ${JSON.stringify(recibidos)}`,
    ).toBeGreaterThanOrEqual(0);
    pendientes.splice(indice, 1);
  }
  if (!flexible) expect(pendientes, `datos de más: ${JSON.stringify(pendientes)}`).toEqual([]);
}

export const PATRON_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Ningún id salvo el del registro y el del alumno, ningún código en mayúsculas, ninguna fecha ni instante sin formatear. */
export function sinCodigosNiIds(d: Detalle): void {
  const { id, alumno, fechaHora, ...resto } = d;
  void id;
  void fechaHora;
  const texto = JSON.stringify({ ...resto, motivo: null });
  expect(texto.match(PATRON_UUID) ?? [], `hay ids en ${texto}`).toEqual([]);
  expect(texto.match(/\b[A-Z]{3,}(_[A-Z]+)+\b/g) ?? [], `hay códigos en ${texto}`).toEqual([]);
  expect(texto.match(/\d{4}-\d{2}(-\d{2})?/g) ?? [], `hay fechas sin formatear en ${texto}`).toEqual([]);
  if (alumno) expect(Object.keys(alumno).sort()).toEqual(['apellidos', 'id', 'inactivo', 'nombres']);
}
