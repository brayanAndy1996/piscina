import { z } from 'zod';
import { fechaSchema } from './horario';
import {
  apellidosSchema,
  contactoEmergenciaSchema,
  correoSchema,
  direccionSchema,
  GRADOS_COLEGIO,
  gradoColegioSchema,
  nombresSchema,
  PARENTESCOS,
  parentescoSchema,
  seguroSchema,
  telefonoCelularSchema,
  textoMedicoSchema,
  TIPOS_SANGRE,
  tipoSangreSchema,
  versionConsentimientosSchema,
} from './inscripcion';
import { dniSchema } from './sesion';

/**
 * Edición de los datos del alumno (spec 042): `GET` y `PUT /api/alumnos/{id}/datos`. El cuerpo del `PUT` va completo (DT-3): todas las claves
 * son obligatorias, lo vacío va como `null` y una clave de más es un 400. Cada campo usa las reglas de la inscripción. Lo que depende de hoy
 * (la fecha de nacimiento, el menor, el apoderado, el contacto y la confirmación) lo comprueban el servicio y la web con la `hoy` de la API.
 */

/** Los estados de un alumno que se puede editar: todos menos `CLIENTE` (P-1). */
export const ESTADOS_DE_ALUMNO_EDITABLE = ['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO'] as const;
export type EstadoDeAlumnoEditable = (typeof ESTADOS_DE_ALUMNO_EDITABLE)[number];

/** La huella SHA-256, en hexadecimal, de los datos editables tal como están guardados (DT-4). */
export const versionDeDatosSchema = z
  .string('La versión debe ser un texto.')
  .regex(/^[0-9a-f]{64}$/, 'La versión de los datos no es válida.');

export const alumnoEditableSchema = z.strictObject({
  dni: dniSchema,
  nombres: nombresSchema,
  apellidos: apellidosSchema,
  fechaNacimiento: fechaSchema,
  telefono: telefonoCelularSchema,
  correo: correoSchema.nullable(),
  direccion: direccionSchema.nullable(),
  gradoColegio: gradoColegioSchema.nullable(),
});

export const fichaMedicaEditableSchema = z.strictObject({
  tipoSangre: tipoSangreSchema.nullable(),
  enfermedades: textoMedicoSchema('Las enfermedades').nullable(),
  alergias: textoMedicoSchema('Las alergias').nullable(),
  medicamentos: textoMedicoSchema('Los medicamentos').nullable(),
  seguro: seguroSchema.nullable(),
  contactoEmergencia: contactoEmergenciaSchema.nullable(),
});

export const apoderadoEditableSchema = z.strictObject({
  nombres: nombresSchema,
  apellidos: apellidosSchema,
  dni: dniSchema,
  telefono: telefonoCelularSchema,
  parentesco: parentescoSchema,
  correo: correoSchema.nullable(),
});

/** `PUT /api/alumnos/{id}/datos`. `confirmacionDelApoderado` solo va cuando el alumno pasa a ser menor (criterio 22). */
export const editarDatosAlumnoSchema = z
  .strictObject({
    version: versionDeDatosSchema,
    alumno: alumnoEditableSchema,
    fichaMedica: fichaMedicaEditableSchema,
    apoderado: apoderadoEditableSchema.nullable(),
    confirmacionDelApoderado: z.strictObject({ version: versionConsentimientosSchema }).optional(),
  })
  .superRefine((datos, contexto) => {
    // El DNI del apoderado puede repetirse con el de otras personas, pero no puede ser el del alumno (criterio 16).
    if (datos.apoderado !== null && datos.apoderado.dni === datos.alumno.dni) {
      contexto.addIssue({
        code: 'custom',
        path: ['apoderado', 'dni'],
        message: 'El DNI del apoderado no puede ser el del alumno.',
      });
    }
  });
export type EditarDatosAlumno = z.infer<typeof editarDatosAlumnoSchema>;
export type EditarDatosAlumnoEntrada = z.input<typeof editarDatosAlumnoSchema>;

/** `GET /api/alumnos/{id}/datos`: lo guardado, sin reglas de entrada (un dato antiguo no hace fallar la lectura). Estricto. */
export const datosDelAlumnoSchema = z.strictObject({
  hoy: fechaSchema,
  version: versionDeDatosSchema,
  alumno: z.strictObject({
    id: z.uuid(),
    estado: z.enum(ESTADOS_DE_ALUMNO_EDITABLE),
    dni: z.string(),
    nombres: z.string(),
    apellidos: z.string(),
    fechaNacimiento: fechaSchema,
    telefono: z.string(),
    correo: z.string().nullable(),
    direccion: z.string().nullable(),
    gradoColegio: z.enum(GRADOS_COLEGIO).nullable(),
  }),
  /** Siempre un objeto, también si el alumno no tiene ficha. */
  fichaMedica: z.strictObject({
    tipoSangre: z.enum(TIPOS_SANGRE).nullable(),
    enfermedades: z.string().nullable(),
    alergias: z.string().nullable(),
    medicamentos: z.string().nullable(),
    seguro: z.string().nullable(),
    contactoEmergencia: z.strictObject({ nombre: z.string(), telefono: z.string() }).nullable(),
  }),
  apoderado: z
    .strictObject({
      nombres: z.string(),
      apellidos: z.string(),
      dni: z.string(),
      telefono: z.string(),
      parentesco: z.enum(PARENTESCOS),
      correo: z.string().nullable(),
    })
    .nullable(),
  /** `null` si el alumno no tiene cuenta. */
  cuenta: z.strictObject({ debeCambiarClave: z.boolean() }).nullable(),
});
export type DatosDelAlumno = z.infer<typeof datosDelAlumnoSchema>;

/** `200` del `PUT`: los datos como quedaron y los nombres de los campos que cambiaron (vacío si no cambió nada). */
export const respuestaEdicionDatosSchema = z.strictObject({
  datos: datosDelAlumnoSchema,
  cambios: z.array(z.string()),
});
export type RespuestaEdicionDatos = z.infer<typeof respuestaEdicionDatosSchema>;

/** De quién es el DNI que ya está en uso (`detalles.en` del 409 `DNI_EN_USO`, solo en esta ruta). */
export const DUENOS_DE_UN_DNI = ['ALUMNO', 'INSCRIPCION', 'PERSONAL'] as const;
export type DuenoDeUnDni = (typeof DUENOS_DE_UN_DNI)[number];
