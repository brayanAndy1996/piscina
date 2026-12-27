import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { AnulacionService } from './anulacion.service';
import { AsistenciaEntrenadoresController } from './asistencia-entrenadores.controller';
import { MarcadoEntrenadorService } from './marcado.service';
import { QrEntrenadorService } from './qr.service';

/**
 * La asistencia de los entrenadores (spec 035a): el QR propio, el marcado en recepción, el registro a mano y el reemplazo, la anulación, el día y lo pendiente (seguidas y faltas), que llaman la tarea `faltas`, el
 * cambio de una clase y la desactivación de un entrenador.
 */
@Module({
  imports: [AuditoriaModule],
  controllers: [AsistenciaEntrenadoresController],
  providers: [MarcadoEntrenadorService, AnulacionService, QrEntrenadorService],
  exports: [QrEntrenadorService],
})
export class AsistenciaEntrenadoresModule {}
