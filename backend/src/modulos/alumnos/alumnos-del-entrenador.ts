import type { NivelNatacion } from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import { alumnoNoEncontrado } from './errores';

/**
 * «Sus alumnos» (spec 012, criterios 1 y 2; RN-18, DR-2, DR-4; DT-3): la única fuente de quiénes son los alumnos de un entrenador. El horario, la ficha y la asistencia del
 * entrenador deciden con estas funciones y con ninguna consulta aparte; las historias que dejen al entrenador leer o escribir algo de un alumno (013, 014) también.
 *
 * - **Clases del entrenador:** las de la academia de `tx` con `entrenador_id` igual al entrenador y `activo`, tal como están ahora (no hay historial de asignaciones).
 * - **Alumno del entrenador:** un alumno de la academia, que no es `CLIENTE` ni `INACTIVO`, con una matrícula `VIGENTE` del mes pedido (M, de Lima) con al menos una fila de su
 *   horario unida a una clase del entrenador (vista `horarios_con_clase`, 038a: un horario sin clase no es de ningún entrenador). No lo es quien tiene la matrícula `RESERVADA` (reserva de 24 horas o pago en verificación), `CANCELADA` o `FINALIZADA`, ni quien solo
 *   tiene otro mes. M sale de «ahora», no de `alumnos.estado`.
 *
 * Dos capas, como pide la D-23: el `WHERE` filtra la academia de la transacción y el entrenador que recibe quien llama (la sesión), y la RLS de las cuatro tablas vuelve a
 * filtrar la academia. El filtro por entrenador vive solo aquí (DT-5). Solo lectura, sin bloqueos.
 */

export interface ClaseDelEntrenador {
  readonly id: string;
  readonly nivel: NivelNatacion;
  readonly diaSemana: number;
  /** `HH:MM`. */
  readonly horaInicio: string;
  readonly horaFin: string;
}

/** Un alumno del entrenador en una de sus clases (una fila por alumno y clase). Las fechas van como texto `AAAA-MM-DD`, sin zona. */
export interface AlumnoDelEntrenadorEnClase {
  readonly alumnoId: string;
  readonly clase: ClaseDelEntrenador;
  readonly nombres: string;
  readonly apellidos: string;
  readonly nivel: NivelNatacion;
  readonly fechaNacimiento: string;
}

/** El mes de las matrículas que cuentan (M): año y mes de Lima. */
export interface MesDelEntrenador {
  readonly anio: number;
  readonly mes: number;
}

interface FilaDeClase {
  id: string;
  nivel: NivelNatacion;
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
}

interface FilaDeAlumnoEnClase extends FilaDeClase {
  alumno_id: string;
  nombres: string;
  apellidos: string;
  alumno_nivel: NivelNatacion;
  fecha_nacimiento: string;
}

function aClase(fila: FilaDeClase): ClaseDelEntrenador {
  return {
    id: fila.id,
    nivel: fila.nivel,
    diaSemana: fila.dia_semana,
    horaInicio: fila.hora_inicio,
    horaFin: fila.hora_fin,
  };
}

/** Las clases activas del entrenador, por día, hora de inicio e id. */
export async function leerClasesDelEntrenador(
  tx: TransaccionAcademia,
  entrenadorId: string,
): Promise<ClaseDelEntrenador[]> {
  if (!PATRON_UUID.test(entrenadorId)) return [];
  const filas = await tx.cliente.$queryRaw<FilaDeClase[]>`
    SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
           to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin
      FROM clases c
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.entrenador_id = ${entrenadorId}::uuid AND c.activo
     ORDER BY c.dia_semana, c.hora_inicio, c.id`;
  return filas.map(aClase);
}

/**
 * La sentencia común de «alumno del entrenador»: una fila por alumno y clase del entrenador. Con `alumnoId` solo ese alumno (la ficha); sin él, todos (el horario). Los alumnos
 * van por apellidos, nombres e id; las clases de cada uno, por día, hora e id.
 */
function leerFilas(
  tx: TransaccionAcademia,
  entrenadorId: string,
  mes: MesDelEntrenador,
  alumnoId: string | null,
): Promise<FilaDeAlumnoEnClase[]> {
  return tx.cliente.$queryRaw<FilaDeAlumnoEnClase[]>`
    SELECT a.id::text AS alumno_id, a.nombres, a.apellidos, a.nivel::text AS alumno_nivel,
           to_char(a.fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento,
           c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana,
           to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(c.hora_fin, 'HH24:MI') AS hora_fin
      FROM horarios_con_clase h
      JOIN clases c            ON c.academia_id = h.academia_id AND c.id = h.clase_id
      JOIN matriculas m        ON m.academia_id = h.academia_id AND m.id = h.matricula_id
      JOIN alumnos a           ON a.academia_id = m.academia_id AND a.id = m.alumno_id
     WHERE h.academia_id = ${tx.academiaId}::uuid AND h.entrenador_id = ${entrenadorId}::uuid
       AND m.anio = ${mes.anio}::smallint AND m.mes = ${mes.mes}::smallint AND m.estado = 'VIGENTE'
       AND a.estado NOT IN ('CLIENTE', 'INACTIVO')
       AND (${alumnoId}::uuid IS NULL OR a.id = ${alumnoId}::uuid)
     ORDER BY a.apellidos, a.nombres, a.id, c.dia_semana, c.hora_inicio, c.id`;
}

/** Los alumnos del entrenador en cada una de sus clases del mes M, por apellidos, nombres e id (el horario, criterios 1 y 10). */
export async function leerAlumnosDelEntrenador(
  tx: TransaccionAcademia,
  entrenadorId: string,
  mes: MesDelEntrenador,
): Promise<AlumnoDelEntrenadorEnClase[]> {
  if (!PATRON_UUID.test(entrenadorId)) return [];
  const filas = await leerFilas(tx, entrenadorId, mes, null);
  return filas.map((fila) => ({
    alumnoId: fila.alumno_id,
    clase: aClase(fila),
    nombres: fila.nombres,
    apellidos: fila.apellidos,
    nivel: fila.alumno_nivel,
    fechaNacimiento: fila.fecha_nacimiento,
  }));
}

/** Un alumno del entrenador: lo que las rutas de la ficha y de la asistencia necesitan de él. */
export interface AlumnoDelEntrenador {
  readonly id: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly nivel: NivelNatacion;
  readonly fechaNacimiento: string;
  readonly fotoClave: string | null;
  /** Las clases del entrenador que el alumno tiene en su matrícula de M, por día y hora. */
  readonly clases: readonly ClaseDelEntrenador[];
  /** Los ids de todas las clases activas del entrenador: con ellos se filtra la asistencia del alumno (DR-3). */
  readonly claseIdsDelEntrenador: readonly string[];
}

/**
 * El alumno de un id si es alumno del entrenador (criterios 1, 2 y 5; DT-8). Un id que no es UUID no se consulta. Todo lo que no se puede mostrar (no existe, es de otra academia,
 * es un cliente o un inactivo, es de otro entrenador, lo fue en M−1 o lo será en M+1) es el mismo 404 de la 008 (`alumnoNoEncontrado`).
 */
export async function leerAlumnoDelEntrenador(
  tx: TransaccionAcademia,
  entrenadorId: string,
  alumnoId: string,
  mes: MesDelEntrenador,
): Promise<AlumnoDelEntrenador> {
  if (!PATRON_UUID.test(alumnoId) || !PATRON_UUID.test(entrenadorId)) throw alumnoNoEncontrado();
  const filas = await leerFilas(tx, entrenadorId, mes, alumnoId);
  const primera = filas[0];
  if (primera === undefined) throw alumnoNoEncontrado();
  const clases = await leerClasesDelEntrenador(tx, entrenadorId);
  // La foto solo se lee de la ficha de un alumno (DT-12), no en la lista del horario.
  const fotos = await tx.cliente.$queryRaw<{ foto_clave: string | null }[]>`
    SELECT foto_clave FROM alumnos WHERE academia_id = ${tx.academiaId}::uuid AND id = ${primera.alumno_id}::uuid`;
  return {
    id: primera.alumno_id,
    nombres: primera.nombres,
    apellidos: primera.apellidos,
    nivel: primera.alumno_nivel,
    fechaNacimiento: primera.fecha_nacimiento,
    fotoClave: fotos[0]?.foto_clave ?? null,
    clases: filas.map(aClase),
    claseIdsDelEntrenador: clases.map((clase) => clase.id),
  };
}
