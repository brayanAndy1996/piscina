import type { CampoDeLaEvaluacion, GuardarEvaluacion, NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Las versiones de la evaluación que envía un entrenador (`propuestas_evaluacion`; spec 041a, criterios 12 a 16 y 27), sin Nest, con la `tx` de quien llama. `evaluaciones` solo tiene lo
 * confirmado: nada de aquí se lee como si lo estuviera. Quien escribe ya bloqueó la fila del alumno con `FOR UPDATE`, así las versiones de un alumno se ordenan.
 */

/** Los estados de una versión de la evaluación (`ANULADA` es solo de los comentarios). */
export type EstadoDePropuesta = 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'REEMPLAZADA';

export interface PropuestaLeida {
  readonly id: string;
  readonly alumnoId: string;
  readonly entrenadorId: string;
  readonly anio: number;
  readonly mes: number;
  readonly crol: NivelNatacion | null;
  readonly espalda: NivelNatacion | null;
  readonly pecho: NivelNatacion | null;
  readonly mariposa: NivelNatacion | null;
  readonly resistencia: NivelNatacion | null;
  readonly respiracion: NivelNatacion | null;
  readonly tiempo25m: number | null;
  readonly tiempo50m: number | null;
  readonly observaciones: string | null;
  readonly estado: EstadoDePropuesta;
  readonly motivoRechazo: string | null;
  readonly creadaEn: Date;
}

interface FilaDePropuesta {
  id: string;
  alumno_id: string;
  entrenador_id: string;
  anio: number;
  mes: number;
  crol: NivelNatacion | null;
  espalda: NivelNatacion | null;
  pecho: NivelNatacion | null;
  mariposa: NivelNatacion | null;
  resistencia: NivelNatacion | null;
  respiracion: NivelNatacion | null;
  tiempo25m: number | null;
  tiempo50m: number | null;
  observaciones: string | null;
  estado: EstadoDePropuesta;
  motivo_rechazo: string | null;
  creada_en: Date;
}

function propuestaLeida(fila: FilaDePropuesta): PropuestaLeida {
  return {
    id: fila.id,
    alumnoId: fila.alumno_id,
    entrenadorId: fila.entrenador_id,
    anio: fila.anio,
    mes: fila.mes,
    crol: fila.crol,
    espalda: fila.espalda,
    pecho: fila.pecho,
    mariposa: fila.mariposa,
    resistencia: fila.resistencia,
    respiracion: fila.respiracion,
    tiempo25m: fila.tiempo25m,
    tiempo50m: fila.tiempo50m,
    observaciones: fila.observaciones,
    estado: fila.estado,
    motivoRechazo: fila.motivo_rechazo,
    creadaEn: fila.creada_en,
  };
}

interface AlumnoYMes {
  readonly alumnoId: string;
  readonly entrenadorId: string;
  readonly anio: number;
  readonly mes: number;
}

/**
 * La última versión del entrenador para ese alumno y mes que no fue reemplazada (criterio 27), o `null`. La pendiente, si la hay, es siempre la más nueva (solo se resuelve lo pendiente);
 * entre resueltas, la que se escribió después.
 */
export async function leerUltimaPropuestaDelMes(
  tx: TransaccionAcademia,
  { alumnoId, entrenadorId, anio, mes }: AlumnoYMes,
): Promise<PropuestaLeida | null> {
  const filas = await tx.cliente.$queryRaw<FilaDePropuesta[]>`
    SELECT id::text AS id, alumno_id::text AS alumno_id, entrenador_id::text AS entrenador_id, anio::int AS anio, mes::int AS mes,
           nivel_crol::text AS crol, nivel_espalda::text AS espalda, nivel_pecho::text AS pecho, nivel_mariposa::text AS mariposa,
           resistencia::text AS resistencia, respiracion::text AS respiracion, tiempo_25m_cs AS tiempo25m, tiempo_50m_cs AS tiempo50m,
           observaciones, estado::text AS estado, motivo_rechazo, creado_en AS creada_en
      FROM propuestas_evaluacion
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND entrenador_id = ${entrenadorId}::uuid
       AND anio = ${anio}::smallint AND mes = ${mes}::smallint AND estado <> 'REEMPLAZADA'
     ORDER BY (estado = 'PENDIENTE') DESC, creado_en DESC, resuelta_en DESC, id DESC
     LIMIT 1`;
  const fila = filas[0];
  return fila === undefined ? null : propuestaLeida(fila);
}

/** Una versión por id, con `FOR UPDATE` (para resolverla, después de bloquear a su alumno), o `null`. El id tiene que ser un UUID. */
export async function leerPropuestaParaResolver(tx: TransaccionAcademia, id: string): Promise<PropuestaLeida | null> {
  const filas = await tx.cliente.$queryRaw<FilaDePropuesta[]>`
    SELECT id::text AS id, alumno_id::text AS alumno_id, entrenador_id::text AS entrenador_id, anio::int AS anio, mes::int AS mes,
           nivel_crol::text AS crol, nivel_espalda::text AS espalda, nivel_pecho::text AS pecho, nivel_mariposa::text AS mariposa,
           resistencia::text AS resistencia, respiracion::text AS respiracion, tiempo_25m_cs AS tiempo25m, tiempo_50m_cs AS tiempo50m,
           observaciones, estado::text AS estado, motivo_rechazo, creado_en AS creada_en
      FROM propuestas_evaluacion
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
       FOR UPDATE`;
  const fila = filas[0];
  return fila === undefined ? null : propuestaLeida(fila);
}

/** Deja `REEMPLAZADA` la versión que el entrenador sustituye. */
export async function reemplazarPropuesta(tx: TransaccionAcademia, id: string, ahora: Date): Promise<void> {
  await tx.cliente.$executeRaw`
    UPDATE propuestas_evaluacion SET estado = 'REEMPLAZADA', actualizado_en = ${ahora}::timestamptz
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND estado = 'PENDIENTE'`;
}

/** Crea una versión `PENDIENTE`. El único parcial impide dos pendientes del mismo alumno, mes y entrenador. */
export async function insertarPropuesta(
  tx: TransaccionAcademia,
  { alumnoId, entrenadorId, anio, mes }: AlumnoYMes,
  datos: Pick<GuardarEvaluacion, CampoDeLaEvaluacion>,
  ahora: Date,
): Promise<void> {
  await tx.cliente.$executeRaw`
    INSERT INTO propuestas_evaluacion (academia_id, alumno_id, entrenador_id, anio, mes, nivel_crol, nivel_espalda, nivel_pecho, nivel_mariposa,
                                       resistencia, respiracion, tiempo_25m_cs, tiempo_50m_cs, observaciones, estado, creado_en, actualizado_en)
    VALUES (${tx.academiaId}::uuid, ${alumnoId}::uuid, ${entrenadorId}::uuid, ${anio}::smallint, ${mes}::smallint,
            ${datos.crol}::nivel_natacion, ${datos.espalda}::nivel_natacion, ${datos.pecho}::nivel_natacion, ${datos.mariposa}::nivel_natacion,
            ${datos.resistencia}::nivel_natacion, ${datos.respiracion}::nivel_natacion, ${datos.tiempo25m}::int, ${datos.tiempo50m}::int,
            ${datos.observaciones}::text, 'PENDIENTE', ${ahora}::timestamptz, ${ahora}::timestamptz)`;
}

/**
 * Confirmar una versión (spec 041a, criterio 14): crea o reemplaza la fila de `evaluaciones` de (alumno, mes, entrenador) con **exactamente** lo que tenía esa versión. `actualizado_en`
 * es cuándo la escribió el entrenador, no cuándo se confirmó (así `nivelesPorEstilo` desempata por cuándo se evaluó). Quien llama ya bloqueó al alumno y a la propuesta.
 */
export async function escribirEvaluacionConfirmada(tx: TransaccionAcademia, p: PropuestaLeida): Promise<void> {
  await tx.cliente.$executeRaw`
    INSERT INTO evaluaciones (academia_id, alumno_id, entrenador_id, anio, mes, nivel_crol, nivel_espalda, nivel_pecho, nivel_mariposa,
                              resistencia, respiracion, tiempo_25m_cs, tiempo_50m_cs, observaciones, creado_en, actualizado_en)
    VALUES (${tx.academiaId}::uuid, ${p.alumnoId}::uuid, ${p.entrenadorId}::uuid, ${p.anio}::smallint, ${p.mes}::smallint,
            ${p.crol}::nivel_natacion, ${p.espalda}::nivel_natacion, ${p.pecho}::nivel_natacion, ${p.mariposa}::nivel_natacion,
            ${p.resistencia}::nivel_natacion, ${p.respiracion}::nivel_natacion, ${p.tiempo25m}::int, ${p.tiempo50m}::int,
            ${p.observaciones}::text, ${p.creadaEn}::timestamptz, ${p.creadaEn}::timestamptz)
    ON CONFLICT ON CONSTRAINT evaluaciones_alumno_mes_entrenador_key DO UPDATE SET
      nivel_crol = EXCLUDED.nivel_crol, nivel_espalda = EXCLUDED.nivel_espalda, nivel_pecho = EXCLUDED.nivel_pecho,
      nivel_mariposa = EXCLUDED.nivel_mariposa, resistencia = EXCLUDED.resistencia, respiracion = EXCLUDED.respiracion,
      tiempo_25m_cs = EXCLUDED.tiempo_25m_cs, tiempo_50m_cs = EXCLUDED.tiempo_50m_cs, observaciones = EXCLUDED.observaciones,
      actualizado_en = EXCLUDED.actualizado_en`;
}

/** Una versión pendiente de la bandeja: con el alumno, quien la envió y lo que hoy está confirmado de ese alumno, mes y entrenador (o `null`). */
export interface EvaluacionPendiente {
  readonly id: string;
  readonly creadaEn: Date;
  readonly alumno: {
    readonly id: string;
    readonly nombres: string;
    readonly apellidos: string;
    readonly nivel: NivelNatacion;
  };
  readonly entrenador: { readonly nombres: string; readonly apellidos: string };
  readonly anio: number;
  readonly mes: number;
  readonly propuesta: CamposDeEvaluacion;
  readonly confirmada: CamposDeEvaluacion | null;
}

type CamposDeEvaluacion = Pick<PropuestaLeida, CampoDeLaEvaluacion>;

interface FilaDePendiente extends FilaDePropuesta {
  alumno_nombres: string;
  alumno_apellidos: string;
  alumno_nivel: NivelNatacion;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  c_id: string | null;
  c_crol: NivelNatacion | null;
  c_espalda: NivelNatacion | null;
  c_pecho: NivelNatacion | null;
  c_mariposa: NivelNatacion | null;
  c_resistencia: NivelNatacion | null;
  c_respiracion: NivelNatacion | null;
  c_tiempo25m: number | null;
  c_tiempo50m: number | null;
  c_observaciones: string | null;
}

/** Las evaluaciones `PENDIENTE` de la academia, de la más antigua a la más nueva (`creado_en` e id), como mucho `limite` (criterio 22). Una sola sentencia. */
export async function leerEvaluacionesPendientes(
  tx: TransaccionAcademia,
  limite: number,
): Promise<EvaluacionPendiente[]> {
  const filas = await tx.cliente.$queryRaw<FilaDePendiente[]>`
    SELECT p.id::text AS id, p.alumno_id::text AS alumno_id, p.entrenador_id::text AS entrenador_id, p.anio::int AS anio, p.mes::int AS mes,
           p.nivel_crol::text AS crol, p.nivel_espalda::text AS espalda, p.nivel_pecho::text AS pecho, p.nivel_mariposa::text AS mariposa,
           p.resistencia::text AS resistencia, p.respiracion::text AS respiracion, p.tiempo_25m_cs AS tiempo25m, p.tiempo_50m_cs AS tiempo50m,
           p.observaciones, p.estado::text AS estado, p.motivo_rechazo, p.creado_en AS creada_en,
           a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, a.nivel::text AS alumno_nivel,
           u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos,
           e.id::text AS c_id, e.nivel_crol::text AS c_crol, e.nivel_espalda::text AS c_espalda, e.nivel_pecho::text AS c_pecho,
           e.nivel_mariposa::text AS c_mariposa, e.resistencia::text AS c_resistencia, e.respiracion::text AS c_respiracion,
           e.tiempo_25m_cs AS c_tiempo25m, e.tiempo_50m_cs AS c_tiempo50m, e.observaciones AS c_observaciones
      FROM propuestas_evaluacion p
      JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
      JOIN usuarios u ON u.academia_id = p.academia_id AND u.id = p.entrenador_id
      LEFT JOIN evaluaciones e ON e.academia_id = p.academia_id AND e.alumno_id = p.alumno_id AND e.anio = p.anio AND e.mes = p.mes
            AND e.entrenador_id = p.entrenador_id
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.estado = 'PENDIENTE'
     ORDER BY p.creado_en, p.id
     LIMIT ${limite}::int`;
  return filas.map((fila) => ({
    id: fila.id,
    creadaEn: fila.creada_en,
    alumno: {
      id: fila.alumno_id,
      nombres: fila.alumno_nombres,
      apellidos: fila.alumno_apellidos,
      nivel: fila.alumno_nivel,
    },
    entrenador: { nombres: fila.entrenador_nombres, apellidos: fila.entrenador_apellidos },
    anio: fila.anio,
    mes: fila.mes,
    propuesta: propuestaLeida(fila),
    confirmada:
      fila.c_id === null
        ? null
        : {
            crol: fila.c_crol,
            espalda: fila.c_espalda,
            pecho: fila.c_pecho,
            mariposa: fila.c_mariposa,
            resistencia: fila.c_resistencia,
            respiracion: fila.c_respiracion,
            tiempo25m: fila.c_tiempo25m,
            tiempo50m: fila.c_tiempo50m,
            observaciones: fila.c_observaciones,
          },
  }));
}
