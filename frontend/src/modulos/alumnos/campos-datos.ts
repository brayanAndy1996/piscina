import {
  type DatosDelAlumno,
  editarDatosAlumnoSchema,
  esMenorDeEdad,
  validarFechaNacimiento,
  VERSION_CONSENTIMIENTOS,
} from '@aquagestion/contratos';
import {
  contactoDelApoderado,
  type Errores,
  erroresDeEsquema,
  esMenor,
  MENSAJE_CONTACTO_DEL_MENOR,
} from '../inscripcion/campos';

/**
 * Los campos de «Editar datos» (spec 042, criterios 8, 21 a 23 y 31): todo es texto o casilla, con la forma del cuerpo del `PUT`, así los errores
 * de la API caen en su campo. La validación usa `editarDatosAlumnoSchema`, `validarFechaNacimiento` y la `hoy` que dio la API (nunca el reloj del
 * navegador). Lo vacío viaja como `null`: el cuerpo va completo.
 */
export interface CamposDatos {
  alumno: {
    dni: string;
    nombres: string;
    apellidos: string;
    fechaNacimiento: string;
    telefono: string;
    correo: string;
    direccion: string;
    gradoColegio: string;
  };
  fichaMedica: {
    tipoSangre: string;
    enfermedades: string;
    alergias: string;
    medicamentos: string;
    seguro: string;
    contactoEmergencia: { nombre: string; telefono: string };
    /** «Es el apoderado»: solo cuenta para un menor. No se envía. */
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
  /** «Quitar apoderado»: solo cuenta para un mayor (criterio 23). No se envía. */
  quitarApoderado: boolean;
  /** «El apoderado los leyó y los aceptó»: solo cuenta al pasar a ser menor (criterio 22). */
  confirmacion: boolean;
}

const APODERADO_VACIO: CamposDatos['apoderado'] = {
  nombres: '',
  apellidos: '',
  dni: '',
  telefono: '',
  parentesco: '',
  correo: '',
};

/** Los campos con lo guardado. «Es el apoderado» viene marcado si el contacto guardado ya es el apoderado guardado. */
export function camposDe({ alumno, fichaMedica, apoderado }: DatosDelAlumno): CamposDatos {
  const delApoderado = apoderado
    ? {
        nombres: apoderado.nombres,
        apellidos: apoderado.apellidos,
        dni: apoderado.dni,
        telefono: apoderado.telefono,
        parentesco: apoderado.parentesco,
        correo: apoderado.correo ?? '',
      }
    : { ...APODERADO_VACIO };
  const contacto = fichaMedica.contactoEmergencia;
  const coincide =
    apoderado !== null &&
    contacto !== null &&
    contacto.nombre === contactoDelApoderado(delApoderado).nombre &&
    contacto.telefono === apoderado.telefono;
  return {
    alumno: {
      dni: alumno.dni,
      nombres: alumno.nombres,
      apellidos: alumno.apellidos,
      fechaNacimiento: alumno.fechaNacimiento,
      telefono: alumno.telefono,
      correo: alumno.correo ?? '',
      direccion: alumno.direccion ?? '',
      gradoColegio: alumno.gradoColegio ?? '',
    },
    fichaMedica: {
      tipoSangre: fichaMedica.tipoSangre ?? '',
      enfermedades: fichaMedica.enfermedades ?? '',
      alergias: fichaMedica.alergias ?? '',
      medicamentos: fichaMedica.medicamentos ?? '',
      seguro: fichaMedica.seguro ?? '',
      contactoEmergencia: { nombre: contacto?.nombre ?? '', telefono: contacto?.telefono ?? '' },
      contactoEsApoderado: coincide,
    },
    apoderado: delApoderado,
    quitarApoderado: false,
    confirmacion: false,
  };
}

export interface Situacion {
  /** Con la fecha escrita, es menor hoy. */
  menor: boolean;
  /** Con la fecha guardada es mayor y con la escrita, menor (criterio 22). */
  pasaASerMenor: boolean;
  /** El bloque del apoderado se ve: es menor o ya hay uno guardado. */
  muestraApoderado: boolean;
  /** El apoderado se envía (si no, va `null`). */
  enviaApoderado: boolean;
}

export function situacionDe(campos: CamposDatos, datos: DatosDelAlumno): Situacion {
  const menor = esMenor(campos.alumno.fechaNacimiento, datos.hoy);
  const guardado = datos.apoderado !== null;
  return {
    menor,
    pasaASerMenor: menor && !esMenorDeEdad(datos.alumno.fechaNacimiento, datos.hoy),
    muestraApoderado: menor || guardado,
    enviaApoderado: menor || (guardado && !campos.quitarApoderado),
  };
}

const vacio = (texto: string): boolean => texto.trim() === '';
const oNulo = (texto: string): string | null => (vacio(texto) ? null : texto);

/** El contacto escrito, o el del apoderado con «Es el apoderado» (solo para un menor). */
export function contactoVigente(campos: CamposDatos, menor: boolean): { nombre: string; telefono: string } {
  return menor && campos.fichaMedica.contactoEsApoderado
    ? contactoDelApoderado(campos.apoderado)
    : campos.fichaMedica.contactoEmergencia;
}

/** El cuerpo de `PUT /api/alumnos/{id}/datos`: completo, con `null` en lo vacío (criterio 8). `textos` es la versión que se mostró. */
export function cuerpoDe(campos: CamposDatos, datos: DatosDelAlumno, textos: string = VERSION_CONSENTIMIENTOS) {
  const { menor, pasaASerMenor, enviaApoderado } = situacionDe(campos, datos);
  const { alumno, fichaMedica, apoderado } = campos;
  const contacto = contactoVigente(campos, menor);
  return {
    version: datos.version,
    alumno: {
      dni: alumno.dni,
      nombres: alumno.nombres,
      apellidos: alumno.apellidos,
      fechaNacimiento: alumno.fechaNacimiento,
      telefono: alumno.telefono,
      correo: oNulo(alumno.correo),
      direccion: oNulo(alumno.direccion),
      gradoColegio: oNulo(alumno.gradoColegio),
    },
    fichaMedica: {
      tipoSangre: oNulo(fichaMedica.tipoSangre),
      enfermedades: oNulo(fichaMedica.enfermedades),
      alergias: oNulo(fichaMedica.alergias),
      medicamentos: oNulo(fichaMedica.medicamentos),
      seguro: oNulo(fichaMedica.seguro),
      contactoEmergencia: vacio(contacto.nombre) && vacio(contacto.telefono) ? null : { ...contacto },
    },
    apoderado: enviaApoderado ? { ...apoderado, correo: oNulo(apoderado.correo) } : null,
    ...(pasaASerMenor && campos.confirmacion ? { confirmacionDelApoderado: { version: textos } } : {}),
  };
}

export const MENSAJE_CONFIRMACION = 'Para guardar, el apoderado tiene que leer y aceptar los textos.';
const DATO_OBLIGATORIO = 'Este dato es obligatorio.';

function valorEn(campos: unknown, ruta: string): unknown {
  let actual = campos;
  for (const parte of ruta.split('.')) {
    if (typeof actual !== 'object' || actual === null) return undefined;
    actual = (actual as Record<string, unknown>)[parte];
  }
  return actual;
}

/** Los errores por campo (`alumno.dni`), en el orden en que salen en la página; un objeto vacío si se puede enviar. */
export function validarDatos(campos: CamposDatos, datos: DatosDelAlumno): Errores {
  const { menor, pasaASerMenor } = situacionDe(campos, datos);
  const cuerpo = cuerpoDe(campos, datos);
  const resultado = editarDatosAlumnoSchema.safeParse(cuerpo);
  const errores: Errores = resultado.success ? {} : erroresDeEsquema(resultado.error);
  for (const ruta of Object.keys(errores)) {
    const valor = valorEn(cuerpo, ruta);
    if (typeof valor === 'string' && vacio(valor)) errores[ruta] = DATO_OBLIGATORIO;
  }
  if (errores['apoderado.parentesco'] && vacio(campos.apoderado.parentesco)) {
    errores['apoderado.parentesco'] = 'Elige una opción.';
  }
  if (!('alumno.fechaNacimiento' in errores)) {
    const mensaje = validarFechaNacimiento(campos.alumno.fechaNacimiento, datos.hoy);
    if (mensaje) errores['alumno.fechaNacimiento'] = mensaje;
  }
  const contacto = contactoVigente(campos, menor);
  if (menor && vacio(contacto.nombre) && vacio(contacto.telefono)) {
    errores['fichaMedica.contactoEmergencia'] = MENSAJE_CONTACTO_DEL_MENOR;
  }
  if (vacio(contacto.nombre) && !vacio(contacto.telefono)) {
    errores['fichaMedica.contactoEmergencia.nombre'] = 'Completa también el nombre del contacto.';
  } else if (vacio(contacto.telefono) && !vacio(contacto.nombre)) {
    errores['fichaMedica.contactoEmergencia.telefono'] = 'Completa también el celular del contacto.';
  }
  const apoderado = cuerpo.apoderado;
  if (apoderado && !('apoderado.dni' in errores) && apoderado.dni.trim() === campos.alumno.dni.trim()) {
    errores['apoderado.dni'] = 'El DNI del apoderado no puede ser el del alumno.';
  }
  if (pasaASerMenor && !campos.confirmacion) errores['confirmacion'] = MENSAJE_CONFIRMACION;
  return errores;
}
