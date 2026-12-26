import { Inject, Injectable } from '@nestjs/common';
import {
  DIAS_DE_RECHAZADAS,
  type MisPropuestas,
  misPropuestasSchema,
  TOPE_DE_MIS_PROPUESTAS,
  type TipoDeAprobacion,
} from '@aquagestion/contratos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';

const UN_DIA_MS = 24 * 60 * 60 * 1000;

interface FilaDePropuesta {
  id: string;
  tipo: TipoDeAprobacion;
  alumno_id: string;
  alumno_nombres: string;
  alumno_apellidos: string;
  estado: 'PENDIENTE' | 'RECHAZADA';
  motivo_rechazo: string | null;
  creado_en: Date;
  resuelta_en: Date | null;
}

/**
 * «Mis propuestas» (spec 041a, criterio 29, y 041b, criterio 46): lo del entrenador de la sesión, de cualquier alumno visible: lo pendiente y lo rechazado en los últimos 30 días, de los cuatro tipos, del más
 * nuevo al más antiguo y como mucho 100. Nada de otro entrenador, nada de un alumno que ya no es visible y nunca quién resolvió. Una sola sentencia de solo lectura.
 */
@Injectable()
export class MisPropuestasService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string, entrenadorId: string): Promise<MisPropuestas> {
    const desde = new Date(this.reloj.ahora().getTime() - DIAS_DE_RECHAZADAS * UN_DIA_MS);
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) => tx.cliente.$queryRaw<FilaDePropuesta[]>`
        WITH mias AS (
          SELECT id, 'EVALUACION' AS tipo, alumno_id, estado::text AS estado, motivo_rechazo, creado_en, resuelta_en
            FROM propuestas_evaluacion
           WHERE academia_id = ${tx.academiaId}::uuid AND entrenador_id = ${entrenadorId}::uuid
             AND (estado = 'PENDIENTE' OR (estado = 'RECHAZADA' AND resuelta_en >= ${desde}::timestamptz))
          UNION ALL
          SELECT id, 'COMENTARIO', alumno_id, estado::text, motivo_rechazo, creado_en, resuelta_en
            FROM comentarios_alumno
           WHERE academia_id = ${tx.academiaId}::uuid AND entrenador_id = ${entrenadorId}::uuid
             AND (estado = 'PENDIENTE' OR (estado = 'RECHAZADA' AND resuelta_en >= ${desde}::timestamptz))
          UNION ALL
          SELECT id, 'NIVEL', alumno_id, estado::text, motivo_rechazo, creado_en, resuelta_en
            FROM solicitudes_cambio_nivel
           WHERE academia_id = ${tx.academiaId}::uuid AND entrenador_id = ${entrenadorId}::uuid
             AND (estado = 'PENDIENTE' OR (estado = 'RECHAZADA' AND resuelta_en >= ${desde}::timestamptz))
          UNION ALL
          SELECT id, 'FOTO', alumno_id, estado::text, motivo_rechazo, creado_en, resuelta_en
            FROM multimedia
           WHERE academia_id = ${tx.academiaId}::uuid AND subido_por = ${entrenadorId}::uuid
             AND (estado = 'PENDIENTE' OR (estado = 'RECHAZADA' AND resuelta_en >= ${desde}::timestamptz))
        )
        SELECT m.id::text AS id, m.tipo, a.id::text AS alumno_id, a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos,
               m.estado, m.motivo_rechazo, m.creado_en, m.resuelta_en
          FROM mias m
          JOIN alumnos a ON a.academia_id = ${tx.academiaId}::uuid AND a.id = m.alumno_id AND a.estado NOT IN ('CLIENTE', 'INACTIVO')
         ORDER BY m.creado_en DESC, m.id DESC
         LIMIT ${TOPE_DE_MIS_PROPUESTAS}::int`,
    );
    return misPropuestasSchema.parse({
      propuestas: filas.map((fila) => ({
        id: fila.id,
        tipo: fila.tipo,
        alumno: { id: fila.alumno_id, nombres: fila.alumno_nombres, apellidos: fila.alumno_apellidos },
        estado: fila.estado,
        motivoRechazo: fila.motivo_rechazo,
        creadaEn: fila.creado_en.toISOString(),
        resueltaEn: fila.resuelta_en === null ? null : fila.resuelta_en.toISOString(),
      })),
    });
  }
}
