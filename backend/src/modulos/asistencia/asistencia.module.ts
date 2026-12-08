import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { AsistenciaController } from './asistencia.controller';
import { AutorizacionController } from './autorizacion.controller';
import { AutorizacionService } from './autorizacion.service';
import { ConsultaDeAsistenciaController } from './consulta.controller';
import { ConsultaDeAsistenciaService } from './consulta.service';
import { FaltasService } from './faltas.service';
import { MarcadoService } from './marcado.service';

/**
 * Asistencia (spec 009a): el marcado por QR y manual en recepción, con el descuento de una clase de la mensualidad (RN-14). La 009b suma las faltas (`FaltasService`; su tarea
 * programada está en `TareasAsistenciaModule`), el registro posterior y la consulta del mes. La 020 suma la autorización de una asistencia en otro horario (`AutorizacionService`). El reloj, el almacén de archivos y la base son globales.
 */
@Module({
  imports: [AuditoriaModule],
  controllers: [AsistenciaController, AutorizacionController, ConsultaDeAsistenciaController],
  providers: [MarcadoService, AutorizacionService, FaltasService, ConsultaDeAsistenciaService],
  exports: [MarcadoService, AutorizacionService, FaltasService, ConsultaDeAsistenciaService],
})
export class AsistenciaModule {}
