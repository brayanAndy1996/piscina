import { Inject, Injectable } from '@nestjs/common';
import {
  type MiProgreso,
  miProgresoSchema,
  type ProgresoDelEntrenador,
  progresoDelEntrenadorSchema,
  type ProgresoDelPersonal,
  progresoDelPersonalSchema,
} from '@aquagestion/contratos';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoDeLaSesion, leerAlumnoDelEntrenador } from '../alumnos';
import { textoDelMes } from '../mensualidades/dominio/ventana';
import { alumnoNoEncontrado } from './errores';
import { leerAlumnoDelProgreso, leerEvaluacionesDelAlumno, leerRecomendacionesDelAlumno } from './lectura';
import { aEvaluacion, camposDeLaEvaluacion, camposDeLaRecomendacion, estilosDe } from './respuestas';

/**
 * Las tres lecturas del progreso (spec 013, criterios 12, 21 y 24; HU-21, D-08, D-13, D-14, DT-12, DT-14): la del entrenador sobre un alumno suyo, la del alumno sobre sí
 * mismo y la de recepción. Cada una es una sola transacción de la academia de la sesión en `REPEATABLE READ`, solo de lectura y sin bloqueos, y no audita. «Ahora» y el mes
 * en curso (M) salen del reloj de la aplicación antes de abrir la transacción. Cada respuesta pasa por su esquema estricto con `parse`: una clave de más falla en lugar de
 * filtrarse (RNF-05, Ley 29733). `nivelesPorEstilo` calcula `estilos` en las tres (criterio 13).
 */
@Injectable()
export class ProgresoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** `GET /api/mis-alumnos/{id}/evaluaciones` (criterio 12): el alumno sale de `leerAlumnoDelEntrenador` (404 si no es suyo), en la misma transacción que la lectura. */
  async delEntrenador(
    academiaId: string,
    entrenadorId: string,
    alumnoIdPedido: string,
  ): Promise<ProgresoDelEntrenador> {
    const mesEnCurso = anioYMesEnLima(this.reloj.ahora());
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDelEntrenador(tx, entrenadorId, alumnoIdPedido, mesEnCurso);
        const evaluaciones = await leerEvaluacionesDelAlumno(tx, alumno.id);
        const recomendaciones = await leerRecomendacionesDelAlumno(tx, alumno.id, 1);
        return { alumno, evaluaciones, recomendacion: recomendaciones[0] ?? null };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const { alumno, evaluaciones, recomendacion } = leido;
    const esMia = (id: string): boolean => id.toLowerCase() === entrenadorId.toLowerCase();
    const propia = evaluaciones.find(
      (fila) => esMia(fila.entrenadorId) && fila.anio === mesEnCurso.anio && fila.mes === mesEnCurso.mes,
    );
    return progresoDelEntrenadorSchema.parse({
      mesEnCurso: textoDelMes(mesEnCurso),
      alumno: { id: alumno.id, nombres: alumno.nombres, apellidos: alumno.apellidos, nivel: alumno.nivel },
      estilos: estilosDe(evaluaciones),
      miEvaluacionDelMes: propia === undefined ? null : aEvaluacion(propia),
      evaluaciones: evaluaciones.map((fila) => ({
        ...aEvaluacion(fila),
        entrenador: { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos },
        esMia: esMia(fila.entrenadorId),
      })),
      recomendacion:
        recomendacion === null
          ? null
          : { ...camposDeLaRecomendacion(recomendacion), esMia: esMia(recomendacion.entrenadorId) },
    });
  }

  /**
   * `GET /api/mi-panel/progreso` (criterio 21): el alumno sale solo de la sesión (`leerAlumnoDeLaSesion`, 404 sin alumno). Un `INACTIVO` ve su progreso. Sin ningún id, sin
   * recomendaciones (DR-8) y sin `actualizadaEn`.
   */
  async delAlumno(academiaId: string, usuarioId: string): Promise<MiProgreso> {
    const mesEnCurso = textoDelMes(anioYMesEnLima(this.reloj.ahora()));
    const { alumno, evaluaciones } = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const delAlumno = await leerAlumnoDeLaSesion(tx, usuarioId);
        return { alumno: delAlumno, evaluaciones: await leerEvaluacionesDelAlumno(tx, delAlumno.id) };
      },
      { aislamiento: 'RepeatableRead' },
    );
    return miProgresoSchema.parse({
      mesEnCurso,
      nivel: alumno.nivel,
      estilos: estilosDe(evaluaciones),
      evaluaciones: evaluaciones.map((fila) => ({
        mes: textoDelMes(fila),
        entrenador: { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos },
        ...camposDeLaEvaluacion(fila),
      })),
    });
  }

  /** `GET /api/alumnos/{id}/progreso` (criterio 24): el alumno de la academia que no es un `CLIENTE` (404 si no), con todas sus recomendaciones y quién las resolvió. Solo lectura. */
  async delPersonal(academiaId: string, alumnoIdPedido: string): Promise<ProgresoDelPersonal> {
    const mesEnCurso = textoDelMes(anioYMesEnLima(this.reloj.ahora()));
    if (!PATRON_UUID.test(alumnoIdPedido)) throw alumnoNoEncontrado();
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDelProgreso(tx, alumnoIdPedido);
        if (alumno === null) throw alumnoNoEncontrado();
        return {
          alumno,
          evaluaciones: await leerEvaluacionesDelAlumno(tx, alumno.id),
          recomendaciones: await leerRecomendacionesDelAlumno(tx, alumno.id),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const { alumno, evaluaciones, recomendaciones } = leido;
    return progresoDelPersonalSchema.parse({
      mesEnCurso,
      alumno,
      estilos: estilosDe(evaluaciones),
      evaluaciones: evaluaciones.map((fila) => ({
        ...aEvaluacion(fila),
        entrenador: { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos },
      })),
      recomendaciones: recomendaciones.map((fila) => ({
        id: fila.id,
        ...camposDeLaRecomendacion(fila),
        entrenador: { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos },
        resueltaPor:
          fila.resueltaPorNombres === null || fila.resueltaPorApellidos === null
            ? null
            : { nombres: fila.resueltaPorNombres, apellidos: fila.resueltaPorApellidos },
      })),
    });
  }
}
