import { z } from 'zod';
import { estadoConCarnetSchema } from './carnet';
import { diaSemanaSchema, horaBloqueSchema, nivelNatacionSchema } from './horario';
import { mesSchema } from './inscripcion';
import { ESTADOS_MENSUALIDAD, estadoMensualidadSchema } from './mensualidades';
import { textoVisibleSchema } from './texto';

/**
 * La lista de alumnos de recepción (spec 025a, criterios 1, 4 y 8 a 14; HU-13, RN-05, D-35). `POST /api/alumnos/lista`: los filtros viajan en el cuerpo y
 * no en la dirección, para que un DNI o un nombre no queden en los registros del proxy ni en el historial (regla de `docs/arquitectura.md`). La fila lleva
 * solo lo necesario para listar y actuar; nunca el DNI, la edad, la ficha médica, el apoderado ni el contacto (RN-20, RN-21, RNF-05).
 */

/** Cuántos alumnos trae cada página: fijo (criterio 8). */
export const ALUMNOS_POR_PAGINA = 50;

/** La página más alta que se acepta (criterio 8); más allá de la última, la respuesta es una página vacía y no un error. */
export const PAGINA_MAXIMA_LISTA = 10000;

/** Los valores de `mensualidad` de la consulta: los cuatro estados de la 010b y `SIN_MENSUALIDAD` (los alumnos con `mensualidad: null`). */
export const FILTROS_DE_MENSUALIDAD = [...ESTADOS_MENSUALIDAD, 'SIN_MENSUALIDAD'] as const;
export const filtroDeMensualidadSchema = z.enum(FILTROS_DE_MENSUALIDAD, {
  error: 'La mensualidad debe ser AL_DIA, POR_VENCER, VENCIDO, PENDIENTE_VERIFICACION o SIN_MENSUALIDAD.',
});
export type FiltroDeMensualidad = z.infer<typeof filtroDeMensualidadSchema>;

const paginaSchema = z
  .number('La página debe ser un número entero.')
  .int('La página debe ser un número entero.')
  .min(1, 'La página debe ser 1 o mayor.')
  .max(PAGINA_MAXIMA_LISTA, `La página debe ser ${PAGINA_MAXIMA_LISTA} o menor.`);

const textoBuscadoSchema = textoVisibleSchema({ sujeto: 'La búsqueda', min: 2, max: 60, visibles: 2 });

/**
 * El texto de la búsqueda (criterio 11): se recorta; vacío o solo espacios no filtra y vale `undefined`; si no, de 2 a 60 caracteres con al menos 2 visibles
 * (`textoVisibleSchema`: sin controles, sin caracteres de dirección del texto y sin caracteres que se ven en blanco). Cualquier otra cosa es un error en `texto`.
 */
export const textoDeLaListaSchema = z.string('La búsqueda debe ser un texto.').transform((texto, contexto) => {
  const recortado = texto.trim();
  if (recortado === '') return undefined;
  const resultado = textoBuscadoSchema.safeParse(recortado);
  if (resultado.success) return resultado.data;
  for (const problema of resultado.error.issues) contexto.addIssue({ code: 'custom', message: problema.message });
  return z.NEVER;
});

/** El mes de la vista por clase (025b, criterio 25): el mes en curso (M) o el siguiente (M+1), de Lima. */
export const MESES_DE_LA_LISTA = ['EN_CURSO', 'SIGUIENTE'] as const;
export const mesDeLaListaSchema = z.enum(MESES_DE_LA_LISTA, { error: 'El mes debe ser EN_CURSO o SIGUIENTE.' });
export type MesDeLaLista = z.infer<typeof mesDeLaListaSchema>;

/**
 * El cuerpo de `POST /api/alumnos/lista` (criterios 8 y 11 a 14; 025b, criterios 25 y 27). Estricto: una clave que no es del contrato (`academiaId`, `dni`, `porPagina`…) es un
 * error y no se ignora. `texto` es `textoDeLaListaSchema`: recortado, vacío no filtra, de 2 a 60 caracteres con 2 visibles y sin controles. `claseId` (UUID) pide la vista por clase y `mes`
 * (`EN_CURSO` por omisión) solo vale con `claseId`: sin ella es un error en el campo `mes`.
 */
export const consultaListaAlumnosSchema = z
  .strictObject({
    texto: textoDeLaListaSchema.optional(),
    estado: estadoConCarnetSchema.optional(),
    nivel: nivelNatacionSchema.optional(),
    conFoto: z.boolean('conFoto debe ser verdadero o falso.').optional(),
    mensualidad: filtroDeMensualidadSchema.optional(),
    pagina: paginaSchema.default(1),
    claseId: z.uuid('claseId debe ser un identificador válido.').optional(),
    /** La vista por día y hora (038b, criterio 39): con `nivel`, la clase o el grupo sin entrenador de ese nivel; sin él, toda la hora. Excluyente con `claseId`. */
    horario: z
      .strictObject({ diaSemana: diaSemanaSchema, horaInicio: horaBloqueSchema, nivel: nivelNatacionSchema.optional() })
      .optional(),
    mes: mesDeLaListaSchema.optional(),
  })
  .superRefine((consulta, contexto) => {
    if (consulta.claseId !== undefined && consulta.horario !== undefined) {
      contexto.addIssue({ code: 'custom', path: ['horario'], message: 'Usa claseId o horario, no los dos.' });
    }
    if (consulta.mes !== undefined && consulta.claseId === undefined && consulta.horario === undefined) {
      contexto.addIssue({
        code: 'custom',
        path: ['mes'],
        message: 'El mes solo se puede pedir junto con claseId u horario.',
      });
    }
  });
export type ConsultaListaAlumnos = z.infer<typeof consultaListaAlumnosSchema>;
export type ConsultaListaAlumnosEntrada = z.input<typeof consultaListaAlumnosSchema>;

/** Los estados que puede mostrar una fila: los tres de un alumno y `CLIENTE` (solo en la vista por clase de la 025b, DT-6). */
export const estadoDeLaFilaSchema = z.enum(['CLIENTE', ...estadoConCarnetSchema.options]);

/** Cada alumno de la lista, con las ocho claves exactas del criterio 4 (estricto). */
export const alumnoDeLaListaSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
  estado: estadoDeLaFilaSchema,
  mensualidad: estadoMensualidadSchema.nullable(),
  tieneFoto: z.boolean(),
  pagoPendiente: z.boolean(),
});
export type AlumnoDeLaLista = z.infer<typeof alumnoDeLaListaSchema>;

const horaDeClaseSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'La hora debe tener el formato HH:MM.');

/** La clase de la vista por clase (025b); en la 025a la respuesta lleva `clase: null` (DT-6). */
export const claseDeLaListaSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  diaSemana: diaSemanaSchema,
  horaInicio: horaDeClaseSchema,
  horaFin: horaDeClaseSchema,
  activo: z.boolean(),
});
export type ClaseDeLaLista = z.infer<typeof claseDeLaListaSchema>;

/** La respuesta de `POST /api/alumnos/lista` (criterios 4 y 8): una página de como mucho 50 alumnos y el total que cumple los filtros. */
export const listaAlumnosSchema = z.strictObject({
  mes: mesSchema,
  pagina: paginaSchema,
  porPagina: z.literal(ALUMNOS_POR_PAGINA),
  total: z.number().int().min(0),
  clase: claseDeLaListaSchema.nullable(),
  alumnos: z.array(alumnoDeLaListaSchema).max(ALUMNOS_POR_PAGINA),
});
export type ListaAlumnos = z.infer<typeof listaAlumnosSchema>;

/** Una clase activa con sus conteos, para el filtro «Clase» y «Ver alumnos (N)» (025b, criterio 29): sin entrenador ni nombres. `id` es `null` en un grupo «Sin entrenador asignado» (038b, criterio 39): se pide con `horario` y `nivel`. */
export const claseConConteoSchema = z.strictObject({
  id: z.uuid().nullable(),
  nivel: nivelNatacionSchema,
  diaSemana: diaSemanaSchema,
  horaInicio: horaDeClaseSchema,
  horaFin: horaDeClaseSchema,
  /** Las personas con una matrícula que ocupa cupo en la clase en el mes M. */
  total: z.number().int().min(0),
  /** Cuántas de ellas tienen el pago pendiente (la matrícula `RESERVADA`). */
  pagoPendiente: z.number().int().min(0),
});
export type ClaseConConteo = z.infer<typeof claseConConteoSchema>;

/** La respuesta de `GET /api/alumnos/clases` (025b, criterio 29): el mes M, las clases activas de la academia y los grupos sin entrenador con alumnos en M. */
export const clasesDeLaListaSchema = z.strictObject({
  mes: mesSchema,
  clases: z.array(claseConConteoSchema),
});
export type ClasesDeLaLista = z.infer<typeof clasesDeLaListaSchema>;
