import { z } from 'zod';
import { fechaSchema } from './horario';
import { montoDeLecturaSchema, montoEnEfectivoSchema, montoSchema } from './dinero';
import { mesSchema } from './inscripcion';
import { textoVisibleSchema } from './texto';

/**
 * Pagos a entrenadores (spec 019; HU-39, RN-31, RN-35; D-02, D-23): el administrador deja constancia de cada pago en efectivo a un entrenador y el entrenador lo ve como «Cancelado».
 * Los montos viajan como texto con dos decimales (`"1200.00"`) y se calculan con `Decimal` en la API y con céntimos enteros en la web: nunca con coma flotante. El periodo es `AAAA-MM`
 * (el mes al que corresponde el pago) y las fechas, `AAAA-MM-DD` de Lima, sin hora ni zona. Todos los esquemas son estrictos: la academia, el estado, la caja y quién registra no se
 * aceptan del cliente. Que el periodo y la fecha no pasen de hoy en Lima (y no bajen de 2000) lo decide la API con su reloj; el rango del listado sin `desde` ni `hasta` también.
 */

/** Cómo salió el dinero (DT-2): de la caja abierta del día (crea su egreso) o por fuera de la caja (no la toca). */
export const ORIGENES_PAGO_ENTRENADOR = ['DESDE_CAJA', 'EXTERNO'] as const;
export const origenPagoEntrenadorSchema = z.enum(ORIGENES_PAGO_ENTRENADOR);
export type OrigenPagoEntrenador = z.infer<typeof origenPagoEntrenadorSchema>;

/** `CANCELADO` (pagado: el «Cancelado» de HU-39) → `ANULADO` (registrado por error, DR-3) y nada más. */
export const ESTADOS_PAGO_ENTRENADOR = ['CANCELADO', 'ANULADO'] as const;
export const estadoPagoEntrenadorSchema = z.enum(ESTADOS_PAGO_ENTRENADOR);
export type EstadoPagoEntrenador = z.infer<typeof estadoPagoEntrenadorSchema>;

/**
 * Límites de los pagos (criterios 9, 10 y 19). El concepto y el motivo son de 3 a 200 caracteres en una línea. El periodo no baja de `2000-01` ni pasa del mes siguiente al actual (DR-4); la
 * fecha de un pago externo no baja de `2000-01-01` ni pasa de hoy (DR-5). El listado sin `desde` ni `hasta` va de M−11 a M+1 (`mesesAtrasPorOmision` = 11, `mesesAdelantePorOmision` = 1)
 * y, con ellos, abarca como mucho 36 meses contando los dos extremos (DT-14).
 */
export const LIMITES_PAGO_ENTRENADOR = {
  concepto: { min: 3, max: 200 },
  motivo: { min: 3, max: 200 },
  primerPeriodo: '2000-01',
  primeraFecha: '2000-01-01',
  mesesMaximosDelListado: 36,
  mesesAtrasPorOmision: 11,
  mesesAdelantePorOmision: 1,
} as const;

/** Los mensajes de error del rango del listado (criterio 19): los dos se informan en el campo `desde`. */
export const MENSAJE_RANGO_DE_PAGOS_INVERTIDO = 'El mes "desde" no puede ser posterior a "hasta".';
export const MENSAJE_RANGO_DE_PAGOS_DEMASIADO_LARGO = `El rango no puede abarcar más de ${LIMITES_PAGO_ENTRENADOR.mesesMaximosDelListado} meses.`;
/** Un extremo del rango (`desde` o `hasta`) anterior a `2000-01` (R1-1): se informa en el campo del extremo. */
export const MENSAJE_MES_DEL_LISTADO_ANTIGUO = 'El mes no puede ser anterior a enero de 2000.';

/** Los meses desde el año 0 (`anio * 12 + mes - 1`) de un `AAAA-MM` ya comprobado con `mesSchema`. */
function indiceDeMes(texto: string): number {
  const anio = Number(texto.slice(0, 4));
  const mes = Number(texto.slice(5, 7));
  return anio * 12 + mes - 1;
}

/**
 * El mensaje de error del rango del listado, o `null` si vale: `desde` posterior a `hasta`, o más de 36 meses contando los dos extremos. Las dos entradas ya deben ser `AAAA-MM`
 * válidos. Trabaja con números enteros, sin fechas ni zona horaria.
 */
export function mensajeDelRangoDePagosEntrenadores(desde: string, hasta: string): string | null {
  const inicio = indiceDeMes(desde);
  const fin = indiceDeMes(hasta);
  if (inicio > fin) return MENSAJE_RANGO_DE_PAGOS_INVERTIDO;
  if (fin - inicio + 1 > LIMITES_PAGO_ENTRENADOR.mesesMaximosDelListado) return MENSAJE_RANGO_DE_PAGOS_DEMASIADO_LARGO;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------------------------------------------------

const camposComunes = {
  claveIdempotencia: z.uuid('La clave del envío no es válida.'),
  entrenadorId: z.uuid('El entrenador no es válido.'),
  periodo: mesSchema,
  monto: montoSchema,
  concepto: textoVisibleSchema({ sujeto: 'El concepto', ...LIMITES_PAGO_ENTRENADOR.concepto }),
};

/**
 * `POST /api/pagos-entrenadores` (criterios 8, 9 y 12): una unión por `origen`. `DESDE_CAJA` no lleva `fechaPago` (la pone la caja, DR-5) y `EXTERNO` la exige (`fechaSchema`: una fecha
 * real, `AAAA-MM-DD`). Cualquier campo de más, como `academiaId`, `estado`, `cajaId` o `metodo`, es un 400. El concepto se guarda recortado.
 */
export const registrarPagoEntrenadorSchema = z.discriminatedUnion(
  'origen',
  [
    // Lo que sale del cajón se paga con monedas: múltiplo de S/ 0.10 (spec 040, criterio 15). El externo no cambia.
    z.strictObject({ ...camposComunes, monto: montoEnEfectivoSchema, origen: z.literal('DESDE_CAJA') }),
    z.strictObject({ ...camposComunes, origen: z.literal('EXTERNO'), fechaPago: fechaSchema }),
  ],
  { error: 'El origen debe ser DESDE_CAJA o EXTERNO.' },
);
export type RegistrarPagoEntrenador = z.infer<typeof registrarPagoEntrenadorSchema>;
export type RegistrarPagoEntrenadorEntrada = z.input<typeof registrarPagoEntrenadorSchema>;

/** `POST /api/pagos-entrenadores/{id}/anulacion` (criterio 18): el motivo. Estricto; no lleva clave (anular dos veces responde lo mismo). */
export const anularPagoEntrenadorSchema = z.strictObject({
  motivo: textoVisibleSchema({ sujeto: 'El motivo', ...LIMITES_PAGO_ENTRENADOR.motivo }),
});
export type AnularPagoEntrenador = z.infer<typeof anularPagoEntrenadorSchema>;

/**
 * Un parámetro de la consulta: un texto `AAAA-MM` que no baja de `2000-01` (R1-1: `0000-01` pasaba el formato y rompía la lectura con un 500). Un valor repetido (arreglo), vacío, con otro
 * formato o anterior a `2000-01` es un error en su campo, con un solo mensaje. No hay tope por arriba: el rango de 36 meses ya acota la lectura.
 */
const mesDeConsultaSchema = z
  .string('El mes debe ser un texto AAAA-MM.')
  .regex(/^\d{4}-\d{2}$/, { message: 'El mes debe tener el formato AAAA-MM.', abort: true })
  .pipe(mesSchema)
  .refine((mes) => mes >= LIMITES_PAGO_ENTRENADOR.primerPeriodo, { message: MENSAJE_MES_DEL_LISTADO_ANTIGUO });

/**
 * La consulta de `GET /api/pagos-entrenadores` (criterio 19): `entrenadorId`, `desde` y `hasta`, uno por parámetro y estricta (un parámetro de más, como `academiaId`, es un 400). Si
 * los dos meses vienen y son válidos, también se comprueba el rango (error en `desde`). Los valores por omisión los aplica el servicio con el reloj.
 */
export const filtroPagosEntrenadoresSchema = z
  .strictObject({
    entrenadorId: z.uuid('El entrenador no es válido.').optional(),
    desde: mesDeConsultaSchema.optional(),
    hasta: mesDeConsultaSchema.optional(),
  })
  .superRefine((filtro, contexto) => {
    if (filtro.desde === undefined || filtro.hasta === undefined) return;
    const mensaje = mensajeDelRangoDePagosEntrenadores(filtro.desde, filtro.hasta);
    if (mensaje !== null) contexto.addIssue({ code: 'custom', path: ['desde'], message: mensaje });
  });
export type FiltroPagosEntrenadores = z.infer<typeof filtroPagosEntrenadoresSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Respuestas
// ---------------------------------------------------------------------------------------------------------------------

/** Una persona de un pago: nunca lleva el DNI (RNF-05). */
const personaDePagoSchema = z.strictObject({ id: z.uuid(), nombres: z.string(), apellidos: z.string() });

/**
 * Un pago tal como lo ve el administrador (criterios 8, 12, 18 y 19): `movimientoCaja` es `{ cajaId, fecha, numero }` si salió de la caja y `null` si es externo; `anulacion` es
 * `{ anuladoPor, anuladoEn, motivo }` si está `ANULADO` y `null` si no. Nunca lleva el DNI, la academia, la clave ni quién cambió la fila por última vez.
 */
export const pagoEntrenadorSchema = z.strictObject({
  id: z.uuid(),
  entrenador: personaDePagoSchema.extend({ activo: z.boolean() }).strict(),
  periodo: mesSchema,
  monto: montoDeLecturaSchema,
  fechaPago: fechaSchema,
  concepto: z.string(),
  origen: origenPagoEntrenadorSchema,
  estado: estadoPagoEntrenadorSchema,
  movimientoCaja: z.strictObject({ cajaId: z.uuid(), fecha: fechaSchema, numero: z.number().int().min(1) }).nullable(),
  registradoPor: personaDePagoSchema,
  registradoEn: z.iso.datetime(),
  anulacion: z
    .strictObject({ anuladoPor: personaDePagoSchema, anuladoEn: z.iso.datetime(), motivo: z.string() })
    .nullable(),
});
export type PagoEntrenador = z.infer<typeof pagoEntrenadorSchema>;

/** La respuesta de registrar (201, o 200 en el reintento con la misma clave) y de anular (200). */
export const respuestaPagoEntrenadorSchema = z.strictObject({ pagoEntrenador: pagoEntrenadorSchema });
export type RespuestaPagoEntrenador = z.infer<typeof respuestaPagoEntrenadorSchema>;

/** `GET /api/pagos-entrenadores` (criterio 19): el rango aplicado y los pagos, del periodo más reciente al más antiguo. */
export const respuestaListaPagosEntrenadoresSchema = z.strictObject({
  desde: mesSchema,
  hasta: mesSchema,
  pagos: z.array(pagoEntrenadorSchema),
});
export type RespuestaListaPagosEntrenadores = z.infer<typeof respuestaListaPagosEntrenadoresSchema>;

/**
 * Un pago tal como lo ve el entrenador en `GET /api/mis-pagos` (criterio 20, DR-11): solo el periodo, la fecha, el concepto, el monto y el estado. No lleva el origen, la caja, quién lo
 * registró ni el motivo de una anulación: son datos internos (RNF-05).
 */
export const miPagoSchema = z.strictObject({
  id: z.uuid(),
  periodo: mesSchema,
  monto: montoDeLecturaSchema,
  fechaPago: fechaSchema,
  concepto: z.string(),
  estado: estadoPagoEntrenadorSchema,
});
export type MiPago = z.infer<typeof miPagoSchema>;

export const respuestaMisPagosSchema = z.strictObject({ pagos: z.array(miPagoSchema) });
export type RespuestaMisPagos = z.infer<typeof respuestaMisPagosSchema>;
