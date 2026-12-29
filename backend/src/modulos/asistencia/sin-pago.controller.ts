import { Controller, Get, Header } from '@nestjs/common';
import type { AsistenciasSinPago } from '@aquagestion/contratos';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { SinPagoService } from './sin-pago.service';

/** «Asistencias sin pago» (spec 043b, criterios 31 y 36): a quién falta avisar. Con `REGISTRAR_INSCRIPCION_Y_COBRO`; `HEAD` responde 404 (`/asistencias` está en `PREFIJOS_SIN_HEAD`). */
@Controller('asistencias')
export class SinPagoController {
  constructor(private readonly sinPago: SinPagoService) {}

  @Get('sin-pago')
  @Permiso('REGISTRAR_INSCRIPCION_Y_COBRO')
  @Header('Cache-Control', 'no-store')
  pendientes(@SesionActual() sesion: SesionVerificada): Promise<AsistenciasSinPago> {
    return this.sinPago.pendientes(sesion.usuario.academiaId);
  }
}
