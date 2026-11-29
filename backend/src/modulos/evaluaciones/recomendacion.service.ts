import { Inject, Injectable } from '@nestjs/common';
import type { NivelNatacion, RecomendarNivel, RespuestaRecomendacion } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoDelEntrenador } from '../alumnos';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { nivelIgualAlActual, recomendacionPendiente } from './errores';
import { leerRecomendacion, type RecomendacionLeida } from './lectura';
import { aRecomendacion } from './respuestas';

/** El único parcial de una `PENDIENTE` por alumno: un 23505 con este nombre es «ya hay una pendiente» (regla de 004). */
export const RESTRICCION_UNA_PENDIENTE = 'solicitudes_cambio_nivel_una_pendiente_key';

export interface ResultadoDeRecomendar {
  readonly respuesta: RespuestaRecomendacion;
  /** `true` si se creó ahora (201); `false` si ya estaba la misma (200: un doble clic no duplica). */
  readonly creada: boolean;
}

/**
 * Recomendar un cambio de nivel (spec 013, criterios 14 y 15; HU-21, D-07, RN-18, DR-6, DT-6, DT-10). Una sola transacción de la academia de la sesión con el orden de
 * DT-6: `bloquearActorVigente` (primera sentencia) → la fila del alumno con `FOR UPDATE` y su `nivel` leído en esa misma sentencia (así dos recomendaciones del mismo alumno
 * se ordenan, y una escritura sin confirmar de otra persona hace esperar a esta) → «ahora» y M → `leerAlumnoDelEntrenador` (404 si no es suyo) → la pendiente del alumno, si hay →
 * el `INSERT`.
 *
 * Orden de las decisiones: el actor (401) → el alumno (404) → una pendiente del mismo entrenador con el mismo `nivelPropuesto` (200 con esa, sin escribir) o cualquier otra
 * pendiente (409 `RECOMENDACION_PENDIENTE`) → `nivelPropuesto` igual al nivel actual (409 `NIVEL_IGUAL_AL_ACTUAL`) → se crea la `PENDIENTE` con `nivel_actual` igual al nivel
 * de ese momento. No cambia `alumnos.nivel` ni deja auditoría (DR-10). Si aun así el único parcial choca (23505), después del `ROLLBACK` responde `RECOMENDACION_PENDIENTE` por el
 * nombre del índice.
 */
@Injectable()
export class RecomendacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(RecomendacionService.name);
  }

  async recomendar(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: RecomendarNivel,
    ip: string | null,
  ): Promise<ResultadoDeRecomendar> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
        this.enTransaccion(tx, actor, alumnoIdPedido, datos, ip),
      );
    } catch (error) {
      if (restriccionDeUnicidadViolada(error) !== RESTRICCION_UNA_PENDIENTE) throw error;
      // La transacción ya se revirtió: la pendiente que ganó la carrera está confirmada y se puede leer para decir cuál es.
      throw recomendacionPendiente(
        await this.nivelDeLaPendiente(actor.academiaId, alumnoIdPedido, datos.nivelPropuesto),
      );
    }
  }

  private async enTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    alumnoIdPedido: string,
    datos: RecomendarNivel,
    ip: string | null,
  ): Promise<ResultadoDeRecomendar> {
    // 1. El actor sigue vigente.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. La fila del alumno con `FOR UPDATE`, con su nivel de ahora (un id que no es UUID no se consulta: `leerAlumnoDelEntrenador` responde el mismo 404).
    let nivelDeAhora: NivelNatacion | undefined;
    if (PATRON_UUID.test(alumnoIdPedido)) {
      const filas = await tx.cliente.$queryRaw<{ nivel: NivelNatacion }[]>`
        SELECT nivel::text AS nivel FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoIdPedido}::uuid
           FOR UPDATE`;
      nivelDeAhora = filas[0]?.nivel;
    }
    // 3. «Ahora» y M, después de los bloqueos.
    const ahora = this.reloj.ahora();
    const mesEnCurso = anioYMesEnLima(ahora);
    // 4. «Sus alumnos»: 404 si no es suyo.
    const alumno = await leerAlumnoDelEntrenador(tx, actor.id, alumnoIdPedido, mesEnCurso);
    if (nivelDeAhora === undefined) throw new Error('El alumno del entrenador no tiene una fila bloqueada.');
    // 5. La pendiente del alumno, si hay.
    const pendiente = await this.leerPendiente(tx, alumno.id);
    if (pendiente !== null) {
      if (pendiente.entrenadorId === actor.id.toLowerCase() && pendiente.nivelPropuesto === datos.nivelPropuesto) {
        return { respuesta: { recomendacion: aRecomendacion(pendiente) }, creada: false };
      }
      throw recomendacionPendiente(pendiente.nivelPropuesto);
    }
    if (datos.nivelPropuesto === nivelDeAhora) throw nivelIgualAlActual();
    // 6. La recomendación `PENDIENTE`, con el nivel de ese momento.
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      INSERT INTO solicitudes_cambio_nivel (academia_id, alumno_id, entrenador_id, nivel_actual, nivel_propuesto, motivo, estado, creado_en, actualizado_en)
      VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${actor.id}::uuid, ${nivelDeAhora}::nivel_natacion, ${datos.nivelPropuesto}::nivel_natacion,
              ${datos.motivo}, 'PENDIENTE', ${ahora}::timestamptz, ${ahora}::timestamptz)
      RETURNING id::text AS id`;
    const creada = filas[0] === undefined ? null : await leerRecomendacion(tx, filas[0].id);
    if (creada === null) throw new Error('La recomendación creada no se encuentra en su propia transacción.');
    return { respuesta: { recomendacion: aRecomendacion(creada) }, creada: true };
  }

  /** La `PENDIENTE` del alumno (como mucho una, por el único parcial). */
  private async leerPendiente(tx: TransaccionAcademia, alumnoId: string): Promise<RecomendacionLeida | null> {
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM solicitudes_cambio_nivel
       WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid AND estado = 'PENDIENTE'`;
    return filas[0] === undefined ? null : leerRecomendacion(tx, filas[0].id);
  }

  /** El nivel que propone la pendiente que ganó la carrera; si ya no se la ve, el que se pidió. Sin bloqueos. */
  private async nivelDeLaPendiente(
    academiaId: string,
    alumnoIdPedido: string,
    pedido: NivelNatacion,
  ): Promise<NivelNatacion> {
    if (!PATRON_UUID.test(alumnoIdPedido)) return pedido;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => (await this.leerPendiente(tx, alumnoIdPedido))?.nivelPropuesto ?? pedido,
    );
  }
}
