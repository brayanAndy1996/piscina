import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

/**
 * El dashboard del administrador (spec 032): una sola ruta de lectura, `GET /api/dashboard`. Usa las funciones públicas de `caja`, `mensualidades`, `matriculas`,
 * `clases` y `configuracion` (sus `index.ts`, sin Nest); nadie importa este módulo. La base y el reloj son globales.
 */
@Module({
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
