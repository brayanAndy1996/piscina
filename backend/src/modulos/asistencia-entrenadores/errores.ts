import {
  CODIGOS_RECHAZO_ENTRENADOR,
  type CodigoRechazoEntrenador,
  type RechazoAsistenciaEntrenador,
  rechazoAsistenciaEntrenadorSchema,
} from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';

/** El 404 de un QR que no es el vigente de un entrenador de la academia (criterio 6): siempre el mismo cuerpo, sin repetir lo leído. */
export function qrDeEntrenadorNoReconocido(): ErrorNegocio {
  return new ErrorNegocio(404, 'QR_NO_RECONOCIDO', 'El QR no corresponde a ningún entrenador de esta academia');
}

export function noEncontrado(): ErrorNegocio {
  return new ErrorNegocio(404, 'NO_ENCONTRADO', 'No se encontró el recurso solicitado.');
}

export function claveYaUsada(): ErrorNegocio {
  return new ErrorNegocio(409, 'CLAVE_YA_USADA', 'La clave de este intento ya se usó en otro registro.');
}

const MENSAJES: Readonly<Record<CodigoRechazoEntrenador, string>> = {
  ENTRENADOR_INACTIVO: 'El entrenador está inactivo.',
  ASISTENCIA_YA_REGISTRADA: 'El entrenador ya registró su llegada.',
  CLASE_REEMPLAZADA: 'Otro entrenador está cubriendo su clase.',
  CLASE_CERRADA: 'La piscina está cerrada a esta hora.',
  SIN_CLASE_AHORA: 'No tiene una clase a esta hora.',
  FECHA_NO_PERMITIDA: 'La fecha debe ser de este mes o del anterior y no puede ser posterior a hoy.',
  SIN_CLASE_ESE_DIA: 'Esa clase no se dicta ese día.',
  CLASE_NO_INICIADA: 'Todavía es muy temprano: se registra desde 30 minutos antes de que empiece.',
  TITULAR_DISTINTO: 'Ese no es el entrenador de la clase. Si lo está cubriendo, regístrelo como reemplazo.',
  CLASE_YA_REGISTRADA: 'Esa clase ya tiene una asistencia registrada.',
  ENTRENADOR_OCUPADO: 'El entrenador ya está en otra clase a esa hora.',
  HORA_FUERA_DE_LA_CLASE:
    'Escriba la hora en que llegó: desde 30 minutos antes de la clase hasta antes de que termine, y no después de ahora.',
};

export type DetallesDelRechazo = Omit<RechazoAsistenciaEntrenador, 'alerta'>;

const SIN_DETALLES: DetallesDelRechazo = {
  entrenador: null,
  clase: null,
  asistencia: null,
  reemplazadoPor: null,
  proxima: null,
};

/** Un 409 de la asistencia de entrenadores, con los `detalles` completos (`null` en lo que no aplica). */
export function rechazoDeEntrenador(
  codigo: CodigoRechazoEntrenador,
  detalles: Partial<DetallesDelRechazo> = {},
  mensaje?: string,
): ErrorNegocio {
  return new ErrorNegocio(
    409,
    codigo,
    mensaje ?? MENSAJES[codigo],
    rechazoAsistenciaEntrenadorSchema.parse({
      alerta: CODIGOS_RECHAZO_ENTRENADOR[codigo],
      ...SIN_DETALLES,
      ...detalles,
    }),
  );
}
