import { createHash } from 'node:crypto';
import { type EditarDatosAlumno, esMenorDeEdad, validarFechaNacimiento } from '@aquagestion/contratos';

/**
 * La edición de los datos del alumno (spec 042), sin base ni Nest: qué cambió, la versión de lo guardado y las reglas que dependen de hoy.
 * Una sola función de comparación da la respuesta (`cambios`), la auditoría (`campos`) y el historial, así no pueden decir cosas distintas.
 */

/** Los datos editables con la forma del `GET` y del cuerpo del `PUT`, ya normalizados. */
export type DatosEditables = Pick<EditarDatosAlumno, 'alumno' | 'fichaMedica' | 'apoderado'>;

const CAMPOS_DEL_ALUMNO = [
  'dni',
  'nombres',
  'apellidos',
  'fechaNacimiento',
  'telefono',
  'correo',
  'direccion',
  'gradoColegio',
] as const;
const CAMPOS_MEDICOS = ['tipoSangre', 'enfermedades', 'alergias', 'medicamentos', 'seguro'] as const;
const CAMPOS_DEL_CONTACTO = ['nombre', 'telefono'] as const;
const CAMPOS_DEL_APODERADO = ['nombres', 'apellidos', 'dni', 'telefono', 'parentesco', 'correo'] as const;

/** Cada dato por su nombre (`alumno.dni`, `fichaMedica.contactoEmergencia.nombre`), en orden fijo; lo que falta es `null`. */
function aplanar({ alumno, fichaMedica, apoderado }: DatosEditables): [campo: string, valor: string | null][] {
  return [
    ...CAMPOS_DEL_ALUMNO.map((c): [string, string | null] => [`alumno.${c}`, alumno[c]]),
    ...CAMPOS_MEDICOS.map((c): [string, string | null] => [`fichaMedica.${c}`, fichaMedica[c]]),
    ...CAMPOS_DEL_CONTACTO.map((c): [string, string | null] => [
      `fichaMedica.contactoEmergencia.${c}`,
      fichaMedica.contactoEmergencia?.[c] ?? null,
    ]),
    ...CAMPOS_DEL_APODERADO.map((c): [string, string | null] => [`apoderado.${c}`, apoderado?.[c] ?? null]),
  ];
}

export interface Comparacion {
  /** Los nombres de los campos que cambiaron. */
  readonly campos: string[];
  /** Los valores de antes y de después, solo de esos campos. */
  readonly antes: Record<string, string | null>;
  readonly despues: Record<string, string | null>;
}

/** Qué cambió entre `antes` y `despues`. Un apoderado agregado o quitado cuenta entero, también sus datos vacíos (criterio 26). */
export function compararDatos(antes: DatosEditables, despues: DatosEditables): Comparacion {
  const apoderadoEntero = (antes.apoderado === null) !== (despues.apoderado === null);
  const nuevos = new Map(aplanar(despues));
  const resultado: Comparacion = { campos: [], antes: {}, despues: {} };
  for (const [campo, anterior] of aplanar(antes)) {
    const nuevo = nuevos.get(campo) ?? null;
    if (anterior === nuevo && !(apoderadoEntero && campo.startsWith('apoderado.'))) continue;
    resultado.campos.push(campo);
    resultado.antes[campo] = anterior;
    resultado.despues[campo] = nuevo;
  }
  return resultado;
}

/** La `version` de los datos: la huella SHA-256 de todo lo editable tal como está guardado (DT-4). */
export function huellaDe(datos: DatosEditables): string {
  const texto = JSON.stringify([datos.apoderado !== null, aplanar(datos)]);
  return createHash('sha256').update(texto).digest('hex');
}

export interface ReglasDeHoy {
  readonly errores: { campo: string; mensaje: string }[];
  /** Con la fecha guardada hoy es mayor de edad y con la enviada hoy es menor (criterio 22). */
  readonly pasaASerMenor: boolean;
}

/**
 * Las reglas que dependen de la fecha de hoy en Lima (criterios 21 a 24): la fecha de nacimiento, el apoderado y el contacto de un menor, el
 * apoderado que no se agrega a un mayor y la confirmación, que va si y solo si la persona pasa a ser menor.
 */
export function reglasDeHoy(
  antes: DatosEditables,
  despues: DatosEditables,
  hoy: string,
  conConfirmacion: boolean,
): ReglasDeHoy {
  const errores: ReglasDeHoy['errores'] = [];
  const problemaDeFecha = validarFechaNacimiento(despues.alumno.fechaNacimiento, hoy);
  if (problemaDeFecha !== null) {
    errores.push({ campo: 'alumno.fechaNacimiento', mensaje: problemaDeFecha });
    return { errores, pasaASerMenor: false };
  }
  const menor = esMenorDeEdad(despues.alumno.fechaNacimiento, hoy);
  const pasaASerMenor = menor && !esMenorDeEdad(antes.alumno.fechaNacimiento, hoy);
  if (menor && despues.apoderado === null) {
    errores.push({ campo: 'apoderado', mensaje: 'Una persona menor de edad necesita los datos de su apoderado.' });
  }
  if (menor && despues.fichaMedica.contactoEmergencia === null) {
    errores.push({
      campo: 'fichaMedica.contactoEmergencia',
      mensaje: 'Para una persona menor de edad, el contacto de emergencia es obligatorio; puede ser su apoderado.',
    });
  }
  if (!menor && antes.apoderado === null && despues.apoderado !== null) {
    errores.push({ campo: 'apoderado', mensaje: 'Solo las personas menores de edad llevan apoderado.' });
  }
  if (pasaASerMenor && !conConfirmacion) {
    errores.push({
      campo: 'confirmacionDelApoderado',
      mensaje: 'Confirma que el apoderado leyó y aceptó los textos para menores de edad.',
    });
  }
  if (!pasaASerMenor && conConfirmacion) {
    errores.push({
      campo: 'confirmacionDelApoderado',
      mensaje: 'La confirmación del apoderado solo va cuando la persona pasa a ser menor de edad.',
    });
  }
  return { errores, pasaASerMenor };
}
