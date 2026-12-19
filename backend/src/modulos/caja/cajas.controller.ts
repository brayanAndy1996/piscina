import type { Socket } from 'node:net';
import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Req, Res } from '@nestjs/common';
import {
  type AbrirCaja,
  abrirCajaSchema,
  type CerrarCaja,
  cerrarCajaSchema,
  filtroHistorialCajasSchema,
  filtroResumenDelDiaSchema,
  type RegistrarAjuste,
  registrarAjusteSchema,
  type RegistrarEgreso,
  registrarEgresoSchema,
  type RespuestaCaja,
  type RespuestaCajaActual,
  type RespuestaEgreso,
  type RespuestaHistorialCajas,
  type RespuestaResumenDelDia,
} from '@aquagestion/contratos';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { parametroCrudo } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { errorParaRegistro } from '../../infraestructura/prisma';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionAcademiaService } from '../autenticacion/sesion-academia.service';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { CajasService } from './cajas.service';
import { HistorialService } from './historial.service';
import { esErrorDeAborto } from './pdf/aborto';
import { ResumenDelDiaService } from './resumen-del-dia.service';

/**
 * `true` si la conexión de una descarga ya se cerró (criterios 55 a y 55 h, DT-20): la respuesta se cerró sin terminar de enviarse, o el socket de
 * la petición está destruido, ya terminó su lectura (leyó el FIN del cliente) o ya no admite escritura. Con `httpAllowHalfOpen = false`, Node
 * responde a un FIN con `socket.end()`, así que una descarga viva nunca está en ese estado. No se mira la lectura de la petición
 * (`solicitud.readableEnded`, `solicitud.complete`: son `true` en cualquier `GET` ya leído) ni `solicitud.destroyed` solo: en Node 22 puede ser
 * `true` después de leer una petición sin cuerpo (plan 2.13). La condición es sobre el socket.
 */
function conexionCerrada(solicitud: Request, respuesta: Response): boolean {
  const socket = solicitud.socket as Socket | null;
  return (
    respuesta.destroyed ||
    (respuesta.closed && !respuesta.writableFinished) ||
    socket?.destroyed === true ||
    socket?.readableEnded === true ||
    socket?.writable === false
  );
}

/**
 * La caja de cada persona (spec 006a y 030, HU-25 a HU-27, D-39). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el
 * cuerpo, y los esquemas son estrictos. Abrir, cerrar y registrar egresos: administrador y secretaria (`ABRIR_CERRAR_CAJA`, sección 2.1), cada uno en su
 * propia caja; registrar un ajuste que corrige una caja ya cerrada, solo el administrador (`AJUSTAR_CAJA`). Ya no hay reapertura: una caja cerrada no vuelve a
 * abrirse y `POST /api/cajas/{id}/reapertura` no existe (404). El Superadmin no tiene ruta aquí (D-29).
 *
 * Orden de las comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → cuerpo (o consulta) → operación. No hay
 * rutas para cambiar ni borrar un movimiento ni un cierre (criterio 23, PQ15): esas direcciones responden 404, igual que cualquier método que no
 * sea `GET` sobre las rutas de lectura. Eso incluye `HEAD` (criterio 50): Express lo atendería con el manejador del `GET`, así que un middleware
 * (`instalarHeadSinRutasDeCaja`, instalado en `configurarApp` antes de las rutas de Nest) lo responde con el 404 de siempre, también al
 * `ENTRENADOR` y al `ALUMNO`; no hay ningún `@Head()` aquí. Las tres lecturas del historial (006b) pasan por `HistorialService`.
 */
@Controller('cajas')
export class CajasController {
  private readonly validarConsultaDelHistorial = new ValidarCon(filtroHistorialCajasSchema);
  private readonly validarConsultaDelResumen = new ValidarCon(filtroResumenDelDiaSchema);

  constructor(
    private readonly servicio: CajasService,
    private readonly historial: HistorialService,
    private readonly resumen: ResumenDelDiaService,
    private readonly sesiones: SesionAcademiaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CajasController.name);
  }

  /**
   * `GET /api/cajas?desde=&hasta=` (006b, criterio 40): el historial de cajas con el alcance del rol (`VER_REPORTES_FINANCIEROS`: el
   * administrador todas, la secretaria las que abrió o cerró, 030 criterio 30). Solo se leen `desde` y `hasta`; los demás parámetros (también
   * `?academiaId=`) se ignoran. Es una lectura: sin bloqueos, sin escritura y sin auditoría.
   */
  @Get()
  @Permiso('VER_REPORTES_FINANCIEROS')
  listar(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaHistorialCajas> {
    const consulta = this.validarConsultaDelHistorial.transform({
      desde: parametroCrudo(solicitud, 'desde'),
      hasta: parametroCrudo(solicitud, 'hasta'),
    });
    return this.historial.listar(sesion, consulta);
  }

  /**
   * `GET /api/cajas/resumen-del-dia?fecha=AAAA-MM-DD` (030b, criterios 34 a 36): las cajas del día con sus totales, dentro del alcance del rol
   * (`VER_REPORTES_FINANCIEROS`: el administrador todas, la secretaria las suyas). Solo se lee `fecha`; los demás parámetros (también `?academiaId=`)
   * se ignoran. Declarada antes de `:id` (si no, "resumen-del-dia" se leería como un id). Es una lectura: sin bloqueos, sin escritura y sin auditoría.
   */
  @Get('resumen-del-dia')
  @Permiso('VER_REPORTES_FINANCIEROS')
  resumenDelDia(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<RespuestaResumenDelDia> {
    const consulta = this.validarConsultaDelResumen.transform({ fecha: parametroCrudo(solicitud, 'fecha') });
    return this.resumen.resumir(sesion, consulta);
  }

  /** Tu caja (criterio 14 de 030). Declarada antes de cualquier ruta con `:id` (`GET /api/cajas/{id}`, 006b). Los parámetros de consulta se ignoran. */
  @Get('actual')
  @Permiso('ABRIR_CERRAR_CAJA')
  actual(@SesionActual() sesion: SesionVerificada): Promise<RespuestaCajaActual> {
    return this.servicio.actual(sesion);
  }

  /**
   * `GET /api/cajas/{id}` (006b, criterio 41): el detalle de una caja con sus movimientos y cierres, igual que `/actual` para la misma caja.
   * Un id que no es UUID, que no existe, de otra academia o fuera del alcance de la secretaria responde el mismo 404 (PQ1), después del permiso.
   * Declarada después de `actual`.
   */
  @Get(':id')
  @Permiso('VER_REPORTES_FINANCIEROS')
  detalle(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<RespuestaCaja> {
    return this.historial.detalle(sesion, id);
  }

  /**
   * `GET /api/cajas/{id}/cierres/{numero}/pdf` (006b, criterios 42, 43 y 49 a 53): el PDF de un cierre, armado bajo pedido y fuera de la transacción
   * de lectura. El `id` y el `numero` no pasan por pipes: todo lo que no se puede mostrar es el mismo 404 (PQ1, PQ6). Con la cola de generación
   * llena, o con 2 descargas de la misma persona o 4 de la misma academia en curso o en espera, responde 429 `DEMASIADAS_SOLICITUDES` (criterios
   * 49 b y c, y 52; lo decide `HistorialService`). Cuando le toca el turno, la sesión se vuelve a comprobar con `volverAVerificar` (criterio 53).
   * Las cabeceras se escriben con el `Buffer` ya completo (PQ7): si el generador falla, el error sube antes de escribir nada y el filtro global
   * responde el 500 JSON. Solo `GET`: `HEAD` responde 404 (criterio 50).
   *
   * Si el cliente corta la conexión antes de que la respuesta termine de enviarse (criterio 51), la respuesta emite `close` sin `writableFinished`
   * y se activa la señal que el servicio pasa a la cola y al generador. Esa descarga no escribe nada, no audita y no se registra como un 500: a lo
   * sumo, una línea `info`. Se mira la respuesta y no la petición: en Node 22 la petición puede emitir `close` al terminar de leerse.
   *
   * Criterio 55 (DT-15): al entrar se comprueba si la conexión ya está cerrada (un corte durante el middleware o los guards ya pasó) y, en el
   * mismo paso síncrono, se escucha también el `close` del socket, que avisa a una petición en pipelining. Los oyentes se quitan en `finally`.
   *
   * Criterio 55 g (DT-18): `close` llega después de que Node destruye el socket, así que antes de escribir (el 200) y en el camino del error se
   * vuelve a mirar la conexión, además de la señal, sin un `await` entre la comprobación y la escritura. Si está cerrada, no se escribe nada,
   * el error no llega al filtro global y se activa la señal.
   *
   * Criterio 55 h (DT-20): un FIN del cliente cuenta como corte desde que Node lo lee. `conexionCerrada` también da `true` si el socket ya
   * terminó su lectura o ya no admite escritura (`readableEnded` o `!writable`), aunque todavía no esté destruido. Esa definición vale al
   * entrar, antes del 200 y en el `catch`.
   */
  @Get(':id/cierres/:numero/pdf')
  @Permiso('VER_REPORTES_FINANCIEROS')
  async descargarPdf(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Param('numero') numero: string,
    @Req() solicitud: Request,
    @Res() respuesta: Response,
  ): Promise<void> {
    // Lo primero y en un solo paso síncrono (criterio 55, DT-15): mirar si la conexión ya se cerró e instalar los oyentes. Sin un `await` en
    // medio, un corte no se pierde. El del socket avisa también a una petición en pipelining, cuya respuesta todavía no tiene socket.
    const controlador = new AbortController();
    const socket = solicitud.socket as Socket | null;
    const contexto = { usuarioId: sesion.usuario.id, academiaId: sesion.usuario.academiaId };
    if (conexionCerrada(solicitud, respuesta)) {
      this.registro.info(contexto, 'Descarga del PDF del cierre abandonada antes de empezar');
      return;
    }
    const abandonada = (): boolean => controlador.signal.aborted || conexionCerrada(solicitud, respuesta);
    const cortar = (): void => {
      if (!respuesta.writableFinished) controlador.abort();
    };
    respuesta.once('close', cortar);
    socket?.once('close', cortar);
    try {
      const { nombreArchivo, contenido } = await this.historial.pdf(sesion, id, numero, {
        senal: controlador.signal,
        volverAVerificar: () => this.sesiones.volverAVerificar(solicitud, 'VER_REPORTES_FINANCIEROS'),
      });
      // Criterio 55 g (DT-18): la señal se activa con `close`, que llega después de que Node destruye el socket. Se vuelve a mirar la conexión y,
      // sin ningún `await` entre la comprobación y `end`, se escribe: Node no destruye el socket en medio de código síncrono.
      if (abandonada()) {
        controlador.abort();
        this.registro.info(contexto, 'Descarga del PDF del cierre abandonada por el cliente');
        return;
      }
      respuesta.status(200);
      respuesta.setHeader('Content-Type', 'application/pdf');
      respuesta.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}"`);
      respuesta.setHeader('Content-Length', String(contenido.length));
      respuesta.end(contenido);
    } catch (error) {
      // Con la conexión cerrada nunca se escribe en la respuesta, tampoco un JSON de error (criterios 55 d y 55 g): el error no llega al filtro
      // global. Se mira la conexión además de la señal, que puede activarse más tarde.
      if (!abandonada()) throw error;
      controlador.abort();
      if (esErrorDeAborto(error) || (error instanceof HttpException && error.getStatus() < 500)) {
        this.registro.info(contexto, 'Descarga del PDF del cierre abandonada por el cliente');
      } else {
        this.registro.error(
          { ...contexto, err: errorParaRegistro(error) },
          'Error al generar el PDF de una descarga abandonada',
        );
      }
    } finally {
      // En keep-alive el socket atiende las peticiones siguientes: el oyente no puede quedarse ni acumularse (criterio 55 c).
      respuesta.off('close', cortar);
      socket?.off('close', cortar);
    }
  }

  /** 201 con la caja nueva; 200 con la caja ya creada si repite la clave (doble clic o reintento, criterio 16). */
  @Post()
  @Permiso('ABRIR_CERRAR_CAJA')
  async abrir(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(abrirCajaSchema)) datos: AbrirCaja,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaCaja> {
    const { caja, creada } = await this.servicio.abrir(sesion, datos, solicitud.ip ?? null);
    if (!creada) respuesta.status(200);
    return { caja };
  }

  /**
   * El `id` no pasa por `IdDeRuta`: un id que no es UUID responde el mismo 404 que uno que no existe o es de otra academia, después del cuerpo
   * y de `bloquearActorVigente` (lo decide el servicio). 201 con el egreso nuevo; 200 si repite la clave (criterio 22).
   */
  @Post(':id/egresos')
  @Permiso('ABRIR_CERRAR_CAJA')
  async registrarEgreso(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(registrarEgresoSchema)) datos: RegistrarEgreso,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaEgreso> {
    const { respuesta: cuerpo, creado } = await this.servicio.registrarEgreso(sesion, id, datos, solicitud.ip ?? null);
    if (!creado) respuesta.status(200);
    return cuerpo;
  }

  @Post(':id/cierre')
  @HttpCode(200)
  @Permiso('ABRIR_CERRAR_CAJA')
  cerrar(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(cerrarCajaSchema)) datos: CerrarCaja,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<RespuestaCaja> {
    return this.servicio.cerrar(sesion, id, datos, solicitud.ip ?? null);
  }

  /**
   * `POST /api/cajas/{id}/ajustes` (030, criterios 25 a 29): el administrador corrige una caja ya cerrada con un movimiento en su propia caja abierta de hoy
   * (la `{id}`). El `id` no pasa por `IdDeRuta`: uno que no es UUID, de otra academia o de otra persona responde el mismo 404 que uno inexistente, después
   * del permiso, del cuerpo y de `bloquearActorVigente`. 201 con el ajuste nuevo; 200 si repite la clave.
   */
  @Post(':id/ajustes')
  @Permiso('AJUSTAR_CAJA')
  async registrarAjuste(
    @SesionActual() sesion: SesionVerificada,
    @Body(new ValidarCon(registrarAjusteSchema)) datos: RegistrarAjuste,
    @Param('id') id: string,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<RespuestaEgreso> {
    const { respuesta: cuerpo, creado } = await this.servicio.registrarAjuste(sesion, id, datos, solicitud.ip ?? null);
    if (!creado) respuesta.status(200);
    return cuerpo;
  }
}
