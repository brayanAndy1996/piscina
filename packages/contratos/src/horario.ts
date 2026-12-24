import { z } from 'zod';

/**
 * Niveles, días, bloques y fechas de la academia (spec 004). Los comparten los planes, las clases y las historias siguientes
 * (inscripción, asistencia, evaluaciones). Los días van de 1 (lunes) a 7 (domingo), como en ISO 8601, pero solo hay clases de lunes a sábado; los bloques son horas
 * locales de Lima de 1 hora, de 06:00 a 21:00 (RN-09, D-43 punto 9 y P3).
 */

/** Niveles de natación en el orden en que se muestran y se ordenan (D-15). */
export const NIVELES = ['BASICO', 'INTERMEDIO', 'AVANZADO'] as const;
export type NivelNatacion = (typeof NIVELES)[number];
export const nivelNatacionSchema = z.enum(NIVELES);

/** Nombre de cada nivel para mostrarlo en pantalla. */
export const NOMBRE_NIVEL: Readonly<Record<NivelNatacion, string>> = {
  BASICO: 'Básico',
  INTERMEDIO: 'Intermedio',
  AVANZADO: 'Avanzado',
};

/** Un día del calendario: de 1 (lunes) a 7 (domingo). */
export type DiaSemana = 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** Los días en que hay clases, de 1 (lunes) a 6 (sábado): los de planes, clases, horarios y lotes (P3). */
export const DIAS_SEMANA = [1, 2, 3, 4, 5, 6] as const satisfies readonly DiaSemana[];
export const NOMBRE_DIA: Readonly<Record<DiaSemana, string>> = {
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};

function esDiaSemana(valor: number): valor is DiaSemana {
  return (DIAS_SEMANA as readonly number[]).includes(valor);
}

function esDiaDelCalendario(valor: number): valor is DiaSemana {
  return valor >= 1 && valor <= 7;
}

/** Un día de clase: entero de 1 (lunes) a 6 (sábado). Estricto: un texto con dígitos, un decimal o `null` no se convierten. */
export const diaSemanaSchema = z
  .number('El día debe ser un número entero de 1 a 6.')
  .int('El día debe ser un número entero de 1 a 6.')
  .min(1, 'El día debe ser de 1 (lunes) a 6 (sábado).')
  .max(6, 'El día debe ser de 1 (lunes) a 6 (sábado).')
  // Solo estrecha el tipo a `DiaSemana`: no agrega mensajes, porque corre únicamente si lo anterior no encontró errores.
  .refine(esDiaSemana, { when: (carga) => carga.issues === undefined || carga.issues.length === 0 });

/** Un día del calendario (1 a 7): el de «hoy» (`diaSemanaHoy`) y el que muestra el carnet. */
export const diaDelCalendarioSchema = z
  .number('El día debe ser un número entero de 1 a 7.')
  .int('El día debe ser un número entero de 1 a 7.')
  .min(1, 'El día debe ser de 1 (lunes) a 7 (domingo).')
  .max(7, 'El día debe ser de 1 (lunes) a 7 (domingo).')
  .refine(esDiaDelCalendario, { when: (carga) => carga.issues === undefined || carga.issues.length === 0 });

/** Horas de inicio de los bloques de 1 hora (RN-09), en el formato `HH:MM` de la API. */
export const BLOQUES = [
  '06:00',
  '07:00',
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
  '19:00',
  '20:00',
] as const;
export type Bloque = (typeof BLOQUES)[number];

/**
 * Un bloque de 1 hora por su hora de inicio: `"06:00"` a `"20:00"`, exactamente en ese formato (`"8:00"`, `"08:30"`,
 * `"08:00:00"` y `"21:00"` no valen).
 */
export const horaBloqueSchema = z.enum(BLOQUES, 'La hora debe ser un bloque de 1 hora, de 06:00 a 20:00.');

/** Un día y una hora de un horario (038b): el día de 1 (lunes) a 6 (sábado) y la hora de inicio del bloque. Estricto: el nivel y la clase no se envían. */
export const diaYHoraSchema = z.strictObject({ diaSemana: diaSemanaSchema, horaInicio: horaBloqueSchema });
export type DiaYHora = z.infer<typeof diaYHoraSchema>;

/**
 * El horario que se elige al inscribir, renovar, cambiar de horario o de nivel (038b, criterio 23): de 1 a 6 días y horas, uno por día. Reemplaza a `claseIds`.
 * Los errores de la lista (vacía, de más o con un día repetido) salen en el campo de la lista (por ejemplo `inscripcion.horario`).
 */
export const horarioElegidoSchema = z
  .array(diaYHoraSchema, 'Elige tus días y tu hora.')
  .min(1, 'Elige al menos un día y una hora.')
  .max(6, 'Elige como mucho 6 días.')
  .refine((horario) => new Set(horario.map((fila) => fila.diaSemana)).size === horario.length, {
    message: 'No repitas un día.',
  });
export type HorarioElegido = z.infer<typeof horarioElegidoSchema>;

/** Hora en que termina el bloque: una hora después de su inicio (`"20:00"` termina a las `"21:00"`). */
export function horaFinDe(bloque: Bloque): string {
  const hora = Number(bloque.slice(0, 2)) + 1;
  return `${String(hora).padStart(2, '0')}:00`;
}

const PATRON_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Años bisiestos del calendario gregoriano. Fuente única: la usan los contratos y el cálculo del cobro del backend. */
export function esBisiesto(anio: number): boolean {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

/** `true` si el texto es una fecha real `AAAA-MM-DD` (por ejemplo, `2026-02-30` no lo es). Sin zona horaria. */
export function esFechaReal(texto: string): boolean {
  const partes = PATRON_FECHA.exec(texto);
  if (!partes) return false;
  const anio = Number(partes[1]);
  const mes = Number(partes[2]);
  const dia = Number(partes[3]);
  // PostgreSQL no tiene año 0; y `setUTCFullYear` con las tres partes no desplaza los años 0 a 99 como lo hace `Date.UTC`.
  if (anio < 1) return false;
  const fecha = new Date(0);
  fecha.setUTCFullYear(anio, mes - 1, dia);
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}

/** Una fecha de calendario `AAAA-MM-DD` real, sin hora ni zona. */
export const fechaSchema = z
  .string('La fecha debe ser un texto AAAA-MM-DD.')
  .regex(PATRON_FECHA, 'La fecha debe tener el formato AAAA-MM-DD.')
  .refine(esFechaReal, { message: 'La fecha no existe en el calendario.' });
