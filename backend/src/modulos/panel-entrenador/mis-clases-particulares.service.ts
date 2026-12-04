import { Inject, Injectable } from '@nestjs/common';
import {
  edadEnFecha,
  horaFinDeClaseParticular,
  type MisClasesParticulares,
  misClasesParticularesSchema,
} from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnosConAvisoMedico } from '../alumnos';

interface FilaDeMiClase {
  id: string;
  fecha: string;
  hora_inicio: string;
  duracion_minutos: number;
  estado: 'AUTORIZADA' | 'PAGADA' | 'REALIZADA';
  alumno_id: string;
  nombres: string;
  apellidos: string;
  fecha_nacimiento: string;
  nivel: 'BASICO' | 'INTERMEDIO' | 'AVANZADO';
}

/**
 * Las clases particulares del entrenador de la sesión (spec 016b, criterio 36; RN-18, RN-21, DR-10): las suyas `AUTORIZADA`, `PAGADA` o `REALIZADA` con `fecha` de hoy en adelante,
 * por fecha y hora, con la persona para reconocerla (nombres, apellidos, edad, nivel y el aviso médico como booleano, como la lista de su clase, 012). Una sola transacción de la
 * academia, `REPEATABLE READ`, de lectura y sin bloqueos; no audita. «Hoy» sale del reloj de la aplicación en America/Lima, tomado una vez antes de abrir la transacción, y se compara
 * por fecha: una clase de hoy que ya terminó sigue en la lista. El entrenador sale de la sesión, nunca de la consulta. No cambia «sus alumnos» (`leerAlumnoDelEntrenador`): una
 * persona que solo tiene particulares con él no es su alumna. La respuesta se valida con `misClasesParticularesSchema`: si sobrara una clave, falla en lugar de filtrarla. Sin precio,
 * pago, DNI, ficha ni contacto.
 */
@Injectable()
export class MisClasesParticularesService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string, entrenadorId: string): Promise<MisClasesParticulares> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const filas = await tx.cliente.$queryRaw<FilaDeMiClase[]>`
          SELECT cp.id::text AS id, to_char(cp.fecha, 'YYYY-MM-DD') AS fecha, to_char(cp.hora_inicio, 'HH24:MI') AS hora_inicio,
                 cp.duracion_minutos::int AS duracion_minutos, cp.estado::text AS estado, a.id::text AS alumno_id, a.nombres, a.apellidos,
                 to_char(a.fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento, a.nivel::text AS nivel
            FROM clases_particulares cp
            JOIN alumnos a ON a.academia_id = cp.academia_id AND a.id = cp.alumno_id
           WHERE cp.academia_id = ${tx.academiaId}::uuid AND cp.entrenador_id = ${entrenadorId}::uuid
             AND cp.estado IN ('AUTORIZADA'::estado_clase_particular, 'PAGADA'::estado_clase_particular, 'REALIZADA'::estado_clase_particular)
             AND cp.fecha >= ${hoy}::date
           ORDER BY cp.fecha, cp.hora_inicio, cp.id`;
        const conAviso = await leerAlumnosConAvisoMedico(tx, [...new Set(filas.map((fila) => fila.alumno_id))]);
        return { filas, conAviso };
      },
      { aislamiento: 'RepeatableRead' },
    );

    return misClasesParticularesSchema.parse({
      hoy,
      clasesParticulares: leido.filas.map((fila) => ({
        id: fila.id,
        fecha: fila.fecha,
        horaInicio: fila.hora_inicio,
        horaFin: horaFinDeClaseParticular(fila.hora_inicio, fila.duracion_minutos),
        estado: fila.estado,
        alumno: {
          nombres: fila.nombres,
          apellidos: fila.apellidos,
          edad: edadEnFecha(fila.fecha_nacimiento, hoy),
          nivel: fila.nivel,
          avisoMedico: leido.conAviso.has(fila.alumno_id),
        },
      })),
    });
  }
}
