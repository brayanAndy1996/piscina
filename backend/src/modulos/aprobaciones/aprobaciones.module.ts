import { Module } from '@nestjs/common';
import { MultimediaModule } from '../multimedia';
import { AprobacionesController } from './aprobaciones.controller';
import { BandejaService } from './bandeja.service';
import { ResolucionService } from './resolucion.service';

/**
 * La bandeja única de aprobaciones de recepción (spec 041a, criterios 14, 20 a 25; D-43): lo que envían los entrenadores se confirma, se rechaza o (un comentario) se anula aquí. Usa las
 * lecturas y escrituras de `evaluaciones`, `comentarios` y `multimedia` (041b: las fotos); nadie importa este módulo (solo `AppModule`).
 */
@Module({
  imports: [MultimediaModule],
  controllers: [AprobacionesController],
  providers: [BandejaService, ResolucionService],
})
export class AprobacionesModule {}
