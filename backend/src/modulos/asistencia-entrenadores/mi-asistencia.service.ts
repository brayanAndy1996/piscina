import { Inject, Injectable } from '@nestjs/common';
import {
  miAsistenciaDeEntrenadorSchema,
  type MiAsistenciaDeEntrenador,
  ultimoDiaDelMesDeHoy,
} from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { hoyEnLima } from '../../comun/fechas';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { fechaPermitida } from './dominio/decision';
import { leerRegistrosDeEntrenadores } from './registros';

/**
 * «Mi asistencia» (spec 035b, criterio 28; P-7): los registros propios del mes en curso o del anterior y sus totales. Es la misma lectura de R6 filtrada por el entrenador de la sesión, sin quién lo reemplazó,
 * sin motivos ni método. Solo lectura, sin auditoría.
 */
@Injectable()
export class MiAsistenciaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  leer(academiaId: string, entrenadorId: string, pedido: string | undefined): Promise<MiAsistenciaDeEntrenador> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const hoy = hoyEnLima(ahora);
        const mes = pedido ?? hoy.slice(0, 7);
        // Del mes anterior al de hoy: su día 1 cae entre el 1 del mes anterior y hoy.
        if (!fechaPermitida(`${mes}-01`, hoy)) {
          throw new ErrorNegocio(400, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
            errores: [{ campo: 'mes', mensaje: 'El mes debe ser este o el anterior.' }],
          });
        }
        const hasta = mes === hoy.slice(0, 7) ? hoy : ultimoDiaDelMesDeHoy(`${mes}-01`);
        const { registros, totales } = await leerRegistrosDeEntrenadores(
          tx,
          { desde: `${mes}-01`, hasta },
          ahora,
          entrenadorId,
        );
        return miAsistenciaDeEntrenadorSchema.parse({
          mes,
          registros: registros.map((registro) => ({
            fecha: registro.fecha,
            clase: registro.clase,
            horaInicio: registro.horaInicio,
            horaFin: registro.horaFin,
            resultado: registro.resultado,
            horaLlegada: registro.horaLlegada,
            estadoLlegada: registro.estadoLlegada,
            reemplazada: registro.reemplazadoPor !== null,
          })),
          totales,
        });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }
}
