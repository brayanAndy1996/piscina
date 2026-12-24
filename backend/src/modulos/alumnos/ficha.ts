import { type FichaMedicaDelEntrenador, type FichaMedicaVisible, tieneAvisoMedico } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Lecturas de la ficha del alumno (spec 012; RN-21, DR-1, DR-6), sin Nest, con la `tx` de quien llama: filas crudas que cada servicio recorta a su esquema. Solo lectura, sin
 * bloqueos. Quien llama ya comprobó que el alumno se puede mostrar (`leerAlumnoVisible` o la ficha de recepción).
 */

/** La fila de `apoderados` con todo lo que guarda la inscripción; el servicio elige qué muestra. */
export interface FilaDelApoderado {
  readonly nombres: string;
  readonly apellidos: string;
  readonly dni: string;
  readonly telefono: string;
  readonly parentesco: 'PADRE' | 'MADRE' | 'OTRO_APODERADO';
  readonly correo: string | null;
}

interface FilaDeFichaMedica {
  tipo_sangre: FichaMedicaVisible['tipoSangre'];
  alergias: string | null;
  enfermedades: string | null;
  medicamentos: string | null;
  seguro: string | null;
  contacto_nombre: string | null;
  contacto_telefono: string | null;
}

/** La ficha médica del alumno tal como la ve recepción, o `null` si no tiene (el alumno sin ficha de una inscripción anterior). */
export async function leerFichaMedica(tx: TransaccionAcademia, alumnoId: string): Promise<FichaMedicaVisible | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeFichaMedica[]>`
    SELECT tipo_sangre::text AS tipo_sangre, alergias, enfermedades, medicamentos, seguro,
           contacto_emergencia_nombre AS contacto_nombre, contacto_emergencia_telefono AS contacto_telefono
      FROM fichas_medicas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid`;
  const fila = filas[0];
  if (fila === undefined) return null;
  return {
    tipoSangre: fila.tipo_sangre,
    alergias: fila.alergias,
    enfermedades: fila.enfermedades,
    medicamentos: fila.medicamentos,
    seguro: fila.seguro,
    // Opcional desde el lote 029: el CHECK de la base garantiza que van los dos o ninguno.
    contactoEmergencia:
      fila.contacto_nombre !== null && fila.contacto_telefono !== null
        ? { nombre: fila.contacto_nombre, telefono: fila.contacto_telefono }
        : null,
  };
}

/** Lo único de la ficha médica que ve el entrenador (041a, criterio 3): la base ni siquiera lee el tipo de sangre, el seguro o el contacto. */
export async function leerDatosMedicosDelEntrenador(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<FichaMedicaDelEntrenador | null> {
  const filas = await tx.cliente.$queryRaw<FichaMedicaDelEntrenador[]>`
    SELECT alergias, enfermedades, medicamentos
      FROM fichas_medicas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid`;
  return filas[0] ?? null;
}

/** Del apoderado, solo el nombre (041a, criterio 3): ni teléfono, parentesco, DNI o correo. */
export async function leerNombreDelApoderado(
  tx: TransaccionAcademia,
  alumnoId: string,
): Promise<{ readonly nombres: string; readonly apellidos: string } | null> {
  const filas = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
    SELECT nombres, apellidos
      FROM apoderados
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid`;
  return filas[0] ?? null;
}

/** El apoderado del alumno (solo los menores lo tienen), o `null`. */
export async function leerApoderado(tx: TransaccionAcademia, alumnoId: string): Promise<FilaDelApoderado | null> {
  const filas = await tx.cliente.$queryRaw<FilaDelApoderado[]>`
    SELECT nombres, apellidos, dni, telefono, parentesco::text AS parentesco, correo
      FROM apoderados
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid`;
  return filas[0] ?? null;
}

/**
 * Los alumnos de la lista con aviso médico (criterio 13; DT-11): una sola sentencia con los tres textos, que no sale de aquí: solo queda el conjunto de ids para los que
 * `tieneAvisoMedico` es verdadero. Los alumnos sin ficha no están en el conjunto.
 */
export async function leerAlumnosConAvisoMedico(
  tx: TransaccionAcademia,
  alumnoIds: readonly string[],
): Promise<Set<string>> {
  if (alumnoIds.length === 0) return new Set();
  const filas = await tx.cliente.$queryRaw<
    { alumno_id: string; alergias: string | null; enfermedades: string | null; medicamentos: string | null }[]
  >`
    SELECT alumno_id::text AS alumno_id, alergias, enfermedades, medicamentos
      FROM fichas_medicas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ANY(${[...alumnoIds]}::uuid[])`;
  return new Set(filas.filter((fila) => tieneAvisoMedico(fila)).map((fila) => fila.alumno_id));
}
