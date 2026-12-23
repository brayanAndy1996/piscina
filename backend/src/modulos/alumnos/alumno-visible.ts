import type { NivelNatacion } from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { alumnoNoEncontrado } from './errores';

/**
 * El «alumno visible» para el entrenador (spec 041a, criterio 2; D-43, RN-05, DT-3): cualquier alumno de la academia de `tx` que no es `CLIENTE` (sin pago confirmado todavía no es
 * alumno) ni `INACTIVO`; incluye al que tiene la mensualidad vencida. Lo usan la ficha, las evaluaciones, la recomendación, los comentarios y «Mis propuestas» del entrenador; el horario y
 * la asistencia siguen siendo de sus clases (`leerAlumnoDelEntrenador`, sin cambios). Una escritura bloquea la fila del alumno **antes** de llamarla, así decide con lo confirmado.
 */
export interface AlumnoVisible {
  readonly id: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly nivel: NivelNatacion;
  /** `AAAA-MM-DD`, sin zona. */
  readonly fechaNacimiento: string;
  readonly fotoClave: string | null;
}

interface FilaDelAlumno {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
  fecha_nacimiento: string;
  foto_clave: string | null;
}

/** El alumno de un id si es visible; si no (no es UUID, no existe, es de otra academia, es cliente o inactivo), el mismo 404 de la 008. */
export async function leerAlumnoVisible(tx: TransaccionAcademia, alumnoId: string): Promise<AlumnoVisible> {
  if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
  const filas = await tx.cliente.$queryRaw<FilaDelAlumno[]>`
    SELECT id::text AS id, nombres, apellidos, nivel::text AS nivel, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, foto_clave
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado NOT IN ('CLIENTE', 'INACTIVO')`;
  const fila = filas[0];
  if (fila === undefined) throw alumnoNoEncontrado();
  return {
    id: fila.id,
    nombres: fila.nombres,
    apellidos: fila.apellidos,
    nivel: fila.nivel,
    fechaNacimiento: fila.fecha_nacimiento,
    fotoClave: fila.foto_clave,
  };
}
