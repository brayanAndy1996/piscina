import { Injectable } from '@nestjs/common';
import { horaFinDeClaseParticular, LEYENDA_TICKET, type RespuestaTicket } from '@aquagestion/contratos';
import { aTextoMonto } from '../../comun/dinero';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { leerConfiguracion } from '../configuracion/lectura';
import { PinoLogger } from 'nestjs-pino';
import { descuentoAplicadoDeLaFila, type FilaDeMatriculaConDescuento } from './dominio/total';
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
  /** Nulos en el ticket de una clase particular (016, DT-9): no tiene matrícula ni plan. */
  plan: string | null;
  anio: number | null;
  mes: number | null;
  academia_nombre: string;
  cobrador_nombres: string;
  cobrador_apellidos: string;
  /** Lo que `totalACobrar` necesita de la matrícula con un descuento aplicado (015, criterio 31) y el código, si lo hay. */
  monto_calculado: string | null;
  monto_ajustado: string | null;
  precio_plan: string | null;
  clases_por_mes_plan: number | null;
  clases_totales: number | null;
  descuento_codigo: string | null;
  descuento_tipo: 'PORCENTAJE' | 'MONTO_FIJO' | null;
  descuento_valor: string | null;
  /** Solo en el pago de una clase particular (016, criterio 27). */
  clase_fecha: string | null;
  clase_hora_inicio: string | null;
  clase_duracion: number | null;
  entrenador_nombres: string | null;
  entrenador_apellidos: string | null;
}

/** Los campos de la matrícula de una fila del ticket que no es de una clase particular: siempre existen (si no, la base está mal). */
function filaDeMatricula(fila: FilaDelTicket): FilaDeMatriculaConDescuento & { anio: number; mes: number } {
  if (
    fila.anio === null ||
    fila.mes === null ||
    fila.monto_calculado === null ||
    fila.precio_plan === null ||
    fila.clases_por_mes_plan === null ||
    fila.clases_totales === null
  ) {
    throw new Error('Un pago confirmado no tiene matrícula ni clase particular.');
  }
  return {
    anio: fila.anio,
    mes: fila.mes,
    monto_calculado: fila.monto_calculado,
    monto_ajustado: fila.monto_ajustado,
    precio_plan: fila.precio_plan,
    clases_por_mes_plan: fila.clases_por_mes_plan,
    clases_totales: fila.clases_totales,
    descuento_codigo: fila.descuento_codigo,
    descuento_tipo: fila.descuento_tipo,
    descuento_valor: fila.descuento_valor,
  };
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
               p.monto::text AS monto, a.nombres, a.apellidos, pl.nombre AS plan, m.anio::int AS anio, m.mes::int AS mes,
               ac.nombre AS academia_nombre, u.nombres AS cobrador_nombres, u.apellidos AS cobrador_apellidos,
               m.monto_calculado::text AS monto_calculado, m.monto_ajustado::text AS monto_ajustado, m.precio_plan::text AS precio_plan,
               m.clases_por_mes_plan::int AS clases_por_mes_plan, m.clases_totales::int AS clases_totales, d.codigo AS descuento_codigo,
               m.descuento_tipo::text AS descuento_tipo, m.descuento_valor::text AS descuento_valor,
               to_char(cp.fecha, 'YYYY-MM-DD') AS clase_fecha, to_char(cp.hora_inicio, 'HH24:MI') AS clase_hora_inicio,
               cp.duracion_minutos::int AS clase_duracion, ue.nombres AS entrenador_nombres, ue.apellidos AS entrenador_apellidos
          FROM pagos p
          JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
          LEFT JOIN matriculas m ON m.academia_id = p.academia_id AND m.id = p.matricula_id
          LEFT JOIN clases_particulares cp ON cp.academia_id = p.academia_id AND cp.id = p.clase_particular_id
          LEFT JOIN usuarios ue ON ue.academia_id = cp.academia_id AND ue.id = cp.entrenador_id
          LEFT JOIN descuentos d ON d.academia_id = m.academia_id AND d.id = m.descuento_id
          LEFT JOIN planes pl ON pl.academia_id = m.academia_id AND pl.id = m.plan_id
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
      // El ticket de una clase particular (016, criterio 27, DT-9): la clase en lugar del plan y el mes.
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
      const matricula = filaDeMatricula(fila);
      const descuento = descuentoAplicadoDeLaFila(matricula);
      return {
        ticket: {
          ...comun,
          plan: { nombre: fila.plan ?? '' },
          mes: `${matricula.anio}-${String(matricula.mes).padStart(2, '0')}`,
          ...final,
          // Sin descuento, la clave no existe (015, DT-6): el ticket de hoy no cambia.
          ...(descuento === undefined ? {} : { descuento }),
          ...cobrador,
        },
      };
    });
  }
}
