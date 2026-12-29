import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario, formatearMes } from '../../lib/fechas';
import { diaYMesCorto, recuperacionEnTexto } from './etiquetas';

/** Lo que se dice ante cada error de los días de cierre (criterios 7 a 12 de 017a). Textos en español y sin códigos. */

const detallesSchema = z.looseObject({
  motivo: z.string().optional(),
  /** Las recuperaciones con las que se cruza un `RECUPERACION_EN_EL_CIERRE` (017b). */
  recuperaciones: z.array(z.looseObject({ fecha: z.string(), horaInicio: z.string(), horaFin: z.string() })).optional(),
  /** El choque de un `ENTRENADOR_OCUPADO` (017b). */
  choque: z
    .looseObject({
      tipo: z.enum(['CLASE', 'CLASE_PARTICULAR', 'RECUPERACION']),
      fecha: z.string(),
      horaInicio: z.string(),
      horaFin: z.string(),
    })
    .optional(),
  /** Los alumnos de un `ALUMNOS_CON_CLASE_ESE_DIA` (017b). */
  alumnos: z.array(z.looseObject({ nombres: z.string(), apellidos: z.string() })).optional(),
  cierre: z
    .looseObject({
      fecha: z.string(),
      todoElDia: z.boolean(),
      horaInicio: z.string().nullable(),
      horaFin: z.string().nullable(),
    })
    .optional(),
});

function detallesDeCierre(error: unknown): z.infer<typeof detallesSchema> {
  if (!esErrorDeApi(error, 409)) return {};
  const detalles = detallesSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data : {};
}

/** El cierre con el que se cruza un `CIERRE_SUPERPUESTO` o que cierra un `HORARIO_CERRADO`, dicho en una frase: «el del 15/12/2026, de 10:00 a 12:00». */
export function cierreEnTexto(error: unknown): string | null {
  const { cierre } = detallesDeCierre(error);
  if (!cierre) return null;
  const horas =
    cierre.todoElDia || cierre.horaInicio === null || cierre.horaFin === null
      ? 'todo el día'
      : `de ${cierre.horaInicio} a ${cierre.horaFin}`;
  return `el del ${formatearFechaCalendario(cierre.fecha)}, ${horas}`;
}

/** El error de «Registrar cierre» que se muestra junto a un campo: `campo` dice cuál. Si es otro error, `null`. */
export function errorDeCampoDelCierre(error: unknown): { campo: 'fecha'; mensaje: string } | null {
  if (esErrorDeApi(error, 409, 'CIERRE_NO_PERMITIDO')) {
    return {
      campo: 'fecha',
      mensaje:
        detallesDeCierre(error).motivo === 'DEMASIADO_LEJOS'
          ? 'El cierre no puede registrarse con más de 366 días de anticipación.'
          : 'El cierre debe empezar después de este momento. Elige una fecha u hora posterior.',
    };
  }
  if (esErrorDeApi(error, 409, 'CIERRE_SUPERPUESTO')) {
    const otro = cierreEnTexto(error);
    return {
      campo: 'fecha',
      mensaje: `Ya hay un cierre vigente que se cruza con ese horario${otro ? ` (${otro})` : ''}. Anúlalo o elige otro horario.`,
    };
  }
  if (esErrorDeApi(error, 409, 'RECUPERACION_EN_EL_CIERRE')) {
    const cruzadas = (detallesDeCierre(error).recuperaciones ?? []).map(recuperacionEnTexto);
    return {
      campo: 'fecha',
      mensaje: `El cierre se cruza con una recuperación ya asignada${cruzadas.length > 0 ? ` (${cruzadas.join('; ')})` : ''}. Cámbiala desde el cierre de esa clase o elige otro horario.`,
    };
  }
  return null;
}

/** Lo que se dice de «Registrar cierre» cuando no se pudo guardar (los errores de campo los muestra el formulario aparte). */
export function mensajeDeRegistroDeCierre(error: unknown): string {
  const deCampo = errorDeCampoDelCierre(error);
  if (deCampo) return deCampo.mensaje;
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) {
    return 'Este cierre ya se había guardado con otros datos. Revisa la lista antes de volver a guardarlo.';
  }
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para registrar días de cierre.';
  return mensajeGeneral(error);
}

/** Lo que se dice de «Anular cierre» cuando no se pudo anular. */
export function mensajeDeAnulacionDeCierre(error: unknown): string {
  if (esErrorDeApi(error, 409, 'CIERRE_YA_EMPEZO')) {
    return 'El cierre ya empezó y no se puede anular. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO')) {
    return 'Una recuperación de este cierre ya empezó y el cierre no se puede anular. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 404)) return 'El cierre ya no existe o no es de tu academia.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para anular días de cierre.';
  return mensajeGeneral(error);
}

/** Una anulación a la que no tiene sentido volver a pedir desde el mismo diálogo: lo que se veía ya no es lo que hay. */
export function esAnulacionSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 409, 'CIERRE_YA_EMPEZO') ||
    esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO')
  );
}

/** Lo que se dice junto a un campo de «Asignar recuperación» o «Cambiar recuperación». */
export type CampoDeLaRecuperacion = 'fecha' | 'horaInicio' | 'motivo';

/** Lo que necesita el mensaje para nombrar el mes del cierre y el día de la clase. */
export interface ContextoDeLaRecuperacion {
  /** La fecha del cierre `AAAA-MM-DD`: la recuperación debe ser de su mismo mes. */
  fechaDelCierre: string;
  /** El nombre del día de la clase («Lunes»): la recuperación no puede caer en ese día. */
  diaDeLaClase: string;
}

const CHOQUE_EN_FRASE = {
  CLASE: 'una clase grupal',
  CLASE_PARTICULAR: 'una clase particular',
  RECUPERACION: 'otra recuperación',
} as const;

/** El error de «Guardar recuperación» que se muestra junto a un campo: `campo` dice cuál. Si es otro error, `null`. */
export function errorDeCampoDeLaRecuperacion(
  error: unknown,
  { fechaDelCierre, diaDeLaClase }: ContextoDeLaRecuperacion,
): { campo: CampoDeLaRecuperacion; mensaje: string } | null {
  if (esErrorDeApi(error, 409, 'MOTIVO_OBLIGATORIO')) {
    return { campo: 'motivo', mensaje: 'Escribe por qué cambias la recuperación (de 3 a 200 caracteres).' };
  }
  if (esErrorDeApi(error, 409, 'HORARIO_NO_PERMITIDO')) {
    const motivo = detallesDeCierre(error).motivo;
    if (motivo === 'DOMINGO') {
      return { campo: 'fecha', mensaje: 'No hay clases en domingo: elige un día de lunes a sábado.' };
    }
    if (motivo === 'OTRO_MES') {
      return {
        campo: 'fecha',
        mensaje: `La recuperación debe ser en el mismo mes que la clase cerrada (${formatearMes(fechaDelCierre.slice(0, 7))}).`,
      };
    }
    if (motivo === 'DIA_DE_LA_CLASE') {
      return {
        campo: 'fecha',
        mensaje: `La clase ya se dicta los ${diaDeLaClase.toLowerCase()}: la recuperación debe ser otro día de la semana.`,
      };
    }
    return {
      campo: 'fecha',
      mensaje: 'La recuperación debe empezar después de este momento. Elige una fecha u hora posterior.',
    };
  }
  if (esErrorDeApi(error, 409, 'HORARIO_CERRADO')) {
    const cierre = cierreEnTexto(error);
    return {
      campo: 'horaInicio',
      mensaje: `La piscina está cerrada a esa hora${cierre ? ` (${cierre})` : ''}. Elige otra fecha u hora.`,
    };
  }
  // La recuperación ocupa cupo de la hora a la que se mueve (038b, criterio 30; P-1): solo cabe donde caben todos sus alumnos.
  if (esErrorDeApi(error, 409, 'SIN_CUPO')) {
    return {
      campo: 'horaInicio',
      mensaje: 'A esa hora no hay cupo ese día para todos los alumnos de la clase. Elige otra fecha u hora.',
    };
  }
  if (esErrorDeApi(error, 409, 'ENTRENADOR_OCUPADO')) {
    const { choque } = detallesDeCierre(error);
    return {
      campo: 'horaInicio',
      mensaje: choque
        ? `El entrenador ya tiene ${CHOQUE_EN_FRASE[choque.tipo]} el ${diaYMesCorto(choque.fecha)} de ${choque.horaInicio} a ${choque.horaFin}. Elige otra hora.`
        : 'El entrenador ya tiene otra clase a esa hora. Elige otra hora.',
    };
  }
  return null;
}

/** Los alumnos de un `ALUMNOS_CON_CLASE_ESE_DIA`, con sus nombres: se muestran en una lista. Si el error es otro, una lista vacía. */
export function alumnosConClaseEseDia(error: unknown): string[] {
  if (!esErrorDeApi(error, 409, 'ALUMNOS_CON_CLASE_ESE_DIA')) return [];
  return (detallesDeCierre(error).alumnos ?? []).map(({ nombres, apellidos }) => `${nombres} ${apellidos}`);
}

/** Lo que se dice de «Guardar recuperación» cuando no se pudo guardar (los errores de campo y la lista de alumnos los muestra el diálogo aparte). */
export function mensajeDeRecuperacion(error: unknown): string {
  if (esErrorDeApi(error, 409, 'CIERRE_ANULADO')) {
    return 'El cierre fue anulado: sus clases vuelven a ser normales y ya no se recuperan. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO')) {
    return 'La recuperación ya empezó y no se puede cambiar. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 409, 'ALUMNOS_CON_CLASE_ESE_DIA')) {
    return 'Algunos alumnos ya tienen una clase ese día; para no programar choques, elige otro día:';
  }
  if (esErrorDeApi(error, 404)) return 'La clase o el cierre ya no existe o no es de tu academia.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para asignar recuperaciones.';
  return mensajeGeneral(error);
}

/** Un error del que no tiene sentido volver a pedir desde el mismo diálogo: lo que se veía ya no es lo que hay. */
export function esRecuperacionSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 409, 'CIERRE_ANULADO') ||
    esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO')
  );
}
