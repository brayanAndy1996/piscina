import { Inject, Injectable } from '@nestjs/common';
import { edadEnFecha, type FichaDelEntrenador, fichaDelEntrenadorSchema } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import {
  leerAlumnosDelEntrenador,
  leerAlumnoVisible,
  leerDatosMedicosDelEntrenador,
  leerFotoComoData,
  leerNombreDelApoderado,
} from '../alumnos';
import { mesAnterior, textoDelMes } from '../mensualidades/dominio/ventana';
import { registrarConsultaDeFicha } from './registro-de-consulta';

/**
 * La ficha de un alumno para el entrenador (spec 012, criterios 14 a 17, con la 041a, criterios 2, 3 y 8; D-43, RN-21): de cualquier alumno visible, nombre, edad, nivel y foto; alergias,
 * enfermedades y medicamentos; del apoderado, solo el nombre; y las clases que el alumno tiene con este entrenador en el mes en curso (`[]` si no es de sus clases). Una transacción
 * `REPEATABLE READ` de solo lectura, que lee de la base solo esas columnas. Si el alumno no es de sus clases, otra transacción deja constancia de que se abrió (P-2) antes de entregar la
 * ficha: si no se puede registrar, no se entrega. Como toda escritura pedida por un usuario, empieza por `bloquearActorVigente` (antes del bloqueo consultivo del registro): si el
 * entrenador dejó de estar vigente mientras se leía, 401, sin ficha y sin registro. La foto se lee del almacén **después** (DT-12): si no se puede leer queda `foto: null` y un `warn` sin la clave. La respuesta se valida
 * con `fichaDelEntrenadorSchema`: si sobrara una clave, falla en lugar de filtrarla.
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

  async leer(sesion: SesionVerificada, alumnoId: string, ip: string | null): Promise<FichaDelEntrenador> {
    const actor = actorDeSesion(sesion);
    const { academiaId, id: entrenadorId } = actor;
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const mes = anioYMesEnLima(ahora);
    const { alumno, fichaMedica, apoderado, clases } = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const visible = await leerAlumnoVisible(tx, alumnoId);
        const delEntrenador = await leerAlumnosDelEntrenador(tx, entrenadorId, mes);
        return {
          alumno: visible,
          fichaMedica: await leerDatosMedicosDelEntrenador(tx, visible.id),
          apoderado: await leerNombreDelApoderado(tx, visible.id),
          clases: delEntrenador.filter((fila) => fila.alumnoId === visible.id).map((fila) => fila.clase),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );

    if (clases.length === 0) {
      await this.baseDatos.conAcademia(academiaId, async (tx) => {
        await bloquearActorVigente(
          tx,
          { id: actor.id, versionToken: actor.versionToken },
          { registro: this.registro, ip },
        );
        await registrarConsultaDeFicha(tx, this.reloj, { entrenadorId, alumnoId: alumno.id, ip });
      });
    }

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
        nivel: alumno.nivel,
        foto,
      },
      fichaMedica,
      apoderado,
      clases: clases.map((clase) => ({
        id: clase.id,
        nivel: clase.nivel,
        diaSemana: clase.diaSemana,
        horaInicio: clase.horaInicio,
        horaFin: clase.horaFin,
      })),
    });
  }
}
