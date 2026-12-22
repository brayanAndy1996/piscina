import { Controller, Get, Header, Req, Res } from '@nestjs/common';
import type { RespuestaOpcionesDeAsistencia } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { Permiso } from '../autenticacion/permiso.decorator';
import { SesionAcademiaService } from '../autenticacion/sesion-academia.service';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import type { ReporteDeAsistencia } from './acceso-asistencia';
import { OpcionesDeAsistenciaService } from './asistencia/opciones-asistencia.service';
import type { LecturaDeAsistencia } from './asistencia/lectura-de-asistencia';
import { ReportesDeAsistenciaService } from './asistencia/reportes-asistencia.service';
import { atenderDescarga } from './exportacion/descarga';
import { ExportacionService, type FormatoDeArchivo } from './exportacion/exportacion.service';

/**
 * Los reportes de asistencia y mensualidades (spec 034a; HU-30, HU-31, RNF-11, D-42): R4 «Asistencia general» (`asistencia-general`), R5 «Asistencia por alumno»
 * (`asistencia-alumno`), R7 «Mensualidades» (`mensualidades`) y las `opciones-asistencia`, cada uno en JSON y, salvo las opciones, en Excel (`/xlsx`) y PDF (`/pdf`). Todas piden
 * `VER_REPORTES_ASISTENCIA`; el alcance sale de la celda del rol en la matriz y no de su nombre: `TODO` (administrador y secretaria) ve todo, `SUS_CLASES` (el entrenador) solo R4
 * de sus clases y las opciones, y `PROPIO` (el alumno) y el Superadmin, nada. R7 pide además el permiso de su pantalla de origen (`REGISTRAR_INSCRIPCION_Y_COBRO`). La academia sale
 * siempre de la sesión: ninguna ruta la recibe y los esquemas son estrictos.
 *
 * Orden de las comprobaciones: sesión → academia activa → cambio obligatorio → permiso (middleware y guard) → alcance → permiso del dato → parámetros → entrenador propio →
 * lectura (criterio 2). Solo `GET`: `HEAD` y los demás métodos responden 404 (`/reportes` está en `PREFIJOS_SIN_HEAD`). Todas las respuestas, también las de error y las de
 * archivo, llevan `Cache-Control: no-store`. Ningún reporte escribe, audita ni toma bloqueos de filas. La 034b suma R10, R11, R13 y R15 en este mismo controlador.
 */
@Controller('reportes')
export class ReportesDeAsistenciaController {
  constructor(
    private readonly reportes: ReportesDeAsistenciaService,
    private readonly opciones: OpcionesDeAsistenciaService,
    private readonly exportacion: ExportacionService,
    private readonly sesiones: SesionAcademiaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ReportesDeAsistenciaController.name);
  }

  /** `GET /api/reportes/opciones-asistencia` (criterio 34): sin parámetros. */
  @Get('opciones-asistencia')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  leerOpciones(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<RespuestaOpcionesDeAsistencia> {
    return this.opciones.leer(sesion, consultaCruda(solicitud));
  }

  /** R4 · Asistencia general: las sesiones, las clases y los totales; el entrenador solo ve sus clases. */
  @Get('asistencia-general')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  asistenciaGeneral(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeAsistencia['respuesta']> {
    return this.json('ASISTENCIA_GENERAL', sesion, solicitud);
  }

  @Get('asistencia-general/xlsx')
  @Permiso('VER_REPORTES_ASISTENCIA')
  asistenciaGeneralXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('ASISTENCIA_GENERAL', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('asistencia-general/pdf')
  @Permiso('VER_REPORTES_ASISTENCIA')
  asistenciaGeneralPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('ASISTENCIA_GENERAL', 'pdf', sesion, solicitud, respuesta);
  }

  /** R5 · Asistencia por alumno: un solo alumno, mes por mes; solo con el alcance `TODO`. */
  @Get('asistencia-alumno')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  asistenciaAlumno(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeAsistencia['respuesta']> {
    return this.json('ASISTENCIA_ALUMNO', sesion, solicitud);
  }

  @Get('asistencia-alumno/xlsx')
  @Permiso('VER_REPORTES_ASISTENCIA')
  asistenciaAlumnoXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('ASISTENCIA_ALUMNO', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('asistencia-alumno/pdf')
  @Permiso('VER_REPORTES_ASISTENCIA')
  asistenciaAlumnoPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('ASISTENCIA_ALUMNO', 'pdf', sesion, solicitud, respuesta);
  }

  /** R7 · Mensualidades: los alumnos del listado de la 010b con su estado, sin el corte de 500; solo con `TODO` y el permiso de cobro. */
  @Get('mensualidades')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  mensualidades(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<LecturaDeAsistencia['respuesta']> {
    return this.json('MENSUALIDADES', sesion, solicitud);
  }

  @Get('mensualidades/xlsx')
  @Permiso('VER_REPORTES_ASISTENCIA')
  mensualidadesXlsx(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('MENSUALIDADES', 'xlsx', sesion, solicitud, respuesta);
  }

  @Get('mensualidades/pdf')
  @Permiso('VER_REPORTES_ASISTENCIA')
  mensualidadesPdf(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    return this.archivo('MENSUALIDADES', 'pdf', sesion, solicitud, respuesta);
  }

  private json(
    reporte: ReporteDeAsistencia,
    sesion: SesionVerificada,
    solicitud: Request,
  ): Promise<LecturaDeAsistencia['respuesta']> {
    return this.reportes.leerEnJson(reporte, sesion, consultaCruda(solicitud));
  }

  /**
   * La descarga de un reporte (criterios 31 a 33). Las comprobaciones de acceso y de parámetros las hace `ExportacionService` antes de pedir el turno, así que un 403 o un 400 no
   * ocupan la cola, que es la misma de los reportes de dinero. La señal, el corte del cliente y la escritura de las cabeceras con el `Buffer` completo los atiende `atenderDescarga`.
   */
  private archivo(
    reporte: ReporteDeAsistencia,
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
