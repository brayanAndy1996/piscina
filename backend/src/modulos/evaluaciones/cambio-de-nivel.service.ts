import { Inject, Injectable } from '@nestjs/common';
import {
  type BandejaCambiosDeNivel,
  bandejaCambiosDeNivelSchema,
  type NivelNatacion,
  type RechazarCambioNivel,
  type RespuestaAprobacion,
  respuestaAprobacionSchema,
  type RespuestaRecomendacion,
  respuestaRecomendacionSchema,
  TOPE_DE_LA_BANDEJA_DE_NIVEL,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo } from '../clases';
import { leerDiasYHorasDeMatriculas, pasarElNivelALosMesesFuturos } from '../matriculas';
import { bloquearMatriculasDelAlumno, leerMatriculasFuturas } from '../mensualidades/lectura';
import { alumnoInactivo, nivelDesactualizado, recomendacionNoEncontrada, solicitudYaResuelta } from './errores';
import { leerPendientes, leerRecomendacion } from './lectura';
import { aRecomendacion } from './respuestas';

export const ACCION_NIVEL_CAMBIADO = 'NIVEL_CAMBIADO';
export const ACCION_CAMBIO_NIVEL_RECHAZADO = 'CAMBIO_NIVEL_RECHAZADO';

interface FilaDelAlumnoBloqueado {
  id: string;
  nivel: NivelNatacion;
  estado: string;
}

interface FilaDeLaSolicitudBloqueada {
  id: string;
  alumno_id: string;
  estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';
  nivel_actual: NivelNatacion;
  nivel_propuesto: NivelNatacion;
}

/** Lo que las dos resoluciones comparten: la recomendación y su alumno, los dos bloqueados con `FOR UPDATE` en ese orden. */
interface Bloqueadas {
  readonly alumno: FilaDelAlumnoBloqueado;
  readonly solicitud: FilaDeLaSolicitudBloqueada;
}

/**
 * La bandeja de cambios de nivel de recepción y su resolución (spec 013, criterios 16 a 19; HU-21, D-07, RNF-06, DR-6, DR-7, DT-6, DT-15, DT-20, DT-21). Las dos resoluciones
 * (aprobar y rechazar) siguen el mismo orden de bloqueos, en una transacción de la academia de la sesión: `bloquearActorVigente` con el entrenador como objetivo (041a) → la recomendación sin
 * bloqueo, solo para conocer su alumno (404 si el id no es UUID, no existe o es de otra academia) → la fila del alumno con `FOR UPDATE` → la recomendación con `FOR UPDATE` →
 * «ahora» → las comprobaciones → las escrituras. Quien llega segundo a una carrera espera al primero, lee el estado confirmado y responde 409 `SOLICITUD_YA_RESUELTA`.
 *
 * Aprobar cambia `alumnos.nivel` y la recomendación (y audita `NIVEL_CAMBIADO`): no toca la matrícula de M, las clases, las asistencias, los pagos ni la caja (DR-7, DT-20); recepción mueve las clases de M
 * con «Cambiar horario» de la 010c. Desde la 039c (criterio 43), las filas del horario de las matrículas posteriores a M pasan al nivel nuevo: entonces bloquea las matrículas del alumno y las horas de esas filas
 * (`bloquearHorasParaCupo`, cambia quién es afectado de un cierre).
 */
@Injectable()
export class CambioDeNivelService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CambioDeNivelService.name);
  }

  /**
   * `GET /api/cambios-de-nivel` (criterio 16): las `PENDIENTE` de la academia, de la más antigua a la más nueva, como mucho 200 (`hayMas` si hubiera más; DT-21). Una lectura
   * `REPEATABLE READ`, sin bloqueos ni escrituras (DT-14). Sin DNI ni datos médicos: del alumno, solo nombre y nivel.
   */
  async bandeja(academiaId: string): Promise<BandejaCambiosDeNivel> {
    const leidas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) => leerPendientes(tx, TOPE_DE_LA_BANDEJA_DE_NIVEL + 1),
      {
        aislamiento: 'RepeatableRead',
      },
    );
    return bandejaCambiosDeNivelSchema.parse({
      pendientes: leidas.slice(0, TOPE_DE_LA_BANDEJA_DE_NIVEL).map((fila) => ({
        id: fila.id,
        alumno: {
          id: fila.alumnoId,
          nombres: fila.alumnoNombres,
          apellidos: fila.alumnoApellidos,
          nivel: fila.alumnoNivel,
        },
        nivelActual: fila.nivelActual,
        nivelPropuesto: fila.nivelPropuesto,
        motivo: fila.motivo,
        entrenador: { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos },
        creadaEn: fila.creadaEn.toISOString(),
      })),
      hayMas: leidas.length > TOPE_DE_LA_BANDEJA_DE_NIVEL,
    });
  }

  /** `POST /api/cambios-de-nivel/{id}/aprobacion` (criterio 17). */
  async aprobar(sesion: SesionVerificada, solicitudIdPedido: string, ip: string | null): Promise<RespuestaAprobacion> {
    const actor = actorDeSesion(sesion);
    const respuesta = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await this.bloquearUsuarios(tx, actor, solicitudIdPedido, ip);
      const { alumno, solicitud } = await this.bloquear(tx, solicitudIdPedido);
      // Las matrículas de los meses posteriores a M pasan al nivel nuevo (039c, criterio 43): se bloquean las del alumno y las horas de las futuras.
      const futuras = await leerMatriculasFuturas(tx, alumno.id, anioYMesEnLima(this.reloj.ahora()));
      if (futuras.length > 0) {
        await bloquearMatriculasDelAlumno(tx, alumno.id);
        const horas = await leerDiasYHorasDeMatriculas(tx, futuras);
        await bloquearHorasParaCupo(
          tx,
          horas.map((fila) => fila.horaInicio),
        );
      }
      const ahora = this.reloj.ahora();
      if (solicitud.estado !== 'PENDIENTE') throw solicitudYaResuelta(solicitud.estado);
      if (alumno.estado === 'INACTIVO') throw alumnoInactivo();
      if (alumno.nivel !== solicitud.nivel_actual) throw nivelDesactualizado();

      await tx.cliente.$executeRaw`
        UPDATE alumnos SET nivel = ${solicitud.nivel_propuesto}::nivel_natacion, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumno.id}::uuid`;
      await tx.cliente.$executeRaw`
        UPDATE solicitudes_cambio_nivel
           SET estado = 'APROBADA', resuelta_por = ${actor.id}::uuid, resuelta_en = ${ahora}::timestamptz, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${solicitud.id}::uuid`;
      // Las filas de los meses futuros pasan al nivel nuevo, sin pedir cupo (039c, criterio 43). Sin meses futuros no se escribe nada en el horario.
      if (futuras.length > 0) {
        await pasarElNivelALosMesesFuturos(tx, alumno.id, solicitud.nivel_propuesto, anioYMesEnLima(ahora), ahora);
      }
      // La auditoría (criterio 17): quién, cuándo y el nivel de antes y de después. Sin DNI ni nombres.
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_NIVEL_CAMBIADO,
        entidad: 'alumno',
        entidadId: alumno.id,
        datosAntes: { nivel: alumno.nivel },
        datosDespues: { nivel: solicitud.nivel_propuesto, solicitudId: solicitud.id },
        ip,
      });
      const resuelta = await leerRecomendacion(tx, solicitud.id);
      if (resuelta === null) throw new Error('La recomendación aprobada no se encuentra en su propia transacción.');
      return { recomendacion: aRecomendacion(resuelta), alumno: { id: alumno.id, nivel: solicitud.nivel_propuesto } };
    });
    return respuestaAprobacionSchema.parse(respuesta);
  }

  /** `POST /api/cambios-de-nivel/{id}/rechazo` (criterio 18): el mismo orden de bloqueos; `alumnos.nivel` no cambia. */
  async rechazar(
    sesion: SesionVerificada,
    solicitudIdPedido: string,
    datos: RechazarCambioNivel,
    ip: string | null,
  ): Promise<RespuestaRecomendacion> {
    const actor = actorDeSesion(sesion);
    const respuesta = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await this.bloquearUsuarios(tx, actor, solicitudIdPedido, ip);
      const { solicitud } = await this.bloquear(tx, solicitudIdPedido);
      const ahora = this.reloj.ahora();
      if (solicitud.estado !== 'PENDIENTE') throw solicitudYaResuelta(solicitud.estado);

      await tx.cliente.$executeRaw`
        UPDATE solicitudes_cambio_nivel
           SET estado = 'RECHAZADA', resuelta_por = ${actor.id}::uuid, resuelta_en = ${ahora}::timestamptz,
               motivo_rechazo = ${datos.motivo}, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${solicitud.id}::uuid`;
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_CAMBIO_NIVEL_RECHAZADO,
        entidad: 'solicitud_cambio_nivel',
        entidadId: solicitud.id,
        motivo: datos.motivo,
        datosAntes: { estado: 'PENDIENTE' },
        datosDespues: { estado: 'RECHAZADA' },
        ip,
      });
      const resuelta = await leerRecomendacion(tx, solicitud.id);
      if (resuelta === null) throw new Error('La recomendación rechazada no se encuentra en su propia transacción.');
      return { recomendacion: aRecomendacion(resuelta) };
    });
    return respuestaRecomendacionSchema.parse(respuesta);
  }

  /**
   * El primer bloqueo de las dos resoluciones (041a, F-1): quien resuelve y el entrenador que recomendó, en una sola sentencia ordenada por id, como en el resto de la bandeja. El entrenador
   * se lee antes sin bloquear (no cambia nunca); el 401 del actor gana a cualquier 404.
   */
  private async bloquearUsuarios(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    solicitudIdPedido: string,
    ip: string | null,
  ): Promise<void> {
    const previas = PATRON_UUID.test(solicitudIdPedido)
      ? await tx.cliente.$queryRaw<{ entrenador_id: string }[]>`
          SELECT entrenador_id::text AS entrenador_id FROM solicitudes_cambio_nivel
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${solicitudIdPedido}::uuid`
      : [];
    await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { objetivoId: previas[0]?.entrenador_id, registro: this.registro, ip },
    );
  }

  /**
   * El orden común de las dos resoluciones, después de `bloquearUsuarios`: la recomendación sin bloqueo (para conocer su alumno; 404), la fila del alumno con `FOR UPDATE` y
   * la recomendación con `FOR UPDATE`, ya con el estado confirmado por quien resolvió antes.
   */
  private async bloquear(tx: TransaccionAcademia, solicitudIdPedido: string): Promise<Bloqueadas> {
    if (!PATRON_UUID.test(solicitudIdPedido)) throw recomendacionNoEncontrada();
    const previas = await tx.cliente.$queryRaw<{ alumno_id: string }[]>`
      SELECT alumno_id::text AS alumno_id FROM solicitudes_cambio_nivel
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${solicitudIdPedido}::uuid`;
    const previa = previas[0];
    if (previa === undefined) throw recomendacionNoEncontrada();
    const alumnos = await tx.cliente.$queryRaw<FilaDelAlumnoBloqueado[]>`
      SELECT id::text AS id, nivel::text AS nivel, estado::text AS estado FROM alumnos
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${previa.alumno_id}::uuid
         FOR UPDATE`;
    const solicitudes = await tx.cliente.$queryRaw<FilaDeLaSolicitudBloqueada[]>`
      SELECT id::text AS id, alumno_id::text AS alumno_id, estado::text AS estado, nivel_actual::text AS nivel_actual, nivel_propuesto::text AS nivel_propuesto
        FROM solicitudes_cambio_nivel
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${solicitudIdPedido}::uuid
         FOR UPDATE`;
    const alumno = alumnos[0];
    const solicitud = solicitudes[0];
    // El alumno y la recomendación existen (la llave compuesta lo garantiza y nada se borra): si faltaran, es un error interno y no un caso de negocio.
    if (alumno === undefined || solicitud === undefined) {
      throw new Error('La recomendación o su alumno desaparecieron dentro de la transacción de la resolución.');
    }
    return { alumno, solicitud };
  }
}
