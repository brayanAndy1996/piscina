import {
  type ActualizarClaseParticular,
  type BuscarPersonasParaClase,
  type CancelarClaseParticular,
  type CobrarEnEfectivo,
  type ConsultaClasesParticulares,
  CABECERA_DATOS_PAGO,
  type CrearClaseParticular,
  type DatosComprobante,
  type RegistrarAsistenciaParticular,
  type ReprogramarClaseParticular,
  respuestaAsistenciaParticularSchema,
  respuestaClaseParticularSchema,
  respuestaClasesParticularesSchema,
  respuestaClasesPorCobrarSchema,
  respuestaClasesPorRegistrarSchema,
  respuestaCobroClaseParticularSchema,
  respuestaPersonasParaClaseSchema,
} from '@aquagestion/contratos';
import { enviarJson, pedirJson, subirArchivoConRespuesta } from '../../api/cliente';
import { jsonParaCabecera } from '../../lib/cabecera-json';

/** Llamadas de las clases particulares (spec 016a). La academia sale de la sesión: ninguna ruta la lleva (criterio 5). */

const base = '/api/clases-particulares';
const ruta = (id: string, sufijo = '') => `${base}/${encodeURIComponent(id)}${sufijo}`;

/** `POST …/personas` (criterio 7): el texto va en el cuerpo, nunca en la dirección. */
export async function buscarPersonas(datos: BuscarPersonasParaClase) {
  return (await enviarJson('POST', `${base}/personas`, datos, respuestaPersonasParaClaseSchema, [200])).datos;
}

/** `GET /api/clases-particulares` (criterio 16): solo viajan los filtros que se eligieron. */
export async function listarClases(consulta: ConsultaClasesParticulares) {
  const parametros = new URLSearchParams();
  for (const [nombre, valor] of Object.entries(consulta)) {
    if (typeof valor === 'string' && valor !== '') parametros.set(nombre, valor);
  }
  const texto = parametros.toString();
  return (await pedirJson(texto ? `${base}?${texto}` : base, respuestaClasesParticularesSchema)).datos;
}

/** `GET …/por-cobrar` (criterio 17): las autorizadas, con su último pago. */
export async function listarPorCobrar() {
  return (await pedirJson(`${base}/por-cobrar`, respuestaClasesPorCobrarSchema)).datos;
}

/** 201 con la clase nueva; 200 con la misma si repite la clave (criterio 8). */
export async function crearClase(datos: CrearClaseParticular) {
  return (await enviarJson('POST', base, datos, respuestaClaseParticularSchema, [200, 201])).datos.claseParticular;
}

export async function editarClase({ id, cambios }: { id: string; cambios: ActualizarClaseParticular }) {
  return (await enviarJson('PATCH', ruta(id), cambios, respuestaClaseParticularSchema, [200])).datos.claseParticular;
}

export async function autorizarClase(id: string) {
  return (await enviarJson('POST', ruta(id, '/autorizacion'), {}, respuestaClaseParticularSchema, [200])).datos
    .claseParticular;
}

export async function reprogramarClase({ id, datos }: { id: string; datos: ReprogramarClaseParticular }) {
  return (await enviarJson('POST', ruta(id, '/reprogramacion'), datos, respuestaClaseParticularSchema, [200])).datos
    .claseParticular;
}

export async function cancelarClase({ id, datos }: { id: string; datos: CancelarClaseParticular }) {
  return (await enviarJson('POST', ruta(id, '/cancelacion'), datos, respuestaClaseParticularSchema, [200])).datos
    .claseParticular;
}

/** 201 con el cobro; 200 con lo mismo si repite la clave (criterio 19). `repetida` dice cuál fue. */
export async function cobrarEnEfectivo({ id, datos }: { id: string; datos: CobrarEnEfectivo }) {
  const respuesta = await enviarJson(
    'POST',
    ruta(id, '/pago-efectivo'),
    datos,
    respuestaCobroClaseParticularSchema,
    [200, 201],
  );
  return { ...respuesta.datos, repetida: respuesta.estado === 200 };
}

/** `PUT …/comprobante` (criterio 21): la imagen como cuerpo binario y los datos en `X-Pago-Datos`. 201, o 200 si repite la clave. */
export async function subirComprobante({ id, datos, archivo }: { id: string; datos: DatosComprobante; archivo: File }) {
  const respuesta = await subirArchivoConRespuesta(
    ruta(id, '/comprobante'),
    archivo,
    archivo.type,
    { [CABECERA_DATOS_PAGO]: jsonParaCabecera(datos) },
    respuestaCobroClaseParticularSchema,
  );
  return { ...respuesta.datos, repetida: respuesta.estado === 200 };
}

/** `GET …/por-registrar` (016b, criterio 35): las pagadas de hoy y de días anteriores, de la más antigua a la más reciente. */
export async function listarPorRegistrar() {
  return (await pedirJson(`${base}/por-registrar`, respuestaClasesPorRegistrarSchema)).datos;
}

/** 201 con la asistencia; 200 con lo mismo si repite la clave (criterio 30). `repetida` dice cuál fue. */
export async function registrarAsistencia({ id, datos }: { id: string; datos: RegistrarAsistenciaParticular }) {
  const respuesta = await enviarJson(
    'POST',
    ruta(id, '/asistencia'),
    datos,
    respuestaAsistenciaParticularSchema,
    [200, 201],
  );
  return { ...respuesta.datos, repetida: respuesta.estado === 200 };
}
