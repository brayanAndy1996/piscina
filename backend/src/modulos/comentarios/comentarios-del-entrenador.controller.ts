import { Body, Controller, Get, Header, Param, Post, Req, Res } from '@nestjs/common';
import {
  type ComentariosDelEntrenador,
  escribirComentarioSchema,
  type RespuestaComentario,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { exigirCeldaDelPermiso } from '../autenticacion/alcance';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { ComentariosDelEntrenadorService } from './comentarios-del-entrenador.service';

/**
 * Los comentarios del entrenador (spec 041a, criterios 19, 24 y 27): `GET` y `POST /api/mis-alumnos/{id}/comentarios`, de `EDITAR_RENDIMIENTO` con `CON_APROBACION`. El entrenador sale de
 * la sesión. Orden: sesión → academia → cambio de clave → permiso → celda → cuerpo → recurso. No hay ruta para editar ni borrar. Respuestas con `Cache-Control: no-store`.
 */
@Controller('mis-alumnos')
export class ComentariosDelEntrenadorController {
  private readonly validarComentario = new ValidarCon(escribirComentarioSchema);

  constructor(private readonly comentarios: ComentariosDelEntrenadorService) {}

  @Get(':id/comentarios')
  @Permiso('EDITAR_RENDIMIENTO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<ComentariosDelEntrenador> {
    exigirCeldaDelPermiso(sesion, 'EDITAR_RENDIMIENTO', 'CON_APROBACION');
    return this.comentarios.leer(sesion.usuario.academiaId, sesion.usuario.id, id);
  }

  /** 201 con el comentario creado; 200 con el mismo si era un reintento. */
  @Post(':id/comentarios')
  @Permiso('EDITAR_RENDIMIENTO')
  @Header('Cache-Control', 'no-store')
  async escribir(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body() cuerpo: unknown,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaComentario> {
    exigirCeldaDelPermiso(sesion, 'EDITAR_RENDIMIENTO', 'CON_APROBACION');
    const datos = this.validarComentario.transform(cuerpo);
    const resultado = await this.comentarios.escribir(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creado ? 201 : 200);
    return resultado.respuesta;
  }
}
