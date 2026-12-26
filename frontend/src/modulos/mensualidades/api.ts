import {
  CABECERA_DATOS_RENOVACION,
  type ConsultaListadoMensualidades,
  type CotizarRenovacion,
  type CambiarHorario,
  type DatosRenovacionComprobante,
  horarioDelAlumnoSchema,
  type LiberarMeses,
  listadoMensualidadesSchema,
  mensualidadesAparteSchema,
  ofertaRenovacionSchema,
  type RenovarEnEfectivo,
  respuestaCambioHorarioSchema,
  respuestaCotizacionRenovacionSchema,
  respuestaLiberarMesesSchema,
  respuestaRenovacionSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson, subirArchivoConRespuesta } from '../../api/cliente';
import { jsonParaCabecera } from '../../lib/cabecera-json';

/** Llamadas de la renovación (spec 010a). La academia sale de la sesión: ninguna ruta la lleva (criterio 18). */

const base = (alumnoId: string) => `/api/alumnos/${encodeURIComponent(alumnoId)}/renovacion`;

/**
 * La oferta (criterio 2; 039, criterios 37 y 39). Sin `mes`, la API propone el primer mes sin registrar desde el mes en curso; `meses` es cuántos
 * meses seguidos se quieren pagar, y los planes y las horas son los de todos ellos.
 */
export async function obtenerOferta(alumnoId: string, mes?: string, meses = 1) {
  const ruta = mes === undefined ? base(alumnoId) : `${base(alumnoId)}?mes=${encodeURIComponent(mes)}&meses=${meses}`;
  return (await pedirJson(ruta, ofertaRenovacionSchema)).datos;
}

/** La cotización (criterio 5): no bloquea ni escribe. El monto lo calcula la API, nunca la web. */
export async function cotizarRenovacion(alumnoId: string, datos: CotizarRenovacion) {
  const respuesta = await enviarJson(
    'POST',
    `${base(alumnoId)}/cotizacion`,
    datos,
    respuestaCotizacionRenovacionSchema,
    [200],
  );
  return respuesta.datos;
}

/** 201 con la renovación cobrada; 200 con `repetida: true` si repite la clave (criterio 12). */
export async function renovarEnEfectivo(alumnoId: string, datos: RenovarEnEfectivo) {
  return (await enviarJson('POST', `${base(alumnoId)}/efectivo`, datos, respuestaRenovacionSchema, [200, 201])).datos;
}

/**
 * `PUT …/renovacion/comprobante` (criterio 7): la imagen como cuerpo binario y los datos en `X-Renovacion-Datos`, JSON ASCII. 201 con la
 * renovación en verificación; 200 con `repetida: true` si repite la clave.
 */
export async function subirComprobanteDeRenovacion(alumnoId: string, datos: DatosRenovacionComprobante, archivo: File) {
  const encabezados = { [CABECERA_DATOS_RENOVACION]: jsonParaCabecera(datos) };
  const respuesta = await subirArchivoConRespuesta(
    `${base(alumnoId)}/comprobante`,
    archivo,
    archivo.type,
    encabezados,
    respuestaRenovacionSchema,
  );
  return respuesta.datos;
}

/**
 * `GET /api/mensualidades` (010b, criterio 25): solo viajan los filtros que se eligieron; la academia sale de la sesión. Los estados y los
 * totales los calcula la API, nunca la web.
 */
export async function listarMensualidades(filtro: ConsultaListadoMensualidades) {
  const parametros = new URLSearchParams();
  for (const [nombre, valor] of Object.entries(filtro)) {
    if (typeof valor === 'string' && valor !== '') parametros.set(nombre, valor);
  }
  const texto = parametros.toString();
  return (await pedirJson(texto ? `/api/mensualidades?${texto}` : '/api/mensualidades', listadoMensualidadesSchema))
    .datos;
}

/** `GET /api/mensualidades/aparte` (043a, criterio 19): «Por empezar» y «Por reactivar». No lleva filtros. */
export async function obtenerMensualidadesAparte() {
  return (await pedirJson('/api/mensualidades/aparte', mensualidadesAparteSchema)).datos;
}

/** `GET /api/alumnos/{id}/horario` (010c, criterio 46): las matrículas que se pueden cambiar, con sus clases y los cupos. Lo calcula la API. */
export async function obtenerHorario(alumnoId: string) {
  return (await pedirJson(`/api/alumnos/${encodeURIComponent(alumnoId)}/horario`, horarioDelAlumnoSchema)).datos;
}

/** `POST /api/matriculas/{id}/horario` (010c, criterio 35): 200 con la matrícula como queda; sin clave, es idempotente por su contenido. */
export async function cambiarHorario(matriculaId: string, datos: CambiarHorario) {
  return (
    await enviarJson(
      'POST',
      `/api/matriculas/${encodeURIComponent(matriculaId)}/horario`,
      datos,
      respuestaCambioHorarioSchema,
      [200],
    )
  ).datos;
}

/** `POST /api/alumnos/{id}/meses-pagados/liberacion` (039, criterio 45): solo el administrador. No devuelve dinero ni cambia la caja. */
export async function liberarMeses(alumnoId: string, datos: LiberarMeses) {
  const ruta = `/api/alumnos/${encodeURIComponent(alumnoId)}/meses-pagados/liberacion`;
  return (await enviarJson('POST', ruta, datos, respuestaLiberarMesesSchema, [200])).datos;
}
