import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { cierreEnTexto } from '../cierres/mensajes';

/** Lo que se dice ante cada error de las clases recuperables (criterios 5 a 8 de 018a). Textos en español y sin códigos. */

const detallesSchema = z.looseObject({
  motivo: z.string().optional(),
  noUsadas: z.number().optional(),
  desde: z.string().optional(),
  hasta: z.string().optional(),
  sesion: z
    .looseObject({ tipo: z.string().optional(), horaInicio: z.string().optional(), horaFin: z.string().optional() })
    .optional(),
});

function detallesDelError(error: unknown): z.infer<typeof detallesSchema> {
  if (!esErrorDeApi(error, 409)) return {};
  const detalles = detallesSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data : {};
}

/** El campo del diálogo al que pertenece un error de «Habilitar». */
export type CampoDeHabilitar = 'cantidad' | 'fechaLimite' | 'motivo';

/** El error de «Habilitar» que se muestra junto a un campo: `campo` dice cuál. Si es otro error, `null`. */
export function errorDeCampoDeHabilitar(error: unknown): { campo: CampoDeHabilitar; mensaje: string } | null {
  if (esErrorDeApi(error, 409, 'CANTIDAD_MAYOR_QUE_NO_USADAS')) {
    const { noUsadas } = detallesDelError(error);
    return {
      campo: 'cantidad',
      mensaje:
        noUsadas === undefined
          ? 'La cantidad es mayor que las clases que el alumno no usó el mes anterior.'
          : `Solo puedes habilitar hasta ${noUsadas} ${noUsadas === 1 ? 'clase' : 'clases'}: son las que el alumno no usó el mes anterior.`,
    };
  }
  if (esErrorDeApi(error, 409, 'FECHA_LIMITE_NO_PERMITIDA')) {
    const { desde, hasta } = detallesDelError(error);
    return {
      campo: 'fechaLimite',
      mensaje:
        desde !== undefined && hasta !== undefined
          ? `La fecha límite debe estar entre el ${formatearFechaCalendario(desde)} y el ${formatearFechaCalendario(hasta)}.`
          : 'La fecha límite debe ser desde hoy hasta el último día del mes siguiente.',
    };
  }
  return null;
}

/** Lo que se dice de «Habilitar» cuando no se pudo guardar (los errores de campo los muestra el diálogo aparte). */
export function mensajeDeHabilitar(error: unknown): string {
  const deCampo = errorDeCampoDeHabilitar(error);
  if (deCampo) return deCampo.mensaje;
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')) {
    return 'El alumno está inactivo: no se le pueden habilitar clases recuperables.';
  }
  if (esErrorDeApi(error, 409, 'SIN_CLASES_NO_USADAS')) {
    const { motivo } = detallesDelError(error);
    if (motivo === 'SIN_MATRICULA') {
      return 'El alumno no tuvo una mensualidad el mes anterior, así que no tiene clases por habilitar. Actualizamos la página.';
    }
    if (motivo === 'MES_NO_CERRADO') {
      return 'La mensualidad del mes anterior todavía no se cerró. Vuelve a intentarlo en unos minutos. Actualizamos la página.';
    }
    return 'El alumno usó todas las clases de su mensualidad del mes anterior, no hay clases por habilitar. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 409, 'YA_HABILITADAS')) {
    return 'Las clases no usadas del mes anterior ya están habilitadas. Si necesitas cambiarlas, anula la habilitación y crea otra. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) {
    return 'Este envío ya se había guardado con otros datos. Revisa la lista antes de volver a habilitar.';
  }
  if (esErrorDeApi(error, 404)) return 'El alumno ya no existe o no es de tu academia.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para habilitar clases recuperables.';
  return mensajeGeneral(error);
}

/** Un error de «Habilitar» al que no tiene sentido volver a pedir desde el mismo diálogo: lo que se veía ya no es lo que hay. */
export function esHabilitarSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 409, 'ALUMNO_INACTIVO') ||
    esErrorDeApi(error, 409, 'SIN_CLASES_NO_USADAS') ||
    esErrorDeApi(error, 409, 'YA_HABILITADAS')
  );
}

/** Lo que se dice de «Anular» cuando no se pudo anular. */
export function mensajeDeAnular(error: unknown): string {
  if (esErrorDeApi(error, 409, 'RECUPERABLES_CON_USO')) {
    return 'Esta habilitación ya tiene clases usadas o agendadas y no se puede anular. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 404)) return 'La habilitación ya no existe o no es de tu academia. Actualizamos la página.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para anular clases recuperables.';
  return mensajeGeneral(error);
}

/** Una anulación a la que no tiene sentido volver a pedir desde el mismo diálogo. */
export function esAnularSinSalida(error: unknown): boolean {
  return esErrorDeApi(error, 404) || esErrorDeApi(error, 403) || esErrorDeApi(error, 409, 'RECUPERABLES_CON_USO');
}

/** Lo que se dice cuando no se pudo cargar la sección de un alumno. */
export function mensajeDeLaSeccion(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos a este alumno. Puede que ya no esté en tu academia.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para ver las clases recuperables de este alumno.';
  return mensajeGeneral(error);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 018b · agenda de recuperación (criterios 25 y 26). Textos en español y sin códigos.
// ---------------------------------------------------------------------------------------------------------------------------------

/** El campo del diálogo al que pertenece un error de «Agendar». */
export type CampoDeAgendar = 'fecha' | 'claseId';

const SESION_EN_FRASE: Readonly<Record<string, string>> = {
  NORMAL: 'una clase de su mensualidad',
  RECUPERACION: 'una recuperación por un cierre',
  AGENDADA: 'otra recuperación agendada',
};

function motivoDelError(error: unknown): string | undefined {
  return detallesDelError(error).motivo;
}

/** El error de «Agendar» que se muestra junto a un campo: `campo` dice cuál. Si es otro error, `null`. */
export function errorDeCampoDeAgendar(error: unknown): { campo: CampoDeAgendar; mensaje: string } | null {
  if (esErrorDeApi(error, 409, 'RECUPERABLE_NO_DISPONIBLE') && motivoDelError(error) === 'FECHA_LIMITE') {
    return {
      campo: 'fecha',
      mensaje: 'La fecha es posterior a la fecha límite de estas clases recuperables. Elige una fecha anterior.',
    };
  }
  if (esErrorDeApi(error, 409, 'HORARIO_NO_PERMITIDO')) {
    const motivo = motivoDelError(error);
    if (motivo === 'DIA_DE_LA_SEMANA') {
      return { campo: 'fecha', mensaje: 'Esa fecha no es del día de la semana de la clase. Vuelve a elegir la fecha.' };
    }
    if (motivo === 'CLASE_INACTIVA') {
      return { campo: 'claseId', mensaje: 'Esa clase ya no está disponible. Elige otra.' };
    }
    return { campo: 'fecha', mensaje: 'Esa clase ya empezó o ya pasó. Elige otra fecha u otra clase.' };
  }
  if (esErrorDeApi(error, 409, 'NIVEL_DISTINTO')) {
    return { campo: 'claseId', mensaje: 'Esa clase no es del nivel del alumno. Elige otra.' };
  }
  if (esErrorDeApi(error, 409, 'HORARIO_CERRADO')) {
    const cierre = cierreEnTexto(error);
    return {
      campo: 'fecha',
      mensaje: `La piscina está cerrada en ese horario${cierre ? ` (${cierre})` : ''}. Elige otra fecha.`,
    };
  }
  if (esErrorDeApi(error, 409, 'ALUMNO_CON_SESION_A_ESA_HORA')) {
    const { sesion } = detallesDelError(error);
    const que = (sesion?.tipo ? SESION_EN_FRASE[sesion.tipo] : undefined) ?? 'otra clase';
    const horas = sesion?.horaInicio && sesion.horaFin ? `, de ${sesion.horaInicio} a ${sesion.horaFin}` : '';
    return {
      campo: 'fecha',
      mensaje: `El alumno ya tiene ${que} a esa hora ese día${horas}. Elige otra hora u otro día.`,
    };
  }
  if (esErrorDeApi(error, 409, 'SIN_CUPO')) {
    return { campo: 'claseId', mensaje: 'La hora de esa clase ya no tiene cupo ese día. Elige otra hora.' };
  }
  return null;
}

/** Lo que se dice de «Agendar» cuando no se pudo guardar (los errores de campo los muestra el diálogo aparte). */
export function mensajeDeAgendar(error: unknown): string {
  const deCampo = errorDeCampoDeAgendar(error);
  if (deCampo) return deCampo.mensaje;
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO')) {
    return 'El alumno está inactivo: no se le pueden agendar recuperaciones.';
  }
  if (esErrorDeApi(error, 409, 'RECUPERABLE_NO_DISPONIBLE')) {
    const motivo = motivoDelError(error);
    if (motivo === 'ANULADA') return 'Estas clases recuperables fueron anuladas. Actualizamos la página.';
    if (motivo === 'VENCIDA') return 'Estas clases recuperables ya vencieron. Actualizamos la página.';
    return 'El alumno ya no tiene clases recuperables disponibles: están usadas o agendadas. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) {
    return 'Este envío ya se había guardado con otros datos. Revisa la lista antes de volver a agendar.';
  }
  if (esErrorDeApi(error, 404)) {
    return 'Las clases recuperables o la clase elegida ya no existen o no son de tu academia. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para agendar recuperaciones.';
  return mensajeGeneral(error);
}

/** Un error de «Agendar» al que no tiene sentido volver a pedir desde el mismo diálogo: lo que se veía ya no es lo que hay. */
export function esAgendarSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 409, 'ALUMNO_INACTIVO') ||
    (esErrorDeApi(error, 409, 'RECUPERABLE_NO_DISPONIBLE') && motivoDelError(error) !== 'FECHA_LIMITE')
  );
}

/** Lo que se dice de «Cancelar» cuando no se pudo cancelar. */
export function mensajeDeCancelar(error: unknown): string {
  if (esErrorDeApi(error, 409, 'RECUPERACION_ASISTIDA')) {
    return 'El alumno ya asistió a esta recuperación y no se puede cancelar. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO')) {
    return 'La clase de esta recuperación ya empezó y no se puede cancelar. Actualizamos la página.';
  }
  if (esErrorDeApi(error, 404)) return 'La recuperación ya no existe o no es de tu academia. Actualizamos la página.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para cancelar recuperaciones.';
  return mensajeGeneral(error);
}

/** Una cancelación a la que no tiene sentido volver a pedir desde el mismo diálogo. */
export function esCancelarSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 409, 'RECUPERACION_ASISTIDA') ||
    esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO')
  );
}
