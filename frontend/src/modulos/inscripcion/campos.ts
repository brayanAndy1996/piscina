import {
  enviarInscripcionSchema,
  esMenorDeEdad,
  fechaSchema,
  NOMBRE_NIVEL,
  nivelNatacionSchema,
  type PlanDeInscripcion,
  type MesEnCurso,
  validarFechaNacimiento,
} from '@aquagestion/contratos';
import type { ZodError } from 'zod';
import { formatearMes, nombreDelMes } from '../../lib/fechas';
import { mesesSeguidos } from '../../lib/meses';
import { horarioDe, SIN_SELECCION, type SeleccionDeHorario } from '../horario/horario';

/**
 * Los campos del formulario de inscripción y su validación por pasos con los esquemas compartidos (criterio 43 de 005). La web no
 * repite ninguna regla: cada paso valida su parte de `enviarInscripcionSchema` y la fecha de nacimiento con `validarFechaNacimiento`; la
 * edad, con `esMenorDeEdad` y la fecha `hoy` que dio la API (nunca el reloj del navegador).
 *
 * Los campos tienen la misma forma que el cuerpo del envío (`alumno.dni`, `fichaMedica.contactoEmergencia.telefono`…), así los errores
 * de la API caen en el campo que corresponde. Todo es texto o casilla: lo vacío no se envía.
 */

/** La respuesta de «¿A quién inscribes?» (038c, criterio 45). Ordena los pasos; no se envía a la API (DT-11). */
export type Quien = '' | 'MENOR' | 'MAYOR';

export interface CamposInscripcion {
  quien: Quien;
  alumno: {
    nombres: string;
    apellidos: string;
    dni: string;
    fechaNacimiento: string;
    telefono: string;
    correo: string;
    direccion: string;
    gradoColegio: string;
    nivel: string;
  };
  fichaMedica: {
    tipoSangre: string;
    enfermedades: string;
    alergias: string;
    medicamentos: string;
    seguro: string;
    contactoEmergencia: { nombre: string; telefono: string };
    /** «Es el apoderado» (lote 037, criterio 4.6): solo cuenta para un menor; el contacto sale de los datos del apoderado. No se envía. */
    contactoEsApoderado: boolean;
  };
  apoderado: {
    nombres: string;
    apellidos: string;
    dni: string;
    telefono: string;
    parentesco: string;
    correo: string;
  };
  /** Lo elegido del plan: desde qué mes y cuántos (039, criterio 29), los días y la hora (038b); en recepción, horas distintas por día. */
  inscripcion: { planId: string; seleccion: SeleccionDeHorario; mes: string; meses: number };
  consentimientos: { datosPersonales: boolean; deslinde: boolean; imagen: boolean };
}

export const CAMPOS_INICIALES: CamposInscripcion = {
  quien: '',
  alumno: {
    nombres: '',
    apellidos: '',
    dni: '',
    fechaNacimiento: '',
    telefono: '',
    correo: '',
    direccion: '',
    gradoColegio: '',
    nivel: '',
  },
  fichaMedica: {
    tipoSangre: '',
    enfermedades: '',
    alergias: '',
    medicamentos: '',
    seguro: '',
    contactoEmergencia: { nombre: '', telefono: '' },
    contactoEsApoderado: false,
  },
  apoderado: { nombres: '', apellidos: '', dni: '', telefono: '', parentesco: '', correo: '' },
  inscripcion: { planId: '', seleccion: SIN_SELECCION, mes: '', meses: 1 },
  consentimientos: { datosPersonales: false, deslinde: false, imagen: false },
};

// ---------------------------------------------------------------------------------------------------------------------------------
// Pasos
// ---------------------------------------------------------------------------------------------------------------------------------

export type Paso = 'quien' | 'apoderado' | 'datos' | 'ficha' | 'plan' | 'foto' | 'resumen';

export const ETIQUETA_PASO: Readonly<Record<Paso, string>> = {
  quien: '¿A quién inscribes?',
  apoderado: 'Apoderado',
  datos: 'Datos personales del alumno',
  ficha: 'Ficha médica',
  plan: 'Plan y horario',
  foto: 'Foto (opcional)',
  resumen: 'Resumen y confirmación',
};

/**
 * Los pasos del formulario (038c, criterio 45): primero a quién se inscribe y, para un menor, su apoderado antes que los datos del alumno. Así el
 * contacto de emergencia puede ser el apoderado (lote 037) y el DNI repetido se avisa en el alumno (criterio 47).
 */
export function pasosDeInscripcion(menor: boolean): Paso[] {
  return menor
    ? ['quien', 'apoderado', 'datos', 'ficha', 'plan', 'foto', 'resumen']
    : ['quien', 'datos', 'ficha', 'plan', 'foto', 'resumen'];
}

/** ¿Es menor de edad con esta fecha de nacimiento? Una fecha que todavía no es una fecha real no cuenta como menor. */
export function esMenor(fechaNacimiento: string, hoy: string): boolean {
  return fechaSchema.safeParse(fechaNacimiento).success && esMenorDeEdad(fechaNacimiento, hoy);
}

/** Lo que no cuadra entre la respuesta de «¿A quién inscribes?» y la fecha de nacimiento (criterio 46), o `null`. */
export function incoherenciaDeEdad(quien: Quien, fechaNacimiento: string, hoy: string): 'ES_MAYOR' | 'ES_MENOR' | null {
  if (quien === '' || !fechaSchema.safeParse(fechaNacimiento).success) return null;
  const menor = esMenorDeEdad(fechaNacimiento, hoy);
  if (quien === 'MENOR') return menor ? null : 'ES_MAYOR';
  return menor ? 'ES_MENOR' : null;
}

/** El paso al que pertenece un campo (por ejemplo, para llevar a la persona al campo que la API rechazó). */
export function pasoDeCampo(ruta: string): Paso {
  if (ruta === 'quien') return 'quien';
  if (ruta.startsWith('fichaMedica')) return 'ficha';
  if (ruta.startsWith('apoderado')) return 'apoderado';
  if (ruta.startsWith('inscripcion') || ruta === 'alumno.nivel') return 'plan';
  if (ruta.startsWith('consentimientos')) return 'resumen';
  return 'datos';
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Construcción del cuerpo y validación
// ---------------------------------------------------------------------------------------------------------------------------------

/** Un campo opcional vacío no se envía. */
function sinVacios<T extends Record<string, unknown>>(objeto: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(objeto).filter(([, valor]) => !(typeof valor === 'string' && valor.trim() === '')),
  );
}

function alumnoDe(campos: CamposInscripcion, incluirNivel: boolean): Record<string, unknown> {
  const { nivel, ...resto } = campos.alumno;
  return sinVacios(incluirNivel ? { ...resto, nivel } : resto);
}

type Contacto = CamposInscripcion['fichaMedica']['contactoEmergencia'];

/** Los datos del apoderado como contacto de emergencia: su nombre completo (hasta 121 caracteres, DT-3) y su celular. */
export function contactoDelApoderado(apoderado: CamposInscripcion['apoderado']): Contacto {
  return {
    nombre: `${apoderado.nombres.trim()} ${apoderado.apellidos.trim()}`.trim(),
    telefono: apoderado.telefono,
  };
}

/** El contacto que se enviaría: con «Es el apoderado», y solo si es menor, el del apoderado vigente; si no, el escrito (DT-2). */
function contactoVigente(campos: CamposInscripcion, menor: boolean): Contacto {
  return menor && campos.fichaMedica.contactoEsApoderado
    ? contactoDelApoderado(campos.apoderado)
    : campos.fichaMedica.contactoEmergencia;
}

function contactoVacio({ nombre, telefono }: Contacto): boolean {
  return nombre.trim() === '' && telefono.trim() === '';
}

/** Para un mayor, el contacto de emergencia es opcional (lote 029, cambio 4): sin nombre ni celular no se envía el objeto; con uno de los dos, se envía y la API (o el paso) pide el otro. */
function fichaDe(campos: CamposInscripcion, menor: boolean): Record<string, unknown> {
  const resto: Record<string, unknown> = { ...campos.fichaMedica };
  delete resto['contactoEmergencia'];
  delete resto['contactoEsApoderado'];
  const contacto = contactoVigente(campos, menor);
  return contactoVacio(contacto) ? sinVacios(resto) : { ...sinVacios(resto), contactoEmergencia: { ...contacto } };
}

/** ¿Hay algo escrito en la ficha médica? La casilla «Es el apoderado» no cuenta (lote 037, criterio 4.7). */
export function hayAlgoEnLaFicha(ficha: CamposInscripcion['fichaMedica']): boolean {
  const { contactoEmergencia, tipoSangre, enfermedades, alergias, medicamentos, seguro } = ficha;
  return (
    [tipoSangre, enfermedades, alergias, medicamentos, seguro].some((valor) => valor.trim() !== '') ||
    !contactoVacio(contactoEmergencia)
  );
}

/** La ficha que queda al saltar el paso: vacía y, para un menor, con «Es el apoderado» marcado (criterio 4.7, DT-4). */
export function fichaSaltada(menor: boolean): CamposInscripcion['fichaMedica'] {
  return {
    ...CAMPOS_INICIALES.fichaMedica,
    contactoEmergencia: { nombre: '', telefono: '' },
    contactoEsApoderado: menor,
  };
}

export const MENSAJE_CONTACTO_DEL_MENOR =
  'Para un menor de edad, el contacto de emergencia es obligatorio. Puedes usar los datos del apoderado.';

export interface DatosDelEnvio {
  claveIdempotencia: string;
  /** El primer mes, cuántos meses y el monto de la cotización que vio la persona (criterio 19; 039, criterio 29). */
  mes: string;
  meses: number;
  montoMostrado: string;
  /** La versión de los textos de consentimiento que vio. */
  version: string;
  menor: boolean;
  /** Con sesión de recepción: se envían las horas distintas por día, si las eligió (criterio 25). */
  permiteDistintas?: boolean;
}

/** El cuerpo de `POST /inscripcion`. Se valida con `enviarInscripcionSchema` antes de enviarlo. */
export function construirEnvio(campos: CamposInscripcion, datos: DatosDelEnvio): unknown {
  return {
    claveIdempotencia: datos.claveIdempotencia,
    alumno: alumnoDe(campos, true),
    fichaMedica: fichaDe(campos, datos.menor),
    ...(datos.menor ? { apoderado: sinVacios(campos.apoderado) } : {}),
    inscripcion: {
      planId: campos.inscripcion.planId,
      horario: horarioDe(campos.inscripcion.seleccion, datos.permiteDistintas ?? false),
      mes: datos.mes,
      meses: datos.meses,
      montoMostrado: datos.montoMostrado,
    },
    consentimientos: {
      version: datos.version,
      datosPersonales: campos.consentimientos.datosPersonales,
      deslinde: campos.consentimientos.deslinde,
      imagen: campos.consentimientos.imagen,
    },
  };
}

/** Errores por campo (`alumno.dni`): el primero de cada campo. El error de un elemento de una lista cuenta como error de la lista. */
export type Errores = Record<string, string>;

export function erroresDeEsquema(error: ZodError): Errores {
  const errores: Errores = {};
  for (const problema of error.issues) {
    const ruta = problema.path.filter((parte): parte is string => typeof parte === 'string').join('.');
    if (!(ruta in errores)) errores[ruta] = problema.message;
  }
  return errores;
}

/** Los esquemas por paso, sacados del esquema del envío. */
const ESQUEMA_ALUMNO = enviarInscripcionSchema.shape.alumno;
const ESQUEMA_DATOS = ESQUEMA_ALUMNO.omit({ nivel: true });
const ESQUEMA_FICHA = enviarInscripcionSchema.shape.fichaMedica;
const ESQUEMA_APODERADO = enviarInscripcionSchema.shape.apoderado.unwrap();
const ESQUEMA_CONSENTIMIENTOS = enviarInscripcionSchema.shape.consentimientos;

function conPrefijo(prefijo: string, errores: Errores): Errores {
  return Object.fromEntries(
    Object.entries(errores).map(([ruta, mensaje]) => [ruta ? `${prefijo}.${ruta}` : prefijo, mensaje]),
  );
}

const ELIGE_UNA_OPCION = 'Elige una opción.';
const DATO_OBLIGATORIO = 'Este dato es obligatorio.';

/** El valor de un campo del formulario por su ruta (`alumno.dni`). */
function valorEn(campos: unknown, ruta: string): unknown {
  let actual = campos;
  for (const parte of ruta.split('.')) {
    if (typeof actual !== 'object' || actual === null) return undefined;
    actual = (actual as Record<string, unknown>)[parte];
  }
  return actual;
}

/** Un campo obligatorio vacío no dice "se esperaba texto": dice que es obligatorio. */
function pedirDato(errores: Errores, campos: CamposInscripcion): Errores {
  for (const ruta of Object.keys(errores)) {
    const valor = valorEn(campos, ruta);
    if (typeof valor === 'string' && valor.trim() === '') errores[ruta] = DATO_OBLIGATORIO;
  }
  return errores;
}

/** Una lista desplegable sin elegir no dice "no es válido": pide elegir. */
function pedirElegir(errores: Errores, ruta: string, valor: string): void {
  if (valor.trim() === '' && ruta in errores) errores[ruta] = ELIGE_UNA_OPCION;
}

export interface ContextoDePaso {
  /** La fecha de hoy en Lima, de la API. */
  hoy: string;
  /** El plan elegido, si hay uno. */
  plan: PlanDeInscripcion | undefined;
  /** El primer mes: el único que se puede o el que eligió la persona; `null` si hay varios y falta elegir (criterio 48). */
  mes?: string | null;
  /** Con sesión de recepción se puede elegir una hora por día. */
  permiteDistintas?: boolean;
}

/** Los errores de un paso, o un objeto vacío si está bien. Valida con los esquemas compartidos. */
export function validarPaso(paso: Paso, campos: CamposInscripcion, contexto: ContextoDePaso): Errores {
  switch (paso) {
    case 'quien':
      return campos.quien === '' ? { quien: 'Elige a quién inscribes.' } : {};
    case 'datos': {
      const resultado = ESQUEMA_DATOS.safeParse(alumnoDe(campos, false));
      const errores = pedirDato(
        conPrefijo('alumno', resultado.success ? {} : erroresDeEsquema(resultado.error)),
        campos,
      );
      if (!('alumno.fechaNacimiento' in errores)) {
        const mensaje = validarFechaNacimiento(campos.alumno.fechaNacimiento, contexto.hoy);
        if (mensaje) errores['alumno.fechaNacimiento'] = mensaje;
      }
      // El apoderado ya está escrito: el DNI repetido se avisa aquí, en el campo del alumno (criterio 47).
      const conApoderado = campos.quien === 'MENOR' && esMenor(campos.alumno.fechaNacimiento, contexto.hoy);
      if (conApoderado && !('alumno.dni' in errores) && campos.alumno.dni.trim() === campos.apoderado.dni.trim()) {
        errores['alumno.dni'] = 'Este DNI es el del apoderado. Escribe el DNI de la persona que se inscribe.';
      }
      return errores;
    }
    case 'ficha': {
      const menor = esMenor(campos.alumno.fechaNacimiento, contexto.hoy);
      const contacto = contactoVigente(campos, menor);
      const resultado = ESQUEMA_FICHA.safeParse(fichaDe(campos, menor));
      const errores = pedirDato(conPrefijo('fichaMedica', resultado.success ? {} : erroresDeEsquema(resultado.error)), {
        ...campos,
        fichaMedica: { ...campos.fichaMedica, contactoEmergencia: contacto },
      });
      if (menor && contactoVacio(contacto)) {
        errores['fichaMedica.contactoEmergencia'] = MENSAJE_CONTACTO_DEL_MENOR;
      }
      // Si se llena uno de los dos datos del contacto, se pide el otro (029, criterio 4.5).
      const { nombre, telefono } = contacto;
      if (nombre.trim() === '' && telefono.trim() !== '') {
        errores['fichaMedica.contactoEmergencia.nombre'] = 'Completa también el nombre del contacto.';
      } else if (telefono.trim() === '' && nombre.trim() !== '') {
        errores['fichaMedica.contactoEmergencia.telefono'] = 'Completa también el celular del contacto.';
      }
      return errores;
    }
    case 'apoderado': {
      const resultado = ESQUEMA_APODERADO.safeParse(sinVacios(campos.apoderado));
      const errores = pedirDato(
        conPrefijo('apoderado', resultado.success ? {} : erroresDeEsquema(resultado.error)),
        campos,
      );
      pedirElegir(errores, 'apoderado.parentesco', campos.apoderado.parentesco);
      return errores;
    }
    case 'plan': {
      const errores: Errores = {};
      if (!nivelNatacionSchema.safeParse(campos.alumno.nivel).success) errores['alumno.nivel'] = 'Elige tu nivel.';
      if (campos.inscripcion.planId === '' || !contexto.plan) {
        errores['inscripcion.planId'] = 'Elige un plan.';
        return errores;
      }
      if (contexto.mes === null) {
        errores['inscripcion.mes'] = 'Elige el mes.';
        return errores;
      }
      const { seleccion } = campos.inscripcion;
      const veces = contexto.plan.vecesPorSemana;
      const permite = contexto.permiteDistintas ?? false;
      if (seleccion.dias.length !== veces) {
        errores['inscripcion.dias'] = veces === 1 ? 'Elige 1 día.' : `Elige ${veces} días.`;
      } else if (horarioDe(seleccion, permite).length !== veces) {
        errores['inscripcion.horario'] =
          permite && seleccion.distintas ? 'Elige la hora de cada día.' : 'Elige la hora.';
      }
      return errores;
    }
    case 'foto':
      // La foto es opcional y se avisa al elegir el archivo: el paso no tiene nada que validar.
      return {};
    case 'resumen': {
      const resultado = ESQUEMA_CONSENTIMIENTOS.safeParse({ ...campos.consentimientos, version: 'x' });
      return conPrefijo('consentimientos', resultado.success ? {} : erroresDeEsquema(resultado.error));
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Oferta: planes y meses
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * ¿El mes en curso ya no se puede elegir aquí? Desde el día 15 (lo dice la API en `mesEnCurso`, nunca el reloj del navegador) solo se elige
 * en recepción (039, criterio 30).
 */
export function mesCerradoEnLinea(mes: string, mesEnCurso: MesEnCurso, esRecepcion: boolean): boolean {
  return mes === mesEnCurso.mes && !mesEnCurso.enLinea && !esRecepcion;
}

/** Los meses del plan que se pueden elegir aquí: los que dice la API, sin el mes en curso si ya solo se elige en recepción. */
export function mesesPosibles(plan: PlanDeInscripcion, mesEnCurso: MesEnCurso, esRecepcion: boolean): string[] {
  return plan.meses.filter((mes) => !mesCerradoEnLinea(mes, mesEnCurso, esRecepcion));
}

/** El primer mes de la inscripción: el único que se puede o el que eligió la persona entre varios. Nunca se elige por ella (criterio 48). */
export function mesDeLaInscripcion(posibles: readonly string[], elegido: string): string | null {
  if (posibles.length === 1) return posibles[0] ?? null;
  return posibles.includes(elegido) ? elegido : null;
}

/** Cuántos meses se pagan: los elegidos, sin pasar de los meses seguidos que se pueden desde `mes`. */
export function mesesDeLaRacha(posibles: readonly string[], mes: string, elegidos: number): number {
  return Math.max(1, Math.min(elegidos, mesesSeguidos(posibles, mes)));
}

/** «Diciembre ya no se puede elegir en línea: …» (039, criterio 50), con lo que falta para que termine y a quién llamar. */
export function textoDelMesCerrado(mesEnCurso: MesEnCurso, telefono: string | null): string {
  const mes = nombreDelMes(mesEnCurso.mes);
  const falta = mesEnCurso.aviso === 'UNA_SEMANA' ? 'falta una semana' : 'faltan dos semanas';
  const contacto = telefono ? `la secretaria al ${telefono}` : 'la academia';
  return `${mes.charAt(0).toUpperCase()}${mes.slice(1)} ya no se puede elegir en línea: ${falta} para que termine. Si quieres empezar en ${mes}, comunícate con ${contacto}.`;
}

function aplicaAlNivel(plan: PlanDeInscripcion, nivel: string): boolean {
  return (plan.nivelesAplicables as readonly string[]).includes(nivel);
}

/** ¿Se puede elegir este plan con este nivel? (RN-07, D-15; criterio 48). */
export function esPlanElegible(plan: PlanDeInscripcion, nivel: string): boolean {
  return aplicaAlNivel(plan, nivel) && plan.meses.length > 0;
}

/** «Intermedio y Avanzado»; ante un nombre que empieza con «i», «Básico e Intermedio». */
function enLista(nombres: readonly string[]): string {
  const ultimo = nombres[nombres.length - 1] ?? '';
  const union = /^h?i/i.test(ultimo) ? 'e' : 'y';
  return nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} ${union} ${ultimo}` : ultimo;
}

/** Por qué un plan sale desactivado (criterio 48), o `null` si se puede elegir. `hoy` es la fecha de la API. */
export function motivoNoElegible(plan: PlanDeInscripcion, nivel: string, hoy: string): string | null {
  if (!aplicaAlNivel(plan, nivel)) {
    return `Para ${enLista(plan.nivelesAplicables.map((valor) => NOMBRE_NIVEL[valor]))}`;
  }
  if (plan.meses.length > 0) return null;
  const inicio = plan.vigenciaInicio;
  if (inicio === null || inicio.slice(0, 7) <= hoy.slice(0, 7)) return 'No se puede elegir por ahora';
  return `Desde ${formatearMes(inicio.slice(0, 7))}`;
}

export { nuevaClaveUuid as nuevaClaveDeEnvio } from '../../lib/uuid';
