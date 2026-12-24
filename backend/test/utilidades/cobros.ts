// spec: 039-cobro (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { ejecutarComo } from './base-datos';
import {
  aDosDecimales,
  codigoAleatorio,
  type FilaMatricula,
  filaValida,
  insertarFila,
  leerMatriculas,
  sha256,
  tokenAleatorio,
} from './inscripciones';
import { insertarHorariosDeClases } from './horarios';
import {
  type Columnas,
  ejecutarTransaccion,
  filaPagoValida,
  insertarPago,
  type MetodoDePago,
  sqlInsertarPago,
} from './pagos';
import { dniInventado } from './usuarios';

/**
 * Siembra y lectura de cobros de uno a doce meses (spec 039-cobro, 039b: «Tabla `cobros`»): la API de la 039b todavía crea cobros de un
 * mes, así que los de varios los escriben estas utilidades como dueño de las tablas. Solo SQL: no importan nada de la implementación.
 */

export interface Mes {
  anio: number;
  mes: number;
}

export function mesMas(desde: Mes, cantidad: number): Mes {
  const indice = desde.anio * 12 + (desde.mes - 1) + cantidad;
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
}

export const textoDeMes = (mes: Mes): string => `${mes.anio}-${String(mes.mes).padStart(2, '0')}`;

/** Precio por los meses, hacia arriba al sol y una sola vez (criterio 1), en céntimos enteros. */
export function totalDeMeses(precioPlan: string, meses: number): string {
  const [enteros = '0', decimales = ''] = precioPlan.split('.');
  const centimos = BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0').slice(0, 2));
  return `${((centimos * BigInt(meses) + 99n) / 100n).toString()}.00`;
}

export interface FilaCobro {
  id: string;
  academia_id: string;
  alumno_id: string;
  plan_id: string;
  solicitud_id: string | null;
  anio: number;
  mes: number;
  meses: number;
  precio_plan: string;
  monto_calculado: string;
  monto_ajustado: string | null;
  motivo_ajuste: string | null;
  ajustado_por: string | null;
  ajustado_en: Date | null;
}

export async function leerCobros(academiaId: string): Promise<FilaCobro[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT id, academia_id, alumno_id, plan_id, solicitud_id, anio::int AS anio, mes::int AS mes, meses::int AS meses,
            precio_plan::text AS precio_plan, monto_calculado::text AS monto_calculado, monto_ajustado::text AS monto_ajustado,
            motivo_ajuste, ajustado_por, ajustado_en
       FROM cobros WHERE academia_id = $1::uuid ORDER BY creado_en, id`,
    [academiaId],
    { academiaId },
  );
  return rows as FilaCobro[];
}

export async function cobroDeMatricula(academiaId: string, matriculaId: string): Promise<string> {
  const { rows } = await ejecutarComo(
    'propietario',
    'SELECT cobro_id::text AS id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid',
    [academiaId, matriculaId],
    { academiaId },
  );
  return (rows[0] as { id: string }).id;
}

/** Las matrículas de un cobro, del primer mes al último. */
export async function matriculasDelCobro(academiaId: string, cobroId: string): Promise<FilaMatricula[]> {
  return (await leerMatriculas(academiaId))
    .filter((matricula) => matricula.cobro_id === cobroId)
    .sort((a, b) => a.anio * 12 + a.mes - (b.anio * 12 + b.mes));
}

export type EstadoDeSiembra = 'RESERVADA' | 'VIGENTE' | 'CANCELADA' | 'FINALIZADA';

export interface OpcionesDeCobro {
  academiaId: string;
  planId: string;
  /** El horario de cada mes; `clasesPorMes` lo cambia para el mes `i` (0 es el primero). */
  claseIds: readonly string[];
  clasesPorMes?: Readonly<Record<number, readonly string[]>>;
  desde: Mes;
  meses: number;
  precioPlan?: string;
  ajuste?: { monto: string; por: string; motivo?: string };
  /** Sin solicitud es una renovación (sin vencimiento ni seguimiento). */
  conSolicitud?: boolean;
  /** El estado de las matrículas (todas iguales); por defecto, `RESERVADA`. */
  estado?: EstadoDeSiembra;
  estadoSolicitud?: 'PENDIENTE_PAGO' | 'CONFIRMADA' | 'CANCELADA' | 'VENCIDA';
  reservaVenceEn?: Date | null;
  alumnoId?: string;
  estadoAlumno?: string;
  nombres?: string;
  apellidos?: string;
  dni?: string;
  clasesTotales?: number;
  creadoEn?: Date;
  ipOrigen?: string;
}

export interface CobroSembrado {
  academiaId: string;
  cobroId: string;
  alumnoId: string;
  dni: string;
  solicitudId: string;
  codigo: string;
  token: string;
  matriculaIds: string[];
  meses: Mes[];
  /** Lo que hay que cobrar: el ajuste o precio por meses. */
  total: string;
}

const T_SIEMBRA = new Date('2026-12-28T15:00:00.000Z');
/** Los pagos sembrados son anteriores a «ahora» (28/12 a las 10:00 de Lima): las 09:55. */
const INSTANTE_DEL_PAGO = new Date('2026-12-28T14:55:00.000Z');

/**
 * Siembra un cobro completo: alumno (si no se da), solicitud (inscripción), el cobro y sus `meses` matrículas seguidas con su horario.
 * Las matrículas y el cobro se escriben en una sola sentencia: un cobro incompleto no puede confirmarse en la base.
 */
export async function sembrarCobro(o: OpcionesDeCobro): Promise<CobroSembrado> {
  const conSolicitud = o.conSolicitud ?? true;
  const estado = o.estado ?? 'RESERVADA';
  const creado = o.creadoEn ?? T_SIEMBRA;
  const precio = o.precioPlan ?? '100.00';
  const calculado = totalDeMeses(precio, o.meses);
  const meses = Array.from({ length: o.meses }, (_, i) => mesMas(o.desde, i));
  const dni = o.dni ?? dniInventado();
  let alumnoId = o.alumnoId;
  if (alumnoId === undefined) {
    alumnoId = randomUUID();
    await insertarFila('propietario', 'alumnos', o.academiaId, {
      ...(await filaValida('alumnos', {})),
      id: alumnoId,
      dni,
      nombres: o.nombres ?? 'Ana',
      apellidos: o.apellidos ?? 'Torres Vela',
      estado: o.estadoAlumno ?? (conSolicitud ? 'CLIENTE' : 'ALUMNO_ACTIVO'),
      creado_en: creado,
      actualizado_en: creado,
    });
  }
  const solicitudId = conSolicitud ? randomUUID() : null;
  const codigo = codigoAleatorio();
  const token = tokenAleatorio();
  const porDefecto = { RESERVADA: 'PENDIENTE_PAGO', CANCELADA: 'PENDIENTE_PAGO' } as const;
  if (solicitudId !== null) {
    await insertarFila('propietario', 'solicitudes_inscripcion', o.academiaId, {
      id: solicitudId,
      alumno_id: alumnoId,
      codigo,
      token_hash: sha256(token),
      clave_idempotencia: randomUUID(),
      estado:
        o.estadoSolicitud ?? (estado === 'VIGENTE' || estado === 'FINALIZADA' ? 'CONFIRMADA' : porDefecto[estado]),
      ip_origen: o.ipOrigen ?? '198.51.100.9',
      creado_en: creado,
      actualizado_en: creado,
    });
    for (const tipo of ['DATOS_PERSONALES', 'DESLINDE']) {
      await insertarFila('propietario', 'consentimientos', o.academiaId, {
        ...(await filaValida('consentimientos', { alumnoId, solicitudId })),
        tipo,
      });
    }
  }
  const cobroId = randomUUID();
  const matriculaIds = meses.map(() => randomUUID());
  const reservada = estado === 'RESERVADA';
  const vence =
    reservada && conSolicitud
      ? o.reservaVenceEn === undefined
        ? new Date(creado.getTime() + 24 * 60 * 60 * 1000)
        : o.reservaVenceEn
      : null;
  await ejecutarComo(
    'propietario',
    `WITH c AS (
       INSERT INTO cobros (id, academia_id, alumno_id, plan_id, solicitud_id, anio, mes, meses, precio_plan, monto_calculado,
                           monto_ajustado, motivo_ajuste, ajustado_por, ajustado_en, creado_en, actualizado_en)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::smallint, $7::smallint, $8::smallint, $9::numeric, $10::numeric,
               $11::numeric, $12::text, $13::uuid, $14::timestamptz, $15::timestamptz, $15::timestamptz)
       RETURNING id)
     INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales,
                             clases_usadas, estado, reserva_vence_en, creado_en, actualizado_en)
     SELECT x.id, $2::uuid, $3::uuid, $4::uuid, c.id, x.anio, x.mes, make_date(x.anio, x.mes, 1),
            (make_date(x.anio, x.mes, 1) + interval '1 month' - interval '1 day')::date, $19::smallint, 0, $20::estado_matricula,
            $21::timestamptz, $15::timestamptz, $15::timestamptz
       FROM c, unnest($16::uuid[], $17::int[], $18::int[]) AS x(id, anio, mes)`,
    [
      cobroId,
      o.academiaId,
      alumnoId,
      o.planId,
      solicitudId,
      o.desde.anio,
      o.desde.mes,
      o.meses,
      precio,
      calculado,
      o.ajuste?.monto ?? null,
      o.ajuste ? (o.ajuste.motivo ?? 'Rebaja por hermanos') : null,
      o.ajuste?.por ?? null,
      o.ajuste ? creado : null,
      creado,
      matriculaIds,
      meses.map((m) => m.anio),
      meses.map((m) => m.mes),
      o.clasesTotales ?? 4,
      // Las clases de una matrícula cerrada no se insertan: se siembra abierta y pasa a su estado final.
      reservada ? 'RESERVADA' : 'VIGENTE',
      vence,
    ],
    { academiaId: o.academiaId },
  );
  for (const [i, matriculaId] of matriculaIds.entries()) {
    await insertarHorariosDeClases(o.academiaId, matriculaId, o.clasesPorMes?.[i] ?? o.claseIds);
  }
  if (estado === 'CANCELADA' || estado === 'FINALIZADA') await fijarEstado(o.academiaId, cobroId, estado);
  return {
    academiaId: o.academiaId,
    cobroId,
    alumnoId,
    dni,
    solicitudId: solicitudId ?? '',
    codigo,
    token,
    matriculaIds,
    meses,
    total: o.ajuste ? aDosDecimales(o.ajuste.monto) : calculado,
  };
}

async function fijarEstado(academiaId: string, cobroId: string, estado: EstadoDeSiembra): Promise<void> {
  await ejecutarComo(
    'propietario',
    `UPDATE matriculas SET estado = $3::estado_matricula, reserva_vence_en = NULL WHERE academia_id = $1::uuid AND cobro_id = $2::uuid`,
    [academiaId, cobroId, estado],
    { academiaId },
  );
}

export interface PagoSembradoDeCobro {
  pagoId: string;
}

/** Un Yape en verificación del cobro: las matrículas quedan `RESERVADA` sin vencimiento (RN-28). */
export async function sembrarPagoPendiente(
  c: CobroSembrado,
  opciones: { metodo?: Exclude<MetodoDePago, 'EFECTIVO'>; concepto?: string; fechaOperacion?: string } = {},
): Promise<PagoSembradoDeCobro> {
  await ejecutarComo(
    'propietario',
    'UPDATE matriculas SET reserva_vence_en = NULL WHERE academia_id = $1::uuid AND cobro_id = $2::uuid',
    [c.academiaId, c.cobroId],
    { academiaId: c.academiaId },
  );
  const instante = INSTANTE_DEL_PAGO;
  const fila = filaDelCobro(
    c,
    opciones.metodo ?? 'YAPE',
    'PENDIENTE_VERIFICACION',
    {
      concepto: opciones.concepto ?? (c.solicitudId === '' ? 'MENSUALIDAD' : 'INSCRIPCION'),
      fecha_operacion: opciones.fechaOperacion ?? '2026-12-28',
      registrado_en: instante,
      creado_en: instante,
      actualizado_en: instante,
    },
    undefined,
  );
  await insertarPago('propietario', c.academiaId, fila);
  return { pagoId: fila['id'] as string };
}

/** Un Yape rechazado: las matrículas del cobro quedan `CANCELADA` y la solicitud sigue `PENDIENTE_PAGO`. */
export async function sembrarPagoRechazado(c: CobroSembrado, verificadoPor: string): Promise<PagoSembradoDeCobro> {
  await fijarEstado(c.academiaId, c.cobroId, 'CANCELADA');
  const instante = INSTANTE_DEL_PAGO;
  const fila = filaDelCobro(
    c,
    'YAPE',
    'RECHAZADO',
    {
      concepto: c.solicitudId === '' ? 'MENSUALIDAD' : 'INSCRIPCION',
      fecha_operacion: '2026-12-28',
      registrado_en: instante,
      verificado_en: new Date(instante.getTime() + 60_000),
      creado_en: instante,
      actualizado_en: instante,
    },
    verificadoPor,
  );
  await insertarPago('propietario', c.academiaId, fila);
  return { pagoId: fila['id'] as string };
}

/** Un pago `CONFIRMADO` del cobro con su movimiento en la caja dada (la de quien cobra), en una sola transacción. */
export async function sembrarPagoConfirmado(
  c: CobroSembrado,
  datos: { cajaId: string; usuarioId: string; metodo?: MetodoDePago; registradoEn?: Date; numeroTicket?: number },
): Promise<PagoSembradoDeCobro> {
  const metodo = datos.metodo ?? 'EFECTIVO';
  const instante = datos.registradoEn ?? INSTANTE_DEL_PAGO;
  const concepto = c.solicitudId === '' ? 'MENSUALIDAD' : 'INSCRIPCION';
  const fila = filaDelCobro(
    c,
    metodo,
    'CONFIRMADO',
    {
      concepto,
      numero_ticket: datos.numeroTicket ?? (await siguienteTicket(c.academiaId)),
      registrado_en: instante,
      verificado_en: instante,
      creado_en: instante,
      actualizado_en: instante,
    },
    datos.usuarioId,
  );
  const { sql, valores } = sqlInsertarPago(c.academiaId, fila);
  await ejecutarTransaccion('propietario', { academiaId: c.academiaId }, [
    {
      sql: `INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, alumno_id, pago_id,
                                          registrado_por, registrado_en)
            SELECT $1::uuid, $2::uuid, $3::uuid, coalesce(max(numero), 0) + 1, 'INGRESO', $4::concepto_movimiento_caja,
                   $5::metodo_pago, $6::numeric, $7::uuid, $8::uuid, $9::uuid, $10::timestamptz
              FROM movimientos_caja WHERE academia_id = $2::uuid AND caja_id = $3::uuid`,
      valores: [
        randomUUID(),
        c.academiaId,
        datos.cajaId,
        concepto,
        metodo,
        c.total,
        c.alumnoId,
        fila['id'],
        datos.usuarioId,
        instante.toISOString(),
      ],
    },
    { sql, valores },
  ]);
  return { pagoId: fila['id'] as string };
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

function filaDelCobro(
  c: CobroSembrado,
  metodo: MetodoDePago,
  estado: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO',
  sobre: Columnas,
  usuarioId: string | undefined,
): Columnas {
  return filaPagoValida(
    c.academiaId,
    { alumnoId: c.alumnoId, matriculaId: c.matriculaIds[0] as string, usuarioId },
    { metodo, estado, monto: c.total },
    sobre,
  );
}
