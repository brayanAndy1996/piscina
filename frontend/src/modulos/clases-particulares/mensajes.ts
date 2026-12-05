import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import { formatearSoles } from '../../lib/dinero';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { cierreEnTexto } from '../cierres/mensajes';
import { esCambioDeMonto, esErrorDeCampoDelComprobante, totalDeLaRenovacion } from '../mensualidades/mensajes';
import { detallesDeError, esErrorDeCajaAlCobrar } from '../solicitudes/mensajes';

/** Lo que se dice ante cada error de las clases particulares (criterios 8 a 14 y 17 a 21 de 016). Textos en español y sin códigos. */

const detallesSchema = z.looseObject({
  motivo: z.string().optional(),
  choque: z
    .looseObject({
      tipo: z.enum(['CLASE', 'CLASE_PARTICULAR', 'RECUPERACION']),
      fecha: z.string(),
      horaInicio: z.string(),
      horaFin: z.string(),
    })
    .optional(),
});

function detallesDeGestion(error: unknown): z.infer<typeof detallesSchema> {
  if (!esErrorDeApi(error, 409)) return {};
  const detalles = detallesSchema.safeParse(error.detalles);
  return detalles.success ? detalles.data : {};
}

/** Lo que se dice del choque de un `ENTRENADOR_OCUPADO` (criterio 10): la otra clase del entrenador, con su día y su hora. */
export function mensajeDeEntrenadorOcupado(error: unknown): string {
  const { choque } = detallesDeGestion(error);
  if (!choque) return 'El entrenador ya tiene otra clase en ese horario.';
  const otra =
    choque.tipo === 'CLASE'
      ? 'una clase grupal'
      : choque.tipo === 'RECUPERACION'
        ? 'una recuperación'
        : 'otra clase particular';
  return `El entrenador ya tiene ${otra} el ${formatearFechaCalendario(choque.fecha)} de ${choque.horaInicio} a ${choque.horaFin}.`;
}

export function mensajeDeHorarioNoPermitido(error: unknown): string {
  return detallesDeGestion(error).motivo === 'DEMASIADO_LEJOS'
    ? 'La clase no puede programarse con más de 366 días de anticipación.'
    : 'La clase debe empezar después de este momento.';
}

/** Lo que se dice de un `HORARIO_CERRADO` (017a, criterio 17): la piscina está cerrada a esa hora; se dice cuál es el cierre si la API lo trae. */
export function mensajeDeHorarioCerrado(error: unknown): string {
  const cierre = cierreEnTexto(error);
  return `La piscina está cerrada en ese horario${cierre ? ` (${cierre})` : ''}. Elige otra fecha u hora.`;
}

export const MENSAJE_PERSONA_NO_VALIDA =
  'Elige a un alumno o cliente registrado en la academia y que no esté dado de baja.';
export const MENSAJE_ENTRENADOR_NO_VALIDO = 'Elige un entrenador activo de tu academia.';

/** Los errores de la gestión que se muestran junto a un campo: `campo` dice cuál. Si es otro error, `null`. */
export function errorDeCampoDeGestion(
  error: unknown,
): { campo: 'alumnoId' | 'entrenadorId' | 'fecha'; mensaje: string } | null {
  if (esErrorDeApi(error, 409, 'PERSONA_NO_VALIDA')) return { campo: 'alumnoId', mensaje: MENSAJE_PERSONA_NO_VALIDA };
  if (esErrorDeApi(error, 409, 'ENTRENADOR_NO_VALIDO')) {
    return { campo: 'entrenadorId', mensaje: MENSAJE_ENTRENADOR_NO_VALIDO };
  }
  if (esErrorDeApi(error, 409, 'ENTRENADOR_OCUPADO')) {
    return { campo: 'entrenadorId', mensaje: mensajeDeEntrenadorOcupado(error) };
  }
  if (esErrorDeApi(error, 409, 'HORARIO_NO_PERMITIDO')) {
    return { campo: 'fecha', mensaje: mensajeDeHorarioNoPermitido(error) };
  }
  if (esErrorDeApi(error, 409, 'HORARIO_CERRADO')) {
    return { campo: 'fecha', mensaje: mensajeDeHorarioCerrado(error) };
  }
  return null;
}

/** Lo que se dice de una acción de la gestión que no se pudo hacer (los errores de campo los muestra el formulario aparte). */
export function mensajeDeGestion(error: unknown): string {
  const deCampo = errorDeCampoDeGestion(error);
  if (deCampo) return deCampo.mensaje;
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_NO_EDITABLE')) {
    return 'La clase ya no se puede editar: solo se edita mientras está creada. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_NO_AUTORIZABLE')) {
    return 'La clase ya no se puede autorizar: se canceló. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_NO_REPROGRAMABLE')) {
    return 'La clase ya no se puede reprogramar: solo se reprograma una clase autorizada o pagada. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_NO_CANCELABLE')) {
    return 'Una clase pagada o realizada no se cancela. Si no se da, se reprograma. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'PAGO_EN_VERIFICACION')) {
    return 'Hay un comprobante en revisión. Recházalo en «Pagos por verificar» antes de cancelar la clase.';
  }
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) {
    return 'Esta clase ya se había guardado con otros datos. Revisa la lista antes de volver a guardarla.';
  }
  if (esErrorDeApi(error, 404)) return 'La clase ya no existe o no es de tu academia. Actualizamos la lista.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para gestionar las clases particulares.';
  return mensajeGeneral(error);
}

/** Una acción a la que no tiene sentido volver a pedir desde el mismo diálogo: lo que se veía ya no es lo que hay. */
export function esGestionSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    [
      'CLASE_PARTICULAR_NO_EDITABLE',
      'CLASE_PARTICULAR_NO_AUTORIZABLE',
      'CLASE_PARTICULAR_NO_REPROGRAMABLE',
      'CLASE_PARTICULAR_NO_CANCELABLE',
      'PAGO_EN_VERIFICACION',
    ].some((codigo) => esErrorDeApi(error, 409, codigo))
  );
}

/** El total nuevo de un `MONTO_CAMBIO` o `MONTO_DISTINTO` (criterios 20 y 21), o `null` si el error es otro. */
export const totalDelCobroDeClase = totalDeLaRenovacion;

export { esCambioDeMonto, esErrorDeCampoDelComprobante, esErrorDeCajaAlCobrar as esErrorDeCajaAlCobrarClase };

/** Lo que se dice de un cobro de clase que no se pudo hacer (criterios 19 a 21). */
export function mensajeDeCobroDeClase(error: unknown): string {
  if (esErrorDeApi(error, 409, 'SIN_CAJA_ABIERTA')) return 'Abre la caja antes de cobrar.';
  if (esErrorDeApi(error, 409, 'CAJA_DE_OTRO_DIA')) {
    const { fecha } = detallesDeError(error);
    return fecha
      ? `La caja abierta es del ${formatearFechaCalendario(fecha)}. Ciérrala y abre la de hoy antes de cobrar.`
      : 'La caja abierta es de otro día. Ciérrala y abre la de hoy antes de cobrar.';
  }
  if (esCambioDeMonto(error)) {
    const total = totalDelCobroDeClase(error);
    return total
      ? `El precio cambió desde que lo viste: ahora es ${formatearSoles(total)}. Revísalo y vuelve a confirmar.`
      : 'El precio cambió desde que lo viste. Revísalo y vuelve a confirmar.';
  }
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_YA_PAGADA'))
    return 'Esta clase ya está pagada. Actualizamos la lista.';
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_NO_COBRABLE')) {
    return 'Esta clase no está autorizada: se canceló o el administrador aún no la autoriza. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'PAGO_EN_VERIFICACION')) {
    return 'Hay un comprobante en revisión: apruébalo o recházalo en «Pagos por verificar» antes de cobrar. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) {
    return 'Ese cobro ya se había registrado con otros datos. Actualizamos la lista: revisa cómo quedó.';
  }
  if (esErrorDeApi(error, 409, 'NUMERO_OPERACION_YA_USADO')) {
    return 'Ese número de operación ya se registró. Revisa el número del comprobante.';
  }
  if (esErrorDeApi(error, 409, 'FECHA_OPERACION_NO_VALIDA')) {
    return 'La fecha de la operación no puede ser posterior a hoy ni anterior al día en que se creó la clase.';
  }
  if (esErrorDeApi(error, 400, 'IMAGEN_NO_VALIDA')) {
    return 'No pudimos usar esa imagen. Elige una foto o captura JPG o PNG del comprobante, de entre 100 y 8000 píxeles por lado.';
  }
  if (esErrorDeApi(error, 413)) return 'La imagen pesa más de 5 MB. Elige una más liviana.';
  if (esErrorDeApi(error, 404)) return 'La clase ya no existe o no es de tu academia. Actualizamos la lista.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para cobrar clases particulares.';
  return mensajeGeneral(error);
}

/** Un cobro al que no tiene sentido volver a pedir desde el mismo diálogo: la clase ya no es cobrable o no existe. */
export function esCobroDeClaseSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    ['CLASE_PARTICULAR_YA_PAGADA', 'CLASE_PARTICULAR_NO_COBRABLE', 'PAGO_EN_VERIFICACION', 'CLAVE_YA_USADA'].some(
      (codigo) => esErrorDeApi(error, 409, codigo),
    )
  );
}

// 016b: la sesión realizada (criterios 30 y 31). Los errores de la ventana los decide la API con su reloj; la web solo los dice.

const detallesDeEstadoSchema = z.looseObject({ estado: z.string().optional() });

/** Lo que se dice de una asistencia que no se pudo registrar (criterios 30 y 31). */
export function mensajeDeAsistenciaParticular(error: unknown): string {
  if (esErrorDeApi(error, 409, 'ASISTENCIA_YA_REGISTRADA')) {
    return 'La asistencia de esta clase ya está registrada. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_NO_PAGADA')) {
    return 'La clase todavía no está pagada: primero se cobra en «Por cobrar». Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'CLASE_PARTICULAR_NO_REGISTRABLE')) {
    const estado = detallesDeEstadoSchema.safeParse(error.detalles);
    return estado.success && estado.data.estado === 'CANCELADA'
      ? 'La clase se canceló: no se registra su asistencia. Actualizamos la lista.'
      : 'La clase todavía no está autorizada ni pagada: no se registra su asistencia. Actualizamos la lista.';
  }
  if (esErrorDeApi(error, 409, 'CLASE_NO_INICIADA')) {
    return 'La clase todavía no empieza. Podrás registrar su asistencia desde la hora de inicio.';
  }
  if (esErrorDeApi(error, 409, 'MOTIVO_OBLIGATORIO')) {
    return 'La clase ya terminó. Escribe la hora en que llegó la persona y el motivo del registro posterior.';
  }
  if (esErrorDeApi(error, 409, 'HORA_FUERA_DE_LA_CLASE')) {
    return 'La hora de llegada tiene que estar dentro del horario de la clase.';
  }
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) {
    return 'Este registro ya se había hecho con otros datos. Actualizamos la lista: revisa cómo quedó.';
  }
  if (esErrorDeApi(error, 404)) return 'La clase ya no existe o no es de tu academia. Actualizamos la lista.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para registrar la asistencia de las clases particulares.';
  return mensajeGeneral(error);
}

/** Un registro al que no tiene sentido volver a pedir desde el mismo diálogo: la clase ya no se puede registrar o no existe. */
export function esAsistenciaParticularSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    [
      'ASISTENCIA_YA_REGISTRADA',
      'CLASE_PARTICULAR_NO_PAGADA',
      'CLASE_PARTICULAR_NO_REGISTRABLE',
      'CLAVE_YA_USADA',
    ].some((codigo) => esErrorDeApi(error, 409, codigo))
  );
}
