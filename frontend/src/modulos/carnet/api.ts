import {
  type BuscarAlumnos,
  type RegenerarQr,
  carnetDeEntrenadorSchema,
  carnetSchema,
  carnetsDeEntrenadoresSchema,
  resultadoBusquedaAlumnosSchema,
  resumenDeCarnetsSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirArchivo, pedirArchivoConNombre, pedirJson } from '../../api/cliente';

/** Llamadas del carnet. La academia sale de la sesión: ninguna ruta la lleva (criterios 4 a 6 de 008). Las respuestas se validan con los esquemas compartidos. */

/** El carnet de la propia persona (alumno, criterio 6). No lleva ningún id. */
export async function obtenerMiCarnet() {
  return (await pedirJson('/api/mi-carnet', carnetSchema)).datos;
}

/** El carnet de un alumno de la academia, para el personal (criterio 4). */
export async function obtenerCarnet(alumnoId: string) {
  return (await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/carnet`, carnetSchema)).datos;
}

/** El PDF del carnet: el de la propia persona sin id, o el de un alumno del personal (criterio 11). */
export async function obtenerPdfDelCarnet(alumnoId: string | null, senal?: AbortSignal): Promise<Blob> {
  const ruta = alumnoId === null ? '/api/mi-carnet/pdf' : `/api/alumnos/${encodeURIComponent(alumnoId)}/carnet/pdf`;
  return pedirArchivo(ruta, 'application/pdf', senal);
}

/** Genera un QR nuevo (criterio 13): 200 con el carnet actualizado; 200 también si es un reintento con la misma clave (criterio 14). */
export async function regenerarQr({ alumnoId, datos }: { alumnoId: string; datos: RegenerarQr }) {
  const ruta = `/api/alumnos/${encodeURIComponent(alumnoId)}/carnet/qr`;
  return (await enviarJson('POST', ruta, datos, carnetSchema, [200])).datos;
}

/** Busca alumnos por DNI o nombre (criterio 16). El texto va en el cuerpo: nunca en la dirección. */
export async function buscarAlumnos(datos: BuscarAlumnos) {
  return (await enviarJson('POST', '/api/alumnos/buscar', datos, resultadoBusquedaAlumnosSchema, [200])).datos;
}

/** El carnet del propio entrenador (spec 047a, criterio 3). No lleva ningún id: la API usa la sesión. */
export async function obtenerMiCarnetDeEntrenador() {
  return (await pedirJson('/api/mi-carnet-entrenador', carnetDeEntrenadorSchema)).datos;
}

/** Los entrenadores activos de la academia, para el personal (spec 047a, criterio 4). */
export async function obtenerCarnetsDeEntrenadores() {
  return (await pedirJson('/api/carnets/entrenadores', carnetsDeEntrenadoresSchema)).datos;
}

/** El carnet de un entrenador, para el personal (spec 047a, criterio 5). */
export async function obtenerCarnetDeEntrenador(entrenadorId: string) {
  const ruta = `/api/carnets/entrenadores/${encodeURIComponent(entrenadorId)}`;
  return (await pedirJson(ruta, carnetDeEntrenadorSchema)).datos;
}

/** El PDF del carnet de un entrenador: el propio sin id, o el de uno elegido por el personal (spec 047a, criterio 15). */
export async function obtenerPdfDelCarnetDeEntrenador(entrenadorId: string | null, senal?: AbortSignal): Promise<Blob> {
  const ruta =
    entrenadorId === null
      ? '/api/mi-carnet-entrenador/pdf'
      : `/api/carnets/entrenadores/${encodeURIComponent(entrenadorId)}/pdf`;
  return pedirArchivo(ruta, 'application/pdf', senal);
}

/** A quién traería ahora «Descargar carnets», sin nombres ni ids (spec 047b, criterio 41). */
export async function obtenerResumenDeCarnets() {
  return (await pedirJson('/api/carnets/resumen', resumenDeCarnetsSchema)).datos;
}

/** Una parte del PDF con todos los carnets, con el nombre que manda la API (spec 047b, criterio 36). */
export async function obtenerPdfDeTodosLosCarnets(parte: number, senal?: AbortSignal) {
  return pedirArchivoConNombre(`/api/carnets/pdf?parte=${parte}`, 'application/pdf', senal);
}
