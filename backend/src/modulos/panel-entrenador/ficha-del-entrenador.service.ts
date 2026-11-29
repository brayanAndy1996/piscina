import { Inject, Injectable } from '@nestjs/common';
import { edadEnFecha, esMenorDeEdad, type FichaDelEntrenador, fichaDelEntrenadorSchema } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { leerAlumnoDelEntrenador, leerApoderado, leerFichaMedica, leerFotoComoData } from '../alumnos';
import { mesAnterior, textoDelMes } from '../mensualidades/dominio/ventana';
import { mesDeLaFecha } from './mi-horario.service';

/**
 * La ficha de un alumno del entrenador de la sesión (spec 012, criterios 14 a 17; HU-20, RN-21, DR-1): nombre, edad, nivel y foto; la ficha médica completa con el contacto de
 * emergencia; del apoderado, nombre, parentesco y teléfono; y las clases que el alumno tiene con este entrenador en el mes en curso. Una sola transacción de la academia, `REPEATABLE
 * READ` (DT-7), solo de lectura y sin bloqueos: «sus alumnos» (`leerAlumnoDelEntrenador`, DT-3), la ficha médica y el apoderado. La foto se lee del almacén **después** de cerrar la
 * transacción (DT-12): si no se puede leer queda `foto: null` y un `warn` sin la clave. La respuesta se valida con `fichaDelEntrenadorSchema`: si sobrara una clave, falla en lugar de
 * filtrarla. No audita (DR-8).
 */
@Injectable()
export class FichaDelEntrenadorService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(FichaDelEntrenadorService.name);
  }

  async leer(academiaId: string, entrenadorId: string, alumnoId: string): Promise<FichaDelEntrenador> {
    const hoy = hoyEnLima(this.reloj.ahora());
    const mes = mesDeLaFecha(hoy);
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDelEntrenador(tx, entrenadorId, alumnoId, mes);
        const fichaMedica = await leerFichaMedica(tx, alumno.id);
        const apoderado = await leerApoderado(tx, alumno.id);
        return { alumno, fichaMedica, apoderado };
      },
      { aislamiento: 'RepeatableRead' },
    );

    const { alumno, fichaMedica, apoderado } = leido;
    // La foto, fuera de toda transacción y con la academia de la sesión (DT-12).
    const foto = await leerFotoComoData(this.almacen, this.registro, academiaId, alumno.fotoClave);
    return fichaDelEntrenadorSchema.parse({
      hoy,
      mesesDeAsistencia: [textoDelMes(mes), textoDelMes(mesAnterior(mes))],
      alumno: {
        id: alumno.id,
        nombres: alumno.nombres,
        apellidos: alumno.apellidos,
        edad: edadEnFecha(alumno.fechaNacimiento, hoy),
        esMenor: esMenorDeEdad(alumno.fechaNacimiento, hoy),
        nivel: alumno.nivel,
        foto,
      },
      fichaMedica,
      apoderado:
        apoderado === null
          ? null
          : {
              nombres: apoderado.nombres,
              apellidos: apoderado.apellidos,
              parentesco: apoderado.parentesco,
              telefono: apoderado.telefono,
            },
      clases: alumno.clases.map((clase) => ({
        id: clase.id,
        nivel: clase.nivel,
        diaSemana: clase.diaSemana,
        horaInicio: clase.horaInicio,
        horaFin: clase.horaFin,
      })),
    });
  }
}
