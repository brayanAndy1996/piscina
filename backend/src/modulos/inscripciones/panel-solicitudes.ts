import {
  esMenorDeEdad,
  type EstadoSolicitud,
  type FiltroEstadoSolicitudes,
  type SolicitudPanel,
  TOPE_DE_LA_LISTA,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../comun/dinero';
import { hoyEnLima } from '../../comun/fechas';
import { periodoDelCobro } from '../../comun/periodo';
import { type Fragmento, join, sql, type TransaccionAcademia, vacio } from '../../infraestructura/prisma';
import { totalGuardadoDeLaFila } from '../matriculas';
import { descomponerBusqueda, SQL_CON_TILDE, SQL_SIN_TILDE } from './dominio/busqueda-solicitudes';
import { estadoVisible, estadoVisibleSql, unirCobroDeSolicitud, unirUltimoPago } from './estado-visible';

/** Los estados visibles que muestra cada filtro de la lista (`TODAS` no filtra). */
const ESTADOS_DEL_FILTRO: Readonly<Record<Exclude<FiltroEstadoSolicitudes, 'TODAS'>, readonly EstadoSolicitud[]>> = {
  ACTIVAS: ['PENDIENTE_PAGO', 'EN_VERIFICACION', 'PAGO_RECHAZADO'],
  VENCIDAS: ['VENCIDA'],
  CANCELADAS: ['CANCELADA'],
  CONFIRMADAS: ['CONFIRMADA'],
};

interface FilaDeLaLista {
  id: string;
  codigo: string;
  estado_solicitud: EstadoSolicitud;
  estado_matricula: 'RESERVADA' | 'VIGENTE' | 'FINALIZADA' | 'CANCELADA';
  creada_en: Date;
  reserva_vence_en: Date | null;
  nombres: string;
  apellidos: string;
  dni: string;
  telefono: string;
  fecha_nacimiento: string;
  plan_id: string;
  plan_nombre: string;
  anio: number;
  mes: number;
  meses: number;
  clases_totales: number;
  monto_calculado: string;
  monto_ajustado: string | null;
  motivo_ajuste: string | null;
  /** El último pago del cobro (`unirUltimoPago`): todo nulo si no tiene. */
  pago_id: string | null;
  pago_metodo: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA' | null;
  pago_estado: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO' | null;
  pago_monto: string | null;
  pago_registrado_en: Date | null;
  pago_verificado_en: Date | null;
  pago_numero_operacion: string | null;
  pago_fecha_operacion: string | null;
  pago_motivo_rechazo: string | null;
  pago_numero_ticket: number | null;
  hay_pago_pendiente: boolean | null;
  /** JSON de las clases (`jsonb` como texto): `[{ id, nivel, diaSemana, horaInicio, horaFin }]`. */
  clases: string;
}

/**
 * La condición de la búsqueda (023b, criterios 32 y 33; DT-9): `AND (código OR DNI OR nombre)`, con solo las alternativas que aplican al texto
 * (la del nombre siempre). El texto y sus derivados viajan como parámetros: nunca se concatenan en el SQL, y `\`, `%` y `_` ya vienen escapados
 * para el `LIKE`. Corre dentro de la misma consulta de la academia de la sesión (RLS y `s.academia_id`).
 */
function condicionDeBusqueda(texto: string): Fragmento {
  const { codigo, dni, patronesDeNombre } = descomponerBusqueda(texto);
  const alternativas: Fragmento[] = [];
  if (codigo !== null) alternativas.push(sql`s.codigo = ${codigo}::text`);
  if (dni !== null) alternativas.push(sql`a.dni = ${dni}::text`);
  if (patronesDeNombre.length > 0) {
    const palabras = patronesDeNombre.map(
      (patron) =>
        sql`lower(translate(a.nombres || ' ' || a.apellidos, ${SQL_CON_TILDE}::text, ${SQL_SIN_TILDE}::text)) LIKE ${patron}::text ESCAPE '\\'`,
    );
    alternativas.push(sql`(${join(palabras, 'y')})`);
  }
  return sql`AND (${join(alternativas, 'o')})`;
}

/**
 * Los elementos del panel de solicitudes (spec 005b, criterio 38; 007, criterio 29) con una sola consulta: la solicitud, el alumno, su cobro y la
 * matrícula del primer mes (`unirCobroDeSolicitud`: una fila por solicitud), el plan, el último pago del cobro y las clases (las del primer mes, por día y hora). Con `id`, solo esa solicitud; con
 * `filtro`, las de ese estado visible (y, con `buscar`, las que coinciden, ver `condicionDeBusqueda`), de la más nueva a la más antigua y hasta el tope. Los datos de la persona son los que tiene hoy el
 * alumno (no hay historial); el plan, las clases, el periodo y el total son los del cobro de la solicitud. El `monto` es el total a cobrar
 * (`totalGuardado`, con `Decimal`, a partir de lo guardado en el cobro) y `ajuste` lo muestra si hay uno. Sin bloqueos.
 */
export async function leerElementosDelPanel(
  tx: TransaccionAcademia,
  ahora: Date,
  pedido: { filtro: FiltroEstadoSolicitudes; buscar?: string | undefined } | { id: string },
): Promise<SolicitudPanel[]> {
  let condicion: Fragmento = vacio;
  let tope: Fragmento = vacio;
  if ('id' in pedido) {
    condicion = sql`AND s.id = ${pedido.id}::uuid`;
  } else {
    if (pedido.filtro !== 'TODAS') {
      condicion = sql`AND ${estadoVisibleSql(ahora)} IN (${join([...ESTADOS_DEL_FILTRO[pedido.filtro]])})`;
    }
    if (pedido.buscar !== undefined) condicion = sql`${condicion} ${condicionDeBusqueda(pedido.buscar)}`;
    tope = sql`LIMIT ${TOPE_DE_LA_LISTA}::int`;
  }
  const filas = await tx.cliente.$queryRaw<FilaDeLaLista[]>`
    SELECT s.id::text AS id, s.codigo, s.estado::text AS estado_solicitud, m.estado::text AS estado_matricula,
           s.creado_en AS creada_en, m.reserva_vence_en, a.nombres, a.apellidos, a.dni, a.telefono,
           a.fecha_nacimiento::text AS fecha_nacimiento, p.id::text AS plan_id, p.nombre AS plan_nombre,
           c.anio::int AS anio, c.mes::int AS mes, c.meses::int AS meses, m.clases_totales::int AS clases_totales,
           c.monto_calculado::text AS monto_calculado, c.monto_ajustado::text AS monto_ajustado, c.motivo_ajuste,
           up.id::text AS pago_id, up.metodo::text AS pago_metodo, up.estado::text AS pago_estado, up.monto::text AS pago_monto,
           up.registrado_en AS pago_registrado_en, up.verificado_en AS pago_verificado_en,
           up.numero_operacion AS pago_numero_operacion, up.fecha_operacion::text AS pago_fecha_operacion,
           up.motivo_rechazo AS pago_motivo_rechazo, up.numero_ticket AS pago_numero_ticket, up.hay_pendiente AS hay_pago_pendiente,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('id', h.clase_id::text, 'nivel', h.nivel::text, 'diaSemana', h.dia_semana::int,
                                                         'horaInicio', to_char(h.hora_inicio, 'HH24:MI'),
                                                         'horaFin', to_char(h.hora_fin, 'HH24:MI'))
                                   ORDER BY h.dia_semana, h.hora_inicio), '[]'::jsonb)::text
              FROM horarios_con_clase h
             WHERE h.academia_id = s.academia_id AND h.matricula_id = m.id) AS clases
      FROM solicitudes_inscripcion s
      JOIN alumnos a ON a.academia_id = s.academia_id AND a.id = s.alumno_id
      ${unirCobroDeSolicitud}
      JOIN planes p ON p.academia_id = c.academia_id AND p.id = c.plan_id
      ${unirUltimoPago}
     WHERE s.academia_id = ${tx.academiaId}::uuid ${condicion}
     ORDER BY s.creado_en DESC, s.id DESC
     ${tope}`;
  const hoy = hoyEnLima(ahora);
  return filas.map((fila) => {
    const estado = estadoVisible(
      {
        estado_solicitud: fila.estado_solicitud,
        estado_matricula: fila.estado_matricula,
        reserva_vence_en: fila.reserva_vence_en,
        estado_ultimo_pago: fila.pago_estado,
        hay_pago_pendiente: fila.hay_pago_pendiente,
        anio: fila.anio,
        mes: fila.mes,
      },
      ahora,
    );
    const total = totalGuardadoDeLaFila(fila);
    return {
      id: fila.id,
      codigo: fila.codigo,
      estado,
      creadaEn: fila.creada_en.toISOString(),
      reservaVenceEn: estado === 'PENDIENTE_PAGO' && fila.reserva_vence_en ? fila.reserva_vence_en.toISOString() : null,
      nombres: fila.nombres,
      apellidos: fila.apellidos,
      dni: fila.dni,
      telefono: fila.telefono,
      menorDeEdad: esMenorDeEdad(fila.fecha_nacimiento, hoy),
      plan: { id: fila.plan_id, nombre: fila.plan_nombre },
      clases: JSON.parse(fila.clases) as SolicitudPanel['clases'],
      periodo: periodoDelCobro(fila),
      clasesTotales: fila.clases_totales,
      monto: aTextoMonto(total),
      ajuste:
        fila.monto_ajustado === null
          ? null
          : { montoCalculado: aTextoMonto(fila.monto_calculado), motivo: fila.motivo_ajuste ?? '' },
      pago:
        fila.pago_id === null ||
        fila.pago_metodo === null ||
        fila.pago_estado === null ||
        fila.pago_monto === null ||
        fila.pago_registrado_en === null
          ? null
          : {
              id: fila.pago_id,
              metodo: fila.pago_metodo,
              estado: fila.pago_estado,
              monto: aTextoMonto(fila.pago_monto),
              registradoEn: fila.pago_registrado_en.toISOString(),
              verificadoEn: fila.pago_verificado_en ? fila.pago_verificado_en.toISOString() : null,
              numeroOperacion: fila.pago_numero_operacion,
              fechaOperacion: fila.pago_fecha_operacion,
              motivoRechazo: fila.pago_motivo_rechazo,
              numeroTicket: fila.pago_numero_ticket,
            },
    };
  });
}
