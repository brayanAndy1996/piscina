// Subidas de imágenes desde k6 (spec 026, criterio 34): la foto del alumno desde el panel (`PUT /api/alumnos/{id}/foto`, la secretaria) y la multimedia
// del entrenador (`POST /api/multimedia/alumnos/{id}`, con consentimiento de imagen vigente y a lo más 20 por alumno al mes). Las dos pasan por `sharp`.
// Las subidas de comprobantes y de fotos de inscripción están en `cobros.js` (`renovar`) y `inscripciones.js` (`inscribir`).
// Las fotos del panel reemplazan a la anterior (el disco no crece); la multimedia es un tope bajo, porque se acumula.
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { cuerpoDe, llamar, uuid } from './comun.js';

export const subidasHechas = new Counter('subidas_hechas');
export const multimediaSubida = new Counter('multimedia_subida');
export const multimediaConLimite = new Counter('multimedia_con_limite_mensual');
/** Capturas de Yape que fueron como foto del panel porque ya no quedaban alumnos por renovar ni cupo de inscripciones por IP. */
export const capturaComoFotoDelPanel = new Counter('capturas_como_foto_del_panel');

export const CONTADORES_DE_SUBIDAS = [
  'subidas_hechas',
  'multimedia_subida',
  'multimedia_con_limite_mensual',
  'capturas_como_foto_del_panel',
];
export const RUTAS_DE_SUBIDAS = ['foto-panel', 'multimedia'];

/**
 * Registra el consentimiento de imagen de los alumnos (lo hace la secretaria; en el `setup`).
 * @returns {number} cuántos quedaron con consentimiento vigente
 */
export function registrarConsentimientos(cookie, academia, alumnos) {
  let hechos = 0;
  for (const alumno of alumnos) {
    const respuesta = llamar('POST', `/api/alumnos/${alumno.id}/consentimiento-imagen`, {
      cookie,
      json: { aceptado: true },
      tipo: 'escritura',
      academia,
      endpoint: 'consentimiento-imagen',
      esperados: [200, 201],
    });
    if (respuesta.status === 200 || respuesta.status === 201) hechos += 1;
  }
  return hechos;
}

/** La foto del alumno desde el panel: 204. */
export function subirFotoDelPanel({ cookie, academia, alumno, imagen, etiquetas }) {
  const respuesta = llamar('PUT', `/api/alumnos/${alumno.id}/foto`, {
    cookie,
    binario: imagen.datos,
    cabeceras: { 'Content-Type': imagen.tipo },
    tipo: 'subida',
    academia,
    endpoint: 'foto-panel',
    esperados: [204],
    etiquetas,
  });
  if (check(respuesta, { 'foto del panel 204': (r) => r.status === 204 }, { academia }))
    subidasHechas.add(1, { academia });
  return respuesta.status;
}

/** Una foto de multimedia del entrenador: 201. Un 409 por el límite mensual se cuenta aparte (no es una falla de la API). */
export function subirMultimedia({ cookie, academia, alumno, imagen, etiquetas }) {
  const respuesta = llamar('POST', `/api/multimedia/alumnos/${alumno.id}`, {
    cookie,
    binario: imagen.datos,
    cabeceras: { 'Content-Type': imagen.tipo, 'X-Clave-Idempotencia': uuid() },
    tipo: 'subida',
    academia,
    endpoint: 'multimedia',
    esperados: [201, 409],
    etiquetas,
  });
  const cuerpo = cuerpoDe(respuesta);
  if (respuesta.status === 201) {
    multimediaSubida.add(1, { academia });
    subidasHechas.add(1, { academia });
  } else if (respuesta.status === 409 && cuerpo && cuerpo.codigo === 'LIMITE_DE_MULTIMEDIA') {
    multimediaConLimite.add(1, { academia });
  }
  // Un 409 que no es el límite mensual (consentimiento, alumno inactivo) sí es un problema del escenario.
  check(
    respuesta,
    {
      'multimedia 201 o límite mensual': (r) =>
        r.status === 201 || (cuerpo !== null && cuerpo.codigo === 'LIMITE_DE_MULTIMEDIA'),
    },
    { academia },
  );
  return { estado: respuesta.status, cuerpo };
}
