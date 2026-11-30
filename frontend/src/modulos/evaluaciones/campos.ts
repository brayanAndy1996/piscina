import {
  type Evaluacion,
  ESTILOS,
  type GuardarEvaluacion,
  guardarEvaluacionSchema,
  nivelNatacionSchema,
  type NivelNatacion,
  tiempoDesdeTexto,
} from '@aquagestion/contratos';
import { tiempoParaEscribir } from './etiquetas';

/** Los campos del formulario de la evaluación (spec 013, criterio 27): todos son texto; un nivel vacío es «Sin evaluar». */
export interface CamposDeLaEvaluacion {
  crol: string;
  espalda: string;
  pecho: string;
  mariposa: string;
  resistencia: string;
  respiracion: string;
  tiempo25m: string;
  tiempo50m: string;
  observaciones: string;
}

export const CAMPOS_VACIOS: CamposDeLaEvaluacion = {
  crol: '',
  espalda: '',
  pecho: '',
  mariposa: '',
  resistencia: '',
  respiracion: '',
  tiempo25m: '',
  tiempo50m: '',
  observaciones: '',
};

/**
 * Un texto de una sola línea: cada carácter de control (saltos de línea, tabuladores, U+0085…) o separador de línea o de párrafo (U+2028 y U+2029), con los
 * espacios que lo rodean, se vuelve un espacio, y se recorta. El contrato (`textoVisibleSchema`) pide los textos en una línea y rechaza esos caracteres; así
 * quien pulsa Enter en un motivo o en las observaciones no ve un error técnico. Se usa en las observaciones y en los motivos.
 */
export function aUnaLinea(texto: string): string {
  return texto.replace(/\s*[\p{Cc}\u2028\u2029]+\s*/gu, ' ').trim();
}

const nivelParaElCampo = (nivel: NivelNatacion | null) => nivel ?? '';

/** Los campos del formulario a partir de la evaluación guardada del mes (o vacíos si todavía no hay). */
export function camposDesdeEvaluacion(evaluacion: Evaluacion | null): CamposDeLaEvaluacion {
  if (evaluacion === null) return CAMPOS_VACIOS;
  return {
    crol: nivelParaElCampo(evaluacion.crol),
    espalda: nivelParaElCampo(evaluacion.espalda),
    pecho: nivelParaElCampo(evaluacion.pecho),
    mariposa: nivelParaElCampo(evaluacion.mariposa),
    resistencia: nivelParaElCampo(evaluacion.resistencia),
    respiracion: nivelParaElCampo(evaluacion.respiracion),
    tiempo25m: evaluacion.tiempo25m === null ? '' : tiempoParaEscribir(evaluacion.tiempo25m),
    tiempo50m: evaluacion.tiempo50m === null ? '' : tiempoParaEscribir(evaluacion.tiempo50m),
    observaciones: evaluacion.observaciones ?? '',
  };
}

export type CampoConError = keyof CamposDeLaEvaluacion | 'evaluacion';

export interface ErrorDeCampo {
  campo: CampoConError;
  mensaje: string;
}

export type ResultadoDeArmar = { ok: true; datos: GuardarEvaluacion } | { ok: false; errores: ErrorDeCampo[] };

export const MENSAJE_TIEMPO_ILEGIBLE = 'Escribe el tiempo como segundos y centésimas (18,45) o con minutos (1:05,30).';

const CAMPOS_CON_ERROR: readonly string[] = [...Object.keys(CAMPOS_VACIOS), 'evaluacion'];

function nivelDelCampo(texto: string): NivelNatacion | null {
  const nivel = nivelNatacionSchema.safeParse(texto);
  return nivel.success ? nivel.data : null;
}

/**
 * Arma lo que se envía a partir de los campos de texto y valida con el esquema compartido (`guardarEvaluacionSchema`). Los tiempos se separan en
 * minutos, segundos y centésimas con la función de contratos (nunca `parseFloat`). Las observaciones pasan por `aUnaLinea`:
 * el contrato las pide en una línea. Los errores salen por campo, con el mensaje del esquema.
 */
export function armarEvaluacion(campos: CamposDeLaEvaluacion, mes: string): ResultadoDeArmar {
  const errores: ErrorDeCampo[] = [];
  const tiempo = (campo: 'tiempo25m' | 'tiempo50m'): number | null => {
    const texto = campos[campo].trim();
    if (texto === '') return null;
    const centesimas = tiempoDesdeTexto(texto);
    if (centesimas === null) errores.push({ campo, mensaje: MENSAJE_TIEMPO_ILEGIBLE });
    return centesimas;
  };
  const tiempo25m = tiempo('tiempo25m');
  const tiempo50m = tiempo('tiempo50m');
  if (errores.length > 0) return { ok: false, errores };

  const observaciones = aUnaLinea(campos.observaciones);
  const validado = guardarEvaluacionSchema.safeParse({
    mes,
    crol: nivelDelCampo(campos.crol),
    espalda: nivelDelCampo(campos.espalda),
    pecho: nivelDelCampo(campos.pecho),
    mariposa: nivelDelCampo(campos.mariposa),
    resistencia: nivelDelCampo(campos.resistencia),
    respiracion: nivelDelCampo(campos.respiracion),
    tiempo25m,
    tiempo50m,
    observaciones: observaciones === '' ? null : observaciones,
  });
  if (validado.success) return { ok: true, datos: validado.data };
  for (const problema of validado.error.issues) {
    const campo = String(problema.path[0] ?? 'evaluacion');
    // El mes no es un campo del formulario: si falla, es un problema de la lectura y se dice como el error general.
    errores.push({
      campo: CAMPOS_CON_ERROR.includes(campo) ? (campo as CampoConError) : 'evaluacion',
      mensaje: problema.message,
    });
  }
  return { ok: false, errores };
}

/** Los campos de nivel, en el orden en que se muestran: los cuatro estilos, resistencia y respiración. */
export const CAMPOS_DE_NIVEL = [...ESTILOS, 'resistencia', 'respiracion'] as const;
