import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { type Fragmento, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { sumarDias } from '../cierres/dominio/calendario';
import { recuperacionEsDelAlumnoSql } from '../cierres/recuperacion-del-alumno';
import { cupoLibre } from '../mensualidades/dominio/cupo';
import { mesSiguiente } from '../mensualidades/dominio/ventana';
import { ocupaCupo, ocupaCupoEnElMes } from './ocupacion';

/**
 * La ocupación por **día y hora** (spec 038b, criterios 21, 22 y 35 a 39; D-43 punto 9, D-06, P-1). El cupo es de toda la piscina en esa hora: cuentan las matrículas de cualquier nivel y plan, tengan o no
 * clase, y los «extras» de cada día:
 *
 * - las recuperaciones agendadas `AGENDADA` de ese día (018b) y las asistencias `FUERA_HORARIO` de ese día (020), de clases o sesiones que empiezan a esa hora;
 * - por cada recuperación de cierre vigente de ese día a esa hora, los afectados de su clase (017b, P-1, 30 b). Su única definición está en `extrasSql`, y la usan todas las vías y lecturas.
 *
 * Un alumno cuenta una sola vez por fecha y hora (criterio 30 b).
 *
 * Las clases particulares no cuentan. La ocupación de (día d, hora h) en el mes X es el número de matrículas que ocupan de X con ese día y hora, más el mayor número de extras de un mismo día de X que cae
 * en d, desde hoy de Lima. Sin Nest y sin bloquear: quien escribe ya llamó a `bloquearHorasParaCupo`, en una sola llamada.
 */

/** Un día (1 lunes a 6 sábado) y una hora de inicio `HH:MM`. */
export interface DiaYHoraDeCupo {
  readonly diaSemana: number;
  readonly horaInicio: string;
}

export const claveDeDiaYHora = (diaSemana: number, horaInicio: string): string => `${diaSemana}@${horaInicio}`;

/** Lo que ocupa un día y una hora: matrículas pagadas (`VIGENTE`), reservadas (`RESERVADA` que ocupa) y los extras del día con más. */
export interface OcupacionDeDiaYHora {
  readonly pagados: number;
  readonly reservados: number;
  readonly extras: number;
  /** Los extras del día con más sin contar las recuperaciones de cierre: lo que le ocupa a un titular que renueva su propio día y hora (criterio 30 b). */
  readonly extrasSinCierres: number;
}

export const ocupadosDe = (ocupacion: OcupacionDeDiaYHora | undefined): number =>
  ocupacion === undefined ? 0 : ocupacion.pagados + ocupacion.reservados + ocupacion.extras;

/** La ocupación que cuenta contra un titular que **renueva** su propio día y hora (criterio 30 b): sin los afectados de las recuperaciones de cierre, con todo lo demás. */
export const ocupadosSinCierresDe = (ocupacion: OcupacionDeDiaYHora | undefined): number =>
  ocupacion === undefined ? 0 : ocupacion.pagados + ocupacion.reservados + ocupacion.extrasSinCierres;

interface Mes {
  readonly anio: number;
  readonly mes: number;
}

const dos = (n: number): string => String(n).padStart(2, '0');
const primerDia = (mes: Mes): string => `${String(mes.anio).padStart(4, '0')}-${dos(mes.mes)}-01`;

/** Restringe `columna` a las horas dadas; `null` (todas las horas) no restringe nada. */
function enLasHoras(columna: Fragmento, horas: readonly string[] | null): Fragmento {
  return horas === null ? vacio : sql`AND ${columna} = ANY(${[...horas]}::time(0)[])`;
}

/** Las matrículas que ocupan cupo del mes, por día y hora: pagadas y reservadas. `horas` `null` = todas. */
export async function contarMatriculasPorHora(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  mes: Mes,
  ahora: Date,
): Promise<Map<string, { pagados: number; reservados: number }>> {
  const filas = await tx.cliente.$queryRaw<{ dia: number; hora: string; pagados: number; reservados: number }[]>`
    SELECT h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora,
           (count(*) FILTER (WHERE m.estado = 'VIGENTE'::estado_matricula))::int AS pagados,
           (count(*) FILTER (WHERE m.estado = 'RESERVADA'::estado_matricula))::int AS reservados
      FROM matricula_horarios h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
     WHERE h.academia_id = ${tx.academiaId}::uuid ${enLasHoras(sql`h.hora_inicio`, horas)} AND ${ocupaCupoEnElMes(mes, ahora)}
     GROUP BY h.dia_semana, h.hora_inicio`;
  return new Map(
    filas.map((fila) => [claveDeDiaYHora(fila.dia, fila.hora), { pagados: fila.pagados, reservados: fila.reservados }]),
  );
}

/** Los extras de un día concreto a una hora. */
export interface ExtrasDeUnDia {
  readonly fecha: string;
  readonly diaSemana: number;
  readonly horaInicio: string;
  readonly extras: number;
  /** Los de ese día que no son de una recuperación de cierre. */
  readonly extrasSinCierres: number;
}

/** La recuperación de cierre que se quiere asignar, medida como si ya estuviera en su destino (criterio 30). */
export interface RecuperacionSimulada {
  readonly cierreId: string;
  readonly claseId: string;
  readonly fecha: string;
  readonly horaInicio: string;
}

export interface OpcionesDeExtras {
  /** La recuperación que se está cambiando: sus afectados no cuentan. */
  readonly excluirRecuperacionId?: string | null;
  readonly simulada?: RecuperacionSimulada | null;
  /** `false` si quien llama no suma las reservas de M+1 (los «inscritos»): un afectado que además es reserva de esa hora se cuenta entonces aquí. */
  readonly conReservas?: boolean;
}

/**
 * Los extras entre `desde` (incluida) y `hasta` (excluida; `null` = sin tope), una fila `(fecha, hora_inicio, alumno_id, de_cierre)` por cada lugar que un alumno toma fuera de su horario.
 *
 * **Los afectados de una recuperación de cierre** (criterios 30 y 30 b; la única definición) son:
 *
 * - los de la clase cerrada con matrícula del mes del cierre que ocupa cupo, si la recuperación es suya (`recuperacionEsDelAlumnoSql`);
 * - y, si el cierre es de M+1 (M+1 aún no empieza), los titulares que todavía no renuevan con el día y la hora de la clase en su horario y cuyo nivel actual (`alumnos.nivel`) es el de la clase.
 *
 * No se repite a quien ya cuenta en esa fecha y hora por su matrícula o, con `conReservas`, por su reserva de M+1. Las fechas son `AAAA-MM-DD` de Lima: ni la zona del proceso ni la de la base
 * intervienen.
 */
function extrasSql(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  desde: string,
  hasta: string | null,
  ahora: Date,
  opciones: OpcionesDeExtras,
): Fragmento {
  const { excluirRecuperacionId = null, simulada = null, conReservas = true } = opciones;
  const enCurso = anioYMesEnLima(ahora);
  const siguiente = mesSiguiente(enCurso);
  const enElRango = (fecha: Fragmento): Fragmento =>
    sql`${fecha} >= ${desde}::date AND (${hasta}::date IS NULL OR ${fecha} < ${hasta}::date)`;
  const esDelMes = (fecha: Fragmento, mes: Mes): Fragmento =>
    sql`EXTRACT(YEAR FROM ${fecha})::int = ${mes.anio}::int AND EXTRACT(MONTH FROM ${fecha})::int = ${mes.mes}::int`;
  return sql`
    WITH rec AS (
      -- destino_fecha y destino_hora son cuando se recupera; fecha y hora_inicio, lo guardado, que mira recuperacionEsDelAlumnoSql (la simulada no tiene nada guardado).
      SELECT r.cierre_id, r.clase_id, r.fecha AS destino_fecha, r.hora_inicio AS destino_hora, r.fecha, r.hora_inicio
        FROM recuperaciones_cierre r
       WHERE r.academia_id = ${tx.academiaId}::uuid AND r.vigente AND (${excluirRecuperacionId}::uuid IS NULL OR r.id <> ${excluirRecuperacionId}::uuid)
      UNION ALL
      SELECT ${simulada?.cierreId ?? null}::uuid, ${simulada?.claseId ?? null}::uuid, ${simulada?.fecha ?? null}::date, ${simulada?.horaInicio ?? null}::time(0), NULL::date, NULL::time(0)
       WHERE ${simulada !== null}::boolean
    ), afectados AS (
      SELECT r.destino_fecha, r.destino_hora, m.alumno_id
        FROM rec r
        JOIN cierres z ON z.academia_id = ${tx.academiaId}::uuid AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
        JOIN horarios_con_clase h ON h.academia_id = z.academia_id AND h.clase_id = r.clase_id
        JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
          AND m.anio = EXTRACT(YEAR FROM z.fecha)::int AND m.mes = EXTRACT(MONTH FROM z.fecha)::int
       WHERE ${enElRango(sql`r.destino_fecha`)} ${enLasHoras(sql`r.destino_hora`, horas)} AND ${ocupaCupo(ahora)}
         AND ${recuperacionEsDelAlumnoSql('principal')}
      UNION ALL
      SELECT r.destino_fecha, r.destino_hora, m.alumno_id
        FROM rec r
        JOIN cierres z ON z.academia_id = ${tx.academiaId}::uuid AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
          AND ${esDelMes(sql`z.fecha`, siguiente)}
        JOIN clases c ON c.academia_id = z.academia_id AND c.id = r.clase_id
        JOIN matricula_horarios h ON h.academia_id = c.academia_id AND h.dia_semana = c.dia_semana AND h.hora_inicio = c.hora_inicio
        JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
        JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id AND a.nivel = c.nivel
       WHERE ${enElRango(sql`r.destino_fecha`)} ${enLasHoras(sql`r.destino_hora`, horas)} AND ${esTitularSinRenovarSql(enCurso, ahora)}
    )
    SELECT e.destino_fecha AS fecha, e.destino_hora AS hora_inicio, e.alumno_id, true AS de_cierre
      FROM afectados e
     WHERE NOT EXISTS (
             SELECT 1 FROM matriculas m
               JOIN matricula_horarios h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
              WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = e.alumno_id AND ${ocupaCupo(ahora)}
                AND m.anio = EXTRACT(YEAR FROM e.destino_fecha)::int AND m.mes = EXTRACT(MONTH FROM e.destino_fecha)::int
                AND h.dia_semana = EXTRACT(ISODOW FROM e.destino_fecha)::int AND h.hora_inicio = e.destino_hora)
       AND NOT (${conReservas}::boolean AND ${esDelMes(sql`e.destino_fecha`, siguiente)} AND EXISTS (
             SELECT 1 FROM matriculas m
               JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
               JOIN matricula_horarios h ON h.academia_id = m.academia_id AND h.matricula_id = m.id
              WHERE m.academia_id = ${tx.academiaId}::uuid AND m.alumno_id = e.alumno_id AND ${esTitularSinRenovarSql(enCurso, ahora)}
                AND h.dia_semana = EXTRACT(ISODOW FROM e.destino_fecha)::int AND h.hora_inicio = e.destino_hora))
    UNION ALL
    SELECT ag.fecha, c.hora_inicio, ag.alumno_id, false
      FROM recuperaciones_agendadas ag
      JOIN clases c ON c.academia_id = ag.academia_id AND c.id = ag.clase_id
     WHERE ag.academia_id = ${tx.academiaId}::uuid AND ag.estado = 'AGENDADA'::estado_recuperacion_agendada
       AND ${enElRango(sql`ag.fecha`)} ${enLasHoras(sql`c.hora_inicio`, horas)}
    UNION ALL
    SELECT s.fecha, s.hora_inicio, s.alumno_id, false
      FROM asistencias s
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.tipo = 'FUERA_HORARIO'::tipo_asistencia
       AND ${enElRango(sql`s.fecha`)} ${enLasHoras(sql`s.hora_inicio`, horas)}`;
}

/** Los extras de `extrasSql` por fecha y hora, contando cada alumno una vez. */
export async function leerExtras(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  desde: string,
  hasta: string | null,
  ahora: Date,
  opciones: OpcionesDeExtras = {},
): Promise<ExtrasDeUnDia[]> {
  const filas = await tx.cliente.$queryRaw<
    { fecha: string; dia: number; hora: string; extras: number; sin_cierres: number }[]
  >`
    SELECT to_char(x.fecha, 'YYYY-MM-DD') AS fecha, EXTRACT(ISODOW FROM x.fecha)::int AS dia, to_char(x.hora_inicio, 'HH24:MI') AS hora,
           count(DISTINCT x.alumno_id)::int AS extras, (count(DISTINCT x.alumno_id) FILTER (WHERE NOT x.de_cierre))::int AS sin_cierres
      FROM (${extrasSql(tx, horas, desde, hasta, ahora, opciones)}) AS x
     GROUP BY x.fecha, x.hora_inicio`;
  return filas.map((fila) => ({
    fecha: fila.fecha,
    diaSemana: fila.dia,
    horaInicio: fila.hora,
    extras: fila.extras,
    extrasSinCierres: fila.sin_cierres,
  }));
}

/** La ocupación de cada (día, hora) del mes `mes`: matrículas más el mayor número de extras de un mismo día de ese mes que cae en ese día de la semana, desde hoy de Lima. `horas` `null` = todas. */
export async function contarOcupacionPorHora(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  mes: Mes,
  ahora: Date,
): Promise<Map<string, OcupacionDeDiaYHora>> {
  const matriculas = await contarMatriculasPorHora(tx, horas, mes, ahora);
  const hoy = hoyEnLima(ahora);
  const inicio = primerDia(mes);
  const extras = await leerExtras(tx, horas, hoy > inicio ? hoy : inicio, primerDia(mesSiguiente(mes)), ahora);
  const mayores = new Map<string, number>();
  const mayoresSinCierres = new Map<string, number>();
  for (const fila of extras) {
    const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
    mayores.set(clave, Math.max(mayores.get(clave) ?? 0, fila.extras));
    mayoresSinCierres.set(clave, Math.max(mayoresSinCierres.get(clave) ?? 0, fila.extrasSinCierres));
  }
  const ocupacion = new Map<string, OcupacionDeDiaYHora>();
  for (const clave of new Set([...matriculas.keys(), ...mayores.keys()])) {
    ocupacion.set(clave, {
      pagados: matriculas.get(clave)?.pagados ?? 0,
      reservados: matriculas.get(clave)?.reservados ?? 0,
      extras: mayores.get(clave) ?? 0,
      extrasSinCierres: mayoresSinCierres.get(clave) ?? 0,
    });
  }
  return ocupacion;
}

/**
 * La ocupación del día `fecha` a la hora `horaInicio` (definición «Ocupación del día D a la hora h»): las matrículas que ocupan del mes de `fecha` con (su día de la semana, la hora), más los extras de ese
 * día. Con `sumarReservas` y `fecha` en M+1, también las reservas de prioridad de ese día y hora (criterio 30). Se lee en **una sola sentencia**: nadie que renueve o cambie a la vez, y deje de ser
 * reserva o pase de titular pendiente a matriculado, puede quedar fuera de la cuenta entre dos lecturas.
 */
export async function contarOcupacionDeLaHoraElDia(
  tx: TransaccionAcademia,
  horaInicio: string,
  fecha: string,
  ahora: Date,
  opciones: Omit<OpcionesDeExtras, 'conReservas'> & { readonly sumarReservas?: boolean } = {},
): Promise<number> {
  const [anio = 0, mes = 0] = fecha.split('-').map(Number);
  const dia = diaDeLaSemana(fecha);
  const enCurso = anioYMesEnLima(ahora);
  const siguiente = mesSiguiente(enCurso);
  const conReservas = opciones.sumarReservas === true && anio === siguiente.anio && mes === siguiente.mes;
  const delBloque = sql`h.academia_id = ${tx.academiaId}::uuid AND h.dia_semana = ${dia}::smallint AND h.hora_inicio = ${horaInicio}::time(0)`;
  const extras = extrasSql(tx, [horaInicio], fecha, sumarDias(fecha, 1), ahora, opciones);
  const filas = await tx.cliente.$queryRaw<{ n: number }[]>`
    SELECT ((SELECT count(*) FROM matricula_horarios h
               JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
              WHERE ${delBloque} AND ${ocupaCupoEnElMes({ anio, mes }, ahora)})
          + (SELECT count(DISTINCT x.alumno_id) FROM (${extras}) AS x)
          + (SELECT count(DISTINCT m.alumno_id) FROM matricula_horarios h
               JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
               JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
              WHERE ${conReservas}::boolean AND ${delBloque} AND ${esTitularSinRenovarSql(enCurso, ahora)}))::int AS n`;
  return filas[0]?.n ?? 0;
}

/** El día de la semana ISO (1 lunes … 7 domingo) de una fecha `AAAA-MM-DD`, sin zona. */
function diaDeLaSemana(fecha: string): number {
  const [anio = 0, mes = 0, dia = 0] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay() || 7;
}

/**
 * La única definición de titular de prioridad (D-06), como condición de una consulta con `matriculas m` y `alumnos a`: un alumno (no `CLIENTE`) con la matrícula `VIGENTE` del mes en curso que todavía no
 * tiene una del mes siguiente que ocupe cupo. No se guardan: el día 1 dejan de existir solos.
 */
function esTitularSinRenovarSql(mesEnCurso: Mes, ahora: Date): Fragmento {
  const siguiente = mesSiguiente(mesEnCurso);
  return sql`m.anio = ${mesEnCurso.anio}::smallint AND m.mes = ${mesEnCurso.mes}::smallint
       AND m.estado = 'VIGENTE'::estado_matricula
       AND a.estado <> 'CLIENTE'::estado_alumno
       AND NOT EXISTS (
             SELECT 1 FROM matriculas s
              WHERE s.academia_id = m.academia_id AND s.alumno_id = m.alumno_id
                AND s.anio = ${siguiente.anio}::smallint AND s.mes = ${siguiente.mes}::smallint
                AND (s.estado = 'VIGENTE'::estado_matricula
                     OR (s.estado = 'RESERVADA'::estado_matricula
                         AND (s.reserva_vence_en IS NULL OR s.reserva_vence_en > ${ahora}::timestamptz))))`;
}

/** Los titulares de prioridad por (día, hora) (D-06, por día y hora desde la 038b), sin importar el nivel, el plan ni si hay clase. */
export async function contarReservasDePrioridadPorHora(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  mesEnCurso: Mes,
  ahora: Date,
): Promise<Map<string, number>> {
  const filas = await tx.cliente.$queryRaw<{ dia: number; hora: string; n: number }[]>`
    SELECT h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora, count(DISTINCT m.alumno_id)::int AS n
      FROM matricula_horarios h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
     WHERE h.academia_id = ${tx.academiaId}::uuid ${enLasHoras(sql`h.hora_inicio`, horas)}
       AND ${esTitularSinRenovarSql(mesEnCurso, ahora)}
     GROUP BY h.dia_semana, h.hora_inicio`;
  return new Map(filas.map((fila) => [claveDeDiaYHora(fila.dia, fila.hora), fila.n]));
}

/**
 * El cupo libre de cada (día, hora) del `horario` para una **inscripción nueva** (010d, DT-8; D-06): quien se inscribe nunca es titular de prioridad, así que para M+1 restan las reservas. El menor entre
 * los `meses` pedidos (una lista para que la 039 no cambie la forma). `cupos` son los de esas horas (leídos con `bloquearHorasParaCupo` al escribir, sin bloqueo en el formulario); una hora sin cupo da 0 o
 * menos. Es la función común del formulario, del envío y del nuevo intento tras un rechazo: lo que se muestra y lo que se decide no pueden divergir.
 */
export async function cuposParaInscripcionNueva(
  tx: TransaccionAcademia,
  entrada: {
    readonly horario: readonly DiaYHoraDeCupo[];
    readonly meses: readonly Mes[];
    readonly cupos: ReadonlyMap<string, number>;
  },
  ahora: Date,
): Promise<Map<string, number>> {
  const libres = new Map<string, number>();
  if (entrada.horario.length === 0) return libres;
  const horas = [...new Set(entrada.horario.map((fila) => fila.horaInicio))];
  const enCurso = anioYMesEnLima(ahora);
  const siguiente = mesSiguiente(enCurso);
  for (const mes of entrada.meses) {
    const esMesSiguiente = mes.anio === siguiente.anio && mes.mes === siguiente.mes;
    // Las reservas se leen antes que la ocupación: si alguien renueva entre las dos lecturas, se cuenta dos veces y nunca ninguna.
    const reservas = esMesSiguiente
      ? await contarReservasDePrioridadPorHora(tx, horas, enCurso, ahora)
      : new Map<string, number>();
    const ocupacion = await contarOcupacionPorHora(tx, horas, mes, ahora);
    for (const fila of entrada.horario) {
      const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
      const libre = cupoLibre({
        cupo: entrada.cupos.get(fila.horaInicio) ?? 0,
        ocupacion: ocupadosDe(ocupacion.get(clave)),
        reservas: reservas.get(clave) ?? 0,
        esTitular: false,
        esMesSiguiente,
      });
      libres.set(clave, Math.min(libres.get(clave) ?? libre, libre));
    }
  }
  return libres;
}

/**
 * Los inscritos de cada hora (definición «Inscritos de la hora h», criterio 17): la mayor ocupación de (d, h) entre los seis días y los meses desde el mes en curso de Lima. `horas` `null` = todas.
 * Devuelve las horas con gente; las demás valen 0.
 */
export async function contarInscritosPorHora(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  ahora: Date,
): Promise<Map<string, number>> {
  const enCurso = anioYMesEnLima(ahora);
  const matriculas = await tx.cliente.$queryRaw<{ mes: string; dia: number; hora: string; n: number }[]>`
    SELECT m.anio::text || '-' || lpad(m.mes::text, 2, '0') AS mes, h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora, count(*)::int AS n
      FROM matricula_horarios h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
     WHERE h.academia_id = ${tx.academiaId}::uuid ${enLasHoras(sql`h.hora_inicio`, horas)}
       AND (m.anio::int, m.mes::int) >= (${enCurso.anio}::int, ${enCurso.mes}::int) AND ${ocupaCupo(ahora)}
     GROUP BY m.anio, m.mes, h.dia_semana, h.hora_inicio`;
  const porMesDiaYHora = new Map<string, { hora: string; n: number }>();
  for (const fila of matriculas) {
    porMesDiaYHora.set(`${fila.mes}|${fila.dia}|${fila.hora}`, { hora: fila.hora, n: fila.n });
  }
  const mayores = new Map<string, { hora: string; n: number }>();
  for (const fila of await leerExtras(tx, horas, hoyEnLima(ahora), null, ahora, { conReservas: false })) {
    const llave = `${fila.fecha.slice(0, 7)}|${fila.diaSemana}|${fila.horaInicio}`;
    mayores.set(llave, { hora: fila.horaInicio, n: Math.max(mayores.get(llave)?.n ?? 0, fila.extras) });
  }
  for (const [llave, { hora, n }] of mayores) {
    porMesDiaYHora.set(llave, { hora, n: (porMesDiaYHora.get(llave)?.n ?? 0) + n });
  }
  const inscritos = new Map<string, number>();
  for (const { hora, n } of porMesDiaYHora.values()) inscritos.set(hora, Math.max(inscritos.get(hora) ?? 0, n));
  return inscritos;
}
