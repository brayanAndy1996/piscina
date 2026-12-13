import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req, Res } from '@nestjs/common';
import {
  CABECERA_DATOS_PAGO,
  aplicarDescuentoSchema,
  type AplicarDescuento,
  aprobarPagoSchema,
  ajustarMontoSchema,
  type AjustarMonto,
  cobrarEnEfectivoSchema,
  type CobrarEnEfectivo,
  rechazarPagoSchema,
  type RechazarPago,
  type RespuestaCobro,
  type RespuestaPago,
  type RespuestaPagosPendientes,
  type RespuestaSolicitudPanel,
  type RespuestaTicket,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { tipoDeMedio } from '../../comun/http/cuerpo-imagen';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CobrosService } from './cobros.service';
import { ComprobanteRecepcionService } from './comprobante-recepcion.service';
import { DescuentoSolicitudService } from './descuento-solicitud.service';
import { TicketService } from './ticket.service';
import { VerificacionService } from './verificacion.service';

/** Express entrega los nombres de las cabeceras en minúsculas. */
const CABECERA_DATOS = CABECERA_DATOS_PAGO.toLowerCase();

/**
 * Cobro en efectivo, ajuste del monto y ticket (spec 007a). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la
 * consulta o el cuerpo, y los esquemas son estrictos. El cobro y el ticket son de `ADMIN` y `SECRETARIA` (`REGISTRAR_INSCRIPCION_Y_COBRO`, sección
 * 2.1); el ajuste del monto, solo del `ADMIN` (`AJUSTAR_MONTO_COBRO`, RN-25). El Superadmin no tiene ruta aquí (D-29). Orden de las
 * comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → cuerpo → operación. El `{id}` no pasa por pipes: uno que
 * no es UUID responde el mismo 404 que uno que no existe o es de otra academia, después del cuerpo y de `bloquearActorVigente` (AT-2 de 004).
 */
@Controller()
export class PagosController {
  constructor(
    private readonly cobros: CobrosService,
    private readonly comprobanteRecepcion: ComprobanteRecepcionService,
    private readonly descuentos: DescuentoSolicitudService,
    private readonly tickets: TicketService,
    private readonly verificacion: VerificacionService,
  ) {}

  /** 201 con el pago nuevo; 200 con el mismo `{ pago, solicitud }` si repite la clave (doble clic o reintento, criterio 17). */
  @Post('solicitudes/:id/pago-efectivo')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  async cobrarEnEfectivo(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(cobrarEnEfectivoSchema)) datos: CobrarEnEfectivo,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaCobro> {
    const resultado = await this.cobros.cobrarEnEfectivo(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creado ? 201 : 200);
    return { pago: resultado.pago, solicitud: resultado.solicitud };
  }

  /**
   * `PUT /api/solicitudes/{id}/comprobante` (023a, criterios 1 a 3): recepción registra el Yape o la transferencia de una solicitud con la foto del comprobante (cuerpo binario) y los datos en
   * `X-Pago-Datos`. El tipo, la codificación y el tamaño ya los decidió el lector binario (`cuerpo-imagen.ts`), que solo lee el cuerpo si la sesión tiene `REGISTRAR_INSCRIPCION_Y_COBRO`;
   * `X-Pago-Datos` (400), la solicitud (404), la clave, la fecha, el estado y la imagen los comprueba `ComprobanteRecepcionService`, en ese orden. 201 con `{ pago, solicitud }`; 200 con lo
   * mismo si repite la clave. Esta ruta no cuenta en `LIMITES_PUBLICOS`: exige sesión.
   */
  @Put('solicitudes/:id/comprobante')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  async registrarComprobante(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaCobro> {
    const cuerpo: unknown = solicitud.body;
    const imagen = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.alloc(0);
    // El lector binario ya comprobó que el tipo es uno de `FOTO_TIPOS`.
    const tipo = tipoDeMedio(solicitud.headers['content-type']) === 'image/png' ? 'image/png' : 'image/jpeg';
    const resultado = await this.comprobanteRecepcion.registrar(
      sesion,
      id,
      solicitud.headers[CABECERA_DATOS],
      imagen,
      tipo,
      solicitud.ip ?? null,
    );
    respuesta.status(resultado.creado ? 201 : 200);
    return { pago: resultado.pago, solicitud: resultado.solicitud };
  }

  @Post('solicitudes/:id/ajuste-monto')
  @HttpCode(200)
  @Permiso('AJUSTAR_MONTO_COBRO')
  ajustarMonto(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(ajustarMontoSchema)) datos: AjustarMonto,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaSolicitudPanel> {
    return this.cobros.ajustarMonto(sesion, id, datos, solicitud.ip ?? null);
  }

  /**
   * `PUT /api/solicitudes/{id}/descuento` (015, criterio 21): aplica (o reemplaza) el código de la solicitud sin pagar; 200 con `{ solicitud }`, el elemento del panel con su
   * monto nuevo y su `descuento`. Administrador y secretaria (`REGISTRAR_INSCRIPCION_Y_COBRO`). El `{id}` no pasa por pipes (404 igual que el cobro).
   */
  @Put('solicitudes/:id/descuento')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  aplicarDescuento(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(aplicarDescuentoSchema)) datos: AplicarDescuento,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaSolicitudPanel> {
    return this.descuentos.aplicar(sesion, id, datos, solicitud.ip ?? null);
  }

  /** `DELETE /api/solicitudes/{id}/descuento` (015, criterio 21): quita el código; 200 con `{ solicitud }`. Sin cuerpo. */
  @Delete('solicitudes/:id/descuento')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  quitarDescuento(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaSolicitudPanel> {
    return this.descuentos.quitar(sesion, id, solicitud.ip ?? null);
  }

  @Get('pagos/:id/ticket')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  ticket(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<RespuestaTicket> {
    return this.tickets.leer(sesion.usuario.academiaId, id);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // 007b: la bandeja de verificación y el comprobante. Solo `ADMIN` y `SECRETARIA` (`VERIFICAR_PAGOS`, sección 2.1).
  // -------------------------------------------------------------------------------------------------------------------------------

  /** `GET /api/pagos/pendientes`: la bandeja (criterio 45). Una lectura: no bloquea, no escribe y no audita. */
  @Get('pagos/pendientes')
  @Permiso('VERIFICAR_PAGOS')
  pendientes(@SesionActual() sesion: SesionVerificada): Promise<RespuestaPagosPendientes> {
    return this.verificacion.listarPendientes(sesion.usuario.academiaId);
  }

  /**
   * `GET /api/pagos/{id}/comprobante`: la imagen guardada (criterio 46). Va en la respuesta como JPEG con las cabeceras de una imagen que no
   * se guarda en ninguna caché ni se interpreta como otra cosa. Un id inválido o ajeno responde el 404 de siempre.
   */
  @Get('pagos/:id/comprobante')
  @Permiso('VERIFICAR_PAGOS')
  async comprobante(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Res() respuesta: Response,
  ): Promise<void> {
    const imagen = await this.verificacion.leerComprobante(sesion.usuario.academiaId, id);
    respuesta.setHeader('Content-Type', 'image/jpeg');
    respuesta.setHeader('Cache-Control', 'no-store');
    respuesta.setHeader('X-Content-Type-Options', 'nosniff');
    respuesta.setHeader('Content-Disposition', 'inline');
    respuesta.setHeader('Content-Length', String(imagen.length));
    respuesta.status(200).end(imagen);
  }

  /**
   * `POST /api/pagos/{id}/aprobacion` (criterio 47): cuerpo `{}` estricto. 200 con `{ pago }`, también si ya estaba confirmado (criterio 48). El
   * `{id}` no pasa por pipes: uno que no es UUID responde el mismo 404 que uno que no existe o es de otra academia (AT-2 de 004).
   */
  @Post('pagos/:id/aprobacion')
  @HttpCode(200)
  @Permiso('VERIFICAR_PAGOS')
  aprobar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(aprobarPagoSchema)) _cuerpo: unknown,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaPago> {
    return this.verificacion.aprobar(sesion, id, solicitud.ip ?? null);
  }

  /** `POST /api/pagos/{id}/rechazo` (criterio 49): `{ motivo }` estricto. 200 con `{ pago }`, también si ya estaba rechazado. */
  @Post('pagos/:id/rechazo')
  @HttpCode(200)
  @Permiso('VERIFICAR_PAGOS')
  rechazar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(rechazarPagoSchema)) datos: RechazarPago,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaPago> {
    return this.verificacion.rechazar(sesion, id, datos, solicitud.ip ?? null);
  }
}
