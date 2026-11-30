import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import {
  type ActualizarDescuento,
  actualizarDescuentoSchema,
  type CrearDescuento,
  crearDescuentoSchema,
  type RespuestaDescuento,
  type RespuestaDescuentos,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { DescuentosService } from './descuentos.service';

/**
 * Códigos de descuento de la academia (spec 015, HU-10, RN-12). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y los
 * esquemas son estrictos. Solo el administrador (`CREAR_CODIGOS_DESCUENTO`, sección 2.1, DR-1): la secretaria aplica un código en una solicitud, pero no ve ni cambia la lista.
 * No hay ruta para borrar: los códigos se desactivan (DR-8). El Superadmin no tiene ruta aquí (D-29). Orden de las comprobaciones (el de 002): sesión → academia activa →
 * cambio obligatorio → permiso → cuerpo → operación.
 */
@Controller('descuentos')
export class DescuentosController {
  constructor(private readonly servicio: DescuentosService) {}

  @Get()
  @Permiso('CREAR_CODIGOS_DESCUENTO')
  listar(@SesionActual() sesion: SesionVerificada): Promise<RespuestaDescuentos> {
    return this.servicio.listar(sesion.usuario.academiaId);
  }

  @Post()
  @HttpCode(201)
  @Permiso('CREAR_CODIGOS_DESCUENTO')
  async crear(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(crearDescuentoSchema)) datos: CrearDescuento,
    @Req() solicitud: Request,
  ): Promise<RespuestaDescuento> {
    return { descuento: await this.servicio.crear(sesion, datos, solicitud.ip ?? null) };
  }

  /**
   * El `id` no pasa por `IdDeRuta`: un id que no es UUID responde el mismo 404 que uno que no existe o es de otra academia (criterio 5), después del cuerpo y de la
   * comprobación del administrador. Lo decide el servicio.
   */
  @Patch(':id')
  @Permiso('CREAR_CODIGOS_DESCUENTO')
  async actualizar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(actualizarDescuentoSchema)) datos: ActualizarDescuento,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaDescuento> {
    return { descuento: await this.servicio.actualizar(sesion, id, datos, solicitud.ip ?? null) };
  }
}
