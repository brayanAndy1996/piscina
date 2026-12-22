import {
  type ClaseParticular,
  type EstadoClaseParticular,
  horaFinDeClaseParticular,
  type PersonaParaClase,
} from '@aquagestion/contratos';
import { aTextoMonto } from '../../comun/dinero';
import type { Fragmento, TransaccionAcademia } from '../../infraestructura/prisma';
import { sql, vacio } from '../../infraestructura/prisma';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { escaparParaLike } from '../alumnos/busqueda.service';

/**
 * Las lecturas de las clases particulares (spec 016, criterios 7, 16 y 17). Sin bloqueos, sin escribir y sin auditar. Todas filtran por la academia de `tx`. Una clase se arma con
 * su último pago (definiciones): el abierto si lo hay y, si no, el rechazado más reciente (`registrado_en` y, a igual instante, `id`); sin pagos, `null`. Nunca lleva el DNI.
 */

interface FilaDeLaClase {
  id: string;
  alumno_id: string;
  alumno_nombres: string;
  alumno_apellidos: string;
  alumno_estado: ClaseParticular['alumno']['estado'];
  entrenador_id: string;
  entrenador_nombres: string;
  entrenador_apellidos: string;
  fecha: string;
  hora_inicio: string;
  duracion_minutos: number;
  precio: string;
  estado: EstadoClaseParticular;
  creado_en: Date;
  autorizada_en: Date | null;
  cancelada_en: Date | null;
  motivo_cancelacion: string | null;
  pago_id: string | null;
  pago_estado: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO' | null;
  pago_metodo: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA' | null;
  pago_monto: string | null;
  pago_ticket: number | null;
  pago_motivo: string | null;
}

/** La fila de la clase como la API la muestra (`claseParticularSchema`). */
function aClaseParticular(fila: FilaDeLaClase): ClaseParticular {
  const ultimoPago =
    fila.pago_id === null || fila.pago_estado === null || fila.pago_metodo === null || fila.pago_monto === null
      ? null
      : {
          id: fila.pago_id,
          estado: fila.pago_estado,
          metodo: fila.pago_metodo,
          monto: aTextoMonto(fila.pago_monto),
          numeroTicket: fila.pago_ticket,
          motivoRechazo: fila.pago_motivo,
        };
  return {
    id: fila.id,
    alumno: {
      id: fila.alumno_id,
      nombres: fila.alumno_nombres,
      apellidos: fila.alumno_apellidos,
      estado: fila.alumno_estado,
    },
    entrenador: { id: fila.entrenador_id, nombres: fila.entrenador_nombres, apellidos: fila.entrenador_apellidos },
    fecha: fila.fecha,
    horaInicio: fila.hora_inicio,
    horaFin: horaFinDeClaseParticular(fila.hora_inicio, fila.duracion_minutos),
    duracionMinutos: fila.duracion_minutos,
    precio: aTextoMonto(fila.precio),
    estado: fila.estado,
    ultimoPago,
    creadaEn: fila.creado_en.toISOString(),
    autorizadaEn: fila.autorizada_en === null ? null : fila.autorizada_en.toISOString(),
    cancelacion:
      fila.cancelada_en === null || fila.motivo_cancelacion === null
        ? null
        : { en: fila.cancelada_en.toISOString(), motivo: fila.motivo_cancelacion },
  };
}

/** Las clases de la academia que cumplen `condicion` (un fragmento que empieza con `AND`), en el orden de la fecha, la hora y el id, con `tope + 1` filas para saber si hay más. */
async function leerFilas(tx: TransaccionAcademia, condicion: Fragmento, tope: number | null): Promise<FilaDeLaClase[]> {
  const limite = tope === null ? vacio : sql`LIMIT ${tope + 1}::int`;
  return tx.cliente.$queryRaw<FilaDeLaClase[]>`
    SELECT cp.id::text AS id, cp.alumno_id::text AS alumno_id, a.nombres AS alumno_nombres, a.apellidos AS alumno_apellidos, a.estado::text AS alumno_estado,
           cp.entrenador_id::text AS entrenador_id, u.nombres AS entrenador_nombres, u.apellidos AS entrenador_apellidos,
           to_char(cp.fecha, 'YYYY-MM-DD') AS fecha, to_char(cp.hora_inicio, 'HH24:MI') AS hora_inicio, cp.duracion_minutos::int AS duracion_minutos,
           cp.precio::text AS precio, cp.estado::text AS estado, cp.creado_en, cp.autorizada_en, cp.cancelada_en, cp.motivo_cancelacion,
           up.id AS pago_id, up.estado AS pago_estado, up.metodo AS pago_metodo, up.monto AS pago_monto, up.numero_ticket AS pago_ticket,
           up.motivo_rechazo AS pago_motivo
      FROM clases_particulares cp
      JOIN alumnos a ON a.academia_id = cp.academia_id AND a.id = cp.alumno_id
      JOIN usuarios u ON u.academia_id = cp.academia_id AND u.id = cp.entrenador_id
      LEFT JOIN LATERAL (
        SELECT p.id::text AS id, p.estado::text AS estado, p.metodo::text AS metodo, p.monto::text AS monto, p.numero_ticket::int AS numero_ticket,
               p.motivo_rechazo
          FROM pagos p
         WHERE p.academia_id = cp.academia_id AND p.clase_particular_id = cp.id
         ORDER BY (p.estado = 'RECHAZADO'::estado_pago), p.registrado_en DESC, p.id DESC
         LIMIT 1
      ) up ON true
     WHERE cp.academia_id = ${tx.academiaId}::uuid ${condicion}
     ORDER BY cp.fecha, cp.hora_inicio, cp.id
     ${limite}`;
}

/** La clase `id` de la academia de `tx`, o `null` si no existe o `id` no es un UUID. */
export async function leerClaseParticular(tx: TransaccionAcademia, id: string): Promise<ClaseParticular | null> {
  if (!PATRON_UUID.test(id)) return null;
  const filas = await leerFilas(tx, sql`AND cp.id = ${id.toLowerCase()}::uuid`, null);
  const fila = filas[0];
  return fila ? aClaseParticular(fila) : null;
}

/**
 * Las clases con `fecha` entre `desde` y `hasta` (incluidas) y, si se pide, de un `estado` y de un `entrenadorId`: como mucho `tope`; `hayMas` si había más (criterio 16). La lista de
 * la 016 la usa con su tope de 500; el reporte R10 de la 034 la usa con el de los reportes y el filtro por entrenador, para que sus filas sean las de esa pantalla.
 */
export async function leerClasesDelRango(
  tx: TransaccionAcademia,
  filtro: { desde: string; hasta: string; estado?: EstadoClaseParticular; entrenadorId?: string },
  tope: number,
): Promise<{ clases: ClaseParticular[]; hayMas: boolean }> {
  const porEstado =
    filtro.estado === undefined ? vacio : sql`AND cp.estado = ${filtro.estado}::estado_clase_particular`;
  const porEntrenador =
    filtro.entrenadorId === undefined ? vacio : sql`AND cp.entrenador_id = ${filtro.entrenadorId}::uuid`;
  const filas = await leerFilas(
    tx,
    sql`AND cp.fecha BETWEEN ${filtro.desde}::date AND ${filtro.hasta}::date ${porEstado} ${porEntrenador}`,
    tope,
  );
  return { clases: filas.slice(0, tope).map(aClaseParticular), hayMas: filas.length > tope };
}

/** Las clases `AUTORIZADA` de la academia, de cualquier fecha, con su último pago (criterio 17): como mucho `tope`. */
export async function leerClasesPorCobrar(
  tx: TransaccionAcademia,
  tope: number,
): Promise<{ clases: ClaseParticular[]; hayMas: boolean }> {
  const filas = await leerFilas(tx, sql`AND cp.estado = 'AUTORIZADA'::estado_clase_particular`, tope);
  return { clases: filas.slice(0, tope).map(aClaseParticular), hayMas: filas.length > tope };
}

/**
 * Las clases `PAGADA` de la academia con `fecha` de hoy o anterior (criterio 35, 016b), de la más antigua a la más próxima: como mucho `tope`. `hoy` es la fecha de Lima
 * (`AAAA-MM-DD`) que calcula quien llama; una clase de hoy que todavía no empieza también está (el estado y la ventana los decide el registro, no la lista).
 */
export async function leerClasesPorRegistrar(
  tx: TransaccionAcademia,
  hoy: string,
  tope: number,
): Promise<{ clases: ClaseParticular[]; hayMas: boolean }> {
  const filas = await leerFilas(
    tx,
    sql`AND cp.estado = 'PAGADA'::estado_clase_particular AND cp.fecha <= ${hoy}::date`,
    tope,
  );
  return { clases: filas.slice(0, tope).map(aClaseParticular), hayMas: filas.length > tope };
}

/** Cuántas personas devuelve la búsqueda como máximo (criterio 7); se piden 21 para saber si hay más. */
const TOPE_DE_PERSONAS = 20;

interface FilaDePersona {
  id: string;
  nombres: string;
  apellidos: string;
  dni: string;
  estado: PersonaParaClase['estado'];
  nivel: PersonaParaClase['nivel'];
}

/**
 * La búsqueda de la persona de la clase (criterio 7, DR-1, DT-11): como la de alumnos de la 008 (con exactamente 8 dígitos, ese DNI; si no, el texto dentro de «nombres
 * apellidos» y de «apellidos nombres», sin distinguir mayúsculas y con `%`, `_` y `\` literales), pero incluye a los `CLIENTE` y excluye a los `INACTIVO`. Sin foto, ficha médica,
 * apoderado ni contacto. El texto buscado no se registra en ninguna parte.
 */
export async function buscarPersonas(
  tx: TransaccionAcademia,
  texto: string,
): Promise<{ personas: PersonaParaClase[]; hayMas: boolean }> {
  const filas = /^[0-9]{8}$/.test(texto)
    ? await tx.cliente.$queryRaw<FilaDePersona[]>`
        SELECT id::text AS id, nombres, apellidos, dni, estado::text AS estado, nivel::text AS nivel
          FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND estado <> 'INACTIVO'::estado_alumno AND dni = ${texto}
         ORDER BY apellidos, nombres, id
         LIMIT ${TOPE_DE_PERSONAS + 1}::int`
    : await tx.cliente.$queryRaw<FilaDePersona[]>`
        SELECT id::text AS id, nombres, apellidos, dni, estado::text AS estado, nivel::text AS nivel
          FROM alumnos
         WHERE academia_id = ${tx.academiaId}::uuid AND estado <> 'INACTIVO'::estado_alumno
           AND ((nombres || ' ' || apellidos) ILIKE ${`%${escaparParaLike(texto)}%`} OR (apellidos || ' ' || nombres) ILIKE ${`%${escaparParaLike(texto)}%`})
         ORDER BY apellidos, nombres, id
         LIMIT ${TOPE_DE_PERSONAS + 1}::int`;
  return {
    personas: filas.slice(0, TOPE_DE_PERSONAS).map((fila) => ({
      id: fila.id,
      nombres: fila.nombres,
      apellidos: fila.apellidos,
      dni: fila.dni,
      estado: fila.estado,
      nivel: fila.nivel,
    })),
    hayMas: filas.length > TOPE_DE_PERSONAS,
  };
}
