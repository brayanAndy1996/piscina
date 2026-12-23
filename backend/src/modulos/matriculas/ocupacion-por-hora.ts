import { anioYMesEnLima, hoyEnLima } from '../../comun/fechas';
import { type Fragmento, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { sumarDias } from '../cierres/dominio/calendario';
import { recuperacionEsDelAlumnoSql } from '../cierres/recuperacion-del-alumno';
import { cupoLibre } from '../mensualidades/dominio/cupo';
import { mesSiguiente } from '../mensualidades/dominio/ventana';
import { ocupaCupo } from './ocupacion';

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
 *
 * Matrículas, reservas y extras se leen siempre en **una sola sentencia** (`leerLugares`, criterio 30 b): quien pasa de una cuenta a otra en ese instante (se rechaza su pago, renueva) no queda fuera de todas.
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
  /** Los titulares de prioridad del día y la hora (D-06), que no son ocupación; 0 si el mes no es M+1. */
  readonly reservas: number;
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

export interface CambioDeRecuperacion {
  /** La recuperación que se está cambiando: sus afectados no cuentan. */
  readonly excluirRecuperacionId?: string | null;
  readonly simulada?: RecuperacionSimulada | null;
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
  opciones: CambioDeRecuperacion & { readonly conReservas: boolean },
): Fragmento {
  const { excluirRecuperacionId = null, simulada = null, conReservas } = opciones;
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

interface PedidoDeLugares extends CambioDeRecuperacion {
  /** `null` = todas las horas. */
  readonly horas: readonly string[] | null;
  /** Qué matrículas (`m`) se cuentan. */
  readonly meses: Fragmento;
  /** Los extras, de `desde` (incluida) a `hasta` (excluida; `null` = sin tope). */
  readonly desde: string;
  readonly hasta: string | null;
  /** Suma las reservas de prioridad de M+1 (y entonces un afectado que además es reserva de esa hora no se repite como extra). */
  readonly conReservas: boolean;
  /** Pide también los días y horas que, entre `desde` y `hasta`, reciben la recuperación de un cierre de ese mes. */
  readonly cierresDelMes?: Mes | null;
}

interface Lugares {
  readonly matriculas: readonly { mes: string; clave: string; hora: string; pagados: number; reservados: number }[];
  readonly reservas: ReadonlyMap<string, number>;
  readonly extras: readonly ExtrasDeUnDia[];
  readonly conRecuperacionDeCierre: ReadonlySet<string>;
}

/** La única lectura de la ocupación: matrículas, reservas, extras y horas que reciben una recuperación, en **una sola sentencia** (la misma foto de la base para todo). */
async function leerLugares(tx: TransaccionAcademia, pedido: PedidoDeLugares, ahora: Date): Promise<Lugares> {
  const { horas, desde, hasta, conReservas, cierresDelMes = null } = pedido;
  const enCurso = anioYMesEnLima(ahora);
  const filas = await tx.cliente.$queryRaw<
    { tipo: 'M' | 'R' | 'E' | 'C'; fecha: string | null; dia: number; hora: string; n: number; otro: number }[]
  >`
    SELECT 'M' AS tipo, m.anio::text || '-' || lpad(m.mes::text, 2, '0') AS fecha, h.dia_semana::int AS dia, to_char(h.hora_inicio, 'HH24:MI') AS hora,
           (count(*) FILTER (WHERE m.estado = 'VIGENTE'::estado_matricula))::int AS n, (count(*) FILTER (WHERE m.estado = 'RESERVADA'::estado_matricula))::int AS otro
      FROM matricula_horarios h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
     WHERE h.academia_id = ${tx.academiaId}::uuid ${enLasHoras(sql`h.hora_inicio`, horas)} AND ${pedido.meses} AND ${ocupaCupo(ahora)}
     GROUP BY m.anio, m.mes, h.dia_semana, h.hora_inicio
    UNION ALL
    SELECT 'R', NULL, h.dia_semana::int, to_char(h.hora_inicio, 'HH24:MI'), count(DISTINCT m.alumno_id)::int, 0
      FROM matricula_horarios h
      JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
      JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
     WHERE ${conReservas}::boolean AND h.academia_id = ${tx.academiaId}::uuid ${enLasHoras(sql`h.hora_inicio`, horas)} AND ${esTitularSinRenovarSql(enCurso, ahora)}
     GROUP BY h.dia_semana, h.hora_inicio
    UNION ALL
    SELECT 'E', to_char(x.fecha, 'YYYY-MM-DD'), EXTRACT(ISODOW FROM x.fecha)::int, to_char(x.hora_inicio, 'HH24:MI'),
           count(DISTINCT x.alumno_id)::int, (count(DISTINCT x.alumno_id) FILTER (WHERE NOT x.de_cierre))::int
      FROM (${extrasSql(tx, horas, desde, hasta, ahora, pedido)}) AS x
     GROUP BY x.fecha, x.hora_inicio
    UNION ALL
    SELECT 'C', NULL, EXTRACT(ISODOW FROM r.fecha)::int, to_char(r.hora_inicio, 'HH24:MI'), 0, 0
      FROM recuperaciones_cierre r
      JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id AND z.estado = 'VIGENTE'::estado_cierre
     WHERE ${cierresDelMes !== null}::boolean AND r.academia_id = ${tx.academiaId}::uuid AND r.vigente ${enLasHoras(sql`r.hora_inicio`, horas)}
       AND r.fecha >= ${desde}::date AND (${hasta}::date IS NULL OR r.fecha < ${hasta}::date)
       AND EXTRACT(YEAR FROM z.fecha)::int = ${cierresDelMes?.anio ?? 0}::int AND EXTRACT(MONTH FROM z.fecha)::int = ${cierresDelMes?.mes ?? 0}::int
     GROUP BY r.fecha, r.hora_inicio`;

  const matriculas: { mes: string; clave: string; hora: string; pagados: number; reservados: number }[] = [];
  const reservas = new Map<string, number>();
  const extras: ExtrasDeUnDia[] = [];
  const conRecuperacionDeCierre = new Set<string>();
  for (const fila of filas) {
    const clave = claveDeDiaYHora(fila.dia, fila.hora);
    if (fila.tipo === 'M') {
      matriculas.push({ mes: fila.fecha ?? '', clave, hora: fila.hora, pagados: fila.n, reservados: fila.otro });
    } else if (fila.tipo === 'R') {
      reservas.set(clave, fila.n);
    } else if (fila.tipo === 'C') {
      conRecuperacionDeCierre.add(clave);
    } else {
      extras.push({
        fecha: fila.fecha ?? '',
        diaSemana: fila.dia,
        horaInicio: fila.hora,
        extras: fila.n,
        extrasSinCierres: fila.otro,
      });
    }
  }
  return { matriculas, reservas, extras, conRecuperacionDeCierre };
}

export interface OcupacionDeUnMes {
  /** La ocupación y las reservas de cada día y hora (`día@HH:MM`). */
  readonly ocupacion: ReadonlyMap<string, OcupacionDeDiaYHora>;
  /** Con `conCierresDelMes`: los días y horas que reciben, en ese mes y desde hoy, la recuperación de un cierre de ese mes (criterio 30 b). */
  readonly conRecuperacionDeCierre: ReadonlySet<string>;
}

/**
 * La ocupación de cada (día, hora) del mes `mes`: matrículas más el mayor número de extras de un mismo día de ese mes que cae en ese día de la semana, desde hoy de Lima; y, si `mes` es M+1, sus reservas.
 * Todo en una sola sentencia. `horas` `null` = todas.
 */
export async function leerOcupacionDeUnMes(
  tx: TransaccionAcademia,
  horas: readonly string[] | null,
  mes: Mes,
  ahora: Date,
  opciones: { readonly conCierresDelMes?: boolean } = {},
): Promise<OcupacionDeUnMes> {
  const hoy = hoyEnLima(ahora);
  const inicio = primerDia(mes);
  const siguiente = mesSiguiente(anioYMesEnLima(ahora));
  const lugares = await leerLugares(
    tx,
    {
      horas,
      meses: sql`m.anio = ${mes.anio}::smallint AND m.mes = ${mes.mes}::smallint`,
      desde: hoy > inicio ? hoy : inicio,
      hasta: primerDia(mesSiguiente(mes)),
      conReservas: mes.anio === siguiente.anio && mes.mes === siguiente.mes,
      cierresDelMes: opciones.conCierresDelMes === true ? mes : null,
    },
    ahora,
  );
  const mayores = new Map<string, number>();
  const mayoresSinCierres = new Map<string, number>();
  for (const fila of lugares.extras) {
    const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
    mayores.set(clave, Math.max(mayores.get(clave) ?? 0, fila.extras));
    mayoresSinCierres.set(clave, Math.max(mayoresSinCierres.get(clave) ?? 0, fila.extrasSinCierres));
  }
  const matriculas = new Map(lugares.matriculas.map((fila) => [fila.clave, fila]));
  const ocupacion = new Map<string, OcupacionDeDiaYHora>();
  for (const clave of new Set([...matriculas.keys(), ...mayores.keys(), ...lugares.reservas.keys()])) {
    ocupacion.set(clave, {
      pagados: matriculas.get(clave)?.pagados ?? 0,
      reservados: matriculas.get(clave)?.reservados ?? 0,
      extras: mayores.get(clave) ?? 0,
      extrasSinCierres: mayoresSinCierres.get(clave) ?? 0,
      reservas: lugares.reservas.get(clave) ?? 0,
    });
  }
  return { ocupacion, conRecuperacionDeCierre: lugares.conRecuperacionDeCierre };
}

/** Lo que ocupa cada hora un día concreto. */
export interface LugaresDelDia {
  readonly matriculas: number;
  readonly extras: number;
  /** Las reservas de prioridad de ese día de la semana y esa hora; 0 si el día no es de M+1. */
  readonly reservas: number;
}

/**
 * La ocupación del día `fecha` a cada una de las `horas` (definición «Ocupación del día D a la hora h»): las matrículas que ocupan del mes de `fecha` con (su día de la semana, la hora), los extras de ese día
 * y, si `fecha` es de M+1, las reservas de prioridad. En una sola sentencia.
 */
export async function leerOcupacionDelDia(
  tx: TransaccionAcademia,
  horas: readonly string[],
  fecha: string,
  ahora: Date,
  cambio: CambioDeRecuperacion = {},
): Promise<Map<string, LugaresDelDia>> {
  const [anio = 0, mes = 0] = fecha.split('-').map(Number);
  const dia = diaDeLaSemana(fecha);
  const siguiente = mesSiguiente(anioYMesEnLima(ahora));
  const lugares = await leerLugares(
    tx,
    {
      ...cambio,
      horas,
      meses: sql`m.anio = ${anio}::smallint AND m.mes = ${mes}::smallint`,
      desde: fecha,
      hasta: sumarDias(fecha, 1),
      conReservas: anio === siguiente.anio && mes === siguiente.mes,
    },
    ahora,
  );
  return new Map(
    horas.map((hora) => {
      const clave = claveDeDiaYHora(dia, hora);
      const matriculas = lugares.matriculas.find((fila) => fila.clave === clave);
      return [
        hora,
        {
          matriculas: (matriculas?.pagados ?? 0) + (matriculas?.reservados ?? 0),
          extras: lugares.extras.find((fila) => fila.horaInicio === hora)?.extras ?? 0,
          reservas: lugares.reservas.get(clave) ?? 0,
        },
      ];
    }),
  );
}

/** Todo lo que toma lugar el día `fecha` a la hora `horaInicio`: `leerOcupacionDelDia` de una sola hora, sumado (con las reservas si el día es de M+1). */
export async function contarOcupacionDeLaHoraElDia(
  tx: TransaccionAcademia,
  horaInicio: string,
  fecha: string,
  ahora: Date,
  cambio: CambioDeRecuperacion = {},
): Promise<number> {
  const lugares = (await leerOcupacionDelDia(tx, [horaInicio], fecha, ahora, cambio)).get(horaInicio);
  return lugares === undefined ? 0 : lugares.matriculas + lugares.extras + lugares.reservas;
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
  const siguiente = mesSiguiente(anioYMesEnLima(ahora));
  for (const mes of entrada.meses) {
    const esMesSiguiente = mes.anio === siguiente.anio && mes.mes === siguiente.mes;
    const { ocupacion } = await leerOcupacionDeUnMes(tx, horas, mes, ahora);
    for (const fila of entrada.horario) {
      const clave = claveDeDiaYHora(fila.diaSemana, fila.horaInicio);
      const libre = cupoLibre({
        cupo: entrada.cupos.get(fila.horaInicio) ?? 0,
        ocupacion: ocupadosDe(ocupacion.get(clave)),
        reservas: ocupacion.get(clave)?.reservas ?? 0,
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
  const lugares = await leerLugares(
    tx,
    {
      horas,
      meses: sql`(m.anio::int, m.mes::int) >= (${enCurso.anio}::int, ${enCurso.mes}::int)`,
      desde: hoyEnLima(ahora),
      hasta: null,
      conReservas: false,
    },
    ahora,
  );
  const porMesDiaYHora = new Map<string, { hora: string; n: number }>();
  for (const fila of lugares.matriculas) {
    porMesDiaYHora.set(`${fila.mes}|${fila.clave}`, { hora: fila.hora, n: fila.pagados + fila.reservados });
  }
  const mayores = new Map<string, { hora: string; n: number }>();
  for (const fila of lugares.extras) {
    const llave = `${fila.fecha.slice(0, 7)}|${claveDeDiaYHora(fila.diaSemana, fila.horaInicio)}`;
    mayores.set(llave, { hora: fila.horaInicio, n: Math.max(mayores.get(llave)?.n ?? 0, fila.extras) });
  }
  for (const [llave, { hora, n }] of mayores) {
    porMesDiaYHora.set(llave, { hora, n: (porMesDiaYHora.get(llave)?.n ?? 0) + n });
  }
  const inscritos = new Map<string, number>();
  for (const { hora, n } of porMesDiaYHora.values()) inscritos.set(hora, Math.max(inscritos.get(hora) ?? 0, n));
  return inscritos;
}
