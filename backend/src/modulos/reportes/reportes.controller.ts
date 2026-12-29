import { Controller, Get, Header, Req, Res } from '@nestjs/common';
import type { RespuestaOpcionesDeReportes } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { Permiso } from '../autenticacion/permiso.decorator';
import { SesionAcademiaService } from '../autenticacion/sesion-academia.service';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import type { ReporteDeDinero } from './acceso';
import { atenderDescarga } from './exportacion/descarga';
import { ExportacionService, type FormatoDeArchivo } from './exportacion/exportacion.service';
import { OpcionesDeReportesService } from './opciones.service';
import { type LecturaDeReporte, ReportesService } from './reportes.service';

/**
 * Los reportes de dinero (spec 033; HU-28, HU-29, RNF-11, D-42): R1 «Ingresos y finanzas» (`ingresos`), R2 «Ingresos diarios» (`ingresos-diarios`), R3 «Cierres de
 * caja» (`cierres-caja`), R8 «Pagos por Yape y transferencia» (`pagos-yape-transferencia`), R9 «Ajustes de monto» (`ajustes-de-monto`, 039), R14 «Pagos a entrenadores»
 * (`pagos-entrenadores`) y las `opciones` de filtro, cada uno en JSON y, salvo las opciones, en Excel (`/xlsx`) y PDF (`/pdf`). Todas piden `VER_REPORTES_FINANCIEROS` con el
 * alcance de la matriz (`alcanceDeCajas`): el administrador (`TODO`) ve todas las cajas y la secretaria (`SU_CAJA`), solo las suyas (y en R8, los pendientes de todos y
 * sus rechazados); R9 y R14 exigen `TODO`; el entrenador, el alumno y el Superadmin, nada. La academia sale siempre de la sesión: ninguna ruta la recibe y los esquemas son estrictos.
 *
 * Orden de las comprobaciones: sesión → academia activa → cambio obligatorio → permiso (middleware y guard) → alcance → parámetros → persona propia → lectura (criterio 2).
 * Solo `GET`: `HEAD` y los demás métodos responden 404 (`/reportes` está en `PREFIJOS_SIN_HEAD`). Todas las respuestas, también las de error y las de archivo, llevan
 * `Cache-Control: no-store`. Ningún reporte escribe, audita ni toma bloqueos de filas.
 */
@Controller('reportes')
export class ReportesController {
  constructor(
    private readonly reportes: ReportesService,
    private readonly opciones: OpcionesDeReportesService,
    private readonly exportacion: ExportacionService,
    private readonly sesiones: SesionAcademiaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ReportesController.name);
  }

  /** `GET /api/reportes/opciones` (criterio 40): sin parámetros. Se declara antes que los reportes. */
  @Get('opciones')
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  leerOpciones(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<RespuestaOpcionesDeReportes> {
    return this.opciones.leer(sesion, consultaCruda(solicitud));
  }

  /** R1 · Ingresos y finanzas. */
  @Get('ingresos')
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  ingresos(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeReporte['respuesta']> {
    return this.json('INGRESOS', sesion, solicitud);
  }

  @Get('ingresos/xlsx')
  @Permiso('VER_REPORTES_FINANCIEROS')
  ingresosXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('INGRESOS', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('ingresos/pdf')
  @Permiso('VER_REPORTES_FINANCIEROS')
  ingresosPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('INGRESOS', 'pdf', sesion, solicitud, respuesta);
  }

  /** R2 · Ingresos diarios. */
  @Get('ingresos-diarios')
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  ingresosDiarios(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeReporte['respuesta']> {
    return this.json('INGRESOS_DIARIOS', sesion, solicitud);
  }

  @Get('ingresos-diarios/xlsx')
  @Permiso('VER_REPORTES_FINANCIEROS')
  ingresosDiariosXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('INGRESOS_DIARIOS', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('ingresos-diarios/pdf')
  @Permiso('VER_REPORTES_FINANCIEROS')
  ingresosDiariosPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('INGRESOS_DIARIOS', 'pdf', sesion, solicitud, respuesta);
  }

  /** R3 · Cierres de caja. */
  @Get('cierres-caja')
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  cierresCaja(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeReporte['respuesta']> {
    return this.json('CIERRES_CAJA', sesion, solicitud);
  }

  @Get('cierres-caja/xlsx')
  @Permiso('VER_REPORTES_FINANCIEROS')
  cierresCajaXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('CIERRES_CAJA', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('cierres-caja/pdf')
  @Permiso('VER_REPORTES_FINANCIEROS')
  cierresCajaPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('CIERRES_CAJA', 'pdf', sesion, solicitud, respuesta);
  }

  /** R8 · Pagos por Yape y transferencia (033b): pendientes y rechazados; la secretaria ve los pendientes de todos y solo los rechazados que rechazó ella. */
  @Get('pagos-yape-transferencia')
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  pagosYapeTransferencia(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeReporte['respuesta']> {
    return this.json('PAGOS_YAPE_TRANSFERENCIA', sesion, solicitud);
  }

  @Get('pagos-yape-transferencia/xlsx')
  @Permiso('VER_REPORTES_FINANCIEROS')
  pagosYapeTransferenciaXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('PAGOS_YAPE_TRANSFERENCIA', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('pagos-yape-transferencia/pdf')
  @Permiso('VER_REPORTES_FINANCIEROS')
  pagosYapeTransferenciaPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('PAGOS_YAPE_TRANSFERENCIA', 'pdf', sesion, solicitud, respuesta);
  }

  /** R9 · Ajustes de monto (039): solo con el alcance `TODO` (el administrador). */
  @Get('ajustes-de-monto')
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  ajustesDeMonto(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeReporte['respuesta']> {
    return this.json('AJUSTES_DE_MONTO', sesion, solicitud);
  }

  @Get('ajustes-de-monto/xlsx')
  @Permiso('VER_REPORTES_FINANCIEROS')
  ajustesDeMontoXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('AJUSTES_DE_MONTO', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('ajustes-de-monto/pdf')
  @Permiso('VER_REPORTES_FINANCIEROS')
  ajustesDeMontoPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('AJUSTES_DE_MONTO', 'pdf', sesion, solicitud, respuesta);
  }

  /** R14 · Pagos a entrenadores (033b): solo con el alcance `TODO` (el administrador), por meses. */
  @Get('pagos-entrenadores')
  @Permiso('VER_REPORTES_FINANCIEROS')
  @Header('Cache-Control', 'no-store')
  pagosEntrenadores(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeReporte['respuesta']> {
    return this.json('PAGOS_ENTRENADORES', sesion, solicitud);
  }

  @Get('pagos-entrenadores/xlsx')
  @Permiso('VER_REPORTES_FINANCIEROS')
  pagosEntrenadoresXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('PAGOS_ENTRENADORES', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('pagos-entrenadores/pdf')
  @Permiso('VER_REPORTES_FINANCIEROS')
  pagosEntrenadoresPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('PAGOS_ENTRENADORES', 'pdf', sesion, solicitud, respuesta);
  }

  private json(
    reporte: ReporteDeDinero,
    sesion: SesionVerificada,
    solicitud: Request,
  ): Promise<LecturaDeReporte['respuesta']> {
    return this.reportes.leerEnJson(reporte, sesion, consultaCruda(solicitud));
  }

  /**
   * La descarga de un reporte (criterios 32 y 36 a 38). Las comprobaciones de acceso y de parámetros las hace `ExportacionService` antes de pedir el turno, así que un 403 o un
   * 400 no ocupan la cola. La señal, el corte del cliente y la escritura de las cabeceras con el `Buffer` completo los atiende `atenderDescarga`.
   */
  private archivo(
    reporte: ReporteDeDinero,
    formato: FormatoDeArchivo,
    sesion: SesionVerificada,
    solicitud: Request,
    respuesta: Response,
  ): Promise<void> {
    const definicion = this.reportes.definicion(reporte);
    return atenderDescarga({
      solicitud,
      respuesta,
      registro: this.registro,
      contexto: { usuarioId: sesion.usuario.id, academiaId: sesion.usuario.academiaId },
      generar: (senal) =>
        this.exportacion.exportar(sesion, definicion, consultaCruda(solicitud), formato, {
          senal,
          volverAVerificar: () => this.sesiones.volverAVerificar(solicitud, definicion.permiso),
        }),
    });
  }
}
