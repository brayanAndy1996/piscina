// La hora de Lima (America/Lima) para los escenarios (spec 026, criterio 30 y casos límite). Todo se calcula con `Intl`, sin depender de la
// zona del servidor ni de la de quien corre el arnés. La franja es la hora entera de una clase (las clases duran una hora, de 08:00 a 19:00).

const ZONA = 'America/Lima';
const PRIMERA_HORA = 8;
const ULTIMA_HORA = 19;
/** Una franja en curso debe tener al menos tantos minutos por delante para que el escenario de QR valga la pena (criterio 30). */
export const MINUTOS_MINIMOS_DE_FRANJA = 15;
/** Lo que sobra de la franja después de la corrida con QR: el arranque de la API y de k6 y el `setup` (inicios de sesión) se comen unos segundos. */
export const MARGEN_DEL_QR_MINUTOS = 2;
/** Con menos minutos que estos, la siembra elige la franja siguiente (igual que `franjaPicoDe` del generador). */
export const MINUTOS_PARA_ELEGIR_LA_FRANJA = 20;
/** Los escenarios que usan la caja no empiezan si faltan menos de 45 minutos para la medianoche de Lima. */
export const MINUTOS_MINIMOS_ANTES_DE_MEDIANOCHE = 45;
/** Ni si faltan menos de 2 horas para el fin de mes de Lima. */
export const MINUTOS_MINIMOS_ANTES_DE_FIN_DE_MES = 120;

const formato = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONA,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
});

const DIAS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const NOMBRES_DE_DIAS = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/**
 * El instante visto en Lima: año, mes, día, hora, minuto, segundo, día de la semana ISO (1 lunes a 7 domingo) y la fecha `AAAA-MM-DD`.
 * @param {Date} instante
 */
export function enLima(instante) {
  const partes = Object.fromEntries(formato.formatToParts(instante).map((p) => [p.type, p.value]));
  const anio = Number(partes.year);
  const mes = Number(partes.month);
  const dia = Number(partes.day);
  return {
    anio,
    mes,
    dia,
    hora: Number(partes.hour),
    minuto: Number(partes.minute),
    segundo: Number(partes.second),
    diaSemana: DIAS[partes.weekday] ?? 0,
    fecha: `${partes.year}-${partes.month}-${partes.day}`,
  };
}

/** "08:05" a partir de una hora y un minuto. */
export function textoDeHora(hora, minuto = 0) {
  return `${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`;
}

/** Los minutos que faltan para las 00:00 de Lima. */
export function minutosParaMedianoche(instante) {
  const l = enLima(instante);
  return 24 * 60 - (l.hora * 60 + l.minuto + l.segundo / 60);
}

/** Los minutos que faltan para el fin del mes de Lima (el primer instante del mes siguiente). */
export function minutosParaFinDeMes(instante) {
  const l = enLima(instante);
  const diasDelMes = new Date(Date.UTC(l.anio, l.mes, 0)).getUTCDate();
  const minutosDelDia = l.hora * 60 + l.minuto + l.segundo / 60;
  return (diasDelMes - l.dia) * 24 * 60 + (24 * 60 - minutosDelDia);
}

/**
 * La franja de clase en curso en Lima: `null` el domingo y fuera de 08:00 a 20:00. `minutosRestantes` es lo que queda hasta el final de
 * la hora entera.
 * @param {Date} instante
 * @returns {{ diaSemana: number, hora: number, fecha: string, minutosRestantes: number } | null}
 */
export function franjaEnCurso(instante) {
  const l = enLima(instante);
  if (l.diaSemana === 7) return null;
  if (l.hora < PRIMERA_HORA || l.hora > ULTIMA_HORA) return null;
  return {
    diaSemana: l.diaSemana,
    hora: l.hora,
    fecha: l.fecha,
    minutosRestantes: 60 - l.minuto - l.segundo / 60,
  };
}

/**
 * ¿Se puede sembrar y correr un escenario de QR ahora? Debe haber una franja en curso con al menos `MINUTOS_PARA_ELEGIR_LA_FRANJA`
 * minutos por delante, para que la siembra la elija como franja pico y queden los 15 minutos del criterio 30.
 * @param {Date} instante
 * @returns {{ ok: true } | { ok: false, mensaje: string }}
 */
export function horaParaSembrarYCorrerQr(instante) {
  const franja = franjaEnCurso(instante);
  const l = enLima(instante);
  const ahora = `${NOMBRES_DE_DIAS[l.diaSemana]} ${textoDeHora(l.hora, l.minuto)}`;
  if (franja && franja.minutosRestantes >= MINUTOS_PARA_ELEGIR_LA_FRANJA) return { ok: true };
  return {
    ok: false,
    mensaje:
      `El escenario de QR solo corre con una clase en curso en Lima y al menos ${MINUTOS_PARA_ELEGIR_LA_FRANJA} minutos por delante ` +
      `(ahora es ${ahora}, hora de Lima). Puede correr de lunes a sábado, de ${textoDeHora(PRIMERA_HORA)} a ` +
      `${textoDeHora(ULTIMA_HORA, 60 - MINUTOS_PARA_ELEGIR_LA_FRANJA)} de Lima (cada hora hasta 20 minutos antes de que termine). ` +
      'La API de carga usa el reloj del sistema y el arnés no lo adelanta ni lo atrasa.',
  };
}

/**
 * La misma regla vista desde la franja pico que dejó la siembra (criterio 30): debe ser la de hoy, estar en curso en Lima y tener al menos
 * `MINUTOS_MINIMOS_DE_FRANJA` minutos por delante. Sirve también con `--sin-sembrar`.
 * @param {Date} instante
 * @param {{ diaSemana: number, hora: number, fecha: string } | null} franjaPico
 * @returns {{ ok: true, minutosRestantes: number } | { ok: false, mensaje: string }}
 */
export function comprobarFranjaPico(instante, franjaPico) {
  const l = enLima(instante);
  const ahora = `${NOMBRES_DE_DIAS[l.diaSemana]} ${textoDeHora(l.hora, l.minuto)}`;
  if (!franjaPico) {
    return {
      ok: false,
      mensaje: `La siembra no tiene franja pico (se sembró fuera del horario de clases). Ahora es ${ahora}, hora de Lima: siembra de nuevo de lunes a sábado entre las ${textoDeHora(PRIMERA_HORA)} y las ${textoDeHora(ULTIMA_HORA, 40)}.`,
    };
  }
  const enCurso = franjaEnCurso(instante);
  const inicio = textoDeHora(franjaPico.hora);
  const limite = textoDeHora(franjaPico.hora, 60 - MINUTOS_MINIMOS_DE_FRANJA);
  if (!enCurso || enCurso.fecha !== franjaPico.fecha || enCurso.hora !== franjaPico.hora) {
    return {
      ok: false,
      mensaje: `La franja pico sembrada es la de las ${inicio} (hora de Lima, ${franjaPico.fecha}) y ahora es ${ahora}: puede correr ese día entre las ${inicio} y las ${limite}. O siembra de nuevo en horario de clases.`,
    };
  }
  if (enCurso.minutosRestantes < MINUTOS_MINIMOS_DE_FRANJA) {
    return {
      ok: false,
      mensaje: `A la franja pico de las ${inicio} le quedan menos de ${MINUTOS_MINIMOS_DE_FRANJA} minutos (ahora es ${ahora}, hora de Lima). Espera a la franja siguiente y siembra de nuevo.`,
    };
  }
  return { ok: true, minutosRestantes: enCurso.minutosRestantes };
}

/**
 * ¿Cabe la corrida de un escenario con QR opcional (`subidas`, `mixto-pico`, `resistencia`, `estres`) en lo que queda de la franja? El goteo de QR solo vale
 * mientras hay clase: pasada la hora, cada escaneo es un 409 `CLASE_NO_EN_CURSO` barato que no mide el QR. Solo se activa si los minutos restantes
 * alcanzan la duración de la corrida más `MARGEN_DEL_QR_MINUTOS`; si no, la corrida va sin QR (DT-43: el informe dice que su meta no se verificó).
 * @param {number} minutosRestantes lo que queda de la franja (`comprobarFranjaPico`)
 * @param {number} duracionDeLaCorrida minutos (`duracionDeLaCorridaMinutos`)
 */
export function qrCabeEnLaFranja(minutosRestantes, duracionDeLaCorrida) {
  return minutosRestantes >= duracionDeLaCorrida + MARGEN_DEL_QR_MINUTOS;
}

/** Por qué una corrida de un escenario con QR opcional va sin QR (DT-43): son tres casos distintos y el informe los dice por separado. */
export const MOTIVOS_SIN_QR = Object.freeze(['sin-clase-en-curso', 'clase-sin-tiempo', 'qr-de-hoy-gastado']);

/**
 * El motivo por el que un escenario con QR opcional corre sin QR, o `null` si lleva QR (el mismo criterio que `qrDisponible` del lanzador:
 * franja sembrada en curso, QR de hoy sin gastar y tiempo para toda la corrida). Se comprueba en este orden:
 * 1. `sin-clase-en-curso`: ahora no hay una clase en curso en Lima, o la que hay no es la franja pico sembrada (sin ella no hay alumnos de la franja que escanear).
 * 2. `qr-de-hoy-gastado`: hay clase, pero la siembra ya usó el QR de hoy (`--sin-sembrar` tras un escenario de QR): los alumnos ya tienen su asistencia.
 * 3. `clase-sin-tiempo`: hay clase y el QR está sin gastar, pero a la franja le quedan menos minutos de los que pide la corrida (DT-45: su duración más
 *    `MARGEN_DEL_QR_MINUTOS`, y nunca menos de `MINUTOS_MINIMOS_DE_FRANJA`).
 * @param {Date} instante
 * @param {{ diaSemana: number, hora: number, fecha: string } | null | undefined} franjaPico la franja que dejó la siembra
 * @param {{ gastado: boolean, duracionDeLaCorrida: number }} datos `duracionDeLaCorrida` en minutos (`duracionDeLaCorridaMinutos`)
 * @returns {null | { motivo: string, minutosDeLaFranja?: number, minutosNecesarios?: number }}
 */
export function motivoDeCorridaSinQr(instante, franjaPico, { gastado, duracionDeLaCorrida }) {
  const enCurso = franjaPico ? franjaEnCurso(instante) : null;
  const esLaSembrada = enCurso !== null && enCurso.fecha === franjaPico.fecha && enCurso.hora === franjaPico.hora;
  if (!esLaSembrada) return { motivo: 'sin-clase-en-curso' };
  if (gastado) return { motivo: 'qr-de-hoy-gastado' };
  if (
    enCurso.minutosRestantes < MINUTOS_MINIMOS_DE_FRANJA ||
    !qrCabeEnLaFranja(enCurso.minutosRestantes, duracionDeLaCorrida)
  ) {
    return {
      motivo: 'clase-sin-tiempo',
      minutosDeLaFranja: Math.floor(enCurso.minutosRestantes),
      minutosNecesarios: Math.ceil(Math.max(MINUTOS_MINIMOS_DE_FRANJA, duracionDeLaCorrida + MARGEN_DEL_QR_MINUTOS)),
    };
  }
  return null;
}

/**
 * Casos límite de los escenarios que usan la caja: la medianoche y el fin de mes de Lima.
 * @returns {{ ok: true } | { ok: false, mensaje: string }}
 */
export function comprobarCajaYMes(instante) {
  if (minutosParaMedianoche(instante) < MINUTOS_MINIMOS_ANTES_DE_MEDIANOCHE) {
    return {
      ok: false,
      mensaje:
        'Faltan menos de 45 minutos para la medianoche de Lima: la caja abierta sería de otro día. Corre más temprano.',
    };
  }
  if (minutosParaFinDeMes(instante) < MINUTOS_MINIMOS_ANTES_DE_FIN_DE_MES) {
    return {
      ok: false,
      mensaje:
        'Faltan menos de 2 horas para el fin de mes de Lima: cambiaría la ventana de renovación. Corre otro día.',
    };
  }
  return { ok: true };
}
