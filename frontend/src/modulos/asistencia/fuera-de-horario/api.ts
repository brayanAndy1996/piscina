import {
  type AutorizarAsistencia,
  type ClasesParaAutorizar,
  clasesParaAutorizarSchema,
  resultadoAsistenciaSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../../api/cliente';
import { comoRechazo, type SalidaDeMarcado } from '../api';

/** Llamadas de la asistencia autorizada en otro horario (spec 020, criterios 2 y 20). La academia sale de la sesión: ninguna ruta la lleva. */

/** Lo que identifica al alumno del intento que produjo la tarjeta amarilla: el contenido del QR tal cual se leyó o el alumno elegido en la búsqueda. */
export type IdentidadDelIntento = { tipo: 'QR'; contenido: string } | { tipo: 'MANUAL'; alumnoId: string };

/** `GET /api/asistencias/fuera-de-horario/clases?alumnoId=`: las clases en curso con sus cupos. Es solo una guía; decide el `POST`. */
export async function obtenerClasesParaAutorizar(alumnoId: string): Promise<ClasesParaAutorizar> {
  const ruta = `/api/asistencias/fuera-de-horario/clases?alumnoId=${encodeURIComponent(alumnoId)}`;
  return (await pedirJson(ruta, clasesParaAutorizarSchema)).datos;
}

/**
 * `POST /api/asistencias/fuera-de-horario`: 201 (o 200 con `repetida`) es la asistencia registrada. Un 409 de los pasos a a e del criterio 4 vuelve
 * como la tarjeta del escaneo; cualquier otro error (`SIN_CUPO`, `CLASE_NO_EN_CURSO`…) se lanza como `ErrorDeApi` y lo muestra el diálogo.
 */
export async function autorizarAsistencia(datos: AutorizarAsistencia): Promise<SalidaDeMarcado> {
  try {
    const { datos: resultado } = await enviarJson(
      'POST',
      '/api/asistencias/fuera-de-horario',
      datos,
      resultadoAsistenciaSchema,
      [200, 201],
    );
    return { tipo: 'REGISTRADA', resultado };
  } catch (error) {
    const rechazo = comoRechazo(error);
    if (rechazo) return rechazo;
    throw error;
  }
}
