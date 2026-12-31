import { Module } from '@nestjs/common';
import { AcademiasModule } from '../academias';
import { AuditoriaModule } from '../auditoria';
import { AparienciaPlataformaController } from './apariencia-plataforma.controller';
import { AparienciaService } from './apariencia.service';
import { FondoPublicoController } from './fondo-publico.controller';
import { FondoPublicoService } from './fondo-publico.service';
import { FondosService } from './fondos.service';

/**
 * La apariencia por academia (spec 048): los colores y las imágenes de fondo que elige el Superadmin, y la entrega pública de las imágenes. La lectura sin Nest
 * (`lectura.ts`) la usan otros módulos.
 */
@Module({
  imports: [AcademiasModule, AuditoriaModule],
  controllers: [AparienciaPlataformaController, FondoPublicoController],
  providers: [AparienciaService, FondosService, FondoPublicoService],
})
export class AparienciaModule {}
