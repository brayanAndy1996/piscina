import {
  actualizarClaseParticularSchema,
  type ActualizarClaseParticular,
  type ClaseParticular,
  crearClaseParticularSchema,
  type CrearClaseParticular,
  DURACION_MAXIMA,
  DURACION_MINIMA,
  DURACION_POR_OMISION,
  esHorarioDeClaseParticularPermitido,
  horaFinDeClaseParticular,
  PASO_EN_MINUTOS,
  reprogramarClaseParticularSchema,
  type ReprogramarClaseParticular,
} from '@aquagestion/contratos';
import type { ZodError } from 'zod';

/**
 * Los campos del formulario de una clase particular (criterios 8, 11 y 13 de 016) y su validación con los esquemas compartidos. Todo es
 * texto, como lo escribe la persona; la hora y la duración permitidas salen de los contratos. Aquí no se decide nada del negocio: el horario
 * pasado, el choque del entrenador y la persona válida los decide la API.
 */

export interface CamposClase {
  alumnoId: string;
  entrenadorId: string;
  fecha: string;
  horaInicio: string;
  duracionMinutos: string;
  precio: string;
}

export type CampoClase = keyof CamposClase;
export type ErroresClase = Partial<Record<CampoClase, string>>;

export const CAMPOS_CLASE: readonly CampoClase[] = [
  'alumnoId',
  'entrenadorId',
  'fecha',
  'horaInicio',
  'duracionMinutos',
  'precio',
];

export function esCampoClase(campo: string): campo is CampoClase {
  return (CAMPOS_CLASE as readonly string[]).includes(campo);
}

/** Las horas de inicio que se ofrecen: de 06:00 a 20:30, en pasos de 15 minutos (DR-4). Salen de los contratos: las que admiten la duración más corta. */
export const HORAS_DE_INICIO: readonly string[] = Array.from({ length: (24 * 60) / PASO_EN_MINUTOS }, (_, i) => {
  const minutos = i * PASO_EN_MINUTOS;
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}).filter((hora) => esHorarioDeClaseParticularPermitido(hora, DURACION_MINIMA));

/** Las duraciones que se ofrecen: de 30 a 120 minutos, en pasos de 15. */
export const DURACIONES: readonly number[] = Array.from(
  { length: (DURACION_MAXIMA - DURACION_MINIMA) / PASO_EN_MINUTOS + 1 },
  (_, i) => DURACION_MINIMA + i * PASO_EN_MINUTOS,
);

export const CAMPOS_VACIOS: CamposClase = {
  alumnoId: '',
  entrenadorId: '',
  fecha: '',
  horaInicio: '',
  duracionMinutos: String(DURACION_POR_OMISION),
  precio: '',
};

/** Los campos con los que se abre el formulario de una clase que se edita. El precio llega como `"50.00"` y se escribe `"50"` (DR-3). */
export function aCamposClase(clase: ClaseParticular | null): CamposClase {
  if (!clase) return CAMPOS_VACIOS;
  return {
    alumnoId: clase.alumno.id,
    entrenadorId: clase.entrenador.id,
    fecha: clase.fecha,
    horaInicio: clase.horaInicio,
    duracionMinutos: String(clase.duracionMinutos),
    precio: clase.precio.replace(/\.00$/, ''),
  };
}

const FALTA: Readonly<Record<CampoClase, string>> = {
  alumnoId: 'Busca y elige a la persona de la clase.',
  entrenadorId: 'Elige un entrenador.',
  fecha: 'Elige la fecha de la clase.',
  horaInicio: 'Elige la hora de inicio.',
  duracionMinutos: 'Elige la duración.',
  precio: 'Escribe el precio en soles enteros, por ejemplo 50.',
};

/** Los campos obligatorios que están vacíos. */
function faltantes(campos: CamposClase, solo: readonly CampoClase[]): ErroresClase {
  const errores: ErroresClase = {};
  for (const campo of solo) {
    if (campos[campo].trim() === '') errores[campo] = FALTA[campo];
  }
  return errores;
}

function erroresDelEsquema(error: ZodError): ErroresClase {
  const errores: ErroresClase = {};
  for (const problema of error.issues) {
    const campo = problema.path[0];
    if (typeof campo === 'string' && esCampoClase(campo) && !errores[campo]) errores[campo] = problema.message;
  }
  return errores;
}

/** La duración como número, o `NaN` si el texto no lo es (el esquema lo rechaza con su mensaje). */
function duracionDe(campos: CamposClase): number {
  return campos.duracionMinutos.trim() === '' ? Number.NaN : Number(campos.duracionMinutos);
}

/** Si la hora y la duración juntas pasan de las 21:00 (RN-09), el error va en la duración. */
function errorDeFinDeLaClase(campos: CamposClase): ErroresClase {
  const duracion = duracionDe(campos);
  if (campos.horaInicio === '' || Number.isNaN(duracion)) return {};
  if (esHorarioDeClaseParticularPermitido(campos.horaInicio, duracion)) return {};
  return { duracionMinutos: 'La clase debe terminar a las 21:00 como tarde.' };
}

export type Validacion<T, E = ErroresClase> = { correcto: true; datos: T } | { correcto: false; errores: E };

/** El alta (criterio 8): todo es obligatorio. `claveIdempotencia` la pone quien llama. */
export function validarClaseNueva(
  campos: CamposClase,
  claveIdempotencia: string,
  autorizar: boolean,
): Validacion<CrearClaseParticular> {
  const vacios = faltantes(campos, CAMPOS_CLASE);
  if (Object.keys(vacios).length > 0) return { correcto: false, errores: vacios };
  const resultado = crearClaseParticularSchema.safeParse({
    claveIdempotencia,
    alumnoId: campos.alumnoId,
    entrenadorId: campos.entrenadorId,
    fecha: campos.fecha,
    horaInicio: campos.horaInicio,
    duracionMinutos: duracionDe(campos),
    precio: campos.precio.trim(),
    autorizar,
  });
  if (!resultado.success) return { correcto: false, errores: erroresDelEsquema(resultado.error) };
  return { correcto: true, datos: resultado.data };
}

/** Lo que cambió respecto a la clase que se edita (criterio 11): solo viajan los campos distintos. */
export function cambiosDeClase(campos: CamposClase, base: ClaseParticular): Partial<CamposClase> {
  const original = aCamposClase(base);
  const cambios: Partial<CamposClase> = {};
  for (const campo of CAMPOS_CLASE) {
    const valor = campo === 'precio' ? campos[campo].trim() : campos[campo];
    if (valor !== original[campo]) cambios[campo] = valor;
  }
  return cambios;
}

/** La edición (criterio 11): valida el resultado completo y arma el cuerpo solo con lo que cambió. */
export function validarCambiosDeClase(
  campos: CamposClase,
  base: ClaseParticular,
): Validacion<ActualizarClaseParticular> {
  const vacios = faltantes(campos, CAMPOS_CLASE);
  if (Object.keys(vacios).length > 0) return { correcto: false, errores: vacios };
  const cambios = cambiosDeClase(campos, base);
  const cuerpo: Record<string, unknown> = { ...cambios };
  if (cambios.duracionMinutos !== undefined) cuerpo['duracionMinutos'] = duracionDe(campos);
  const resultado = actualizarClaseParticularSchema.safeParse(cuerpo);
  const errores = { ...errorDeFinDeLaClase(campos), ...(resultado.success ? {} : erroresDelEsquema(resultado.error)) };
  if (!resultado.success || Object.keys(errores).length > 0) return { correcto: false, errores };
  return { correcto: true, datos: resultado.data };
}

/** Los campos con los que se abre «Reprogramar»: el horario y el entrenador actuales, y el motivo vacío. */
export interface CamposReprogramacion {
  entrenadorId: string;
  fecha: string;
  horaInicio: string;
  duracionMinutos: string;
  motivo: string;
}

export function aCamposReprogramacion(clase: ClaseParticular): CamposReprogramacion {
  return {
    entrenadorId: clase.entrenador.id,
    fecha: clase.fecha,
    horaInicio: clase.horaInicio,
    duracionMinutos: String(clase.duracionMinutos),
    motivo: '',
  };
}

export type ErroresReprogramacion = Partial<Record<keyof CamposReprogramacion, string>>;

/** La reprogramación (criterio 13): todos los campos y el motivo. */
export function validarReprogramacion(
  campos: CamposReprogramacion,
): Validacion<ReprogramarClaseParticular, ErroresReprogramacion> {
  const errores: ErroresReprogramacion = {};
  if (campos.fecha === '') errores.fecha = FALTA.fecha;
  if (campos.horaInicio === '') errores.horaInicio = FALTA.horaInicio;
  if (campos.entrenadorId === '') errores.entrenadorId = FALTA.entrenadorId;
  if (Object.keys(errores).length > 0) return { correcto: false, errores };
  const resultado = reprogramarClaseParticularSchema.safeParse({
    fecha: campos.fecha,
    horaInicio: campos.horaInicio,
    duracionMinutos: Number(campos.duracionMinutos),
    entrenadorId: campos.entrenadorId,
    motivo: campos.motivo,
  });
  if (!resultado.success) {
    for (const problema of resultado.error.issues) {
      const campo = problema.path[0];
      if (typeof campo === 'string' && campo in campos && !errores[campo as keyof CamposReprogramacion]) {
        errores[campo as keyof CamposReprogramacion] = problema.message;
      }
    }
    return { correcto: false, errores };
  }
  return { correcto: true, datos: resultado.data };
}

/** «Termina a las 11:00», o `null` si todavía no hay hora o duración válidas. */
export function horaDeTermino(horaInicio: string, duracionMinutos: string): string | null {
  const duracion = Number(duracionMinutos);
  if (horaInicio === '' || duracionMinutos === '' || !Number.isInteger(duracion)) return null;
  try {
    return horaFinDeClaseParticular(horaInicio, duracion);
  } catch {
    return null;
  }
}
