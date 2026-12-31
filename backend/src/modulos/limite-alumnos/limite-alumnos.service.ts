import { Inject, Injectable } from '@nestjs/common';
import type { RespuestaConsumoDeAlumnos, RespuestaLimiteDeAlumnos } from '@aquagestion/contratos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService, ipParaAuditoria } from '../auditoria';
import { bloquearCambioDeLimite } from './bloqueo';
import { contarParaElLimite, leerLimite } from './conteo';
import { avisoDeLimite } from './dominio/aviso';

/** Acción y entidad de la auditoría del límite (spec 049, criterio 4). El id de la entidad es el de la academia. */
export const ACCION_LIMITE_DE_ALUMNOS_CAMBIADO = 'LIMITE_DE_ALUMNOS_CAMBIADO';
const ENTIDAD_LIMITE = 'limite_alumnos';

/**
 * El límite de alumnos de una academia (spec 049): el Superadmin lo consulta y lo cambia, y el personal de la academia ve su consumo. Todo corre con `conAcademia`, que responde 404
 * `ACADEMIA_NO_ENCONTRADA` o 403 `ACADEMIA_SUSPENDIDA`. Las respuestas se arman campo a campo: al Superadmin no le sale ningún dato interno (D-29).
 */
@Injectable()
export class LimiteAlumnosService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** `GET /api/plataforma/academias/{id}/limite-alumnos`: no escribe. */
  consultar(academiaId: string): Promise<RespuestaLimiteDeAlumnos> {
    const ahora = this.reloj.ahora();
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const limite = await leerLimite(tx);
      const { activos } = await contarParaElLimite(tx, ahora);
      return { limite, activos };
    });
  }

  /**
   * `PUT …/limite-alumnos`, con la auditoría en la misma transacción. Con el mismo valor no escribe ni audita. El bloqueo consultivo (siempre, también sin fila) ordena los cambios simultáneos
   * entre sí y con los envíos: el «antes» del segundo es el «después» del primero. Un límite menor que el consumo se guarda y no toca a nadie (criterio 3).
   */
  cambiar(
    academiaId: string,
    limite: number | null,
    superadminId: string,
    ip: string | null,
  ): Promise<RespuestaLimiteDeAlumnos> {
    const ahora = this.reloj.ahora();
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      await bloquearCambioDeLimite(tx);
      const previo = await leerLimite(tx);
      if (previo !== limite) {
        await tx.cliente.$executeRaw`
          INSERT INTO limites_alumnos (academia_id, limite, creado_en, actualizado_en)
          VALUES (${tx.academiaId}::uuid, ${limite}::int, ${ahora}::timestamptz, ${ahora}::timestamptz)
          ON CONFLICT (academia_id) DO UPDATE SET limite = EXCLUDED.limite, actualizado_en = EXCLUDED.actualizado_en`;
        await this.auditoria.registrarEnAcademia(tx, {
          actorTipo: 'SUPERADMIN',
          actorId: superadminId,
          accion: ACCION_LIMITE_DE_ALUMNOS_CAMBIADO,
          entidad: ENTIDAD_LIMITE,
          entidadId: tx.academiaId,
          datosAntes: { limite: previo },
          datosDespues: { limite },
          ip: ipParaAuditoria(ip),
        });
      }
      const { activos } = await contarParaElLimite(tx, ahora);
      return { limite, activos };
    });
  }

  /** `GET /api/limite-alumnos`: el consumo y el aviso de la academia de la sesión. */
  consumo(academiaId: string): Promise<RespuestaConsumoDeAlumnos> {
    const ahora = this.reloj.ahora();
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const limite = await leerLimite(tx);
      const { activos, tomados } = await contarParaElLimite(tx, ahora);
      return { limite, activos, aviso: avisoDeLimite({ limite, activos, tomados }) };
    });
  }
}
