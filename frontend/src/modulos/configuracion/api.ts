import {
  type ActualizarConfiguracion,
  cuposPorHoraSchema,
  type GuardarCuposPorHora,
  respuestaConfiguracionSchema,
  respuestaLogoSchema,
  respuestaMiAcademiaSchema,
} from '@aquagestion/contratos';
import { enviarJson, enviarSinRespuesta, pedirJson, subirArchivoConRespuesta } from '../../api/cliente';

/** Llamadas de la configuración de la academia. La academia sale de la sesión: ninguna ruta la lleva (criterio 4). */

export async function obtenerConfiguracion() {
  return (await pedirJson('/api/configuracion', respuestaConfiguracionSchema)).datos.configuracion;
}

export async function actualizarConfiguracion(cambios: ActualizarConfiguracion) {
  return (await enviarJson('PATCH', '/api/configuracion', cambios, respuestaConfiguracionSchema, [200])).datos
    .configuracion;
}

export async function obtenerMiAcademia() {
  return (await pedirJson('/api/mi-academia', respuestaMiAcademiaSchema)).datos.academia;
}

/** `GET /api/configuracion/logo` (spec 022a, criterio 13): el logo vigente o `null` si la academia no tiene. Solo el administrador. */
export async function obtenerLogo() {
  return (await pedirJson('/api/configuracion/logo', respuestaLogoSchema)).datos.logo;
}

/** `PUT /api/configuracion/logo` (criterio 4): la imagen como cuerpo binario (`image/jpeg` o `image/png`); responde 200 con el logo guardado. */
export async function subirLogo(imagen: File) {
  const respuesta = await subirArchivoConRespuesta(
    '/api/configuracion/logo',
    imagen,
    imagen.type,
    {},
    respuestaLogoSchema,
    [200],
  );
  return respuesta.datos.logo;
}

/** `DELETE /api/configuracion/logo` (criterio 8): responde 204, haya o no logo. */
export async function quitarLogo(): Promise<void> {
  await enviarSinRespuesta('DELETE', '/api/configuracion/logo');
}

/** `GET /api/configuracion/cupos-por-hora` (038b, criterio 17): las 15 horas con su cupo (`null`: cerrada) y sus inscritos. Solo el administrador. */
export async function obtenerCuposPorHora() {
  return (await pedirJson('/api/configuracion/cupos-por-hora', cuposPorHoraSchema)).datos;
}

/** `PUT` (criterio 17): escribe solo las horas enviadas, todo o nada, y responde como el `GET`. */
export async function guardarCuposPorHora(datos: GuardarCuposPorHora) {
  return (await enviarJson('PUT', '/api/configuracion/cupos-por-hora', datos, cuposPorHoraSchema, [200])).datos;
}
