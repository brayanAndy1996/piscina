// spec: 015-codigos-descuento (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect } from 'vitest';
import { ejecutarComo } from './base-datos';
import { enLima, leerMovimientos } from './caja';
import type { EscenarioDeAsistencia } from './escenario-asistencia';
import type { AppCarnet } from './escenario-carnet';
import { prepararEscenarioDeRenovacion } from './escenario-renovacion';
import {
  cotizacionEsperada,
  cuerpoCotizacion,
  cuerpoInscripcion,
  filaValida,
  insertarFila,
  type Objeto,
  type RespuestaApi,
  variante,
} from './inscripciones';
import { crearPlanDePrueba, type PlanDePrueba } from './planes-clases';
import { rutasRegistradas } from './usuarios';
import { type DescuentoDeReferencia, totalesDeReferencia, type TipoDeDescuento } from './total-de-referencia';

/**
 * Utilidades de las pruebas protegidas de la 015 (códigos de descuento). Solo usan SQL, HTTP y los contratos públicos de `spec.md` y `plan.md`: no importan nada de la
 * implementación nueva. Reutilizan el escenario de la 007 y del carnet (A y B con sus usuarios, el plan de 3 por semana de S/ 120.00 con 12 clases al mes, las clases de
 * los lunes, miércoles y viernes a las 18:00 y la caja de hoy abierta) y le suman un segundo plan de A. El «ahora» por defecto es el miércoles 11/11/2026, 10:00 en Lima
 * (`AHORA_007`): a esa hora, la inscripción de las clases de A cotiza 9 de 12 clases: S/ 90.00 sin descuento.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Rutas, acciones y constantes
// ---------------------------------------------------------------------------------------------------------------------

export const RUTA_DESCUENTOS = '/api/descuentos';
export const rutaDescuento = (id: string): string => `/api/descuentos/${id}`;
export const rutaDescuentoDeSolicitud = (solicitudId: string): string => `/api/solicitudes/${solicitudId}/descuento`;

export const ACCION_DESCUENTO_CREADO = 'DESCUENTO_CREADO';
export const ACCION_DESCUENTO_ACTUALIZADO = 'DESCUENTO_ACTUALIZADO';
export const ACCION_DESCUENTO_APLICADO = 'MATRICULA_DESCUENTO_APLICADO';
export const ACCION_DESCUENTO_QUITADO = 'MATRICULA_DESCUENTO_QUITADO';

/** Los motivos de rechazo de un código, en el orden de la definición (spec 015, «Definiciones»). */
export const MOTIVOS = ['NO_EXISTE', 'NO_VIGENTE', 'NO_APLICA_AL_PLAN', 'AGOTADO', 'LIMITE_DEL_ALUMNO'] as const;
export type Motivo = (typeof MOTIVOS)[number];

/** Las claves de `descuentoAplicadoSchema`, ordenadas. */
export const CLAVES_DEL_DESCUENTO_APLICADO = [
  'codigo',
  'montoDescontado',
  'tipo',
  'total',
  'totalSinDescuento',
  'valor',
];

/** «Ahora» de las pruebas: el miércoles 11/11/2026 a las 10:00 de Lima. */
export const AHORA_015 = new Date('2026-11-11T15:00:00.000Z');
export const HOY_015 = '2026-11-11';

const patronesDeRutas: readonly RegExp[] = [
  /^GET \/api\/descuentos$/,
  /^POST \/api\/descuentos$/,
  /^PATCH \/api\/descuentos\/:\w+$/,
  /^PUT \/api\/solicitudes\/:\w+\/descuento$/,
  /^DELETE \/api\/solicitudes\/:\w+\/descuento$/,
];

/**
 * Falla con un mensaje claro si la tabla `descuentos` o las cinco rutas nuevas de la 015 no existen todavía (la funcionalidad no está implementada). Evita que una prueba
 * pase por casualidad con una ruta inexistente (por ejemplo, el 401 sin sesión que ya da el guardia global de la 002).
 */
export async function exigirFuncionalidadDe015(app?: NestExpressApplication): Promise<void> {
  await exigirTablaDeDescuentos();
  if (app === undefined) return;
  const registradas = rutasRegistradas(app).map(([metodo, ruta]) => `${metodo} ${ruta}`);
  for (const patron of patronesDeRutas) {
    if (!registradas.some((ruta) => patron.test(ruta))) {
      throw new Error(`Falta la funcionalidad de la 015: ninguna ruta registrada coincide con ${String(patron)}.`);
    }
  }
}

/** Falla con un mensaje claro si la migración de la 015 no está aplicada. */
export async function exigirTablaDeDescuentos(): Promise<void> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT pg_catalog.to_regclass('public.descuentos') IS NOT NULL AS tabla,
            EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                     WHERE a.attrelid = 'public.matriculas'::regclass AND a.attname = 'descuento_id' AND NOT a.attisdropped) AS columna`,
  );
  const fila = rows[0] as { tabla: boolean; columna: boolean };
  if (!fila.tabla || !fila.columna) {
    throw new Error(
      'Falta la funcionalidad de la 015: la migración de `descuentos` y de las columnas `descuento_*` de `matriculas` no está aplicada.',
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escenario
// ---------------------------------------------------------------------------------------------------------------------

export interface Escenario015 extends EscenarioDeAsistencia {
  /** Otro plan de A: una clase por semana (4 al mes), S/ 40.00; lunes, miércoles y viernes; 17:00, 18:00 y 19:00. */
  plan2: PlanDePrueba;
}

/**
 * El escenario de la 010a (A y B con sus usuarios, el plan, las clases, la caja de hoy abierta y las rutas de la asistencia y de la renovación) con un segundo plan de A.
 * Exige la tabla y las rutas de la 015.
 */
export async function prepararEscenarioDe015(ctx: AppCarnet): Promise<Escenario015> {
  const esc = await prepararEscenarioDeRenovacion(ctx);
  await exigirFuncionalidadDe015(ctx.app);
  const plan2 = await crearPlanDePrueba(esc.e.A.id, {
    nombre: 'Plan de una clase por semana',
    veces_por_semana: 1,
    clases_por_mes: 4,
    precio: '40.00',
    dias_permitidos: [1, 3, 5],
    franjas_permitidas: ['17:00', '18:00', '19:00'],
    niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
  });
  return { ...esc, plan2 };
}

/** Otro plan de la academia que acepta las clases de la semana (3 por semana, 12 al mes, lunes, miércoles y viernes de 17:00 a 19:00): sirve para cotizar con él. */
export function crearPlanCompatible(
  academiaId: string,
  sobre: { nombre: string; precio?: string },
): Promise<PlanDePrueba> {
  return crearPlanDePrueba(academiaId, {
    veces_por_semana: 3,
    clases_por_mes: 12,
    precio: '120.00',
    dias_permitidos: [1, 3, 5],
    franjas_permitidas: ['17:00', '18:00', '19:00'],
    niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    ...sobre,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Códigos sembrados (como dueño de las tablas; filtran por academia_id)
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcionesDeCodigo {
  /** El texto ya normalizado (4 a 20 caracteres, `A`–`Z` y `0`–`9`). Por defecto, uno que no se repite. */
  codigo?: string;
  descripcion?: string | null;
  tipo?: TipoDeDescuento;
  /** Texto: `"10"` para un 10 %, `"20.00"` para S/ 20. */
  valor?: string;
  fechaInicio?: string;
  fechaFin?: string;
  usosMaximos?: number;
  usosPorAlumno?: number | null;
  /** `null`: todos los planes. */
  planIds?: readonly string[] | null;
  activo?: boolean;
}

export interface CodigoSembrado {
  id: string;
  academiaId: string;
  codigo: string;
  tipo: TipoDeDescuento;
  valor: string;
}

/** Un texto de código que no se repite (11 caracteres). */
export const codigoNuevo = (prefijo = 'PRUEBA'): string => `${prefijo}${randomBytes(3).toString('hex').toUpperCase()}`;

/** Siembra un código: por defecto, un 10 % vigente todo 2026, 100 usos, sin límite por alumno y para todos los planes. */
export async function sembrarDescuento(
  academiaId: string,
  creadoPor: string,
  opciones: OpcionesDeCodigo = {},
): Promise<CodigoSembrado> {
  const id = randomUUID();
  const codigo = opciones.codigo ?? codigoNuevo();
  const tipo = opciones.tipo ?? 'PORCENTAJE';
  const valor = opciones.valor ?? (tipo === 'PORCENTAJE' ? '10' : '20.00');
  await ejecutarComo(
    'propietario',
    `INSERT INTO descuentos (id, academia_id, codigo, descripcion, tipo, valor, fecha_inicio, fecha_fin, usos_maximos, usos_por_alumno, plan_ids, activo,
                            creado_por, creado_en, actualizado_en)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5::tipo_descuento, $6::numeric, $7::date, $8::date, $9::int, $10::smallint, $11::uuid[], $12::boolean,
             $13::uuid, TIMESTAMPTZ '2026-11-01 08:00:00-05', TIMESTAMPTZ '2026-11-01 08:00:00-05')`,
    [
      id,
      academiaId,
      codigo,
      opciones.descripcion === undefined ? null : opciones.descripcion,
      tipo,
      valor,
      opciones.fechaInicio ?? '2026-01-01',
      opciones.fechaFin ?? '2026-12-31',
      opciones.usosMaximos ?? 100,
      opciones.usosPorAlumno === undefined ? null : opciones.usosPorAlumno,
      opciones.planIds === undefined || opciones.planIds === null ? null : [...opciones.planIds],
      opciones.activo ?? true,
      creadoPor,
    ],
    { academiaId },
  );
  return { id, academiaId, codigo, tipo, valor };
}

export interface FilaDescuento {
  id: string;
  academia_id: string;
  codigo: string;
  descripcion: string | null;
  tipo: string;
  valor: string;
  fecha_inicio: string;
  fecha_fin: string;
  usos_maximos: number;
  usos_por_alumno: number | null;
  plan_ids: string[] | null;
  activo: boolean;
  creado_por: string;
  creado_en: Date;
  actualizado_en: Date;
}

const COLUMNAS_DESCUENTO = `id, academia_id, codigo, descripcion, tipo::text AS tipo, valor::text AS valor, to_char(fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
  to_char(fecha_fin, 'YYYY-MM-DD') AS fecha_fin, usos_maximos::int AS usos_maximos, usos_por_alumno::int AS usos_por_alumno, plan_ids, activo, creado_por, creado_en, actualizado_en`;

/** Todos los códigos de una academia, del más antiguo al más nuevo. */
export async function leerDescuentos(academiaId: string): Promise<FilaDescuento[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_DESCUENTO} FROM descuentos WHERE academia_id = $1::uuid ORDER BY creado_en, codigo`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaDescuento[];
}

export async function leerDescuento(academiaId: string, id: string): Promise<FilaDescuento | undefined> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT ${COLUMNAS_DESCUENTO} FROM descuentos WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id],
    { academiaId },
  );
  return rows[0] as FilaDescuento | undefined;
}

/** Cambia columnas de un código como dueño (por ejemplo, vencerlo: `{ fecha_fin: '2026-11-01' }`). Los valores van tal cual al `SET`. */
export async function cambiarDescuento(
  academiaId: string,
  id: string,
  cambios: Record<string, string | number | boolean | null | readonly string[]>,
): Promise<void> {
  const columnas = Object.keys(cambios);
  const asignaciones = columnas.map((columna, i) => `${columna} = $${i + 3}`);
  await ejecutarComo(
    'propietario',
    `UPDATE descuentos SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id, ...columnas.map((columna) => cambios[columna])],
    { academiaId },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// El descuento aplicado en la matrícula y los usos (escritos aquí a partir de las definiciones de la spec)
// ---------------------------------------------------------------------------------------------------------------------

/** Escribe, como dueño, el descuento aplicado (las tres columnas) en una matrícula. */
export async function aplicarEnMatricula(
  academiaId: string,
  matriculaId: string,
  codigo: Pick<CodigoSembrado, 'id' | 'tipo' | 'valor'>,
): Promise<void> {
  await ejecutarComo(
    'propietario',
    `UPDATE matriculas SET descuento_id = $3::uuid, descuento_tipo = $4::tipo_descuento, descuento_valor = $5::numeric
      WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, matriculaId, codigo.id, codigo.tipo, codigo.valor],
    { academiaId },
  );
}

export interface DescuentoDeMatricula {
  id: string;
  alumno_id: string;
  estado: string;
  reserva_vence_en: Date | null;
  monto_calculado: string;
  monto_ajustado: string | null;
  motivo_ajuste: string | null;
  descuento_id: string | null;
  descuento_tipo: string | null;
  descuento_valor: string | null;
  actualizado_en: Date;
}

export async function leerMatriculaConDescuento(
  academiaId: string,
  matriculaId: string,
): Promise<DescuentoDeMatricula> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id, alumno_id, estado::text AS estado, reserva_vence_en, monto_calculado::text AS monto_calculado, monto_ajustado::text AS monto_ajustado,
            motivo_ajuste, descuento_id, descuento_tipo::text AS descuento_tipo, descuento_valor::text AS descuento_valor, actualizado_en
       FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, matriculaId],
    { academiaId },
  );
  expect(rows, `la matrícula ${matriculaId} existe`).toHaveLength(1);
  return rows[0] as DescuentoDeMatricula;
}

/** Todas las matrículas de la academia que llevan un descuento, de la más antigua a la más nueva. */
export async function matriculasConDescuento(academiaId: string): Promise<DescuentoDeMatricula[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id, alumno_id, estado::text AS estado, reserva_vence_en, monto_calculado::text AS monto_calculado, monto_ajustado::text AS monto_ajustado,
            motivo_ajuste, descuento_id, descuento_tipo::text AS descuento_tipo, descuento_valor::text AS descuento_valor, actualizado_en
       FROM matriculas WHERE academia_id = $1::uuid AND descuento_id IS NOT NULL ORDER BY creado_en, id`,
    [academiaId],
    { academiaId },
  );
  return rows as DescuentoDeMatricula[];
}

/**
 * Los usos de un código en un instante, con la definición de la spec: las matrículas de la academia con ese `descuento_id` que están `VIGENTE`, `FINALIZADA` o `RESERVADA`
 * con `reserva_vence_en` nula o posterior a `ahora`. Una `CANCELADA` o una `RESERVADA` vencida no es uso.
 */
export async function usosDelCodigo(
  academiaId: string,
  descuentoId: string,
  ahora: Date,
  alumnoId?: string,
): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM matriculas
      WHERE academia_id = $1::uuid AND descuento_id = $2::uuid AND ($4::uuid IS NULL OR alumno_id = $4::uuid)
        AND (estado IN ('VIGENTE', 'FINALIZADA') OR (estado = 'RESERVADA' AND (reserva_vence_en IS NULL OR reserva_vence_en > $3::timestamptz)))`,
    [academiaId, descuentoId, ahora, alumnoId ?? null],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

/** Siembra, como dueño, una matrícula ya pagada (`VIGENTE` o `FINALIZADA`) de un alumno de A con el código aplicado: un uso confirmado del código. */
export async function sembrarUsoDelCodigo(
  academiaId: string,
  matriculaId: string,
  codigo: Pick<CodigoSembrado, 'id' | 'tipo' | 'valor'>,
  estado: 'VIGENTE' | 'FINALIZADA' = 'VIGENTE',
): Promise<void> {
  await aplicarEnMatricula(academiaId, matriculaId, codigo);
  await ejecutarComo(
    'propietario',
    `UPDATE matriculas SET estado = $3::estado_matricula, reserva_vence_en = NULL WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, matriculaId, estado],
    { academiaId },
  );
}

/**
 * Siembra, como dueño, una matrícula pagada de otro mes de un alumno que ya existe (sin solicitud ni clases, como las de una renovación) con el código aplicado: un uso
 * suyo, `VIGENTE` o `FINALIZADA`.
 */
export async function sembrarUsoDeOtroMes(
  academiaId: string,
  alumnoId: string,
  planId: string,
  mes: { anio: number; mes: number },
  codigo: Pick<CodigoSembrado, 'id' | 'tipo' | 'valor'>,
  estado: 'VIGENTE' | 'FINALIZADA' = 'FINALIZADA',
): Promise<string> {
  const fila = await filaValida('matriculas', { alumnoId, planId });
  const dos = (n: number) => String(n).padStart(2, '0');
  const ultimo = new Date(Date.UTC(mes.anio, mes.mes, 0)).getUTCDate();
  const id = fila['id'] as string;
  await insertarFila('propietario', 'matriculas', academiaId, {
    ...fila,
    anio: mes.anio,
    mes: mes.mes,
    fecha_inicio: `${mes.anio}-${dos(mes.mes)}-01`,
    fecha_fin: `${mes.anio}-${dos(mes.mes)}-${dos(ultimo)}`,
    estado: 'VIGENTE',
  });
  await sembrarUsoDelCodigo(academiaId, id, codigo, estado);
  return id;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cuerpos y respuestas
// ---------------------------------------------------------------------------------------------------------------------

/** Un cuerpo válido de `crearDescuentoSchema` (un 10 % de todo 2026, 100 usos); `sobre` cambia o agrega campos y un valor `undefined` quita el campo. */
export function cuerpoDescuento(sobre: Objeto = {}): Objeto {
  const cuerpo: Objeto = {
    codigo: codigoNuevo(),
    tipo: 'PORCENTAJE',
    valor: '10',
    fechaInicio: '2026-01-01',
    fechaFin: '2026-12-31',
    usosMaximos: 100,
    usosPorAlumno: null,
    planIds: null,
    ...sobre,
  };
  for (const [clave, valor] of Object.entries(cuerpo)) if (valor === undefined) delete cuerpo[clave];
  return cuerpo;
}

/** El código de la respuesta (`codigo`) de una respuesta de error. */
export function codigoDe(respuesta: Pick<RespuestaApi, 'body'>): string | undefined {
  const codigo = respuesta.body?.['codigo'];
  return typeof codigo === 'string' ? codigo : undefined;
}

export function detallesDe(respuesta: Pick<RespuestaApi, 'body'>): Objeto {
  const detalles = respuesta.body?.['detalles'];
  return detalles !== null && typeof detalles === 'object' ? (detalles as Objeto) : {};
}

/** `[estado HTTP, código]`, para comparar con `toEqual([409, 'DESCUENTO_NO_APLICABLE'])`. */
export const resumen = (respuesta: Pick<RespuestaApi, 'status' | 'body'>): [number, string | undefined] => [
  respuesta.status,
  codigoDe(respuesta),
];

/** `[estado HTTP, código, motivo]` de un rechazo de código. */
export const resumenDeMotivo = (
  respuesta: Pick<RespuestaApi, 'status' | 'body'>,
): [number, string | undefined, unknown] => [respuesta.status, codigoDe(respuesta), detallesDe(respuesta)['motivo']];

/** Los campos de `detalles.errores` de una respuesta 400. */
export function camposConError(respuesta: Pick<RespuestaApi, 'body'>): string[] {
  const errores = detallesDe(respuesta)['errores'];
  return Array.isArray(errores) ? errores.map((error) => String((error as { campo?: unknown }).campo)) : [];
}

export interface DescuentoAplicadoApi {
  codigo: string;
  tipo: string;
  valor: string;
  totalSinDescuento: string;
  montoDescontado: string;
  total: string;
}

/** El `descuento` (de `descuentoAplicadoSchema`) que trae un objeto de una respuesta, o `undefined` si no trae la clave. */
export function descuentoDe(objeto: Objeto | null | undefined): DescuentoAplicadoApi | undefined {
  const valor = objeto?.['descuento'];
  return valor === undefined || valor === null ? undefined : (valor as DescuentoAplicadoApi);
}

/** El elemento `solicitud` de una respuesta `{ solicitud }` (el del panel de solicitudes). */
export function solicitudDeRespuesta(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): Objeto {
  const solicitud = respuesta.body?.['solicitud'];
  expect(
    solicitud,
    `la respuesta (HTTP ${respuesta.status}) no trae "solicitud": ${respuesta.texto.slice(0, 300)}`,
  ).toBeTruthy();
  return solicitud as Objeto;
}

/** Un monto de texto como un número comparable de céntimos (`"10"` y `"10.00"` dan lo mismo). */
export function aCentimosDeTexto(texto: unknown): bigint {
  const coincidencia = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(texto));
  if (!coincidencia) throw new Error(`Monto inválido en la respuesta: ${String(texto)}`);
  return BigInt(coincidencia[1] ?? '0') * 100n + BigInt((coincidencia[2] ?? '').padEnd(2, '0') || '0');
}

/** Comprueba un `descuento` aplicado: el código, el tipo, el valor (con o sin decimales) y los tres montos con dos decimales. */
export function comprobarDescuentoAplicado(
  descuento: DescuentoAplicadoApi | undefined,
  esperado: {
    codigo: string;
    tipo: TipoDeDescuento;
    valor: string;
    totalSinDescuento: string;
    montoDescontado: string;
    total: string;
  },
): void {
  expect(descuento, 'la respuesta trae `descuento`').toBeDefined();
  const real = descuento as DescuentoAplicadoApi;
  expect(Object.keys(real).sort()).toEqual(CLAVES_DEL_DESCUENTO_APLICADO);
  expect(real.codigo).toBe(esperado.codigo);
  expect(real.tipo).toBe(esperado.tipo);
  expect(aCentimosDeTexto(real.valor), 'el valor del código').toBe(aCentimosDeTexto(esperado.valor));
  expect(real.totalSinDescuento).toBe(esperado.totalSinDescuento);
  expect(real.montoDescontado).toBe(esperado.montoDescontado);
  expect(real.total).toBe(esperado.total);
}

// ---------------------------------------------------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------------------------------------------------

type Cliente = Pick<AppCarnet, 'http'>;

export const listarDescuentos = (ctx: Cliente, cookie: string | undefined): Promise<RespuestaApi> =>
  ctx.http.get(RUTA_DESCUENTOS, { cookie });

export const crearDescuentoApi = (ctx: Cliente, cookie: string | undefined, cuerpo: unknown): Promise<RespuestaApi> =>
  ctx.http.post(RUTA_DESCUENTOS, cuerpo, { cookie });

export const editarDescuento = (
  ctx: Cliente,
  cookie: string | undefined,
  id: string,
  cuerpo: unknown,
): Promise<RespuestaApi> => ctx.http.enviar('PATCH', rutaDescuento(id), { cookie, cuerpo });

export const aplicarEnRecepcion = (
  ctx: Cliente,
  cookie: string | undefined,
  solicitudId: string,
  codigo: unknown,
): Promise<RespuestaApi> =>
  ctx.http.enviar('PUT', rutaDescuentoDeSolicitud(solicitudId), { cookie, cuerpo: { codigo } });

export const quitarEnRecepcion = (
  ctx: Cliente,
  cookie: string | undefined,
  solicitudId: string,
): Promise<RespuestaApi> => ctx.http.enviar('DELETE', rutaDescuentoDeSolicitud(solicitudId), { cookie });

/** `POST /api/a/academia-a/inscripcion/cotizacion` con las clases de la semana y, si se da, un código. */
export function cotizarConCodigo(
  ctx: Cliente,
  esc: Pick<Escenario015, 'e'>,
  codigo?: unknown,
  opciones: { planId?: string; claseIds?: string[]; mes?: string; nombreCorto?: string } = {},
): Promise<RespuestaApi> {
  const cuerpo: Objeto = {
    ...cuerpoCotizacion(esc.e, { planId: opciones.planId, claseIds: opciones.claseIds }),
    ...(opciones.mes === undefined ? {} : { mes: opciones.mes }),
    ...(codigo === undefined ? {} : { codigoDescuento: codigo }),
  };
  return ctx.http.post(`/api/a/${opciones.nombreCorto ?? 'academia-a'}/inscripcion/cotizacion`, cuerpo);
}

export interface OpcionesDelEnvioConCodigo {
  /** El código que escribe la persona (por defecto, ninguno). */
  codigo?: unknown;
  /** El instante con el que se arma la cotización de referencia (por defecto, «ahora» de la prueba). */
  ahora?: Date;
  /** El descuento del código, para calcular el total que debe mostrarse (por defecto, ninguno: el total sin descuento). */
  descuento?: DescuentoDeReferencia;
  /** El plan (por defecto, el de A). */
  plan?: PlanDePrueba;
  /** Las clases (por defecto, lunes, miércoles y viernes de A). */
  clases?: readonly { id: string; dia_semana: number; hora_inicio: string }[];
  /** Cambios sobre el cuerpo (ver `variante` de `inscripciones.ts`). */
  sobre?: Objeto;
  /** Un `montoMostrado` distinto del calculado. */
  montoMostrado?: string;
}

/**
 * El cuerpo de un envío de inscripción de una persona nueva (DNI inventado) con `inscripcion.codigoDescuento` y el `montoMostrado` que corresponde (el total con descuento
 * calculado aquí de forma independiente), para el mes en curso en `ahora`.
 */
export async function cuerpoDeEnvioConCodigo(
  esc: Pick<Escenario015, 'e'>,
  opciones: OpcionesDelEnvioConCodigo = {},
): Promise<Objeto> {
  const plan = opciones.plan ?? esc.e.plan;
  const clases = opciones.clases ?? [esc.e.lunes, esc.e.miercoles, esc.e.viernes];
  const ahora = opciones.ahora ?? AHORA_015;
  const cotizacion = cotizacionEsperada(plan, clases, ahora);
  const total = totalesDeReferencia({
    precioPlan: cotizacion.precioPlan,
    clasesPorMes: cotizacion.clasesPorMes,
    clasesTotales: cotizacion.clasesTotales,
    descuento: opciones.descuento ?? null,
  }).total;
  const inscripcion: Objeto = { montoMostrado: opciones.montoMostrado ?? total };
  if (opciones.codigo !== undefined) inscripcion['codigoDescuento'] = opciones.codigo;
  return cuerpoInscripcion(esc.e, { plan, clases, ahora, sobre: variante({ inscripcion }, opciones.sobre ?? {}) });
}

/** `POST /api/a/academia-a/inscripcion` con un cuerpo (también con la sesión de recepción, para «Nueva inscripción»). */
export const enviarInscripcion = (
  ctx: Cliente,
  cuerpo: unknown,
  opciones: { cookie?: string; nombreCorto?: string } = {},
): Promise<RespuestaApi> =>
  ctx.http.post(`/api/a/${opciones.nombreCorto ?? 'academia-a'}/inscripcion`, cuerpo, { cookie: opciones.cookie });

// ---------------------------------------------------------------------------------------------------------------------
// Lecturas de los efectos
// ---------------------------------------------------------------------------------------------------------------------

/** La consulta pública de seguimiento por token (`POST /api/a/{nombreCorto}/solicitudes/consulta`). */
export const consultarSeguimiento = (ctx: Cliente, token: string, nombreCorto = 'academia-a'): Promise<RespuestaApi> =>
  ctx.http.post(`/api/a/${nombreCorto}/solicitudes/consulta`, { token });

/** La vista `solicitud` de una respuesta de seguimiento 200 (falla con el cuerpo recibido si no viene). */
export function vistaDeSeguimiento(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>): Objeto {
  const vista = respuesta.body?.['solicitud'];
  expect(
    vista,
    `el seguimiento (HTTP ${respuesta.status}) no trae "solicitud": ${respuesta.texto.slice(0, 300)}`,
  ).toBeTruthy();
  return vista as Objeto;
}

/** Los montos de los movimientos de caja de la academia, como texto, en el orden de creación. */
export async function montosDeMovimientos(academiaId: string): Promise<string[]> {
  return (await leerMovimientos(academiaId)).map((movimiento) => movimiento.monto);
}

/** Un instante de Lima (`AAAA-MM-DD`, `HH:MM[:SS.mmm]`). */
export const instanteDeLima = (fecha: string, hora: string): Date => enLima(fecha, hora);

/** Ninguna respuesta es un error del servidor (5xx) ni menciona un interbloqueo (`40P01`, `deadlock`). */
export function sinErroresDelServidor(respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[]): void {
  for (const respuesta of respuestas) {
    expect(respuesta.status, `HTTP ${respuesta.status}: ${respuesta.texto.slice(0, 300)}`).toBeLessThan(500);
    expect(respuesta.texto).not.toMatch(/40P01|deadlock|interbloqueo/i);
  }
}

/** Retiene con `SELECT … FOR UPDATE` las filas de los códigos indicados (en una sola sentencia, por `id`): quien los pida bloqueados queda esperando. */
export function retenerDescuentos(academiaId: string, ids: readonly string[]) {
  return async (retenedor: {
    consultar: (sql: string, parametros?: unknown[]) => Promise<Record<string, unknown>[]>;
  }): Promise<void> => {
    await retenedor.consultar(
      'SELECT id FROM descuentos WHERE academia_id = $1::uuid AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
      [academiaId, [...ids]],
    );
  };
}

/** Retiene con `SELECT … FOR UPDATE` la fila de la matrícula indicada. */
export function retenerMatricula(academiaId: string, matriculaId: string) {
  return async (retenedor: {
    consultar: (sql: string, parametros?: unknown[]) => Promise<Record<string, unknown>[]>;
  }): Promise<void> => {
    await retenedor.consultar('SELECT id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
      academiaId,
      matriculaId,
    ]);
  };
}
