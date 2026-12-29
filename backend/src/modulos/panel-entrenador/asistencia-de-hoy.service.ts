import { Inject, Injectable } from '@nestjs/common';
import { type AsistenciaDeHoy, asistenciaDeHoySchema, type EstadoAsistenciaDeHoy } from '@aquagestion/contratos';
import { anioYMesEnLima, fechaDeBase, horaEnLima, hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnosDelEntrenador, leerClasesDelEntrenador } from '../alumnos';
import { diaIsoEnLima } from '../asistencia/dominio/ventana';

interface FilaDeAsistencia {
  alumno_id: string;
  clase_id: string;
  estado_llegada: 'PUNTUAL' | 'TARDE';
  llegada_en: Date;
}

interface FilaDeFalta {
  alumno_id: string;
  clase_id: string;
}

const clave = (claseId: string, alumnoId: string): string => `${claseId}|${alumnoId}`;

/**
 * La asistencia de hoy de las clases del entrenador de la sesión (spec 025b, criterios 32 a 36; P16, DT-9, DT-10). Una sola transacción de la academia, `REPEATABLE READ`, solo de lectura y sin bloqueos:
 * las clases activas del entrenador cuyo día de la semana es el de hoy y «sus alumnos» de M (`leerClasesDelEntrenador` y `leerAlumnosDelEntrenador`, la misma lectura de `GET /api/mi-horario`, así que
 * la población es exactamente la suya), la asistencia `NORMAL` de cada uno en esa clase y esa fecha (o `SIN_PAGO`, 043b: quien pagó después sigue mostrando su llegada) y la falta sin cubrir de esa clase y esa fecha. Una asistencia en otra clase, en otro horario o particular
 * no cuenta (DR-3 de 012); una falta cubierta por un registro posterior sale como la asistencia. «Hoy», el día y M salen del reloj de la aplicación en America/Lima, tomado una vez; la hora de llegada
 * (`HH:MM`) también es la de Lima. La respuesta se valida con `asistenciaDeHoySchema`: sin nombres, DNI, método, motivo ni quién registró. No audita.
 */
@Injectable()
export class AsistenciaDeHoyService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string, entrenadorId: string): Promise<AsistenciaDeHoy> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const diaSemanaHoy = diaIsoEnLima(hoy);
    const mes = anioYMesEnLima(ahora);

    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const clases = (await leerClasesDelEntrenador(tx, entrenadorId)).filter(
          (clase) => clase.diaSemana === diaSemanaHoy,
        );
        const idsDeClases = new Set(clases.map((clase) => clase.id));
        const alumnos = (await leerAlumnosDelEntrenador(tx, entrenadorId, mes)).filter((alumno) =>
          idsDeClases.has(alumno.clase.id),
        );
        if (clases.length === 0 || alumnos.length === 0) {
          return { clases, alumnos, asistencias: [] as FilaDeAsistencia[], faltas: [] as FilaDeFalta[] };
        }
        const claseIds = [...idsDeClases].filter((id) => PATRON_UUID.test(id));
        const alumnoIds = [...new Set(alumnos.map((alumno) => alumno.alumnoId))];
        const asistencias = await tx.cliente.$queryRaw<FilaDeAsistencia[]>`
          SELECT alumno_id::text AS alumno_id, clase_id::text AS clase_id, estado_llegada::text AS estado_llegada, llegada_en
            FROM asistencias
           WHERE academia_id = ${tx.academiaId}::uuid AND clase_id = ANY(${claseIds}::uuid[]) AND alumno_id = ANY(${alumnoIds}::uuid[])
             AND fecha = ${hoy}::date AND tipo IN ('NORMAL'::tipo_asistencia, 'SIN_PAGO'::tipo_asistencia)
           ORDER BY llegada_en, id`;
        const faltas = await tx.cliente.$queryRaw<FilaDeFalta[]>`
          SELECT alumno_id::text AS alumno_id, clase_id::text AS clase_id
            FROM inasistencias
           WHERE academia_id = ${tx.academiaId}::uuid AND clase_id = ANY(${claseIds}::uuid[]) AND alumno_id = ANY(${alumnoIds}::uuid[])
             AND fecha = ${hoy}::date AND asistencia_id IS NULL`;
        return { clases, alumnos, asistencias, faltas };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const llegadas = new Map<string, FilaDeAsistencia>();
    for (const fila of leido.asistencias) {
      const llave = clave(fila.clase_id, fila.alumno_id);
      if (!llegadas.has(llave)) llegadas.set(llave, fila);
    }
    const faltas = new Set(leido.faltas.map((fila) => clave(fila.clase_id, fila.alumno_id)));

    return asistenciaDeHoySchema.parse({
      hoy,
      diaSemanaHoy,
      clases: leido.clases.map((clase) => ({
        claseId: clase.id,
        alumnos: leido.alumnos
          .filter((alumno) => alumno.clase.id === clase.id)
          .map((alumno) => {
            const llave = clave(clase.id, alumno.alumnoId);
            const llegada = llegadas.get(llave);
            if (llegada !== undefined) {
              return {
                alumnoId: alumno.alumnoId,
                estado: llegada.estado_llegada,
                horaLlegada: horaEnLima(fechaDeBase(llegada.llegada_en)),
              };
            }
            const estado: EstadoAsistenciaDeHoy = faltas.has(llave) ? 'FALTA' : 'SIN_REGISTRO';
            return { alumnoId: alumno.alumnoId, estado, horaLlegada: null };
          }),
      })),
    });
  }
}
