import { Module } from '@nestjs/common';
import { CambioDeNivelDirectoController } from './cambio-de-nivel-directo.controller';
import { CambioDeNivelDirectoService } from './cambio-de-nivel-directo.service';
import { CambioDeNivelService } from './cambio-de-nivel.service';
import { CambiosDeNivelController } from './cambios-de-nivel.controller';
import { EvaluacionService } from './evaluacion.service';
import { EvaluacionesDelEntrenadorController } from './evaluaciones-del-entrenador.controller';
import { MiProgresoController } from './mi-progreso.controller';
import { ProgresoDelAlumnoController } from './progreso-del-alumno.controller';
import { ProgresoService } from './progreso.service';
import { RecomendacionService } from './recomendacion.service';

/**
 * Evaluaciones, nivel por estilo y cambio de nivel (spec 013; HU-21, RN-18, D-07, D-12): lo que el entrenador registra de sus alumnos (la evaluación del mes y la
 * recomendación de cambio de nivel), lo que recepción resuelve (la bandeja, la aprobación y el rechazo, y el cambio de nivel directo del lote 029) y lo que ven el alumno, su apoderado y recepción (el progreso). Tiene
 * sus propios controladores en los prefijos `mis-alumnos`, `alumnos`, `mi-panel` y `cambios-de-nivel` (DT-1). Importa de `alumnos` («sus alumnos» y el alumno de la sesión),
 * `autenticacion` (el actor vigente y el alcance), `auditoria` y `comun` sus funciones públicas; nadie importa este módulo (solo `AppModule`). El reloj y la base son globales.
 */
@Module({
  controllers: [
    EvaluacionesDelEntrenadorController,
    CambiosDeNivelController,
    CambioDeNivelDirectoController,
    ProgresoDelAlumnoController,
    MiProgresoController,
  ],
  providers: [
    EvaluacionService,
    RecomendacionService,
    CambioDeNivelService,
    CambioDeNivelDirectoService,
    ProgresoService,
  ],
})
export class EvaluacionesModule {}
