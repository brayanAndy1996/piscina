import { dentroDeLaVentana, ventanaDeLaClase } from './ventana';

/**
 * Las sesiones del alumno en un día y la asistencia de cada una (spec 017b, DT-17, DT-44, criterio 41, D-33; P-1; 045a, criterios 11 y 12). Funciones puras, sin base de datos ni Nest.
 *
 * Una **sesión** es la clase normal del día, una recuperación vigente con esa fecha, (018b) una recuperación agendada `AGENDADA` con esa fecha o (045a) una clase extra. La **asistencia de una sesión** es la
 * del alumno ese día con **la misma hora de inicio** (una por hora, D-43 punto 15): dos sesiones que empiezan a la misma hora cuentan como una sola para el marcado (P-1), así nunca se descuentan dos clases
 * por una hora en la piscina. El orden a la misma hora es la clase normal incluida, las recuperaciones de cierre, las clases extra y las agendadas de la 018; con el plan completo, la agendada de la 018 pasa
 * delante de la recuperación de cierre y de la clase normal (045, criterio 14; `soloRecuperableConPlanCompleto`).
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
  /** Solo de una clase extra que se quitó al completar el plan (045a, criterio 16). */
  readonly quitada?: true;
  /** Solo de una recuperable agendada de una habilitación (018b); una extra, que también es `AGENDADA`, no lo lleva. */
  readonly agendada?: object;
}

/** Lo que estas funciones saben de una asistencia del día (ya sin las `PARTICULAR`). */
export interface AsistenciaParaComparar {
  readonly tipo: 'NORMAL' | 'RECUPERACION' | 'FUERA_HORARIO' | 'PARTICULAR' | 'SIN_PAGO';
  /** `HH:MM`: la de la sesión registrada; nula en una particular. */
  readonly hora_inicio: string | null;
}

/**
 * Las sesiones del día sin las extras quitadas que no cuentan a `instante` (045a, criterio 16; F1 y F2 de la ronda 1): una quitada solo se queda dentro de su propia hora y si no hay otra sesión a esa hora, para
 * responder que no le quedan clases. Así nunca tapa una clase recuperable agendada después en su lugar, ni es la próxima clase del día.
 */
export function sinExtrasQuitadas<S extends SesionParaElegir>(
  sesiones: readonly S[],
  dia: string,
  instante: Date,
): S[] {
  return sesiones.filter(
    (sesion) =>
      sesion.quitada !== true ||
      (dentroDeLaVentana(instante, ventanaDeLaClase(dia, sesion.hora_inicio, sesion.hora_fin)) &&
        !sesiones.some((otra) => otra.quitada !== true && otra.hora_inicio === sesion.hora_inicio)),
  );
}

/**
 * Con el plan completo, la recuperable va antes que la recuperación de un cierre y que la clase normal (045, criterio 14, O1 y O2): las dos descontarían del plan, que ya no tiene clases, y taparían la
 * recuperable de su misma hora, que descuenta de su habilitación. Quita entonces las que comparten hora de inicio con una recuperable agendada. Con clases por usar, o sin recuperable a esa hora, no cambia
 * nada. Las extras conservan su orden.
 */
export function soloRecuperableConPlanCompleto<S extends SesionParaElegir>(
  sesiones: readonly S[],
  planCompleto: boolean,
): S[] {
  return sesiones.filter(
    (sesion) =>
      !planCompleto ||
      sesion.tipo === 'AGENDADA' ||
      !sesiones.some((otra) => otra.agendada !== undefined && otra.hora_inicio === sesion.hora_inicio),
  );
}

/**
 * La sesión del día que se mira a `instante` (DT-17; 045a, criterio 12): la que lo contiene; si ninguna, la primera que empieza después; si ya no hay, la última. `null` sin sesión ese día. `sesiones` llega de
 * la más temprana a la más tarde y, a igual hora, la clase normal primero, luego las recuperaciones por fecha cerrada y `clase_id`, las extras y las agendadas (P-1): a igual hora gana la primera. Con el plan completo, las que ceden
 * ante una recuperable ya vienen quitadas (`soloRecuperableConPlanCompleto`). P-1 solo prefiere la clase normal si su ocurrencia está incluida en la mensualidad: una normal no incluida (`incluida === false`) que comparte hora de inicio con otra cede ante ella (B-2); sola, se queda para que el
 * marcado responda `CLASE_NO_INCLUIDA`.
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
  if (enCurso) return enCurso;
  const porVenir = validas.find(
    (sesion) => ventanaDeLaClase(dia, sesion.hora_inicio, sesion.hora_fin).inicio.getTime() > instante.getTime(),
  );
  if (porVenir) return porVenir;
  const ultima = validas.at(-1);
  return ultima === undefined ? null : (validas.find((sesion) => sesion.hora_inicio === ultima.hora_inicio) ?? null);
}

/** ¿Esta asistencia es la de esta sesión? La de la misma hora de inicio (045a, criterio 11); nunca una particular. */
export function esAsistenciaDeLaSesion(asistencia: AsistenciaParaComparar, sesion: SesionParaElegir): boolean {
  return asistencia.tipo !== 'PARTICULAR' && asistencia.hora_inicio === sesion.hora_inicio;
}

/**
 * La asistencia que cuenta para la validación `e` del marcado y del registro posterior (criterio 41; 045a, criterio 11): la de la hora de la sesión elegida. Sin sesión ese día, la de grupo que no es
 * `RECUPERACION` (la validación `e` va antes de mirar la matrícula y la clase). `null` si no hay ninguna.
 */
export function asistenciaDeLaSesionElegida<A extends AsistenciaParaComparar>(
  asistenciasDelDia: readonly A[],
  elegida: SesionParaElegir | null,
): A | null {
  if (elegida === null) {
    return (
      asistenciasDelDia.find((asistencia) => asistencia.tipo !== 'PARTICULAR' && asistencia.tipo !== 'RECUPERACION') ??
      null
    );
  }
  return asistenciasDelDia.find((asistencia) => esAsistenciaDeLaSesion(asistencia, elegida)) ?? null;
}

/**
 * Ya sin ninguna sesión en curso ni por venir (045a, criterio 12), también cuenta una asistencia autorizada hoy en otro horario (`FUERA_HORARIO`): con la clase de las 18:00 y una autorización a las 19:00,
 * leer a las 19:35 es «ya registrada». `null` con alguna sesión en curso o por venir.
 */
export function autorizadaSinSesionPorVenir<A extends AsistenciaParaComparar>(
  asistenciasDelDia: readonly A[],
  sesiones: readonly SesionParaElegir[],
  dia: string,
  instante: Date,
): A | null {
  const quedaAlguna = sesiones.some(
    (sesion) => ventanaDeLaClase(dia, sesion.hora_inicio, sesion.hora_fin).fin.getTime() > instante.getTime(),
  );
  if (quedaAlguna) return null;
  return asistenciasDelDia.find((asistencia) => asistencia.tipo === 'FUERA_HORARIO') ?? null;
}

/** Lo que hace falta saber de una asistencia para mirar su ventana. */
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
