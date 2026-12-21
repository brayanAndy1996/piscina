import { Inject, Injectable } from '@nestjs/common';
import {
  respuestaCierresCajaSchema,
  respuestaIngresosDiariosSchema,
  respuestaIngresosSchema,
  TOPE_DE_FILAS_DE_REPORTE,
  type RespuestaCierresCaja,
  type RespuestaIngresos,
  type RespuestaIngresosDiarios,
} from '@aquagestion/contratos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import {
  contarCajasPorRango,
  contarIngresosPorRango,
  leerCajasPorRango,
  leerEgresosAgregadosPorRango,
  leerIngresosAgregadosPorRango,
  leerIngresosConCodigoPorRango,
  leerIngresosConDetallePorRango,
} from '../caja';
import {
  type ConsultaCruda,
  type ConsultaResuelta,
  type ConsultaResueltaDeCajas,
  type ConsultaResueltaDeIngresos,
  type ReporteDeDinero,
  resolverConsulta,
} from './acceso';
import { armarCierresDeCaja } from './dominio/cajas';
import { armarIngresosDiarios } from './dominio/cobros';
import { armarDescuentos, armarEgresos, armarIngresos, calcularNeto, losEgresosAplican } from './dominio/ingresos';
import { type EtiquetasDeFiltros, leerEtiquetasDeFiltros } from './etiquetas';
import { reporteDemasiadoGrande } from './errores';
import type { SesionVerificada } from '../autenticacion/tipos';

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
    };

const OPCIONES_DE_LECTURA = { aislamiento: 'RepeatableRead' } as const;

/**
 * Los reportes de dinero R1, R2 y R3 (spec 033a). Cada uno corre en una sola transacción `REPEATABLE READ` de la academia de la sesión (una sola foto de la base, criterio 14),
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
          codigo: filtros.codigo,
        };
        const agregados = await leerIngresosAgregadosPorRango(tx, lectura);
        const conCodigo = await leerIngresosConCodigoPorRango(tx, lectura);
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
          filtros: Object.keys(filtros).length === 0 ? null : filtros,
          ...ingresos,
          descuentos: armarDescuentos(conCodigo),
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
          filtros: Object.keys(consulta.filtros).length === 0 ? null : consulta.filtros,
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
          filtros: Object.keys(consulta.filtros).length === 0 ? null : consulta.filtros,
          ...armarCierresDeCaja(filas),
        });
        return { reporte: 'CIERRES_CAJA' as const, respuesta, etiquetas };
      },
      OPCIONES_DE_LECTURA,
    );
  }
}
