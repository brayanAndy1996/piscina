import { z } from 'zod';
import { fechaSchema } from './horario';
import { PATRON_UUID } from './identificadores';
import { fechaDeReporteSchema, mensajeDelRangoDeReporte } from './reportes';

/**
 * La consulta de la auditoría (spec 036, contrato): los parámetros, las respuestas y los tipos con su nombre. La respuesta ya sale en palabras: la web no traduce
 * códigos. Todos los esquemas son estrictos.
 */

/** Los tipos de operación en el orden en que se ofrecen: los trece del catálogo y «Otras» (lo que no está en él, criterio 15). */
export const TIPOS_DE_AUDITORIA = [
  { valor: 'CAJA', nombre: 'Caja' },
  { valor: 'PAGOS', nombre: 'Pagos' },
  { valor: 'AJUSTES_DE_MONTO', nombre: 'Ajustes de monto' },
  { valor: 'HORARIOS_Y_CLASES', nombre: 'Horarios y clases del alumno' },
  { valor: 'ASISTENCIA', nombre: 'Asistencia' },
  { valor: 'INSCRIPCIONES', nombre: 'Inscripciones' },
  { valor: 'DATOS_DEL_ALUMNO', nombre: 'Datos del alumno' },
  { valor: 'APROBACIONES', nombre: 'Aprobaciones' },
  { valor: 'CLASES_PARTICULARES', nombre: 'Clases particulares' },
  { valor: 'PLANES_CLASES_Y_CIERRES', nombre: 'Planes, clases y cierres' },
  { valor: 'CONFIGURACION', nombre: 'Configuración' },
  { valor: 'USUARIOS_Y_CONTRASENAS', nombre: 'Usuarios y contraseñas' },
  { valor: 'CONSULTAS_Y_DESCARGAS', nombre: 'Consultas y descargas' },
  { valor: 'OTRAS', nombre: 'Otras' },
] as const;
export type TipoDeAuditoria = (typeof TIPOS_DE_AUDITORIA)[number]['valor'];

const VALORES_DE_TIPO = TIPOS_DE_AUDITORIA.map((tipo) => tipo.valor) as [TipoDeAuditoria, ...TipoDeAuditoria[]];

/** Quién hizo una operación cuando no es una persona del personal: la web pública, AquaGestión (el Superadmin) o el sistema. */
export const ACTORES_SIN_PERSONA = ['WEB', 'AQUAGESTION', 'SISTEMA'] as const;
export type ActorSinPersona = (typeof ACTORES_SIN_PERSONA)[number];

/** Cuántas filas trae cada pedido de la lista (criterio 8). */
export const FILAS_POR_PAGINA_DE_AUDITORIA = 50;

const idSchema = z.string('El identificador no es válido.').regex(PATRON_UUID, 'El identificador no es válido.');

/** Los filtros que comparten la lista y el Excel. */
const FILTROS = {
  desde: fechaDeReporteSchema.optional(),
  hasta: fechaDeReporteSchema.optional(),
  tipo: z.enum(VALORES_DE_TIPO, 'El tipo no es válido.').optional(),
  quien: z.union([z.enum(ACTORES_SIN_PERSONA), idSchema], 'La persona no es válida.').optional(),
  alumnoId: idSchema.optional(),
};

/** Con los dos extremos se comprueba el rango aquí; con uno solo, el otro sale del reloj y lo comprueba la API. */
const exigirRango = (
  { desde, hasta }: { desde?: string | undefined; hasta?: string | undefined },
  contexto: z.core.$RefinementCtx,
): void => {
  if (!fechaSchema.safeParse(desde).success || !fechaSchema.safeParse(hasta).success) return;
  const mensaje = mensajeDelRangoDeReporte(desde as string, hasta as string);
  if (mensaje !== null) contexto.addIssue({ code: 'custom', path: ['desde'], message: mensaje });
};

/**
 * `GET /api/auditoria` (criterios 6 a 10). Sin `desde` ni `hasta`, del día 1 del mes a hoy; como mucho 12 meses y nada futuro (criterio 10 de la 033): lo que depende
 * de hoy lo comprueba la API con su reloj. `quien` es el id de una persona del personal o `WEB`, `AQUAGESTION` o `SISTEMA`.
 */
export const consultaAuditoriaSchema = z
  .strictObject({ ...FILTROS, despuesDe: idSchema.optional() })
  .superRefine(exigirRango);
export type ConsultaAuditoria = z.infer<typeof consultaAuditoriaSchema>;

/**
 * `GET /api/auditoria/xlsx` (036b, criterio 25): los filtros de la lista. El archivo va entero, así que `despuesDe` es un 400 (con su campo).
 */
export const consultaExcelDeAuditoriaSchema = z
  .strictObject({ ...FILTROS, despuesDe: z.never('La descarga no se pide por páginas.').optional() })
  .superRefine(exigirRango);
export type ConsultaExcelDeAuditoria = z.infer<typeof consultaExcelDeAuditoriaSchema>;

/** El 422 de una descarga con más de 5 000 operaciones (criterios 28 y 30). */
export const MENSAJE_AUDITORIA_DEMASIADO_GRANDE = 'Son más de 5 000 operaciones. Elige menos días o un tipo.';

/** `GET /api/auditoria/opciones` no tiene parámetros. */
export const consultaOpcionesDeAuditoriaSchema = z.strictObject({});

/** Quién hizo la operación, en palabras. `rol` es nulo si no es una persona (o ya no existe). */
export const actorDeAuditoriaSchema = z.strictObject({
  nombre: z.string(),
  rol: z.string().nullable(),
  inactivo: z.boolean(),
});
export type ActorDeAuditoria = z.infer<typeof actorDeAuditoriaSchema>;

export const alumnoDeAuditoriaSchema = z.strictObject({
  id: z.string(),
  nombres: z.string(),
  apellidos: z.string(),
  inactivo: z.boolean(),
});
export type AlumnoDeAuditoria = z.infer<typeof alumnoDeAuditoriaSchema>;

/** Una fila de la lista (criterio 6): sin valores, motivos, IP, DNI ni códigos. `fechaHora` es un instante ISO 8601. */
export const filaDeAuditoriaSchema = z.strictObject({
  id: z.string(),
  fechaHora: z.iso.datetime(),
  quien: actorDeAuditoriaSchema,
  tipo: z.string(),
  operacion: z.string(),
  sobre: z.string().nullable(),
  alumno: alumnoDeAuditoriaSchema.nullable(),
});
export type FilaDeAuditoria = z.infer<typeof filaDeAuditoriaSchema>;

export const respuestaAuditoriaSchema = z.strictObject({
  desde: z.string(),
  hasta: z.string(),
  operaciones: z.array(filaDeAuditoriaSchema),
  hayMas: z.boolean(),
});
export type RespuestaAuditoria = z.infer<typeof respuestaAuditoriaSchema>;

/** Un dato del detalle. Sin `antes` cuando la operación no guarda uno (o solo guarda el «antes», que va como valor). */
export const datoDeAuditoriaSchema = z.strictObject({
  dato: z.string(),
  antes: z.string().optional(),
  despues: z.string(),
});
export type DatoDeAuditoria = z.infer<typeof datoDeAuditoriaSchema>;

/** El motivo que escribió quien hizo la operación, si se puede mostrar (criterio 13). */
export const motivoDeAuditoriaSchema = z.discriminatedUnion('visible', [
  z.strictObject({ visible: z.literal(true), texto: z.string() }),
  z.strictObject({ visible: z.literal(false) }),
]);
export type MotivoDeAuditoria = z.infer<typeof motivoDeAuditoriaSchema>;

export const detalleDeAuditoriaSchema = z.strictObject({
  ...filaDeAuditoriaSchema.shape,
  ip: z.string().nullable(),
  datos: z.array(datoDeAuditoriaSchema),
  motivo: motivoDeAuditoriaSchema.nullable(),
  hayOtrosDatos: z.boolean(),
  tieneDatosAnteriores: z.boolean(),
});
export type DetalleDeAuditoria = z.infer<typeof detalleDeAuditoriaSchema>;

/**
 * Un dato de una edición de alumno (036b, criterio 23). Vacío es `null`. Un dato de salud solo dice que cambió: `reservado`, sin valores.
 */
export const datoAnteriorSchema = z.union([
  z.strictObject({ dato: z.string(), antes: z.string().nullable(), despues: z.string().nullable() }),
  z.strictObject({ dato: z.string(), reservado: z.literal(true) }),
]);
export type DatoAnterior = z.infer<typeof datoAnteriorSchema>;

/** `GET /api/auditoria/{id}/datos-anteriores`. */
export const respuestaDatosAnterioresSchema = z.strictObject({
  alumno: alumnoDeAuditoriaSchema,
  datos: z.array(datoAnteriorSchema),
});
export type RespuestaDatosAnteriores = z.infer<typeof respuestaDatosAnterioresSchema>;

export const respuestaOpcionesDeAuditoriaSchema = z.strictObject({
  tipos: z.array(z.strictObject({ valor: z.enum(VALORES_DE_TIPO), nombre: z.string() })),
  personas: z.array(
    z.strictObject({
      id: z.string(),
      nombres: z.string(),
      apellidos: z.string(),
      rol: z.string(),
      activo: z.boolean(),
    }),
  ),
});
export type RespuestaOpcionesDeAuditoria = z.infer<typeof respuestaOpcionesDeAuditoriaSchema>;
