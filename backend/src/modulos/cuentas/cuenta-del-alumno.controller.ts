import { Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import { type CuentaDelAlumno, cuerpoVacioSchema, type ReactivacionDeCuenta } from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CuentasService } from './cuentas.service';

/**
 * La cuenta de un alumno en recepción (spec 043a, criterios 12, 17 y 18): `GET /api/alumnos/{id}/cuenta` y `POST …/cuenta/reactivacion`, las dos con `REGISTRAR_INSCRIPCION_Y_COBRO` (`ADMIN` y
 * `SECRETARIA`: el alumno no se reactiva solo). La academia sale siempre de la sesión y la reactivación no acepta nada en el cuerpo (ids ajenos, 400). `HEAD` responde 404 (`/alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('alumnos/:id/cuenta')
export class CuentaDelAlumnoController {
  constructor(private readonly cuentas: CuentasService) {}

  @Get()
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  obtener(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<CuentaDelAlumno> {
    return this.cuentas.deAlumno(sesion.usuario.academiaId, id);
  }

  @Post('reactivacion')
  @HttpCode(200)
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  reactivar(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Body(new ValidarCon(cuerpoVacioSchema)) _cuerpo: unknown,
    @Req() solicitud: Request,
  ): Promise<ReactivacionDeCuenta> {
    return this.cuentas.reactivar(sesion, id, solicitud.ip ?? null);
  }
}
