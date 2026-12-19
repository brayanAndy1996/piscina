import { z } from 'zod';
import { diaSemanaSchema, horaBloqueSchema, nivelNatacionSchema } from './horario';
import { mesSchema } from './inscripcion';

/**
 * Clases de la semana (spec 004, HU-17): nivel, día, bloque de 1 hora, entrenador y aforo. Un `PATCH` solo cambia el entrenador, el
 * aforo, si está activa (DR-4 de 004) y, desde la 031a, su vigencia: para mover una clase se desactiva y se crea otra.
 */

/**
 * Vigencia de una clase (spec 031a, D-40): el mes desde el que se dicta y el mes hasta el que se dicta, `AAAA-MM`. Los dos son opcionales y `null`
 * significa «sin inicio» o «sin fin»: sin vigencia, la clase se dicta todos los meses. La base guarda el día 1 y el último día de esos meses.
 */
export const MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA = 'El mes de fin no puede ser anterior al de inicio.';

/** El año de la vigencia de entrada va de 2000 a 2100 (DT-16 de 031a): se exige aquí y no en `mesSchema`, que comparten otros contratos. */
export const ANIO_MINIMO_DE_VIGENCIA = 2000;
export const ANIO_MAXIMO_DE_VIGENCIA = 2100;
export const MENSAJE_ANIO_DE_VIGENCIA = `El mes debe ser de un año entre ${ANIO_MINIMO_DE_VIGENCIA} y ${ANIO_MAXIMO_DE_VIGENCIA}.`;

/** Un texto mal formado ya tiene el error del formato de `mesSchema`; el del rango solo sale con un `AAAA-MM` bien formado. */
const vigenciaDeEntradaSchema = mesSchema
  .refine(
    (mes) =>
      !/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(mes) ||
      (Number(mes.slice(0, 4)) >= ANIO_MINIMO_DE_VIGENCIA && Number(mes.slice(0, 4)) <= ANIO_MAXIMO_DE_VIGENCIA),
    {
      message: MENSAJE_ANIO_DE_VIGENCIA,
    },
  )
  .nullable();

/** La vigencia tal como se devuelve (sin rango: lo guardado puede venir de antes). */
const vigenciaDeClaseSchema = mesSchema.nullable();

interface PedidoConVigencia {
  vigenciaInicio?: string | null | undefined;
  vigenciaFin?: string | null | undefined;
}

/** «fin ≥ inicio» cuando vienen los dos (criterio 11 de 031a): el error sale en `vigenciaFin`. */
function exigirVigenciaOrdenada(cuerpo: PedidoConVigencia, contexto: z.RefinementCtx): void {
  const { vigenciaInicio, vigenciaFin } = cuerpo;
  if (typeof vigenciaInicio === 'string' && typeof vigenciaFin === 'string' && vigenciaFin < vigenciaInicio) {
    contexto.addIssue({ code: 'custom', path: ['vigenciaFin'], message: MENSAJE_VIGENCIA_DE_CLASE_INVERTIDA });
  }
}

/** Aforo de cada clase (RN-11): entero de 20 a 50, con los dos extremos incluidos. */
export const AFORO_MINIMO = 20;
export const AFORO_MAXIMO = 50;

const aforoSchema = z
  .number('El aforo debe ser un número entero de 20 a 50.')
  .int('El aforo debe ser un número entero de 20 a 50.')
  .min(AFORO_MINIMO, `El aforo debe ser de ${AFORO_MINIMO} a ${AFORO_MAXIMO} alumnos.`)
  .max(AFORO_MAXIMO, `El aforo debe ser de ${AFORO_MINIMO} a ${AFORO_MAXIMO} alumnos.`);

const entrenadorIdSchema = z.uuid('El entrenador no es válido.');

/** `POST /api/clases`: estricto; la academia sale de la sesión, nunca del cuerpo. */
export const crearClaseSchema = z
  .strictObject({
    nivel: nivelNatacionSchema,
    diaSemana: diaSemanaSchema,
    horaInicio: horaBloqueSchema,
    entrenadorId: entrenadorIdSchema,
    aforo: aforoSchema,
    vigenciaInicio: vigenciaDeEntradaSchema.optional(),
    vigenciaFin: vigenciaDeEntradaSchema.optional(),
  })
  .superRefine(exigirVigenciaOrdenada);
export type CrearClase = z.infer<typeof crearClaseSchema>;

/**
 * Los días de un lote (spec 024, P15): de 1 a 7 elementos, cada uno de 1 (lunes) a 7 (domingo), sin repetidos. El error de la lista
 * entera (no es lista, vacía, repetidos, más de 7) sale con el campo `diasSemana`; el de un elemento, con `diasSemana.<índice>`.
 */
const diasSemanaSchema = z
  .array(diaSemanaSchema, 'Los días deben ser una lista.')
  .min(1, 'Elige al menos un día.')
  .max(7, 'Elige como mucho 7 días.')
  .refine((dias) => new Set(dias).size === dias.length, { message: 'Los días no pueden repetirse.' });

/**
 * `POST /api/clases/lote` (spec 024): una clase independiente por cada día de `diasSemana`, con el mismo nivel, hora, entrenador y
 * aforo. Estricto; la academia sale de la sesión, nunca del cuerpo.
 */
export const crearClasesLoteSchema = z
  .strictObject({
    nivel: nivelNatacionSchema,
    diasSemana: diasSemanaSchema,
    horaInicio: horaBloqueSchema,
    entrenadorId: entrenadorIdSchema,
    aforo: aforoSchema,
    vigenciaInicio: vigenciaDeEntradaSchema.optional(),
    vigenciaFin: vigenciaDeEntradaSchema.optional(),
  })
  .superRefine(exigirVigenciaOrdenada);
export type CrearClasesLote = z.infer<typeof crearClasesLoteSchema>;

/**
 * `PATCH /api/clases/{id}`: estricto; el nivel, el día y la hora no se cambian (DR-4). Debe venir al menos un campo de la clase.
 * `confirmarAforoMenor` (005, DR-5 de 004) confirma bajar el aforo por debajo de los inscritos; no cuenta como "un campo".
 */
export const actualizarClaseSchema = z
  .strictObject({
    entrenadorId: entrenadorIdSchema.optional(),
    aforo: aforoSchema.optional(),
    activo: z.boolean('El estado debe ser verdadero o falso.').optional(),
    confirmarAforoMenor: z.boolean('La confirmación debe ser verdadera o falsa.').optional(),
    /** 031a (D-40): solo los que vienen cambian; `null` quita el inicio o el fin. */
    vigenciaInicio: vigenciaDeEntradaSchema.optional(),
    vigenciaFin: vigenciaDeEntradaSchema.optional(),
  })
  .superRefine((cuerpo, contexto) => {
    const campos = [cuerpo.entrenadorId, cuerpo.aforo, cuerpo.activo, cuerpo.vigenciaInicio, cuerpo.vigenciaFin];
    if (campos.every((valor) => valor === undefined)) {
      contexto.addIssue({ code: 'custom', message: 'Envía al menos un campo de la clase.' });
    }
    exigirVigenciaOrdenada(cuerpo, contexto);
  });
export type ActualizarClase = z.infer<typeof actualizarClaseSchema>;

/** El entrenador de una clase tal como lo ve el administrador: sin DNI ni otros datos personales. */
export const entrenadorDeClaseSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  activo: z.boolean(),
});
export type EntrenadorDeClase = z.infer<typeof entrenadorDeClaseSchema>;

export const claseSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  diaSemana: diaSemanaSchema,
  horaInicio: horaBloqueSchema,
  /** Una hora después de `horaInicio` (`"20:00"` para la clase de las `"19:00"`), por eso no usa `horaBloqueSchema`. */
  horaFin: z.string(),
  aforo: aforoSchema,
  activo: z.boolean(),
  /** 031a (D-40): el mes desde el que se dicta (`AAAA-MM`) o `null` si no tiene inicio. */
  vigenciaInicio: vigenciaDeClaseSchema,
  /** 031a (D-40): el mes hasta el que se dicta (`AAAA-MM`) o `null` si no tiene fin. */
  vigenciaFin: vigenciaDeClaseSchema,
  entrenador: entrenadorDeClaseSchema,
});
export type Clase = z.infer<typeof claseSchema>;

export const respuestaClaseSchema = z.strictObject({ clase: claseSchema });
export type RespuestaClase = z.infer<typeof respuestaClaseSchema>;

/** Las clases que creó un lote, de lunes a domingo. */
export const respuestaClasesLoteSchema = z.strictObject({ clases: z.array(claseSchema).min(1).max(7) });
export type RespuestaClasesLote = z.infer<typeof respuestaClasesLoteSchema>;

/** `detalles` del 409 `CLASE_DUPLICADA` o `ENTRENADOR_OCUPADO` de un lote: el primer día (1 a 7) que chocó. */
export const detallesChoqueDeLoteSchema = z.strictObject({ diaSemana: diaSemanaSchema });
export type DetallesChoqueDeLote = z.infer<typeof detallesChoqueDeLoteSchema>;

/** `detalles` del 409 `VIGENCIA_CON_INSCRITOS` (031a, criterio 4): los meses (`AAAA-MM`, en orden) con alumnos que la vigencia nueva deja fuera. */
export const detallesVigenciaConInscritosSchema = z.strictObject({ meses: z.array(mesSchema).min(1) });
export type DetallesVigenciaConInscritos = z.infer<typeof detallesVigenciaConInscritosSchema>;

export const respuestaListaClasesSchema = z.strictObject({ clases: z.array(claseSchema) });
export type RespuestaListaClases = z.infer<typeof respuestaListaClasesSchema>;

/**
 * `GET /api/clases/ocupacion` (spec 005b, criterio 40; PB13): un elemento por cada clase de la academia, activa o no. `inscritos` es la mayor
 * ocupación entre el mes en curso y los siguientes (la cifra de los 409 de DR-5) y `cuposRestantes`, `max(0, aforo - ocupación del mes en curso)`.
 */
export const respuestaOcupacionSchema = z.strictObject({
  /** `AAAA-MM`: el mes en curso en Lima. */
  mes: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, 'El mes debe tener el formato AAAA-MM.'),
  ocupacion: z.array(
    z.strictObject({
      claseId: z.uuid(),
      inscritos: z.number().int().min(0),
      cuposRestantes: z.number().int().min(0),
    }),
  ),
});
export type RespuestaOcupacion = z.infer<typeof respuestaOcupacionSchema>;
