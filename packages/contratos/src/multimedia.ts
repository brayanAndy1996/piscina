import { z } from 'zod';
import { FOTO_TAMANO_MAXIMO, FOTO_TIPOS } from './fotos';
import { mesSchema } from './inscripcion';
import { cuerpoVacioSchema } from './usuarios';

/**
 * Multimedia por alumno y mes: fotos, consentimiento de imagen y galería (spec 014a; HU-22, RN-19, RNF-05, D-07, D-14, DR-1 a DR-9). Todos los esquemas son estrictos: si el
 * servicio armara una clave de más (la clave del almacén, el estado, quién borró, un dato del alumno), falla en lugar de filtrarla (Ley 29733). Los tipos y el tamaño de la foto
 * que se sube son los de `fotos.ts` (`FOTO_TIPOS`, `FOTO_TAMANO_MAXIMO`): una sola fuente para la API y la web.
 */

/** Cuántas fotos como mucho tiene un alumno por mes, sumando a todos los que suben (DR-2, criterio 12). */
export const MULTIMEDIA_MAXIMO_POR_MES = 20;

/** Lado mayor, en píxeles, de la foto que se guarda y de su miniatura (DT-13, criterio 9). */
export const MULTIMEDIA_LADO_GUARDADO = 1600;
export const MULTIMEDIA_LADO_MINIATURA = 400;

/** Minutos después de los cuales una subida que no terminó (`SUBIENDO`) se descarta (criterio 25). */
export const MULTIMEDIA_SUBIDA_VENCE_MINUTOS = 15;

/** Los tipos de multimedia. La 014a solo trae fotos; la 014b (videos) agrega `VIDEO` (DT-19). */
export const TIPOS_MULTIMEDIA = ['FOTO'] as const;
export type TipoMultimedia = (typeof TIPOS_MULTIMEDIA)[number];
export const tipoMultimediaSchema = z.enum(TIPOS_MULTIMEDIA);

/** Lo que la web usa para avisar antes de subir: los mismos tipos y tamaño que decide la API (criterio 10). */
export const MULTIMEDIA_TIPOS_ADMITIDOS = FOTO_TIPOS;
export const MULTIMEDIA_TAMANO_MAXIMO = FOTO_TAMANO_MAXIMO;

/** La cabecera con la clave de idempotencia de la subida: un UUID por archivo, que la web reutiliza al reintentar (criterio 13). */
export const CABECERA_CLAVE_IDEMPOTENCIA = 'X-Clave-Idempotencia';

/** Quién subió la foto: solo el nombre (sin id, DNI ni correo; criterio 20). */
export const autorDeMultimediaSchema = z.strictObject({ nombres: z.string(), apellidos: z.string() });
export type AutorDeMultimedia = z.infer<typeof autorDeMultimediaSchema>;

/** Una foto tal como la ve la sesión (criterios 9, 17 y 18): el mes (`AAAA-MM`), el tamaño de la guardada y cuándo se subió (ISO 8601 UTC). Sin claves, estado ni ids de personas. */
export const multimediaSchema = z.strictObject({
  id: z.uuid(),
  mes: mesSchema,
  tipo: tipoMultimediaSchema,
  ancho: z.number().int().min(1).max(MULTIMEDIA_LADO_GUARDADO),
  alto: z.number().int().min(1).max(MULTIMEDIA_LADO_GUARDADO),
  subidaEn: z.iso.datetime(),
  subidoPor: autorDeMultimediaSchema,
});
export type Multimedia = z.infer<typeof multimediaSchema>;

/** `{ multimedia }`, la respuesta de la subida: 201 con la foto nueva o 200 con la misma si la clave de idempotencia ya la subió (criterios 9 y 13). */
export const respuestaMultimediaSchema = z.strictObject({ multimedia: multimediaSchema });
export type RespuestaMultimedia = z.infer<typeof respuestaMultimediaSchema>;

/** `GET /api/multimedia/alumnos/{id}` (criterio 17): las fotos que la sesión ve, el mes en curso de Lima y cuántas lleva el alumno este mes. */
export const multimediaDelAlumnoSchema = z.strictObject({
  mesEnCurso: mesSchema,
  alumno: z.strictObject({ id: z.uuid(), nombres: z.string(), apellidos: z.string() }),
  consentimientoImagen: z.boolean(),
  subidasDelMes: z.strictObject({
    usadas: z.number().int().min(0),
    maximo: z.number().int().min(1),
  }),
  multimedia: z.array(multimediaSchema),
});
export type MultimediaDelAlumno = z.infer<typeof multimediaDelAlumnoSchema>;

/** `GET /api/mi-panel/multimedia` (criterio 18): la galería del alumno de la sesión. Sin `subidasDelMes` ni el alumno: sale de la sesión. */
export const miMultimediaSchema = z.strictObject({
  consentimientoImagen: z.boolean(),
  multimedia: z.array(multimediaSchema),
});
export type MiMultimedia = z.infer<typeof miMultimediaSchema>;

export const ORIGENES_CONSENTIMIENTO = ['INSCRIPCION', 'RECEPCION'] as const;
export type OrigenConsentimiento = (typeof ORIGENES_CONSENTIMIENTO)[number];
export const OTORGANTES_CONSENTIMIENTO = ['TITULAR', 'APODERADO'] as const;
export type OtorganteConsentimiento = (typeof OTORGANTES_CONSENTIMIENTO)[number];

/** El consentimiento de imagen vigente (criterios 23 y 24): sin IP, versión ni quién lo registró. `registradoEn` es ISO 8601 UTC. */
export const consentimientoImagenVigenteSchema = z.strictObject({
  aceptado: z.boolean(),
  otorgadoPor: z.enum(OTORGANTES_CONSENTIMIENTO),
  origen: z.enum(ORIGENES_CONSENTIMIENTO),
  registradoEn: z.iso.datetime(),
});
export type ConsentimientoImagenVigente = z.infer<typeof consentimientoImagenVigenteSchema>;

/** `GET /api/alumnos/{id}/consentimiento-imagen` (criterio 23). `vigente` es `null` si nunca hubo una fila `IMAGEN`. */
export const consentimientoImagenSchema = z.strictObject({
  esMenor: z.boolean(),
  vigente: consentimientoImagenVigenteSchema.nullable(),
});
export type ConsentimientoImagen = z.infer<typeof consentimientoImagenSchema>;

/** `POST /api/alumnos/{id}/consentimiento-imagen` (criterio 24): solo `aceptado`. Estricto: el alumno, la versión, la IP y quién registra no se aceptan del cliente. */
export const registrarConsentimientoImagenSchema = z.strictObject({
  aceptado: z.boolean('Indica si se acepta o se revoca el uso de imagen.'),
});
export type RegistrarConsentimientoImagen = z.infer<typeof registrarConsentimientoImagenSchema>;

/** `{ vigente }`, la respuesta del `POST` del consentimiento: 201 si escribió y 200 si ya estaba así (criterio 24). */
export const respuestaConsentimientoImagenSchema = z.strictObject({
  vigente: consentimientoImagenVigenteSchema.nullable(),
});
export type RespuestaConsentimientoImagen = z.infer<typeof respuestaConsentimientoImagenSchema>;

/** `DELETE /api/multimedia/{id}` (criterio 21): sin cuerpo o `{}`; cualquier otra clave es un 400. */
export const borrarMultimediaSchema = cuerpoVacioSchema;
