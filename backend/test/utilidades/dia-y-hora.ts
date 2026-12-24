// spec: 038-cupo-por-hora (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 1 y 6; D-43 punto 10): las matrículas se siembran sin las columnas que borra la migración (`es_proporcional`, `clases_por_mes_plan` y las del descuento).
import { randomUUID } from 'node:crypto';
import { ejecutarComo } from './base-datos';
import { insertarFila } from './inscripciones';

/**
 * Ayudas de las pruebas nuevas de la 038a: poner el horario (día, hora y nivel) de una matrícula, también en un día y una hora sin clase, y leer lo que
 * queda guardado en el horario, las asistencias y las faltas. Solo SQL y los contratos públicos de la especificación: nada de la implementación.
 */

export type Nivel = 'BASICO' | 'INTERMEDIO' | 'AVANZADO';

export interface FilaPedida {
  /** 1 (lunes) a 6 (sábado). */
  dia: number;
  /** `HH:MM`. */
  hora: string;
  nivel?: Nivel;
  agregadaEn?: Date | null;
}

export interface FilaGuardada {
  dia: number;
  hora: string;
  nivel: Nivel;
  agregada_en: string | null;
}

/** Deja el horario de la matrícula (que debe estar `RESERVADA` o `VIGENTE`) con exactamente estas filas, como dueño de las tablas. */
export async function ponerHorario(
  academiaId: string,
  matriculaId: string,
  filas: readonly FilaPedida[],
): Promise<void> {
  await ejecutarComo(
    'propietario',
    'DELETE FROM matricula_horarios WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
    [academiaId, matriculaId],
    { academiaId },
  );
  for (const fila of filas) {
    await insertarFila('propietario', 'matricula_horarios', academiaId, {
      matricula_id: matriculaId,
      dia_semana: fila.dia,
      hora_inicio: fila.hora,
      nivel: fila.nivel ?? 'BASICO',
      agregada_en: fila.agregadaEn ?? null,
    });
  }
}

/** Las filas del horario de una matrícula, por día y hora (`agregada_en` en ISO). */
export async function filasDelHorario(academiaId: string, matriculaId: string): Promise<FilaGuardada[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT dia_semana AS dia, to_char(hora_inicio, 'HH24:MI') AS hora, nivel::text AS nivel, agregada_en
       FROM matricula_horarios WHERE academia_id = $1::uuid AND matricula_id = $2::uuid ORDER BY dia_semana, hora_inicio`,
    [academiaId, matriculaId],
    { academiaId },
  );
  return (rows as (Omit<FilaGuardada, 'agregada_en'> & { agregada_en: Date | null })[]).map((fila) => ({
    ...fila,
    agregada_en: fila.agregada_en?.toISOString() ?? null,
  }));
}

export interface FilaDeLaVista {
  matricula_id: string;
  dia: number;
  hora: string;
  hora_fin: string;
  nivel: Nivel;
  clase_id: string | null;
  entrenador_id: string | null;
}

/** Las filas de `horarios_con_clase` de una matrícula. */
export async function vistaDe(academiaId: string, matriculaId: string): Promise<FilaDeLaVista[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT matricula_id, dia_semana AS dia, to_char(hora_inicio, 'HH24:MI') AS hora, to_char(hora_fin, 'HH24:MI') AS hora_fin,
            nivel::text AS nivel, clase_id, entrenador_id
       FROM horarios_con_clase WHERE academia_id = $1::uuid AND matricula_id = $2::uuid ORDER BY dia_semana, hora_inicio`,
    [academiaId, matriculaId],
    { academiaId },
  );
  return rows as FilaDeLaVista[];
}

/** Otra matrícula `VIGENTE` del mismo alumno, de diciembre de 2026 y sin horario (el horario se pone con `ponerHorario`). */
export async function sembrarMatriculaDeDiciembre(
  academiaId: string,
  alumnoId: string,
  planId: string,
): Promise<string> {
  const id = randomUUID();
  const creado = new Date('2026-11-11T15:00:00.000Z');
  await insertarFila('propietario', 'matriculas', academiaId, {
    id,
    alumno_id: alumnoId,
    plan_id: planId,
    anio: 2026,
    mes: 12,
    fecha_inicio: '2026-12-01',
    fecha_fin: '2026-12-31',
    clases_totales: 12,
    clases_usadas: 0,
    precio_plan: '120.00',
    monto_calculado: '120.00',
    estado: 'VIGENTE',
    reserva_vence_en: null,
    creado_en: creado,
    actualizado_en: creado,
  });
  return id;
}

export interface SesionGuardada {
  alumno_id: string;
  clase_id: string | null;
  nivel: string | null;
  hora: string | null;
  fecha: string;
  tipo: string;
}

/** Las asistencias (con su tipo) de la academia, con `nivel` y `hora_inicio` (criterio 6). */
export async function sesionesAsistidas(academiaId: string): Promise<SesionGuardada[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT alumno_id, clase_id, nivel::text AS nivel, to_char(hora_inicio, 'HH24:MI') AS hora, fecha::text AS fecha, tipo::text AS tipo
       FROM asistencias WHERE academia_id = $1::uuid ORDER BY fecha, hora_inicio, alumno_id`,
    [academiaId],
    { academiaId },
  );
  return rows as SesionGuardada[];
}

/** Las faltas de la academia, con `nivel` y `hora_inicio` (criterio 6). */
export async function sesionesFaltadas(academiaId: string): Promise<Omit<SesionGuardada, 'tipo'>[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT alumno_id, clase_id, nivel::text AS nivel, to_char(hora_inicio, 'HH24:MI') AS hora, fecha::text AS fecha
       FROM inasistencias WHERE academia_id = $1::uuid ORDER BY fecha, hora_inicio, alumno_id`,
    [academiaId],
    { academiaId },
  );
  return rows as Omit<SesionGuardada, 'tipo'>[];
}

/** Todas las columnas de las asistencias y faltas de la academia, para comprobar que nada las reescribe (criterio 9). */
export async function instantaneaDeLoRegistrado(academiaId: string): Promise<string> {
  const leer = async (tabla: 'asistencias' | 'inasistencias') =>
    (
      await ejecutarComo(
        'propietario',
        `SELECT * FROM ${tabla} WHERE academia_id = $1::uuid ORDER BY id`,
        [academiaId],
        { academiaId },
      )
    ).rows as unknown[];
  return JSON.stringify([await leer('asistencias'), await leer('inasistencias')]);
}
