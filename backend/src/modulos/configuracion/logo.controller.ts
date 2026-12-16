import { Controller, Delete, Get, Header, HttpCode, Put, Req } from '@nestjs/common';
import type { RespuestaLogo } from '@aquagestion/contratos';
import type { Request } from 'express';
import { tipoDeMedio } from '../../comun/http/cuerpo-imagen';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { LogoService } from './logo.service';

/**
 * El logo de la academia desde la configuración (spec 022a, criterios 4 a 13): solo el administrador (`CONFIGURAR_ACADEMIA`). La academia sale siempre de la sesión: ninguna ruta la
 * recibe en la dirección, la consulta, las cabeceras ni el cuerpo. El Superadmin no tiene ruta aquí (D-29). Todas las respuestas llevan `Cache-Control: no-store`.
 */
@Controller('configuracion/logo')
export class LogoController {
  constructor(private readonly servicio: LogoService) {}

  @Get()
  @Permiso('CONFIGURAR_ACADEMIA')
  @Header('Cache-Control', 'no-store')
  obtener(@SesionActual() sesion: SesionVerificada): Promise<RespuestaLogo> {
    return this.servicio.leer(sesion.usuario.academiaId);
  }

  /** El tipo, la codificación y el tamaño ya los decidió el lector binario (`cuerpo-imagen.ts`), que solo lee el cuerpo si la sesión tiene el permiso. */
  @Put()
  @HttpCode(200)
  @Permiso('CONFIGURAR_ACADEMIA')
  @Header('Cache-Control', 'no-store')
  subir(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaLogo> {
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
