import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Req, Res } from '@nestjs/common';
import {
  actualizarClaseParticularSchema,
  type ActualizarClaseParticular,
  autorizarClaseParticularSchema,
  buscarPersonasParaClaseSchema,
  type BuscarPersonasParaClase,
  CABECERA_DATOS_PAGO,
  cancelarClaseParticularSchema,
  type CancelarClaseParticular,
  cobrarEnEfectivoSchema,
  type CobrarEnEfectivo,
  consultaClasesParticularesSchema,
  type ConsultaClasesParticulares,
  crearClaseParticularSchema,
  type CrearClaseParticular,
  reprogramarClaseParticularSchema,
  type ReprogramarClaseParticular,
  registrarAsistenciaParticularSchema,
  type RegistrarAsistenciaParticular,
  type RespuestaAsistenciaParticular,
  type RespuestaClaseParticular,
  type RespuestaClasesParticulares,
  type RespuestaClasesPorCobrar,
  type RespuestaClasesPorRegistrar,
  type RespuestaCobroClaseParticular,
  type RespuestaPersonasParaClase,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { tipoDeMedio } from '../../comun/http/cuerpo-imagen';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { AsistenciaParticularService } from './asistencia.service';
import { ComprobanteService } from './comprobante.service';
import { CobroService } from './cobro.service';
import { GestionService } from './gestion.service';

/** Express entrega los nombres de las cabeceras en minúsculas. */
const CABECERA_DATOS = CABECERA_DATOS_PAGO.toLowerCase();

/**
 * Clases particulares (spec 016a; HU-23, HU-24, RN-13). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo, y los esquemas son
 * estrictos. La gestión (buscar a la persona, la lista, el alta, la edición, la autorización, la reprogramación y la cancelación) es solo del `ADMIN`
 * (`AUTORIZAR_CLASES_PARTICULARES`, sección 2.1); recepción cobra las autorizadas (`COBRAR_CLASE_PARTICULAR`: `ADMIN` y `SECRETARIA`). El Superadmin no tiene ruta aquí (D-29). Orden de
 * las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → cuerpo y parámetros → recurso. El `{id}` no pasa por pipes: uno que no es UUID responde el
 * mismo 404 que uno que no existe o es de otra academia, después del cuerpo y de `bloquearActorVigente` (AT-2 de 004). `HEAD` responde 404 (`/clases-particulares` está en
 * `PREFIJOS_SIN_HEAD`).
 */
@Controller('clases-particulares')
export class ClasesParticularesController {
  constructor(
    private readonly gestion: GestionService,
    private readonly cobro: CobroService,
    private readonly comprobante: ComprobanteService,
    private readonly asistencia: AsistenciaParticularService,
  ) {}

  /** `POST /api/clases-particulares/personas` (criterio 7): declarada como `POST` para que el DNI o el nombre no viajen en la dirección. */
  @Post('personas')
  @HttpCode(200)
  @Permiso('AUTORIZAR_CLASES_PARTICULARES')
  buscarPersonas(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(buscarPersonasParaClaseSchema)) datos: BuscarPersonasParaClase,
  ): Promise<RespuestaPersonasParaClase> {
    return this.gestion.buscarPersonas(sesion.usuario.academiaId, datos.texto);
  }

  /** `GET /api/clases-particulares` (criterio 16): una lectura; no bloquea, no escribe y no audita. */
  @Get()
  @Permiso('AUTORIZAR_CLASES_PARTICULARES')
  listar(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaClasesParticulares> {
    const consulta: ConsultaClasesParticulares = new ValidarCon(consultaClasesParticularesSchema).transform(
      consultaCruda(solicitud),
    );
    return this.gestion.listar(sesion.usuario.academiaId, consulta);
  }

  /** `GET /api/clases-particulares/por-cobrar` (criterio 17): las autorizadas, para recepción. */
  @Get('por-cobrar')
  @Permiso('COBRAR_CLASE_PARTICULAR')
  porCobrar(@SesionActual() sesion: SesionVerificada): Promise<RespuestaClasesPorCobrar> {
    return this.gestion.listarPorCobrar(sesion.usuario.academiaId);
  }

  /** `GET /api/clases-particulares/por-registrar` (016b, criterio 35): las pagadas de hoy y de días anteriores, para recepción. */
  @Get('por-registrar')
  @Permiso('REGISTRAR_ASISTENCIA')
  porRegistrar(@SesionActual() sesion: SesionVerificada): Promise<RespuestaClasesPorRegistrar> {
    return this.asistencia.listarPorRegistrar(sesion.usuario.academiaId);
  }

  /** 201 con la clase nueva; 200 con la misma clase si repite la clave y el pedido (doble clic o reintento, criterio 8). */
  @Post()
  @Permiso('AUTORIZAR_CLASES_PARTICULARES')
  async crear(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(crearClaseParticularSchema)) datos: CrearClaseParticular,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaClaseParticular> {
    const resultado = await this.gestion.crear(sesion, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creada ? 201 : 200);
    return { claseParticular: resultado.claseParticular };
  }

  @Patch(':id')
  @Permiso('AUTORIZAR_CLASES_PARTICULARES')
  async editar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(actualizarClaseParticularSchema)) datos: ActualizarClaseParticular,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaClaseParticular> {
    return { claseParticular: await this.gestion.editar(sesion, id, datos, solicitud.ip ?? null) };
  }

  @Post(':id/autorizacion')
  @HttpCode(200)
  @Permiso('AUTORIZAR_CLASES_PARTICULARES')
  async autorizar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(autorizarClaseParticularSchema)) _cuerpo: unknown,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaClaseParticular> {
    return { claseParticular: await this.gestion.autorizar(sesion, id, solicitud.ip ?? null) };
  }

  @Post(':id/reprogramacion')
  @HttpCode(200)
  @Permiso('AUTORIZAR_CLASES_PARTICULARES')
  async reprogramar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(reprogramarClaseParticularSchema)) datos: ReprogramarClaseParticular,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaClaseParticular> {
    return { claseParticular: await this.gestion.reprogramar(sesion, id, datos, solicitud.ip ?? null) };
  }

  @Post(':id/cancelacion')
  @HttpCode(200)
  @Permiso('AUTORIZAR_CLASES_PARTICULARES')
  async cancelar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(cancelarClaseParticularSchema)) datos: CancelarClaseParticular,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaClaseParticular> {
    return { claseParticular: await this.gestion.cancelar(sesion, id, datos, solicitud.ip ?? null) };
  }

  /** 201 con `{ pago, claseParticular }`; 200 con lo mismo si repite la clave y el monto (doble clic o reintento, criterio 20). */
  @Post(':id/pago-efectivo')
  @Permiso('COBRAR_CLASE_PARTICULAR')
  async cobrarEnEfectivo(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(cobrarEnEfectivoSchema)) datos: CobrarEnEfectivo,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaCobroClaseParticular> {
    const resultado = await this.cobro.cobrarEnEfectivo(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creado ? 201 : 200);
    return { pago: resultado.pago, claseParticular: resultado.claseParticular };
  }

  /**
   * El comprobante de Yape o transferencia (criterio 21): la imagen como cuerpo binario y los datos en `X-Pago-Datos`. El tipo, la codificación y el tamaño ya los decidió el lector
   * binario (`cuerpo-imagen.ts`), que solo lee el cuerpo si la sesión tiene el permiso `COBRAR_CLASE_PARTICULAR`; la cabecera (400), la clase (404), la clave y la imagen (400) los
   * comprueba `ComprobanteService`, en ese orden. 201 con el pago en verificación; 200 con lo mismo si repite la clave. Esta ruta no cuenta en `LIMITES_PUBLICOS`: exige sesión.
   */
  @Put(':id/comprobante')
  @Permiso('COBRAR_CLASE_PARTICULAR')
  async subirComprobante(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaCobroClaseParticular> {
    const cuerpo: unknown = solicitud.body;
    const imagen = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.alloc(0);
    // El lector binario ya comprobó que el tipo es uno de `FOTO_TIPOS`.
    const tipo = tipoDeMedio(solicitud.headers['content-type']) === 'image/png' ? 'image/png' : 'image/jpeg';
    const resultado = await this.comprobante.registrar(
      sesion,
      id,
      solicitud.headers[CABECERA_DATOS],
      imagen,
      tipo,
      solicitud.ip ?? null,
    );
    respuesta.status(resultado.creada ? 201 : 200);
    return { pago: resultado.pago, claseParticular: resultado.claseParticular };
  }

  /**
   * `POST /api/clases-particulares/{id}/asistencia` (016b, criterios 30 a 34): registra que la sesión se dio. 201 con `{ claseParticular, asistencia }`; 200 con lo mismo si repite la
   * clave (doble clic o reintento). Con `REGISTRAR_ASISTENCIA` (`ADMIN` y `SECRETARIA`); el entrenador no registra. La persona, el actor y la academia salen de la clase y de la sesión.
   */
  @Post(':id/asistencia')
  @Permiso('REGISTRAR_ASISTENCIA')
  async registrarAsistencia(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(registrarAsistenciaParticularSchema)) datos: RegistrarAsistenciaParticular,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaAsistenciaParticular> {
    const resultado = await this.asistencia.registrar(sesion, id, datos, solicitud.ip ?? null);
    respuesta.status(resultado.creada ? 201 : 200);
    return resultado.respuesta;
  }
}
