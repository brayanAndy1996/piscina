import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';

/** Lo que se dice ante cada error de los días de cierre (criterios 7 a 12 de 017a). Textos en español y sin códigos. */

const detallesSchema = z.looseObject({
  motivo: z.string().optional(),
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
  if (esErrorDeApi(error, 404)) return 'El cierre ya no existe o no es de tu academia.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para anular días de cierre.';
  return mensajeGeneral(error);
}

/** Una anulación a la que no tiene sentido volver a pedir desde el mismo diálogo: lo que se veía ya no es lo que hay. */
export function esAnulacionSinSalida(error: unknown): boolean {
  return esErrorDeApi(error, 404) || esErrorDeApi(error, 403) || esErrorDeApi(error, 409, 'CIERRE_YA_EMPEZO');
}
