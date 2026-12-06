import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { hoyEnLima } from '../../comun/fechas';
import {
  BaseDatos,
  errorParaRegistro,
  type Fragmento,
  sql,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { bloquearCierresCompartido } from '../cierres';

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** La fecha de calendario `AAAA-MM-DD` un día antes de otra (aritmética de calendario: no depende de la zona del proceso). */
function diaAnterior(fecha: string): string {
  const [anio = 0, mes = 1, dia = 1] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia) - MS_POR_DIA).toISOString().slice(0, 10);
}

/**
 * El registro de faltas (spec 009b, criterios 23 a 27; D-08, D-16, RN-14, DR-1 y DR-4). `registrarFaltas(ahora)` se puede llamar directamente (las
 * pruebas lo hacen con un instante fijo) y la llama la tarea programada (`FaltasTarea`) cada 5 minutos y al arrancar.
 *
 * 1. La lista de academias `ACTIVA` se lee con `comoPlataforma`; esa transacción se cierra (nota O1 de 001). Una academia suspendida no se procesa.
 * 2. Después, un `conAcademia` por academia, una tras otra. Cada uno empieza con `pg_try_advisory_xact_lock('faltas:' || academia)`: si otra instancia
 *    tiene ese bloqueo, se salta esa academia en esta vuelta (no espera) y la siguiente vuelta la procesa. El bloqueo es de transacción: se suelta solo.
 * 3. Para cada fecha entre ayer y hoy de Lima y cada ocurrencia cuyo fin ya pasó (al terminar la clase, sin espera, DR-1), una falta por cada alumno
 *    que cumple las condiciones del criterio 24 (`candidatos`). La falta no descuenta clases (RN-14).
 * 4. Orden de bloqueos (criterio 27): las filas de esos alumnos con `FOR KEY SHARE` (ordenadas por id) → sus matrículas con `FOR UPDATE` (ordenadas por
 *    id) → el `INSERT`, que evalúa otra vez las mismas condiciones con lo que se confirmó mientras esperaba (lectura comprometida): un registro posterior
 *    que ganó la matrícula deja su asistencia y la falta ya no se crea. `ON CONFLICT DO NOTHING` sobre `inasistencias_una_por_clase_key` hace la tarea
 *    idempotente. El `FOR KEY SHARE` explícito del alumno evita el ciclo que formaría el implícito de la llave foránea si se tomara después de la matrícula.
 *
 * Un error en una academia se registra (`errorParaRegistro`, sin datos de los alumnos) y la tarea sigue con las demás: `registrarFaltas` no lanza. Cada
 * academia procesada deja un `info` «Faltas registradas» con su id y la cantidad, **después** de confirmar su transacción; nunca alumnos, matrículas ni DNI.
 */
@Injectable()
export class FaltasService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(FaltasService.name);
  }

  /** Una vuelta de la tarea con el instante `ahora`: devuelve la cantidad de faltas registradas por academia (las saltadas o con error no aparecen). */
  async registrarFaltas(ahora: Date = this.reloj.ahora()): Promise<Map<string, number>> {
    const registradas = new Map<string, number>();
    let academias: string[];
    try {
      academias = await this.baseDatos.comoPlataforma(async (tx) => {
        const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM academias WHERE estado = 'ACTIVA' ORDER BY id`;
        return filas.map((fila) => fila.id);
      });
    } catch (error) {
      this.registro.error(
        { err: errorParaRegistro(error) },
        'No se pudo leer la lista de academias para registrar las faltas',
      );
      return registradas;
    }

    const hoy = hoyEnLima(ahora);
    const fechas = [diaAnterior(hoy), hoy];
    for (const academiaId of academias) {
      try {
        const cantidad = await this.baseDatos.conAcademia(academiaId, (tx) =>
          this.registrarDeLaAcademia(tx, ahora, fechas),
        );
        if (cantidad === null) {
          this.registro.debug({ academiaId }, 'Faltas: otra instancia procesa esta academia; se salta en esta vuelta');
          continue;
        }
        registradas.set(academiaId, cantidad);
        this.registro.info({ academiaId, cantidad }, 'Faltas registradas');
      } catch (error) {
        this.registro.error(
          { err: errorParaRegistro(error), academiaId },
          'No se pudieron registrar las faltas de una academia',
        );
      }
    }
    return registradas;
  }

  /** La transacción de una academia: `null` si otra instancia tiene su bloqueo; si no, la cantidad de faltas nuevas. */
  private async registrarDeLaAcademia(
    tx: TransaccionAcademia,
    ahora: Date,
    fechas: readonly string[],
  ): Promise<number | null> {
    // Primera sentencia: el bloqueo consultivo de la academia (criterio 23). `pg_try_…` no espera: si otra instancia lo tiene, se salta.
    const bloqueo = await tx.cliente.$queryRaw<{ tomado: boolean }[]>`
      SELECT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('faltas:' || ${tx.academiaId}::text, 0)) AS tomado`;
    if (bloqueo[0]?.tomado !== true) return null;
    // Después, el consultivo compartido de los cierres (017a, criterio 16, DT-16): antes de cualquier fila. Un cierre que se está registrando se espera aquí y se ve confirmado en `candidatos`.
    await bloquearCierresCompartido(tx);

    const candidatos = await tx.cliente.$queryRaw<{ alumno_id: string; matricula_id: string }[]>(
      sql`SELECT alumno_id::text AS alumno_id, matricula_id::text AS matricula_id FROM (${this.candidatos(tx.academiaId, fechas, ahora)}) AS candidatos`,
    );
    if (candidatos.length === 0) return 0;

    const alumnos = [...new Set(candidatos.map((fila) => fila.alumno_id))];
    const matriculas = [...new Set(candidatos.map((fila) => fila.matricula_id))];
    await tx.cliente.$queryRaw`
      SELECT 1 FROM alumnos
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${alumnos}::uuid[])
       ORDER BY id
         FOR KEY SHARE`;
    await tx.cliente.$queryRaw`
      SELECT 1 FROM matriculas
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${matriculas}::uuid[])
       ORDER BY id
         FOR UPDATE`;

    // Las mismas condiciones, otra vez, con lo que se confirmó mientras se esperaba (criterio 27).
    const nuevas = await tx.cliente.$queryRaw<{ id: string }[]>(
      sql`
        INSERT INTO inasistencias (academia_id, alumno_id, matricula_id, clase_id, fecha, registrada_en)
        SELECT academia_id, alumno_id, matricula_id, clase_id, fecha, ${ahora}::timestamptz
          FROM (${this.candidatos(tx.academiaId, fechas, ahora)}) AS candidatos
         ORDER BY alumno_id, fecha, clase_id
        ON CONFLICT ON CONSTRAINT inasistencias_una_por_clase_key DO NOTHING
        RETURNING id::text AS id`,
    );
    return nuevas.length;
  }

  /**
   * Quién tiene una falta (criterio 24): por cada fecha D de `fechas` y cada clase activa de la matrícula del mes de D (`VIGENTE` o `FINALIZADA`, con D entre
   * `fecha_inicio` y `fecha_fin`) que cae ese día ISO:
   * - la ocurrencia ya terminó (`fin <= ahora`, con la fecha y la hora en America/Lima: DR-1);
   * - está incluida en la mensualidad (su inicio es posterior a `matriculas.creado_en`, DT-14, y a `matricula_clases.agregada_en` si la clase entró con un cambio de horario, criterio 38 de 010c) y su inicio no es anterior a la confirmación del pago
   *   (`verificado_en` del pago `CONFIRMADO`; sin pago confirmado no hay falta);
   * - el alumno no tiene la asistencia de esa sesión (cualquiera de ese día que no sea `PARTICULAR` ni `RECUPERACION`, criterio 41 y D-33), le quedan clases y no está `INACTIVO` (DR-4); con P-1, tampoco si ya tiene
   *   la asistencia de una recuperación que empieza a la misma hora que esta clase (dos sesiones a la misma hora cuentan como una);
   * - la ocurrencia no está cerrada: ningún cierre `VIGENTE` de la academia en esa fecha se cruza con la clase (017a, criterio 15, D-08).
   */
  private candidatos(academiaId: string, fechas: readonly string[], ahora: Date): Fragmento {
    return sql`
      SELECT m.academia_id, m.alumno_id, m.id AS matricula_id, c.id AS clase_id, f.fecha
        FROM unnest(${fechas}::date[]) AS f(fecha)
        JOIN matriculas m
          ON m.academia_id = ${academiaId}::uuid AND m.estado IN ('VIGENTE', 'FINALIZADA')
         AND m.anio = EXTRACT(YEAR FROM f.fecha)::int AND m.mes = EXTRACT(MONTH FROM f.fecha)::int
         AND m.fecha_inicio <= f.fecha AND m.fecha_fin >= f.fecha
         AND m.clases_usadas < m.clases_totales
        JOIN alumnos a
          ON a.academia_id = m.academia_id AND a.id = m.alumno_id AND a.estado NOT IN ('INACTIVO', 'CLIENTE')
        JOIN matricula_clases mc ON mc.academia_id = m.academia_id AND mc.matricula_id = m.id
        JOIN clases c
          ON c.academia_id = mc.academia_id AND c.id = mc.clase_id AND c.activo
         AND c.dia_semana = EXTRACT(ISODOW FROM f.fecha)::int
        JOIN pagos p ON p.academia_id = m.academia_id AND p.matricula_id = m.id AND p.estado = 'CONFIRMADO'
       WHERE ((f.fecha + c.hora_fin) AT TIME ZONE 'America/Lima') <= ${ahora}::timestamptz
         AND ((f.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima') > m.creado_en
         AND (mc.agregada_en IS NULL OR ((f.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima') > mc.agregada_en)
         AND ((f.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima') >= p.verificado_en
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id AND s.fecha = f.fecha AND s.tipo NOT IN ('PARTICULAR', 'RECUPERACION'))
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                JOIN recuperaciones_cierre rs ON rs.academia_id = s.academia_id AND rs.clase_id = s.clase_id AND rs.fecha = s.fecha AND rs.vigente
                WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id AND s.fecha = f.fecha AND s.tipo = 'RECUPERACION'
                  AND rs.hora_inicio = c.hora_inicio)
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                JOIN recuperaciones_agendadas ras ON ras.academia_id = s.academia_id AND ras.asistencia_id = s.id
                JOIN clases cas ON cas.academia_id = ras.academia_id AND cas.id = ras.clase_id
                WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id AND s.fecha = f.fecha AND s.tipo = 'RECUPERACION'
                  AND cas.hora_inicio = c.hora_inicio)
         AND NOT EXISTS (
               SELECT 1 FROM cierres z
                WHERE z.academia_id = m.academia_id AND z.fecha = f.fecha AND z.estado = 'VIGENTE'
                  AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin)))
      UNION ALL
      ${this.candidatosDeRecuperacion(academiaId, fechas, ahora)}
      UNION ALL
      ${this.candidatosDeAgendada(academiaId, fechas, ahora)}`;
  }

  /**
   * Quién tiene una falta de una recuperación (spec 017b, criterio 31, RN-14): por cada fecha D de `fechas` y cada recuperación vigente (de un cierre `VIGENTE`) con fecha D de una clase activa de la
   * matrícula del mes de D, las mismas condiciones que `candidatos` con la ventana de la recuperación: ya terminó (`hora_fin` de la recuperación, en Lima); la ocurrencia **cerrada** está incluida en la mensualidad
   * (su inicio es posterior a `matriculas.creado_en` y a `matricula_clases.agregada_en`); el pago `CONFIRMADO` no es posterior al inicio de la recuperación; sin la asistencia de esa recuperación (la `RECUPERACION` de su
   * clase y fecha, criterio 41, D-33: la de la clase normal no la evita) ni, con P-1, la de otra sesión del alumno que empieza a la misma hora; le quedan clases y no está `INACTIVO`; y la recuperación no está cerrada. La falta
   * es de la clase y la fecha de la recuperación: quien no va a la clase normal ni a la recuperación del mismo día (a distinta hora) recibe dos faltas. Como mucho una falta por hora (ronda 2, M-1, DT-51): no se genera
   * si el alumno tiene ese día su clase normal a la misma hora con la ocurrencia incluida en su mensualidad, ni si tiene otra recuperación vigente a la misma hora que P-1 elegiría antes (la de fecha cerrada más antigua y,
   * a igual fecha, el menor `clase_id`).
   */
  private candidatosDeRecuperacion(academiaId: string, fechas: readonly string[], ahora: Date): Fragmento {
    return sql`
      SELECT m.academia_id, m.alumno_id, m.id AS matricula_id, c.id AS clase_id, f.fecha
        FROM unnest(${fechas}::date[]) AS f(fecha)
        JOIN matriculas m
          ON m.academia_id = ${academiaId}::uuid AND m.estado IN ('VIGENTE', 'FINALIZADA')
         AND m.anio = EXTRACT(YEAR FROM f.fecha)::int AND m.mes = EXTRACT(MONTH FROM f.fecha)::int
         AND m.fecha_inicio <= f.fecha AND m.fecha_fin >= f.fecha
         AND m.clases_usadas < m.clases_totales
        JOIN alumnos a
          ON a.academia_id = m.academia_id AND a.id = m.alumno_id AND a.estado NOT IN ('INACTIVO', 'CLIENTE')
        JOIN matricula_clases mc ON mc.academia_id = m.academia_id AND mc.matricula_id = m.id
        JOIN clases c ON c.academia_id = mc.academia_id AND c.id = mc.clase_id AND c.activo
        JOIN recuperaciones_cierre r ON r.academia_id = c.academia_id AND r.clase_id = c.id AND r.fecha = f.fecha AND r.vigente
        JOIN cierres zr ON zr.academia_id = r.academia_id AND zr.id = r.cierre_id AND zr.estado = 'VIGENTE'
        JOIN pagos p ON p.academia_id = m.academia_id AND p.matricula_id = m.id AND p.estado = 'CONFIRMADO'
       WHERE ((f.fecha + r.hora_fin) AT TIME ZONE 'America/Lima') <= ${ahora}::timestamptz
         AND ((zr.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima') > m.creado_en
         AND (mc.agregada_en IS NULL OR ((zr.fecha + c.hora_inicio) AT TIME ZONE 'America/Lima') > mc.agregada_en)
         AND ((f.fecha + r.hora_inicio) AT TIME ZONE 'America/Lima') >= p.verificado_en
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id AND s.fecha = f.fecha AND s.tipo = 'RECUPERACION' AND s.clase_id = r.clase_id)
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                JOIN clases cs ON cs.academia_id = s.academia_id AND cs.id = s.clase_id
                WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id AND s.fecha = f.fecha AND s.tipo NOT IN ('PARTICULAR', 'RECUPERACION')
                  AND cs.hora_inicio = r.hora_inicio)
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                JOIN recuperaciones_cierre rs ON rs.academia_id = s.academia_id AND rs.clase_id = s.clase_id AND rs.fecha = s.fecha AND rs.vigente
                WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id AND s.fecha = f.fecha AND s.tipo = 'RECUPERACION' AND s.clase_id <> r.clase_id
                  AND rs.hora_inicio = r.hora_inicio)
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                JOIN recuperaciones_agendadas ras ON ras.academia_id = s.academia_id AND ras.asistencia_id = s.id
                JOIN clases cas ON cas.academia_id = ras.academia_id AND cas.id = ras.clase_id
                WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id AND s.fecha = f.fecha AND s.tipo = 'RECUPERACION'
                  AND cas.hora_inicio = r.hora_inicio)
         AND NOT EXISTS (
               SELECT 1 FROM matricula_clases mn
                JOIN clases cn
                  ON cn.academia_id = mn.academia_id AND cn.id = mn.clase_id AND cn.activo
                 AND cn.dia_semana = EXTRACT(ISODOW FROM f.fecha)::int AND cn.hora_inicio = r.hora_inicio
                WHERE mn.academia_id = m.academia_id AND mn.matricula_id = m.id
                  AND ((f.fecha + cn.hora_inicio) AT TIME ZONE 'America/Lima') > m.creado_en
                  AND (mn.agregada_en IS NULL OR ((f.fecha + cn.hora_inicio) AT TIME ZONE 'America/Lima') > mn.agregada_en))
         AND NOT EXISTS (
               SELECT 1 FROM matricula_clases mo
                JOIN clases co ON co.academia_id = mo.academia_id AND co.id = mo.clase_id AND co.activo AND co.id <> c.id
                JOIN recuperaciones_cierre ro
                  ON ro.academia_id = co.academia_id AND ro.clase_id = co.id AND ro.fecha = f.fecha AND ro.vigente AND ro.hora_inicio = r.hora_inicio
                JOIN cierres zo ON zo.academia_id = ro.academia_id AND zo.id = ro.cierre_id AND zo.estado = 'VIGENTE'
                WHERE mo.academia_id = m.academia_id AND mo.matricula_id = m.id
                  AND ((zo.fecha + co.hora_inicio) AT TIME ZONE 'America/Lima') > m.creado_en
                  AND (mo.agregada_en IS NULL OR ((zo.fecha + co.hora_inicio) AT TIME ZONE 'America/Lima') > mo.agregada_en)
                  AND (zo.fecha < zr.fecha OR (zo.fecha = zr.fecha AND co.id < c.id)))
         AND NOT EXISTS (
               SELECT 1 FROM cierres z
                WHERE z.academia_id = m.academia_id AND z.fecha = f.fecha AND z.estado = 'VIGENTE'
                  AND (z.todo_el_dia OR (z.hora_inicio < r.hora_fin AND r.hora_inicio < z.hora_fin)))`;
  }

  /**
   * Quién tiene una falta de una recuperación agendada (spec 018b, criterio 31, D-08, DR-10): por cada fecha D de `fechas` y cada agendada `AGENDADA` con fecha D, sin asistencia, de una habilitación `VIGENTE` y de un
   * alumno que no es `INACTIVO` ni `CLIENTE`: su ventana ya terminó (`hora_fin` de la clase, en Lima) y la ocurrencia no está cerrada. La falta es de la clase y la fecha de la agendada, con la matrícula **de origen** de la
   * habilitación; no se mira la mensualidad (DR-8) ni se descuenta nada. A la misma hora vale P-1 (criterio 34): como mucho una falta por hora, de modo que no se genera si el alumno ya tiene la asistencia de otra sesión
   * que empieza a esa hora (la clase normal, una recuperación de cierre), ni si tiene ese día, a esa hora, su clase normal con la ocurrencia incluida en la mensualidad o una recuperación de cierre vigente (las dos van antes
   * que la agendada).
   */
  private candidatosDeAgendada(academiaId: string, fechas: readonly string[], ahora: Date): Fragmento {
    return sql`
      SELECT ra.academia_id, ra.alumno_id, h.matricula_origen_id AS matricula_id, ra.clase_id, ra.fecha
        FROM unnest(${fechas}::date[]) AS f(fecha)
        JOIN recuperaciones_agendadas ra
          ON ra.academia_id = ${academiaId}::uuid AND ra.fecha = f.fecha AND ra.estado = 'AGENDADA' AND ra.asistencia_id IS NULL
        JOIN clases_recuperables h ON h.academia_id = ra.academia_id AND h.id = ra.clase_recuperable_id AND h.estado = 'VIGENTE'
        JOIN alumnos a
          ON a.academia_id = ra.academia_id AND a.id = ra.alumno_id AND a.estado NOT IN ('INACTIVO', 'CLIENTE')
        JOIN clases c ON c.academia_id = ra.academia_id AND c.id = ra.clase_id
       WHERE ((f.fecha + c.hora_fin) AT TIME ZONE 'America/Lima') <= ${ahora}::timestamptz
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                WHERE s.academia_id = ra.academia_id AND s.alumno_id = ra.alumno_id AND s.fecha = f.fecha AND s.tipo = 'RECUPERACION' AND s.clase_id = c.id)
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                JOIN clases cs ON cs.academia_id = s.academia_id AND cs.id = s.clase_id
                WHERE s.academia_id = ra.academia_id AND s.alumno_id = ra.alumno_id AND s.fecha = f.fecha AND s.tipo NOT IN ('PARTICULAR', 'RECUPERACION')
                  AND cs.hora_inicio = c.hora_inicio)
         AND NOT EXISTS (
               SELECT 1 FROM asistencias s
                JOIN recuperaciones_cierre rs ON rs.academia_id = s.academia_id AND rs.clase_id = s.clase_id AND rs.fecha = s.fecha AND rs.vigente
                WHERE s.academia_id = ra.academia_id AND s.alumno_id = ra.alumno_id AND s.fecha = f.fecha AND s.tipo = 'RECUPERACION'
                  AND rs.hora_inicio = c.hora_inicio)
         AND NOT EXISTS (
               SELECT 1 FROM matriculas mn
                JOIN matricula_clases cmn ON cmn.academia_id = mn.academia_id AND cmn.matricula_id = mn.id
                JOIN clases cn
                  ON cn.academia_id = cmn.academia_id AND cn.id = cmn.clase_id AND cn.activo
                 AND cn.dia_semana = EXTRACT(ISODOW FROM f.fecha)::int AND cn.hora_inicio = c.hora_inicio
                WHERE mn.academia_id = ra.academia_id AND mn.alumno_id = ra.alumno_id AND mn.estado IN ('VIGENTE', 'FINALIZADA')
                  AND mn.anio = EXTRACT(YEAR FROM f.fecha)::int AND mn.mes = EXTRACT(MONTH FROM f.fecha)::int
                  AND mn.fecha_inicio <= f.fecha AND mn.fecha_fin >= f.fecha
                  AND ((f.fecha + cn.hora_inicio) AT TIME ZONE 'America/Lima') > mn.creado_en
                  AND (cmn.agregada_en IS NULL OR ((f.fecha + cn.hora_inicio) AT TIME ZONE 'America/Lima') > cmn.agregada_en))
         AND NOT EXISTS (
               SELECT 1 FROM recuperaciones_cierre ro
                JOIN cierres zo ON zo.academia_id = ro.academia_id AND zo.id = ro.cierre_id AND zo.estado = 'VIGENTE'
                JOIN matricula_clases cmo ON cmo.academia_id = ro.academia_id AND cmo.clase_id = ro.clase_id
                JOIN matriculas mo ON mo.academia_id = cmo.academia_id AND mo.id = cmo.matricula_id
                WHERE ro.academia_id = ra.academia_id AND ro.fecha = f.fecha AND ro.vigente AND ro.hora_inicio = c.hora_inicio
                  AND mo.alumno_id = ra.alumno_id AND mo.estado IN ('VIGENTE', 'FINALIZADA')
                  AND mo.anio = EXTRACT(YEAR FROM f.fecha)::int AND mo.mes = EXTRACT(MONTH FROM f.fecha)::int
                  AND mo.fecha_inicio <= f.fecha AND mo.fecha_fin >= f.fecha
                  AND ((zo.fecha + (SELECT cz.hora_inicio FROM clases cz WHERE cz.academia_id = ro.academia_id AND cz.id = ro.clase_id)) AT TIME ZONE 'America/Lima') > mo.creado_en
                  AND (cmo.agregada_en IS NULL OR ((zo.fecha + (SELECT cz.hora_inicio FROM clases cz WHERE cz.academia_id = ro.academia_id AND cz.id = ro.clase_id)) AT TIME ZONE 'America/Lima') > cmo.agregada_en))
         AND NOT EXISTS (
               SELECT 1 FROM cierres z
                WHERE z.academia_id = ra.academia_id AND z.fecha = f.fecha AND z.estado = 'VIGENTE'
                  AND (z.todo_el_dia OR (z.hora_inicio < c.hora_fin AND c.hora_inicio < z.hora_fin)))`;
  }
}
