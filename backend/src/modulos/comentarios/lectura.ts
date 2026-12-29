import type { EstadoDeComentario, NivelNatacion } from '@aquagestion/contratos';
import type { TransaccionAcademia } from '../../infraestructura/prisma';

/**
 * Lecturas de `comentarios_alumno` (spec 041a, criterios 19 a 21 y 26 a 28), sin Nest, con la `tx` de quien llama. Ninguna bloquea, salvo `leerComentarioParaResolver`. Quién ve qué
 * se decide en el `WHERE` de cada consulta: la familia y el personal solo lo `CONFIRMADA`; un entrenador, lo `CONFIRMADA` de todos y lo suyo en cualquier estado.
 */
export interface ComentarioLeido {
  readonly id: string;
  readonly alumnoId: string;
  readonly entrenadorId: string;
  readonly entrenadorNombres: string;
  readonly entrenadorApellidos: string;
  readonly texto: string;
  readonly estado: EstadoDeComentario;
  readonly motivoRechazo: string | null;
  readonly motivoAnulacion: string | null;
  readonly creadoEn: Date;
}

interface FilaDeComentario {
  id: string;
  alumno_id: string;
  entrenador_id: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  texto: string;
  estado: EstadoDeComentario;
  motivo_rechazo: string | null;
  motivo_anulacion: string | null;
  creado_en: Date;
}

function comentarioLeido(fila: FilaDeComentario): ComentarioLeido {
  return {
    id: fila.id,
    alumnoId: fila.alumno_id,
    entrenadorId: fila.entrenador_id,
    entrenadorNombres: fila.entrenador_nombres,
    entrenadorApellidos: fila.entrenador_apellidos,
    texto: fila.texto,
    estado: fila.estado,
    motivoRechazo: fila.motivo_rechazo,
    motivoAnulacion: fila.motivo_anulacion,
    creadoEn: fila.creado_en,
  };
}

/** Lo que ve un entrenador de un alumno: los confirmados de todos y los suyos, del más nuevo al más antiguo, como mucho `limite`. */
export async function leerComentariosParaElEntrenador(
  tx: TransaccionAcademia,
  alumnoId: string,
  entrenadorId: string,
  limite: number,
): Promise<ComentarioLeido[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeComentario[]>`
    SELECT c.id::text AS id, c.alumno_id::text AS alumno_id, c.entrenador_id::text AS entrenador_id, u.nombres AS entrenador_nombres,
           u.apellidos AS entrenador_apellidos, c.texto, c.estado::text AS estado, c.motivo_rechazo, c.motivo_anulacion, c.creado_en
      FROM comentarios_alumno c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.alumno_id = ${alumnoId}::uuid
       AND (c.estado = 'CONFIRMADA' OR c.entrenador_id = ${entrenadorId}::uuid)
     ORDER BY c.creado_en DESC, c.id DESC
     LIMIT ${limite}::int`;
  return filas.map(comentarioLeido);
}

/** Los comentarios `CONFIRMADA` de un alumno, del más nuevo al más antiguo, como mucho `limite` (la familia y el personal). */
export async function leerComentariosConfirmados(
  tx: TransaccionAcademia,
  alumnoId: string,
  limite: number,
): Promise<ComentarioLeido[]> {
  const filas = await tx.cliente.$queryRaw<FilaDeComentario[]>`
    SELECT c.id::text AS id, c.alumno_id::text AS alumno_id, c.entrenador_id::text AS entrenador_id, u.nombres AS entrenador_nombres,
           u.apellidos AS entrenador_apellidos, c.texto, c.estado::text AS estado, c.motivo_rechazo, c.motivo_anulacion, c.creado_en
      FROM comentarios_alumno c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.alumno_id = ${alumnoId}::uuid AND c.estado = 'CONFIRMADA'
     ORDER BY c.creado_en DESC, c.id DESC
     LIMIT ${limite}::int`;
  return filas.map(comentarioLeido);
}

/** El comentario de ese entrenador con esa clave de idempotencia, o `null` (para el reintento). */
export async function leerComentarioPorClave(
  tx: TransaccionAcademia,
  entrenadorId: string,
  clave: string,
): Promise<ComentarioLeido | null> {
  const filas = await tx.cliente.$queryRaw<FilaDeComentario[]>`
    SELECT c.id::text AS id, c.alumno_id::text AS alumno_id, c.entrenador_id::text AS entrenador_id, u.nombres AS entrenador_nombres,
           u.apellidos AS entrenador_apellidos, c.texto, c.estado::text AS estado, c.motivo_rechazo, c.motivo_anulacion, c.creado_en
      FROM comentarios_alumno c
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.entrenador_id = ${entrenadorId}::uuid AND c.clave_idempotencia = ${clave}::uuid`;
  const fila = filas[0];
  return fila === undefined ? null : comentarioLeido(fila);
}

/** Un comentario por id, con `FOR UPDATE` (para resolverlo o anularlo, después de bloquear a su alumno), o `null`. El id tiene que ser un UUID. */
export async function leerComentarioParaResolver(
  tx: TransaccionAcademia,
  id: string,
): Promise<{ readonly estado: EstadoDeComentario; readonly entrenadorId: string } | null> {
  const filas = await tx.cliente.$queryRaw<{ estado: EstadoDeComentario; entrenador_id: string }[]>`
    SELECT estado::text AS estado, entrenador_id::text AS entrenador_id FROM comentarios_alumno
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
       FOR UPDATE`;
  const fila = filas[0];
  return fila === undefined ? null : { estado: fila.estado, entrenadorId: fila.entrenador_id };
}

/** Un comentario pendiente de la bandeja: con el alumno y quien lo escribió. */
export interface ComentarioPendiente {
  readonly id: string;
  readonly creadaEn: Date;
  readonly alumno: {
    readonly id: string;
    readonly nombres: string;
    readonly apellidos: string;
    readonly nivel: NivelNatacion;
  };
  readonly entrenador: { readonly nombres: string; readonly apellidos: string };
  readonly texto: string;
}

/** Los comentarios `PENDIENTE` de la academia, de la más antigua a la más nueva (`creado_en` e id), como mucho `limite` (criterio 22). */
export async function leerComentariosPendientes(
  tx: TransaccionAcademia,
  limite: number,
): Promise<ComentarioPendiente[]> {
  const filas = await tx.cliente.$queryRaw<
    {
      id: string;
      creado_en: Date;
      alumno_id: string;
      alumno_nombres: string;
      alumno_apellidos: string;
      alumno_nivel: NivelNatacion;
      entrenador_nombres: string;
      entrenador_apellidos: string;
      texto: string;
    }[]
  >`
    SELECT c.id::text AS id, c.creado_en, a.id::text AS alumno_id, a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos,
           a.nivel::text AS alumno_nivel, u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos, c.texto
      FROM comentarios_alumno c
      JOIN alumnos a ON a.academia_id = c.academia_id AND a.id = c.alumno_id
      JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
     WHERE c.academia_id = ${tx.academiaId}::uuid AND c.estado = 'PENDIENTE'
     ORDER BY c.creado_en, c.id
     LIMIT ${limite}::int`;
  return filas.map((fila) => ({
    id: fila.id,
    creadaEn: fila.creado_en,
    alumno: {
      id: fila.alumno_id,
      nombres: fila.alumno_nombres,
      apellidos: fila.alumno_apellidos,
      nivel: fila.alumno_nivel,
    },
    entrenador: { nombres: fila.entrenador_nombres, apellidos: fila.entrenador_apellidos },
    texto: fila.texto,
  }));
}
