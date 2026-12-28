import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { AnulacionService } from './anulacion.service';
import { AsistenciaEntrenadoresController } from './asistencia-entrenadores.controller';
import { DiaDeEntrenadoresService } from './dia.service';
import { MarcadoEntrenadorService } from './marcado.service';
import { MiAsistenciaService } from './mi-asistencia.service';
import { PendientesService } from './pendientes.service';
import { QrEntrenadorService } from './qr.service';

/**
 * La asistencia de los entrenadores (spec 035a): el QR propio, el marcado en recepción, el registro a mano y el reemplazo, la anulación, el día y lo pendiente (seguidas y faltas), que llaman la tarea `faltas`, el
 * cambio de una clase y la desactivación de un entrenador; y (035b) «Mi asistencia».
 */
@Module({
  imports: [AuditoriaModule],
  controllers: [AsistenciaEntrenadoresController],
  providers: [
    MarcadoEntrenadorService,
    AnulacionService,
    DiaDeEntrenadoresService,
    PendientesService,
    QrEntrenadorService,
    MiAsistenciaService,
  ],
  exports: [PendientesService, QrEntrenadorService, MiAsistenciaService],
})
export class AsistenciaEntrenadoresModule {}
