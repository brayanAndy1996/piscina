import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ErrorNegocio } from '../../comun/errores';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { leerAlumnoDelEntrenador, type MesDelEntrenador } from '../alumnos';
import { puedeVer } from './dominio/visibilidad';
import { alumnoNoEncontrado } from './errores';
import type { FilaPublicaDeMultimedia } from './respuestas';

/**
 * Las lecturas de `multimedia` y del consentimiento de imagen, sin Nest ni escrituras (spec 014; DT-1, DT-5, DT-12, DT-14). Cada una corre con la academia de la transacción que
 * recibe (el `WHERE` filtra `academia_id` y la RLS vuelve a filtrar). Nada de aquí devuelve las claves del almacén salvo `leerArchivoVisible`, que las entrega solo a quien sirve el
 * archivo: la clave nunca sale de ese servicio (criterio 6).
 */

interface FilaDeLista {
  id: string;
  anio: number;
  mes: number;
  ancho: number;
  alto: number;
  creado_en: Date;
  nombres: string;
  apellidos: string;
}

function aFilaPublica(fila: FilaDeLista): FilaPublicaDeMultimedia {
  return {
    id: fila.id,
    anio: fila.anio,
    mes: fila.mes,
    ancho: fila.ancho,
    alto: fila.alto,
    creadoEn: fila.creado_en,
    autorNombres: fila.nombres,
    autorApellidos: fila.apellidos,
  };
}

/** Quién ve: `subidoPor` limita a las fotos que subió esa persona (el entrenador, criterio 4); sin él, todas las del alumno (el administrador y el alumno mismo). */
export interface FiltroDeLectura {
  readonly subidoPor?: string;
}

/**
 * Las fotos `VISIBLE` de un alumno, por mes descendente, `subidaEn` descendente e id (criterios 17 y 18), con el nombre de quien las subió. Nunca las `SUBIENDO`, `ELIMINADA` ni
 * `DESCARTADA`. Quien llama ya decidió que la sesión puede ver al alumno.
 */
export async function leerMultimediaDelAlumno(
  tx: TransaccionAcademia,
  alumnoId: string,
  filtro: FiltroDeLectura = {},
): Promise<FilaPublicaDeMultimedia[]> {
  const subidoPor = filtro.subidoPor ?? null;
  const filas = await tx.cliente.$queryRaw<FilaDeLista[]>`
    SELECT m.id::text AS id, m.anio::int AS anio, m.mes::int AS mes, m.ancho::int AS ancho, m.alto::int AS alto, m.creado_en,
           u.nombres, u.apellidos
      FROM multimedia m
      JOIN usuarios u ON u.academia_id = m.academia_id AND u.id = m.subido_por
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = ${alumnoId}::uuid AND m.estado = 'VISIBLE'
       AND (${subidoPor}::uuid IS NULL OR m.subido_por = ${subidoPor}::uuid)
     ORDER BY m.anio DESC, m.mes DESC, m.creado_en DESC, m.id`;
  return filas.map(aFilaPublica);
}

/** Una foto `VISIBLE` por su id (para responder la subida repetida con la misma foto, criterio 13), o `null` si no existe o no está `VISIBLE`. */
export async function leerFotoVisible(tx: TransaccionAcademia, id: string): Promise<FilaPublicaDeMultimedia | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeLista[]>`
    SELECT m.id::text AS id, m.anio::int AS anio, m.mes::int AS mes, m.ancho::int AS ancho, m.alto::int AS alto, m.creado_en,
           u.nombres, u.apellidos
      FROM multimedia m
      JOIN usuarios u ON u.academia_id = m.academia_id AND u.id = m.subido_por
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.id = ${id}::uuid AND m.estado = 'VISIBLE'`;
  const fila = filas[0];
  return fila === undefined ? null : aFilaPublica(fila);
}

/** Cuántas fotos `SUBIENDO` o `VISIBLE` tiene el alumno en un mes, de todos los autores (el límite del mes, criterio 12). */
export async function contarDelMes(tx: TransaccionAcademia, alumnoId: string, mes: MesDelEntrenador): Promise<number> {
  const filas = await tx.cliente.$queryRaw<{ cantidad: number }[]>`
    SELECT count(*)::int AS cantidad FROM multimedia
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
       AND anio = ${mes.anio}::smallint AND mes = ${mes.mes}::smallint AND estado IN ('SUBIENDO', 'VISIBLE')`;
  return filas[0]?.cantidad ?? 0;
}

/** El consentimiento de imagen vigente de un alumno (criterios 11 y 23). `origen` es `RECEPCION` si no cuelga de una solicitud. */
export interface ConsentimientoVigente {
  readonly aceptado: boolean;
  readonly otorgadoPor: 'TITULAR' | 'APODERADO';
  readonly origen: 'INSCRIPCION' | 'RECEPCION';
  readonly aceptadoEn: Date;
}

/**
 * La fila `IMAGEN` más reciente del alumno en la academia de `tx`: la de mayor `aceptado_en` y, a igual hora, la de mayor `id` (DT-12). `null` si nunca hubo una. Una fila de otro alumno
 * o de otra academia (la misma persona con otro DNI de academia, D-28) no cuenta.
 */
export async function leerConsentimientoVigente(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<ConsentimientoVigente | null> {
  const filas = await tx.cliente.$queryRaw<
    { aceptado: boolean; otorgado_por: 'TITULAR' | 'APODERADO'; solicitud_id: string | null; aceptado_en: Date }[]
  >`
    SELECT aceptado, otorgado_por::text AS otorgado_por, solicitud_id::text AS solicitud_id, aceptado_en
      FROM consentimientos
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND tipo = 'IMAGEN'
     ORDER BY aceptado_en DESC, id DESC
     LIMIT 1`;
  const fila = filas[0];
  if (fila === undefined) return null;
  return {
    aceptado: fila.aceptado,
    otorgadoPor: fila.otorgado_por,
    origen: fila.solicitud_id === null ? 'RECEPCION' : 'INSCRIPCION',
    aceptadoEn: fila.aceptado_en,
  };
}

/**
 * La fila del alumno con `FOR UPDATE` (DT-8: el segundo bloqueo de toda escritura de multimedia, después del actor y antes de «ahora»). Un id que no es UUID no se consulta: la lectura
 * del alumno que sigue responde el mismo 404 de siempre (`alumnoNoEncontrado`), sea el id de la dirección o el de una fila.
 */
export async function bloquearAlumno(tx: TransaccionAcademia, alumnoId: string): Promise<void> {
  if (!PATRON_UUID.test(alumnoId)) return;
  await tx.cliente.$queryRaw`
    SELECT 1 AS uno FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid
       FOR UPDATE`;
}

/** El alumno que el administrador ve en las rutas de multimedia: cualquiera de la academia que no es `CLIENTE` (también `INACTIVO`). */
export interface AlumnoParaMultimedia {
  readonly id: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly estado: string;
  readonly fechaNacimiento: string;
}

/** Un alumno de la academia por su id (404 si no es UUID, no existe, es de otra academia o es `CLIENTE`, criterio 5). Sin bloqueos. */
export async function leerAlumnoDelAdministrador(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<AlumnoParaMultimedia> {
  if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
  const filas = await tx.cliente.$queryRaw<
    { id: string; nombres: string; apellidos: string; estado: string; fecha_nacimiento: string }[]
  >`
    SELECT id::text AS id, nombres, apellidos, estado::text AS estado, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'`;
  const fila = filas[0];
  if (fila === undefined) throw alumnoNoEncontrado();
  return {
    id: fila.id,
    nombres: fila.nombres,
    apellidos: fila.apellidos,
    estado: fila.estado,
    fechaNacimiento: fila.fecha_nacimiento,
  };
}

/** ¿El alumno es del entrenador en M? Es `leerAlumnoDelEntrenador` (012, la única fuente de «sus alumnos»): su 404 es un `false`; cualquier otro error se propaga. */
export async function esAlumnoDelEntrenador(
  tx: TransaccionAcademia,
  entrenadorId: string,
  alumnoId: string,
  mes: MesDelEntrenador,
): Promise<boolean> {
  try {
    await leerAlumnoDelEntrenador(tx, entrenadorId, alumnoId, mes);
    return true;
  } catch (error) {
    if (error instanceof ErrorNegocio && error.estado === 404) return false;
    throw error;
  }
}

/** Lo que el servicio de archivos necesita de una foto que la sesión puede ver: las dos claves del almacén (que no salen de ese servicio). */
export interface ArchivoVisible {
  readonly archivoClave: string;
  readonly miniaturaClave: string;
}

/** Quién pide el archivo: el administrador (todo), el entrenador (lo que subió, mientras el alumno sea suyo en M) o el alumno de la sesión (todo lo de su alumno). */
export type FiltroDeArchivo =
  | { readonly tipo: 'ADMINISTRADOR' }
  | { readonly tipo: 'ENTRENADOR'; readonly entrenadorId: string; readonly mes: MesDelEntrenador }
  | { readonly tipo: 'ALUMNO'; readonly alumnoId: string };

/**
 * Las claves de una foto si la sesión la ve (criterios 4, 5 y 19): `id` válido, de la academia, `VISIBLE` y la regla de la sesión; si no, el mismo 404 de siempre, con cualquier
 * motivo. El administrador no recibe fotos de un `CLIENTE` (no pueden existir: sin pago confirmado no hay subida). La decisión del entrenador usa `leerAlumnoDelEntrenador` en la
 * misma transacción. Sin bloqueos ni escrituras.
 */
export async function leerArchivoVisible(
  tx: TransaccionAcademia,
  id: string,
  filtro: FiltroDeArchivo,
): Promise<ArchivoVisible> {
  if (!PATRON_UUID.test(id)) throw alumnoNoEncontrado();
  const alumnoDelAlumno = filtro.tipo === 'ALUMNO' ? filtro.alumnoId : null;
  const filas = await tx.cliente.$queryRaw<
    { alumno_id: string; subido_por: string; archivo_clave: string; miniatura_clave: string }[]
  >`
    SELECT alumno_id::text AS alumno_id, subido_por::text AS subido_por, archivo_clave, miniatura_clave
      FROM multimedia
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND estado = 'VISIBLE'
       AND (${alumnoDelAlumno}::uuid IS NULL OR alumno_id = ${alumnoDelAlumno}::uuid)`;
  const fila = filas[0];
  if (fila === undefined) throw alumnoNoEncontrado();
  if (filtro.tipo === 'ENTRENADOR') {
    const actorId = filtro.entrenadorId.toLowerCase();
    // «Suyo» solo se consulta si la foto es de él: una foto de otro autor es un 404 sin más lecturas.
    const suyo = fila.subido_por === actorId && (await esAlumnoDelEntrenador(tx, actorId, fila.alumno_id, filtro.mes));
    if (!puedeVer('ENTRENADOR', actorId, { subidoPor: fila.subido_por }, suyo)) throw alumnoNoEncontrado();
  }
  return { archivoClave: fila.archivo_clave, miniaturaClave: fila.miniatura_clave };
}
