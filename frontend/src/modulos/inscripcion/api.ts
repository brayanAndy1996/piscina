import {
  type CotizarInscripcion,
  type EnviarInscripcion,
  mesesInscripcionSchema,
  respuestaCotizacionSchema,
  respuestaFormularioInscripcionSchema,
  respuestaInscripcionCreadaSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson } from '../../api/cliente';

/**
 * Llamadas de la inscripción pública (`/api/a/{nombreCorto}/inscripcion`, sin sesión). La academia sale solo del nombre corto de la
 * dirección: ninguna llamada lleva un id de academia (criterio 7 de 005).
 */

function base(nombreCorto: string): string {
  return `/api/a/${encodeURIComponent(nombreCorto)}/inscripcion`;
}

/** Los meses para los que se puede inscribir hoy: el mes en curso y, con la ventana de renovación abierta, el siguiente (010d, criterio 1). */
export async function obtenerMeses(nombreCorto: string) {
  return (await pedirJson(`${base(nombreCorto)}/meses`, mesesInscripcionSchema)).datos;
}

/**
 * La oferta del formulario del mes `mes` (`AAAA-MM`): todos los planes vigentes y programados (los mismos para cualquier mes), las horas con
 * cupo de ese mes y los textos de consentimiento (010d, criterio 2; 038c, criterio 44).
 */
export async function obtenerFormulario(nombreCorto: string, mes: string) {
  return (await pedirJson(`${base(nombreCorto)}?mes=${encodeURIComponent(mes)}`, respuestaFormularioInscripcionSchema))
    .datos;
}

/** La cotización y, si la persona escribió un código que aplica, el descuento (015, criterio 18). */
export async function cotizar(nombreCorto: string, datos: CotizarInscripcion) {
  return (await enviarJson('POST', `${base(nombreCorto)}/cotizacion`, datos, respuestaCotizacionSchema, [200])).datos;
}

/** El 201: la solicitud y, si hubo código, el descuento aplicado, junto a ella (015, DT-22). */
export async function enviarInscripcion(nombreCorto: string, datos: EnviarInscripcion) {
  return (await enviarJson('POST', base(nombreCorto), datos, respuestaInscripcionCreadaSchema, [201])).datos;
}
