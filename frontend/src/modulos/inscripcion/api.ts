import {
  type CotizarInscripcion,
  type EnviarInscripcion,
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

/** Desde qué mes y cuántos se quieren pagar (039, criterio 29). */
export interface RachaPedida {
  mes: string;
  meses: number;
}

/**
 * La oferta del formulario: todos los planes vigentes y programados con sus meses elegibles, el aviso del mes en curso, las horas de la racha
 * pedida (`?mes=&meses=`, con el menor cupo y los meses sin lugar) y los textos de consentimiento (038c, criterio 44; 039, criterios 28, 30 y 37).
 * Sin racha, las del mes en curso y un mes.
 */
export async function obtenerFormulario(nombreCorto: string, racha: RachaPedida | null) {
  const consulta = racha ? `?mes=${encodeURIComponent(racha.mes)}&meses=${racha.meses}` : '';
  return (await pedirJson(`${base(nombreCorto)}${consulta}`, respuestaFormularioInscripcionSchema)).datos;
}

/** La cotización del plan y el horario elegidos (criterio 9 de 005). */
export async function cotizar(nombreCorto: string, datos: CotizarInscripcion) {
  return (await enviarJson('POST', `${base(nombreCorto)}/cotizacion`, datos, respuestaCotizacionSchema, [200])).datos;
}

/** El 201 con la solicitud creada. */
export async function enviarInscripcion(nombreCorto: string, datos: EnviarInscripcion) {
  return (await enviarJson('POST', base(nombreCorto), datos, respuestaInscripcionCreadaSchema, [201])).datos;
}
