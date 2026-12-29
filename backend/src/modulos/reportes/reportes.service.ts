import { Inject, Injectable } from '@nestjs/common';
import {
  respuestaCierresCajaSchema,
  respuestaIngresosDiariosSchema,
  respuestaIngresosSchema,
  respuestaPagosEntrenadoresSchema,
  respuestaPagosYapeTransferenciaSchema,
  respuestaAjustesDeMontoSchema,
  TOPE_DE_FILAS_DE_REPORTE,
  type RespuestaCierresCaja,
  type RespuestaIngresos,
  type RespuestaIngresosDiarios,
  type RespuestaPagosEntrenadores,
  type RespuestaPagosYapeTransferencia,
  type RespuestaAjustesDeMonto,
} from '@aquagestion/contratos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import {
  contarCajasPorRango,
  contarCobrosAjustadosPorRango,
  contarIngresosPorRango,
  leerCajasPorRango,
  leerCobrosAjustadosPorRango,
  leerEgresosAgregadosPorRango,
  leerIngresosAgregadosPorRango,
  leerIngresosConDetallePorRango,
  leerMontosAjustadosPorRango,
} from '../caja';
import { contarPagosPorVerificarPorRango, leerPagosPorVerificarPorRango } from '../pagos';
import { contarPagos, listarPagos } from '../pagos-entrenadores';
import {
  type ConsultaCruda,
  type ConsultaResuelta,
  type ConsultaResueltaDeCajas,
  type ConsultaResueltaDeAjustes,
  type ConsultaResueltaDeIngresos,
  type ConsultaResueltaDePagosEntrenadores,
  type ConsultaResueltaDePagosYape,
  type ReporteDeDinero,
  resolverConsulta,
} from './acceso';
import { armarCierresDeCaja } from './dominio/cajas';
import { armarIngresosDiarios } from './dominio/cobros';
import { armarAjustesDeMonto, totalesDeAjustes } from './dominio/ajustes';
import { instantesDelRangoEnLima } from './dominio/instantes';
import { armarPagosEntrenadores } from './dominio/pagos-entrenadores';
import { armarPagosYape } from './dominio/pagos-yape';
import { armarEgresos, armarIngresos, calcularNeto, losEgresosAplican } from './dominio/ingresos';
import { type EtiquetasDeFiltros, filtrosParaLaRespuesta, leerEtiquetasDeFiltros } from './etiquetas';
import { reporteDemasiadoGrande } from './errores';
import type { SesionVerificada } from '../autenticacion/tipos';
import type { DefinicionDeReporte } from './exportacion/definicion';
import { documentoDeLectura } from './exportacion/documentos';

/** Lo que lee un reporte: su respuesta ya validada y los nombres de sus filtros (para decirlos en palabras en los archivos). */
export type LecturaDeReporte =
  | { readonly reporte: 'INGRESOS'; readonly respuesta: RespuestaIngresos; readonly etiquetas: EtiquetasDeFiltros }
  | {
      readonly reporte: 'INGRESOS_DIARIOS';
      readonly respuesta: RespuestaIngresosDiarios;
      readonly etiquetas: EtiquetasDeFiltros;
    }
  | {
      readonly reporte: 'CIERRES_CAJA';
      readonly respuesta: RespuestaCierresCaja;
      readonly etiquetas: EtiquetasDeFiltros;
    }
  | {
      readonly reporte: 'PAGOS_YAPE_TRANSFERENCIA';
      readonly respuesta: RespuestaPagosYapeTransferencia;
      readonly etiquetas: EtiquetasDeFiltros;
    }
  | {
      readonly reporte: 'AJUSTES_DE_MONTO';
      readonly respuesta: RespuestaAjustesDeMonto;
      readonly etiquetas: EtiquetasDeFiltros;
    }
  | {
      readonly reporte: 'PAGOS_ENTRENADORES';
      readonly respuesta: RespuestaPagosEntrenadores;
      readonly etiquetas: EtiquetasDeFiltros;
    };

const OPCIONES_DE_LECTURA = { aislamiento: 'RepeatableRead' } as const;

/** El nombre de la ruta de cada reporte de dinero en el nombre del archivo (033, DT-16). */
const NOMBRE_EN_EL_ARCHIVO: Readonly<Record<ReporteDeDinero, string>> = {
  INGRESOS: 'ingresos',
  INGRESOS_DIARIOS: 'ingresos-diarios',
  CIERRES_CAJA: 'cierres-caja',
  PAGOS_YAPE_TRANSFERENCIA: 'pagos-yape-transferencia',
  AJUSTES_DE_MONTO: 'ajustes-de-monto',
  PAGOS_ENTRENADORES: 'pagos-entrenadores',
};

/**
 * Los reportes de dinero R1, R2 y R3 (spec 033a), R8 y R14 (spec 033b) y R9 «Ajustes de monto» (spec 039). Cada uno corre en una sola transacción `REPEATABLE READ` de la academia de la sesión (una sola foto de la base, criterio 14),
 * sin `bloquearActorVigente`, sin `FOR UPDATE` y sin auditoría (P5), con el «ahora» de la lectura tomado dentro de la transacción (DT-20). Las cifras salen de la caja
 * (`lecturas-por-rango`) y se arman con `Decimal` en el dominio; cada respuesta se valida con su esquema estricto antes de salir. Antes de traer el detalle se cuentan las
 * filas y, pasadas 5 000, responde 422 (criterio 12). La respuesta del JSON y la de los archivos son la misma lectura.
 */
@Injectable()
export class ReportesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** Las comprobaciones de acceso y de parámetros de un reporte, antes de leer nada (criterio 2). */
  resolver(reporte: ReporteDeDinero, sesion: SesionVerificada, cruda: ConsultaCruda): ConsultaResuelta {
    return resolverConsulta(reporte, sesion, cruda, this.reloj.ahora());
  }

  /** La definición de un reporte de dinero para `ExportacionService` (034, DT-5): `VER_REPORTES_FINANCIEROS` y el código de siempre. */
  definicion(reporte: ReporteDeDinero): DefinicionDeReporte<ConsultaResuelta, LecturaDeReporte> {
    return {
      permiso: 'VER_REPORTES_FINANCIEROS',
      nombreEnArchivo: NOMBRE_EN_EL_ARCHIVO[reporte],
      resolver: (sesion, cruda) => this.resolver(reporte, sesion, cruda),
      leer: (academiaId, consulta) => this.leer(academiaId, consulta),
      documento: (lectura, contexto) => documentoDeLectura(lectura, contexto),
      periodoEnElNombre: ({ respuesta }) => `${respuesta.desde}-al-${respuesta.hasta}`,
    };
  }

  /** `GET /api/reportes/{reporte}`: la respuesta en JSON. */
  async leerEnJson(
    reporte: ReporteDeDinero,
    sesion: SesionVerificada,
    cruda: ConsultaCruda,
  ): Promise<LecturaDeReporte['respuesta']> {
    const lectura = await this.leer(sesion.usuario.academiaId, this.resolver(reporte, sesion, cruda));
    return lectura.respuesta;
  }

  /** La lectura de una consulta ya resuelta, en la academia dada (la de la sesión). */
  leer(academiaId: string, consulta: ConsultaResuelta): Promise<LecturaDeReporte> {
    switch (consulta.reporte) {
      case 'INGRESOS':
        return this.leerIngresos(academiaId, consulta);
      case 'INGRESOS_DIARIOS':
        return this.leerIngresosDiarios(academiaId, consulta);
      case 'CIERRES_CAJA':
        return this.leerCierresDeCaja(academiaId, consulta);
      case 'PAGOS_YAPE_TRANSFERENCIA':
        return this.leerPagosYape(academiaId, consulta);
      case 'AJUSTES_DE_MONTO':
        return this.leerAjustesDeMonto(academiaId, consulta);
      case 'PAGOS_ENTRENADORES':
        return this.leerPagosEntrenadores(academiaId, consulta);
    }
  }

  private leerIngresos(academiaId: string, consulta: ConsultaResueltaDeIngresos): Promise<LecturaDeReporte> {
    const { filtros } = consulta;
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const lectura = {
          desde: consulta.desde,
          hasta: consulta.hasta,
          rol: consulta.rol,
          usuarioId: consulta.usuarioId,
          personaId: filtros.personaId,
          metodo: filtros.metodo,
          concepto: filtros.concepto,
          planId: filtros.planId,
        };
        const agregados = await leerIngresosAgregadosPorRango(tx, lectura);
        const ajustados = await leerMontosAjustadosPorRango(tx, lectura);
        const egresosFilas = losEgresosAplican(filtros)
          ? await leerEgresosAgregadosPorRango(tx, {
              desde: consulta.desde,
              hasta: consulta.hasta,
              rol: consulta.rol,
              usuarioId: consulta.usuarioId,
              personaId: filtros.personaId,
              concepto: filtros.concepto,
            })
          : null;
        const etiquetas = await leerEtiquetasDeFiltros(tx, filtros);

        const ingresos = armarIngresos(agregados, consulta.desde, consulta.hasta);
        const egresos = egresosFilas === null ? null : armarEgresos(egresosFilas);
        const respuesta = respuestaIngresosSchema.parse({
          reporte: 'INGRESOS',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosParaLaRespuesta(filtros, etiquetas),
          ...ingresos,
          ajustes: totalesDeAjustes(ajustados),
          egresos,
          neto: egresos === null ? null : calcularNeto(ingresos.ingresos, egresos),
        });
        return { reporte: 'INGRESOS' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  private leerIngresosDiarios(academiaId: string, consulta: ConsultaResueltaDeCajas): Promise<LecturaDeReporte> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const lectura = {
          desde: consulta.desde,
          hasta: consulta.hasta,
          rol: consulta.rol,
          usuarioId: consulta.usuarioId,
          personaId: consulta.filtros.personaId,
        };
        // Antes de traer el detalle se cuenta: pasado el tope no se trae nada de más (criterio 12).
        if ((await contarIngresosPorRango(tx, lectura)) > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const filas = await leerIngresosConDetallePorRango(tx, lectura);
        const etiquetas = await leerEtiquetasDeFiltros(tx, consulta.filtros);
        const respuesta = respuestaIngresosDiariosSchema.parse({
          reporte: 'INGRESOS_DIARIOS',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosParaLaRespuesta(consulta.filtros, etiquetas),
          ...armarIngresosDiarios(filas, consulta.desde, consulta.hasta),
        });
        return { reporte: 'INGRESOS_DIARIOS' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  private leerCierresDeCaja(academiaId: string, consulta: ConsultaResueltaDeCajas): Promise<LecturaDeReporte> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const lectura = {
          desde: consulta.desde,
          hasta: consulta.hasta,
          rol: consulta.rol,
          usuarioId: consulta.usuarioId,
          personaId: consulta.filtros.personaId,
        };
        if ((await contarCajasPorRango(tx, lectura)) > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const filas = await leerCajasPorRango(tx, lectura);
        const etiquetas = await leerEtiquetasDeFiltros(tx, consulta.filtros);
        const respuesta = respuestaCierresCajaSchema.parse({
          reporte: 'CIERRES_CAJA',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosParaLaRespuesta(consulta.filtros, etiquetas),
          ...armarCierresDeCaja(filas),
        });
        return { reporte: 'CIERRES_CAJA' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /**
   * R8 (criterios 8, 27 y 28): los pagos de Yape o transferencia pendientes o rechazados cuyo envío cae en el rango (en hora de Lima). Con `SU_CAJA`, los pendientes de todos y
   * solo los rechazados que rechazó quien lee, y lo mismo en los archivos.
   */
  private leerPagosYape(academiaId: string, consulta: ConsultaResueltaDePagosYape): Promise<LecturaDeReporte> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const { inicio, finExclusivo } = instantesDelRangoEnLima(consulta.desde, consulta.hasta);
        const lectura = {
          desde: inicio,
          hastaExclusivo: finExclusivo,
          estado: consulta.filtros.estado,
          soloRechazadosPor: consulta.alcance === 'SU_CAJA' ? consulta.usuarioId : undefined,
        };
        if ((await contarPagosPorVerificarPorRango(tx, lectura)) > TOPE_DE_FILAS_DE_REPORTE)
          throw reporteDemasiadoGrande();
        const filas = await leerPagosPorVerificarPorRango(tx, lectura);
        const respuesta = respuestaPagosYapeTransferenciaSchema.parse({
          reporte: 'PAGOS_YAPE_TRANSFERENCIA',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosParaLaRespuesta(consulta.filtros, {}),
          ...armarPagosYape(filas),
        });
        return { reporte: 'PAGOS_YAPE_TRANSFERENCIA' as const, respuesta, etiquetas: {} };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /** R9 (039, criterio 12): los cobros ajustados (con pago confirmado) de las cajas con fecha en el rango. Solo con `TODO`. */
  private leerAjustesDeMonto(academiaId: string, consulta: ConsultaResueltaDeAjustes): Promise<LecturaDeReporte> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const lectura = {
          desde: consulta.desde,
          hasta: consulta.hasta,
          rol: consulta.rol,
          usuarioId: consulta.usuarioId,
          ajustadoPorId: consulta.filtros.ajustadoPorId,
        };
        if ((await contarCobrosAjustadosPorRango(tx, lectura)) > TOPE_DE_FILAS_DE_REPORTE)
          throw reporteDemasiadoGrande();
        const filas = await leerCobrosAjustadosPorRango(tx, lectura);
        const etiquetas = await leerEtiquetasDeFiltros(tx, consulta.filtros);
        const respuesta = respuestaAjustesDeMontoSchema.parse({
          reporte: 'AJUSTES_DE_MONTO',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosParaLaRespuesta(consulta.filtros, etiquetas),
          ...armarAjustesDeMonto(filas),
        });
        return { reporte: 'AJUSTES_DE_MONTO' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }

  /** R14 (criterio 31): los pagos a entrenadores `CANCELADO` con periodo en el rango de meses, con la lectura de la 019. Solo con `TODO`. */
  private leerPagosEntrenadores(
    academiaId: string,
    consulta: ConsultaResueltaDePagosEntrenadores,
  ): Promise<LecturaDeReporte> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const filtro = {
          desde: consulta.desde,
          hasta: consulta.hasta,
          entrenadorId: consulta.filtros.entrenadorId,
          estado: 'CANCELADO' as const,
        };
        if ((await contarPagos(tx, filtro)) > TOPE_DE_FILAS_DE_REPORTE) throw reporteDemasiadoGrande();
        const filas = await listarPagos(tx, filtro);
        const etiquetas = await leerEtiquetasDeFiltros(tx, consulta.filtros);
        const respuesta = respuestaPagosEntrenadoresSchema.parse({
          reporte: 'PAGOS_ENTRENADORES',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: filtrosParaLaRespuesta(consulta.filtros, etiquetas),
          ...armarPagosEntrenadores(filas),
        });
        return { reporte: 'PAGOS_ENTRENADORES' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }
}
