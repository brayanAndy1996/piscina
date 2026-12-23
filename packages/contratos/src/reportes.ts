import { z } from 'zod';
import {
  diaDeCalendario,
  fechaDeDiaDeCalendario,
  MENSAJE_RANGO_INVERTIDO,
  estadoCajaSchema,
  conceptoMovimientoSchema,
  metodoPagoSchema,
  resultadoCierreSchema,
} from './caja';
import { normalizarCodigoDescuento, tipoDescuentoSchema } from './descuentos';
import { montoConSignoSchema, montoDeLecturaSchema } from './dinero';
import { esBisiesto, fechaSchema } from './horario';
import { mesSchema } from './inscripcion';

/**
 * Reportes de dinero (spec 033, entrega 033a: R1 «Ingresos y finanzas», R2 «Ingresos diarios», R3 «Cierres de caja» y las opciones de filtro; entrega 033b: R8 «Pagos por
 * Yape y transferencia», R9 «Uso de descuentos» y R14 «Pagos a entrenadores»). Los esquemas son
 * estrictos en todos los niveles: una consulta con un parámetro de más (también `academiaId`), repetido o con forma inválida es un 400 (criterio 4), y una respuesta
 * solo lleva lo que dice la sección «Contrato» (criterio 9): de una persona, nombres y apellidos; nunca el DNI, datos de contacto, médicos ni del apoderado.
 * Los montos viajan como texto con dos decimales y se suman con `Decimal` en la API: nunca con coma flotante.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Comunes
// ---------------------------------------------------------------------------------------------------------------------

/** Los seis reportes de dinero, en el orden de la tabla del criterio 1 (la 033a trae los tres primeros y la 033b, los tres últimos). */
export const NOMBRES_DE_REPORTE = [
  'INGRESOS',
  'INGRESOS_DIARIOS',
  'CIERRES_CAJA',
  'PAGOS_YAPE_TRANSFERENCIA',
  'DESCUENTOS',
  'PAGOS_ENTRENADORES',
] as const;
export const nombreDeReporteSchema = z.enum(NOMBRES_DE_REPORTE);
export type NombreDeReporte = z.infer<typeof nombreDeReporteSchema>;

/** El tope de filas de detalle de un reporte (criterio 12, P4): pasado ese tope, la API responde 422 y nunca corta en silencio. */
export const TOPE_DE_FILAS_DE_REPORTE = 5000;
export const MENSAJE_REPORTE_DEMASIADO_GRANDE =
  'El reporte tiene más de 5 000 filas. Elige un periodo más corto o descárgalo en partes.';

/** El alcance con el que se lee un reporte (criterio 1): el administrador, `TODO`; la secretaria, `SU_CAJA`. */
export const ALCANCES_DE_REPORTE = ['TODO', 'SU_CAJA'] as const;
export const alcanceDeReporteSchema = z.enum(ALCANCES_DE_REPORTE);
export type AlcanceDeReporte = z.infer<typeof alcanceDeReporteSchema>;

/** Los conceptos de los ingresos (siempre los cuatro y en este orden, criterio 18) y los de los egresos (criterio 20). */
export const CONCEPTOS_DE_INGRESO_DE_REPORTE = ['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR', 'AJUSTE'] as const;
export const CONCEPTOS_DE_EGRESO_DE_REPORTE = ['EGRESO_MENOR', 'PAGO_ENTRENADOR', 'AJUSTE'] as const;
export const conceptoDeIngresoDeReporteSchema = z.enum(CONCEPTOS_DE_INGRESO_DE_REPORTE);
export const conceptoDeEgresoDeReporteSchema = z.enum(CONCEPTOS_DE_EGRESO_DE_REPORTE);
export type ConceptoDeIngresoDeReporte = z.infer<typeof conceptoDeIngresoDeReporteSchema>;
export type ConceptoDeEgresoDeReporte = z.infer<typeof conceptoDeEgresoDeReporteSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// El rango (criterio 10)
// ---------------------------------------------------------------------------------------------------------------------

export const FECHA_MINIMA_DE_REPORTE = '2000-01-01';
export const MESES_MAXIMOS_DE_REPORTE = 12;
export const MENSAJE_FECHA_ANTERIOR_A_2000 = 'La fecha no puede ser anterior al 01/01/2000.';
export const MENSAJE_FECHA_FUTURA_DE_REPORTE = 'La fecha no puede ser posterior a hoy.';
export const MENSAJE_PERIODO_DE_12_MESES = 'El periodo no puede pasar de 12 meses. Consulta o exporta en partes.';
export const MENSAJE_MES_ANTERIOR_A_2000 = 'El mes no puede ser anterior a enero de 2000.';
export const MENSAJE_MES_FUTURO_DE_REPORTE = 'El mes no puede ser posterior al mes de hoy.';
export const MENSAJE_MESES_INVERTIDOS = 'El mes inicial no puede ser posterior al final.';

const rellenar = (numero: number, largo: number): string => String(numero).padStart(largo, '0');

const DIAS_POR_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** La fecha `AAAA-MM-DD` de `fecha` más `meses` meses de calendario; si el día no existe en el mes de llegada, el último día de ese mes (como `addMonths` de `date-fns`). */
export function sumarMesesAUnaFecha(fecha: string, meses: number): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  const indice = anio * 12 + (mes - 1) + meses;
  const anioNuevo = Math.floor(indice / 12);
  const mesNuevo = (indice % 12) + 1;
  const ultimo = mesNuevo === 2 && esBisiesto(anioNuevo) ? 29 : (DIAS_POR_MES[mesNuevo - 1] ?? 31);
  return `${rellenar(anioNuevo, 4)}-${rellenar(mesNuevo, 2)}-${rellenar(Math.min(dia, ultimo), 2)}`;
}

/** El último día que admite un periodo que empieza en `desde`: `desde` más 12 meses menos un día (`2026-01-01` llega al `2026-12-31`; `2026-01-31`, al `2027-01-30`). */
export function ultimoDiaDelPeriodo(desde: string): string {
  return fechaDeDiaDeCalendario(diaDeCalendario(sumarMesesAUnaFecha(desde, MESES_MAXIMOS_DE_REPORTE)) - 1);
}

/** El mensaje de error del rango de días (criterio 10 b y c), o `null` si vale. Las dos fechas ya deben ser válidas. Los dos errores se informan en el campo `desde`. */
export function mensajeDelRangoDeReporte(desde: string, hasta: string): string | null {
  if (desde > hasta) return MENSAJE_RANGO_INVERTIDO;
  if (hasta > ultimoDiaDelPeriodo(desde)) return MENSAJE_PERIODO_DE_12_MESES;
  return null;
}

/**
 * El rango que se aplica (criterio 10 a), con `hoy` (la fecha de hoy en Lima) para lo que falte: sin `hasta`, hoy; sin `desde`, el día 1 del mes de `hasta` o, con `unSoloDia`
 * (R2), el mismo `hasta`. No valida nada: `errorDelRangoDeReporte` lo hace.
 */
export function rangoDeReporte(
  filtro: { readonly desde?: string | undefined; readonly hasta?: string | undefined },
  hoy: string,
  opciones: { readonly unSoloDia?: boolean } = {},
): { desde: string; hasta: string } {
  const hasta = filtro.hasta ?? hoy;
  const desde = filtro.desde ?? (opciones.unSoloDia === true ? hasta : `${hasta.slice(0, 7)}-01`);
  return { desde, hasta };
}

/** El primer error del rango ya resuelto: `hasta` posterior a hoy (en `hasta`), o el del rango (en `desde`). `null` si vale. */
export function errorDelRangoDeReporte(
  rango: { readonly desde: string; readonly hasta: string },
  hoy: string,
): { campo: 'desde' | 'hasta'; mensaje: string } | null {
  if (rango.hasta > hoy) return { campo: 'hasta', mensaje: MENSAJE_FECHA_FUTURA_DE_REPORTE };
  const mensaje = mensajeDelRangoDeReporte(rango.desde, rango.hasta);
  return mensaje === null ? null : { campo: 'desde', mensaje };
}

/** Los meses `AAAA-MM` de `desde` a `hasta`, contando los dos. */
function mesesContados(desde: string, hasta: string): number {
  const cuenta = (mes: string) => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7));
  return cuenta(hasta) - cuenta(desde) + 1;
}

/** El mensaje de error del rango de meses de R14 (criterio 10 d), o `null` si vale: como mucho 12 meses contando los dos. Los dos errores se informan en `desde`. */
export function mensajeDelRangoDeMeses(desde: string, hasta: string): string | null {
  if (desde > hasta) return MENSAJE_MESES_INVERTIDOS;
  if (mesesContados(desde, hasta) > MESES_MAXIMOS_DE_REPORTE) return MENSAJE_PERIODO_DE_12_MESES;
  return null;
}

/** El rango de meses que se aplica (criterio 10 d): sin `hasta`, el mes de hoy (`AAAA-MM`); sin `desde`, igual a `hasta`. */
export function rangoDeMesesDeReporte(
  filtro: { readonly desde?: string | undefined; readonly hasta?: string | undefined },
  mesDeHoy: string,
): { desde: string; hasta: string } {
  const hasta = filtro.hasta ?? mesDeHoy;
  return { desde: filtro.desde ?? hasta, hasta };
}

/** El primer error del rango de meses ya resuelto: `hasta` posterior al mes de hoy (en `hasta`), o el del rango (en `desde`). */
export function errorDelRangoDeMesesDeReporte(
  rango: { readonly desde: string; readonly hasta: string },
  mesDeHoy: string,
): { campo: 'desde' | 'hasta'; mensaje: string } | null {
  if (rango.hasta > mesDeHoy) return { campo: 'hasta', mensaje: MENSAJE_MES_FUTURO_DE_REPORTE };
  const mensaje = mensajeDelRangoDeMeses(rango.desde, rango.hasta);
  return mensaje === null ? null : { campo: 'desde', mensaje };
}

/**
 * Una fecha de la consulta: un solo error por campo (con el formato mal escrito, `fechaSchema` diría también que la fecha no existe), una fecha que existe y no anterior al
 * `2000-01-01`. Un texto vacío, un arreglo (parámetro repetido), un objeto y `null` fallan en el primer paso.
 */
export const fechaDeReporteSchema = z
  .string('La fecha debe ser un texto AAAA-MM-DD.')
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha debe tener el formato AAAA-MM-DD.', abort: true })
  .pipe(fechaSchema)
  .refine((fecha) => fecha >= FECHA_MINIMA_DE_REPORTE, { message: MENSAJE_FECHA_ANTERIOR_A_2000 });

/** Un mes de la consulta de R14 (`AAAA-MM`), no anterior a `2000-01`. */
export const mesDeReporteSchema = z
  .string('El mes debe ser un texto AAAA-MM.')
  .regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, { message: 'El mes debe tener el formato AAAA-MM.', abort: true })
  .pipe(mesSchema)
  .refine((mes) => mes >= FECHA_MINIMA_DE_REPORTE.slice(0, 7), { message: MENSAJE_MES_ANTERIOR_A_2000 });

type ConRango = { desde?: string | undefined; hasta?: string | undefined };

/** Si los dos extremos vienen y son fechas válidas, comprueba el rango (error en `desde`). Con un solo valor, el otro sale del valor por omisión y lo comprueba la API con el reloj. */
function comprobarElRango(filtro: ConRango, contexto: z.core.$RefinementCtx): void {
  if (!fechaSchema.safeParse(filtro.desde).success || !fechaSchema.safeParse(filtro.hasta).success) return;
  const mensaje = mensajeDelRangoDeReporte(filtro.desde as string, filtro.hasta as string);
  if (mensaje !== null) contexto.addIssue({ code: 'custom', path: ['desde'], message: mensaje });
}

// ---------------------------------------------------------------------------------------------------------------------
// Las consultas (estrictas): R1, R2, R3 y las opciones
// ---------------------------------------------------------------------------------------------------------------------

/** El código de un filtro: se normaliza como en la 015 (mayúsculas, sin espacios); uno que no cumple `A`–`Z` y `0`–`9` de 4 a 20 es un error en `codigo` (criterio 22). */
export const codigoDeReporteSchema = z.string('El código debe ser un texto.').transform((texto, contexto) => {
  const normalizado = normalizarCodigoDescuento(texto);
  if (normalizado === null) {
    contexto.addIssue({
      code: 'custom',
      message: 'El código debe tener de 4 a 20 letras o números, sin tildes ni símbolos.',
    });
    return z.NEVER;
  }
  return normalizado;
});

const personaIdSchema = z.uuid('La persona no es válida.');

/** `GET /api/reportes/ingresos` (R1, criterios 4, 10, 16 y 22). */
export const consultaIngresosSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    metodo: metodoPagoSchema.optional(),
    concepto: conceptoMovimientoSchema.optional(),
    planId: z.uuid('El plan no es válido.').optional(),
    personaId: personaIdSchema.optional(),
    codigo: codigoDeReporteSchema.optional(),
  })
  .superRefine(comprobarElRango);
export type ConsultaIngresos = z.infer<typeof consultaIngresosSchema>;

/** `GET /api/reportes/ingresos-diarios` (R2) y `GET /api/reportes/cierres-caja` (R3): el rango y la persona. */
export const consultaDeCajasSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    personaId: personaIdSchema.optional(),
  })
  .superRefine(comprobarElRango);
export type ConsultaDeCajas = z.infer<typeof consultaDeCajasSchema>;
export const consultaIngresosDiariosSchema = consultaDeCajasSchema;
export const consultaCierresCajaSchema = consultaDeCajasSchema;

/** Los estados de un pago que lista R8 (criterio 27): los que siguen sin confirmar. Un pago `CONFIRMADO` ya está en R1 y R2. */
export const ESTADOS_DE_PAGO_DE_REPORTE = ['PENDIENTE_VERIFICACION', 'RECHAZADO'] as const;
export const estadoDePagoDeReporteSchema = z.enum(ESTADOS_DE_PAGO_DE_REPORTE, 'El estado no es válido.');
export type EstadoDePagoDeReporte = z.infer<typeof estadoDePagoDeReporteSchema>;

/** `GET /api/reportes/pagos-yape-transferencia` (R8, criterios 4, 10 y 27): el rango de días y el estado opcional. */
export const consultaPagosYapeTransferenciaSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    estado: estadoDePagoDeReporteSchema.optional(),
  })
  .superRefine(comprobarElRango);
export type ConsultaPagosYapeTransferencia = z.infer<typeof consultaPagosYapeTransferenciaSchema>;

/** `GET /api/reportes/descuentos` (R9, criterios 4, 10, 22 y 29): el rango de días y el código opcional, normalizado como en la 015. */
export const consultaDescuentosSchema = z
  .strictObject({
    desde: fechaDeReporteSchema.optional(),
    hasta: fechaDeReporteSchema.optional(),
    codigo: codigoDeReporteSchema.optional(),
  })
  .superRefine(comprobarElRango);
export type ConsultaDescuentos = z.infer<typeof consultaDescuentosSchema>;

/** Si los dos meses vienen y son válidos, comprueba el rango de meses (error en `desde`). Con uno solo, el otro sale del valor por omisión y lo comprueba la API con el reloj. */
function comprobarElRangoDeMeses(filtro: ConRango, contexto: z.core.$RefinementCtx): void {
  if (!mesDeReporteSchema.safeParse(filtro.desde).success || !mesDeReporteSchema.safeParse(filtro.hasta).success)
    return;
  const mensaje = mensajeDelRangoDeMeses(filtro.desde as string, filtro.hasta as string);
  if (mensaje !== null) contexto.addIssue({ code: 'custom', path: ['desde'], message: mensaje });
}

/** `GET /api/reportes/pagos-entrenadores` (R14, criterios 4, 10 d y 31): el rango de meses `AAAA-MM` y el entrenador opcional. */
export const consultaPagosEntrenadoresSchema = z
  .strictObject({
    desde: mesDeReporteSchema.optional(),
    hasta: mesDeReporteSchema.optional(),
    entrenadorId: z.uuid('El entrenador no es válido.').optional(),
  })
  .superRefine(comprobarElRangoDeMeses);
export type ConsultaPagosEntrenadores = z.infer<typeof consultaPagosEntrenadoresSchema>;

/** `GET /api/reportes/opciones` no recibe ningún parámetro (criterio 40): cualquiera, también repetido o vacío, es un 400. */
export const consultaOpcionesSchema = z.strictObject({});
export type ConsultaOpciones = z.infer<typeof consultaOpcionesSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Las respuestas
// ---------------------------------------------------------------------------------------------------------------------

const cantidadSchema = z.number('Debe ser un número.').int().nonnegative();

/** Una persona de una fila: nunca lleva el DNI ni datos de contacto (criterio 9). */
export const personaDeReporteSchema = z.strictObject({ nombres: z.string(), apellidos: z.string() });
export type PersonaDeReporte = z.infer<typeof personaDeReporteSchema>;

const FORMA_DE_MONTOS = {
  efectivo: montoDeLecturaSchema,
  yape: montoDeLecturaSchema,
  transferencia: montoDeLecturaSchema,
  total: montoDeLecturaSchema,
  cantidad: cantidadSchema,
} as const;

/** `{ efectivo, yape, transferencia, total, cantidad }`: los ingresos de un periodo por método. */
export const montosDeReporteSchema = z.strictObject(FORMA_DE_MONTOS);
export type MontosDeReporte = z.infer<typeof montosDeReporteSchema>;

const tresMetodosSchema = z.strictObject({
  efectivo: montoDeLecturaSchema,
  yape: montoDeLecturaSchema,
  transferencia: montoDeLecturaSchema,
});

const cabeceraDe = <R extends NombreDeReporte, F extends z.ZodType, P extends z.ZodType = typeof fechaSchema>(
  reporte: R,
  filtros: F,
  periodo: P = fechaSchema as unknown as P,
) => ({
  reporte: z.literal(reporte),
  /** El rango aplicado: días `AAAA-MM-DD`; en R14, meses `AAAA-MM`. */
  desde: periodo,
  hasta: periodo,
  /** El «ahora» de la lectura, ISO 8601. */
  generadoEn: z.iso.datetime(),
  alcance: alcanceDeReporteSchema,
  /** Los filtros aplicados, o `null` si no hay ninguno. */
  filtros: filtros.nullable(),
});

const filtrosDeIngresosSchema = z.strictObject({
  metodo: metodoPagoSchema.optional(),
  concepto: conceptoMovimientoSchema.optional(),
  planId: z.uuid().optional(),
  personaId: z.uuid().optional(),
  codigo: z.string().optional(),
});
const filtrosDeCajasSchema = z.strictObject({ personaId: z.uuid().optional() });
export type FiltrosDeIngresos = z.infer<typeof filtrosDeIngresosSchema>;
export type FiltrosDeCajas = z.infer<typeof filtrosDeCajasSchema>;

/** R1 · Ingresos y finanzas (criterios 16 a 22). */
export const respuestaIngresosSchema = z.strictObject({
  ...cabeceraDe('INGRESOS', filtrosDeIngresosSchema),
  ingresos: z.strictObject({
    total: montosDeReporteSchema,
    porConcepto: z.array(z.strictObject({ concepto: conceptoDeIngresoDeReporteSchema, ...FORMA_DE_MONTOS })),
  }),
  porDia: z.array(z.strictObject({ fecha: fechaSchema, ...FORMA_DE_MONTOS })),
  porSemana: z.array(z.strictObject({ desde: fechaSchema, hasta: fechaSchema, ...FORMA_DE_MONTOS })),
  porMes: z.array(z.strictObject({ mes: mesSchema, desde: fechaSchema, hasta: fechaSchema, ...FORMA_DE_MONTOS })),
  descuentos: z.strictObject({
    cantidad: cantidadSchema,
    totalSinDescuento: montoDeLecturaSchema,
    montoDescontado: montoDeLecturaSchema,
    totalCobrado: montoDeLecturaSchema,
  }),
  /** `null` si el filtro hace que los egresos no apliquen (criterio 20). */
  egresos: z
    .strictObject({
      total: montoDeLecturaSchema,
      porConcepto: z.array(
        z.strictObject({
          concepto: conceptoDeEgresoDeReporteSchema,
          monto: montoDeLecturaSchema,
          cantidad: cantidadSchema,
        }),
      ),
    })
    .nullable(),
  neto: montoConSignoSchema.nullable(),
});
export type RespuestaIngresos = z.infer<typeof respuestaIngresosSchema>;

/** R2 · Ingresos diarios (criterios 23 y 24). */
export const cobroDeReporteSchema = z.strictObject({
  fecha: fechaSchema,
  /** `HH:MM` de Lima. */
  hora: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  persona: personaDeReporteSchema,
  concepto: conceptoDeIngresoDeReporteSchema,
  metodo: metodoPagoSchema,
  monto: montoDeLecturaSchema,
  alumno: personaDeReporteSchema.nullable(),
  plan: z.string().nullable(),
  mes: mesSchema.nullable(),
  numeroOperacion: z.string().nullable(),
  detalle: z.string().nullable(),
});
export type CobroDeReporte = z.infer<typeof cobroDeReporteSchema>;

export const respuestaIngresosDiariosSchema = z.strictObject({
  ...cabeceraDe('INGRESOS_DIARIOS', filtrosDeCajasSchema),
  cobros: z.array(cobroDeReporteSchema),
  porDia: z.array(z.strictObject({ fecha: fechaSchema, ...FORMA_DE_MONTOS })),
  totales: montosDeReporteSchema,
});
export type RespuestaIngresosDiarios = z.infer<typeof respuestaIngresosDiariosSchema>;

/** R3 · Cierres de caja (criterios 25 y 26). */
export const cierreDeReporteSchema = z.strictObject({
  montoDeclarado: montoDeLecturaSchema,
  diferencia: montoConSignoSchema,
  declaradoYape: montoDeLecturaSchema,
  declaradoTransferencia: montoDeLecturaSchema,
  diferenciaYape: montoConSignoSchema,
  diferenciaTransferencia: montoConSignoSchema,
  diferenciaTotal: montoConSignoSchema,
  recibidoPor: z.string(),
  resultado: resultadoCierreSchema,
  tardio: z.boolean(),
  cerradoPor: personaDeReporteSchema,
  cerradoEn: z.iso.datetime(),
  observacion: z.string().nullable(),
});
export type CierreDeReporte = z.infer<typeof cierreDeReporteSchema>;

export const cajaDeReporteSchema = z.strictObject({
  id: z.uuid(),
  fecha: fechaSchema,
  persona: personaDeReporteSchema,
  estado: estadoCajaSchema,
  abiertaEn: z.iso.datetime(),
  montoInicial: montoDeLecturaSchema,
  ingresos: tresMetodosSchema,
  egresos: montoDeLecturaSchema,
  esperado: tresMetodosSchema,
  /** El cierre vigente (el que no se reabrió), o `null` si la caja sigue abierta. */
  cierre: cierreDeReporteSchema.nullable(),
});
export type CajaDeReporte = z.infer<typeof cajaDeReporteSchema>;

export const respuestaCierresCajaSchema = z.strictObject({
  ...cabeceraDe('CIERRES_CAJA', filtrosDeCajasSchema),
  cajas: z.array(cajaDeReporteSchema),
  totales: z.strictObject({
    cajas: cantidadSchema,
    abiertas: cantidadSchema,
    cerradas: cantidadSchema,
    montoInicial: montoDeLecturaSchema,
    ingresos: tresMetodosSchema,
    egresos: montoDeLecturaSchema,
    esperado: tresMetodosSchema,
    declarado: montoDeLecturaSchema,
    diferencia: montoConSignoSchema,
    declaradoYape: montoDeLecturaSchema,
    declaradoTransferencia: montoDeLecturaSchema,
    diferenciaYape: montoConSignoSchema,
    diferenciaTransferencia: montoConSignoSchema,
    diferenciaTotal: montoConSignoSchema,
    cajasConDiferencia: cantidadSchema,
  }),
});
export type RespuestaCierresCaja = z.infer<typeof respuestaCierresCajaSchema>;

/** R8 · Pagos por Yape y transferencia (criterios 27 y 28). */
export const CONCEPTOS_DE_PAGO_DE_REPORTE = ['INSCRIPCION', 'MENSUALIDAD', 'CLASE_PARTICULAR'] as const;
export const conceptoDePagoDeReporteSchema = z.enum(CONCEPTOS_DE_PAGO_DE_REPORTE);

export const pagoDeReporteSchema = z.strictObject({
  /** El envío del pago, ISO 8601. */
  enviadoEn: z.iso.datetime(),
  metodo: z.enum(['YAPE', 'TRANSFERENCIA']),
  estado: estadoDePagoDeReporteSchema,
  monto: montoDeLecturaSchema,
  /** El alumno o cliente que pagó: solo nombres y apellidos (D-35). */
  persona: personaDeReporteSchema,
  concepto: conceptoDePagoDeReporteSchema,
  mes: mesSchema.nullable(),
  /** El que escribió la persona, nunca su forma normalizada. */
  numeroOperacion: z.string().nullable(),
  fechaOperacion: fechaSchema.nullable(),
  /** Quien rechazó el pago (solo un pago rechazado). */
  verificadoPor: personaDeReporteSchema.nullable(),
  verificadoEn: z.iso.datetime().nullable(),
  motivoRechazo: z.string().nullable(),
});
export type PagoDeReporte = z.infer<typeof pagoDeReporteSchema>;

const cantidadYMontoSchema = z.strictObject({ cantidad: cantidadSchema, monto: montoDeLecturaSchema });

export const respuestaPagosYapeTransferenciaSchema = z.strictObject({
  ...cabeceraDe('PAGOS_YAPE_TRANSFERENCIA', z.strictObject({ estado: estadoDePagoDeReporteSchema.optional() })),
  pagos: z.array(pagoDeReporteSchema),
  totales: z.strictObject({ pendientes: cantidadYMontoSchema, rechazados: cantidadYMontoSchema }),
});
export type RespuestaPagosYapeTransferencia = z.infer<typeof respuestaPagosYapeTransferenciaSchema>;

/** R9 · Uso de descuentos (criterios 29 y 30). */
const SUMAS_DE_DESCUENTO = {
  totalSinDescuento: montoDeLecturaSchema,
  montoDescontado: montoDeLecturaSchema,
  totalCobrado: montoDeLecturaSchema,
} as const;

export const usoDeDescuentoDeReporteSchema = z.strictObject({
  fecha: fechaSchema,
  codigo: z.string(),
  alumno: personaDeReporteSchema,
  plan: z.string().nullable(),
  mes: mesSchema.nullable(),
  metodo: metodoPagoSchema,
  ...SUMAS_DE_DESCUENTO,
});
export type UsoDeDescuentoDeReporte = z.infer<typeof usoDeDescuentoDeReporteSchema>;

export const codigoDeDescuentoDeReporteSchema = z.strictObject({
  codigo: z.string(),
  tipo: tipoDescuentoSchema,
  /** El valor del código como en la 015 (`"15.00"`: un porcentaje o un monto en soles según el tipo). */
  valor: z.string(),
  usos: cantidadSchema,
  ...SUMAS_DE_DESCUENTO,
});
export type CodigoDeDescuentoDeReporte = z.infer<typeof codigoDeDescuentoDeReporteSchema>;

export const respuestaUsoDeDescuentosSchema = z.strictObject({
  ...cabeceraDe('DESCUENTOS', z.strictObject({ codigo: z.string().optional() })),
  codigos: z.array(codigoDeDescuentoDeReporteSchema),
  usos: z.array(usoDeDescuentoDeReporteSchema),
  totales: z.strictObject({ usos: cantidadSchema, ...SUMAS_DE_DESCUENTO }),
});
export type RespuestaUsoDeDescuentos = z.infer<typeof respuestaUsoDeDescuentosSchema>;

/** R14 · Pagos a entrenadores (criterio 31). `desde` y `hasta` son meses `AAAA-MM`. */
export const pagoAEntrenadorDeReporteSchema = z.strictObject({
  periodo: mesSchema,
  fechaPago: fechaSchema,
  entrenador: personaDeReporteSchema,
  concepto: z.string(),
  origen: z.enum(['DESDE_CAJA', 'EXTERNO']),
  monto: montoDeLecturaSchema,
  /** La fecha de la caja de la que salió el pago, o `null` si fue externo. */
  cajaFecha: fechaSchema.nullable(),
  registradoPor: personaDeReporteSchema,
});
export type PagoAEntrenadorDeReporte = z.infer<typeof pagoAEntrenadorDeReporteSchema>;

export const respuestaPagosEntrenadoresSchema = z.strictObject({
  ...cabeceraDe('PAGOS_ENTRENADORES', z.strictObject({ entrenadorId: z.uuid().optional() }), mesSchema),
  pagos: z.array(pagoAEntrenadorDeReporteSchema),
  porEntrenador: z.array(
    z.strictObject({ entrenador: personaDeReporteSchema, cantidad: cantidadSchema, monto: montoDeLecturaSchema }),
  ),
  totales: z.strictObject({
    cantidad: cantidadSchema,
    monto: montoDeLecturaSchema,
    desdeCaja: montoDeLecturaSchema,
    externo: montoDeLecturaSchema,
  }),
});
export type RespuestaPagosEntrenadores = z.infer<typeof respuestaPagosEntrenadoresSchema>;

/** `GET /api/reportes/opciones` (criterio 40): lo que cada alcance puede elegir en los filtros. Sin DNI. */
export const respuestaOpcionesDeReportesSchema = z.strictObject({
  reportes: z.array(nombreDeReporteSchema),
  personas: z.array(z.strictObject({ id: z.uuid(), nombres: z.string(), apellidos: z.string() })),
  planes: z.array(z.strictObject({ id: z.uuid(), nombre: z.string(), activo: z.boolean() })),
  entrenadores: z.array(z.strictObject({ id: z.uuid(), nombres: z.string(), apellidos: z.string() })),
  codigos: z.array(z.string()),
});
export type RespuestaOpcionesDeReportes = z.infer<typeof respuestaOpcionesDeReportesSchema>;
