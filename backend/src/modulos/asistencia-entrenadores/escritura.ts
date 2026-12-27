import type { TransaccionAcademia } from '../../infraestructura/prisma';
import type { MarcaDeSesion, SesionDeEntrenador } from './dominio/tipos';

/** Los `INSERT` de asistencias y faltas de entrenador, comunes al marcado, al registro a mano, a la tarea y a la anulación. */

export interface AsistenciaNueva {
  readonly marca: MarcaDeSesion;
  readonly sesion: SesionDeEntrenador;
  readonly registradoEn: Date;
  /** `null` solo en una seguida. */
  readonly clave: string | null;
}

/**
 * Inserta la asistencia. Con `siNoChoca`, un choque con cualquier único no hace nada y devuelve `false`; sin él, lanza la violación (quien llama decide el 409 por su restricción).
 */
export async function insertarAsistencia(
  tx: TransaccionAcademia,
  nueva: AsistenciaNueva,
  siNoChoca = false,
): Promise<boolean> {
  const { marca, sesion } = nueva;
  const filas = siNoChoca
    ? await tx.cliente.$queryRaw<{ id: string }[]>`
        INSERT INTO asistencias_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, tipo, llegada_en, estado_llegada, metodo, motivo,
                                            registrado_por, registrado_en, clave_idempotencia, continua_de)
        VALUES (${marca.id}::uuid, ${tx.academiaId}::uuid, ${marca.entrenadorId}::uuid, ${sesion.claseId}::uuid, ${sesion.fecha}::date, ${sesion.horaInicio}::time(0),
                ${sesion.horaFin}::time(0), ${marca.tipo}::tipo_asistencia_entrenador, ${marca.llegadaEn}::timestamptz, ${marca.estadoLlegada}::estado_llegada,
                ${marca.metodo}::metodo_asistencia, ${marca.motivo}, ${marca.registradoPor}::uuid, ${nueva.registradoEn}::timestamptz, ${nueva.clave}::uuid, ${marca.continuaDe}::uuid)
        ON CONFLICT DO NOTHING
        RETURNING id::text AS id`
    : await tx.cliente.$queryRaw<{ id: string }[]>`
        INSERT INTO asistencias_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, tipo, llegada_en, estado_llegada, metodo, motivo,
                                            registrado_por, registrado_en, clave_idempotencia, continua_de)
        VALUES (${marca.id}::uuid, ${tx.academiaId}::uuid, ${marca.entrenadorId}::uuid, ${sesion.claseId}::uuid, ${sesion.fecha}::date, ${sesion.horaInicio}::time(0),
                ${sesion.horaFin}::time(0), ${marca.tipo}::tipo_asistencia_entrenador, ${marca.llegadaEn}::timestamptz, ${marca.estadoLlegada}::estado_llegada,
                ${marca.metodo}::metodo_asistencia, ${marca.motivo}, ${marca.registradoPor}::uuid, ${nueva.registradoEn}::timestamptz, ${nueva.clave}::uuid, ${marca.continuaDe}::uuid)
        RETURNING id::text AS id`;
  return filas.length === 1;
}

/** Inserta la falta de la sesión a su titular; si ya la tiene, no hace nada. Devuelve si la creó. */
export async function insertarFalta(
  tx: TransaccionAcademia,
  sesion: SesionDeEntrenador,
  ahora: Date,
): Promise<boolean> {
  const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
    INSERT INTO faltas_entrenador (id, academia_id, entrenador_id, clase_id, fecha, hora_inicio, hora_fin, registrada_en)
    VALUES (gen_random_uuid(), ${tx.academiaId}::uuid, ${sesion.titularId}::uuid, ${sesion.claseId}::uuid, ${sesion.fecha}::date, ${sesion.horaInicio}::time(0),
            ${sesion.horaFin}::time(0), ${ahora}::timestamptz)
    ON CONFLICT DO NOTHING
    RETURNING id::text AS id`;
  return filas.length === 1;
}
