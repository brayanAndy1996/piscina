import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { respuestaDatosAnterioresSchema, type RespuestaDatosAnteriores } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { instantesDelRangoEnLima } from '../reportes/dominio/instantes';
import { describirDatosAnteriores } from './dominio/datos-anteriores';

export const ACCION_DATOS_ANTERIORES_CONSULTADOS = 'DATOS_ANTERIORES_CONSULTADOS';

/** La edición que se quiere ver: solo las columnas que la API puede leer. */
interface Edicion {
  auditoria_id: string;
  fecha_hora: Date;
  campos: unknown;
  antes: unknown;
  despues: unknown;
  alumno_id: string;
  nombres: string;
  apellidos: string;
  estado: string;
}

/**
 * `GET /api/auditoria/{id}/datos-anteriores` (spec 036, criterios 23 y 24). El único lugar por el que salen los valores de una edición, y sin los de salud (la
 * base no se los da a la API). Es un `GET` que registra, como la ficha de la 041a: en una sola transacción, `bloquearActorVigente` (401 si dejó de estar vigente),
 * la edición (404 si es de otra operación, de otra academia o no existe) y la entrada `DATOS_ANTERIORES_CONSULTADOS`, como mucho una por persona, edición y día
 * de Lima: un bloqueo consultivo por academia, persona y edición serializa la comprobación y el `INSERT`; con la entrada de hoy ya puesta no se toma. Si no se
 * puede registrar, la transacción falla y no se entrega nada. `READ COMMITTED`, para ver lo que confirmó quien tenía el bloqueo.
 */
@Injectable()
export class DatosAnterioresService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly auditoria: AuditoriaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DatosAnterioresService.name);
  }

  async leer(sesion: SesionVerificada, id: string, ip: string | null): Promise<RespuestaDatosAnteriores> {
    const actor = actorDeSesion(sesion);
    const edicion = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      const encontrada = await this.leerEdicion(tx, id.toLowerCase());
      if (encontrada === null) throw new NotFoundException();
      await this.registrarConsulta(tx, actor.id, encontrada, ip);
      return encontrada;
    });
    return respuestaDatosAnterioresSchema.parse({
      alumno: {
        id: edicion.alumno_id,
        nombres: edicion.nombres,
        apellidos: edicion.apellidos,
        inactivo: edicion.estado === 'INACTIVO',
      },
      datos: describirDatosAnteriores(edicion),
    });
  }

  private async leerEdicion(tx: TransaccionAcademia, auditoriaId: string): Promise<Edicion | null> {
    const filas = await tx.cliente.$queryRaw<Edicion[]>`
      SELECT a.id::text AS auditoria_id, a.fecha_hora, a.datos_despues -> 'campos' AS campos,
             c.valores_antes_visibles AS antes, c.valores_despues_visibles AS despues,
             al.id::text AS alumno_id, al.nombres, al.apellidos, al.estado::text AS estado
        FROM auditoria a
        JOIN cambios_datos_alumno c ON c.academia_id = a.academia_id AND c.auditoria_id = a.id AND c.academia_id = ${tx.academiaId}::uuid
        JOIN alumnos al ON al.academia_id = c.academia_id AND al.id = c.alumno_id AND al.academia_id = ${tx.academiaId}::uuid
       WHERE a.academia_id = ${tx.academiaId}::uuid AND a.id = ${auditoriaId}::uuid AND a.accion = 'ALUMNO_DATOS_EDITADOS'`;
    return filas[0] ?? null;
  }

  /** Quién, cuándo, desde qué IP, de qué alumno y de qué edición, sin valores (P-3). */
  private async registrarConsulta(
    tx: TransaccionAcademia,
    actorId: string,
    edicion: Edicion,
    ip: string | null,
  ): Promise<void> {
    if (await this.yaRegistrada(tx, actorId, edicion)) return;
    await tx.cliente.$queryRaw`
      SELECT pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(${`datos-anteriores:${tx.academiaId}:${actorId}:${edicion.auditoria_id}`}::text, 0))::text AS tomado`;
    if (await this.yaRegistrada(tx, actorId, edicion)) return;
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId,
      accion: ACCION_DATOS_ANTERIORES_CONSULTADOS,
      entidad: 'alumno',
      entidadId: edicion.alumno_id,
      datosDespues: { auditoriaId: edicion.auditoria_id, editadoEn: edicion.fecha_hora.toISOString() },
      ip,
    });
  }

  /** Si esta persona ya tiene hoy (día de Lima) su entrada de esta edición. Entra por el índice del alumno (`entidad`, `entidad_id`, fecha). */
  private async yaRegistrada(tx: TransaccionAcademia, actorId: string, edicion: Edicion): Promise<boolean> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const delDia = instantesDelRangoEnLima(hoy, hoy);
    const filas = await tx.cliente.$queryRaw<{ uno: number }[]>`
      SELECT 1 AS uno FROM auditoria
       WHERE academia_id = ${tx.academiaId}::uuid AND entidad = 'alumno' AND entidad_id = ${edicion.alumno_id}
         AND fecha_hora >= ${delDia.inicio}::timestamptz AND fecha_hora < ${delDia.finExclusivo}::timestamptz
         AND accion = ${ACCION_DATOS_ANTERIORES_CONSULTADOS} AND actor_id = ${actorId}::uuid
         AND datos_despues ->> 'auditoriaId' = ${edicion.auditoria_id}
       LIMIT 1`;
    return filas.length > 0;
  }
}
