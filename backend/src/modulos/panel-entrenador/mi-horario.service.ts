import { Inject, Injectable } from '@nestjs/common';
import { type AlumnoDeMiClase, edadEnFecha, type MiHorario, miHorarioSchema } from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { diaIsoEnLima } from '../asistencia/dominio/ventana';
import {
  leerAlumnosConAvisoMedico,
  leerAlumnosDelEntrenador,
  leerClasesDelEntrenador,
  type MesDelEntrenador,
} from '../alumnos';

/** El mes de Lima de una fecha `AAAA-MM-DD`. */
export function mesDeLaFecha(hoy: string): MesDelEntrenador {
  const [anio = 0, mes = 0] = hoy.split('-').map(Number);
  return { anio, mes };
}

/**
 * El horario del entrenador de la sesión (spec 012, criterios 10 a 12; HU-18): sus clases activas con los alumnos que tienen pagado el mes en curso en ellas. Una sola transacción de la
 * academia, `REPEATABLE READ` (DT-7), solo de lectura y sin bloqueos: las clases, «sus alumnos» (`leerAlumnosDelEntrenador`, DT-3) y el aviso médico de cada uno, que sale de la
 * base solo como un booleano (DT-11). «Hoy», el día de la semana y el mes salen del reloj de la aplicación en America/Lima, tomado una vez antes de abrir la transacción. La
 * respuesta se valida con `miHorarioSchema`: si sobrara una clave, falla en lugar de filtrarla. No audita.
 */
@Injectable()
export class MiHorarioService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string, entrenadorId: string): Promise<MiHorario> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const mes = mesDeLaFecha(hoy);
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const clases = await leerClasesDelEntrenador(tx, entrenadorId);
        const alumnos = await leerAlumnosDelEntrenador(tx, entrenadorId, mes);
        const conAviso = await leerAlumnosConAvisoMedico(tx, [...new Set(alumnos.map((alumno) => alumno.alumnoId))]);
        return { clases, alumnos, conAviso };
      },
      { aislamiento: 'RepeatableRead' },
    );

    return miHorarioSchema.parse({
      hoy,
      diaSemanaHoy: diaIsoEnLima(hoy),
      mes: hoy.slice(0, 7),
      clases: leido.clases.map((clase) => {
        const alumnos: AlumnoDeMiClase[] = leido.alumnos
          .filter((alumno) => alumno.clase.id === clase.id)
          .map((alumno) => ({
            id: alumno.alumnoId,
            nombres: alumno.nombres,
            apellidos: alumno.apellidos,
            edad: edadEnFecha(alumno.fechaNacimiento, hoy),
            nivel: alumno.nivel,
            avisoMedico: leido.conAviso.has(alumno.alumnoId),
          }));
        return {
          id: clase.id,
          nivel: clase.nivel,
          diaSemana: clase.diaSemana,
          horaInicio: clase.horaInicio,
          horaFin: clase.horaFin,
          inscritos: alumnos.length,
          alumnos,
        };
      }),
    });
  }
}
