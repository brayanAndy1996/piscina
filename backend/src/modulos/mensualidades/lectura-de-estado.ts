import type { ClaseDeMensualidad, FilaDelListadoMensualidades } from '@aquagestion/contratos';
import { sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { claseVigenteElDiaSql } from '../clases/vigencia';
import { mesDeIndice } from './dominio/meses';
import type { MensualidadDeUnMes as MensualidadDeUnMesDe } from './dominio/mensualidad-elegida';
import { type MesDeCalendario, textoDelMes } from './dominio/ventana';

/**
 * La lectura de las mensualidades que decide el estado de un alumno (spec 010b, criterios 24 y 25; DT-4 de 011). La usan el listado de recepción y el panel del
 * alumno (011): con una sola lectura, el estado que ve recepción y el que ve el alumno no pueden separarse (criterio 10 de 011).
 */

export interface FilaDeMatricula {
  alumno_id: string;
  nombres: string;
  apellidos: string;
  nivel: FilaDelListadoMensualidades['nivel'];
  anio: number;
  mes: number;
  pagada: boolean;
  plan_id: string;
  plan_nombre: string;
  clases_usadas: number;
  clases_totales: number;
  /** `fecha_inicio` y `fecha_fin` de la matrícula, `AAAA-MM-DD` (el panel las muestra como `desde` y `hasta`). */
  desde: string;
  hasta: string;
  clases: ClaseDeMensualidad[];
}

/** Lo que se guarda de la mensualidad de un alumno en un mes: la pagada o, si no hay, la que está en verificación. */
export type MensualidadDeUnMes = MensualidadDeUnMesDe<FilaDeMatricula>;

/** `AAAA-MM` de un mes de calendario: la clave de `agruparPorMes`. */
export const claveDelMes = (mes: MesDeCalendario): string => textoDelMes(mes);

/** El número de mes desde el año 0 (`anio * 12 + mes − 1`): sirve para comparar meses y para la sentencia. */
export const indiceDelMes = ({ anio, mes }: MesDeCalendario): number => anio * 12 + mes - 1;

/**
 * Las matrículas de los meses dados de alumnos `ALUMNO_ACTIVO` o `ALUMNO_VENCIDO`: las pagadas (`VIGENTE` o `FINALIZADA`) y las que están en verificación
 * (`RESERVADA` sin vencimiento y con un pago `PENDIENTE_VERIFICACION`, RN-28), con el plan y las clases. Con `alumnoId`, solo las de ese alumno (el filtro va en
 * la sentencia, no en memoria). Siempre con `academia_id`; sin bloqueos. Un alumno `INACTIVO` o `CLIENTE` no devuelve filas.
 */
export async function leerMensualidadesParaEstado(
  tx: TransaccionAcademia,
  meses: readonly MesDeCalendario[],
  alumnoId: string | null,
): Promise<FilaDeMatricula[]> {
  const indices = meses.map(indiceDelMes);
  const delAlumno = alumnoId === null ? vacio : sql`AND al.id = ${alumnoId}::uuid`;
  const horariosDelAlumno =
    alumnoId === null
      ? vacio
      : sql`AND mh.matricula_id IN (SELECT ma.id FROM matriculas ma WHERE ma.academia_id = ${tx.academiaId}::uuid AND ma.alumno_id = ${alumnoId}::uuid)`;
  // Las matrículas, sus alumnos y sus horarios se leen cada uno una sola vez y se unen por hash (`FULL JOIN` dentro de `OFFSET 0`, que no admite otra forma de unir). Con estadísticas que no conocen todavía a la
  // academia (recién cargada o restaurada), PostgreSQL estima una fila en todo: cruzaba las tablas enteras o buscaba «por llave» con un índice que solo filtra por academia, y con 5 000 alumnos pasaba del tiempo
  // máximo de la transacción. Por eso tampoco se usa aquí la vista `horarios_con_clase`, que busca por llave: la clase de cada horario se une con su misma regla (mismo nivel, día y hora, activa y vigente ese mes).
  return tx.cliente.$queryRaw<FilaDeMatricula[]>`
      SELECT x.alumno_id::text AS alumno_id, x.nombres, x.apellidos, x.nivel::text AS nivel, x.anio::int AS anio, x.mes::int AS mes, x.pagada,
             x.plan_id::text AS plan_id, p.plan_nombre, x.clases_usadas::int AS clases_usadas, x.clases_totales::int AS clases_totales,
             to_char(x.fecha_inicio, 'YYYY-MM-DD') AS desde, to_char(x.fecha_fin, 'YYYY-MM-DD') AS hasta,
             COALESCE(json_agg(json_build_object('id', c.id::text, 'diaSemana', x.dia_semana::int, 'horaInicio', to_char(x.hora_inicio, 'HH24:MI'),
                                                 'horaFin', to_char(x.hora_inicio + INTERVAL '1 hour', 'HH24:MI'))
                               ORDER BY x.dia_semana, x.hora_inicio) FILTER (WHERE x.dia_semana IS NOT NULL), '[]'::json) AS clases
        FROM (SELECT m.id AS matricula_id, a.id AS alumno_id, a.nombres, a.apellidos, a.nivel, m.anio, m.mes, (m.estado IN ('VIGENTE', 'FINALIZADA')) AS pagada,
                     m.plan_id, m.clases_usadas, m.clases_totales, m.fecha_inicio, m.fecha_fin, h.dia_semana, h.hora_inicio, h.nivel AS nivel_del_horario
                FROM (SELECT m.id, m.alumno_id, m.plan_id, m.anio, m.mes, m.estado, m.clases_usadas, m.clases_totales, m.fecha_inicio, m.fecha_fin
                        FROM matriculas m
                       WHERE m.academia_id = ${tx.academiaId}::uuid
                         AND (${alumnoId}::uuid IS NULL OR m.alumno_id = ${alumnoId}::uuid)
                         AND (m.anio::int * 12 + m.mes::int - 1) = ANY(${indices}::int[])
                         AND (m.estado IN ('VIGENTE', 'FINALIZADA')
                              OR (m.estado = 'RESERVADA' AND m.reserva_vence_en IS NULL
                                  AND EXISTS (SELECT 1 FROM pagos pg
                                               WHERE pg.academia_id = m.academia_id AND pg.cobro_id = m.cobro_id AND pg.estado = 'PENDIENTE_VERIFICACION')))
                      OFFSET 0) AS m
                FULL JOIN (SELECT al.id, al.nombres, al.apellidos, al.nivel FROM alumnos al
                            WHERE al.academia_id = ${tx.academiaId}::uuid AND al.estado IN ('ALUMNO_ACTIVO', 'ALUMNO_VENCIDO') ${delAlumno}) AS a
                  ON a.id = m.alumno_id
                FULL JOIN (SELECT mh.matricula_id, mh.dia_semana, mh.hora_inicio, mh.nivel FROM matricula_horarios mh
                            WHERE mh.academia_id = ${tx.academiaId}::uuid ${horariosDelAlumno}) AS h
                  ON h.matricula_id = m.id
              OFFSET 0) AS x
       CROSS JOIN LATERAL (SELECT pl.nombre AS plan_nombre FROM planes pl
                            WHERE pl.academia_id = ${tx.academiaId}::uuid AND pl.id = x.plan_id OFFSET 0) AS p
        LEFT JOIN (SELECT cl.id, cl.nivel, cl.dia_semana, cl.hora_inicio, cl.activo, cl.vigencia_inicio, cl.vigencia_fin FROM clases cl
                    WHERE cl.academia_id = ${tx.academiaId}::uuid AND cl.activo OFFSET 0) AS c
          ON c.nivel = x.nivel_del_horario AND c.dia_semana = x.dia_semana AND c.hora_inicio = x.hora_inicio
             AND ${claseVigenteElDiaSql(sql`make_date(x.anio::int, x.mes::int, 1)`)}
       WHERE x.matricula_id IS NOT NULL AND x.alumno_id IS NOT NULL
       GROUP BY x.matricula_id, x.alumno_id, x.nombres, x.apellidos, x.nivel, x.anio, x.mes, x.pagada, x.plan_id, p.plan_nombre, x.clases_usadas, x.clases_totales,
                x.fecha_inicio, x.fecha_fin
       ORDER BY x.matricula_id`;
}

/**
 * Agrupa las filas por alumno y por mes (`AAAA-MM`). Si un alumno tiene una pagada y otra en verificación del mismo mes, manda la pagada (criterio 24);
 * entre dos del mismo tipo queda la primera de la lectura (orden por id).
 */
export function agruparPorMes(filas: readonly FilaDeMatricula[]): Map<string, Map<string, MensualidadDeUnMes>> {
  const porAlumno = new Map<string, Map<string, MensualidadDeUnMes>>();
  for (const fila of filas) {
    const meses = porAlumno.get(fila.alumno_id) ?? new Map<string, MensualidadDeUnMes>();
    porAlumno.set(fila.alumno_id, meses);
    const mes = claveDelMes({ anio: fila.anio, mes: fila.mes });
    const previa = meses.get(mes);
    if (previa === undefined || (fila.pagada && !previa.pagada)) meses.set(mes, { pagada: fila.pagada, fila });
  }
  return porAlumno;
}

/**
 * Los meses pagados (`AAAA-MM`, en orden) de cada alumno que bastan para «pagado hasta» y «próximo inicio» (039c, criterio 46): los desde M y, de los anteriores, el último. Pagado es una matrícula `VIGENTE` o
 * `FINALIZADA`: un mes liberado (`CANCELADA`) o en verificación no cuenta. Con `alumnoId`, solo los suyos. Siempre con `academia_id`; sin bloqueos.
 */
export async function leerMesesPagados(
  tx: TransaccionAcademia,
  enCurso: MesDeCalendario,
  alumnoId: string | null,
): Promise<Map<string, string[]>> {
  const desde = indiceDelMes(enCurso);
  const soloElAlumno = alumnoId === null ? vacio : sql`AND m.alumno_id = ${alumnoId}::uuid`;
  const filas = await tx.cliente.$queryRaw<{ alumno_id: string; indice: number }[]>`
    SELECT m.alumno_id::text AS alumno_id, (m.anio::int * 12 + m.mes::int - 1) AS indice
      FROM matriculas m
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.estado IN ('VIGENTE', 'FINALIZADA') AND (m.anio::int * 12 + m.mes::int - 1) >= ${desde}::int ${soloElAlumno}
    UNION ALL
    SELECT m.alumno_id::text, max(m.anio::int * 12 + m.mes::int - 1)
      FROM matriculas m
     WHERE m.academia_id = ${tx.academiaId}::uuid AND m.estado IN ('VIGENTE', 'FINALIZADA') AND (m.anio::int * 12 + m.mes::int - 1) < ${desde}::int ${soloElAlumno}
     GROUP BY m.alumno_id
     ORDER BY 1, 2`;
  const salida = new Map<string, string[]>();
  for (const fila of filas) {
    const meses = salida.get(fila.alumno_id) ?? [];
    salida.set(fila.alumno_id, meses);
    meses.push(textoDelMes(mesDeIndice(fila.indice)));
  }
  return salida;
}
