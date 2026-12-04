import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { UsuariosModule } from '../usuarios';
import { AsistenciaParticularService } from './asistencia.service';
import { ClasesParticularesController } from './clases-particulares.controller';
import { CobroService } from './cobro.service';
import { ComprobanteService } from './comprobante.service';
import { GestionService } from './gestion.service';

/**
 * Clases particulares (spec 016a): el administrador programa y autoriza, recepción cobra las autorizadas en efectivo o con Yape o transferencia, y el pago entra por el flujo de
 * pagos de la 007 (`confirmarPagoEnTransaccion` con la clase). Desde la 016b, recepción y el administrador registran que la sesión se dio (`AsistenciaParticularService`). Depende del módulo de pagos por sus funciones sin Nest; el módulo de pagos no importa este (DT-13).
 */
@Module({
  imports: [AuditoriaModule, UsuariosModule],
  controllers: [ClasesParticularesController],
  providers: [GestionService, CobroService, ComprobanteService, AsistenciaParticularService],
  exports: [GestionService],
})
export class ClasesParticularesModule {}
