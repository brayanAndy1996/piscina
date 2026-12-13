import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { UsuariosModule } from '../usuarios';
import { CobrosService } from './cobros.service';
import { ComprobanteRecepcionService } from './comprobante-recepcion.service';
import { ComprobantePublicoController } from './comprobante.controller';
import { DescuentoSolicitudService } from './descuento-solicitud.service';
import { ComprobanteService } from './comprobante.service';
import { PagosController } from './pagos.controller';
import { TicketService } from './ticket.service';
import { VerificacionService } from './verificacion.service';

/**
 * Pagos (spec 007a): el cobro en efectivo en recepción con su paso de cliente a alumno, el ajuste del monto y el ticket interno. La 007b suma el
 * comprobante de Yape o transferencia, la bandeja y la aprobación o el rechazo. El correo llega por `ENVIADOR_CORREO` (global).
 */
@Module({
  imports: [AuditoriaModule, UsuariosModule],
  controllers: [PagosController, ComprobantePublicoController],
  providers: [
    CobrosService,
    DescuentoSolicitudService,
    TicketService,
    ComprobanteService,
    ComprobanteRecepcionService,
    VerificacionService,
  ],
  exports: [CobrosService, TicketService, ComprobanteService, VerificacionService],
})
export class PagosModule {}
