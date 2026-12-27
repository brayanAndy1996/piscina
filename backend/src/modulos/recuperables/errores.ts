import type { ClaseRecuperable } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import type { MotivoHorarioNoPermitido, MotivoRecuperableNoDisponible, SesionDelAlumno } from './dominio/agenda';
import type { MotivoHorarioExtra } from './dominio/extras';
import type { MotivoSinClasesNoUsadas } from './dominio/habilitacion';

export { claveYaUsada, noEncontrado } from '../pagos/errores';

/**
 * Los errores de negocio de las clases recuperables (spec 018a, «Errores nuevos»). Cada uno lleva siempre el mismo mensaje y, si lo tiene, los mismos `detalles`: nada en la respuesta distingue
 * casos que deben ser indistinguibles. Ninguno lleva el DNI ni datos de otros alumnos.
 */

/** 409: el alumno está inactivo: no se le habilitan clases (criterio 5). */
export function alumnoInactivo(): ErrorNegocio {
  return new ErrorNegocio(409, 'ALUMNO_INACTIVO', 'El alumno está inactivo.');
}

/** 409: el alumno no tiene clases no usadas del mes anterior para habilitar (criterio 5). `detalles.motivo` dice por qué. */
export function sinClasesNoUsadas(motivo: MotivoSinClasesNoUsadas): ErrorNegocio {
  const mensajes: Record<MotivoSinClasesNoUsadas, string> = {
    SIN_MATRICULA: 'El alumno no tiene una mensualidad del mes anterior de la que habilitar clases.',
    MES_NO_CERRADO: 'El mes anterior todavía no se cerró. Vuelve a intentarlo en unos minutos.',
    TODAS_USADAS: 'El alumno usó todas las clases del mes anterior.',
  };
  return new ErrorNegocio(409, 'SIN_CLASES_NO_USADAS', mensajes[motivo], { motivo });
}

/** 409: las clases del mes anterior ya están habilitadas (criterio 5). `detalles.claseRecuperable` es la habilitación vigente. */
export function yaHabilitadas(claseRecuperable: ClaseRecuperable): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'YA_HABILITADAS',
    'Las clases no usadas de ese mes ya están habilitadas. Anula la habilitación para hacer otra.',
    { claseRecuperable },
  );
}

/** 409: se pidieron más clases que las no usadas (criterio 5). `detalles.noUsadas` es el máximo. */
export function cantidadMayorQueNoUsadas(noUsadas: number): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'CANTIDAD_MAYOR_QUE_NO_USADAS',
    'La cantidad es mayor que las clases no usadas del mes anterior.',
    { noUsadas },
  );
}

/** 409: la fecha límite está fuera del rango permitido (criterio 5). `detalles` son el primer y el último día permitidos. */
export function fechaLimiteNoPermitida(desde: string, hasta: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'FECHA_LIMITE_NO_PERMITIDA',
    'La fecha límite debe ser desde hoy hasta el último día del mes siguiente.',
    { desde, hasta },
  );
}

/** 409: la habilitación tiene clases usadas (o, desde la 018b, recuperaciones agendadas pendientes): no se anula (criterio 8). */
export function recuperablesConUso(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'RECUPERABLES_CON_USO',
    'La habilitación ya tiene clases usadas o agendadas y no se puede anular.',
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 018b · agenda de recuperación (criterios 25 y 26). Se reutilizan los que ya significan lo mismo en otros módulos (DT-12 del plan): `HORARIO_CERRADO` y `RECUPERACION_YA_EMPEZO` (y `SIN_CUPO`, que es `sinCupoEnHoras` de `comun/errores`).
// ---------------------------------------------------------------------------------------------------------------------------------

export { horarioCerrado, recuperacionYaEmpezo } from '../cierres/errores';

/** 409: la habilitación no admite una agenda (criterio 25). `detalles.motivo` dice por qué. */
export function recuperableNoDisponible(motivo: MotivoRecuperableNoDisponible): ErrorNegocio {
  const mensajes: Record<MotivoRecuperableNoDisponible, string> = {
    ANULADA: 'La habilitación de clases recuperables fue anulada.',
    VENCIDA: 'La habilitación de clases recuperables ya venció.',
    SIN_DISPONIBLES: 'El alumno no tiene clases recuperables disponibles.',
    FECHA_LIMITE: 'La fecha es posterior a la fecha límite de las clases recuperables.',
  };
  return new ErrorNegocio(409, 'RECUPERABLE_NO_DISPONIBLE', mensajes[motivo], { motivo });
}

/** 409: la clase o la fecha no se pueden agendar (criterio 25). `detalles.motivo` dice por qué. */
export function horarioNoPermitidoParaRecuperar(motivo: MotivoHorarioNoPermitido | MotivoHorarioExtra): ErrorNegocio {
  const mensajes: Record<MotivoHorarioNoPermitido | MotivoHorarioExtra, string> = {
    PASADO: 'La clase ya empezó o ya pasó.',
    FUERA_DEL_MES: 'La fecha es posterior al final de la mensualidad en curso.',
    DIA_DE_LA_SEMANA: 'La fecha no es del día de la semana de la clase.',
    CLASE_INACTIVA: 'La clase está desactivada.',
  };
  return new ErrorNegocio(409, 'HORARIO_NO_PERMITIDO', mensajes[motivo], { motivo });
}

/** 409: la clase no es del nivel actual del alumno (criterio 25). */
export function nivelDistinto(): ErrorNegocio {
  return new ErrorNegocio(409, 'NIVEL_DISTINTO', 'La clase no es del nivel del alumno.');
}

/** 409: el alumno ya tiene una sesión a esa hora de ese día (criterio 25 de 018b, DR-9; 045a, criterio 22 f). `detalles.sesion` es la que tiene: tipo y horas; las clases extra suman `detalles.fecha`. */
export function alumnoConSesionAEsaHora(sesion?: SesionDelAlumno, fecha?: string): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'ALUMNO_CON_SESION_A_ESA_HORA',
    'El alumno ya tiene una clase a esa hora.',
    sesion === undefined
      ? undefined
      : {
          sesion: { tipo: sesion.tipo, horaInicio: sesion.horaInicio, horaFin: sesion.horaFin },
          ...(fecha === undefined ? {} : { fecha }),
        },
  );
}

/** 409 (045a, criterio 6): no tiene una mensualidad `VIGENTE` del mes en curso, así que no hay clases extra. */
export function mensualidadNoVigente(): ErrorNegocio {
  return new ErrorNegocio(409, 'MENSUALIDAD_NO_VIGENTE', 'El alumno no tiene una mensualidad vigente de este mes.');
}

/** 409 (045a, criterio 6): se piden más clases extra que las que faltan programar. `detalles.porAsignar` es cuántas faltan. */
export function clasesExtraDeMas(porAsignar: number): ErrorNegocio {
  return new ErrorNegocio(409, 'CLASES_EXTRA_DE_MAS', 'Son más clases que las que faltan programar.', { porAsignar });
}

/** 409: la recuperación ya tiene su asistencia: no se cancela (criterio 26). */
export function recuperacionAsistida(): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'RECUPERACION_ASISTIDA',
    'La recuperación ya tiene su asistencia y no se puede cancelar.',
  );
}
