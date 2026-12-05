import {
  type AnularCierre,
  type AsignarRecuperacion,
  detalleCierreSchema,
  type RegistrarCierre,
  respuestaCierreSchema,
  respuestaCierresSchema,
  respuestaRecuperacionSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/** Llamadas de los días de cierre (spec 017a). La academia sale de la sesión: ninguna ruta la lleva. */

const base = '/api/cierres';

/** `GET /api/cierres` (criterio 11): solo viajan las fechas que se eligieron; sin ellas, la API elige el rango. */
export async function listarCierres({ desde, hasta }: { desde: string; hasta: string }) {
  const parametros = new URLSearchParams();
  if (desde !== '') parametros.set('desde', desde);
  if (hasta !== '') parametros.set('hasta', hasta);
  const texto = parametros.toString();
  return (await pedirJson(texto ? `${base}?${texto}` : base, respuestaCierresSchema)).datos;
}

/** `GET /api/cierres/{id}` (criterio 12): el cierre con las clases y las particulares afectadas. */
export async function leerCierre(id: string) {
  return (await pedirJson(`${base}/${encodeURIComponent(id)}`, detalleCierreSchema)).datos;
}

/** 201 con el cierre nuevo; 200 con el mismo si repite la clave (criterio 7). */
export async function registrarCierre(datos: RegistrarCierre) {
  return (await enviarJson('POST', base, datos, respuestaCierreSchema, [200, 201])).datos.cierre;
}

/** 200 con el cierre anulado (criterio 9). */
export async function anularCierre({ id, datos }: { id: string; datos: AnularCierre }) {
  return (await enviarJson('POST', `${base}/${encodeURIComponent(id)}/anulacion`, datos, respuestaCierreSchema, [200]))
    .datos.cierre;
}

/** 200 con la recuperación como quedó (017b, criterio 26). `PUT`: repetirlo con lo mismo no cambia nada. La clase y el cierre van en la dirección. */
export async function asignarRecuperacion({
  cierreId,
  claseId,
  datos,
}: {
  cierreId: string;
  claseId: string;
  datos: AsignarRecuperacion;
}) {
  const ruta = `${base}/${encodeURIComponent(cierreId)}/recuperaciones/${encodeURIComponent(claseId)}`;
  return (await enviarJson('PUT', ruta, datos, respuestaRecuperacionSchema, [200])).datos.recuperacion;
}
