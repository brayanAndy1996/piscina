import { Inject, Injectable } from '@nestjs/common';
import {
  type AsistenciasSinPago,
  asistenciasSinPagoSchema,
  type AvisoDeAsistenciasSinPago,
  avisoDeAsistenciasSinPagoSchema,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { anioYMesEnLima } from '../../comun/fechas';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { alumnoNoEncontrado } from '../alumnos/errores';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';

/** Como mucho estos alumnos en la lista de pendientes; `hayMas` avisa si había más. */
export const MAXIMO_DE_ALUMNOS_SIN_PAGO = 200;

interface FilaDePendiente {
  alumno_id: string;
  nombres: string;
  apellidos: string;
  nivel: string;
  asistencia_id: string;
  fecha: string;
  hora_inicio: string;
  tope: number | null;
  usadas: number | null;
}

/**
 * Los pendientes de avisar a los padres (spec 043b, criterios 31 y 32; D-43 punto 19, D-08 y D-37): cada asistencia sin pago deja uno hasta que se avisa o se descuenta de un mes pagado. No envía ningún
 * mensaje. La lista no lleva DNI ni teléfonos.
 */
@Injectable()
export class SinPagoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(SinPagoService.name);
  }

  /**
   * Del alumno con el pendiente más antiguo al más nuevo, con su permiso del mes en curso si todavía vale (sin retirar y con el mes sin pagar). Una sola lectura, sin bloqueos.
   * Cada tabla se lee una vez, por la lista de ids de la anterior y en su propio paso (`MATERIALIZED`): con una academia que las estadísticas todavía no conocen, PostgreSQL cruzaba todas las filas entre sí (30 s o más con
   * 1 200 pendientes).
   */
  async pendientes(academiaId: string): Promise<AsistenciasSinPago> {
    const mes = anioYMesEnLima(this.reloj.ahora());
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) => tx.cliente.$queryRaw<FilaDePendiente[]>`
        WITH pendientes AS MATERIALIZED (
          SELECT a.alumno_id, a.id AS asistencia_id, a.fecha, a.hora_inicio, a.llegada_en, min(a.llegada_en) OVER (PARTITION BY a.alumno_id) AS desde
            FROM asistencias a
           WHERE a.academia_id = ${tx.academiaId}::uuid
             AND a.id = ANY (ARRAY(SELECT s.asistencia_id FROM asistencias_sin_pago s
                                    WHERE s.academia_id = ${tx.academiaId}::uuid AND s.avisado_en IS NULL AND s.descontada_en IS NULL))
        ), primeros AS MATERIALIZED (
          SELECT o.* FROM (SELECT p.*, dense_rank() OVER (ORDER BY p.desde, p.alumno_id) AS puesto FROM pendientes p) AS o
           WHERE o.puesto <= ${MAXIMO_DE_ALUMNOS_SIN_PAGO + 1}::int
        ), permisos AS MATERIALIZED (
          SELECT pe.alumno_id, pe.tope, pe.usadas
            FROM permisos_sin_pago pe
           WHERE pe.academia_id = ${tx.academiaId}::uuid AND pe.anio = ${mes.anio}::smallint AND pe.mes = ${mes.mes}::smallint AND pe.retirado_en IS NULL
             AND pe.alumno_id = ANY (ARRAY(SELECT f.alumno_id FROM primeros f))
             AND NOT EXISTS (SELECT 1 FROM matriculas m
                              WHERE m.academia_id = pe.academia_id AND m.alumno_id = pe.alumno_id AND m.anio = pe.anio AND m.mes = pe.mes
                                AND m.estado IN ('VIGENTE'::estado_matricula, 'FINALIZADA'::estado_matricula))
        ), personas AS MATERIALIZED (
          SELECT al.id, al.nombres, al.apellidos, al.nivel, pe.tope, pe.usadas
            FROM alumnos al
            LEFT JOIN permisos pe ON pe.alumno_id = al.id
           WHERE al.academia_id = ${tx.academiaId}::uuid AND al.id = ANY (ARRAY(SELECT f.alumno_id FROM primeros f))
        )
        SELECT f.alumno_id::text AS alumno_id, al.nombres, al.apellidos, al.nivel::text AS nivel, f.asistencia_id::text AS asistencia_id,
               to_char(f.fecha, 'YYYY-MM-DD') AS fecha, to_char(f.hora_inicio, 'HH24:MI') AS hora_inicio, al.tope::int AS tope, al.usadas::int AS usadas
          FROM primeros f
          JOIN personas al ON al.id = f.alumno_id
         ORDER BY f.puesto, f.fecha, f.llegada_en, f.asistencia_id`,
    );
    const porAlumno = new Map<string, AsistenciasSinPago['alumnos'][number]>();
    for (const fila of filas) {
      let alumno = porAlumno.get(fila.alumno_id);
      if (!alumno) {
        alumno = {
          alumnoId: fila.alumno_id,
          nombres: fila.nombres,
          apellidos: fila.apellidos,
          nivel: fila.nivel as AsistenciasSinPago['alumnos'][number]['nivel'],
          asistencias: [],
          permiso: fila.tope === null || fila.usadas === null ? null : { tope: fila.tope, usadas: fila.usadas },
        };
        porAlumno.set(fila.alumno_id, alumno);
      }
      alumno.asistencias.push({ id: fila.asistencia_id, fecha: fila.fecha, horaInicio: fila.hora_inicio });
    }
    const alumnos = [...porAlumno.values()];
    return asistenciasSinPagoSchema.parse({
      alumnos: alumnos.slice(0, MAXIMO_DE_ALUMNOS_SIN_PAGO),
      hayMas: alumnos.length > MAXIMO_DE_ALUMNOS_SIN_PAGO,
    });
  }

  /**
   * «Ya avisé» (criterio 32): marca exactamente las asistencias pedidas que aún no lo estaban, con quién y cuándo, y audita una vez. Cualquier id que no sea una asistencia sin pago de ese alumno es el
   * mismo 404 y no marca ninguna. El alumno se toma con `FOR SHARE` (el pago lo toma con `FOR UPDATE`: no se cruzan) y sus filas con `FOR UPDATE`, así dos avisos iguales marcan una sola vez.
   */
  async avisar(
    sesion: SesionVerificada,
    alumnoId: string,
    asistenciaIds: readonly string[],
    ip: string | null,
  ): Promise<AvisoDeAsistenciasSinPago> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    const { usuario } = sesion;
    const ids = [...new Set(asistenciaIds.map((id) => id.toLowerCase()))].sort();
    return this.baseDatos.conAcademia(usuario.academiaId, async (tx) => {
      await bloquearActorVigente(tx, actorDeSesion(sesion), { registro: this.registro, ip });
      const alumnos = await tx.cliente.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'::estado_alumno
           FOR SHARE`;
      const alumno = alumnos[0];
      if (!alumno) throw alumnoNoEncontrado();
      const filas = await tx.cliente.$queryRaw<{ id: string; avisada: boolean }[]>`
        SELECT asistencia_id::text AS id, (avisado_en IS NOT NULL) AS avisada FROM asistencias_sin_pago
         WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumno.id}::uuid AND asistencia_id = ANY(${ids}::uuid[])
         ORDER BY asistencia_id
           FOR UPDATE`;
      if (filas.length !== ids.length) throw alumnoNoEncontrado();
      const porAvisar = filas.filter((fila) => !fila.avisada).map((fila) => fila.id);
      if (porAvisar.length > 0) {
        const ahora = this.reloj.ahora();
        await tx.cliente.$executeRaw`
          UPDATE asistencias_sin_pago SET avisado_por = ${usuario.id}::uuid, avisado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND asistencia_id = ANY(${porAvisar}::uuid[]) AND avisado_en IS NULL`;
        await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
          actorTipo: 'USUARIO',
          actorId: usuario.id,
          accion: 'ASISTENCIAS_SIN_PAGO_AVISADAS',
          entidad: 'alumno',
          entidadId: alumno.id,
          datosDespues: { asistenciaIds: porAvisar },
          ip,
        });
      }
      return avisoDeAsistenciasSinPagoSchema.parse({ avisadas: porAvisar.length });
    });
  }
}
