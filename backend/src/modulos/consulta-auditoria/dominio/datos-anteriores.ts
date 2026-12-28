import { type DatoAnterior, NOMBRE_GRADO_COLEGIO, NOMBRE_PARENTESCO } from '@aquagestion/contratos';
import { CAMPOS_EDITABLES_EN_PALABRAS } from './datos';
import { esObjeto, fechaEnPalabras, NO_SE_PUEDE_MOSTRAR, type Objeto } from './formato';

/**
 * «Ver datos anteriores» en palabras (spec 036, criterio 23; P-1). Puro. Recorre la lista de los 21 campos conocidos, no lo guardado: lo que no está en ella no
 * sale. Los valores llegan ya sin salud (los calcula la base); que un dato de salud cambió se sabe por los nombres de `campos` que guardó la auditoría.
 */

/** Los de salud (spec, «Dato de salud»): nunca llevan valor, aunque llegara uno. */
const DE_SALUD: ReadonlySet<string> = new Set(
  ['tipoSangre', 'enfermedades', 'alergias', 'medicamentos', 'seguro'].map((campo) => `fichaMedica.${campo}`),
);

/** Los campos de una lista cerrada o con formato propio; los demás son el texto que se escribió. */
const FORMATOS: Readonly<Record<string, (valor: string) => string | null>> = {
  'alumno.fechaNacimiento': (valor) => fechaEnPalabras(valor),
  'alumno.gradoColegio': (valor) => palabraDe(NOMBRE_GRADO_COLEGIO, valor),
  'apoderado.parentesco': (valor) => palabraDe(NOMBRE_PARENTESCO, valor),
};

function palabraDe(palabras: Readonly<Record<string, string>>, codigo: string): string | null {
  return Object.hasOwn(palabras, codigo) ? (palabras[codigo] ?? null) : null;
}

/** Vacío es `null`; lo que no tiene la forma esperada, «No se puede mostrar». */
function valorEnPalabras(campo: string, valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === '') return null;
  if (typeof valor !== 'string') return NO_SE_PUEDE_MOSTRAR;
  const formato = FORMATOS[campo];
  return formato === undefined ? valor : (formato(valor) ?? NO_SE_PUEDE_MOSTRAR);
}

export interface EdicionGuardada {
  /** `datos_despues.campos` del registro: solo nombres. */
  readonly campos: unknown;
  readonly antes: unknown;
  readonly despues: unknown;
}

export function describirDatosAnteriores({ campos, antes, despues }: EdicionGuardada): DatoAnterior[] {
  const nombrados: ReadonlySet<unknown> = new Set(Array.isArray(campos) ? campos : []);
  const anteriores: Objeto = esObjeto(antes) ? antes : {};
  const nuevos: Objeto = esObjeto(despues) ? despues : {};
  return Object.entries(CAMPOS_EDITABLES_EN_PALABRAS).flatMap(([campo, dato]): DatoAnterior[] => {
    if (DE_SALUD.has(campo)) return nombrados.has(campo) ? [{ dato, reservado: true }] : [];
    if (!Object.hasOwn(anteriores, campo) && !Object.hasOwn(nuevos, campo)) return [];
    return [{ dato, antes: valorEnPalabras(campo, anteriores[campo]), despues: valorEnPalabras(campo, nuevos[campo]) }];
  });
}
