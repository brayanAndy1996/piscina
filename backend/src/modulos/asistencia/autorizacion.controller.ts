import { Body, Controller, Get, Header, Post, Req, Res } from '@nestjs/common';
import {
  type AutorizarAsistencia,
  autorizarAsistenciaSchema,
  type ClasesParaAutorizar,
  consultaClasesParaAutorizarSchema,
  type ResultadoAsistencia,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { AutorizacionService, type IdentidadDeLaAutorizacion } from './autorizacion.service';

/**
 * La asistencia autorizada en otro horario (spec 020, criterios 1, 2, 20 y 21): `POST /api/asistencias/fuera-de-horario` y `GET /api/asistencias/fuera-de-horario/clases`. Son de
 * `AUTORIZAR_ASISTENCIA_OTRO_HORARIO` (`ADMIN` y `SECRETARIA`, sección 2.1); el Superadmin no tiene ruta aquí (D-29). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta
 * o el cuerpo, y los esquemas son estrictos. Orden de las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → cuerpo o consulta → operación. El contenido del QR viaja en el cuerpo,
 * nunca en la dirección. `HEAD` responde 404 (`/asistencias` está en `PREFIJOS_SIN_HEAD`; no hay ningún `@Head()` aquí).
 */
@Controller('asistencias/fuera-de-horario')
export class AutorizacionController {
  private readonly validarConsulta = new ValidarCon(consultaClasesParaAutorizarSchema);

  constructor(private readonly autorizacion: AutorizacionService) {}

  /** 201 con el resultado; 200 con el mismo resultado y `repetida: true` si repite la clave (doble clic o reintento, criterio 10). */
  @Post()
  @Permiso('AUTORIZAR_ASISTENCIA_OTRO_HORARIO')
  async autorizar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(autorizarAsistenciaSchema)) datos: AutorizarAsistencia,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<ResultadoAsistencia> {
    const identidad: IdentidadDeLaAutorizacion =
      'contenido' in datos ? { tipo: 'QR', contenido: datos.contenido } : { tipo: 'MANUAL', alumnoId: datos.alumnoId };
    const { resultado, creado } = await this.autorizacion.autorizar(
      sesion,
      identidad,
      { claseId: datos.claseId, motivo: datos.motivo, claveIdempotencia: datos.claveIdempotencia },
      solicitud.ip ?? null,
    );
    respuesta.status(creado ? 201 : 200);
    return resultado;
  }

  /** Las clases en curso en las que se puede autorizar a ese alumno (criterio 20): una lectura, sin bloqueos ni auditoría, con `Cache-Control: no-store`. */
  @Get('clases')
  @Permiso('AUTORIZAR_ASISTENCIA_OTRO_HORARIO')
  @Header('Cache-Control', 'no-store')
  clasesEnCurso(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<ClasesParaAutorizar> {
    const consulta = this.validarConsulta.transform(consultaCruda(solicitud));
    return this.autorizacion.clasesEnCurso(sesion.usuario.academiaId, consulta.alumnoId);
  }
}
