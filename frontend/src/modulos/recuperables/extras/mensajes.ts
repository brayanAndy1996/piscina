import type { MesDeClasesExtra } from '@aquagestion/contratos';
import { z } from 'zod';
import { esErrorDeApi } from '../../../api/cliente';
import { mensajeGeneral } from '../../../lib/errores';
import { diaYFechaCorta } from '../../cierres/etiquetas';
import { cierreEnTexto } from '../../cierres/mensajes';

/** Los textos de las clases extra (spec 045a, criterios 6, 10 y 24). En español, sin códigos; la web no calcula cuántas faltan: las da la API. */

/** «1 clase extra» o «3 clases extra». */
export function clasesExtraEnTexto(cantidad: number): string {
  return cantidad === 1 ? '1 clase extra' : `${cantidad} clases extra`;
}

/** «Le queda 1» o «Le quedan 12». */
export function leQuedanEnTexto(restantes: number): string {
  return restantes === 1 ? 'Le queda 1' : `Le quedan ${restantes}`;
}

/** «Le quedan 12 · 5 en su horario · faltan programar 7». Sin clases por usar no se habla de su horario: sería contradictorio. */
export function resumenDelMes(mes: MesDeClasesExtra): string {
  if (mes.restantes === 0) return 'No le quedan clases en su plan de este mes.';
  return [
    leQuedanEnTexto(mes.restantes),
    `${mes.enSuHorario} en su horario`,
    ...(mes.extras > 0 ? [clasesExtraEnTexto(mes.extras)] : []),
    mes.porAsignar > 0 ? `faltan programar ${mes.porAsignar}` : 'no falta programar ninguna',
  ].join(' · ');
}

/** Cuando las fechas programadas superan a las clases que le quedan, se explica: «10 en su horario» con «Le quedan 8» no es un error. */
export function notaDeFechasDeMas(mes: MesDeClasesExtra): string | null {
  if (mes.restantes === 0 || mes.enSuHorario + mes.extras <= mes.restantes) return null;
  const orden = 'Tiene más fechas programadas que clases por usar: se descuentan en el orden en que venga';
  return mes.extras > 0 ? `${orden} y, al usar la última, las clases extra que queden se quitan solas.` : `${orden}.`;
}

const detallesSchema = z.looseObject({
  motivo: z.string().optional(),
  porAsignar: z.number().int().min(0).optional(),
  fecha: z.string().optional(),
  sesion: z.looseObject({ tipo: z.string().optional(), horaInicio: z.string().optional() }).optional(),
  horas: z.array(z.looseObject({ fecha: z.string(), horaInicio: z.string() })).optional(),
});

function detalles(error: unknown): z.infer<typeof detallesSchema> {
  if (!esErrorDeApi(error, 409)) return {};
  const leidos = detallesSchema.safeParse(error.detalles);
  return leidos.success ? leidos.data : {};
}

/** Cuántas faltan programar según el rechazo `CLASES_EXTRA_DE_MAS`; `null` con cualquier otro error. */
export function porAsignarDelError(error: unknown): number | null {
  if (!esErrorDeApi(error, 409, 'CLASES_EXTRA_DE_MAS')) return null;
  return detalles(error).porAsignar ?? null;
}

const SESION_EN_FRASE: Readonly<Record<string, string>> = {
  NORMAL: 'una clase de su horario',
  RECUPERACION: 'una recuperación por un cierre',
  AGENDADA: 'otra clase agendada',
};

/** Lo que se pedía: asignar clases nuevas, cambiar una extra por otra o solo quitarla. */
export type AccionDeExtras = 'asignar' | 'cambiar' | 'quitar';

/** Lo que se dice cuando el envío no se pudo guardar. `elegidas` se quitan solas si la oferta ya no las trae. */
export function mensajeDeClasesExtra(error: unknown, accion: AccionDeExtras): string {
  if (esErrorDeApi(error, 409, 'CLAVE_YA_USADA')) {
    return 'Este envío ya se había guardado con otros datos. Revisa las clases extra del alumno y vuelve a intentarlo.';
  }
  if (esErrorDeApi(error, 409, 'ALUMNO_INACTIVO'))
    return 'El alumno está inactivo: no se le pueden asignar clases extra.';
  if (esErrorDeApi(error, 409, 'MENSUALIDAD_NO_VIGENTE')) {
    return 'El alumno no tiene una mensualidad vigente de este mes: no se le pueden asignar clases extra.';
  }
  if (esErrorDeApi(error, 409, 'NIVEL_DISTINTO')) {
    return 'Una de las clases elegidas ya no es del nivel del alumno. Revisa la lista y vuelve a elegir.';
  }
  if (esErrorDeApi(error, 409, 'HORARIO_CERRADO')) {
    const cierre = cierreEnTexto(error);
    return `La piscina está cerrada en una de las horas elegidas${cierre ? ` (${cierre})` : ''}. Elige otra.`;
  }
  if (esErrorDeApi(error, 409, 'HORARIO_NO_PERMITIDO')) {
    const { motivo } = detalles(error);
    if (motivo === 'PASADO') return 'Una de las clases elegidas ya empezó. Elige otra.';
    if (motivo === 'FUERA_DEL_MES') return 'Las clases extra son solo del mes en curso. Elige una fecha de este mes.';
    if (motivo === 'CLASE_INACTIVA') return 'Una de las clases elegidas ya no está disponible. Elige otra.';
    return 'El horario de una de las clases cambió. Vuelve a elegirla.';
  }
  if (esErrorDeApi(error, 409, 'ALUMNO_CON_SESION_A_ESA_HORA')) {
    const { sesion, fecha } = detalles(error);
    const que = (sesion?.tipo ? SESION_EN_FRASE[sesion.tipo] : undefined) ?? 'otra clase';
    const cuando = [fecha ? `el ${diaYFechaCorta(fecha)}` : '', sesion?.horaInicio ? `a las ${sesion.horaInicio}` : '']
      .filter(Boolean)
      .join(' ');
    return `El alumno ya tiene ${que}${cuando ? ` ${cuando}` : ' a esa hora ese día'}. Elige otra hora u otro día.`;
  }
  if (esErrorDeApi(error, 409, 'CLASES_EXTRA_DE_MAS')) {
    const porAsignar = porAsignarDelError(error);
    if (accion === 'cambiar' && porAsignar === 0) {
      return 'No se puede cambiar: sus fechas ya completan las clases que le quedan. Si no va a venir ese día, quita la clase extra.';
    }
    if (porAsignar === 0) return 'Ya no falta programar ninguna clase: con sus fechas completa las que le quedan.';
    return porAsignar === null
      ? 'Son más clases que las que faltan programar. Quita algunas.'
      : `Ahora solo ${porAsignar === 1 ? 'falta programar 1 clase' : `faltan programar ${porAsignar} clases`}. Quita algunas de las elegidas.`;
  }
  if (esErrorDeApi(error, 409, 'SIN_CUPO')) {
    const horas = (detalles(error).horas ?? []).map(
      ({ fecha, horaInicio }) => `${diaYFechaCorta(fecha)} a las ${horaInicio}`,
    );
    return horas.length > 0
      ? `Ya no queda lugar el ${horas.join(', el ')}. Elige otra hora.`
      : 'Una de las horas elegidas ya no tiene lugar. Elige otra.';
  }
  if (esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO')) {
    return 'Esa clase extra ya empezó: no se puede cambiar ni quitar.';
  }
  if (esErrorDeApi(error, 409, 'RECUPERACION_ASISTIDA')) {
    return 'El alumno ya asistió a esa clase extra: no se puede cambiar ni quitar.';
  }
  if (esErrorDeApi(error, 404)) return 'La clase o la clase extra ya no existe. Cierra y vuelve a intentarlo.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para asignar clases extra.';
  return mensajeGeneral(error);
}

/** Un rechazo al que no tiene sentido volver a enviar desde el mismo diálogo. */
export function esSinSalida(error: unknown): boolean {
  return (
    esErrorDeApi(error, 404) ||
    esErrorDeApi(error, 403) ||
    esErrorDeApi(error, 409, 'ALUMNO_INACTIVO') ||
    esErrorDeApi(error, 409, 'MENSUALIDAD_NO_VIGENTE') ||
    esErrorDeApi(error, 409, 'RECUPERACION_YA_EMPEZO') ||
    esErrorDeApi(error, 409, 'RECUPERACION_ASISTIDA')
  );
}

/** Lo que se dice cuando no se pudo cargar la sección. */
export function mensajeDeLaSeccionDeExtras(error: unknown): string {
  if (esErrorDeApi(error, 404)) return 'No encontramos a este alumno. Puede que ya no esté en tu academia.';
  if (esErrorDeApi(error, 403)) return 'No tienes permiso para ver las clases del mes de este alumno.';
  return mensajeGeneral(error);
}
