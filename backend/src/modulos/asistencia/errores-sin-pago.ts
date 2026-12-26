import { ErrorNegocio } from '../../comun/errores';

/** Los 409 del permiso para asistir sin pagar (spec 043b, criterio 23). Ninguno escribe nada. */

export function mensualidadVigente(): ErrorNegocio {
  return new ErrorNegocio(409, 'MENSUALIDAD_VIGENTE', 'El alumno ya tiene pagado este mes.');
}

export function alumnoInactivoSinPermiso(): ErrorNegocio {
  return new ErrorNegocio(409, 'ALUMNO_INACTIVO', 'El alumno está inactivo y no puede asistir sin pagar.');
}

export function sinHorarioPrevio(): ErrorNegocio {
  return new ErrorNegocio(409, 'SIN_HORARIO_PREVIO', 'El alumno no tiene un horario anterior al que asistir.');
}

export function topeMenorALoUsado(usadas: number): ErrorNegocio {
  return new ErrorNegocio(
    409,
    'TOPE_MENOR_A_LO_USADO',
    `El alumno ya usó ${usadas} ${usadas === 1 ? 'clase' : 'clases'} del permiso.`,
    { usadas },
  );
}
