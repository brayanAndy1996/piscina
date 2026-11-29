import { Inject, Injectable } from '@nestjs/common';
import type { GuardarEvaluacion, RespuestaEvaluacion } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoDelEntrenador } from '../alumnos';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { textoDelMes } from '../mensualidades/dominio/ventana';
import { mesCambio } from './errores';
import { leerEvaluacionDelEntrenador } from './lectura';
import { aEvaluacion } from './respuestas';

/**
 * Registrar o corregir la evaluación propia del mes en curso (spec 013, criterios 7, 8, 10 y 11; HU-21, RN-18, DR-3, DR-4, DT-3 a DT-6). Una sola transacción de la academia
 * de la sesión, en `READ COMMITTED`, con el orden de bloqueos de DT-6: `bloquearActorVigente` (primera sentencia) → la fila del alumno con `FOR SHARE` → «ahora» y M →
 * `leerAlumnoDelEntrenador` (404 si no es suyo, en la misma transacción que la escritura) → `MES_CAMBIO` si el mes del cuerpo no es M → la escritura. `FOR SHARE` y no `FOR UPDATE`:
 * dos `PUT` del mismo entrenador y la marcación de asistencia no se esperan entre sí, pero sí esperan al cambio de horario, a la aprobación de un cambio de nivel y al cierre de
 * mes, que empiezan por el alumno con `FOR UPDATE` (así nadie forma un ciclo).
 *
 * La fila es siempre (alumno de la dirección, M, entrenador de la sesión): no hay id de evaluación, y el entrenador, el año y el alumno no se aceptan del cuerpo (DT-3). La
 * escritura es un `INSERT … ON CONFLICT … DO UPDATE … WHERE … IS DISTINCT FROM …` (DT-5): una sola sentencia sin carrera entre dos `PUT`, que reemplaza los nueve campos y no
 * toca `actualizado_en` si el contenido es el mismo (un doble clic no escribe). No audita (DR-10) ni cambia el nivel, matrículas, asistencias o pagos.
 */
@Injectable()
export class EvaluacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(EvaluacionService.name);
  }

  async guardar(
    sesion: SesionVerificada,
    alumnoIdPedido: string,
    datos: GuardarEvaluacion,
    ip: string | null,
  ): Promise<RespuestaEvaluacion> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      // 1. El actor sigue vigente: su 401 gana a cualquier 404 o 409.
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      // 2. La fila del alumno con `FOR SHARE` (un id que no es UUID no se consulta: `leerAlumnoDelEntrenador` responde el mismo 404).
      if (PATRON_UUID.test(alumnoIdPedido)) {
        await tx.cliente.$queryRaw`
          SELECT 1 AS uno FROM alumnos
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoIdPedido}::uuid
             FOR SHARE`;
      }
      // 3. «Ahora» y M, después de los bloqueos.
      const ahora = this.reloj.ahora();
      const mesEnCurso = anioYMesEnLima(ahora);
      // 4. «Sus alumnos»: 404 si no es suyo (la misma función y la misma transacción que la escritura).
      const alumno = await leerAlumnoDelEntrenador(tx, actor.id, alumnoIdPedido, mesEnCurso);
      // 5. Solo el mes en curso (DT-4).
      const textoMes = textoDelMes(mesEnCurso);
      if (datos.mes !== textoMes) throw mesCambio(textoMes);
      // 6. La escritura: crea la fila de (alumno, M, entrenador) o reemplaza sus nueve campos; el mismo contenido no escribe.
      await tx.cliente.$executeRaw`
        INSERT INTO evaluaciones (academia_id, alumno_id, entrenador_id, anio, mes, nivel_crol, nivel_espalda, nivel_pecho, nivel_mariposa,
                                  resistencia, respiracion, tiempo_25m_cs, tiempo_50m_cs, observaciones, creado_en, actualizado_en)
        VALUES (${tx.academiaId}::uuid, ${alumno.id}::uuid, ${actor.id}::uuid, ${mesEnCurso.anio}::smallint, ${mesEnCurso.mes}::smallint,
                ${datos.crol}::nivel_natacion, ${datos.espalda}::nivel_natacion, ${datos.pecho}::nivel_natacion, ${datos.mariposa}::nivel_natacion,
                ${datos.resistencia}::nivel_natacion, ${datos.respiracion}::nivel_natacion, ${datos.tiempo25m}::int, ${datos.tiempo50m}::int,
                ${datos.observaciones}::text, ${ahora}::timestamptz, ${ahora}::timestamptz)
        ON CONFLICT ON CONSTRAINT evaluaciones_alumno_mes_entrenador_key DO UPDATE SET
          nivel_crol = EXCLUDED.nivel_crol, nivel_espalda = EXCLUDED.nivel_espalda, nivel_pecho = EXCLUDED.nivel_pecho,
          nivel_mariposa = EXCLUDED.nivel_mariposa, resistencia = EXCLUDED.resistencia, respiracion = EXCLUDED.respiracion,
          tiempo_25m_cs = EXCLUDED.tiempo_25m_cs, tiempo_50m_cs = EXCLUDED.tiempo_50m_cs, observaciones = EXCLUDED.observaciones,
          actualizado_en = EXCLUDED.actualizado_en
        WHERE (evaluaciones.nivel_crol, evaluaciones.nivel_espalda, evaluaciones.nivel_pecho, evaluaciones.nivel_mariposa,
               evaluaciones.resistencia, evaluaciones.respiracion, evaluaciones.tiempo_25m_cs, evaluaciones.tiempo_50m_cs,
               evaluaciones.observaciones)
          IS DISTINCT FROM
              (EXCLUDED.nivel_crol, EXCLUDED.nivel_espalda, EXCLUDED.nivel_pecho, EXCLUDED.nivel_mariposa,
               EXCLUDED.resistencia, EXCLUDED.respiracion, EXCLUDED.tiempo_25m_cs, EXCLUDED.tiempo_50m_cs,
               EXCLUDED.observaciones)`;
      // 7. La fila tal como quedó (la nueva, la corregida o la que ya tenía ese mismo contenido).
      const guardada = await leerEvaluacionDelEntrenador(tx, alumno.id, actor.id, mesEnCurso);
      if (guardada === null) throw new Error('La evaluación guardada no se encuentra en su propia transacción.');
      return { evaluacion: aEvaluacion(guardada) };
    });
  }
}
