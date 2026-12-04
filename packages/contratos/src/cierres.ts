import { z } from 'zod';
import { estadoClaseParticularSchema } from './clases-particulares';
import { fechaSchema, nivelNatacionSchema } from './horario';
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

/** Las horas de la franja: de 08:00 a 20:00, en punto (RN-09). */
export const HORA_MINIMA_DE_CIERRE = 8;
export const HORA_MAXIMA_DE_CIERRE = 20;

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
 * `POST /api/cierres` (criterio 7): la clave del intento, la fecha de Lima, si cierra todo el día o una franja `horaInicio`–`horaFin` en horas enteras de 08:00 a 20:00, el motivo y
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
        message: 'La hora de inicio debe ser una hora en punto de 08:00 a 19:00.',
      });
    }
    if (fin === null || fin <= HORA_MINIMA_DE_CIERRE || fin > HORA_MAXIMA_DE_CIERRE) {
      contexto.addIssue({
        code: 'custom',
        path: ['horaFin'],
        message: 'La hora de fin debe ser una hora en punto de 09:00 a 20:00.',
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

/** Un cierre de la lista, con el número de clases que afecta (0 si está anulado). */
export const cierreDeLaListaSchema = cierreSchema.extend({ clasesAfectadas: z.number().int().min(0) });
export type CierreDeLaLista = z.infer<typeof cierreDeLaListaSchema>;

/** `GET /api/cierres` (criterio 11): los cierres con fecha en el rango, de los dos estados, como mucho 500. */
export const respuestaCierresSchema = z.strictObject({
  desde: fechaSchema,
  hasta: fechaSchema,
  cierres: z.array(cierreDeLaListaSchema).max(TOPE_DE_LA_LISTA_DE_CIERRES),
  hayMas: z.boolean(),
});
export type RespuestaCierres = z.infer<typeof respuestaCierresSchema>;

/** Una clase afectada con sus alumnos (criterio 12): sin DNI, ficha médica, apoderado ni contacto. */
export const claseAfectadaSchema = z.strictObject({
  id: z.uuid(),
  nivel: nivelNatacionSchema,
  diaSemana: z.number().int().min(1).max(7),
  horaInicio: horaTextoSchema,
  horaFin: horaTextoSchema,
  entrenador: z.strictObject({ nombres: z.string(), apellidos: z.string() }),
  alumnos: z.array(
    z.strictObject({
      id: z.uuid(),
      nombres: z.string(),
      apellidos: z.string(),
      /** `true` si su matrícula está `RESERVADA` esperando la verificación de un pago. */
      pagoPendiente: z.boolean(),
    }),
  ),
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

/** `GET /api/cierres/{id}` (criterio 12): el cierre con las clases y las particulares afectadas (vacías si está anulado). */
export const detalleCierreSchema = z.strictObject({
  cierre: cierreSchema,
  clases: z.array(claseAfectadaSchema),
  clasesParticulares: z.array(claseParticularAfectadaSchema),
});
export type DetalleCierre = z.infer<typeof detalleCierreSchema>;
