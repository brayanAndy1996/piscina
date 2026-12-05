import { Inject, Injectable } from '@nestjs/common';
import { type CierresDelEntrenador, cierresDelEntrenadorSchema } from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerCierresDelEntrenador } from '../cierres';

/**
 * Los cierres y recuperaciones de las clases del entrenador de la sesión (spec 017b, criterio 37; HU-41, RN-18): los cierres vigentes con `fecha` desde el primer día del mes en curso de Lima que
 * afectan a clases suyas (por el `entrenador_id` actual), con el número de alumnos afectados y la recuperación de cada una. Una sola transacción de la academia, `REPEATABLE READ`, de lectura y sin
 * bloqueos; no audita. El entrenador sale de la sesión, nunca de la consulta. Sin nombres de alumnos (los ve en su lista, 012). Se valida con `cierresDelEntrenadorSchema`.
 */
@Injectable()
export class MisCierresService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string, entrenadorId: string): Promise<CierresDelEntrenador> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const cierres = await this.baseDatos.conAcademia(
      academiaId,
      (tx) => leerCierresDelEntrenador(tx, entrenadorId, { desde: `${hoy.slice(0, 7)}-01`, ahora }),
      { aislamiento: 'RepeatableRead' },
    );
    return cierresDelEntrenadorSchema.parse({ hoy, cierres });
  }
}
