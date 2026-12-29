import type { EstadoClaseParticular, EstadoSolicitud } from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { Decimal, type TransaccionAcademia } from '../../infraestructura/prisma';
import type { ConceptoIngreso } from '../caja/movimientos';
import { bloquearDnis } from '../inscripciones/bloqueo-dni';
import { estadoVisible } from '../inscripciones/estado-visible';
import { type DiaYHoraDelHorario, leerHorariosPorMatricula } from '../matriculas';

/**
 * Las filas que toma todo cobro y toda verificación de un pago, en el orden de bloqueos de la regla «Orden de bloqueos con la caja» de la 006
 * y del criterio 19 de la 007 (spec 007, DT-16): después de `bloquearActorVigente` (que va primero, en quien llama), el bloqueo consultivo
 * del DNI (el mismo del envío de la 005 y de la creación de personal), `alumnos`, `solicitudes_inscripcion`, `cobros`, `matriculas` (todas las
 * del cobro, por id) y `pagos`, todas con `FOR UPDATE` (039b: «el dinero está en el cobro; el mes, en la matrícula»). Las horas (`bloquearHorasParaCupo`) y, al final, la caja los toma quien llama, si mueve cupo o dinero. Sin Nest.
 *
 * El pago de una clase particular (spec 016, criterio 26, DT-18) no tiene cuenta que crear, solicitud, cobro ni matrícula: `bloquearFilasDeLaClase` toma `alumnos` → `clases_particulares`
 * → `pagos` de la clase (el mismo orden que el cobro de la clase) y no toma el bloqueo consultivo del DNI.
 */

export interface AlumnoBloqueado {
  readonly id: string;
  readonly dni: string;
  readonly nombres: string;
  readonly apellidos: string;
  readonly estado: 'CLIENTE' | 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO' | 'INACTIVO';
  readonly usuarioId: string | null;
}

export interface SolicitudBloqueada {
  readonly id: string;
  readonly codigo: string;
  readonly estado: EstadoSolicitud;
}

/** El cobro: su dinero, su solicitud (nula en una renovación) y el primer mes de la racha. */
export interface CobroBloqueado {
  readonly id: string;
  readonly solicitudId: string | null;
  readonly anio: number;
  readonly mes: number;
  readonly meses: number;
  readonly montoCalculado: Decimal;
  readonly montoAjustado: Decimal | null;
  readonly motivoAjuste: string | null;
}

/** Una de las matrículas del cobro: un mes, con su propio horario (puede haberse cambiado el de un mes). */
export interface MatriculaBloqueada {
  readonly id: string;
  readonly estado: 'RESERVADA' | 'VIGENTE' | 'FINALIZADA' | 'CANCELADA';
  readonly reservaVenceEn: Date | null;
  readonly anio: number;
  readonly mes: number;
  /** Sus días y horas, sin bloquear: quien mueve cupo pasa las horas de todos los meses a `bloquearHorasParaCupo` en una sola llamada. */
  readonly horario: readonly DiaYHoraDelHorario[];
}

export interface PagoBloqueado {
  readonly id: string;
  readonly estado: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO';
  readonly metodo: 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA';
  readonly concepto: ConceptoIngreso;
  /** Texto con dos decimales. */
  readonly monto: string;
  readonly claveIdempotencia: string;
}

/**
 * Lo que quedó bloqueado, para decidir sin volver a leer. `pagos` va del que cuenta al que menos (spec 007b, «Notas»): primero el abierto
 * (`PENDIENTE_VERIFICACION` o `CONFIRMADO`, a lo sumo uno por cobro, el índice `pagos_un_abierto_por_cobro`), después los rechazados del más
 * reciente al más antiguo (`registrado_en` y, a igual instante, `id`). Así `pagos[0]` es el pago del que depende la vista aunque el reloj de otra
 * instancia haya dejado un rechazado con un `registrado_en` posterior.
 */
export interface FilasDelCobro {
  readonly alumno: AlumnoBloqueado;
  readonly solicitud: SolicitudBloqueada;
  readonly cobro: CobroBloqueado;
  /** Las `meses` matrículas del cobro, del primer mes al último. */
  readonly matriculas: readonly MatriculaBloqueada[];
  readonly pagos: readonly PagoBloqueado[];
}

/** Las filas de la aprobación y el rechazo (007b): como `FilasDelCobro`, pero la solicitud puede no existir (la renovación de la 010). */
export interface FilasDelPago extends Omit<FilasDelCobro, 'solicitud'> {
  readonly solicitud: SolicitudBloqueada | null;
}

/** Las horas de todos los meses del cobro, para bloquearlas en una sola llamada. */
export function horasDelCobro(filas: Pick<FilasDelCobro, 'matriculas'>): string[] {
  return filas.matriculas.flatMap((matricula) => matricula.horario.map((fila) => fila.horaInicio));
}

/** La matrícula del primer mes del cobro: decide el estado y el plazo de un cobro sin pagar, en el que todos sus meses comparten estado y vencimiento (criterio 22). */
export function primerMesDelCobro(filas: Pick<FilasDelCobro, 'matriculas'>): MatriculaBloqueada {
  const primera = filas.matriculas[0];
  if (!primera) throw new Error('Un cobro sin matrículas.');
  return primera;
}

/** El estado visible de la solicitud de un cobro con sus filas bloqueadas: el del primer mes (su plazo decide el de la reserva y el del nuevo intento, criterio 20). */
export function estadoVisibleDelCobro(
  filas: Pick<FilasDelCobro, 'solicitud' | 'matriculas' | 'pagos'>,
  ahora: Date,
): EstadoSolicitud {
  const primera = primerMesDelCobro(filas);
  return estadoVisible(
    {
      estado_solicitud: filas.solicitud.estado,
      estado_matricula: primera.estado,
      reserva_vence_en: primera.reservaVenceEn,
      estado_ultimo_pago: filas.pagos[0]?.estado ?? null,
      hay_pago_pendiente: filas.pagos.some((pago) => pago.estado === 'PENDIENTE_VERIFICACION'),
      anio: primera.anio,
      mes: primera.mes,
    },
    ahora,
  );
}

interface FilaDelAlumnoDeLaSolicitud {
  alumno_id: string;
  dni: string;
}

/**
 * El DNI del alumno de la solicitud, sin bloquear nada: el dato que necesita el bloqueo consultivo (y el cobro, para calcular el hash de la
 * contraseña inicial antes de abrir la transacción). El DNI de un `CLIENTE` no cambia (un trigger lo impide); el de un alumno se puede corregir
 * (042). `null` si la solicitud no existe en la academia de `tx` o el id no es un UUID.
 */
export async function leerDniDeLaSolicitud(
  tx: TransaccionAcademia,
  solicitudId: string,
): Promise<{ alumnoId: string; dni: string; esCliente: boolean } | null> {
  if (!PATRON_UUID.test(solicitudId)) return null;
  const filas = await tx.cliente.$queryRaw<(FilaDelAlumnoDeLaSolicitud & { estado: string })[]>`
    SELECT a.id::text AS alumno_id, a.dni, a.estado::text AS estado
      FROM solicitudes_inscripcion s
      JOIN alumnos a ON a.academia_id = s.academia_id AND a.id = s.alumno_id
     WHERE s.academia_id = ${tx.academiaId}::uuid AND s.id = ${solicitudId.toLowerCase()}::uuid`;
  const fila = filas[0];
  return fila ? { alumnoId: fila.alumno_id, dni: fila.dni, esCliente: fila.estado === 'CLIENTE' } : null;
}

interface FilaDelCobro {
  id: string;
  solicitud_id: string | null;
  anio: number;
  mes: number;
  meses: number;
  monto_calculado: string;
  monto_ajustado: string | null;
  motivo_ajuste: string | null;
}

/** Lo que la aprobación y el rechazo leen del pago, sin bloquear, antes de bloquear nada. */
export interface DatosDelPagoLeido {
  readonly alumnoId: string;
  readonly dni: string;
  readonly esCliente: boolean;
  /** El cobro del pago; `null` si es el pago de una clase particular (016). */
  readonly cobroId: string | null;
  /** La clase particular del pago (016); `null` si es el pago de un cobro. Uno de los dos, nunca los dos. */
  readonly claseParticularId: string | null;
  readonly solicitudId: string | null;
}

/**
 * El alumno, el cobro y la solicitud del pago `pagoId`, sin bloquear nada (007b): el dato que necesita el bloqueo consultivo del DNI
 * (pago → alumno) y, para quien aprueba, el hash de la contraseña inicial antes de abrir la transacción. El cobro de un pago no cambia, y el
 * DNI de un `CLIENTE` tampoco. `null` si el pago no existe en la academia de `tx` o el id no es un UUID.
 */
export async function leerDatosDelPago(tx: TransaccionAcademia, pagoId: string): Promise<DatosDelPagoLeido | null> {
  if (!PATRON_UUID.test(pagoId)) return null;
  const filas = await tx.cliente.$queryRaw<
    {
      alumno_id: string;
      dni: string;
      estado: string;
      cobro_id: string | null;
      clase_particular_id: string | null;
      solicitud_id: string | null;
    }[]
  >`
    SELECT a.id::text AS alumno_id, a.dni, a.estado::text AS estado, c.id::text AS cobro_id, cp.id::text AS clase_particular_id,
           c.solicitud_id::text AS solicitud_id
      FROM pagos p
      JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
      LEFT JOIN cobros c ON c.academia_id = p.academia_id AND c.id = p.cobro_id
      LEFT JOIN clases_particulares cp ON cp.academia_id = p.academia_id AND cp.id = p.clase_particular_id
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.id = ${pagoId.toLowerCase()}::uuid`;
  const fila = filas[0];
  return fila
    ? {
        alumnoId: fila.alumno_id,
        dni: fila.dni,
        // Quien paga una clase particular no tiene cuenta que crear (DR-2): no hay hash que calcular.
        esCliente: fila.estado === 'CLIENTE' && fila.clase_particular_id === null,
        cobroId: fila.cobro_id,
        claseParticularId: fila.clase_particular_id,
        solicitudId: fila.solicitud_id,
      }
    : null;
}

/**
 * Bloquea, en el orden de la regla, las filas de la solicitud `solicitudId` (que ya existe en la academia, con el alumno `alumnoId` y su `dni`
 * leídos con `leerDniDeLaSolicitud`). Devuelve `null` si algo no coincide (la solicitud o su cobro no existen: quien llama responde 404).
 * No bloquea las horas ni la caja.
 */
export async function bloquearFilasDelCobro(
  tx: TransaccionAcademia,
  entrada: { solicitudId: string; alumnoId: string; dni: string },
): Promise<FilasDelCobro | null> {
  const filas = await bloquearFilas(tx, {
    alumnoId: entrada.alumnoId,
    dni: entrada.dni,
    solicitudId: entrada.solicitudId.toLowerCase(),
    cobroId: null,
  });
  return filas === null || filas.solicitud === null ? null : { ...filas, solicitud: filas.solicitud };
}

/**
 * La variante por pago de `bloquearFilasDelCobro` (007b: aprobación y rechazo), con lo que devolvió `leerDatosDelPago`: el mismo orden
 * (consultivo del DNI → alumno → solicitud, si hay → cobro → matrículas → pagos). Devuelve `null` si algo no coincide o el pago no está entre los de
 * su cobro (quien llama responde 404). No bloquea las horas ni la caja.
 */
export async function bloquearFilasDelPago(
  tx: TransaccionAcademia,
  entrada: { pagoId: string; leido: DatosDelPagoLeido & { cobroId: string } },
): Promise<FilasDelPago | null> {
  const { leido } = entrada;
  const filas = await bloquearFilas(tx, {
    alumnoId: leido.alumnoId,
    dni: leido.dni,
    solicitudId: leido.solicitudId,
    cobroId: leido.cobroId,
  });
  if (filas === null) return null;
  const pagoId = entrada.pagoId.toLowerCase();
  return filas.pagos.some((pago) => pago.id === pagoId) ? filas : null;
}

/**
 * Las filas del cobro y de la verificación, en el orden de la regla: consultivo del DNI → alumno → solicitud (si hay) → cobro → matrículas
 * (todas las del cobro, por id) → pagos. El cobro se busca por su id (el pago) o por su solicitud (el cobro en recepción). `null` si algo no coincide: el
 * DNI (solo de un `CLIENTE`), la solicitud o el cobro. No bloquea las horas ni la caja.
 */
async function bloquearFilas(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; dni: string; solicitudId: string | null; cobroId: string | null },
): Promise<FilasDelPago | null> {
  const { alumnoId, dni, solicitudId, cobroId } = entrada;
  // 1. El bloqueo consultivo del DNI: el mismo del envío de la 005 y de la creación de personal (DT-16).
  await bloquearDnis(tx, [dni]);
  // 2. El alumno. El DNI de un `CLIENTE` decide la contraseña inicial y su cuenta: tiene que ser el leído (un trigger garantiza que no cambia).
  //    El de un alumno puede haberse corregido entre la lectura y este bloqueo (042, criterio 19): lo que importa es el bloqueo de su fila.
  const alumnos = await tx.cliente.$queryRaw<
    {
      id: string;
      dni: string;
      nombres: string;
      apellidos: string;
      estado: AlumnoBloqueado['estado'];
      usuario_id: string | null;
    }[]
  >`
    SELECT id::text AS id, dni, nombres, apellidos, estado::text AS estado, usuario_id::text AS usuario_id
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid
       FOR UPDATE`;
  const alumno = alumnos[0];
  if (!alumno || (alumno.estado === 'CLIENTE' && alumno.dni !== dni)) return null;
  // 3. La solicitud, si el cobro tiene (la renovación de la 010 no la tiene).
  let solicitud: SolicitudBloqueada | null = null;
  if (solicitudId !== null) {
    const solicitudes = await tx.cliente.$queryRaw<{ id: string; codigo: string; estado: EstadoSolicitud }[]>`
      SELECT id::text AS id, codigo, estado::text AS estado FROM solicitudes_inscripcion
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${solicitudId}::uuid AND alumno_id = ${alumnoId}::uuid
         FOR UPDATE`;
    solicitud = solicitudes[0] ?? null;
    if (solicitud === null) return null;
  }
  // 4. Su cobro.
  const cobros = await tx.cliente.$queryRaw<FilaDelCobro[]>`
    SELECT id::text AS id, solicitud_id::text AS solicitud_id, anio::int AS anio, mes::int AS mes, meses::int AS meses,
           monto_calculado::text AS monto_calculado, monto_ajustado::text AS monto_ajustado, motivo_ajuste
      FROM cobros
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
       AND (${cobroId}::uuid IS NULL OR id = ${cobroId}::uuid)
       AND (${solicitudId}::uuid IS NULL OR solicitud_id = ${solicitudId}::uuid)
       AND (${cobroId}::uuid IS NOT NULL OR ${solicitudId}::uuid IS NOT NULL)
       FOR UPDATE`;
  const cobro = cobros[0];
  if (!cobro) return null;
  // 5. Todas las matrículas del cobro, por id.
  const matriculas = await tx.cliente.$queryRaw<
    { id: string; estado: MatriculaBloqueada['estado']; reserva_vence_en: Date | null; anio: number; mes: number }[]
  >`
    SELECT id::text AS id, estado::text AS estado, reserva_vence_en, anio::int AS anio, mes::int AS mes
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND cobro_id = ${cobro.id}::uuid
     ORDER BY id
       FOR UPDATE`;
  if (matriculas.length === 0) return null;
  // 6. Sus pagos: el abierto primero, después los rechazados del más reciente al más antiguo (ver `FilasDelCobro`).
  const pagos = await tx.cliente.$queryRaw<
    {
      id: string;
      estado: PagoBloqueado['estado'];
      metodo: PagoBloqueado['metodo'];
      concepto: PagoBloqueado['concepto'];
      monto: string;
      clave_idempotencia: string;
    }[]
  >`
    SELECT id::text AS id, estado::text AS estado, metodo::text AS metodo, concepto::text AS concepto, monto::text AS monto,
           clave_idempotencia::text AS clave_idempotencia
      FROM pagos
     WHERE academia_id = ${tx.academiaId}::uuid AND cobro_id = ${cobro.id}::uuid
     ORDER BY (estado = 'RECHAZADO'::estado_pago), registrado_en DESC, id DESC
       FOR UPDATE`;
  const horarios = await leerHorariosPorMatricula(
    tx,
    matriculas.map((matricula) => matricula.id),
  );
  return {
    alumno: {
      id: alumno.id,
      dni: alumno.dni,
      nombres: alumno.nombres,
      apellidos: alumno.apellidos,
      estado: alumno.estado,
      usuarioId: alumno.usuario_id,
    },
    solicitud,
    cobro: {
      id: cobro.id,
      solicitudId: cobro.solicitud_id,
      anio: cobro.anio,
      mes: cobro.mes,
      meses: cobro.meses,
      montoCalculado: new Decimal(cobro.monto_calculado),
      montoAjustado: cobro.monto_ajustado === null ? null : new Decimal(cobro.monto_ajustado),
      motivoAjuste: cobro.motivo_ajuste,
    },
    matriculas: matriculas
      .map((matricula) => ({
        id: matricula.id,
        estado: matricula.estado,
        reservaVenceEn: matricula.reserva_vence_en,
        anio: matricula.anio,
        mes: matricula.mes,
        horario: horarios.get(matricula.id) ?? [],
      }))
      .sort((a, b) => a.anio * 12 + a.mes - (b.anio * 12 + b.mes)),
    pagos: pagos.map((pago) => ({
      id: pago.id,
      estado: pago.estado,
      metodo: pago.metodo,
      concepto: pago.concepto,
      monto: pago.monto,
      claveIdempotencia: pago.clave_idempotencia,
    })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Clases particulares (spec 016, criterio 26, DT-13 y DT-18)
// ---------------------------------------------------------------------------------------------------------------------

/** La clase particular tal como quedó bloqueada: lo que decide el cobro, la aprobación y la gestión sin volver a leer. */
export interface ClaseParticularBloqueada {
  readonly id: string;
  readonly alumnoId: string;
  readonly entrenadorId: string;
  /** `AAAA-MM-DD`, la fecha de Lima. */
  readonly fecha: string;
  /** `HH:MM`, la hora de Lima. */
  readonly horaInicio: string;
  readonly duracionMinutos: number;
  /** Soles enteros con IGV incluido; también es el total a cobrar (DT-4). */
  readonly precio: Decimal;
  readonly estado: EstadoClaseParticular;
  readonly creadoEn: Date;
  readonly autorizadaPor: string | null;
  readonly autorizadaEn: Date | null;
}

/** Lo que quedó bloqueado de una clase particular: la persona, la clase y sus pagos (el abierto primero, después los rechazados del más reciente al más antiguo). */
export interface FilasDeLaClase {
  readonly alumno: AlumnoBloqueado;
  readonly clase: ClaseParticularBloqueada;
  readonly pagos: readonly PagoBloqueado[];
}

/**
 * La persona de la clase cambió entre leerla y bloquearla (solo una clase `CREADA` cambia de persona, con un `PATCH` a la vez): quien llama repite la transacción con lo nuevo.
 * Nunca llega a la respuesta: el servicio que bloquea la atrapa.
 */
export class ClaseParticularCambioDePersona extends Error {
  constructor() {
    super('La persona de la clase particular cambió mientras se esperaba su bloqueo.');
    this.name = 'ClaseParticularCambioDePersona';
  }
}

/**
 * Las filas de una clase particular en el orden de la regla (criterio 26): `alumnos` (`FOR UPDATE`, también las `alumnoIdsAdicionales`, por ejemplo la persona nueva de una
 * edición, todas en una sola sentencia ordenada por id) → `clases_particulares` (`FOR UPDATE`) → `pagos` de la clase (`FOR UPDATE`, el abierto primero y después los rechazados del
 * más reciente al más antiguo, como `FilasDelCobro`). La persona de la clase se lee antes sin bloquear (es el dato que necesita el bloqueo del alumno). Devuelve `null` si el id no
 * es un UUID o la clase no existe en la academia de `tx` (quien llama responde 404); lanza `ClaseParticularCambioDePersona` si la persona cambió. No bloquea la caja ni el
 * entrenador. Quien llama ya llamó a `bloquearActorVigente`.
 */
export async function bloquearFilasDeLaClase(
  tx: TransaccionAcademia,
  entrada: { claseId: string; alumnoIdsAdicionales?: readonly string[] },
): Promise<FilasDeLaClase | null> {
  if (!PATRON_UUID.test(entrada.claseId)) return null;
  const claseId = entrada.claseId.toLowerCase();
  // 1. La persona de la clase, sin bloquear.
  const previas = await tx.cliente.$queryRaw<{ alumno_id: string }[]>`
    SELECT alumno_id::text AS alumno_id FROM clases_particulares WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId}::uuid`;
  const previa = previas[0];
  if (!previa) return null;
  const candidatas = [
    ...new Set(
      [previa.alumno_id, ...(entrada.alumnoIdsAdicionales ?? []).filter((id) => PATRON_UUID.test(id))].map((id) =>
        id.toLowerCase(),
      ),
    ),
  ];
  // 2. Las personas, en una sola sentencia y en el orden de `id`.
  const alumnos = await tx.cliente.$queryRaw<
    {
      id: string;
      dni: string;
      nombres: string;
      apellidos: string;
      estado: AlumnoBloqueado['estado'];
      usuario_id: string | null;
    }[]
  >`
    SELECT id::text AS id, dni, nombres, apellidos, estado::text AS estado, usuario_id::text AS usuario_id
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ANY(${candidatas}::uuid[])
     ORDER BY id
       FOR UPDATE`;
  // 3. La clase.
  const clases = await tx.cliente.$queryRaw<
    {
      id: string;
      alumno_id: string;
      entrenador_id: string;
      fecha: string;
      hora_inicio: string;
      duracion_minutos: number;
      precio: string;
      estado: EstadoClaseParticular;
      creado_en: Date;
      autorizada_por: string | null;
      autorizada_en: Date | null;
    }[]
  >`
    SELECT id::text AS id, alumno_id::text AS alumno_id, entrenador_id::text AS entrenador_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
           to_char(hora_inicio, 'HH24:MI') AS hora_inicio, duracion_minutos::int AS duracion_minutos, precio::text AS precio,
           estado::text AS estado, creado_en, autorizada_por::text AS autorizada_por, autorizada_en
      FROM clases_particulares
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${claseId}::uuid
       FOR UPDATE`;
  const clase = clases[0];
  if (!clase) return null;
  const alumno = alumnos.find((fila) => fila.id === clase.alumno_id);
  if (!alumno) throw new ClaseParticularCambioDePersona();
  // 4. Sus pagos: el abierto primero, después los rechazados del más reciente al más antiguo.
  const pagos = await tx.cliente.$queryRaw<
    {
      id: string;
      estado: PagoBloqueado['estado'];
      metodo: PagoBloqueado['metodo'];
      concepto: PagoBloqueado['concepto'];
      monto: string;
      clave_idempotencia: string;
    }[]
  >`
    SELECT id::text AS id, estado::text AS estado, metodo::text AS metodo, concepto::text AS concepto, monto::text AS monto,
           clave_idempotencia::text AS clave_idempotencia
      FROM pagos
     WHERE academia_id = ${tx.academiaId}::uuid AND clase_particular_id = ${claseId}::uuid
     ORDER BY (estado = 'RECHAZADO'::estado_pago), registrado_en DESC, id DESC
       FOR UPDATE`;
  return {
    alumno: {
      id: alumno.id,
      dni: alumno.dni,
      nombres: alumno.nombres,
      apellidos: alumno.apellidos,
      estado: alumno.estado,
      usuarioId: alumno.usuario_id,
    },
    clase: {
      id: clase.id,
      alumnoId: clase.alumno_id,
      entrenadorId: clase.entrenador_id,
      fecha: clase.fecha,
      horaInicio: clase.hora_inicio,
      duracionMinutos: clase.duracion_minutos,
      precio: new Decimal(clase.precio),
      estado: clase.estado,
      creadoEn: clase.creado_en,
      autorizadaPor: clase.autorizada_por,
      autorizadaEn: clase.autorizada_en,
    },
    pagos: pagos.map((pago) => ({
      id: pago.id,
      estado: pago.estado,
      metodo: pago.metodo,
      concepto: pago.concepto,
      monto: pago.monto,
      claveIdempotencia: pago.clave_idempotencia,
    })),
  };
}
