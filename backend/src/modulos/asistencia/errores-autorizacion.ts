import type { MotivoClaseNoEnCurso } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';

/**
 * Los errores propios de la autorización fuera de horario (spec 020, «Contrato»). `HORARIO_CERRADO` (`horarioCerrado` de los cierres), `CLAVE_YA_USADA`, `NO_ENCONTRADO` y los
 * del paso a a e (`rechazoDeAsistencia`) se reutilizan. Ninguno repite lo recibido ni lleva datos de otras personas.
 */

/** 409: alguna sesión del propio alumno contiene «ahora» (criterio 4, paso f). `detalles` solo lleva la hora de esa sesión. */
export function enSuHorario(sesion: { horaInicio: string; horaFin: string }): ErrorNegocio {
  return new ErrorNegocio(409, 'EN_SU_HORARIO', 'El alumno está en el horario de su clase.', {
    sesion: { horaInicio: sesion.horaInicio, horaFin: sesion.horaFin },
  });
}

/** 409: la clase elegida no está en curso (criterio 4, paso g). `detalles` solo lleva el motivo. */
export function claseNoEnCurso(motivo: MotivoClaseNoEnCurso): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASE_NO_EN_CURSO', 'La clase no está en curso.', { motivo });
}

/** 409: la clase C no tiene cupo hoy (criterio 4, paso i). `detalles.claseIds` tiene la forma de las inscripciones; no dice quiénes ocupan la clase. */
export function sinCupoEnLaClase(claseId: string): ErrorNegocio {
  return new ErrorNegocio(409, 'SIN_CUPO', 'La clase no tiene cupo.', { claseIds: [claseId] });
}
