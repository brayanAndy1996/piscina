import type { CodigoRechazoAsistencia, EstadoLlegada } from '@aquagestion/contratos';
import { estadoDeLlegada } from './llegada';
import { dentroDeLaVentana, instanteEnLima, ventanaDeLaClase } from './ventana';

/** Lo que `decidirMarcado` necesita saber del alumno, ya leído de la base dentro de la transacción. */
export interface EntradaDeLaDecision {
  /** «Ahora», leído después de tomar los bloqueos (DT-16). */
  readonly ahora: Date;
  /** La fecha de hoy en Lima, `AAAA-MM-DD`. */
  readonly hoy: string;
  /** La tolerancia de tardanza de la academia, en minutos. */
  readonly toleranciaMinutos: number;
  readonly alumnoInactivo: boolean;
  /** El alumno ya tiene una asistencia de hoy que no es `PARTICULAR`. */
  readonly yaMarcoHoy: boolean;
  /** La matrícula del día, o `null` si no hay. */
  readonly matricula: { readonly clasesTotales: number; readonly clasesUsadas: number; readonly creadaEn: Date } | null;
  /** Sin matrícula del día, un pago `PENDIENTE_VERIFICACION` de una matrícula `RESERVADA` del mes (DR-3). */
  readonly pagoEnVerificacion: boolean;
  /** La clase de la matrícula que cae hoy, o `null` si no tiene. */
  readonly claseDeHoy: {
    readonly horaInicio: string;
    readonly horaFin: string;
    /** Cuándo entró la clase a la matrícula con un cambio de horario (010c); nula o ausente si estuvo desde la inscripción o la renovación. */
    readonly agregadaEn?: Date | null;
  } | null;
  /** La ocurrencia de hoy de `claseDeHoy` cae en un cierre vigente (017a, criterio 13). Ausente: no está cerrada. */
  readonly claseCerrada?: boolean;
  /** La sesión elegida es una recuperación agendada (018b, criterio 28): no se mira la mensualidad (`PAGO_EN_VERIFICACION`, `MENSUALIDAD_NO_VIGENTE`, `SIN_CLASES_RESTANTES` y `CLASE_NO_INCLUIDA` no se aplican, DR-8). Ausente: no lo es. */
  readonly sesionAgendada?: boolean;
  /**
   * La sesión elegida es una clase extra (045a, criterio 14): valen las validaciones de hoy, con su mensualidad, menos `CLASE_NO_INCLUIDA` (su lugar ya está tomado). Ausente: no lo es.
   */
  readonly claseExtra?: boolean;
  /**
   * La habilitación de la sesión agendada ya usó todas sus clases (`usadas ≥ cantidad`): defensa del criterio 43 (DT-28). Solo se mira con `sesionAgendada` y se decide al final, después de `CLASE_CERRADA`, para no
   * cambiar el orden de las demás validaciones. Con la API no ocurre (la agendada aparta su unidad); lo produce una escritura directa en la base. Ausente: no.
   */
  readonly agendadaSinUnidades?: boolean;
  /**
   * Sin matrícula del día, el alumno tiene un permiso vigente para asistir sin pagar (043b, criterios 25 y 28): no se miran la mensualidad ni `CLASE_NO_INCLUIDA` y `claseDeHoy` es la de su horario de
   * siempre. Ausente: no. No vale para una sesión agendada.
   */
  readonly permisoVigente?: boolean;
  /** Solo con `permisoVigente`: la piscina ya está llena a esa hora ese día y su lugar no está apartado (043b, criterio 27). */
  readonly horaLlena?: boolean;
}

/**
 * ¿La ocurrencia está incluida en la mensualidad? (DT-14 de 009, ampliada por el criterio 38 de 010c): su inicio es posterior a la creación de la matrícula
 * y, si la clase entró con un cambio de horario (`agregadaEn` no nula), también posterior a ese instante. «Posterior» es estricto: un cambio a las 10:00:00.000
 * deja fuera la ocurrencia de las 10:00 y uno a las 09:59:59.999 la deja dentro.
 */
export function ocurrenciaIncluida(inicio: Date, creadaEn: Date, agregadaEn?: Date | null): boolean {
  if (inicio.getTime() <= creadaEn.getTime()) return false;
  return agregadaEn === undefined || agregadaEn === null || inicio.getTime() > agregadaEn.getTime();
}

export type DecisionDeMarcado =
  | { readonly tipo: 'RECHAZO'; readonly codigo: CodigoRechazoAsistencia; readonly llegadaEn?: undefined }
  | { readonly tipo: 'REGISTRAR'; readonly estadoLlegada: EstadoLlegada; readonly llegadaEn?: undefined };

/**
 * Qué hacer con una lectura (spec 009a, criterio 7; HU-14, RN-15, RN-16, D-16): la primera validación que falla decide, en este orden:
 * alumno inactivo → ya marcó hoy → pago en verificación → sin matrícula del día → sin clases restantes → sin clase hoy o fuera de la ventana
 * `[inicio, fin)` → la ocurrencia de hoy está cerrada (`CLASE_CERRADA`, 017a, criterio 13) → ocurrencia no incluida en la mensualidad (su inicio no es posterior a la creación de la matrícula, DT-14, ni a la hora en que la clase entró con un cambio de horario, criterio 38 de 010c). Si pasan todas,
 * registrar con el estado de llegada. Con un permiso vigente y sin matrícula del día (043b, criterio 28) el orden es alumno inactivo → ya marcó hoy → `FUERA_DE_HORARIO` → `CLASE_CERRADA` → `HORA_LLENA`.
 * Con una sesión agendada (018b, criterio 28) solo valen `ALUMNO_INACTIVO`, `ASISTENCIA_YA_REGISTRADA`, `FUERA_DE_HORARIO` y `CLASE_CERRADA`, más al final la defensa `SIN_CLASES_RESTANTES` si su habilitación ya usó todas sus
 * clases (criterio 43, DT-28). Pura: sin base de datos, sin reloj propio.
 */
export function decidirMarcado(entrada: EntradaDeLaDecision): DecisionDeMarcado {
  const rechazo = (codigo: CodigoRechazoAsistencia): DecisionDeMarcado => ({ tipo: 'RECHAZO', codigo });

  if (entrada.alumnoInactivo) return rechazo('ALUMNO_INACTIVO');
  if (entrada.yaMarcoHoy) return rechazo('ASISTENCIA_YA_REGISTRADA');
  const agendada = entrada.sesionAgendada === true;
  const { matricula } = entrada;
  const conPermiso = !agendada && matricula === null && entrada.permisoVigente === true;
  if (!agendada && !conPermiso) {
    if (matricula === null)
      return rechazo(entrada.pagoEnVerificacion ? 'PAGO_EN_VERIFICACION' : 'MENSUALIDAD_NO_VIGENTE');
    if (matricula.clasesTotales - matricula.clasesUsadas <= 0) return rechazo('SIN_CLASES_RESTANTES');
  }
  if (entrada.claseDeHoy === null) return rechazo('FUERA_DE_HORARIO');
  const ventana = ventanaDeLaClase(entrada.hoy, entrada.claseDeHoy.horaInicio, entrada.claseDeHoy.horaFin);
  if (!dentroDeLaVentana(entrada.ahora, ventana)) return rechazo('FUERA_DE_HORARIO');
  if (entrada.claseCerrada === true) return rechazo('CLASE_CERRADA');
  if (conPermiso && entrada.horaLlena === true) return rechazo('HORA_LLENA');
  if (agendada && entrada.agendadaSinUnidades === true) return rechazo('SIN_CLASES_RESTANTES');
  if (
    !agendada &&
    entrada.claseExtra !== true &&
    matricula !== null &&
    !ocurrenciaIncluida(ventana.inicio, matricula.creadaEn, entrada.claseDeHoy.agregadaEn)
  ) {
    return rechazo('CLASE_NO_INCLUIDA');
  }
  return {
    tipo: 'REGISTRAR',
    estadoLlegada: estadoDeLlegada(entrada.ahora, ventana.inicio, entrada.toleranciaMinutos),
  };
}

/** Lo que `decidirPosterior` necesita saber: lo mismo que el marcado, pero de la fecha `fecha` y no de hoy, más la hora de llegada que escribió la secretaria. */
export interface EntradaDelPosterior {
  /** «Ahora», leído después de tomar los bloqueos (DT-16). */
  readonly ahora: Date;
  /** La fecha de hoy en Lima, `AAAA-MM-DD`. */
  readonly hoy: string;
  /** El día que se corrige, `AAAA-MM-DD`. */
  readonly fecha: string;
  /** La hora de Lima a la que llegó el alumno, `HH:MM`. */
  readonly horaLlegada: string;
  /** La tolerancia de tardanza de la academia, en minutos (la de hoy: riesgo aceptado de la 009b). */
  readonly toleranciaMinutos: number;
  readonly alumnoInactivo: boolean;
  /** El alumno ya tiene una asistencia de `fecha` que no es `PARTICULAR`. */
  readonly yaTieneAsistencia: boolean;
  /** La matrícula `VIGENTE` que cubre `fecha`, o `null` si no hay. */
  readonly matricula: { readonly clasesTotales: number; readonly clasesUsadas: number; readonly creadaEn: Date } | null;
  /** La clase de la matrícula que cae en `fecha`, o `null` si no tiene. */
  readonly clase: {
    readonly horaInicio: string;
    readonly horaFin: string;
    /** Cuándo entró la clase a la matrícula con un cambio de horario (010c); nula o ausente si estuvo desde la inscripción o la renovación. */
    readonly agregadaEn?: Date | null;
  } | null;
  /** La ocurrencia de `fecha` de `clase` cae en un cierre vigente (017a, criterio 14). Ausente: no está cerrada. */
  readonly claseCerrada?: boolean;
  /** La sesión elegida es una clase extra (045a): como en el marcado, sin `CLASE_NO_INCLUIDA`. Ausente: no lo es. */
  readonly claseExtra?: boolean;
  /**
   * La sesión elegida es una recuperación agendada (018b, criterio 30): no se exige mensualidad ni se mira `CLASE_NO_INCLUIDA`, y `SIN_CLASES_RESTANTES` se decide con las unidades de la habilitación: `usadas + agendadas que
   * apartan ≥ cantidad` (DR-10). Ausente: no lo es.
   */
  readonly sesionAgendada?: {
    readonly cantidad: number;
    readonly usadas: number;
    /** Las agendadas de la habilitación que apartan una unidad con «ahora», sin contar la de esta sesión. */
    readonly apartadas: number;
  };
}

export type CodigoDelPosterior = CodigoRechazoAsistencia;

export type DecisionDelPosterior =
  | { readonly tipo: 'RECHAZO'; readonly codigo: CodigoDelPosterior; readonly llegadaEn?: undefined }
  | { readonly tipo: 'REGISTRAR'; readonly estadoLlegada: EstadoLlegada; readonly llegadaEn: Date };

/**
 * Qué hacer con un registro posterior (spec 009b, criterio 28; D-16, DR-2). La primera validación que falla decide, en este orden: la fecha no es del
 * mes en curso de Lima o es posterior a hoy → alumno inactivo → ya tiene una asistencia ese día → sin matrícula de ese día → sin clases restantes → sin clase
 * ese día (`FUERA_DE_HORARIO`) → la ocurrencia está cerrada (`CLASE_CERRADA`, 017a, criterio 14) → la clase no terminó (`CLASE_NO_TERMINADA`: durante la clase se usa el marcado normal) → la hora de llegada no cae en
 * `[inicio, fin)` → la ocurrencia no está incluida en la mensualidad (DT-14). Con una sesión agendada (018b, criterio 30) no se exige mensualidad ni `CLASE_NO_INCLUIDA`, y `SIN_CLASES_RESTANTES` mira las unidades de la
 * habilitación. Pura: sin base de datos, sin reloj propio.
 */
export function decidirPosterior(entrada: EntradaDelPosterior): DecisionDelPosterior {
  const rechazo = (codigo: CodigoDelPosterior): DecisionDelPosterior => ({ tipo: 'RECHAZO', codigo });

  if (entrada.fecha > entrada.hoy || entrada.fecha.slice(0, 7) !== entrada.hoy.slice(0, 7))
    return rechazo('FECHA_NO_PERMITIDA');
  if (entrada.alumnoInactivo) return rechazo('ALUMNO_INACTIVO');
  if (entrada.yaTieneAsistencia) return rechazo('ASISTENCIA_YA_REGISTRADA');
  const { matricula, sesionAgendada } = entrada;
  if (sesionAgendada === undefined) {
    if (matricula === null) return rechazo('MENSUALIDAD_NO_VIGENTE');
    if (matricula.clasesTotales - matricula.clasesUsadas <= 0) return rechazo('SIN_CLASES_RESTANTES');
  } else if (sesionAgendada.usadas + sesionAgendada.apartadas >= sesionAgendada.cantidad) {
    return rechazo('SIN_CLASES_RESTANTES');
  }
  if (entrada.clase === null) return rechazo('FUERA_DE_HORARIO');
  if (entrada.claseCerrada === true) return rechazo('CLASE_CERRADA');
  const ventana = ventanaDeLaClase(entrada.fecha, entrada.clase.horaInicio, entrada.clase.horaFin);
  if (entrada.ahora.getTime() < ventana.fin.getTime()) return rechazo('CLASE_NO_TERMINADA');
  const llegadaEn = instanteEnLima(entrada.fecha, entrada.horaLlegada);
  if (!dentroDeLaVentana(llegadaEn, ventana)) return rechazo('HORA_FUERA_DE_LA_CLASE');
  if (
    sesionAgendada === undefined &&
    entrada.claseExtra !== true &&
    matricula !== null &&
    !ocurrenciaIncluida(ventana.inicio, matricula.creadaEn, entrada.clase.agregadaEn)
  ) {
    return rechazo('CLASE_NO_INCLUIDA');
  }
  return {
    tipo: 'REGISTRAR',
    estadoLlegada: estadoDeLlegada(llegadaEn, ventana.inicio, entrada.toleranciaMinutos),
    llegadaEn,
  };
}
