import type { NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import type { EstadoDeLaFila } from './dominio/visibilidad';

/**
 * Lo que la bandeja de aprobaciones lee y escribe de `multimedia` (spec 041b, criterios 41, 42 y 46; D-43), sin Nest: la transacción, los bloqueos y la auditoría los pone
 * `aprobaciones` (su `resolver`). Cada consulta corre con la academia de la transacción. Las claves del almacén solo salen para borrar los archivos de una rechazada.
 */

/** Una foto con sus padres y sus claves, ya bloqueada con `FOR UPDATE`. */
export interface FotoParaResolver {
  readonly id: string;
  readonly estado: EstadoDeLaFila;
  /** Quien la subió. */
  readonly entrenadorId: string;
  readonly archivoClave: string;
  readonly miniaturaClave: string;
}

/**
 * El alumno y el autor de una foto que se puede haber resuelto, sin bloquear; `null` si no existe. Una `SUBIENDO` o `DESCARTADA` no cuenta: nunca llegó a ser una propuesta y es
 * el mismo 404 que un id que no existe.
 */
export async function leerPadresDeLaFoto(
  tx: TransaccionAcademia,
  id: string,
): Promise<{ alumnoId: string; entrenadorId: string } | null> {
  const filas = await tx.cliente.$queryRaw<{ alumno_id: string; subido_por: string }[]>`
    SELECT alumno_id::text AS alumno_id, subido_por::text AS subido_por FROM multimedia
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
       AND estado IN ('PENDIENTE', 'VISIBLE', 'RECHAZADA', 'ELIMINADA')`;
  const fila = filas[0];
  return fila === undefined ? null : { alumnoId: fila.alumno_id, entrenadorId: fila.subido_por };
}

export async function leerFotoParaResolver(tx: TransaccionAcademia, id: string): Promise<FotoParaResolver | null> {
  const filas = await tx.cliente.$queryRaw<
    { id: string; estado: EstadoDeLaFila; subido_por: string; archivo_clave: string; miniatura_clave: string }[]
  >`
    SELECT id::text AS id, estado::text AS estado, subido_por::text AS subido_por, archivo_clave, miniatura_clave
      FROM multimedia
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
       FOR UPDATE`;
  const fila = filas[0];
  if (fila === undefined) return null;
  return {
    id: fila.id,
    estado: fila.estado,
    entrenadorId: fila.subido_por,
    archivoClave: fila.archivo_clave,
    miniaturaClave: fila.miniatura_clave,
  };
}

/** `PENDIENTE` → `VISIBLE`, con quién y cuándo. */
export async function marcarFotoAprobada(
  tx: TransaccionAcademia,
  id: string,
  actorId: string,
  ahora: Date,
): Promise<void> {
  await tx.cliente.$executeRaw`
    UPDATE multimedia
       SET estado = 'VISIBLE', resuelta_por = ${actorId}::uuid, resuelta_en = ${ahora}::timestamptz, actualizado_en = ${ahora}::timestamptz
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND estado = 'PENDIENTE'`;
}

/** `PENDIENTE` → `RECHAZADA`, con quién, cuándo y motivo. Los archivos se borran después de confirmar. */
export async function marcarFotoRechazada(
  tx: TransaccionAcademia,
  id: string,
  actorId: string,
  motivo: string,
  ahora: Date,
): Promise<void> {
  await tx.cliente.$executeRaw`
    UPDATE multimedia
       SET estado = 'RECHAZADA', resuelta_por = ${actorId}::uuid, resuelta_en = ${ahora}::timestamptz,
           motivo_rechazo = ${motivo}, actualizado_en = ${ahora}::timestamptz
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND estado = 'PENDIENTE'`;
}

/** Una foto pendiente para la bandeja: sin claves ni DNI. */
export interface FotoPendiente {
  readonly id: string;
  readonly creadaEn: Date;
  readonly anio: number;
  readonly mes: number;
  readonly ancho: number;
  readonly alto: number;
  readonly alumno: { id: string; nombres: string; apellidos: string; nivel: NivelNatacion };
  readonly entrenador: { nombres: string; apellidos: string };
}

/** Las fotos `PENDIENTE` de la academia, de la más antigua a la más nueva y luego por id, como mucho `limite`. */
export async function leerFotosPendientes(tx: TransaccionAcademia, limite: number): Promise<FotoPendiente[]> {
  const filas = await tx.cliente.$queryRaw<
    {
      id: string;
      creado_en: Date;
      anio: number;
      mes: number;
      ancho: number;
      alto: number;
      alumno_id: string;
      alumno_nombres: string;
      alumno_apellidos: string;
      alumno_nivel: NivelNatacion;
      autor_nombres: string;
      autor_apellidos: string;
    }[]
  >`
    SELECT m.id::text AS id, m.creado_en, m.anio::int AS anio, m.mes::int AS mes, m.ancho::int AS ancho, m.alto::int AS alto,
           a.id::text AS alumno_id, a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, a.nivel::text AS alumno_nivel,
           u.nombres AS autor_nombres, u.apellidos AS autor_apellidos
      FROM multimedia m
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
      JOIN usuarios u ON u.academia_id = m.academia_id AND u.id = m.subido_por
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.estado = 'PENDIENTE'
     ORDER BY m.creado_en, m.id
     LIMIT ${limite}::int`;
  return filas.map((fila) => ({
    id: fila.id,
    creadaEn: fila.creado_en,
    anio: fila.anio,
    mes: fila.mes,
    ancho: fila.ancho,
    alto: fila.alto,
    alumno: {
      id: fila.alumno_id,
      nombres: fila.alumno_nombres,
      apellidos: fila.alumno_apellidos,
      nivel: fila.alumno_nivel,
    },
    entrenador: { nombres: fila.autor_nombres, apellidos: fila.autor_apellidos },
  }));
}
