import { Controller, Delete, Get, Header, HttpCode, Put, Req, Res } from '@nestjs/common';
import type { RespuestaQrYape } from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { tipoDeMedio } from '../../comun/http/cuerpo-imagen';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { enviarImagenDelQr } from './qr-yape.lectura';
import { QrYapeService } from './qr-yape.service';

/**
 * El QR de Yape desde la configuración (lote 037b, criterios 6.2 y 6.4): solo el administrador (`CONFIGURAR_ACADEMIA`). La academia sale siempre de la sesión: ninguna
 * ruta la recibe en la dirección, la consulta, las cabeceras ni el cuerpo. Todas las respuestas llevan `Cache-Control: no-store`.
 */
@Controller('configuracion/qr-yape')
export class QrYapeConfiguracionController {
  constructor(private readonly servicio: QrYapeService) {}

  @Get()
  @Permiso('CONFIGURAR_ACADEMIA')
  @Header('Cache-Control', 'no-store')
  obtener(@SesionActual() sesion: SesionVerificada): Promise<RespuestaQrYape> {
    return this.servicio.leer(sesion.usuario.academiaId);
  }

  /** El tipo, la codificación y el tamaño ya los decidió el lector binario (`cuerpo-imagen.ts`), que solo lee el cuerpo si la sesión tiene el permiso. */
  @Put()
  @HttpCode(200)
  @Permiso('CONFIGURAR_ACADEMIA')
  @Header('Cache-Control', 'no-store')
  subir(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaQrYape> {
    const cuerpo: unknown = solicitud.body;
    const imagen = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.alloc(0);
    const tipo = tipoDeMedio(solicitud.headers['content-type']) === 'image/png' ? 'image/png' : 'image/jpeg';
    return this.servicio.subir(sesion, imagen, tipo, solicitud.ip ?? null);
  }

  /** Sin cuerpo: uno que venga se ignora. Idempotente. */
  @Delete()
  @HttpCode(204)
  @Permiso('CONFIGURAR_ACADEMIA')
  @Header('Cache-Control', 'no-store')
  async quitar(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<void> {
    await this.servicio.quitar(sesion, solicitud.ip ?? null);
  }
}

/**
 * `GET /api/qr-yape` (criterio 6.5): la imagen del QR para quien cobra (administrador y secretaria), que la muestra en el mostrador. La academia es la de la sesión.
 * `HEAD` responde 404 (`/qr-yape` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('qr-yape')
export class QrYapeController {
  constructor(private readonly servicio: QrYapeService) {}

  @Get()
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  async imagen(@SesionActual() sesion: SesionVerificada, @Res() respuesta: Response): Promise<void> {
    enviarImagenDelQr(respuesta, await this.servicio.imagenDe(sesion.usuario.academiaId));
  }
}
