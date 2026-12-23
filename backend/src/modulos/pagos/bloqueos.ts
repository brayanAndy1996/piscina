import type { EstadoClaseParticular, EstadoSolicitud, TipoDescuento } from '@aquagestion/contratos';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { Decimal, type TransaccionAcademia } from '../../infraestructura/prisma';
import type { ConceptoIngreso } from '../caja/movimientos';
import { bloquearDnis } from '../inscripciones/bloqueo-dni';

/**
 * Las filas que toma todo cobro y toda verificación de un pago, en el orden de bloqueos de la regla «Orden de bloqueos con la caja» de la 006
 * y del criterio 19 de la 007 (spec 007, DT-16): después de `bloquearActorVigente` (que va primero, en quien llama), el bloqueo consultivo
 * del DNI (el mismo del envío de la 005 y de la creación de personal), `alumnos`, `solicitudes_inscripcion`, `matriculas` y `pagos`, todas con
 * `FOR UPDATE`. Las clases (`bloquearClasesParaCupo`) y, al final, la caja los toma quien llama, si mueve cupo o dinero. Sin Nest.
 *
 * El pago de una clase particular (spec 016, criterio 26, DT-18) no tiene cuenta que crear, solicitud ni matrícula: `bloquearFilasDeLaClase` toma `alumnos` → `clases_particulares`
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

export interface MatriculaBloqueada {
  readonly id: string;
  readonly estado: 'RESERVADA' | 'VIGENTE' | 'FINALIZADA' | 'CANCELADA';
  readonly reservaVenceEn: Date | null;
  readonly anio: number;
  readonly mes: number;
  readonly precioPlan: Decimal;
  readonly clasesPorMesPlan: number;
  readonly clasesTotales: number;
  readonly montoCalculado: Decimal;
  readonly montoAjustado: Decimal | null;
  readonly motivoAjuste: string | null;
  /** El plan de la matrícula (el elegido): contra él se valida un código de descuento (015, criterio 16). */
  readonly planId: string;
  /** El código aplicado (015, criterio 2), o `null`. */
  readonly descuentoId: string | null;
  /** El tipo y el valor del descuento aplicado, tal como estaban cuando se aplicó; `null` sin descuento. Con `precioPlan`, `clasesPorMesPlan` y `clasesTotales`, lo que necesita `totalACobrar`. */
  readonly descuento: { readonly tipo: TipoDescuento; readonly valor: Decimal } | null;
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
 * (`PENDIENTE_VERIFICACION` o `CONFIRMADO`, a lo sumo uno por el índice `pagos_un_abierto_por_matricula`), después los rechazados del más
 * reciente al más antiguo (`registrado_en` y, a igual instante, `id`). Así `pagos[0]` es el pago del que depende la vista aunque el reloj de otra
 * instancia haya dejado un rechazado con un `registrado_en` posterior.
 */
export interface FilasDelCobro {
  readonly alumno: AlumnoBloqueado;
  readonly solicitud: SolicitudBloqueada;
  readonly matricula: MatriculaBloqueada;
  readonly pagos: readonly PagoBloqueado[];
  /** Las clases de la matrícula, sin bloquear: quien mueve cupo las pasa a `bloquearClasesParaCupo` en una sola llamada. */
  readonly claseIds: readonly string[];
}

/** Las filas de la aprobación y el rechazo (007b): como `FilasDelCobro`, pero la solicitud puede no existir (la renovación de la 010). */
export interface FilasDelPago extends Omit<FilasDelCobro, 'solicitud'> {
  readonly solicitud: SolicitudBloqueada | null;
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

interface FilaDeLaMatricula {
  id: string;
  estado: MatriculaBloqueada['estado'];
  reserva_vence_en: Date | null;
  anio: number;
  mes: number;
  precio_plan: string;
  clases_por_mes_plan: number;
  clases_totales: number;
  monto_calculado: string;
  monto_ajustado: string | null;
  motivo_ajuste: string | null;
  plan_id: string;
  descuento_id: string | null;
  descuento_tipo: TipoDescuento | null;
  descuento_valor: string | null;
}

/** Lo que la aprobación y el rechazo leen del pago, sin bloquear, antes de bloquear nada. */
export interface DatosDelPagoLeido {
  readonly alumnoId: string;
  readonly dni: string;
  readonly esCliente: boolean;
  /** La matrícula del pago; `null` si es el pago de una clase particular (016). */
  readonly matriculaId: string | null;
  /** La clase particular del pago (016); `null` si es el pago de una matrícula. Uno de los dos, nunca los dos. */
  readonly claseParticularId: string | null;
  readonly solicitudId: string | null;
}

/**
 * El alumno, la matrícula y la solicitud del pago `pagoId`, sin bloquear nada (007b): el dato que necesita el bloqueo consultivo del DNI
 * (pago → alumno) y, para quien aprueba, el hash de la contraseña inicial antes de abrir la transacción. La matrícula de un pago no cambia, y el
 * DNI de un `CLIENTE` tampoco. `null` si el pago no existe en la academia de `tx` o el id no es un UUID.
 */
export async function leerDatosDelPago(tx: TransaccionAcademia, pagoId: string): Promise<DatosDelPagoLeido | null> {
  if (!PATRON_UUID.test(pagoId)) return null;
  const filas = await tx.cliente.$queryRaw<
    {
      alumno_id: string;
      dni: string;
      estado: string;
      matricula_id: string | null;
      clase_particular_id: string | null;
      solicitud_id: string | null;
    }[]
  >`
    SELECT a.id::text AS alumno_id, a.dni, a.estado::text AS estado, m.id::text AS matricula_id, cp.id::text AS clase_particular_id,
           m.solicitud_id::text AS solicitud_id
      FROM pagos p
      JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
      LEFT JOIN matriculas m ON m.academia_id = p.academia_id AND m.id = p.matricula_id
      LEFT JOIN clases_particulares cp ON cp.academia_id = p.academia_id AND cp.id = p.clase_particular_id
     WHERE p.academia_id = ${tx.academiaId}::uuid AND p.id = ${pagoId.toLowerCase()}::uuid`;
  const fila = filas[0];
  return fila
    ? {
        alumnoId: fila.alumno_id,
        dni: fila.dni,
        // Quien paga una clase particular no tiene cuenta que crear (DR-2): no hay hash que calcular.
        esCliente: fila.estado === 'CLIENTE' && fila.clase_particular_id === null,
        matriculaId: fila.matricula_id,
        claseParticularId: fila.clase_particular_id,
        solicitudId: fila.solicitud_id,
      }
    : null;
}

/**
 * Bloquea, en el orden de la regla, las filas de la solicitud `solicitudId` (que ya existe en la academia, con el alumno `alumnoId` y su `dni`
 * leídos con `leerDniDeLaSolicitud`). Devuelve `null` si algo no coincide (la solicitud o su matrícula no existen: quien llama responde 404).
 * No bloquea las clases ni la caja.
 */
export async function bloquearFilasDelCobro(
  tx: TransaccionAcademia,
  entrada: { solicitudId: string; alumnoId: string; dni: string },
): Promise<FilasDelCobro | null> {
  const filas = await bloquearFilas(tx, {
    alumnoId: entrada.alumnoId,
    dni: entrada.dni,
    solicitudId: entrada.solicitudId.toLowerCase(),
    matriculaId: null,
  });
  return filas === null || filas.solicitud === null ? null : { ...filas, solicitud: filas.solicitud };
}

/**
 * La variante por pago de `bloquearFilasDelCobro` (007b: aprobación y rechazo), con lo que devolvió `leerDatosDelPago`: el mismo orden
 * (consultivo del DNI → alumno → solicitud, si hay → matrícula → pagos). Devuelve `null` si algo no coincide o el pago no está entre los de su
 * matrícula (quien llama responde 404). No bloquea las clases ni la caja.
 */
export async function bloquearFilasDelPago(
  tx: TransaccionAcademia,
  entrada: { pagoId: string; leido: DatosDelPagoLeido & { matriculaId: string } },
): Promise<FilasDelPago | null> {
  const { leido } = entrada;
  const filas = await bloquearFilas(tx, {
    alumnoId: leido.alumnoId,
    dni: leido.dni,
    solicitudId: leido.solicitudId,
    matriculaId: leido.matriculaId,
  });
  if (filas === null) return null;
  const pagoId = entrada.pagoId.toLowerCase();
  return filas.pagos.some((pago) => pago.id === pagoId) ? filas : null;
}

/**
 * Las cinco filas del cobro y de la verificación, en el orden de la regla: consultivo del DNI → alumno → solicitud (si hay) → matrícula →
 * pagos. La matrícula se busca por su id (el pago) o por su solicitud (el cobro). `null` si algo no coincide: el DNI (solo de un `CLIENTE`), la
 * solicitud o la matrícula. No bloquea las clases ni la caja.
 */
async function bloquearFilas(
  tx: TransaccionAcademia,
  entrada: { alumnoId: string; dni: string; solicitudId: string | null; matriculaId: string | null },
): Promise<FilasDelPago | null> {
  const { alumnoId, dni, solicitudId, matriculaId } = entrada;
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
  // 3. La solicitud, si la matrícula tiene (la renovación de la 010 no la tiene).
  let solicitud: SolicitudBloqueada | null = null;
  if (solicitudId !== null) {
    const solicitudes = await tx.cliente.$queryRaw<{ id: string; codigo: string; estado: EstadoSolicitud }[]>`
      SELECT id::text AS id, codigo, estado::text AS estado FROM solicitudes_inscripcion
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${solicitudId}::uuid AND alumno_id = ${alumnoId}::uuid
         FOR UPDATE`;
    solicitud = solicitudes[0] ?? null;
    if (solicitud === null) return null;
  }
  // 4. Su matrícula.
  const matriculas = await tx.cliente.$queryRaw<FilaDeLaMatricula[]>`
    SELECT id::text AS id, estado::text AS estado, reserva_vence_en, anio::int AS anio, mes::int AS mes, precio_plan::text AS precio_plan,
           clases_por_mes_plan::int AS clases_por_mes_plan, clases_totales::int AS clases_totales,
           monto_calculado::text AS monto_calculado, monto_ajustado::text AS monto_ajustado, motivo_ajuste, plan_id::text AS plan_id,
           descuento_id::text AS descuento_id, descuento_tipo::text AS descuento_tipo, descuento_valor::text AS descuento_valor
      FROM matriculas
     WHERE academia_id = ${tx.academiaId}::uuid AND alumno_id = ${alumnoId}::uuid
       AND (${matriculaId}::uuid IS NULL OR id = ${matriculaId}::uuid)
       AND (${solicitudId}::uuid IS NULL OR solicitud_id = ${solicitudId}::uuid)
       AND (${matriculaId}::uuid IS NOT NULL OR ${solicitudId}::uuid IS NOT NULL)
     ORDER BY id
       FOR UPDATE`;
  const matricula = matriculas[0];
  if (!matricula) return null;
  // 5. Sus pagos: el abierto primero, después los rechazados del más reciente al más antiguo (ver `FilasDelCobro`).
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
     WHERE academia_id = ${tx.academiaId}::uuid AND matricula_id = ${matricula.id}::uuid
     ORDER BY (estado = 'RECHAZADO'::estado_pago), registrado_en DESC, id DESC
       FOR UPDATE`;
  const clases = await tx.cliente.$queryRaw<{ clase_id: string }[]>`
    SELECT clase_id::text AS clase_id FROM matricula_clases
     WHERE academia_id = ${tx.academiaId}::uuid AND matricula_id = ${matricula.id}::uuid
     ORDER BY clase_id`;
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
    matricula: {
      id: matricula.id,
      estado: matricula.estado,
      reservaVenceEn: matricula.reserva_vence_en,
      anio: matricula.anio,
      mes: matricula.mes,
      precioPlan: new Decimal(matricula.precio_plan),
      clasesPorMesPlan: matricula.clases_por_mes_plan,
      clasesTotales: matricula.clases_totales,
      montoCalculado: new Decimal(matricula.monto_calculado),
      montoAjustado: matricula.monto_ajustado === null ? null : new Decimal(matricula.monto_ajustado),
      motivoAjuste: matricula.motivo_ajuste,
      planId: matricula.plan_id,
      descuentoId: matricula.descuento_id,
      descuento:
        matricula.descuento_tipo === null || matricula.descuento_valor === null
          ? null
          : { tipo: matricula.descuento_tipo, valor: new Decimal(matricula.descuento_valor) },
    },
    pagos: pagos.map((pago) => ({
      id: pago.id,
      estado: pago.estado,
      metodo: pago.metodo,
      concepto: pago.concepto,
      monto: pago.monto,
      claveIdempotencia: pago.clave_idempotencia,
    })),
    claseIds: clases.map((fila) => fila.clase_id),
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
