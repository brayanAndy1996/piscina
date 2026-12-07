import { Body, Controller, Get, Header, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import {
  type AnularPagoEntrenador,
  anularPagoEntrenadorSchema,
  type RegistrarPagoEntrenador,
  registrarPagoEntrenadorSchema,
  type RespuestaListaPagosEntrenadores,
  type RespuestaPagoEntrenador,
  filtroPagosEntrenadoresSchema,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { PagosEntrenadoresService } from './pagos-entrenadores.service';

/**
 * Pagos a entrenadores del administrador (spec 019; HU-39, RN-31, RN-35). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y los esquemas son estrictos.
 * Las tres rutas son solo del `ADMIN` (`REGISTRAR_PAGOS_ENTRENADORES`, sección 2.1): la secretaria, el entrenador y el alumno reciben 403 (DR-1). El Superadmin no tiene ruta aquí (D-29). Orden de las
 * comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → cuerpo y parámetros → recurso. El `{id}` no pasa por pipes: uno que no es UUID responde el mismo 404 que uno que no
 * existe o es de otra academia, después del cuerpo y de `bloquearActorVigente`. No hay rutas para editar ni borrar un pago: `PATCH`, `PUT` y `DELETE` responden 404 y `HEAD` también (`/pagos-entrenadores` está
 * en `PREFIJOS_SIN_HEAD`). Todas las respuestas llevan `Cache-Control: no-store`.
 */
@Controller('pagos-entrenadores')
export class PagosEntrenadoresController {
  constructor(private readonly servicio: PagosEntrenadoresService) {}

  /** `GET /api/pagos-entrenadores?entrenadorId=&desde=&hasta=` (criterio 19): una lectura; no bloquea, no escribe y no audita. Un parámetro repetido o que no es del contrato es un 400. */
  @Get()
  @Permiso('REGISTRAR_PAGOS_ENTRENADORES')
  @Header('Cache-Control', 'no-store')
  listar(
    @SesionActual() sesion: SesionVerificada,
    @Req() solicitud: Request,
  ): Promise<RespuestaListaPagosEntrenadores> {
    const filtro = new ValidarCon(filtroPagosEntrenadoresSchema).transform(consultaCruda(solicitud));
    return this.servicio.listar(sesion.usuario.academiaId, filtro);
  }

  /** 201 con el pago nuevo; 200 con el pago tal como está si repite la clave y el pedido (doble clic o reintento, criterio 14). */
  @Post()
  @Permiso('REGISTRAR_PAGOS_ENTRENADORES')
  @Header('Cache-Control', 'no-store')
  async registrar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(registrarPagoEntrenadorSchema)) datos: RegistrarPagoEntrenador,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaPagoEntrenador> {
    const { pagoEntrenador, creado } = await this.servicio.registrar(sesion, datos, solicitud.ip ?? null);
    respuesta.status(creado ? 201 : 200);
    return { pagoEntrenador };
  }

  /** `POST /api/pagos-entrenadores/{id}/anulacion` (criterio 18): 200 con el pago anulado; ya anulado, 200 con la anulación original. */
  @Post(':id/anulacion')
  @HttpCode(200)
  @Permiso('REGISTRAR_PAGOS_ENTRENADORES')
  @Header('Cache-Control', 'no-store')
  async anular(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(anularPagoEntrenadorSchema)) datos: AnularPagoEntrenador,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaPagoEntrenador> {
    return { pagoEntrenador: await this.servicio.anular(sesion, id, datos, solicitud.ip ?? null) };
  }
}
