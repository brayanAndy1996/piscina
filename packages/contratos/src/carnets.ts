import { z } from 'zod';
import { miQrDeEntrenadorSchema } from './asistencia-entrenadores';

/**
 * El carnet del entrenador (spec 047a, criterios 3 a 8; D-44 punto 2, D-45 puntos 11 y 12). Los esquemas son estrictos: si sobra un campo, la API falla en lugar de filtrarlo. No confundir con
 * `carnet.ts`, el carnet del alumno (008a), que no cambia.
 */

/** La foto como `data:` JPEG, igual que en el carnet del alumno, o `null` sin foto (o si no se puede leer). */
const fotoSchema = z
  .string()
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]*={0,2}$/)
  .nullable();

/** `GET /api/mi-carnet-entrenador` y `GET /api/carnets/entrenadores/{id}`. El `qr.contenido` es `AQE1:` y el token, como el de «Mi QR». */
export const carnetDeEntrenadorSchema = z.strictObject({
  academia: z.strictObject({ nombre: z.string().min(1) }),
  entrenador: z.strictObject({
    id: z.uuid(),
    nombres: z.string().min(1),
    apellidos: z.string().min(1),
    dni: z.string().min(1),
  }),
  foto: fotoSchema,
  qr: miQrDeEntrenadorSchema.shape.qr,
});
export type CarnetDeEntrenador = z.infer<typeof carnetDeEntrenadorSchema>;

/** Un entrenador en «Carnets de entrenadores»: `foto` es una miniatura. Sin el token: solo si tiene QR. */
export const carnetDeEntrenadorEnListaSchema = z.strictObject({
  id: z.uuid(),
  nombres: z.string().min(1),
  apellidos: z.string().min(1),
  dni: z.string().min(1),
  foto: fotoSchema,
  tieneQr: z.boolean(),
});
export type CarnetDeEntrenadorEnLista = z.infer<typeof carnetDeEntrenadorEnListaSchema>;

/** `GET /api/carnets/entrenadores`: los entrenadores activos, por apellidos. */
export const carnetsDeEntrenadoresSchema = z.strictObject({
  entrenadores: z.array(carnetDeEntrenadorEnListaSchema),
});
export type CarnetsDeEntrenadores = z.infer<typeof carnetsDeEntrenadoresSchema>;
