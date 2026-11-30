import { z } from 'zod';
import { montoSchema } from './dinero';
import { fechaSchema } from './horario';
import { textoVisibleSchema } from './texto';

/**
 * Códigos de descuento (spec 015, HU-10, RN-12; D-03: los precios ya incluyen IGV). Lo comparten la API y la web: los esquemas de entrada son estrictos en todos los
 * niveles (un campo de más es un 400) y los montos viajan como **texto** con dos decimales, nunca como número.
 */

// ---------------------------------------------------------------------------------------------------------------------------------
// El texto del código (criterio 7, DR-8, DT-7 y DT-26)
// ---------------------------------------------------------------------------------------------------------------------------------

const FORMATO_DEL_CODIGO = /^[A-Z0-9]{4,20}$/;

/**
 * El texto normalizado de un código (criterio 7): de lo que escribe la persona se quitan los caracteres de espacio (el `\s` de JavaScript, que incluye U+00A0 y U+3000)
 * y los guiones `-`, y las letras `a`–`z` pasan a mayúsculas. Si lo que queda no cumple `^[A-Z0-9]{4,20}$` (con `Ñ`, letras de ancho completo, `ı`, un carácter invisible,
 * 3 o 21 caracteres…), el texto no es válido y devuelve `null` (DT-26): quien llama decide la respuesta (400 al crear, `NO_EXISTE` al aplicar). No se aplica NFKC ni
 * `toUpperCase` a otros caracteres: solo las letras ASCII cambian. `" verano-10 "`, `"VERANO 10"` y `"Verano10"` dan `VERANO10`; `"VERANO010"` es otro código.
 */
export function normalizarCodigoDescuento(texto: string): string | null {
  if (typeof texto !== 'string') return null;
  const sinSeparadores = texto.replace(/[\s-]/g, '');
  const enMayusculas = sinSeparadores.replace(/[a-z]/g, (letra) => String.fromCharCode(letra.charCodeAt(0) - 32));
  return FORMATO_DEL_CODIGO.test(enMayusculas) ? enMayusculas : null;
}

/** Los caracteres que admite el campo del código al aplicarlo (la web lo usa como `maxLength`). */
export const LONGITUD_MAXIMA_CODIGO_DESCUENTO_ENTRADA = 40;

/**
 * El código tal como lo escribe la persona al aplicarlo (cotización, envío, renovación y recepción): texto de 1 a 40 caracteres. Que sea un código válido no se
 * comprueba aquí: un texto que no normaliza responde `NO_EXISTE` (409), no 400 (criterio 7).
 */
export const codigoDescuentoEntradaSchema = z
  .string('El código debe ser un texto.')
  .min(1, 'Escribe el código.')
  .max(
    LONGITUD_MAXIMA_CODIGO_DESCUENTO_ENTRADA,
    `El código debe tener como máximo ${LONGITUD_MAXIMA_CODIGO_DESCUENTO_ENTRADA} caracteres.`,
  );

// ---------------------------------------------------------------------------------------------------------------------------------
// Tipo, motivos y estado
// ---------------------------------------------------------------------------------------------------------------------------------

export const TIPOS_DESCUENTO = ['PORCENTAJE', 'MONTO_FIJO'] as const;
export const tipoDescuentoSchema = z.enum(TIPOS_DESCUENTO, 'El tipo de descuento no es válido.');
export type TipoDescuento = z.infer<typeof tipoDescuentoSchema>;

/** Por qué un código no se acepta, en el orden en que se comprueba (definiciones de la spec 015). Todos responden 409 `DESCUENTO_NO_APLICABLE`. */
export const MOTIVOS_DESCUENTO_NO_APLICABLE = [
  'NO_EXISTE',
  'NO_VIGENTE',
  'NO_APLICA_AL_PLAN',
  'AGOTADO',
  'LIMITE_DEL_ALUMNO',
] as const;
export const motivoDescuentoNoAplicableSchema = z.enum(MOTIVOS_DESCUENTO_NO_APLICABLE);
export type MotivoDescuentoNoAplicable = z.infer<typeof motivoDescuentoNoAplicableSchema>;

/** El estado de un código, calculado al leer con hoy de Lima y sin guardarse: el primero que se cumpla, en este orden. */
export const ESTADOS_DESCUENTO = ['INACTIVO', 'VENCIDO', 'PROGRAMADO', 'AGOTADO', 'VIGENTE'] as const;
export const estadoDescuentoSchema = z.enum(ESTADOS_DESCUENTO);
export type EstadoDescuento = z.infer<typeof estadoDescuentoSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// Entradas de la gestión (criterios 6, 7 y 9)
// ---------------------------------------------------------------------------------------------------------------------------------

/** Un porcentaje entero de `"1"` a `"99"` (DR-2), escrito también con `.00` (DT-47): lo que devuelve la lista se puede reenviar tal cual. */
const PATRON_PORCENTAJE = /^[1-9][0-9]?(?:\.00)?$/;
/** Hasta cinco dígitos enteros y dos decimales: la forma de un monto, que el contrato de dinero comprueba también. */
const PATRON_DECIMALES = /^[0-9]+\.[0-9]{2}$/;

/** Los años que acepta la base en las fechas de un código (criterio 1). */
const ANIO_MINIMO = 2000;
const ANIO_MAXIMO = 2100;

/** El mensaje de un valor que no es de su tipo. */
function mensajeDelValor(tipo: TipoDescuento): string {
  return tipo === 'PORCENTAJE'
    ? 'El porcentaje debe ser un entero de 1 a 99.'
    : 'El monto fijo debe tener hasta dos decimales y estar entre 0.01 y 99999.99.';
}

/**
 * ¿Es `valor` el valor de un descuento de ese `tipo`? Un porcentaje es un entero de `"1"` a `"99"`, con o sin `.00` (DT-47); un monto fijo cumple `montoSchema` (hasta dos decimales, de
 * `"0.01"` a `"99999.99"`). Sin `Number`: todo se comprueba sobre el texto. La usan los esquemas y la API (que valida el resultado completo de una edición).
 */
export function esValorDeDescuento(tipo: TipoDescuento, valor: string): boolean {
  return tipo === 'PORCENTAJE' ? PATRON_PORCENTAJE.test(valor) : montoSchema.safeParse(valor).success;
}

/** El mensaje de un valor que no es de su tipo, para la API y la web. */
export function mensajeDeValorDeDescuento(tipo: TipoDescuento): string {
  return mensajeDelValor(tipo);
}

/**
 * Un objeto estricto cuyo error por un campo de más lleva el nombre del campo (`creadoPor`, `academiaId`): `z.strictObject` informa un solo problema con la ruta vacía, y la web
 * y las pruebas necesitan saber cuál sobra (criterios 4 y 6). Cada clave desconocida se valida con un esquema que siempre falla, así que su ruta es la de la clave.
 */
const campoDeMas = z.unknown().superRefine((_valor, contexto) => {
  contexto.addIssue({ code: 'custom', message: 'Este campo no se admite.' });
});

function objetoEstricto<F extends z.ZodRawShape>(forma: F): z.ZodObject<F, z.core.$strict> {
  return z.object(forma).catchall(campoDeMas);
}

const codigoNuevoSchema = z.string('El código debe ser un texto.').transform((texto, contexto) => {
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

const descripcionSchema = textoVisibleSchema({ sujeto: 'La descripción', min: 1, max: 200, visibles: 1 });

/** Una fecha de calendario real entre los años 2000 y 2100. */
const fechaDeVigenciaSchema = fechaSchema.refine(
  (fecha) => {
    const anio = Number(fecha.slice(0, 4));
    return anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO;
  },
  { message: `La fecha debe ser de un año entre ${ANIO_MINIMO} y ${ANIO_MAXIMO}.` },
);

const usosMaximosSchema = z
  .number('Los usos máximos deben ser un número.')
  .int('Los usos máximos deben ser un entero.')
  .min(1, 'Los usos máximos deben ser 1 o más.')
  .max(10_000, 'Los usos máximos deben ser como mucho 10000.');

const usosPorAlumnoSchema = z
  .number('Los usos por alumno deben ser un número.')
  .int('Los usos por alumno deben ser un entero.')
  .min(1, 'Los usos por alumno deben ser 1 o más.')
  .max(100, 'Los usos por alumno deben ser como mucho 100.');

/** De 1 a 50 planes, todos UUID y sin repetirse (el id se compara sin distinguir mayúsculas). El error se informa en el campo de la lista. */
const planIdsSchema = z
  .array(z.string('Los planes no son válidos.'), 'Los planes no son válidos.')
  .min(1, 'Elige al menos un plan, o todos.')
  .max(50, 'Elige como mucho 50 planes.')
  .refine((ids) => ids.every((id) => z.uuid().safeParse(id).success), {
    message: 'Los planes elegidos no son válidos.',
  })
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, { message: 'No repitas un plan.' });

/** Las reglas que cruzan campos y se ven en el propio cuerpo: el valor de su tipo y `fechaInicio ≤ fechaFin`. */
function reglasDelAlta(
  datos: { tipo: TipoDescuento; valor: string; fechaInicio: string; fechaFin: string },
  contexto: z.RefinementCtx,
): void {
  if (!esValorDeDescuento(datos.tipo, datos.valor)) {
    contexto.addIssue({ code: 'custom', path: ['valor'], message: mensajeDelValor(datos.tipo) });
  }
  if (datos.fechaFin < datos.fechaInicio) {
    contexto.addIssue({
      code: 'custom',
      path: ['fechaFin'],
      message: 'La fecha final no puede ser anterior a la fecha inicial.',
    });
  }
}

/**
 * `POST /api/descuentos` (criterio 6): estricto. El `codigo` pasa por `normalizarCodigoDescuento` antes de validar (uno no válido es 400 en `codigo`); `usosPorAlumno` y
 * `planIds` van siempre, con `null` para «sin límite por alumno» y «todos los planes»; `activo` es `true` por omisión. La academia y quién lo crea salen de la sesión.
 */
export const crearDescuentoSchema = objetoEstricto({
  codigo: codigoNuevoSchema,
  descripcion: descripcionSchema.optional(),
  tipo: tipoDescuentoSchema,
  valor: z.string('El valor debe ser un texto, por ejemplo "10" o "20.00".'),
  fechaInicio: fechaDeVigenciaSchema,
  fechaFin: fechaDeVigenciaSchema,
  usosMaximos: usosMaximosSchema,
  usosPorAlumno: usosPorAlumnoSchema.nullable(),
  planIds: planIdsSchema.nullable(),
  activo: z.boolean('El estado debe ser verdadero o falso.').optional(),
}).superRefine(reglasDelAlta);
export type CrearDescuento = z.infer<typeof crearDescuentoSchema>;
export type CrearDescuentoEntrada = z.input<typeof crearDescuentoSchema>;

/**
 * `PATCH /api/descuentos/{id}` (criterio 9): los campos del alta salvo `codigo` (que responde 400 por campo de más), todos opcionales; `descripcion` también acepta `null`
 * para quitarla (DT-34). Cambiar `tipo` exige mandar `valor` (DT-29). Las reglas que dependen de lo guardado (el valor contra el tipo guardado, las fechas contra las
 * guardadas, los usos máximos contra los usos) las comprueba el servicio con el resultado completo.
 */
export const actualizarDescuentoSchema = objetoEstricto({
  descripcion: descripcionSchema.nullable().optional(),
  tipo: tipoDescuentoSchema.optional(),
  valor: z.string('El valor debe ser un texto, por ejemplo "10" o "20.00".').optional(),
  fechaInicio: fechaDeVigenciaSchema.optional(),
  fechaFin: fechaDeVigenciaSchema.optional(),
  usosMaximos: usosMaximosSchema.optional(),
  usosPorAlumno: usosPorAlumnoSchema.nullable().optional(),
  planIds: planIdsSchema.nullable().optional(),
  activo: z.boolean('El estado debe ser verdadero o falso.').optional(),
}).superRefine((datos, contexto) => {
  if (datos.tipo !== undefined && datos.valor === undefined) {
    contexto.addIssue({ code: 'custom', path: ['valor'], message: 'Si cambias el tipo, indica el valor.' });
  }
  if (datos.tipo !== undefined && datos.valor !== undefined && !esValorDeDescuento(datos.tipo, datos.valor)) {
    contexto.addIssue({ code: 'custom', path: ['valor'], message: mensajeDelValor(datos.tipo) });
  }
  // Sin el tipo en el cuerpo, solo se comprueba la forma de un monto (el servicio lo compara con el tipo guardado).
  if (datos.tipo === undefined && datos.valor !== undefined && !montoSchema.safeParse(datos.valor).success) {
    contexto.addIssue({ code: 'custom', path: ['valor'], message: mensajeDelValor('MONTO_FIJO') });
  }
  if (datos.fechaInicio !== undefined && datos.fechaFin !== undefined && datos.fechaFin < datos.fechaInicio) {
    contexto.addIssue({
      code: 'custom',
      path: ['fechaFin'],
      message: 'La fecha final no puede ser anterior a la fecha inicial.',
    });
  }
});
export type ActualizarDescuento = z.infer<typeof actualizarDescuentoSchema>;

/** `PUT /api/solicitudes/{id}/descuento` (criterio 21): el código que escribe la persona, estricto. */
export const aplicarDescuentoSchema = objetoEstricto({ codigo: codigoDescuentoEntradaSchema });
export type AplicarDescuento = z.infer<typeof aplicarDescuentoSchema>;

// ---------------------------------------------------------------------------------------------------------------------------------
// Respuestas (criterios 8, 18 y 31)
// ---------------------------------------------------------------------------------------------------------------------------------

/** Un monto de soles con exactamente dos decimales. */
const montoDeDescuentoSchema = z.string().regex(PATRON_DECIMALES);

/** Un código de la lista del administrador (criterio 8): con su estado, sus usos y lo descontado. Nunca el DNI ni las matrículas de quien lo usó. */
export const descuentoSchema = z.strictObject({
  id: z.uuid(),
  codigo: z.string(),
  descripcion: z.string().nullable(),
  tipo: tipoDescuentoSchema,
  /** Texto con dos decimales: `"10.00"` para un 10 %, `"20.00"` para S/ 20. */
  valor: montoDeDescuentoSchema,
  fechaInicio: fechaSchema,
  fechaFin: fechaSchema,
  usosMaximos: z.number().int(),
  usosPorAlumno: z.number().int().nullable(),
  /** Los planes del código, o `null` si vale para todos. */
  planes: z.array(z.strictObject({ id: z.uuid(), nombre: z.string() })).nullable(),
  activo: z.boolean(),
  estado: estadoDescuentoSchema,
  usos: z.number().int().min(0),
  usosConfirmados: z.number().int().min(0),
  /** La suma del monto descontado de los usos confirmados, con dos decimales. */
  montoDescontado: montoDeDescuentoSchema,
});
export type Descuento = z.infer<typeof descuentoSchema>;

export const respuestaDescuentoSchema = z.strictObject({ descuento: descuentoSchema });
export type RespuestaDescuento = z.infer<typeof respuestaDescuentoSchema>;

/** `GET /api/descuentos`: como mucho 500 códigos, del más reciente al más antiguo; `hayMas` si había más. */
export const respuestaDescuentosSchema = z.strictObject({
  descuentos: z.array(descuentoSchema).max(500),
  hayMas: z.boolean(),
});
export type RespuestaDescuentos = z.infer<typeof respuestaDescuentosSchema>;

/**
 * El descuento aplicado que ve la persona (criterio 18 y 31; DR-9): el código normalizado, su tipo y su valor (un porcentaje se acepta con o sin decimales, DT-24),
 * el total sin descuento, el monto descontado y el total a cobrar, los tres con dos decimales. Sin el id del código, los usos máximos, los usos ni quién lo creó.
 */
export const descuentoAplicadoSchema = z.strictObject({
  codigo: z.string(),
  tipo: tipoDescuentoSchema,
  valor: z.string().regex(/^[0-9]+(?:\.[0-9]{2})?$/),
  totalSinDescuento: montoDeDescuentoSchema,
  montoDescontado: montoDeDescuentoSchema,
  total: montoDeDescuentoSchema,
});
export type DescuentoAplicado = z.infer<typeof descuentoAplicadoSchema>;
