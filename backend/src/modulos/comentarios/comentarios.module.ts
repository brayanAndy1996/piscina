import { Module } from '@nestjs/common';
import { ComentariosConfirmadosController } from './comentarios-confirmados.controller';
import { ComentariosConfirmadosService } from './comentarios-confirmados.service';
import { ComentariosDelEntrenadorController } from './comentarios-del-entrenador.controller';
import { ComentariosDelEntrenadorService } from './comentarios-del-entrenador.service';

/**
 * Los comentarios de los entrenadores sobre los alumnos (spec 041a; D-43, P7): los escribe y lee el entrenador (`mis-alumnos`), los ve el personal (`alumnos`) y, confirmados, la familia
 * (`mi-panel`). Confirmar, rechazar y anular es de la bandeja (`aprobaciones`). Nadie importa este módulo (solo `AppModule`).
 */
@Module({
  controllers: [ComentariosDelEntrenadorController, ComentariosConfirmadosController],
  providers: [ComentariosDelEntrenadorService, ComentariosConfirmadosService],
})
export class ComentariosModule {}
