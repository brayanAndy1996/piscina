import { Injectable } from '@nestjs/common';
import {
  NOMBRES_DE_REPORTE_DE_ASISTENCIA,
  puede,
  type NombreDeReporteDeAsistencia,
  type RespuestaOpcionesDeAsistencia,
  respuestaOpcionesDeAsistenciaSchema,
} from '@aquagestion/contratos';
import { BaseDatos } from '../../../infraestructura/prisma';
import type { SesionVerificada } from '../../autenticacion/tipos';
import type { ConsultaCruda } from '../acceso';
import { REQUISITOS_DE_REPORTE, resolverOpcionesDeAsistencia } from '../acceso-asistencia';

const colador = new Intl.Collator('es');
const porApellidosYNombres = <T extends { nombres: string; apellidos: string; id: string }>(lista: readonly T[]): T[] =>
  [...lista].sort(
    (a, b) =>
      colador.compare(a.apellidos, b.apellidos) ||
      colador.compare(a.nombres, b.nombres) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

interface FilaDePersona {
  id: string;
  nombres: string;
  apellidos: string;
}

interface FilaDeClase {
  id: string;
  nivel: 'BASICO' | 'INTERMEDIO' | 'AVANZADO';
  dia_semana: number;
  hora_inicio: string;
  hora_fin: string;
  activa: boolean;
  nombres: string;
  apellidos: string;
}

/**
 * `GET /api/reportes/opciones-asistencia` (spec 034, criterio 34): lo que cada alcance puede elegir en los filtros y los reportes que puede ver, en el orden de la tabla del
 * criterio 1. Una sola lectura `REPEATABLE READ` de la academia de la sesión, sin bloqueos ni auditoría. Para `TODO`: las clases de la academia (activas o no), sus entrenadores y
 * sus planes; para `SUS_CLASES`: solo las clases activas del entrenador, solo él y ningún plan. Nunca el DNI, ningún alumno ni nada de otra academia.
 */
@Injectable()
export class OpcionesDeAsistenciaService {
  constructor(private readonly baseDatos: BaseDatos) {}

  async leer(sesion: SesionVerificada, cruda: ConsultaCruda): Promise<RespuestaOpcionesDeAsistencia> {
    const alcance = resolverOpcionesDeAsistencia(sesion, cruda);
    const todo = alcance === 'TODO';
    const lectura = await this.baseDatos.conAcademia(
      sesion.usuario.academiaId,
      async (tx) => {
        const clases = await tx.cliente.$queryRaw<FilaDeClase[]>`
          SELECT c.id::text AS id, c.nivel::text AS nivel, c.dia_semana::int AS dia_semana, to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
                 to_char(c.hora_fin, 'HH24:MI') AS hora_fin, c.activo AS activa, u.nombres, u.apellidos
            FROM clases c
            JOIN usuarios u ON u.academia_id = c.academia_id AND u.id = c.entrenador_id
           WHERE c.academia_id = ${tx.academiaId}::uuid
             AND (${todo}::boolean OR (c.entrenador_id = ${sesion.usuario.id}::uuid AND c.activo))
           ORDER BY c.dia_semana, c.hora_inicio, c.nivel, c.id`;
        const entrenadores = todo
          ? await tx.cliente.$queryRaw<FilaDePersona[]>`
              SELECT id::text AS id, nombres, apellidos FROM usuarios
               WHERE academia_id = ${tx.academiaId}::uuid AND rol = 'ENTRENADOR'::rol_usuario`
          : await tx.cliente.$queryRaw<FilaDePersona[]>`
              SELECT id::text AS id, nombres, apellidos FROM usuarios
               WHERE academia_id = ${tx.academiaId}::uuid AND id = ${sesion.usuario.id}::uuid`;
        const planes = todo
          ? await tx.cliente.$queryRaw<{ id: string; nombre: string; activo: boolean }[]>`
              SELECT id::text AS id, nombre, activo FROM planes WHERE academia_id = ${tx.academiaId}::uuid`
          : [];
        return { clases, entrenadores, planes };
      },
      { aislamiento: 'RepeatableRead' },
    );
    const reportes = NOMBRES_DE_REPORTE_DE_ASISTENCIA.filter((nombre: NombreDeReporteDeAsistencia) => {
      const requisitos = REQUISITOS_DE_REPORTE[nombre];
      if (!todo && requisitos.soloConTodo) return false;
      return requisitos.permisoDelDato === null || puede(sesion.usuario.rol, requisitos.permisoDelDato);
    });
    return respuestaOpcionesDeAsistenciaSchema.parse({
      reportes,
      clases: lectura.clases.map((fila) => ({
        id: fila.id,
        nivel: fila.nivel,
        diaSemana: fila.dia_semana,
        horaInicio: fila.hora_inicio,
        horaFin: fila.hora_fin,
        activa: fila.activa,
        entrenador: { nombres: fila.nombres, apellidos: fila.apellidos },
      })),
      entrenadores: porApellidosYNombres(lectura.entrenadores),
      planes: [...lectura.planes].sort((a, b) => colador.compare(a.nombre, b.nombre)),
    });
  }
}
