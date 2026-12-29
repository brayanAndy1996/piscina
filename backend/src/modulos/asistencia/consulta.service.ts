import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { type AsistenciaDelMes, asistenciaDelMesSchema, type MetodoAsistencia } from '@aquagestion/contratos';
import { ErrorNegocio } from '../../comun/errores';
import { anioYMesEnLima, horaEnLima } from '../../comun/fechas';
import { MENSAJE_SOLICITUD_INVALIDA } from '../../comun/validacion';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { alumnoNoEncontrado, leerAlumnoDeLaSesion, leerAlumnoDelEntrenador } from '../alumnos';
import { mesAnterior, textoDelMes } from '../mensualidades/dominio/ventana';

interface FilaDeAsistenciaDelMes {
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  llegada_en: Date;
  estado_llegada: 'PUNTUAL' | 'TARDE';
  metodo: MetodoAsistencia;
  registro_posterior: boolean;
  /** `FUERA_HORARIO` si es una asistencia autorizada en otro horario (020, criterio 28). */
  tipo: string;
  falta_cubierta: boolean;
  /** La fecha de la ocurrencia cerrada que recupera la asistencia (017b); nula si es de una clase normal. */
  fecha_cerrada: string | null;
  /** El mes (año y mes) de la matrícula de origen si la asistencia es de una recuperación agendada (018b); nulos si no. */
  anio_origen: number | null;
  mes_origen: number | null;
  /** `true` si es de una clase extra (045a). */
  clase_extra: boolean;
}

interface FilaDeFaltaDelMes {
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  fecha_cerrada: string | null;
  anio_origen: number | null;
  mes_origen: number | null;
  clase_extra: boolean;
}

/**
 * La asistencia de un alumno en un mes (spec 009b, criterio 31; D-08, D-23): las clases de su matrícula del mes (`VIGENTE` o `FINALIZADA`), cada asistencia
 * con su hora, estado y método, y cada falta sin cubrir, de la más antigua a la más nueva. Las horas son las guardadas con cada fila (038a), también sin clase. Una falta cubierta aparece solo como su asistencia
 * (`faltaCubierta`). Sin DNI, sin motivo y sin quién registró. Una sola transacción de la academia de la sesión, sin bloqueos, sin escribir y sin auditar. Todo lo
 * que no se puede mostrar (un id que no es UUID, que no existe, de otra academia o de un `CLIENTE`) es el mismo 404 de la 008.
 */
@Injectable()
export class ConsultaDeAsistenciaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** `mes` es `AAAA-MM` ya validado, o `undefined` para el mes en curso de Lima. */
  async delMes(academiaId: string, alumnoId: string, mes: string | undefined): Promise<AsistenciaDelMes> {
    if (!PATRON_UUID.test(alumnoId)) throw alumnoNoEncontrado();
    const pedido = this.mesPedido(mes);
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumnos = await tx.cliente.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid AND estado <> 'CLIENTE'`;
      if (alumnos.length === 0) throw alumnoNoEncontrado();
      return leerDelMes(tx, alumnoId, pedido);
    });
  }

  /**
   * La asistencia del mes del alumno de la cuenta de la sesión (spec 011, criterio 12; DT-5): el mismo cuerpo de `delMes`. El alumno sale de `usuarioId` con
   * `leerAlumnoDeLaSesion` (sin id recibido) y todo ocurre en una sola transacción de la academia. `mes` es `AAAA-MM` ya validado, o `undefined` para el mes en curso.
   */
  async delMesDelUsuario(academiaId: string, usuarioId: string, mes: string | undefined): Promise<AsistenciaDelMes> {
    const pedido = this.mesPedido(mes);
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      const alumno = await leerAlumnoDeLaSesion(tx, usuarioId);
      return leerDelMes(tx, alumno.id, pedido);
    });
  }

  /**
   * La asistencia del mes de un alumno del entrenador de la sesión (spec 012, criterio 19; DR-2, DR-3, DT-9): el mismo cuerpo de `delMes`, solo con las asistencias y las faltas
   * de las clases del entrenador. `mes` es `AAAA-MM` ya validado en su forma, o `undefined` para M; si no es M ni M−1 (de Lima, con un solo «ahora»), 400 `SOLICITUD_INVALIDA`
   * con el campo `mes` antes de buscar al alumno. «Sus alumnos» sale de `leerAlumnoDelEntrenador`, en la misma transacción `REPEATABLE READ` de la lectura (DT-7).
   */
  async delMesDelEntrenador(
    academiaId: string,
    entrenadorId: string,
    alumnoId: string,
    mes: string | undefined,
  ): Promise<AsistenciaDelMes> {
    const ahora = anioYMesEnLima(this.reloj.ahora());
    const enCurso = textoDelMes(ahora);
    const anterior = textoDelMes(mesAnterior(ahora));
    if (mes !== undefined && mes !== enCurso && mes !== anterior) {
      throw new ErrorNegocio(HttpStatus.BAD_REQUEST, 'SOLICITUD_INVALIDA', MENSAJE_SOLICITUD_INVALIDA, {
        errores: [{ campo: 'mes', mensaje: 'Solo se puede consultar el mes en curso o el anterior.' }],
      });
    }
    const pedido = this.mesPedido(mes ?? enCurso);
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const alumno = await leerAlumnoDelEntrenador(tx, entrenadorId, alumnoId, ahora);
        // El entrenador no ve si la asistencia fue sin pago: es un dato de cobranza.
        return leerDelMes(tx, alumno.id, pedido, { claseIds: alumno.claseIdsDelEntrenador, sinMarcaDeSinPago: true });
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  private mesPedido(mes: string | undefined): MesPedido {
    return pedidoDelMes(mes === undefined ? anioYMesEnLima(this.reloj.ahora()) : partesDelMes(mes));
  }
}

function pedidoDelMes({ anio, mes }: { anio: number; mes: number }): MesPedido {
  const texto = `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}`;
  return { anio, mes, texto, desde: `${texto}-01` };
}

/**
 * La asistencia de un alumno ya comprobado en un mes `AAAA-MM`, dentro de la transacción de quien llama (la 034 la reutiliza en R5, DT-8): exactamente el cuerpo de `delMes` de
 * la 009b, de modo que R5, la ficha y el panel del alumno no puedan separarse (criterio 20). No comprueba al alumno: quien llama ya lo hizo en la misma transacción.
 */
export function leerAsistenciaDelMes(
  tx: TransaccionAcademia,
  alumnoId: string,
  mes: string,
): Promise<AsistenciaDelMes> {
  return leerDelMes(tx, alumnoId, pedidoDelMes(partesDelMes(mes)));
}

interface MesPedido {
  readonly anio: number;
  readonly mes: number;
  /** `AAAA-MM`. */
  readonly texto: string;
  /** El primer día del mes, `AAAA-MM-DD`. */
  readonly desde: string;
}

/** Opciones de `leerDelMes`: con `claseIds`, solo las asistencias y faltas de esas clases (spec 012, DT-9); sin él, todas (009b y 011). */
interface OpcionesDeLectura {
  readonly claseIds?: readonly string[];
  /** Con `true`, las asistencias sin pago no llevan la marca `sinPago` (043b). */
  readonly sinMarcaDeSinPago?: boolean;
}

/**
 * El cuerpo de la consulta (009b, criterio 31) para un alumno ya comprobado: la matrícula del mes, las asistencias y las faltas sin cubrir, en una sola transacción. Con
 * `claseIds` (el entrenador, 012) se filtran las asistencias y las faltas por clase; la matrícula no se filtra.
 */
async function leerDelMes(
  tx: TransaccionAcademia,
  alumnoId: string,
  pedido: MesPedido,
  opciones: OpcionesDeLectura = {},
): Promise<AsistenciaDelMes> {
  const { anio, mes: numeroDeMes, texto, desde } = pedido;
  const claseIds = opciones.claseIds === undefined ? null : [...opciones.claseIds];
  const matriculas = await tx.cliente.$queryRaw<{ clases_totales: number; clases_usadas: number }[]>`
        SELECT clases_totales::int AS clases_totales, clases_usadas::int AS clases_usadas
          FROM matriculas
         WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
           AND anio = ${anio}::int AND mes = ${numeroDeMes}::int AND estado IN ('VIGENTE', 'FINALIZADA')
         ORDER BY (estado = 'VIGENTE') DESC, creado_en DESC, id
         LIMIT 1`;
  const asistencias = await tx.cliente.$queryRaw<FilaDeAsistenciaDelMes[]>`
        SELECT to_char(s.fecha, 'YYYY-MM-DD') AS fecha, to_char(s.hora_inicio, 'HH24:MI') AS hora_inicio,
               to_char(s.hora_inicio + INTERVAL '1 hour', 'HH24:MI') AS hora_fin, to_char(z.fecha, 'YYYY-MM-DD') AS fecha_cerrada,
               mo.anio::int AS anio_origen, mo.mes::int AS mes_origen, (ra.matricula_id IS NOT NULL) AS clase_extra, s.llegada_en, s.estado_llegada::text AS estado_llegada, s.metodo::text AS metodo, s.registro_posterior, s.tipo::text AS tipo,
               EXISTS (SELECT 1 FROM inasistencias i
                        WHERE i.academia_id = s.academia_id AND i.asistencia_id = s.id) AS falta_cubierta
          FROM asistencias s
          LEFT JOIN recuperaciones_cierre r
            ON s.tipo = 'RECUPERACION'::tipo_asistencia AND r.academia_id = s.academia_id AND r.clase_id = s.clase_id AND r.fecha = s.fecha AND r.vigente
          LEFT JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
          LEFT JOIN recuperaciones_agendadas ra ON ra.academia_id = s.academia_id AND ra.asistencia_id = s.id
          LEFT JOIN clases_recuperables h ON h.academia_id = ra.academia_id AND h.id = ra.clase_recuperable_id
          LEFT JOIN matriculas mo ON mo.academia_id = h.academia_id AND mo.id = h.matricula_origen_id
         WHERE s.academia_id = ${tx.academiaId}::uuid AND s.alumno_id = ${alumnoId}::uuid AND s.clase_particular_id IS NULL
           AND s.fecha >= ${desde}::date AND s.fecha < (${desde}::date + INTERVAL '1 month')
           AND (${claseIds}::uuid[] IS NULL OR s.clase_id = ANY(${claseIds}::uuid[]))
         ORDER BY s.fecha, s.hora_inicio, s.llegada_en, s.id`;
  const faltas = await tx.cliente.$queryRaw<FilaDeFaltaDelMes[]>`
        SELECT to_char(i.fecha, 'YYYY-MM-DD') AS fecha, to_char(i.hora_inicio, 'HH24:MI') AS hora_inicio,
               to_char(i.hora_inicio + INTERVAL '1 hour', 'HH24:MI') AS hora_fin, to_char(z.fecha, 'YYYY-MM-DD') AS fecha_cerrada,
               mo.anio::int AS anio_origen, mo.mes::int AS mes_origen, (ra.matricula_id IS NOT NULL) AS clase_extra
          FROM inasistencias i
          LEFT JOIN recuperaciones_cierre r ON r.academia_id = i.academia_id AND r.clase_id = i.clase_id AND r.fecha = i.fecha AND r.vigente
          LEFT JOIN cierres z ON z.academia_id = r.academia_id AND z.id = r.cierre_id
          LEFT JOIN recuperaciones_agendadas ra
            ON ra.academia_id = i.academia_id AND ra.alumno_id = i.alumno_id AND ra.clase_id = i.clase_id AND ra.fecha = i.fecha
           AND ra.estado = 'AGENDADA'::estado_recuperacion_agendada AND ra.asistencia_id IS NULL
           AND COALESCE(ra.matricula_id, (SELECT x.matricula_origen_id FROM clases_recuperables x
                                           WHERE x.academia_id = ra.academia_id AND x.id = ra.clase_recuperable_id)) = i.matricula_id
          LEFT JOIN clases_recuperables h ON h.academia_id = ra.academia_id AND h.id = ra.clase_recuperable_id
          LEFT JOIN matriculas mo ON mo.academia_id = h.academia_id AND mo.id = h.matricula_origen_id
         WHERE i.academia_id = ${tx.academiaId}::uuid AND i.alumno_id = ${alumnoId}::uuid AND i.asistencia_id IS NULL
           AND i.fecha >= ${desde}::date AND i.fecha < (${desde}::date + INTERVAL '1 month')
           AND (${claseIds}::uuid[] IS NULL OR i.clase_id = ANY(${claseIds}::uuid[]))
         ORDER BY i.fecha, i.hora_inicio, i.id`;

  const registros = [
    ...asistencias.map((fila) => ({
      orden: `${fila.fecha}|${fila.hora_inicio}|0`,
      registro: {
        tipo: 'ASISTENCIA' as const,
        fecha: fila.fecha,
        clase: { horaInicio: fila.hora_inicio, horaFin: fila.hora_fin },
        horaLlegada: horaEnLima(fila.llegada_en),
        estadoLlegada: fila.estado_llegada,
        metodo: fila.metodo,
        registroPosterior: fila.registro_posterior,
        faltaCubierta: fila.falta_cubierta,
        ...(fila.fecha_cerrada === null ? {} : { recuperacion: { fechaCerrada: fila.fecha_cerrada } }),
        ...marcaDeLaAgendada(fila),
        ...marcaDeExtra(fila),
        // 020 (criterio 28): una autorizada en otro horario lo dice, sin quién la autorizó ni el motivo; las demás no llevan la clave.
        ...(fila.tipo === 'FUERA_HORARIO' ? { fueraDeHorario: true as const } : {}),
        // 043b (criterio 37): asistida sin pagar, también después de pagar el mes.
        ...(fila.tipo === 'SIN_PAGO' && opciones.sinMarcaDeSinPago !== true ? { sinPago: true as const } : {}),
      },
    })),
    ...faltas.map((fila) => ({
      orden: `${fila.fecha}|${fila.hora_inicio}|1`,
      registro: {
        tipo: 'FALTA' as const,
        fecha: fila.fecha,
        clase: { horaInicio: fila.hora_inicio, horaFin: fila.hora_fin },
        ...(fila.fecha_cerrada === null ? {} : { recuperacion: { fechaCerrada: fila.fecha_cerrada } }),
        ...marcaDeLaAgendada(fila),
        ...marcaDeExtra(fila),
      },
    })),
  ]
    .sort((a, b) => (a.orden < b.orden ? -1 : a.orden > b.orden ? 1 : 0))
    .map((elemento) => elemento.registro);

  const matricula = matriculas[0];
  return asistenciaDelMesSchema.parse({
    mes: texto,
    matricula: matricula
      ? {
          clasesTotales: matricula.clases_totales,
          clasesUsadas: matricula.clases_usadas,
          clasesRestantes: matricula.clases_totales - matricula.clases_usadas,
        }
      : null,
    registros,
  });
}

function partesDelMes(mes: string): { anio: number; mes: number } {
  const [anio = 0, numero = 0] = mes.split('-').map(Number);
  return { anio, mes: numero };
}

/** La clave `recuperacionAgendada` de una asistencia o falta de una recuperación agendada (018b, criterio 33): el mes de las clases no usadas de donde sale. */
function marcaDeLaAgendada(fila: {
  anio_origen: number | null;
  mes_origen: number | null;
}): { recuperacionAgendada: { mesOrigen: string } } | Record<string, never> {
  if (fila.anio_origen === null || fila.mes_origen === null) return {};
  return { recuperacionAgendada: { mesOrigen: textoDelMes({ anio: fila.anio_origen, mes: fila.mes_origen }) } };
}

/** La clave `claseExtra` de una asistencia o falta de una clase extra (045a, criterio 23). */
function marcaDeExtra(fila: { clase_extra: boolean }): { claseExtra: true } | Record<string, never> {
  return fila.clase_extra ? { claseExtra: true } : {};
}
