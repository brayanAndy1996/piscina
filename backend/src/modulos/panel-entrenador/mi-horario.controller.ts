import { Controller, Get, Header, Req } from '@nestjs/common';
import {
  type AsistenciaDeHoy,
  type CierresDelEntrenador,
  consultaMiAsistenciaSchema,
  type MiAsistenciaDeEntrenador,
  type MiHorario,
  type MiQrDeEntrenador,
  type MisClasesParticulares,
  type RecuperacionesDelEntrenador,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { consultaCruda } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { MiAsistenciaService, QrEntrenadorService } from '../asistencia-entrenadores';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { exigirAlcanceDelEntrenador } from './alcance';
import { AsistenciaDeHoyService } from './asistencia-de-hoy.service';
import { MiHorarioService } from './mi-horario.service';
import { MisCierresService } from './mis-cierres.service';
import { MisClasesParticularesService } from './mis-clases-particulares.service';
import { MisRecuperacionesService } from './mis-recuperaciones.service';

/**
 * El horario del entrenador (spec 012, criterio 10; HU-18): `GET /api/mi-horario` sin ningún id. El entrenador sale solo de la sesión: un `?entrenadorId=`, `?usuarioId=`,
 * `?academiaId=`, `?claseId=`, un cuerpo o una cabecera se ignoran (criterio 3). `VER_FICHA_ALUMNO` con alcance `DATOS_LIMITADOS`. Orden de las comprobaciones (el de 002): sesión → academia
 * activa → cambio obligatorio → permiso → alcance. Respuesta con `Cache-Control: no-store` (DT-14). Solo `GET`: otros métodos son una ruta inexistente (404) y `HEAD` también
 * (`/mi-horario` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('mi-horario')
export class MiHorarioController {
  constructor(
    private readonly horario: MiHorarioService,
    private readonly clasesParticulares: MisClasesParticularesService,
    private readonly cierres: MisCierresService,
    private readonly recuperaciones: MisRecuperacionesService,
    private readonly asistenciaDeHoyDelEntrenador: AsistenciaDeHoyService,
    private readonly qrDeEntrenador: QrEntrenadorService,
    private readonly miAsistenciaDelEntrenador: MiAsistenciaService,
  ) {}

  @Get()
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  leer(@SesionActual() sesion: SesionVerificada): Promise<MiHorario> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    return this.horario.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }

  /**
   * `GET /api/mi-horario/clases-particulares` (spec 016b, criterio 36; DR-10, DT-19): las clases particulares del entrenador de la sesión, de hoy en adelante. El mismo permiso y el
   * mismo alcance que `GET /api/mi-horario`: `VER_FICHA_ALUMNO` con `DATOS_LIMITADOS`; el administrador y la secretaria reciben 403. Un `?entrenadorId=` se ignora: el entrenador sale de
   * la sesión. `Cache-Control: no-store`.
   */
  @Get('clases-particulares')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  clasesParticularesDelEntrenador(@SesionActual() sesion: SesionVerificada): Promise<MisClasesParticulares> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    return this.clasesParticulares.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }

  /** `GET /api/mi-horario/cierres` (spec 017b, criterio 37): los cierres que afectan a clases del entrenador de la sesión y su recuperación. Mismo permiso y alcance que `GET /api/mi-horario`. */
  @Get('cierres')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  cierresDelEntrenador(@SesionActual() sesion: SesionVerificada): Promise<CierresDelEntrenador> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    return this.cierres.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }

  /** `GET /api/mi-horario/recuperaciones` (spec 018b, criterio 37): las recuperaciones agendadas desde hoy en las clases del entrenador de la sesión. Mismo permiso y alcance que `GET /api/mi-horario`. */
  @Get('recuperaciones')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  recuperacionesDelEntrenador(@SesionActual() sesion: SesionVerificada): Promise<RecuperacionesDelEntrenador> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    return this.recuperaciones.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }

  /**
   * `GET /api/mi-horario/qr` (spec 035a, criterio 4): el nombre y el QR del entrenador de la sesión, o `qr: null`. El mismo permiso y alcance que la asistencia de hoy (`VER_REPORTES_ASISTENCIA`, `SUS_CLASES`): el
   * administrador, la secretaria y el alumno reciben 403. Ningún parámetro lo cambia por el de otro. No escribe.
   */
  @Get('qr')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  miQr(@SesionActual() sesion: SesionVerificada): Promise<MiQrDeEntrenador> {
    exigirAlcanceDelEntrenador(sesion, 'VER_REPORTES_ASISTENCIA');
    return this.qrDeEntrenador.miQr(sesion.usuario.academiaId, sesion.usuario.id);
  }

  /**
   * `GET /api/mi-horario/mi-asistencia?mes=` (spec 035b, criterio 28; P-7): los registros y totales del entrenador de la sesión en el mes en curso o el anterior (otro, 400). Mismo permiso y alcance que «Mi QR»; los
   * parámetros se validan después del alcance (el 403 va antes que el 400) y uno de más, como `?entrenadorId=`, se ignora. Solo lectura.
   */
  @Get('mi-asistencia')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  miAsistencia(@SesionActual() sesion: SesionVerificada, @Req() solicitud: Request): Promise<MiAsistenciaDeEntrenador> {
    exigirAlcanceDelEntrenador(sesion, 'VER_REPORTES_ASISTENCIA');
    const { mes } = new ValidarCon(consultaMiAsistenciaSchema).transform(consultaCruda(solicitud));
    return this.miAsistenciaDelEntrenador.leer(sesion.usuario.academiaId, sesion.usuario.id, mes);
  }

  /**
   * `GET /api/mi-horario/asistencia-de-hoy` (spec 025b, criterios 32 a 36; P16): quién llegó hoy a cada clase de hoy del entrenador de la sesión (puntual, tarde, falta o sin registro). `VER_REPORTES_ASISTENCIA`
   * con alcance `SUS_CLASES` (`exigirAlcanceDelEntrenador`, como la asistencia de la ficha): el administrador, la secretaria y el alumno reciben 403. El entrenador sale solo de la sesión: un `?entrenadorId=`,
   * `?claseId=`, `?fecha=` o una cabecera se ignoran. Solo lectura, sin auditoría; `GET /api/mi-horario` no cambia (DT-9).
   */
  @Get('asistencia-de-hoy')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  asistenciaDeHoy(@SesionActual() sesion: SesionVerificada): Promise<AsistenciaDeHoy> {
    exigirAlcanceDelEntrenador(sesion, 'VER_REPORTES_ASISTENCIA');
    return this.asistenciaDeHoyDelEntrenador.leer(sesion.usuario.academiaId, sesion.usuario.id);
  }
}
