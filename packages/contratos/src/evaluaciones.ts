import { z } from 'zod';
import { nivelNatacionSchema, type NivelNatacion } from './horario';
import { mesSchema } from './inscripcion';
import { textoVisibleSchema } from './texto';
import { cuerpoVacioSchema } from './usuarios';

/**
 * Evaluaciones, nivel por estilo y cambio de nivel (spec 013; HU-21, RN-18, D-07, D-12, D-15, DR-1 a DR-10). Todos los esquemas son estrictos: si el servicio armara una clave
 * de más (el DNI, un dato de contacto o médico, un id que la ruta no define), falla en lugar de filtrarla (RNF-05, Ley 29733).
 */

/** Los cuatro estilos, iguales para todas las academias (DR-1). */
export const ESTILOS = ['crol', 'espalda', 'pecho', 'mariposa'] as const;
export type Estilo = (typeof ESTILOS)[number];

/** El nombre de cada estilo para mostrarlo. */
export const NOMBRE_ESTILO: Readonly<Record<Estilo, string>> = {
  crol: 'Crol',
  espalda: 'Espalda',
  pecho: 'Pecho',
  mariposa: 'Mariposa',
};

/** Un tiempo de 25 m o de 50 m, en centésimas de segundo enteras (DT-11): de 1,00 s a 9:59,99. */
export const TIEMPO_MINIMO_CS = 100;
export const TIEMPO_MAXIMO_CS = 59_999;
export const OBSERVACIONES_MAXIMO = 1000;
export const MOTIVO_RECOMENDACION_MAXIMO = 300;
export const MOTIVO_RECHAZO_MAXIMO = 200;

export const tiempoEnCentesimasSchema = z
  .number('El tiempo debe ser un número.')
  .int('El tiempo debe ser un número entero de centésimas.')
  .min(TIEMPO_MINIMO_CS, 'El tiempo debe ser de al menos 1,00 segundo.')
  .max(TIEMPO_MAXIMO_CS, 'El tiempo debe ser menor de 10 minutos.');

/** `true` si es un tiempo que cumple su esquema: el orden entre 25 m y 50 m solo se juzga entre tiempos válidos (un tiempo fuera de rango ya tiene su propio error). */
function tiempoValido(tiempo: number | null): tiempo is number {
  return tiempo !== null && Number.isInteger(tiempo) && tiempo >= TIEMPO_MINIMO_CS && tiempo <= TIEMPO_MAXIMO_CS;
}

/** Un nivel de la escala (Básico, Intermedio o Avanzado) o `null`, que se muestra «Sin evaluar» (D-12). */
const nivelOpcionalSchema = nivelNatacionSchema.nullable();

const observacionesSchema = textoVisibleSchema({
  sujeto: 'Las observaciones',
  min: 1,
  max: OBSERVACIONES_MAXIMO,
  visibles: 1,
});

/** Los nueve campos de la evaluación, cada uno nulo si no se evaluó. */
const camposDeLaEvaluacion = {
  crol: nivelOpcionalSchema,
  espalda: nivelOpcionalSchema,
  pecho: nivelOpcionalSchema,
  mariposa: nivelOpcionalSchema,
  resistencia: nivelOpcionalSchema,
  respiracion: nivelOpcionalSchema,
  tiempo25m: tiempoEnCentesimasSchema.nullable(),
  tiempo50m: tiempoEnCentesimasSchema.nullable(),
  observaciones: observacionesSchema.nullable(),
};

/** Los nombres de los nueve campos, en el orden de la evaluación. */
export const CAMPOS_DE_LA_EVALUACION = [
  'crol',
  'espalda',
  'pecho',
  'mariposa',
  'resistencia',
  'respiracion',
  'tiempo25m',
  'tiempo50m',
  'observaciones',
] as const;
export type CampoDeLaEvaluacion = (typeof CAMPOS_DE_LA_EVALUACION)[number];

/**
 * `PUT /api/mis-alumnos/{id}/evaluacion` (criterio 7): el mes (que tiene que ser el mes en curso de Lima) y los nueve campos, cada uno puede ser `null`. Estricto: el alumno,
 * el entrenador, la academia, el año y el id no se aceptan del cliente. Una evaluación con los nueve campos en `null` no vale (campo `evaluacion`). Si vienen los dos tiempos, el de 50 m es mayor que el de 25 m (D-32, campo `tiempo50m`). Las observaciones se guardan
 * recortadas.
 */
export const guardarEvaluacionSchema = z
  .strictObject({ mes: mesSchema, ...camposDeLaEvaluacion })
  .refine((datos) => CAMPOS_DE_LA_EVALUACION.some((campo) => datos[campo] !== null), {
    path: ['evaluacion'],
    message: 'La evaluación necesita al menos un dato.',
  })
  .refine(
    (datos) => !(tiempoValido(datos.tiempo25m) && tiempoValido(datos.tiempo50m)) || datos.tiempo50m > datos.tiempo25m,
    {
      path: ['tiempo50m'],
      message: 'El tiempo de 50 m debe ser mayor que el de 25 m.',
    },
  );
export type GuardarEvaluacion = z.infer<typeof guardarEvaluacionSchema>;

/** Una evaluación guardada, tal como la devuelve el `PUT` (criterio 7). `actualizadaEn` en ISO 8601 UTC. */
export const evaluacionSchema = z.strictObject({
  mes: mesSchema,
  ...camposDeLaEvaluacion,
  actualizadaEn: z.iso.datetime(),
});
export type Evaluacion = z.infer<typeof evaluacionSchema>;

/**
 * Cómo quedó lo que el entrenador envió (041a, criterios 12 y 13): `PENDIENTE` hasta que recepción lo confirme; `CONFIRMADA` si mandó lo mismo que ya está confirmado y no había
 * nada pendiente.
 */
export const ESTADOS_DE_LA_EVALUACION_ENVIADA = ['PENDIENTE', 'CONFIRMADA'] as const;

/** La evaluación como la devuelve el `PUT`: la de siempre más su estado. `actualizadaEn` es cuándo la escribió el entrenador. */
export const evaluacionEnviadaSchema = evaluacionSchema.extend({ estado: z.enum(ESTADOS_DE_LA_EVALUACION_ENVIADA) });
export type EvaluacionEnviada = z.infer<typeof evaluacionEnviadaSchema>;

/** `{ evaluacion }`, la respuesta del `PUT` (criterio 7; 041a, criterio 12). */
export const respuestaEvaluacionSchema = z.strictObject({ evaluacion: evaluacionEnviadaSchema });
export type RespuestaEvaluacion = z.infer<typeof respuestaEvaluacionSchema>;

const nombreDePersonaSchema = z.strictObject({ nombres: z.string(), apellidos: z.string() });

/** Una evaluación de la lista del progreso del entrenador (criterio 12): con quién la hizo y si es suya. Sin ids. */
export const evaluacionDeLaListaDelEntrenadorSchema = evaluacionSchema.extend({
  entrenador: nombreDePersonaSchema,
  esMia: z.boolean(),
});
export type EvaluacionDeLaListaDelEntrenador = z.infer<typeof evaluacionDeLaListaDelEntrenadorSchema>;

/** Una evaluación de la lista de recepción (criterio 24): como la del entrenador, sin `esMia`. */
export const evaluacionDeLaListaDelPersonalSchema = evaluacionSchema.extend({ entrenador: nombreDePersonaSchema });
export type EvaluacionDeLaListaDelPersonal = z.infer<typeof evaluacionDeLaListaDelPersonalSchema>;

/** Una evaluación del panel del alumno (criterio 21): el mes, quién la hizo y los nueve campos. Sin ids ni `actualizadaEn`. */
export const evaluacionDelAlumnoSchema = z.strictObject({
  mes: mesSchema,
  entrenador: nombreDePersonaSchema,
  ...camposDeLaEvaluacion,
});
export type EvaluacionDelAlumno = z.infer<typeof evaluacionDelAlumnoSchema>;

export const ESTADOS_RECOMENDACION = ['PENDIENTE', 'APROBADA', 'RECHAZADA'] as const;
export type EstadoRecomendacion = (typeof ESTADOS_RECOMENDACION)[number];
export const estadoRecomendacionSchema = z.enum(ESTADOS_RECOMENDACION);

/** El nivel actual de cada estilo (criterio 13): el de la evaluación más reciente que lo evaluó, o `null` («Sin evaluar»). */
export const estilosSchema = z.strictObject({
  crol: nivelOpcionalSchema,
  espalda: nivelOpcionalSchema,
  pecho: nivelOpcionalSchema,
  mariposa: nivelOpcionalSchema,
});
export type NivelesPorEstilo = z.infer<typeof estilosSchema>;

const alumnoDelProgresoSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  nivel: nivelNatacionSchema,
});

/** Lo que tiene toda recomendación para quien la ve: estado, niveles, motivo y fechas. */
const camposDeLaRecomendacion = {
  estado: estadoRecomendacionSchema,
  nivelActual: nivelNatacionSchema,
  nivelPropuesto: nivelNatacionSchema,
  motivo: z.string(),
  motivoRechazo: z.string().nullable(),
  creadaEn: z.iso.datetime(),
  resueltaEn: z.iso.datetime().nullable(),
};

/** La recomendación más reciente del entrenador de la sesión (criterio 12; 041a, criterio 27): sin ids ni quién la resolvió. */
export const recomendacionDelEntrenadorSchema = z.strictObject({ ...camposDeLaRecomendacion, esMia: z.boolean() });
export type RecomendacionDelEntrenador = z.infer<typeof recomendacionDelEntrenadorSchema>;

/** Los estados de la última versión del mes del entrenador (041a, criterio 27): una reemplazada no se muestra. */
export const ESTADOS_DE_MI_EVALUACION = ['PENDIENTE', 'CONFIRMADA', 'RECHAZADA'] as const;

/** La última versión del mes del entrenador de la sesión, con su estado y, si se rechazó, el motivo (041a, criterio 27). */
export const miEvaluacionDelMesSchema = evaluacionSchema.extend({
  estado: z.enum(ESTADOS_DE_MI_EVALUACION),
  motivoRechazo: z.string().nullable(),
});
export type MiEvaluacionDelMes = z.infer<typeof miEvaluacionDelMesSchema>;

/**
 * `GET /api/mis-alumnos/{id}/evaluaciones` (criterio 12; 041a, criterio 27): `evaluaciones` y `estilos` salen solo de lo confirmado; `miEvaluacionDelMes` y `recomendacion` son las del
 * entrenador de la sesión; de otro solo se sabe que hay un cambio de nivel pendiente y a qué nivel (`pendienteDeOtro`).
 */
export const progresoDelEntrenadorSchema = z.strictObject({
  /** El mes en curso de Lima, `AAAA-MM`. */
  mesEnCurso: mesSchema,
  alumno: alumnoDelProgresoSchema,
  estilos: estilosSchema,
  miEvaluacionDelMes: miEvaluacionDelMesSchema.nullable(),
  evaluaciones: z.array(evaluacionDeLaListaDelEntrenadorSchema),
  recomendacion: recomendacionDelEntrenadorSchema.nullable(),
  pendienteDeOtro: z.strictObject({ nivelPropuesto: nivelNatacionSchema }).nullable(),
});
export type ProgresoDelEntrenador = z.infer<typeof progresoDelEntrenadorSchema>;

/**
 * `POST /api/mis-alumnos/{id}/recomendacion-nivel` (criterio 14): el nivel que se propone y el motivo, de 3 a 300 caracteres con 3 visibles. Estricto: el alumno, el entrenador,
 * el nivel actual y el estado no se aceptan del cliente.
 */
export const recomendarNivelSchema = z.strictObject({
  nivelPropuesto: nivelNatacionSchema,
  motivo: textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: MOTIVO_RECOMENDACION_MAXIMO }),
});
export type RecomendarNivel = z.infer<typeof recomendarNivelSchema>;

/** Una recomendación como la devuelven el `POST` del entrenador y la resolución de recepción (criterios 14, 17 y 18). */
export const recomendacionSchema = z.strictObject({ id: z.uuid(), ...camposDeLaRecomendacion });
export type Recomendacion = z.infer<typeof recomendacionSchema>;

/** `{ recomendacion }`, la respuesta del `POST` del entrenador y del rechazo (criterios 14 y 18). */
export const respuestaRecomendacionSchema = z.strictObject({ recomendacion: recomendacionSchema });
export type RespuestaRecomendacion = z.infer<typeof respuestaRecomendacionSchema>;

/** `{ recomendacion, alumno: { id, nivel } }`, la respuesta de la aprobación (criterio 17). */
export const respuestaAprobacionSchema = z.strictObject({
  recomendacion: recomendacionSchema,
  alumno: z.strictObject({ id: z.uuid(), nivel: nivelNatacionSchema }),
});
export type RespuestaAprobacion = z.infer<typeof respuestaAprobacionSchema>;

/** `POST /api/cambios-de-nivel/{id}/aprobacion` (criterio 17): sin cuerpo o `{}`; cualquier otra clave es un 400. */
export const aprobarCambioNivelSchema = cuerpoVacioSchema;

/** `POST /api/cambios-de-nivel/{id}/rechazo` (criterio 18): el motivo, de 3 a 200 caracteres con 3 visibles. */
export const rechazarCambioNivelSchema = z.strictObject({
  motivo: textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: MOTIVO_RECHAZO_MAXIMO }),
});
export type RechazarCambioNivel = z.infer<typeof rechazarCambioNivelSchema>;

/** Lo más que trae la bandeja (DT-21). */
export const TOPE_DE_LA_BANDEJA_DE_NIVEL = 200;

/** `GET /api/cambios-de-nivel` (criterio 16): las pendientes de la academia, de la más antigua a la más nueva. Sin DNI ni datos médicos. */
export const bandejaCambiosDeNivelSchema = z.strictObject({
  pendientes: z.array(
    z.strictObject({
      id: z.uuid(),
      alumno: alumnoDelProgresoSchema,
      nivelActual: nivelNatacionSchema,
      nivelPropuesto: nivelNatacionSchema,
      motivo: z.string(),
      entrenador: nombreDePersonaSchema,
      creadaEn: z.iso.datetime(),
    }),
  ),
  hayMas: z.boolean(),
});
export type BandejaCambiosDeNivel = z.infer<typeof bandejaCambiosDeNivelSchema>;

/** Una recomendación en el progreso que ve recepción (criterio 24): quién la hizo y quién la resolvió, por nombre. */
export const recomendacionDelPersonalSchema = z.strictObject({
  id: z.uuid(),
  ...camposDeLaRecomendacion,
  entrenador: nombreDePersonaSchema,
  resueltaPor: nombreDePersonaSchema.nullable(),
});
export type RecomendacionDelPersonal = z.infer<typeof recomendacionDelPersonalSchema>;

/** `GET /api/alumnos/{id}/progreso` (criterio 24): solo lectura. */
export const progresoDelPersonalSchema = z.strictObject({
  mesEnCurso: mesSchema,
  alumno: alumnoDelProgresoSchema,
  estilos: estilosSchema,
  evaluaciones: z.array(evaluacionDeLaListaDelPersonalSchema),
  recomendaciones: z.array(recomendacionDelPersonalSchema),
});
export type ProgresoDelPersonal = z.infer<typeof progresoDelPersonalSchema>;

/** `GET /api/mi-panel/progreso` (criterio 21): el nivel general, el de cada estilo y la evolución mes a mes. Sin ids, sin recomendaciones y sin `actualizadaEn` (DR-8). */
export const miProgresoSchema = z.strictObject({
  mesEnCurso: mesSchema,
  nivel: nivelNatacionSchema,
  estilos: estilosSchema,
  evaluaciones: z.array(evaluacionDelAlumnoSchema),
});
export type MiProgreso = z.infer<typeof miProgresoSchema>;

/** Lo que `nivelesPorEstilo` necesita de una evaluación: su mes, cuándo se guardó por última vez y los cuatro estilos. */
export interface EvaluacionParaNiveles {
  /** `AAAA-MM`. */
  readonly mes: string;
  /** ISO 8601. */
  readonly actualizadaEn: string;
  readonly crol: NivelNatacion | null;
  readonly espalda: NivelNatacion | null;
  readonly pecho: NivelNatacion | null;
  readonly mariposa: NivelNatacion | null;
}

/**
 * El nivel actual de cada estilo (criterio 13; D-12, D-15, DR-5): el valor de ese estilo en la evaluación más reciente que lo evaluó (no `null`), ordenando por mes y, dentro del
 * mismo mes, por `actualizadaEn`; `null` si ninguna lo evaluó. Con el mismo mes y la misma hora gana la que viene antes en la lista. No usa el nivel general. Pura.
 */
export function nivelesPorEstilo(evaluaciones: readonly EvaluacionParaNiveles[]): NivelesPorEstilo {
  const masRecientePrimero = [...evaluaciones].sort((a, b) => {
    if (a.mes !== b.mes) return a.mes < b.mes ? 1 : -1;
    return Date.parse(b.actualizadaEn) - Date.parse(a.actualizadaEn);
  });
  const elegir = (estilo: Estilo): NivelNatacion | null =>
    masRecientePrimero.find((evaluacion) => evaluacion[estilo] !== null)?.[estilo] ?? null;
  return { crol: elegir('crol'), espalda: elegir('espalda'), pecho: elegir('pecho'), mariposa: elegir('mariposa') };
}

function conDosCifras(valor: number): string {
  return String(valor).padStart(2, '0');
}

/** Un tiempo en centésimas como lo lee una persona: `1845` → `18,45 s`; `6530` → `1:05,30` (criterio 26). */
export function formatearTiempo(centesimas: number): string {
  const total = Math.trunc(centesimas);
  if (total < 6000) return `${Math.floor(total / 100)},${conDosCifras(total % 100)} s`;
  const minutos = Math.floor(total / 6000);
  const resto = total - minutos * 6000;
  return `${minutos}:${conDosCifras(Math.floor(resto / 100))},${conDosCifras(resto % 100)}`;
}

const TIEMPO_ESCRITO = /^(?:([0-9]{1,2}):)?([0-9]{1,2})(?:[,.]([0-9]{1,2}))?$/;

/**
 * Un tiempo escrito («segundos,centésimas» o «minutos:segundos,centésimas») en centésimas enteras, o `null` si no se entiende. Separa minutos, segundos y centésimas: nunca
 * pasa por un número de coma flotante. `18,4` son 18,40 s. Con minutos, los segundos son de 0 a 59. No valida el rango del esquema (100 a 59 999).
 */
export function tiempoDesdeTexto(texto: string): number | null {
  const coincidencia = TIEMPO_ESCRITO.exec(texto.trim());
  if (coincidencia === null) return null;
  const minutos = coincidencia[1] === undefined ? 0 : Number(coincidencia[1]);
  const segundos = Number(coincidencia[2]);
  const decimales = coincidencia[3] ?? '';
  const centesimas = decimales === '' ? 0 : Number(decimales.padEnd(2, '0'));
  if (coincidencia[1] !== undefined && segundos > 59) return null;
  return minutos * 6000 + segundos * 100 + centesimas;
}
