import {
  bandejaDeAprobacionesSchema,
  type MotivoDeResolucion,
  resolucionDePropuestaSchema,
  respuestaAprobacionSchema,
  respuestaRecomendacionSchema,
  type TipoDeAprobacion,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/**
 * Llamadas de la bandeja de aprobaciones (spec 041a, criterios 18, 20 a 22). Quién resuelve y de qué academia salen de la sesión; el cambio de nivel se sigue
 * resolviendo por sus rutas de siempre (013).
 */

/** `GET /api/aprobaciones`, con `?tipo=` si se filtra. */
export async function obtenerBandeja(tipo: TipoDeAprobacion | null) {
  const ruta = tipo ? `/api/aprobaciones?tipo=${tipo}` : '/api/aprobaciones';
  return (await pedirJson(ruta, bandejaDeAprobacionesSchema)).datos;
}

/** El segmento de la ruta de cada tipo que se resuelve en `/api/aprobaciones`. */
export type RutaDePropuesta = 'evaluaciones' | 'comentarios' | 'fotos';

const rutaDe = (tipo: RutaDePropuesta, id: string, accion: 'aprobacion' | 'rechazo' | 'anulacion') =>
  `/api/aprobaciones/${tipo}/${encodeURIComponent(id)}/${accion}`;

export async function confirmarPropuesta(tipo: RutaDePropuesta, id: string) {
  return (await enviarJson('POST', rutaDe(tipo, id, 'aprobacion'), {}, resolucionDePropuestaSchema, [200])).datos;
}

export async function rechazarPropuesta(tipo: RutaDePropuesta, id: string, datos: MotivoDeResolucion) {
  return (await enviarJson('POST', rutaDe(tipo, id, 'rechazo'), datos, resolucionDePropuestaSchema, [200])).datos;
}

/** Anula un comentario confirmado (P-3): deja de verse desde la siguiente petición. */
export async function anularComentario(id: string, datos: MotivoDeResolucion) {
  const ruta = rutaDe('comentarios', id, 'anulacion');
  return (await enviarJson('POST', ruta, datos, resolucionDePropuestaSchema, [200])).datos;
}

/** `POST /api/cambios-de-nivel/{id}/aprobacion`: pasa el nivel del alumno al propuesto (013, criterio 17). El cuerpo es `{}`. */
export async function aprobarCambioDeNivel(id: string) {
  const ruta = `/api/cambios-de-nivel/${encodeURIComponent(id)}/aprobacion`;
  return (await enviarJson('POST', ruta, {}, respuestaAprobacionSchema, [200])).datos;
}

/** `POST /api/cambios-de-nivel/{id}/rechazo`: la rechaza con un motivo (013, criterio 18). */
export async function rechazarCambioDeNivel(id: string, datos: MotivoDeResolucion) {
  const ruta = `/api/cambios-de-nivel/${encodeURIComponent(id)}/rechazo`;
  return (await enviarJson('POST', ruta, datos, respuestaRecomendacionSchema, [200])).datos;
}
