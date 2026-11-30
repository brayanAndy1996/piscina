import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { ArchivosEnDosPasos } from './archivos-en-dos-pasos';
import { type AudienciaDeMultimedia, puedeBorrar } from './dominio/visibilidad';
import { fotoNoEncontrada } from './errores';
import { esAlumnoDelEntrenador } from './lectura';
import { textoDelMes } from './respuestas';

export const ACCION_MULTIMEDIA_ELIMINADA = 'MULTIMEDIA_ELIMINADA';

/**
 * Borrar una foto (spec 014, criterio 21; RN-19, RNF-05, DR-4; DT-7, DT-8, DT-17). `DELETE /api/multimedia/{id}`: una transacción de la academia de la sesión, con el orden de
 * bloqueos de DT-8: `bloquearActorVigente` → la fila de la foto sin bloqueo (para conocer su alumno; 404 si no es UUID, no existe o no está `VISIBLE`) → la fila del alumno
 * `FOR UPDATE` → la foto `FOR UPDATE` (ya con el estado confirmado por quien borró antes) → «ahora» y M → `puedeBorrar` (el administrador, cualquiera; el entrenador, las suyas
 * mientras el alumno sea suyo) → `UPDATE` a `ELIMINADA` con quién y cuándo → una sola entrada `MULTIMEDIA_ELIMINADA`, sin claves ni nombres. Lo que no puede borrar, o ya no está
 * `VISIBLE` (también un segundo `DELETE`, DT-17), es el mismo 404 de siempre, sin escribir.
 *
 * Después de confirmar se borran los dos archivos del almacén y se anota `archivos_borrados_en`; si el almacén falla, la respuesta no cambia y la tarea de limpieza lo reintenta.
 */
@Injectable()
export class BorradoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly archivos: ArchivosEnDosPasos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(BorradoService.name);
  }

  async borrar(
    sesion: SesionVerificada,
    audiencia: AudienciaDeMultimedia,
    idPedido: string,
    ip: string | null,
  ): Promise<void> {
    const actor = actorDeSesion(sesion);
    const borrada = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      if (!PATRON_UUID.test(idPedido)) throw fotoNoEncontrada();
      const previas = await tx.cliente.$queryRaw<{ alumno_id: string }[]>`
        SELECT alumno_id::text AS alumno_id FROM multimedia
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${idPedido}::uuid AND estado = 'VISIBLE'`;
      const previa = previas[0];
      if (previa === undefined) throw fotoNoEncontrada();
      await tx.cliente.$queryRaw`
        SELECT 1 AS uno FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${previa.alumno_id}::uuid
           FOR UPDATE`;
      const filas = await tx.cliente.$queryRaw<
        {
          id: string;
          alumno_id: string;
          subido_por: string;
          anio: number;
          mes: number;
          estado: string;
          archivo_clave: string;
          miniatura_clave: string;
        }[]
      >`
        SELECT id::text AS id, alumno_id::text AS alumno_id, subido_por::text AS subido_por, anio::int AS anio, mes::int AS mes,
               estado::text AS estado, archivo_clave, miniatura_clave
          FROM multimedia
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${idPedido}::uuid
           FOR UPDATE`;
      const foto = filas[0];
      if (foto === undefined || foto.estado !== 'VISIBLE') throw fotoNoEncontrada();
      // «Ahora» y M, después de los bloqueos.
      const ahora = this.reloj.ahora();
      const suyo =
        audiencia === 'ENTRENADOR'
          ? await esAlumnoDelEntrenador(tx, actor.id, foto.alumno_id, anioYMesEnLima(ahora))
          : audiencia === 'ADMINISTRADOR';
      if (!puedeBorrar(audiencia, actor.id, { subidoPor: foto.subido_por }, suyo)) throw fotoNoEncontrada();

      await tx.cliente.$executeRaw`
        UPDATE multimedia
           SET estado = 'ELIMINADA', eliminada_en = ${ahora}::timestamptz, eliminada_por = ${actor.id}::uuid, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${foto.id}::uuid`;
      // La auditoría (criterio 21): quién, cuándo y de qué foto. Sin claves, sin nombres y sin DNI.
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_MULTIMEDIA_ELIMINADA,
        entidad: 'multimedia',
        entidadId: foto.id,
        datosAntes: { estado: 'VISIBLE', alumnoId: foto.alumno_id, mes: textoDelMes(foto.anio, foto.mes) },
        datosDespues: { estado: 'ELIMINADA' },
        ip,
      });
      return { id: foto.id, archivoClave: foto.archivo_clave, miniaturaClave: foto.miniatura_clave };
    });
    // Después de confirmar: los archivos. Un fallo no cambia la respuesta (la tarea lo reintenta).
    await this.archivos.borrarYAnotar(actor.academiaId, [borrada]);
  }
}
