import { Inject, Injectable } from '@nestjs/common';
import {
  edadEnFecha,
  esMenorDeEdad,
  type EstadoConCarnet,
  type FichaDelPersonal,
  fichaDelPersonalSchema,
  type GradoColegio,
  type NivelNatacion,
} from '@aquagestion/contratos';
import { hoyEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { alumnoNoEncontrado } from './errores';
import { leerApoderado, leerFichaMedica } from './ficha';

interface FilaDelAlumnoDeLaFicha {
  id: string;
  dni: string;
  nombres: string;
  apellidos: string;
  fecha_nacimiento: string;
  telefono: string;
  correo: string | null;
  direccion: string | null;
  grado_colegio: GradoColegio | null;
  nivel: NivelNatacion;
  estado: EstadoConCarnet;
}

/**
 * La ficha completa del alumno para recepción (spec 012, criterio 21; RN-21, DR-6, DT-10): los datos personales, la ficha médica y el apoderado, en solo lectura. Una sola
 * transacción de la academia de la sesión, `REPEATABLE READ`, sin bloqueos, sin escribir y sin auditar. Todo lo que no se puede mostrar (un id que no es UUID, que no existe, de otra
 * academia o de un `CLIENTE`, RN-05) es el mismo 404 de la 008. Se valida con `fichaDelPersonalSchema`: si sobrara una clave, falla en lugar de filtrarla. Sin consentimientos,
 * QR, foto, seguimiento, pagos ni montos.
 */
@Injectable()
export class FichaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(academiaId: string, alumnoId: string): Promise<FichaDelPersonal> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    const hoy = hoyEnLima(this.reloj.ahora());
    const leido = await this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const filas = await tx.cliente.$queryRaw<FilaDelAlumnoDeLaFicha[]>`
          SELECT id::text AS id, dni, nombres, apellidos, to_char(fecha_nacimiento, 'YYYY-MM-DD') AS fecha_nacimiento,
                 telefono, correo, direccion, grado_colegio::text AS grado_colegio, nivel::text AS nivel, estado::text AS estado
            FROM alumnos
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'`;
        const alumno = filas[0];
        if (alumno === undefined) throw alumnoNoEncontrado();
        return {
          alumno,
          fichaMedica: await leerFichaMedica(tx, alumno.id),
          apoderado: await leerApoderado(tx, alumno.id),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );
    const { alumno, fichaMedica, apoderado } = leido;
    return fichaDelPersonalSchema.parse({
      alumno: {
        id: alumno.id,
        dni: alumno.dni,
        nombres: alumno.nombres,
        apellidos: alumno.apellidos,
        fechaNacimiento: alumno.fecha_nacimiento,
        edad: edadEnFecha(alumno.fecha_nacimiento, hoy),
        esMenor: esMenorDeEdad(alumno.fecha_nacimiento, hoy),
        telefono: alumno.telefono,
        correo: alumno.correo,
        direccion: alumno.direccion,
        gradoColegio: alumno.grado_colegio,
        nivel: alumno.nivel,
        estado: alumno.estado,
      },
      fichaMedica,
      apoderado:
        apoderado === null
          ? null
          : {
              nombres: apoderado.nombres,
              apellidos: apoderado.apellidos,
              dni: apoderado.dni,
              parentesco: apoderado.parentesco,
              telefono: apoderado.telefono,
              correo: apoderado.correo,
            },
    });
  }
}
