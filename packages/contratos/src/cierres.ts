import { z } from 'zod';
import { estadoClaseParticularSchema } from './clases-particulares';
import { diaSemanaSchema, fechaSchema, nivelNatacionSchema } from './horario';
import { textoVisibleSchema } from './texto';

/**
 * Días de cierre (spec 017a; HU-41, RN-09, RN-33, D-08, D-23): el administrador registra cuándo cierra la piscina (un día completo o una franja de horas enteras) y la API
 * decide todo lo demás. Los esquemas de entrada son estrictos: la academia, el estado, quién registra y cuándo no se aceptan del cliente. Las fechas y las horas son de Lima.
 */

/** Por qué cierra la piscina (sección 9.1, `DIA_CIERRE`). */
export const MOTIVOS_CIERRE = ['FERIADO', 'MANTENIMIENTO', 'OTRO'] as const;
export type MotivoCierre = (typeof MOTIVOS_CIERRE)[number];
export const motivoCierreSchema = z.enum(MOTIVOS_CIERRE);

/** `VIGENTE → ANULADO` y nada más: un cierre anulado se conserva y no tiene ningún efecto. */
export const ESTADOS_CIERRE = ['VIGENTE', 'ANULADO'] as const;
export type EstadoCierre = (typeof ESTADOS_CIERRE)[number];
export const estadoCierreSchema = z.enum(ESTADOS_CIERRE);

/** Cuántos cierres trae la lista como mucho (criterio 11). */
export const TOPE_DE_LA_LISTA_DE_CIERRES = 500;
/** Hasta cuántos días después de hoy se registra un cierre (DR-3) y cuántos días abarca como mucho el rango de la lista. */
export const DIAS_MAXIMOS_ADELANTE_DE_UN_CIERRE = 366;
export const DIAS_MAXIMOS_DEL_RANGO_DE_CIERRES = 366;

/** Las horas de la franja: de 06:00 a 21:00, en punto (RN-09, P3). */
export const HORA_MINIMA_DE_CIERRE = 6;
export const HORA_MAXIMA_DE_CIERRE = 21;

const PATRON_HORA = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const horaTextoSchema = z
  .string('La hora debe ser un texto HH:MM.')
  .regex(PATRON_HORA, 'La hora debe tener el formato HH:MM.');

/** La hora entera de un `HH:MM` en punto; `null` si no tiene esa forma o no está en punto. */
function horaEnPunto(hora: string): number | null {
  const partes = PATRON_HORA.exec(hora);
  return partes && partes[2] === '00' ? Number(partes[1]) : null;
}

/** El detalle que ven alumnos y entrenadores: de 3 a 200 caracteres visibles. */
const detalleSchema = textoVisibleSchema({ sujeto: 'El detalle', min: 3, max: 200 });
/** El motivo de una anulación: de 3 a 200 caracteres visibles. */
const motivoDeAnulacionSchema = textoVisibleSchema({ sujeto: 'El motivo', min: 3, max: 200 });

/**
 * `POST /api/cierres` (criterio 7): la clave del intento, la fecha de Lima, si cierra todo el día o una franja `horaInicio`–`horaFin` en horas enteras de 06:00 a 21:00, el motivo y
 * un detalle opcional (obligatorio con `OTRO`). Estricto. Con `todoElDia` las horas se prohíben; sin él, son obligatorias.
 */
export const registrarCierreSchema = z
  .strictObject({
    claveIdempotencia: z.uuid('La clave del cierre no es válida.'),
    fecha: fechaSchema,
    todoElDia: z.boolean('Indica si el cierre es de todo el día con verdadero o falso.'),
    horaInicio: horaTextoSchema.optional(),
    horaFin: horaTextoSchema.optional(),
    motivo: motivoCierreSchema,
    detalle: detalleSchema.optional(),
  })
  .superRefine((cuerpo, contexto) => {
    if (cuerpo.motivo === 'OTRO' && cuerpo.detalle === undefined) {
      contexto.addIssue({
        code: 'custom',
        path: ['detalle'],
        message: 'Con el motivo «Otro» el detalle es obligatorio.',
      });
    }
    if (cuerpo.todoElDia) {
      if (cuerpo.horaInicio !== undefined) {
        contexto.addIssue({
          code: 'custom',
          path: ['horaInicio'],
          message: 'Un cierre de todo el día no lleva horas.',
        });
      }
      if (cuerpo.horaFin !== undefined) {
        contexto.addIssue({ code: 'custom', path: ['horaFin'], message: 'Un cierre de todo el día no lleva horas.' });
      }
      return;
    }
    if (cuerpo.horaInicio === undefined) {
      contexto.addIssue({ code: 'custom', path: ['horaInicio'], message: 'Indica la hora en que empieza el cierre.' });
    }
    if (cuerpo.horaFin === undefined) {
      contexto.addIssue({ code: 'custom', path: ['horaFin'], message: 'Indica la hora en que termina el cierre.' });
    }
    if (cuerpo.horaInicio === undefined || cuerpo.horaFin === undefined) return;
    const inicio = horaEnPunto(cuerpo.horaInicio);
    const fin = horaEnPunto(cuerpo.horaFin);
    if (inicio === null || inicio < HORA_MINIMA_DE_CIERRE || inicio >= HORA_MAXIMA_DE_CIERRE) {
      contexto.addIssue({
        code: 'custom',
        path: ['horaInicio'],
        message: 'La hora de inicio debe ser una hora en punto de 06:00 a 20:00.',
      });
    }
    if (fin === null || fin <= HORA_MINIMA_DE_CIERRE || fin > HORA_MAXIMA_DE_CIERRE) {
      contexto.addIssue({
        code: 'custom',
        path: ['horaFin'],
        message: 'La hora de fin debe ser una hora en punto de 07:00 a 21:00.',
      });
    }
    if (inicio !== null && fin !== null && inicio >= fin) {
      contexto.addIssue({
        code: 'custom',
        path: ['horaFin'],
        message: 'La hora de fin debe ser posterior a la de inicio.',
      });
    }
  });
export type RegistrarCierre = z.infer<typeof registrarCierreSchema>;

/** `POST /api/cierres/{id}/anulacion` (criterio 9): el motivo. Estricto. */
export const anularCierreSchema = z.strictObject({ motivo: motivoDeAnulacionSchema });
export type AnularCierre = z.infer<typeof anularCierreSchema>;

/** Un cierre tal como lo devuelve la API (criterio 19): las horas son `HH:MM` o `null` si es de todo el día; nunca lleva quién lo registró ni la clave. */
export const cierreSchema = z.strictObject({
  id: z.uuid(),
  fecha: fechaSchema,
  todoElDia: z.boolean(),
  horaInicio: horaTextoSchema.nullable(),
  horaFin: horaTextoSchema.nullable(),
  motivo: motivoCierreSchema,
  detalle: z.string().nullable(),
  estado: estadoCierreSchema,
  registradoEn: z.iso.datetime(),
  anulacion: z.strictObject({ en: z.iso.datetime(), motivo: z.string() }).nullable(),
});
export type Cierre = z.infer<typeof cierreSchema>;

/** La respuesta de registrar (201, o 200 en el reintento con la misma clave) y de anular. */
export const respuestaCierreSchema = z.strictObject({ cierre: cierreSchema });
export type RespuestaCierre = z.infer<typeof respuestaCierreSchema>;

/** Los parámetros de `GET /api/cierres` (criterio 11): el rango de fechas. Estricto; que `desde` no pase de `hasta` y el ancho del rango lo decide el servicio. */
export const consultaCierresSchema = z.strictObject({
  desde: fechaSchema.optional(),
  hasta: fechaSchema.optional(),
});
export type ConsultaCierres = z.infer<typeof consultaCierresSchema>;

/**
 * La recuperación de una clase cerrada (spec 017b, criterio 26): la fecha y la hora de la sesión de reemplazo, en Lima, y cuándo se asignó y se cambió por última vez. Sin ids ni el actor.
 */
export const recuperacionSchema = z.strictObject({
  fecha: fechaSchema,
  horaInicio: horaTextoSchema,
  horaFin: horaTextoSchema,
  asignadaEn: z.iso.datetime(),
  actualizadaEn: z.iso.datetime(),
});
export type Recuperacion = z.infer<typeof recuperacionSchema>;

/** Un cierre de la lista, con el número de clases que afecta (0 si está anulado) y, desde la 017b, cuántas de ellas aún no tienen recuperación. */
export const cierreDeLaListaSchema = cierreSchema.extend({
  clasesAfectadas: z.number().int().min(0),
  clasesSinRecuperacion: z.number().int().min(0).optional(),
});
export type CierreDeLaLista = z.infer<typeof cierreDeLaListaSchema>;

/** `GET /api/cierres` (criterio 11): los cierres con fecha en el rango, de los dos estados, como mucho 500. */
export const respuestaCierresSchema = z.strictObject({
  desde: fechaSchema,
  hasta: fechaSchema,
  cierres: z.array(cierreDeLaListaSchema).max(TOPE_DE_LA_LISTA_DE_CIERRES),
  hayMas: z.boolean(),
});
export type RespuestaCierres = z.infer<typeof respuestaCierresSchema>;

/** Un alumno afectado por un cierre (criterio 12): sin DNI, ficha médica, apoderado ni contacto. */
const alumnoAfectadoSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string(),
  apellidos: z.string(),
  /** `true` si su matrícula está `RESERVADA` esperando la verificación de un pago. */
  pagoPendiente: z.boolean(),
});

/** Una clase afectada con sus alumnos (criterio 12): sin DNI, ficha médica, apoderado ni contacto. */
export const claseAfectadaSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  diaSemana: z.number().int().min(1).max(7),
  horaInicio: horaTextoSchema,
  horaFin: horaTextoSchema,
  entrenador: z.strictObject({ nombres: z.string(), apellidos: z.string() }),
  alumnos: z.array(alumnoAfectadoSchema),
  /** La recuperación asignada o `null` si aún no la tiene (017b, criterio 12). */
  recuperacion: recuperacionSchema.nullable().optional(),
});
export type ClaseAfectada = z.infer<typeof claseAfectadaSchema>;

/** Una clase particular que se cruza con el cierre (criterio 12): el administrador la reprograma desde la 016. */
export const claseParticularAfectadaSchema = z.strictObject({
  id: z.uuid(),
  fecha: fechaSchema,
  horaInicio: horaTextoSchema,
  horaFin: horaTextoSchema,
  estado: estadoClaseParticularSchema,
  alumno: z.strictObject({ nombres: z.string(), apellidos: z.string() }),
  entrenador: z.strictObject({ nombres: z.string(), apellidos: z.string() }),
});
export type ClaseParticularAfectada = z.infer<typeof claseParticularAfectadaSchema>;

/**
 * Un horario sin entrenador afectado por un cierre (038a, criterio 10): el nivel, el día, la hora y sus alumnos. No lleva recuperación hasta que exista su clase; entonces pasa a `clases`.
 */
export const horarioSinClaseAfectadoSchema = z.strictObject({
  nivel: nivelNatacionSchema,
  diaSemana: diaSemanaSchema,
  horaInicio: horaTextoSchema,
  horaFin: horaTextoSchema,
  alumnos: z.array(alumnoAfectadoSchema),
});
export type HorarioSinClaseAfectado = z.infer<typeof horarioSinClaseAfectadoSchema>;

/** `GET /api/cierres/{id}` (criterio 12): el cierre con las clases, las particulares y los horarios sin entrenador afectados (vacíos si está anulado). */
export const detalleCierreSchema = z.strictObject({
  cierre: cierreSchema,
  clases: z.array(claseAfectadaSchema),
  clasesParticulares: z.array(claseParticularAfectadaSchema),
  /** La API la manda siempre; es opcional como `recuperacion`, para que un detalle sin ella siga siendo válido. */
  horariosSinClase: z.array(horarioSinClaseAfectadoSchema).optional(),
});
export type DetalleCierre = z.infer<typeof detalleCierreSchema>;

/**
 * `PUT /api/cierres/{id}/recuperaciones/{claseId}` (017b, criterio 26): la fecha y la hora en punto de la recuperación y, al cambiarla, el motivo (de 3 a 200 caracteres visibles). Estricto: la hora de
 * fin la pone la API (una hora después) y la academia y el actor salen de la sesión. Qué fechas y horas valen lo decide la API.
 */
export const asignarRecuperacionSchema = z.strictObject({
  fecha: fechaSchema,
  horaInicio: horaTextoSchema.refine((hora) => {
    const entera = horaEnPunto(hora);
    return entera !== null && entera >= HORA_MINIMA_DE_CIERRE && entera < HORA_MAXIMA_DE_CIERRE;
  }, 'La hora debe ser una hora en punto de 06:00 a 20:00.'),
  motivo: motivoDeAnulacionSchema.optional(),
});
export type AsignarRecuperacion = z.infer<typeof asignarRecuperacionSchema>;

/** La respuesta del `PUT` de una recuperación. */
export const respuestaRecuperacionSchema = z.strictObject({ recuperacion: recuperacionSchema });
export type RespuestaRecuperacion = z.infer<typeof respuestaRecuperacionSchema>;

/** Una clase cerrada en el panel del alumno (criterio 36): sin ids ni el entrenador. */
const claseDeUnCierreSchema = z.strictObject({
  diaSemana: z.number().int().min(1).max(7),
  horaInicio: horaTextoSchema,
  horaFin: horaTextoSchema,
  nivel: nivelNatacionSchema,
});

/** Una ocurrencia cerrada que ve el alumno o el apoderado (criterio 36), con su recuperación (`fecha` y horas, sin ids) o `null` si falta definirla. */
export const cierreDelAlumnoSchema = z.strictObject({
  fecha: fechaSchema,
  todoElDia: z.boolean(),
  horaInicio: horaTextoSchema.nullable(),
  horaFin: horaTextoSchema.nullable(),
  motivo: motivoCierreSchema,
  detalle: z.string().nullable(),
  clase: claseDeUnCierreSchema,
  recuperacion: z
    .strictObject({ fecha: fechaSchema, horaInicio: horaTextoSchema, horaFin: horaTextoSchema })
    .nullable(),
  /** Con `recuperacion: null`: la clase ya tiene una recuperación, pero no le toca a este alumno (038, criterio 13 b). Sin el campo, falta definirla. */
  recuperacionNoLeToca: z.literal(true).optional(),
});
export type CierreDelAlumno = z.infer<typeof cierreDelAlumnoSchema>;

/** `GET /api/mi-panel/cierres` (criterio 36). */
export const misCierresSchema = z.strictObject({ hoy: fechaSchema, cierres: z.array(cierreDelAlumnoSchema) });
export type MisCierres = z.infer<typeof misCierresSchema>;

/** Una clase del entrenador afectada por un cierre (criterio 37): su hora, su nivel, cuántos alumnos la tenían en su mensualidad y su recuperación o `null`. Sin nombres de alumnos. */
export const claseDelEntrenadorCerradaSchema = z.strictObject({
  diaSemana: z.number().int().min(1).max(7),
  horaInicio: horaTextoSchema,
  horaFin: horaTextoSchema,
  nivel: nivelNatacionSchema,
  alumnosAfectados: z.number().int().min(0),
  recuperacion: z
    .strictObject({ fecha: fechaSchema, horaInicio: horaTextoSchema, horaFin: horaTextoSchema })
    .nullable(),
});
export type ClaseDelEntrenadorCerrada = z.infer<typeof claseDelEntrenadorCerradaSchema>;

/** Un cierre vigente que afecta a clases del entrenador. */
export const cierreDelEntrenadorSchema = z.strictObject({
  fecha: fechaSchema,
  todoElDia: z.boolean(),
  horaInicio: horaTextoSchema.nullable(),
  horaFin: horaTextoSchema.nullable(),
  motivo: motivoCierreSchema,
  detalle: z.string().nullable(),
  clases: z.array(claseDelEntrenadorCerradaSchema),
});
export type CierreDelEntrenador = z.infer<typeof cierreDelEntrenadorSchema>;

/** `GET /api/mi-horario/cierres` (criterio 37). */
export const cierresDelEntrenadorSchema = z.strictObject({
  hoy: fechaSchema,
  cierres: z.array(cierreDelEntrenadorSchema),
});
export type CierresDelEntrenador = z.infer<typeof cierresDelEntrenadorSchema>;
