import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import {
  type AperturasInscripcion,
  mesSchema,
  type ProgramarApertura,
  programarAperturaSchema,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../../comun/validacion';
import { Permiso } from '../../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../../autenticacion/tipos';
import { SesionActual } from '../../autenticacion/usuario-actual.decorator';
import { AperturasService } from './aperturas.service';

/**
 * Las aperturas anticipadas del mes siguiente (spec 031b, D-40; criterios 15, 22 y 23). Solo el administrador (`CONFIGURAR_PLANES_HORARIOS_AFORO`, sin filas nuevas en la matriz); el
 * Superadmin no entra (D-29). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y los esquemas son estrictos. `HEAD` responde 404
 * (`PREFIJOS_SIN_HEAD` incluye `/inscripciones`). El mes de la dirección debe ser `AAAA-MM` (400); que sea M+1 o M+2 lo decide el servicio (409).
 */
@Controller('inscripciones/aperturas')
export class AperturasController {
  constructor(private readonly servicio: AperturasService) {}

  @Get()
  @Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')
  listar(@SesionActual() sesion: SesionVerificada): Promise<AperturasInscripcion> {
    return this.servicio.listar(sesion.usuario.academiaId);
  }

  @Put(':mes')
  @Permiso('CONFIGURAR_PLANES_HORARIOS_AFORO')
  programar(
    @SesionActual() sesion: SesionVerificada,
    @Param('mes', new ValidarCon(mesSchema)) mes: string,
    @Body(new ValidarCon(programarAperturaSchema)) datos: ProgramarApertura,
    @Req() solicitud: Request,
  ): Promise<AperturasInscripcion> {
    return this.servicio.programar(sesion, mes, datos.abreEl, solicitud.ip ?? null);
  }
}
