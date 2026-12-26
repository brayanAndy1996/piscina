import { Inject, Injectable } from '@nestjs/common';
import { type ResolucionDePropuesta, resolucionDePropuestaSchema } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { actorDeSesion } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { leerComentarioParaResolver } from '../comentarios';
import { escribirEvaluacionConfirmada, leerPropuestaParaResolver, type PropuestaLeida } from '../evaluaciones';
import {
  ArchivosEnDosPasos,
  type FotoConArchivos,
  type FotoParaResolver,
  leerConsentimientoVigente,
  leerFotoParaResolver,
  leerPadresDeLaFoto,
  marcarFotoAprobada,
  marcarFotoRechazada,
} from '../multimedia';
import { alumnoInactivo, propuestaYaResuelta, sinConsentimientoDeImagen } from './errores';
import { type PadresDeLaPropuesta, type Resolver, resolver } from './resolucion';

export const ACCION_EVALUACION_CONFIRMADA = 'EVALUACION_CONFIRMADA';
export const ACCION_EVALUACION_RECHAZADA = 'EVALUACION_RECHAZADA';
export const ACCION_COMENTARIO_CONFIRMADO = 'COMENTARIO_CONFIRMADO';
export const ACCION_COMENTARIO_RECHAZADO = 'COMENTARIO_RECHAZADO';
export const ACCION_COMENTARIO_ANULADO = 'COMENTARIO_ANULADO';
export const ACCION_MULTIMEDIA_APROBADA = 'MULTIMEDIA_APROBADA';
export const ACCION_MULTIMEDIA_RECHAZADA = 'MULTIMEDIA_RECHAZADA';

const ENTIDAD_EVALUACION = 'propuesta_evaluacion';
const ENTIDAD_COMENTARIO = 'comentario_alumno';
const ENTIDAD_FOTO = 'multimedia';

interface Comentario {
  readonly estado: string;
  readonly entrenadorId: string;
}

/**
 * Confirmar, rechazar y anular lo que envía un entrenador (spec 041a, criterios 14, 20, 21, 23 y 25; D-43, P6, P7 y P-3). Cada resolución es una transacción de la academia de quien
 * resuelve, con el orden de `resolver`: solo una gana y las demás reciben 409 `SOLICITUD_YA_RESUELTA`. Nadie cambia el contenido: se resuelve exactamente la fila de ese id. Con el
 * alumno `INACTIVO` no se puede confirmar, pero sí rechazar y anular.
 *
 * Las fotos (041b, criterios 41 a 43) siguen el mismo orden: aprobar vuelve a mirar el consentimiento de imagen con el alumno bloqueado (la revocación también lo bloquea, así que no
 * queda una foto visible sin autorización) y rechazar borra los dos archivos después de confirmar.
 */
@Injectable()
export class ResolucionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly archivos: ArchivosEnDosPasos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ResolucionService.name);
  }

  aprobarEvaluacion(sesion: SesionVerificada, id: string, ip: string | null): Promise<ResolucionDePropuesta> {
    return this.ejecutar(sesion, id, ip, 'CONFIRMADA', {
      ...DE_UNA_EVALUACION,
      trabajo: async ({ tx, actorId, alumno, ahora }, propuesta) => {
        if (propuesta.estado !== 'PENDIENTE') throw propuestaYaResuelta(propuesta.estado);
        if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
        await tx.cliente.$executeRaw`
          UPDATE propuestas_evaluacion
             SET estado = 'CONFIRMADA', resuelta_por = ${actorId}::uuid, resuelta_en = ${ahora}::timestamptz, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${propuesta.id}::uuid`;
        await escribirEvaluacionConfirmada(tx, propuesta);
        return {
          accion: ACCION_EVALUACION_CONFIRMADA,
          entidad: ENTIDAD_EVALUACION,
          estadoAntes: 'PENDIENTE',
          estadoDespues: 'CONFIRMADA',
          entrenadorId: propuesta.entrenadorId,
        };
      },
    });
  }

  rechazarEvaluacion(
    sesion: SesionVerificada,
    id: string,
    motivo: string,
    ip: string | null,
  ): Promise<ResolucionDePropuesta> {
    return this.ejecutar(sesion, id, ip, 'RECHAZADA', {
      ...DE_UNA_EVALUACION,
      trabajo: async ({ tx, actorId, ahora }, propuesta) => {
        if (propuesta.estado !== 'PENDIENTE') throw propuestaYaResuelta(propuesta.estado);
        await tx.cliente.$executeRaw`
          UPDATE propuestas_evaluacion
             SET estado = 'RECHAZADA', resuelta_por = ${actorId}::uuid, resuelta_en = ${ahora}::timestamptz,
                 motivo_rechazo = ${motivo}, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${propuesta.id}::uuid`;
        return {
          accion: ACCION_EVALUACION_RECHAZADA,
          entidad: ENTIDAD_EVALUACION,
          estadoAntes: 'PENDIENTE',
          estadoDespues: 'RECHAZADA',
          entrenadorId: propuesta.entrenadorId,
          motivo,
        };
      },
    });
  }

  aprobarComentario(sesion: SesionVerificada, id: string, ip: string | null): Promise<ResolucionDePropuesta> {
    return this.ejecutar(sesion, id, ip, 'CONFIRMADA', {
      ...DE_UN_COMENTARIO,
      trabajo: async ({ tx, actorId, alumno, ahora }, comentario) => {
        if (comentario.estado !== 'PENDIENTE') throw propuestaYaResuelta(comentario.estado);
        if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
        await tx.cliente.$executeRaw`
          UPDATE comentarios_alumno
             SET estado = 'CONFIRMADA', resuelta_por = ${actorId}::uuid, resuelta_en = ${ahora}::timestamptz, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
        return {
          accion: ACCION_COMENTARIO_CONFIRMADO,
          entidad: ENTIDAD_COMENTARIO,
          estadoAntes: 'PENDIENTE',
          estadoDespues: 'CONFIRMADA',
          entrenadorId: comentario.entrenadorId,
        };
      },
    });
  }

  rechazarComentario(
    sesion: SesionVerificada,
    id: string,
    motivo: string,
    ip: string | null,
  ): Promise<ResolucionDePropuesta> {
    return this.ejecutar(sesion, id, ip, 'RECHAZADA', {
      ...DE_UN_COMENTARIO,
      trabajo: async ({ tx, actorId, ahora }, comentario) => {
        if (comentario.estado !== 'PENDIENTE') throw propuestaYaResuelta(comentario.estado);
        await tx.cliente.$executeRaw`
          UPDATE comentarios_alumno
             SET estado = 'RECHAZADA', resuelta_por = ${actorId}::uuid, resuelta_en = ${ahora}::timestamptz,
                 motivo_rechazo = ${motivo}, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
        return {
          accion: ACCION_COMENTARIO_RECHAZADO,
          entidad: ENTIDAD_COMENTARIO,
          estadoAntes: 'PENDIENTE',
          estadoDespues: 'RECHAZADA',
          entrenadorId: comentario.entrenadorId,
          motivo,
        };
      },
    });
  }

  anularComentario(
    sesion: SesionVerificada,
    id: string,
    motivo: string,
    ip: string | null,
  ): Promise<ResolucionDePropuesta> {
    return this.ejecutar(sesion, id, ip, 'ANULADA', {
      ...DE_UN_COMENTARIO,
      trabajo: async ({ tx, actorId, ahora }, comentario) => {
        if (comentario.estado !== 'CONFIRMADA') throw propuestaYaResuelta(comentario.estado);
        await tx.cliente.$executeRaw`
          UPDATE comentarios_alumno
             SET estado = 'ANULADA', anulada_por = ${actorId}::uuid, anulada_en = ${ahora}::timestamptz,
                 motivo_anulacion = ${motivo}, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
        return {
          accion: ACCION_COMENTARIO_ANULADO,
          entidad: ENTIDAD_COMENTARIO,
          estadoAntes: 'CONFIRMADA',
          estadoDespues: 'ANULADA',
          entrenadorId: comentario.entrenadorId,
          motivo,
        };
      },
    });
  }

  aprobarFoto(sesion: SesionVerificada, id: string, ip: string | null): Promise<ResolucionDePropuesta> {
    return this.ejecutar(sesion, id, ip, 'VISIBLE', {
      ...DE_UNA_FOTO,
      trabajo: async ({ tx, actorId, alumno, ahora }, foto) => {
        if (foto.estado !== 'PENDIENTE') throw propuestaYaResuelta(foto.estado);
        if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
        const consentimiento = await leerConsentimientoVigente(tx, alumno.id);
        if (consentimiento === null || !consentimiento.aceptado) throw sinConsentimientoDeImagen();
        await marcarFotoAprobada(tx, foto.id, actorId, ahora);
        return {
          accion: ACCION_MULTIMEDIA_APROBADA,
          entidad: ENTIDAD_FOTO,
          estadoAntes: 'PENDIENTE',
          estadoDespues: 'VISIBLE',
          entrenadorId: foto.entrenadorId,
        };
      },
    });
  }

  /** Rechaza y, ya confirmado, borra la foto y la miniatura; si el almacén falla, la respuesta no cambia y la tarea de limpieza lo reintenta (criterio 42). */
  async rechazarFoto(
    sesion: SesionVerificada,
    id: string,
    motivo: string,
    ip: string | null,
  ): Promise<ResolucionDePropuesta> {
    const rechazadas: FotoConArchivos[] = [];
    const respuesta = await this.ejecutar(sesion, id, ip, 'RECHAZADA', {
      ...DE_UNA_FOTO,
      trabajo: async ({ tx, actorId, ahora }, foto) => {
        if (foto.estado !== 'PENDIENTE') throw propuestaYaResuelta(foto.estado);
        await marcarFotoRechazada(tx, foto.id, actorId, motivo, ahora);
        rechazadas.push({ id: foto.id, archivoClave: foto.archivoClave, miniaturaClave: foto.miniaturaClave });
        return {
          accion: ACCION_MULTIMEDIA_RECHAZADA,
          entidad: ENTIDAD_FOTO,
          estadoAntes: 'PENDIENTE',
          estadoDespues: 'RECHAZADA',
          entrenadorId: foto.entrenadorId,
          motivo,
        };
      },
    });
    await this.archivos.borrarYAnotar(actorDeSesion(sesion).academiaId, rechazadas);
    return respuesta;
  }

  private async ejecutar<T>(
    sesion: SesionVerificada,
    id: string,
    ip: string | null,
    estado: ResolucionDePropuesta['estado'],
    operacion: Resolver<T>,
  ): Promise<ResolucionDePropuesta> {
    const actor = actorDeSesion(sesion);
    await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
      resolver(tx, actor, id, ip, { reloj: this.reloj, registro: this.registro }, operacion),
    );
    return resolucionDePropuestaSchema.parse({ id: id.toLowerCase(), estado });
  }
}

function aPadres(fila: { alumno_id: string; entrenador_id: string } | undefined): PadresDeLaPropuesta | null {
  return fila === undefined ? null : { alumnoId: fila.alumno_id, entrenadorId: fila.entrenador_id };
}

/** La evaluación se lee y se bloquea en `propuestas_evaluacion`. */
const DE_UNA_EVALUACION: Pick<Resolver<PropuestaLeida>, 'leerPadres' | 'bloquear'> = {
  leerPadres: async (tx, id) => {
    const filas = await tx.cliente.$queryRaw<{ alumno_id: string; entrenador_id: string }[]>`
      SELECT alumno_id::text AS alumno_id, entrenador_id::text AS entrenador_id FROM propuestas_evaluacion
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
    return aPadres(filas[0]);
  },
  bloquear: leerPropuestaParaResolver,
};

/** El comentario, en `comentarios_alumno`. */
const DE_UN_COMENTARIO: Pick<Resolver<Comentario>, 'leerPadres' | 'bloquear'> = {
  leerPadres: async (tx, id) => {
    const filas = await tx.cliente.$queryRaw<{ alumno_id: string; entrenador_id: string }[]>`
      SELECT alumno_id::text AS alumno_id, entrenador_id::text AS entrenador_id FROM comentarios_alumno
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
    return aPadres(filas[0]);
  },
  bloquear: leerComentarioParaResolver,
};

/** La foto, en `multimedia`. Quien la subió hace de entrenador de la propuesta. */
const DE_UNA_FOTO: Pick<Resolver<FotoParaResolver>, 'leerPadres' | 'bloquear'> = {
  leerPadres: leerPadresDeLaFoto,
  bloquear: leerFotoParaResolver,
};
