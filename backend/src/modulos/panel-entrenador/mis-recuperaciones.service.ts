import { Inject, Injectable } from '@nestjs/common';
import { type RecuperacionesDelEntrenador, recuperacionesDelEntrenadorSchema } from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerRecuperacionesDelEntrenador } from '../recuperables';

/**
 * Las recuperaciones agendadas en las clases del entrenador de la sesión (spec 018b, criterio 37; RN-18, RN-21): las `AGENDADA` con fecha desde hoy de Lima en clases suyas (por el `entrenador_id`
 * actual), con la fecha, la hora y el nivel de la clase y el nombre de quien recupera. Una sola transacción de la academia, `REPEATABLE READ`, de lectura y sin bloqueos; no audita. El entrenador sale de
 * la sesión, nunca de la consulta. Sin ids, DNI, ficha médica ni apoderado: no da acceso a la ficha (DR-12). Se valida con `recuperacionesDelEntrenadorSchema`.
 */
@Injectable()
export class MisRecuperacionesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string, entrenadorId: string): Promise<RecuperacionesDelEntrenador> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const recuperaciones = await this.baseDatos.conAcademia(
      academiaId,
      (tx) => leerRecuperacionesDelEntrenador(tx, entrenadorId, hoy),
      { aislamiento: 'RepeatableRead' },
    );
    return recuperacionesDelEntrenadorSchema.parse({ hoy, recuperaciones });
  }
}
