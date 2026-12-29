import { Injectable } from '@nestjs/common';
import { horaFinDeClaseParticular, LEYENDA_TICKET, type RespuestaTicket } from '@aquagestion/contratos';
import { aTextoMonto } from '../../comun/dinero';
import { periodoDelCobro } from '../../comun/periodo';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { leerConfiguracion } from '../configuracion/lectura';
import { PinoLogger } from 'nestjs-pino';
import { noEncontrado } from './errores';

interface FilaDelTicket {
  numero_ticket: number;
  verificado_en: Date;
  concepto: 'INSCRIPCION' | 'MENSUALIDAD' | 'CLASE_PARTICULAR';
  metodo: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA';
  numero_operacion: string | null;
  monto: string;
  nombres: string;
  apellidos: string;
  /** Nulos en el ticket de una clase particular (016, DT-9): no tiene cobro ni plan. */
  plan: string | null;
  anio: number | null;
  mes: number | null;
  meses: number | null;
  academia_nombre: string;
  cobrador_nombres: string;
  cobrador_apellidos: string;
  /** Solo en el pago de una clase particular (016, criterio 27). */
  clase_fecha: string | null;
  clase_hora_inicio: string | null;
  clase_duracion: number | null;
  entrenador_nombres: string | null;
  entrenador_apellidos: string | null;
}

/**
 * El ticket interno de un pago confirmado (spec 007a, criterios 25 a 27; HU-07, D-09, DR-4): los datos que imprime la web. Es una lectura sin
 * bloqueos, sin escritura y sin auditoría; se puede pedir las veces que haga falta. Un pago pendiente o rechazado, de otra academia, inexistente
 * o con un id que no es UUID responde el mismo 404 `NO_ENCONTRADO`. Nunca lleva el DNI de nadie (DR-4) ni ids internos.
 */
@Injectable()
export class TicketService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(TicketService.name);
  }

  async leer(academiaId: string, idPedido: string): Promise<RespuestaTicket> {
    if (!PATRON_UUID.test(idPedido)) throw noEncontrado();
    const id = idPedido.toLowerCase();
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const filas = await tx.cliente.$queryRaw<FilaDelTicket[]>`
        SELECT p.numero_ticket, p.verificado_en, p.concepto::text AS concepto, p.metodo::text AS metodo, p.numero_operacion,
               p.monto::text AS monto, a.nombres, a.apellidos, pl.nombre AS plan, c.anio::int AS anio, c.mes::int AS mes, c.meses::int AS meses,
               ac.nombre AS academia_nombre, u.nombres AS cobrador_nombres, u.apellidos AS cobrador_apellidos,
               to_char(cp.fecha, 'YYYY-MM-DD') AS clase_fecha, to_char(cp.hora_inicio, 'HH24:MI') AS clase_hora_inicio,
               cp.duracion_minutos::int AS clase_duracion, ue.nombres AS entrenador_nombres, ue.apellidos AS entrenador_apellidos
          FROM pagos p
          JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
          LEFT JOIN cobros c ON c.academia_id = p.academia_id AND c.id = p.cobro_id
          LEFT JOIN clases_particulares cp ON cp.academia_id = p.academia_id AND cp.id = p.clase_particular_id
          LEFT JOIN usuarios ue ON ue.academia_id = cp.academia_id AND ue.id = cp.entrenador_id
          LEFT JOIN planes pl ON pl.academia_id = c.academia_id AND pl.id = c.plan_id
          JOIN usuarios u ON u.academia_id = p.academia_id AND u.id = p.verificado_por
          JOIN academias ac ON ac.id = p.academia_id
         WHERE p.academia_id = ${tx.academiaId}::uuid AND p.id = ${id}::uuid AND p.estado = 'CONFIRMADO'::estado_pago`;
      const fila = filas[0];
      if (!fila) throw noEncontrado();
      const configuracion = await leerConfiguracion(tx, { registro: this.registro });
      const comun = {
        academia: { nombre: fila.academia_nombre, telefono: configuracion.telefono },
        numero: fila.numero_ticket,
        fechaHora: fila.verificado_en.toISOString(),
        alumno: { nombres: fila.nombres, apellidos: fila.apellidos },
        concepto: fila.concepto,
      };
      const final = {
        metodo: fila.metodo,
        numeroOperacion: fila.metodo === 'EFECTIVO' ? null : fila.numero_operacion,
        monto: aTextoMonto(fila.monto),
      };
      const cobrador = {
        cobradoPor: { nombres: fila.cobrador_nombres, apellidos: fila.cobrador_apellidos },
        leyenda: LEYENDA_TICKET,
      } as const;
      // El ticket de una clase particular (016, criterio 27, DT-9): la clase en lugar del plan y el periodo.
      if (fila.clase_fecha !== null && fila.clase_hora_inicio !== null && fila.clase_duracion !== null) {
        return {
          ticket: {
            ...comun,
            claseParticular: {
              fecha: fila.clase_fecha,
              horaInicio: fila.clase_hora_inicio,
              horaFin: horaFinDeClaseParticular(fila.clase_hora_inicio, fila.clase_duracion),
              entrenador: { nombres: fila.entrenador_nombres ?? '', apellidos: fila.entrenador_apellidos ?? '' },
            },
            ...final,
            ...cobrador,
          },
        };
      }
      // Es la única comprobación de que un pago confirmado tiene cobro o clase particular.
      if (fila.anio === null || fila.mes === null || fila.meses === null) {
        throw new Error('Un pago no tiene cobro ni clase particular.');
      }
      return {
        ticket: {
          ...comun,
          plan: { nombre: fila.plan ?? '' },
          periodo: periodoDelCobro({ anio: fila.anio, mes: fila.mes, meses: fila.meses }),
          ...final,
          ...cobrador,
        },
      };
    });
  }
}
