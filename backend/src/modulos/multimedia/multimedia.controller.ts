import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { borrarMultimediaSchema, type MultimediaDelAlumno, type RespuestaMultimedia } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { tipoDeMedio } from '../../comun/http/cuerpo-imagen';
import { ValidarCon } from '../../comun/validacion';
import { celdaDelPermiso } from '../autenticacion/alcance';
import { sinPermiso } from '../autenticacion/errores-de-acceso';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { BorradoService } from './borrado.service';
import { audienciaParaEscribir, audienciaParaVer } from './dominio/visibilidad';
import { claveDeIdempotenciaInvalida } from './errores';
import { LecturaService, type ParteDelArchivo } from './lectura.service';
import { responderConImagen } from './responder-imagen';
import { SubidaService } from './subida.service';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';

/**
 * Las fotos de los alumnos para el administrador y el entrenador (spec 014, criterios 3 a 6, 9 a 11, 17, 19 y 21; HU-22, RN-19). Una sola familia de rutas, donde la celda del rol
 * decide el alcance (DT-2 y DT-4): subir y borrar son de `SUBIR_MULTIMEDIA` (`TODO` del administrador, `SUS_ALUMNOS` del entrenador) y ver es de `VER_MULTIMEDIA` (`TODO` y
 * `LOS_QUE_SUBE`); cualquier otra celda (la secretaria no tiene fila; el alumno es `PROPIO` y usa `/api/mi-panel/multimedia`) recibe 403 `SIN_PERMISO`. La celda se lee con el rol
 * de la sesión en la primera línea de cada manejador, antes de la cabecera, el cuerpo y el `{id}`. Orden de las comprobaciones: sesión → academia activa → cambio obligatorio →
 * permiso → celda → cuerpo, cabeceras y parámetros (400) → recurso (404). El `{id}` no pasa por pipes: lo valida el servicio y todo lo que no se puede mostrar es el mismo 404.
 * El actor, la academia y el alumno del entrenador salen de la sesión: ninguna ruta los recibe en la consulta, las cabeceras o el cuerpo. `HEAD` responde 404 (`/multimedia` está
 * en `PREFIJOS_SIN_HEAD`). Respuestas con `Cache-Control: no-store`.
 */
@Controller('multimedia')
export class MultimediaController {
  private readonly validarBorrado = new ValidarCon(borrarMultimediaSchema);

  constructor(
    private readonly subida: SubidaService,
    private readonly lectura: LecturaService,
    private readonly borrado: BorradoService,
  ) {}

  /**
   * 201 con la foto nueva; 200 con la misma si la clave de idempotencia ya la subió (criterio 13). El tipo, la codificación y el tamaño ya los decidió el lector binario
   * (`cuerpo-imagen.ts`), que solo lee el cuerpo si la sesión tiene el permiso.
   */
  @Post('alumnos/:id')
  @Permiso('SUBIR_MULTIMEDIA')
  @Header('Cache-Control', 'no-store')
  async subir(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaMultimedia> {
    const audiencia = audienciaParaEscribir(celdaDelPermiso(sesion, 'SUBIR_MULTIMEDIA'));
    if (audiencia === 'NINGUNO') throw sinPermiso();
    const clave = solicitud.headers['x-clave-idempotencia'];
    // Repetida, Node la junta con una coma y deja de ser un UUID.
    if (typeof clave !== 'string' || !PATRON_UUID.test(clave)) throw claveDeIdempotenciaInvalida();
    const cuerpo: unknown = solicitud.body;
    const imagen = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.alloc(0);
    // El lector binario ya comprobó que el tipo es uno de `FOTO_TIPOS`.
    const tipo = tipoDeMedio(solicitud.headers['content-type']) === 'image/png' ? 'image/png' : 'image/jpeg';
    const resultado = await this.subida.subir(sesion, audiencia, id, clave, imagen, tipo, solicitud.ip ?? null);
    respuesta.status(resultado.creada ? 201 : 200);
    return { multimedia: resultado.multimedia };
  }

  @Get('alumnos/:id')
  @Permiso('VER_MULTIMEDIA')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<MultimediaDelAlumno> {
    const audiencia = audienciaParaVer(celdaDelPermiso(sesion, 'VER_MULTIMEDIA'));
    if (audiencia === 'NINGUNO') throw sinPermiso();
    return this.lectura.delAlumno(sesion.usuario.academiaId, sesion.usuario.id, audiencia, id);
  }

  @Get(':id/archivo')
  @Permiso('VER_MULTIMEDIA')
  async archivo(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    await this.servir(sesion, id, 'archivo', respuesta);
  }

  @Get(':id/miniatura')
  @Permiso('VER_MULTIMEDIA')
  async miniatura(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    await this.servir(sesion, id, 'miniatura', respuesta);
  }

  /** 204 sin cuerpo (criterio 21). Sin cuerpo o `{}`: cualquier otro es un 400, después de la celda. */
  @Delete(':id')
  @HttpCode(204)
  @Permiso('SUBIR_MULTIMEDIA')
  async borrar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<void> {
    const audiencia = audienciaParaEscribir(celdaDelPermiso(sesion, 'SUBIR_MULTIMEDIA'));
    if (audiencia === 'NINGUNO') throw sinPermiso();
    this.validarBorrado.transform(cuerpo);
    await this.borrado.borrar(sesion, audiencia, id, solicitud.ip ?? null);
  }

  private async servir(
    sesion: SesionVerificada,
    id: string,
    parte: ParteDelArchivo,
    respuesta: Response,
  ): Promise<void> {
    const audiencia = audienciaParaVer(celdaDelPermiso(sesion, 'VER_MULTIMEDIA'));
    if (audiencia === 'NINGUNO') throw sinPermiso();
    const imagen = await this.lectura.archivo(
      sesion.usuario.academiaId,
      { audiencia, usuarioId: sesion.usuario.id },
      id,
      parte,
    );
    responderConImagen(respuesta, imagen);
  }
}
