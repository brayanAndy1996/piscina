import {
  type AsistenciaEntrenadorAnulada,
  asistenciaEntrenadorAnuladaSchema,
  CODIGOS_RECHAZO_ENTRENADOR,
  type CodigoRechazoEntrenador,
  type DiaDeEntrenadores,
  diaDeEntrenadoresSchema,
  type QrEntrenadorRegenerado,
  qrEntrenadorRegeneradoSchema,
  type RechazoAsistenciaEntrenador,
  rechazoAsistenciaEntrenadorSchema,
  type RegenerarQrEntrenador,
  type RegistrarAsistenciaEntrenadorManual,
  type RegistrarAsistenciaEntrenadorQr,
  type ResultadoAsistenciaEntrenador,
  resultadoAsistenciaEntrenadorSchema,
} from '@aquagestion/contratos';
import { ErrorDeApi, enviarJson, pedirJson } from '../../../api/cliente';

/** Llamadas de la asistencia de los entrenadores (spec 035a). La academia sale de la sesión: ninguna ruta la lleva. */

const RUTA = '/api/asistencias-entrenadores';

/** Lo que responde un marcado (QR o a mano): la asistencia registrada o un rechazo de negocio (409) con su color y el mensaje ya listo de la API. */
export type SalidaDeEntrenador =
  | { tipo: 'REGISTRADA'; resultado: ResultadoAsistenciaEntrenador }
  | { tipo: 'RECHAZADA'; codigo: CodigoRechazoEntrenador; rechazo: RechazoAsistenciaEntrenador; mensaje: string };

function esCodigoDeRechazo(codigo: string): codigo is CodigoRechazoEntrenador {
  return Object.hasOwn(CODIGOS_RECHAZO_ENTRENADOR, codigo);
}

/** Un 409 con un código de rechazo y sus `detalles`. `CLAVE_YA_USADA` no trae `detalles`: es un error como cualquier otro. */
export function comoRechazoDeEntrenador(error: unknown): SalidaDeEntrenador | null {
  if (!(error instanceof ErrorDeApi) || error.estado !== 409 || !esCodigoDeRechazo(error.codigo)) return null;
  const detalles = rechazoAsistenciaEntrenadorSchema.safeParse(error.detalles);
  return detalles.success
    ? { tipo: 'RECHAZADA', codigo: error.codigo, rechazo: detalles.data, mensaje: error.message }
    : null;
}

async function marcar(ruta: string, cuerpo: object): Promise<SalidaDeEntrenador> {
  try {
    const { datos } = await enviarJson('POST', ruta, cuerpo, resultadoAsistenciaEntrenadorSchema, [200, 201]);
    return { tipo: 'REGISTRADA', resultado: datos };
  } catch (error) {
    const rechazo = comoRechazoDeEntrenador(error);
    if (rechazo) return rechazo;
    throw error;
  }
}

/** `POST …/qr`: el contenido leído va en el cuerpo, nunca en la dirección (criterio 3). */
export function marcarEntrenadorPorQr(datos: RegistrarAsistenciaEntrenadorQr): Promise<SalidaDeEntrenador> {
  return marcar(`${RUTA}/qr`, datos);
}

/** `POST …/manual` (criterio 13). */
export function registrarEntrenadorAMano(datos: RegistrarAsistenciaEntrenadorManual): Promise<SalidaDeEntrenador> {
  return marcar(`${RUTA}/manual`, datos);
}

/** `POST …/{id}/anulacion` (criterio 19): 200 también si ya estaba anulada. */
export async function anularAsistenciaDeEntrenador(id: string, motivo: string): Promise<AsistenciaEntrenadorAnulada> {
  const ruta = `${RUTA}/${encodeURIComponent(id)}/anulacion`;
  return (await enviarJson('POST', ruta, { motivo }, asistenciaEntrenadorAnuladaSchema)).datos;
}

/** `POST …/entrenadores/{id}/qr` (criterio 5): la misma clave no lo cambia otra vez. */
export async function cambiarQrDeEntrenador(id: string, datos: RegenerarQrEntrenador): Promise<QrEntrenadorRegenerado> {
  const ruta = `${RUTA}/entrenadores/${encodeURIComponent(id)}/qr`;
  return (await enviarJson('POST', ruta, datos, qrEntrenadorRegeneradoSchema)).datos;
}

/** `GET …?fecha=` (criterio 21): sin `fecha`, hoy según la API. */
export async function obtenerDiaDeEntrenadores(fecha: string | null): Promise<DiaDeEntrenadores> {
  const ruta = fecha === null ? RUTA : `${RUTA}?fecha=${encodeURIComponent(fecha)}`;
  return (await pedirJson(ruta, diaDeEntrenadoresSchema)).datos;
}
