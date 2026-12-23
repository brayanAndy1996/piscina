import { Body, Controller, Get, Header, Param, Put, Req } from '@nestjs/common';
import {
  type DatosDelAlumno,
  type EditarDatosAlumno,
  editarDatosAlumnoSchema,
  type RespuestaEdicionDatos,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { DatosAlumnoService } from './datos.service';

/**
 * Los datos de un alumno para corregirlos (spec 042): `GET` y `PUT /api/alumnos/{id}/datos`, de `REGISTRAR_INSCRIPCION_Y_COBRO` (DT-1:
 * administrador y secretaria). La academia sale de la sesión. Orden de las comprobaciones: sesión → academia activa → cambio obligatorio →
 * permiso → cuerpo → alumno. El `{id}` no pasa por pipes: lo valida el servicio. Con `Cache-Control: no-store` (datos de salud y de menores,
 * Ley 29733); `HEAD` responde 404 (`/alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('alumnos')
export class DatosController {
  constructor(private readonly datos: DatosAlumnoService) {}

  @Get(':id/datos')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<DatosDelAlumno> {
    return this.datos.leer(sesion.usuario.academiaId, id);
  }

  @Put(':id/datos')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  editar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(editarDatosAlumnoSchema)) cuerpo: EditarDatosAlumno,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaEdicionDatos> {
    return this.datos.editar(sesion, id, cuerpo, solicitud.ip ?? null);
  }
}
