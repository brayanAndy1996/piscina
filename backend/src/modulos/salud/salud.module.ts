import { Module } from '@nestjs/common';
import { EstadoCorreoController } from './correo.controller';
import { SaludController } from './salud.controller';
import { SaludService } from './salud.service';

@Module({
  controllers: [SaludController, EstadoCorreoController],
  providers: [SaludService],
})
export class SaludModule {}
