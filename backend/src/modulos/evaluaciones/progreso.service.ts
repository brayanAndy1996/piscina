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
import { leerAlumnoDeLaSesion, leerAlumnoVisible } from '../alumnos';
import { textoDelMes } from '../mensualidades/dominio/ventana';
import { alumnoNoEncontrado } from './errores';
import { leerAlumnoDelProgreso, leerEvaluacionesDelAlumno, leerRecomendacionesDelAlumno } from './lectura';
import { leerUltimaPropuestaDelMes } from './propuestas';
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

  /**
   * `GET /api/mis-alumnos/{id}/evaluaciones` (criterio 12; 041a, criterio 27): de cualquier alumno visible, lo confirmado de todos y lo suyo en cualquier estado, con el motivo si se rechazó.
   * De otro entrenador solo se sabe que hay un cambio de nivel pendiente y a qué nivel, y nunca quién resolvió. `evaluaciones` y `estilos` salen solo de `evaluaciones` (lo confirmado).
   */
  async delEntrenador(
    academiaId: string,
    entrenadorId: string,
    alumnoIdPedido: string,
  ): Promise<ProgresoDelEntrenador> {
    const mesEnCurso = anioYMesEnLima(this.reloj.ahora());
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoVisible(tx, alumnoIdPedido);
        return {
          alumno,
          evaluaciones: await leerEvaluacionesDelAlumno(tx, alumno.id),
          ultima: await leerUltimaPropuestaDelMes(tx, { alumnoId: alumno.id, entrenadorId, ...mesEnCurso }),
          recomendaciones: await leerRecomendacionesDelAlumno(tx, alumno.id),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const { alumno, evaluaciones, ultima, recomendaciones } = leido;
    const esMia = (id: string): boolean => id.toLowerCase() === entrenadorId.toLowerCase();
    const textoMes = textoDelMes(mesEnCurso);
    // Sin ninguna versión (una evaluación de ejemplo anterior a la 041a, sin propuesta), la confirmada de M es la suya.
    const confirmada = evaluaciones.find(
      (fila) => esMia(fila.entrenadorId) && fila.anio === mesEnCurso.anio && fila.mes === mesEnCurso.mes,
    );
    const miEvaluacionDelMes =
      ultima !== null
        ? {
            mes: textoMes,
            ...camposDeLaEvaluacion(ultima),
            actualizadaEn: ultima.creadaEn.toISOString(),
            estado: ultima.estado,
            motivoRechazo: ultima.motivoRechazo,
          }
        : confirmada === undefined
          ? null
          : { ...aEvaluacion(confirmada), estado: 'CONFIRMADA', motivoRechazo: null };
    // La suya: la pendiente si la tiene (siempre es la más nueva) y, si no, la última.
    const propias = recomendaciones.filter((fila) => esMia(fila.entrenadorId));
    const recomendacion = propias.find((fila) => fila.estado === 'PENDIENTE') ?? propias[0];
    const deOtro = recomendaciones.find((fila) => !esMia(fila.entrenadorId) && fila.estado === 'PENDIENTE');
    return progresoDelEntrenadorSchema.parse({
      mesEnCurso: textoMes,
      alumno: { id: alumno.id, nombres: alumno.nombres, apellidos: alumno.apellidos, nivel: alumno.nivel },
      estilos: estilosDe(evaluaciones),
      miEvaluacionDelMes,
      evaluaciones: evaluaciones.map((fila) => ({
        ...aEvaluacion(fila),
        entrenador: { nombres: fila.entrenadorNombres, apellidos: fila.entrenadorApellidos },
        esMia: esMia(fila.entrenadorId),
      })),
      recomendacion: recomendacion === undefined ? null : { ...camposDeLaRecomendacion(recomendacion), esMia: true },
      pendienteDeOtro: deOtro === undefined ? null : { nivelPropuesto: deOtro.nivelPropuesto },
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
