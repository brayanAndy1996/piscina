import { Controller, Get, Header, Param, Req } from '@nestjs/common';
import { type AsistenciaDelMes, type FichaDelEntrenador, mesDeAsistenciaSchema } from '@aquagestion/contratos';
import type { Request } from 'express';
import { z } from 'zod';
import { parametroCrudo } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { ConsultaDeAsistenciaService } from '../asistencia';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { exigirAlcanceDelEntrenador } from './alcance';
import { FichaDelEntrenadorService } from './ficha-del-entrenador.service';

/** El único parámetro de la asistencia: `mes`, que se valida con el valor crudo (uno repetido o con corchetes no pasa) y se informa con el campo `mes`. */
const consultaDeAsistenciaSchema = z.object({ mes: mesDeAsistenciaSchema.optional() });

/**
 * Los alumnos del entrenador (spec 012, criterios 3 a 8, 14 a 19; HU-20, RN-18, RN-21): la ficha de un alumno suyo (`GET /api/mis-alumnos/{id}`, `VER_FICHA_ALUMNO`, `SUS_ALUMNOS`) y su
 * asistencia del mes en sus clases (`GET /api/mis-alumnos/{id}/asistencias?mes=AAAA-MM`, `VER_REPORTES_ASISTENCIA`, `SUS_CLASES`). El entrenador sale de la sesión. Orden de las
 * comprobaciones (el de 002): sesión → academia activa → cambio obligatorio → permiso → alcance → `mes` (crudo; M o M−1) → alumno del entrenador (404, el mismo de la 008: no existe, es
 * de otra academia, es un cliente o no es suyo). El `{id}` no pasa por pipes: lo valida la lectura. Respuestas con `Cache-Control: no-store` (DT-14). `HEAD` responde 404
 * (`/mis-alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('mis-alumnos')
export class MisAlumnosController {
  private readonly validarConsulta = new ValidarCon(consultaDeAsistenciaSchema);

  constructor(
    private readonly fichas: FichaDelEntrenadorService,
    private readonly asistencia: ConsultaDeAsistenciaService,
  ) {}

  @Get(':id')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  ficha(@SesionActual() sesion: SesionVerificada, @Param('id') id: string): Promise<FichaDelEntrenador> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    return this.fichas.leer(sesion.usuario.academiaId, sesion.usuario.id, id);
  }

  @Get(':id/asistencias')
  @Permiso('VER_REPORTES_ASISTENCIA')
  @Header('Cache-Control', 'no-store')
  asistencias(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<AsistenciaDelMes> {
    exigirAlcanceDelEntrenador(sesion, 'VER_REPORTES_ASISTENCIA');
    const { mes } = this.validarConsulta.transform({ mes: parametroCrudo(solicitud, 'mes') });
    return this.asistencia.delMesDelEntrenador(sesion.usuario.academiaId, sesion.usuario.id, id, mes);
  }
}
