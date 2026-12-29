import { Inject, Injectable } from '@nestjs/common';
import {
  type CajaDelDia,
  type FiltroResumenDelDia,
  MENSAJE_FECHA_FUTURA_DEL_RESUMEN,
  type RespuestaResumenDelDia,
} from '@aquagestion/contratos';
import { aDecimal, aTextoMonto } from '../../comun/dinero';
import { fechaDeBase, hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import type { SesionVerificada } from '../autenticacion/tipos';
import { condicionDeAlcance } from './alcance';
import {
  type ColumnasDeCierreDeCaja,
  diferenciasDelCierre,
  filaDelCierreDeCaja,
  montosDelCierre,
} from './dominio/cierre';
import { esDeOtroDia } from './dominio/dia';
import {
  type CajaParaTotales,
  esperadoDeCaja,
  sumarTotalesDelDia,
  totalesDeCierresATexto,
} from './dominio/resumen-del-dia';
import { consultaInvalida } from './errores';

interface FilaDelDia extends ColumnasDeCierreDeCaja {
  id: string;
  estado: 'ABIERTA' | 'CERRADA';
  fecha: string;
  abierta_en: Date;
  monto_inicial: string;
  abierta_por_id: string;
  abierta_por_nombres: string;
  abierta_por_apellidos: string;
  ingresos_efectivo: string;
  ingresos_yape: string;
  ingresos_transferencia: string;
  egresos_efectivo: string;
  cierre_numero: number | null;
  cierre_tardio: boolean | null;
  cierre_cerrado_por_id: string | null;
  cierre_cerrado_por_nombres: string | null;
  cierre_cerrado_por_apellidos: string | null;
  cierre_cerrado_en: Date | null;
}

/**
 * El resumen de las cajas del día (spec 030b, criterios 34 a 36; HU-27, D-39 punto 4): las cajas cuya `fecha` (la de su apertura en Lima) es la pedida,
 * dentro del alcance del rol (la misma `condicionDeAlcance` del historial: el administrador todas, la secretaria las suyas), con sus montos de ahora, su
 * cierre vigente (el que no se reabrió) y los totales del día. Solo lectura: corre en un `conAcademia` de la academia de la sesión, sin
 * `bloquearActorVigente`, sin `FOR UPDATE` y sin auditoría. "Hoy" sale de `RELOJ` en America/Lima. Una sola consulta (una sola foto de la base); los
 * montos viajan como texto en la consulta y se suman con `Decimal` (nunca `number`).
 */
@Injectable()
export class ResumenDelDiaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** `consulta` ya pasó por `filtroResumenDelDiaSchema`: aquí se aplica la fecha por omisión (hoy en Lima) y se rechaza una fecha posterior a hoy. */
  async resumir(sesion: SesionVerificada, consulta: FiltroResumenDelDia): Promise<RespuestaResumenDelDia> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const fecha = consulta.fecha ?? hoy;
    if (fecha > hoy) throw consultaInvalida('fecha', MENSAJE_FECHA_FUTURA_DEL_RESUMEN);

    const usuario = sesion.usuario;
    const filas = await this.baseDatos.conAcademia(usuario.academiaId, async (tx) => {
      const alcance = condicionDeAlcance(usuario.rol, usuario.id);
      return tx.cliente.$queryRaw<FilaDelDia[]>`
        SELECT c.id::text AS id, c.estado::text AS estado, c.fecha::text AS fecha, c.abierta_en AS abierta_en,
               c.monto_inicial::text AS monto_inicial,
               u.id::text AS abierta_por_id, u.nombres AS abierta_por_nombres, u.apellidos AS abierta_por_apellidos,
               s.ingresos_efectivo::text AS ingresos_efectivo, s.ingresos_yape::text AS ingresos_yape,
               s.ingresos_transferencia::text AS ingresos_transferencia, s.egresos_efectivo::text AS egresos_efectivo,
               uc.numero::int AS cierre_numero, uc.monto_declarado::text AS cierre_monto_declarado,
               uc.esperado_efectivo::text AS cierre_esperado_efectivo, uc.ingresos_yape::text AS cierre_ingresos_yape,
               uc.ingresos_transferencia::text AS cierre_ingresos_transferencia, uc.declarado_yape::text AS cierre_declarado_yape,
               uc.declarado_transferencia::text AS cierre_declarado_transferencia, uc.recibido_por AS cierre_recibido_por,
               uc.tardio AS cierre_tardio, uc.cerrado_por::text AS cierre_cerrado_por_id,
               uc.nombres AS cierre_cerrado_por_nombres, uc.apellidos AS cierre_cerrado_por_apellidos,
               uc.cerrado_en AS cierre_cerrado_en
          FROM cajas c
          JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.abierta_por
          CROSS JOIN LATERAL (
            SELECT coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'INGRESO'::tipo_movimiento_caja AND m.metodo = 'EFECTIVO'::metodo_pago), 0) AS ingresos_efectivo,
                   coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'INGRESO'::tipo_movimiento_caja AND m.metodo = 'YAPE'::metodo_pago), 0) AS ingresos_yape,
                   coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'INGRESO'::tipo_movimiento_caja AND m.metodo = 'TRANSFERENCIA'::metodo_pago), 0) AS ingresos_transferencia,
                   coalesce(sum(m.monto) FILTER (WHERE m.tipo = 'EGRESO'::tipo_movimiento_caja), 0) AS egresos_efectivo
              FROM movimientos_caja m
             WHERE m.academia_id = c.academia_id AND m.caja_id = c.id
          ) s
          LEFT JOIN LATERAL (
            SELECT k.numero, k.monto_declarado, k.esperado_efectivo, k.ingresos_yape, k.ingresos_transferencia, k.declarado_yape,
                   k.declarado_transferencia, k.recibido_por, k.tardio, k.cerrado_por, k.cerrado_en,
                   cp.nombres, cp.apellidos
              FROM cierres_caja k
              JOIN usuarios cp ON cp.academia_id = k.academia_id AND cp.id = k.cerrado_por
             WHERE k.academia_id = c.academia_id AND k.caja_id = c.id AND k.reabierto_en IS NULL
             ORDER BY k.numero DESC
             LIMIT 1
          ) uc ON true
         WHERE c.academia_id = ${tx.academiaId}::uuid
           AND c.fecha = ${fecha}::date
           ${alcance}
         ORDER BY c.abierta_en, c.id`;
    });

    const armadas = filas.map((fila) => this.armarCaja(fila, ahora));
    const totales = sumarTotalesDelDia(armadas.map((armada) => armada.paraTotales));
    return {
      fecha,
      cajas: armadas.map((armada) => armada.caja),
      totales: {
        montoInicial: aTextoMonto(totales.montoInicial),
        ingresos: {
          efectivo: aTextoMonto(totales.ingresos.efectivo),
          yape: aTextoMonto(totales.ingresos.yape),
          transferencia: aTextoMonto(totales.ingresos.transferencia),
        },
        egresos: { efectivo: aTextoMonto(totales.egresos) },
        esperado: {
          efectivo: aTextoMonto(totales.esperado.efectivo),
          yape: aTextoMonto(totales.esperado.yape),
          transferencia: aTextoMonto(totales.esperado.transferencia),
        },
        ...totalesDeCierresATexto(totales),
        cajasAbiertas: totales.cajasAbiertas,
        cajasCerradas: totales.cajasCerradas,
      },
    };
  }

  /** Una fila de la consulta como la caja de la respuesta y como la caja para los totales (los mismos `Decimal`). */
  private armarCaja(fila: FilaDelDia, ahora: Date): { caja: CajaDelDia; paraTotales: CajaParaTotales } {
    const montoInicial = aDecimal(fila.monto_inicial);
    const ingresos = {
      efectivo: aDecimal(fila.ingresos_efectivo),
      yape: aDecimal(fila.ingresos_yape),
      transferencia: aDecimal(fila.ingresos_transferencia),
    };
    const egresos = aDecimal(fila.egresos_efectivo);
    const esperado = esperadoDeCaja({ montoInicial, ingresos, egresos });

    let cierre: CajaDelDia['cierre'] = null;
    let cierreDecimal: CajaParaTotales['cierre'] = null;
    const montos = filaDelCierreDeCaja(fila);
    if (
      montos !== null &&
      fila.cierre_numero !== null &&
      fila.cierre_tardio !== null &&
      fila.cierre_cerrado_por_id !== null
    ) {
      cierreDecimal = diferenciasDelCierre(montos);
      cierre = {
        numero: fila.cierre_numero,
        ...montosDelCierre(montos),
        tardio: fila.cierre_tardio,
        cerradoPor: {
          id: fila.cierre_cerrado_por_id,
          nombres: fila.cierre_cerrado_por_nombres ?? '',
          apellidos: fila.cierre_cerrado_por_apellidos ?? '',
        },
        cerradoEn: fechaDeBase(fila.cierre_cerrado_en).toISOString(),
      };
    }
    return {
      caja: {
        id: fila.id,
        estado: fila.estado,
        deOtroDia: esDeOtroDia(fila.fecha, ahora),
        abiertaPor: {
          id: fila.abierta_por_id,
          nombres: fila.abierta_por_nombres,
          apellidos: fila.abierta_por_apellidos,
        },
        abiertaEn: fechaDeBase(fila.abierta_en).toISOString(),
        montoInicial: aTextoMonto(montoInicial),
        ingresos: {
          efectivo: aTextoMonto(ingresos.efectivo),
          yape: aTextoMonto(ingresos.yape),
          transferencia: aTextoMonto(ingresos.transferencia),
        },
        egresos: { efectivo: aTextoMonto(egresos) },
        esperado: {
          efectivo: aTextoMonto(esperado.efectivo),
          yape: aTextoMonto(esperado.yape),
          transferencia: aTextoMonto(esperado.transferencia),
        },
        cierre,
      },
      paraTotales: { estado: fila.estado, montoInicial, ingresos, egresos, esperado, cierre: cierreDecimal },
    };
  }
}
