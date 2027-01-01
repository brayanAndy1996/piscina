import {
  type CambiarLimiteDeAlumnos,
  type ColoresDeAcademia,
  type CrearAcademia,
  type CrearAdministrador,
  type FormaDeFondo,
  type IniciarSesionPlataforma,
  type ReactivarAcademia,
  respuestaAcademiaSchema,
  respuestaAdministradorSchema,
  respuestaAparienciaSchema,
  respuestaLimiteDeAlumnosSchema,
  respuestaListaAdministradoresSchema,
  respuestaListaAcademiasSchema,
  respuestaSesionPlataformaSchema,
  type SuspenderAcademia,
} from '@aquagestion/contratos';
import { enviarJson, enviarSinRespuesta, pedirJson, subirArchivoConRespuesta } from '../../api/cliente';

/** Llamadas a `/api/plataforma/*`. La cookie de sesión viaja sola (mismo dominio); la web no guarda nada de ella. */

export async function iniciarSesion(datos: IniciarSesionPlataforma) {
  return (await enviarJson('POST', '/api/plataforma/sesion', datos, respuestaSesionPlataformaSchema)).datos;
}

export async function obtenerSesion() {
  return (await pedirJson('/api/plataforma/sesion', respuestaSesionPlataformaSchema)).datos;
}

export async function cerrarSesion(): Promise<void> {
  await enviarSinRespuesta('DELETE', '/api/plataforma/sesion');
}

export async function listarAcademias() {
  return (await pedirJson('/api/plataforma/academias', respuestaListaAcademiasSchema)).datos.academias;
}

export async function crearAcademia(datos: CrearAcademia) {
  return (await enviarJson('POST', '/api/plataforma/academias', datos, respuestaAcademiaSchema, [201])).datos.academia;
}

export async function suspenderAcademia(id: string, datos: SuspenderAcademia) {
  const ruta = `/api/plataforma/academias/${encodeURIComponent(id)}/suspender`;
  return (await enviarJson('POST', ruta, datos, respuestaAcademiaSchema, [200])).datos.academia;
}

export async function reactivarAcademia(id: string, datos: ReactivarAcademia) {
  const ruta = `/api/plataforma/academias/${encodeURIComponent(id)}/reactivar`;
  return (await enviarJson('POST', ruta, datos, respuestaAcademiaSchema, [200])).datos.academia;
}

/** Administradores de una academia (DR-1 y DR-5, D-29): lo único de sus datos internos que ve el Superadmin. */
export async function listarAdministradores(academiaId: string) {
  const ruta = `/api/plataforma/academias/${encodeURIComponent(academiaId)}/administradores`;
  return (await pedirJson(ruta, respuestaListaAdministradoresSchema)).datos.administradores;
}

export async function crearAdministrador(academiaId: string, datos: CrearAdministrador) {
  const ruta = `/api/plataforma/academias/${encodeURIComponent(academiaId)}/administradores`;
  return (await enviarJson('POST', ruta, datos, respuestaAdministradorSchema, [201])).datos.administrador;
}

export async function restablecerClaveAdministrador(academiaId: string, usuarioId: string) {
  const ruta = `/api/plataforma/academias/${encodeURIComponent(academiaId)}/administradores/${encodeURIComponent(usuarioId)}/restablecer-clave`;
  return (await enviarJson('POST', ruta, {}, respuestaAdministradorSchema, [200])).datos.administrador;
}

/** La apariencia de una academia (spec 048, criterios 5, 6 y 22): cada color y cada imagen de fondo, o `null`. */
export async function obtenerApariencia(academiaId: string) {
  const ruta = `/api/plataforma/academias/${encodeURIComponent(academiaId)}/apariencia`;
  return (await pedirJson(ruta, respuestaAparienciaSchema)).datos;
}

export async function guardarColores(academiaId: string, datos: ColoresDeAcademia) {
  const ruta = `/api/plataforma/academias/${encodeURIComponent(academiaId)}/apariencia/colores`;
  return (await enviarJson('PUT', ruta, datos, respuestaAparienciaSchema, [200])).datos;
}

const rutaDeFondo = (academiaId: string, forma: FormaDeFondo) =>
  `/api/plataforma/academias/${encodeURIComponent(academiaId)}/apariencia/fondos/${forma}`;

/** La imagen va como cuerpo binario, con su tipo en `Content-Type` (048b, criterio 22). */
export async function subirFondo(academiaId: string, forma: FormaDeFondo, archivo: File) {
  const ruta = rutaDeFondo(academiaId, forma);
  return (await subirArchivoConRespuesta(ruta, archivo, archivo.type, {}, respuestaAparienciaSchema, [200])).datos;
}

export async function quitarFondo(academiaId: string, forma: FormaDeFondo): Promise<void> {
  await enviarSinRespuesta('DELETE', rutaDeFondo(academiaId, forma));
}

/** El límite de alumnos de una academia y cuántos activos tiene (spec 049, criterios 1 y 19): lo único que se recibe. */
const rutaDelLimite = (academiaId: string) =>
  `/api/plataforma/academias/${encodeURIComponent(academiaId)}/limite-alumnos`;

export async function obtenerLimiteDeAlumnos(academiaId: string) {
  return (await pedirJson(rutaDelLimite(academiaId), respuestaLimiteDeAlumnosSchema)).datos;
}

export async function cambiarLimiteDeAlumnos(academiaId: string, datos: CambiarLimiteDeAlumnos) {
  return (await enviarJson('PUT', rutaDelLimite(academiaId), datos, respuestaLimiteDeAlumnosSchema, [200])).datos;
}
