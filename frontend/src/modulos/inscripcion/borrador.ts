import type { DiaSemana, HoraConCupo, PlanPublico } from '@aquagestion/contratos';
import { z } from 'zod';
import { SIN_SELECCION, sinHorasLlenas } from '../horario/horario';
import {
  CAMPOS_INICIALES,
  type CamposInscripcion,
  esMenor,
  type Paso,
  pasosDeInscripcion,
  planesParaNivel,
} from './campos';

/**
 * El borrador de la inscripción (lote 029, cambio 3): lo escrito en el formulario se guarda en `sessionStorage` de la pestaña, así recargar la
 * página o un cierre inesperado del navegador no obliga a empezar de cero. Nunca `localStorage` (en la PC de recepción otra persona abriría
 * lo de la anterior) y nunca la foto, el comprobante, archivos, la cotización, el código de descuento, el token ni los consentimientos (DT-5).
 *
 * Guarda la clave de idempotencia (DT-4): si la respuesta del envío se perdió y la persona recarga, el reintento recibe
 * `SOLICITUD_YA_REGISTRADA` con su código en vez de chocar con su propio DNI. Vence a las 2 horas del último cambio (DT-5).
 */

/** La 2 suma `contactoEsApoderado` (lote 037, criterio 4.8): un borrador de la 1 se descarta. */
export const VERSION_DEL_BORRADOR = 2;
/** Lo que dura un borrador desde su último cambio. */
export const VIGENCIA_DEL_BORRADOR_MS = 2 * 60 * 60 * 1000;
/** La espera antes de guardar, para no escribir en cada tecla. */
export const ESPERA_DE_GUARDADO_MS = 500;

export const AVISO_DE_RECUPERACION =
  'Recuperamos los datos que habías escrito. Si elegiste una foto, vuelve a elegirla.';

/** Los campos que se guardan: todos los del formulario menos los consentimientos. */
export type CamposDelBorrador = Omit<CamposInscripcion, 'consentimientos'>;

const texto = z.string().max(2000);

const esquemaDeCampos = z.object({
  alumno: z.object({
    nombres: texto,
    apellidos: texto,
    dni: texto,
    fechaNacimiento: texto,
    telefono: texto,
    correo: texto,
    direccion: texto,
    gradoColegio: texto,
    nivel: texto,
  }),
  fichaMedica: z.object({
    tipoSangre: texto,
    enfermedades: texto,
    alergias: texto,
    medicamentos: texto,
    seguro: texto,
    contactoEmergencia: z.object({ nombre: texto, telefono: texto }),
    contactoEsApoderado: z.boolean(),
  }),
  apoderado: z.object({
    nombres: texto,
    apellidos: texto,
    dni: texto,
    telefono: texto,
    parentesco: texto,
    correo: texto,
  }),
  inscripcion: z.object({
    planId: texto,
    mes: texto,
    // Un borrador anterior a la 038b traía `claseIds`: se ignoran y la persona elige otra vez los días y la hora.
    seleccion: z
      .object({
        dias: z.array(z.custom<DiaSemana>((dia) => z.number().int().min(1).max(6).safeParse(dia).success)).max(6),
        hora: texto,
        distintas: z.boolean(),
        porDia: z.record(z.string(), texto),
      })
      .default(SIN_SELECCION),
  }),
});

const esquemaDelBorrador = z.object({
  version: z.literal(VERSION_DEL_BORRADOR),
  guardadoEn: z.number().finite(),
  claveIdempotencia: z.string().min(8).max(64),
  paso: z.enum(['mes', 'datos', 'ficha', 'apoderado', 'plan', 'foto', 'resumen']),
  campos: esquemaDeCampos,
});

export interface Borrador {
  guardadoEn: number;
  claveIdempotencia: string;
  paso: Paso;
  campos: CamposDelBorrador;
}

export function claveDelBorrador(nombreCorto: string): string {
  return `aquagestion:inscripcion:${nombreCorto.toLowerCase()}`;
}

/** El `sessionStorage`, o `null` si no está disponible (modo privado, política del navegador): el formulario funciona igual, sin borrador. */
function almacen(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function borrarBorrador(nombreCorto: string): void {
  try {
    almacen()?.removeItem(claveDelBorrador(nombreCorto));
  } catch {
    // Sin almacenamiento no hay borrador que borrar.
  }
}

/** ¿Hay algo escrito en el formulario? Los consentimientos y el mes elegido no cuentan: no son lo que la persona escribió. */
export function hayAlgoEscrito(campos: CamposDelBorrador | CamposInscripcion): boolean {
  const conTexto = (valor: unknown): boolean => {
    if (typeof valor === 'string') return valor.trim() !== '';
    if (Array.isArray(valor)) return valor.length > 0;
    if (typeof valor === 'object' && valor !== null) return Object.values(valor).some(conTexto);
    return false;
  };
  const { inscripcion } = campos;
  return (
    conTexto(campos.alumno) ||
    conTexto(campos.fichaMedica) ||
    conTexto(campos.apoderado) ||
    inscripcion.planId.trim() !== '' ||
    inscripcion.seleccion.dias.length > 0 ||
    inscripcion.seleccion.hora !== ''
  );
}

/**
 * Guarda el borrador. Si no hay nada escrito, no deja ninguno. Un `sessionStorage` lleno o ausente no es un error: se sigue sin borrador.
 */
export function guardarBorrador(
  nombreCorto: string,
  borrador: Omit<Borrador, 'guardadoEn'>,
  ahora: number = Date.now(),
): void {
  if (!hayAlgoEscrito(borrador.campos)) {
    borrarBorrador(nombreCorto);
    return;
  }
  try {
    almacen()?.setItem(
      claveDelBorrador(nombreCorto),
      JSON.stringify({ version: VERSION_DEL_BORRADOR, guardadoEn: ahora, ...borrador }),
    );
  } catch {
    // Almacenamiento lleno o bloqueado.
  }
}

/**
 * Lee el borrador de esta academia. Uno con otra versión, con JSON roto, de otra forma o vencido se borra y se ignora (DT-5).
 */
export function leerBorrador(nombreCorto: string, ahora: number = Date.now()): Borrador | null {
  let crudo: string | null;
  try {
    crudo = almacen()?.getItem(claveDelBorrador(nombreCorto)) ?? null;
  } catch {
    return null;
  }
  if (crudo === null) return null;
  let valor: unknown;
  try {
    valor = JSON.parse(crudo);
  } catch {
    borrarBorrador(nombreCorto);
    return null;
  }
  const resultado = esquemaDelBorrador.safeParse(valor);
  const edad = resultado.success ? ahora - resultado.data.guardadoEn : 0;
  if (!resultado.success || edad > VIGENCIA_DEL_BORRADOR_MS || edad < -5 * 60 * 1000) {
    borrarBorrador(nombreCorto);
    return null;
  }
  const { guardadoEn, claveIdempotencia, paso, campos } = resultado.data;
  return { guardadoEn, claveIdempotencia, paso, campos };
}

/** Los campos completos del formulario a partir de un borrador: los consentimientos vuelven a empezar sin marcar. */
export function camposDeBorrador(campos: CamposDelBorrador): CamposInscripcion {
  return { ...campos, consentimientos: { ...CAMPOS_INICIALES.consentimientos } };
}

/**
 * El paso en el que se retoma (criterio 3.3): lo posterior al plan (foto, resumen) vuelve al plan, para cotizar de nuevo; un paso que no
 * existe en este formulario (el del apoderado de un adulto, el del mes con un solo mes) vuelve a «Datos».
 */
export function pasoRestaurado(paso: Paso, existentes: readonly Paso[]): Paso {
  if (paso === 'foto' || paso === 'resumen') return 'plan';
  return existentes.includes(paso) ? paso : 'datos';
}

/** Un mes que ya no se ofrece descarta el mes, el plan y el horario. Con un solo mes, el del formulario es siempre el que ofrece la API. */
export function conMesVigente(campos: CamposInscripcion, mesesOfrecidos: readonly string[]): CamposInscripcion {
  if (campos.inscripcion.mes === '' || mesesOfrecidos.includes(campos.inscripcion.mes)) return campos;
  return { ...campos, inscripcion: { planId: '', seleccion: SIN_SELECCION, mes: '' } };
}

/**
 * Con la oferta del mes ya cargada: un plan que no está en la oferta (o no aplica al nivel) descarta el plan y el horario; un día que el plan ya no
 * permite o una hora que se llenó se quitan. Devuelve el mismo objeto si no hubo nada que descartar.
 */
export function conSeleccionVigente(
  campos: CamposInscripcion,
  oferta: { planes: readonly PlanPublico[]; horas: readonly HoraConCupo[] },
): CamposInscripcion {
  const { planId, seleccion } = campos.inscripcion;
  if (planId === '' && seleccion.dias.length === 0) return campos;
  const plan = planesParaNivel(oferta.planes, campos.alumno.nivel).find((candidato) => candidato.id === planId);
  if (!plan) return { ...campos, inscripcion: { ...campos.inscripcion, planId: '', seleccion: SIN_SELECCION } };
  const vigente = sinHorasLlenas(seleccion, plan, oferta.horas);
  if (vigente.seleccion === seleccion) return campos;
  return { ...campos, inscripcion: { ...campos.inscripcion, seleccion: vigente.seleccion } };
}

export interface BorradorRecuperado {
  campos: CamposInscripcion;
  claveIdempotencia: string;
  paso: Paso;
}

/**
 * Lo que se restaura al abrir la página (criterios 3.2 y 3.3): los campos (sin consentimientos), la clave de idempotencia y el paso, con
 * el mes ya validado contra los que ofrece la API. El plan y el horario se validan después, con la oferta del mes (`conSeleccionVigente`).
 * `null` si no hay un borrador válido.
 */
export function recuperarBorrador(
  nombreCorto: string,
  contexto: { hoy: string; mesesOfrecidos: readonly string[] },
  ahora: number = Date.now(),
): BorradorRecuperado | null {
  const guardado = leerBorrador(nombreCorto, ahora);
  if (!guardado) return null;
  const campos = conMesVigente(camposDeBorrador(guardado.campos), contexto.mesesOfrecidos);
  const menor = esMenor(campos.alumno.fechaNacimiento, contexto.hoy);
  const paso = pasoRestaurado(guardado.paso, pasosDeInscripcion(menor, contexto.mesesOfrecidos.length > 1));
  return { campos, claveIdempotencia: guardado.claveIdempotencia, paso };
}
