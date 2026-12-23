import { Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  type AsistenciaDelMes,
  buscarMisAlumnosSchema,
  type FichaDelEntrenador,
  mesDeAsistenciaSchema,
  type ResultadoDeMisAlumnos,
} from '@aquagestion/contratos';
import type { Request } from 'express';
import { z } from 'zod';
import { parametroCrudo } from '../../comun/http/parametro-crudo';
import { ValidarCon } from '../../comun/validacion';
import { BusquedaDelEntrenadorService } from '../alumnos';
import { ConsultaDeAsistenciaService } from '../asistencia';
import { Permiso } from '../autenticacion/permiso.decorator';
import type { SesionVerificada } from '../autenticacion/tipos';
import { SesionActual } from '../autenticacion/usuario-actual.decorator';
import { exigirAlcanceDelEntrenador } from './alcance';
import { FichaDelEntrenadorService } from './ficha-del-entrenador.service';

/** El único parámetro de la asistencia: `mes`, que se valida con el valor crudo (uno repetido o con corchetes no pasa) y se informa con el campo `mes`. */
const consultaDeAsistenciaSchema = z.object({ mes: mesDeAsistenciaSchema.optional() });

/**
 * Los alumnos que puede atender el entrenador (spec 012, criterios 3 a 8, 14 a 19, con la 041a, criterios 2 a 8): el buscador (`POST /api/mis-alumnos/buscar`) y la ficha limitada de
 * cualquier alumno visible (`GET /api/mis-alumnos/{id}`), de `VER_FICHA_ALUMNO` con `DATOS_LIMITADOS`; y la asistencia del mes en sus clases (`GET …/asistencias?mes=AAAA-MM`,
 * `VER_REPORTES_ASISTENCIA`, `SUS_CLASES`), que sigue siendo solo de sus alumnos. El entrenador sale de la sesión. Orden de las comprobaciones (el de 002): sesión → academia activa →
 * cambio obligatorio → permiso → alcance → cuerpo y parámetros → recurso (404, el de la 008). El `{id}` no pasa por pipes: lo valida la lectura. Respuestas con `Cache-Control: no-store`
 * (DT-14). `HEAD` responde 404 (`/mis-alumnos` está en `PREFIJOS_SIN_HEAD`).
 */
@Controller('mis-alumnos')
export class MisAlumnosController {
  private readonly validarConsulta = new ValidarCon(consultaDeAsistenciaSchema);
  private readonly validarBusqueda = new ValidarCon(buscarMisAlumnosSchema);

  constructor(
    private readonly fichas: FichaDelEntrenadorService,
    private readonly asistencia: ConsultaDeAsistenciaService,
    private readonly busqueda: BusquedaDelEntrenadorService,
  ) {}

  /** `POST /api/mis-alumnos/buscar` (041a, criterios 6 y 7): por nombre, con el texto en el cuerpo. No escribe nada. */
  @Post('buscar')
  @HttpCode(200)
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  buscar(@SesionActual() sesion: SesionVerificada, @Body() cuerpo: unknown): Promise<ResultadoDeMisAlumnos> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    const { texto } = this.validarBusqueda.transform(cuerpo);
    return this.busqueda.buscar(sesion.usuario.academiaId, sesion.usuario.id, texto);
  }

  @Get(':id')
  @Permiso('VER_FICHA_ALUMNO')
  @Header('Cache-Control', 'no-store')
  ficha(
    @SesionActual() sesion: SesionVerificada,
    @Param('id') id: string,
    @Req() solicitud: Request,
  ): Promise<FichaDelEntrenador> {
    exigirAlcanceDelEntrenador(sesion, 'VER_FICHA_ALUMNO');
    return this.fichas.leer(sesion.usuario.academiaId, sesion.usuario.id, id, solicitud.ip ?? null);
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
