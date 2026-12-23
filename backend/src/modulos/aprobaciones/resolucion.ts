import type { TransaccionAcademia } from '../../infraestructura/prisma';
import type { Reloj } from '../../infraestructura/reloj';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { bloquearActorVigente, type actorDeSesion } from '../autenticacion/actor-vigente';
import { propuestaNoEncontrada } from './errores';

/**
 * El orden común de toda resolución de la bandeja (spec 041a, criterios 14, 20, 21, 23 y 25; DT-2): `bloquearActorVigente` → la propuesta sin bloqueo, solo para conocer su alumno (404) →
 * la fila del alumno con `FOR UPDATE` → la propuesta con `FOR UPDATE` → «ahora» → las comprobaciones y escrituras de `trabajo` → la auditoría. Es el orden de la 013 y la 014, así que
 * no se forman ciclos. La tabla sale de la ruta, nunca del cliente: un id de comentario en las rutas de evaluaciones no existe.
 */

export interface AlumnoBloqueado {
  readonly id: string;
  readonly estado: string;
}

export interface EntradaDeResolucion {
  readonly accion: string;
  readonly entidad: string;
  readonly estadoAntes: string;
  readonly estadoDespues: string;
  readonly entrenadorId: string;
  /** El motivo del rechazo o de la anulación. */
  readonly motivo?: string;
}

export interface ContextoDeResolucion {
  readonly tx: TransaccionAcademia;
  readonly actorId: string;
  readonly alumno: AlumnoBloqueado;
  readonly ahora: Date;
}

export interface Resolver<T> {
  /** El `alumno_id` de la propuesta, sin bloquear, o `null` si no existe. */
  readonly leerAlumnoId: (tx: TransaccionAcademia, id: string) => Promise<string | null>;
  /** La propuesta con `FOR UPDATE`, o `null`. */
  readonly bloquear: (tx: TransaccionAcademia, id: string) => Promise<T | null>;
  /** Comprueba el estado, escribe y devuelve lo que se audita. */
  readonly trabajo: (contexto: ContextoDeResolucion, propuesta: T) => Promise<EntradaDeResolucion>;
}

export interface Dependencias {
  readonly reloj: Reloj;
  readonly registro: Parameters<typeof bloquearActorVigente>[2]['registro'];
}

export async function resolver<T>(
  tx: TransaccionAcademia,
  actor: ReturnType<typeof actorDeSesion>,
  id: string,
  ip: string | null,
  { reloj, registro }: Dependencias,
  { leerAlumnoId, bloquear, trabajo }: Resolver<T>,
): Promise<void> {
  await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro, ip });
  if (!PATRON_UUID.test(id)) throw propuestaNoEncontrada();
  const alumnoId = await leerAlumnoId(tx, id);
  if (alumnoId === null) throw propuestaNoEncontrada();
  const alumnos = await tx.cliente.$queryRaw<AlumnoBloqueado[]>`
    SELECT id::text AS id, estado::text AS estado FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid
       FOR UPDATE`;
  const propuesta = await bloquear(tx, id);
  const alumno = alumnos[0];
  // Existen (la llave compuesta lo garantiza y nada se borra): si faltaran, es un error interno y no un caso de negocio.
  if (alumno === undefined || propuesta === null) throw new Error('La propuesta o su alumno desaparecieron.');
  const ahora = reloj.ahora();
  const entrada = await trabajo({ tx, actorId: actor.id, alumno, ahora }, propuesta);
  // Quién, a quién y de qué estado a cuál; nunca el texto del comentario ni la evaluación, que pueden hablar de salud (criterio 25).
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
    actorTipo: 'USUARIO',
    actorId: actor.id,
    accion: entrada.accion,
    entidad: entrada.entidad,
    entidadId: id.toLowerCase(),
    motivo: entrada.motivo ?? null,
    datosAntes: { estado: entrada.estadoAntes },
    datosDespues: { estado: entrada.estadoDespues, alumnoId: alumno.id, entrenadorId: entrada.entrenadorId },
    ip,
  });
}
