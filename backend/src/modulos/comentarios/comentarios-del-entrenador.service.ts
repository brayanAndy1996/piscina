import { Inject, Injectable } from '@nestjs/common';
import {
  COMENTARIOS_PENDIENTES_MAXIMOS,
  type ComentariosDelEntrenador,
  comentariosDelEntrenadorSchema,
  type EscribirComentario,
  type RespuestaComentario,
  respuestaComentarioSchema,
  TOPE_DE_COMENTARIOS,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoVisible } from '../alumnos';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { claveYaUsada, limiteDeComentarios } from './errores';
import { leerComentarioPorClave, leerComentariosParaElEntrenador } from './lectura';
import { aComentarioDelEntrenador } from './respuestas';

/** El único de la clave de idempotencia de cada entrenador: un 23505 con este nombre es el mismo envío que ganó la carrera. */
const RESTRICCION_CLAVE = 'comentarios_alumno_entrenador_clave_key';

export interface ResultadoDeEscribir {
  readonly respuesta: RespuestaComentario;
  /** `true` si se creó ahora (201); `false` si ya estaba (200: un reintento no duplica). */
  readonly creado: boolean;
}

/**
 * Los comentarios que un entrenador escribe y lee de un alumno visible (spec 041a, criterios 19 y 27; D-43, P7). Escribir crea un comentario `PENDIENTE`; no audita. Una transacción:
 * `bloquearActorVigente` → la fila del alumno con `FOR UPDATE` (así el límite de 10 pendientes aguanta envíos a la vez) → `leerAlumnoVisible` (404) → el de esa clave, si ya existe → el
 * límite → el `INSERT`.
 */
@Injectable()
export class ComentariosDelEntrenadorService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ComentariosDelEntrenadorService.name);
  }

  async escribir(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: EscribirComentario,
    ip: string | null,
  ): Promise<ResultadoDeEscribir> {
    const actor = actorDeSesion(sesion);
    const enviar = () =>
      this.baseDatos.conAcademia(actor.academiaId, (tx) => this.enTransaccion(tx, actor, alumnoIdPedido, datos, ip));
    try {
      return await enviar();
    } catch (error) {
      if (restriccionDeUnicidadViolada(error) !== RESTRICCION_CLAVE) throw error;
      // La transacción ya se revirtió: ahora se ve el que ganó (mismo envío → 200; otro → 409).
      return enviar();
    }
  }

  private async enTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    alumnoIdPedido: string,
    datos: EscribirComentario,
    ip: string | null,
  ): Promise<ResultadoDeEscribir> {
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // La fila del alumno antes de decidir si es visible.
    if (PATRON_UUID.test(alumnoIdPedido)) {
      await tx.cliente.$queryRaw`
        SELECT 1 AS uno FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoIdPedido}::uuid
           FOR UPDATE`;
    }
    const ahora = this.reloj.ahora();
    const alumno = await leerAlumnoVisible(tx, alumnoIdPedido);

    const previo = await leerComentarioPorClave(tx, actor.id, datos.claveIdempotencia);
    if (previo !== null) {
      if (previo.alumnoId !== alumno.id || previo.texto !== datos.texto) throw claveYaUsada();
      return { respuesta: this.responder(aComentarioDelEntrenador(previo, actor.id)), creado: false };
    }
    const pendientes = await tx.cliente.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM comentarios_alumno
       WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid AND entrenador_id = ${actor.id}::uuid
         AND estado = 'PENDIENTE'`;
    if ((pendientes[0]?.total ?? 0) >= COMENTARIOS_PENDIENTES_MAXIMOS) throw limiteDeComentarios();

    await tx.cliente.$executeRaw`
      INSERT INTO comentarios_alumno (academia_id, alumno_id, entrenador_id, texto, estado, clave_idempotencia, creado_en, actualizado_en)
      VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${actor.id}::uuid, ${datos.texto}, 'PENDIENTE', ${datos.claveIdempotencia}::uuid,
              ${ahora}::timestamptz, ${ahora}::timestamptz)`;
    const creado = await leerComentarioPorClave(tx, actor.id, datos.claveIdempotencia);
    if (creado === null) throw new Error('El comentario creado no se encuentra en su propia transacción.');
    return { respuesta: this.responder(aComentarioDelEntrenador(creado, actor.id)), creado: true };
  }

  /** `GET /api/mis-alumnos/{id}/comentarios` (criterio 27): los confirmados de todos y los suyos, del más nuevo al más antiguo. */
  async leer(academiaId: string, entrenadorId: string, alumnoIdPedido: string): Promise<ComentariosDelEntrenador> {
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoVisible(tx, alumnoIdPedido);
        return leerComentariosParaElEntrenador(tx, alumno.id, entrenadorId, TOPE_DE_COMENTARIOS + 1);
      },
      { aislamiento: 'RepeatableRead' },
    );
    return comentariosDelEntrenadorSchema.parse({
      comentarios: filas.slice(0, TOPE_DE_COMENTARIOS).map((fila) => aComentarioDelEntrenador(fila, entrenadorId)),
      hayMas: filas.length > TOPE_DE_COMENTARIOS,
    });
  }

  private responder(comentario: unknown): RespuestaComentario {
    return respuestaComentarioSchema.parse({ comentario });
  }
}
