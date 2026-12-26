import { dentroDeLaVentana, ventanaDeLaClase } from './ventana';

/**
 * Las sesiones del alumno en un día y la asistencia de cada una (spec 017b, DT-17, DT-44, criterio 41, D-33; P-1). Funciones puras, sin base de datos ni Nest.
 *
 * Una **sesión** es la clase normal del día, una recuperación vigente con esa fecha o (018b) una recuperación agendada `AGENDADA` con esa fecha. La **asistencia de una sesión** es, para la clase normal, cualquier
 * asistencia del día que no sea `PARTICULAR` ni `RECUPERACION`; para una recuperación de cierre o una agendada, la asistencia `RECUPERACION` de su clase (y la fecha del día; nunca coinciden en la misma clase y
 * fecha, DT-5 de 017). Dos sesiones que empiezan a la misma hora cuentan como una sola para el marcado (P-1): la asistencia de una cuenta como la de todas ellas, así nunca se descuentan dos clases por una
 * hora en la piscina. El orden a la misma hora es la clase normal incluida, las recuperaciones de cierre y las agendadas.
 */

/** Lo que estas funciones saben de una sesión. */
export interface SesionParaElegir {
  /** La clase, o `null` en la sesión de un horario sin clase con entrenador (038a). */
  readonly id: string | null;
  readonly tipo: 'NORMAL' | 'RECUPERACION' | 'AGENDADA';
  /** `HH:MM`: el inicio de la sesión (el de la recuperación, no el de su clase). */
  readonly hora_inicio: string;
  readonly hora_fin: string;
  /** Solo de la clase normal: ¿su ocurrencia de ese día está incluida en la mensualidad? (`false` si la clase entró después de empezar, 010c). Sin dato, se toma por incluida. */
  readonly incluida?: boolean;
}

/** Lo que estas funciones saben de una asistencia del día (ya sin las `PARTICULAR`). */
export interface AsistenciaParaComparar {
  readonly tipo: 'NORMAL' | 'RECUPERACION' | 'FUERA_HORARIO' | 'PARTICULAR' | 'SIN_PAGO';
  readonly clase_id: string | null;
}

/**
 * La sesión del día cuya ventana contiene `instante` (DT-17); si ninguna lo contiene, la primera. `null` sin sesión ese día. `sesiones` llega de la más temprana a la más tarde y, a igual hora, la clase
 * normal primero y luego las recuperaciones por fecha cerrada y `clase_id` (P-1): con dos que contienen `instante`, gana la primera. P-1 solo prefiere la clase normal si su ocurrencia está incluida en la
 * mensualidad: una normal no incluida (`incluida === false`) que comparte hora de inicio con una recuperación o una agendada cede ante ella (B-2); sola, se queda para que el marcado responda `CLASE_NO_INCLUIDA`.
 */
export function elegirSesion<S extends SesionParaElegir>(
  sesiones: readonly S[],
  dia: string,
  instante: Date,
): S | null {
  const validas = sesiones.filter(
    (sesion) =>
      !(
        sesion.tipo === 'NORMAL' &&
        sesion.incluida === false &&
        sesiones.some((otra) => otra.tipo !== 'NORMAL' && otra.hora_inicio === sesion.hora_inicio)
      ),
  );
  const enCurso = validas.find((sesion) =>
    dentroDeLaVentana(instante, ventanaDeLaClase(dia, sesion.hora_inicio, sesion.hora_fin)),
  );
  return enCurso ?? validas[0] ?? null;
}

/** ¿Esta asistencia es la de esta sesión? (la normal: la que no es `PARTICULAR` ni `RECUPERACION`; la recuperación y la agendada: la `RECUPERACION` de su clase). */
export function esAsistenciaDeLaSesion(asistencia: AsistenciaParaComparar, sesion: SesionParaElegir): boolean {
  if (asistencia.tipo === 'PARTICULAR') return false;
  return sesion.tipo === 'NORMAL'
    ? asistencia.tipo !== 'RECUPERACION'
    : asistencia.tipo === 'RECUPERACION' && asistencia.clase_id === sesion.id;
}

/**
 * La asistencia que cuenta para la validación `e` del marcado y del registro posterior (criterio 41): la de la sesión elegida o, con P-1, la de otra sesión del alumno ese día que empieza a la misma hora
 * (la de la elegida primero). Sin sesión elegida, la de la clase normal (la validación `e` va antes de mirar la matrícula y la clase). `null` si no hay ninguna.
 */
export function asistenciaDeLaSesionElegida<A extends AsistenciaParaComparar>(
  asistenciasDelDia: readonly A[],
  sesiones: readonly SesionParaElegir[],
  elegida: SesionParaElegir | null,
): A | null {
  if (elegida === null) {
    return (
      asistenciasDelDia.find((asistencia) => asistencia.tipo !== 'PARTICULAR' && asistencia.tipo !== 'RECUPERACION') ??
      null
    );
  }
  const aLaMismaHora = sesiones.filter((sesion) => sesion !== elegida && sesion.hora_inicio === elegida.hora_inicio);
  for (const sesion of [elegida, ...aLaMismaHora]) {
    const encontrada = asistenciasDelDia.find((asistencia) => esAsistenciaDeLaSesion(asistencia, sesion));
    if (encontrada) return encontrada;
  }
  return null;
}

/** Lo que hace falta saber de una asistencia para mirar su hora. */
export interface AsistenciaConHora {
  readonly tipo: 'NORMAL' | 'RECUPERACION' | 'FUERA_HORARIO' | 'PARTICULAR' | 'SIN_PAGO';
  /** `HH:MM`, o nulo en una particular. */
  readonly hora_inicio: string | null;
  readonly hora_fin: string | null;
}

/**
 * La asistencia de grupo (normal, recuperación o en otro horario) cuya hora contiene `instante` (038a, criterio 13 b): otra marca a esa fecha y hora ya está registrada aunque sea de otra clase, también
 * cuando su sesión ya no está en el horario del alumno. `null` si no hay.
 */
export function asistenciaDeGrupoEn<A extends AsistenciaConHora>(
  asistenciasDelDia: readonly A[],
  dia: string,
  instante: Date,
): A | null {
  return (
    asistenciasDelDia.find(
      (asistencia) =>
        asistencia.tipo !== 'PARTICULAR' &&
        asistencia.hora_inicio !== null &&
        asistencia.hora_fin !== null &&
        dentroDeLaVentana(instante, ventanaDeLaClase(dia, asistencia.hora_inicio, asistencia.hora_fin)),
    ) ?? null
  );
}
