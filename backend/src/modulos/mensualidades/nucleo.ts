import { randomUUID } from 'node:crypto';
import {
  type AjustarMonto,
  type DatosRenovacionComprobante,
  puede,
  type HorarioElegido,
  type NivelNatacion,
  type RespuestaRenovacion,
} from '@aquagestion/contratos';
import type { PinoLogger } from 'nestjs-pino';
import { aDecimal, aTextoMonto, montosIguales } from '../../comun/dinero';
import { hoyEnLima } from '../../comun/fechas';
import type { TransaccionAcademia } from '../../infraestructura/prisma';
import type { Reloj } from '../../infraestructura/reloj';
import { ipParaAuditoria } from '../auditoria';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { bloquearActorVigente } from '../autenticacion/actor-vigente';
import { sinPermiso } from '../autenticacion/errores-de-acceso';
import { bloquearHorasParaCupo } from '../clases';
import { guardarBloqueoSiCorresponde } from '../cuentas/bloqueo';
import { bloquearDnis } from '../inscripciones/bloqueo-dni';
import { claveDeDiaYHora, insertarMatriculasDelCobro, totalDelCobro } from '../matriculas';
import { confirmarPagoEnTransaccion, type CreadorDeCuentas } from '../pagos';
import { cotizarRenovacion } from './dominio/cotizacion';
import { asistioSinPagar } from './sin-pago-por-cobrar';
import { cuposDelHorario, mesesSinLugar } from './cupo-del-horario';
import { horarioOrdenado, mismoHorario } from './dominio/horario';
import { estaEnElRango, mesesDelRango, mesesSinPlan, rachaDeMeses } from './dominio/meses';
import { mesDeTexto, mesEnCurso, primerDiaDelMes, textoDelMes } from './dominio/ventana';
import {
  alumnoInactivo,
  alumnoNoEncontrado,
  claveYaUsada,
  fechaOperacionNoValida,
  mensualidadYaRegistrada,
  mesNoPermitido,
  montoCambioDelCobro,
  montoDistinto,
  numeroOperacionYaUsado,
  planNoDisponible,
  seleccionNoValida,
  sinClasesEnElMes,
} from './errores';
import { sinCupoEnHoras } from '../../comun/errores';
import { validarHorario, validarTotalDeLaRacha } from '../inscripciones/dominio/seleccion';
import { leerPlan } from '../inscripciones/lectura';
import {
  type AlumnoLeido,
  bloquearMatriculasDelAlumno,
  leerAlumno,
  leerPagoDeLaClave,
  leerRespuestaDelPago,
  type PagoDeLaClave,
  registraElMes,
} from './lectura';

/**
 * El registro de una renovación, el mismo para el efectivo y para el comprobante (spec 010a, criterios 6 a 8, 12, 13 y 19; D-03, D-04, D-06, RN-11,
 * RN-28). Sin Nest, dentro de la transacción de quien llama (`conAcademia`). Orden de bloqueos (criterio 13): `bloquearActorVigente` (primera
 * sentencia) → el bloqueo consultivo del DNI → el alumno con `FOR UPDATE` → sus matrículas con `FOR UPDATE`, por id (no hay cobro que bloquear: se crea aquí) → `bloquearHorasParaCupo` con las
 * horas elegidas, en una sola llamada → «ahora», la configuración, la ocupación y las reservas → las escrituras → la caja, al final (solo el efectivo,
 * dentro de `confirmarPagoEnTransaccion`).
 *
 * Desde la 039c se registra una racha de uno a doce meses (`mes` y `meses`) sin ventana: desde M, cualquier día.
 *
 * Orden de las decisiones (criterio 8): el alumno (404) → la clave (200 o `CLAVE_YA_USADA`) → `ALUMNO_INACTIVO` → `MES_NO_PERMITIDO` →
 * `MENSUALIDAD_YA_REGISTRADA` → `PLAN_NO_DISPONIBLE` → `SELECCION_NO_VALIDA` → `SIN_CLASES_EN_EL_MES` (no vale para quien ya asistió sin pagar en M, 043b) → `SIN_CUPO` → `MONTO_CAMBIO` o `MONTO_DISTINTO` → `FECHA_OPERACION_NO_VALIDA` y `NUMERO_OPERACION_YA_USADO` (solo el comprobante) → la caja (solo el efectivo). Ningún rechazo
 * deja nada escrito: quien llama revierte la transacción.
 *
 * Se bloquean todas las matrículas del alumno y no solo las de M y M+1: M sale de «ahora», que se lee después de los bloqueos (DT-10 de la 007).
 */

export interface DependenciasDelRegistro {
  readonly reloj: Reloj;
  readonly usuarios: CreadorDeCuentas;
  readonly registro: PinoLogger;
}

/** Lo que cambia entre las dos rutas. */
export type ViaDelRegistro =
  | { readonly tipo: 'EFECTIVO'; readonly claveIdempotencia: string; readonly montoMostrado: string }
  | {
      readonly tipo: 'COMPROBANTE';
      readonly datos: DatosRenovacionComprobante;
      /** El número de operación normalizado (ya validado por el contrato). */
      readonly numeroNormalizado: string;
      readonly pagoId: string;
      /** La clave del archivo ya guardado en el almacén. */
      readonly comprobanteClave: string;
    };

export interface PedidoDeRenovacion {
  readonly actor: { readonly id: string; readonly versionToken: number };
  readonly ip: string | null;
  readonly alumnoIdPedido: string;
  /** El primer mes de la racha y cuántos meses seguidos (039c). */
  readonly mes: string;
  readonly meses: number;
  readonly planId: string;
  readonly horario: HorarioElegido;
  readonly via: ViaDelRegistro;
  /** El ajuste del total (039, criterio 10), opcional. Quien llama ya comprobó `AJUSTAR_MONTO_COBRO` (`exigirPermisoDeAjuste`). */
  readonly ajuste?: AjustarMonto;
}

export interface ResultadoDelRegistro {
  readonly respuesta: RespuestaRenovacion;
  /** `true` si se creó ahora (201); `false` si ya estaba (200, un reintento con la misma clave). */
  readonly creada: boolean;
}

/** La clave de idempotencia del pedido: la del pago (`pagos_academia_id_clave_idempotencia_key`). */
export function claveDelPedido(via: ViaDelRegistro): string {
  return (via.tipo === 'EFECTIVO' ? via.claveIdempotencia : via.datos.claveIdempotencia).toLowerCase();
}

/** El ajuste de un pedido exige `AJUSTAR_MONTO_COBRO` además de poder cobrar (039, criterios 8 y 10): 403 `SIN_PERMISO`, antes de abrir ninguna transacción. */
export function exigirPermisoDeAjuste(rol: string, ajuste: AjustarMonto | undefined): void {
  if (ajuste !== undefined && !puede(rol, 'AJUSTAR_MONTO_COBRO')) throw sinPermiso();
}

/** ¿El ajuste guardado en el cobro del pago es el de este pedido? Los dos sin ajuste, o el mismo monto y el mismo motivo (039, criterio 11). */
function esElMismoAjuste(pago: PagoDeLaClave, ajuste: AjustarMonto | undefined): boolean {
  if (ajuste === undefined) return pago.montoAjustado === null;
  return (
    pago.montoAjustado !== null &&
    montosIguales(pago.montoAjustado, ajuste.montoAjustado) &&
    pago.motivoAjuste === ajuste.motivo
  );
}

/**
 * ¿El pago de esa clave es el mismo de este pedido? Los mismos datos: el mismo alumno, la misma ruta (efectivo o el mismo método), el mismo mes,
 * plan, horario y monto y, en el comprobante, la misma fecha y el mismo número de operación normalizado. Un pago rechazado nunca se repite: la
 * persona manda otro comprobante con otra clave.
 */
function esElMismoPedido(pago: PagoDeLaClave, alumnoId: string, pedido: PedidoDeRenovacion): boolean {
  const { via } = pedido;
  const comun =
    pago.alumnoId === alumnoId &&
    pago.esDeRenovacion &&
    pago.concepto === 'MENSUALIDAD' &&
    pago.meses === pedido.meses &&
    pago.mes === pedido.mes &&
    pago.planId === pedido.planId.toLowerCase() &&
    mismoHorario(pago.horario, pedido.horario) &&
    esElMismoAjuste(pago, pedido.ajuste);
  if (!comun) return false;
  if (via.tipo === 'EFECTIVO') {
    return pago.metodo === 'EFECTIVO' && pago.estado === 'CONFIRMADO' && montosIguales(pago.monto, via.montoMostrado);
  }
  return (
    pago.metodo === via.datos.metodo &&
    pago.estado !== 'RECHAZADO' &&
    montosIguales(pago.monto, via.datos.monto) &&
    pago.fechaOperacion === via.datos.fechaOperacion &&
    pago.numeroOperacionNormalizado === via.numeroNormalizado
  );
}

/**
 * La decisión de la clave de idempotencia (criterio 12), sin bloquear: la respuesta repetida (200) si el pago de esa clave es el mismo pedido,
 * `CLAVE_YA_USADA` si no, y `null` si la clave es nueva. Sirve para la lectura corta del comprobante y para la transacción de escritura.
 */
export async function decidirLaClave(
  tx: TransaccionAcademia,
  pedido: PedidoDeRenovacion,
  alumnoId: string,
): Promise<RespuestaRenovacion | null> {
  const pago = await leerPagoDeLaClave(tx, claveDelPedido(pedido.via));
  if (pago === null) return null;
  if (!esElMismoPedido(pago, alumnoId, pedido)) throw claveYaUsada();
  return leerRespuestaDelPago(tx, pago.id, true);
}

/** El alumno con `FOR UPDATE` (después del bloqueo consultivo): 404 si dejó de existir o es un `CLIENTE`. */
export async function bloquearAlumno(tx: TransaccionAcademia, alumnoId: string): Promise<AlumnoLeido> {
  const filas = await tx.cliente.$queryRaw<
    {
      id: string;
      dni: string;
      nombres: string;
      apellidos: string;
      nivel: NivelNatacion;
      estado: AlumnoLeido['estado'];
    }[]
  >`
    SELECT id::text AS id, dni, nombres, apellidos, nivel::text AS nivel, estado::text AS estado
      FROM alumnos
     WHERE academia_id = ${tx.academiaId}::uuid AND id = ${alumnoId}::uuid
       FOR UPDATE`;
  const alumno = filas[0];
  if (!alumno || alumno.estado === 'CLIENTE') throw alumnoNoEncontrado();
  return alumno;
}

export async function registrarRenovacion(
  tx: TransaccionAcademia,
  deps: DependenciasDelRegistro,
  pedido: PedidoDeRenovacion,
): Promise<ResultadoDelRegistro> {
  const { via } = pedido;
  // 1. El actor sigue vigente: 401 antes que cualquier 404 o 409.
  await bloquearActorVigente(
    tx,
    { id: pedido.actor.id, versionToken: pedido.actor.versionToken },
    { registro: deps.registro, ip: pedido.ip },
  );
  // 2. El alumno (404 con un id que no es UUID, inexistente, de otra academia o de un `CLIENTE`): lectura sin bloqueo, que da el DNI del consultivo.
  const previo = await leerAlumno(tx, pedido.alumnoIdPedido);
  await bloquearDnis(tx, [previo.dni]);
  // 3. El alumno con `FOR UPDATE`.
  const alumno = await bloquearAlumno(tx, previo.id);
  // 4. La clave de idempotencia (criterio 12): decide 200 o 409 antes de todo lo demás, también con la caja cerrada.
  const repetida = await decidirLaClave(tx, pedido, alumno.id);
  if (repetida !== null) return { respuesta: repetida, creada: false };
  // 5. Sus matrículas con `FOR UPDATE`, por id.
  const matriculas = await bloquearMatriculasDelAlumno(tx, alumno.id);
  // 6. Las horas elegidas, en una sola llamada y antes de contar o escribir: quien las tuvo antes ya terminó.
  const horario = horarioOrdenado(pedido.horario);
  const cupos = await bloquearHorasParaCupo(
    tx,
    horario.map((fila) => fila.horaInicio),
  );
  // 7. «Ahora», después de todos los bloqueos (DT-10 de la 007): toda decisión de la transacción usa este instante.
  const ahora = deps.reloj.ahora();
  const hoy = hoyEnLima(ahora);
  const enCurso = mesEnCurso(ahora);

  if (alumno.estado === 'INACTIVO') throw alumnoInactivo();

  // La racha (039c, criterio 29): su primer mes de M a M+12 y ninguno de sus meses ya registrado (pagado o en verificación).
  const racha = rachaDeMeses(pedido.mes, pedido.meses);
  const textos = racha.map(textoDelMes);
  const registrados = new Set(matriculas.filter(registraElMes).map((m) => textoDelMes(m)));
  if (!estaEnElRango(pedido.mes, ahora)) {
    throw mesNoPermitido(mesesDelRango(ahora).filter((mes) => !registrados.has(mes)));
  }
  const repetidos = textos.filter((mes) => registrados.has(mes));
  if (repetidos.length > 0) throw mensualidadYaRegistrada(repetidos);
  const esMesFuturo = pedido.mes !== enCurso;

  // El plan (criterio 4, DT-5; 039c): activo, para el nivel actual del alumno y elegible en todos los meses de la racha.
  const plan = await leerPlan(tx, pedido.planId);
  const faltan = mesesSinPlan(plan, alumno.nivel, textos, ahora);
  if (plan === null || faltan === null) throw planNoDisponible();
  if (faltan.length > 0) throw planNoDisponible(pedido.meses >= 2 ? faltan : undefined);

  // El monto (039, criterios 4 y 10): el precio del plan por los meses hacia arriba al sol entero o, si viene el ajuste, el monto ajustado.
  const { ajuste } = pedido;
  const montoAjustado = ajuste === undefined ? null : aDecimal(ajuste.montoAjustado);
  const total = totalDelCobro({ precioPlan: aDecimal(plan.precio), meses: pedido.meses, montoAjustado });
  const errores = [
    ...validarHorario(plan, pedido.horario, 'horario'),
    ...validarTotalDeLaRacha(total, pedido.meses, 'meses'),
  ];
  if (errores.length > 0) throw seleccionNoValida(errores);
  const cotizacion = cotizarRenovacion(plan, pedido.horario, pedido.mes, ahora, pedido.meses);
  // Sin clases por delante no se cobra, salvo a quien ya asistió sin pagar este mes (043b, criterio 35).
  if (cotizacion.clasesRestantes === 0 && !(await asistioSinPagar(tx, alumno.id, pedido.mes, ahora))) {
    throw sinClasesEnElMes();
  }

  // El cupo (criterio 9, DT-4; 038b; 039c, criterios 31 y 34): el de cada día y hora en cada mes; en un mes futuro aparta el lugar de los titulares de prioridad y le devuelve al alumno el suyo. Todo o nada.
  const { libres, titulares } = await cuposDelHorario(tx, {
    renovacion: true,
    alumnoId: alumno.id,
    meses: racha,
    mesEnCurso: mesDeTexto(enCurso),
    ahora,
    horario: pedido.horario,
    cupos,
    propias: new Map(),
  });
  const sinLugar = pedido.horario.flatMap((fila) => {
    const meses = mesesSinLugar(libres.get(claveDeDiaYHora(fila.diaSemana, fila.horaInicio)), racha);
    return meses.length === 0 ? [] : [{ ...fila, ...(pedido.meses >= 2 ? { meses } : {}) }];
  });
  if (sinLugar.length > 0) throw sinCupoEnHoras(sinLugar);
  const conPrioridad = horario.filter((fila) =>
    titulares.some((delMes) => delMes.has(claveDeDiaYHora(fila.diaSemana, fila.horaInicio))),
  );

  if (via.tipo === 'EFECTIVO') {
    if (!montosIguales(via.montoMostrado, total)) throw montoCambioDelCobro(aTextoMonto(total));
  } else {
    if (!montosIguales(via.datos.monto, total)) throw montoDistinto(aTextoMonto(total));
    // La fecha de la operación (DR-1; 039c, criterio 39): ni futura ni anterior al día 1 del mes en curso.
    const primerDia = primerDiaDelMes(mesDeTexto(enCurso));
    if (via.datos.fechaOperacion > hoy || via.datos.fechaOperacion < primerDia) throw fechaOperacionNoValida();
    // El número de operación sin duplicados entre los pagos abiertos del mismo método (DR-9 de 007). El índice único lo vuelve a decidir
    // si dos renovaciones de alumnos distintos llegan a la vez (cada una tiene su propio bloqueo del alumno).
    const usados = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM pagos
       WHERE academia_id = ${tx.academiaId}::uuid AND metodo = ${via.datos.metodo}::metodo_pago
         AND numero_operacion_normalizado = ${via.numeroNormalizado}
         AND estado IN ('PENDIENTE_VERIFICACION'::estado_pago, 'CONFIRMADO'::estado_pago)
       LIMIT 1`;
    if (usados.length > 0) throw numeroOperacionYaUsado();
  }

  // Pagar no reactiva (043a, criterio 11): el comprobante deja el pago en revisión, que por sí solo abriría la cuenta; si a esta persona le toca estar bloqueada, el bloqueo se guarda antes. El efectivo lo
  // guarda la confirmación del pago (`confirmarPagoEnTransaccion`).
  if (via.tipo === 'COMPROBANTE') await guardarBloqueoSiCorresponde(tx, alumno.id, ahora);

  // Escrituras: el cobro (sin solicitud), sus matrículas `RESERVADA` sin vencimiento, una por mes (DT-2, RN-28), y su horario. El dinero y el ajuste son del cobro (039b).
  const cobroId = randomUUID();
  const [primero] = racha;
  if (!primero) throw new Error('Una racha sin meses.');
  await tx.cliente.$executeRaw`
    INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, monto_ajustado, motivo_ajuste,
                        ajustado_por, ajustado_en, creado_en, actualizado_en)
    VALUES (${cobroId}::uuid, ${tx.academiaId}::uuid, ${alumno.id}::uuid, ${plan.id}::uuid, ${primero.anio}::smallint, ${primero.mes}::smallint,
            ${pedido.meses}::smallint, ${aDecimal(plan.precio)}::numeric(10,2), ${aDecimal(cotizacion.monto)}::numeric(10,2),
            ${montoAjustado === null ? null : aTextoMonto(montoAjustado)}::numeric(10,2), ${ajuste?.motivo ?? null},
            ${ajuste === undefined ? null : pedido.actor.id}::uuid, ${ajuste === undefined ? null : ahora}::timestamptz,
            ${ahora}::timestamptz, ${ahora}::timestamptz)`;
  const [matriculaId] = await insertarMatriculasDelCobro(tx, {
    cobroId,
    alumnoId: alumno.id,
    planId: plan.id,
    meses: racha,
    inicioDelPrimero: esMesFuturo ? primerDiaDelMes(primero) : hoy,
    clasesTotales: cotizacion.clasesTotales,
    reservaVenceEn: null,
    horario,
    nivel: alumno.nivel,
    ahora,
  });
  if (!matriculaId) throw new Error('La renovación no creó ninguna matrícula.');

  let pagoId: string;
  if (via.tipo === 'EFECTIVO') {
    // El ingreso en la caja abierta de hoy (la caja se bloquea al final), el ticket, la matrícula `VIGENTE` y, si es de M, el alumno `ALUMNO_ACTIVO`.
    pagoId = randomUUID();
    await confirmarPagoEnTransaccion(
      tx,
      deps.usuarios,
      {
        pagoId,
        alumnoId: alumno.id,
        cobroId,
        solicitudId: null,
        concepto: 'MENSUALIDAD',
        metodo: 'EFECTIVO',
        monto: total,
        claveHash: null,
        actor: { id: pedido.actor.id },
        ip: pedido.ip,
        nuevo: { claveIdempotencia: claveDelPedido(via) },
      },
      ahora,
    );
  } else {
    // El pago pendiente: sin caja (el Yape entra al verificarlo, D-04) y sin cambiar el estado del alumno.
    pagoId = via.pagoId;
    await tx.cliente.$executeRaw`
      INSERT INTO pagos (id, academia_id, alumno_id, cobro_id, concepto, metodo, estado, monto, numero_operacion,
                         numero_operacion_normalizado, fecha_operacion, comprobante_clave, ip_origen, registrado_por,
                         registrado_en, clave_idempotencia, creado_en, actualizado_en)
      VALUES (${pagoId}::uuid, ${tx.academiaId}::uuid, ${alumno.id}::uuid, ${cobroId}::uuid,
              'MENSUALIDAD'::concepto_movimiento_caja, ${via.datos.metodo}::metodo_pago, 'PENDIENTE_VERIFICACION'::estado_pago,
              ${aTextoMonto(total)}::numeric, ${via.datos.numeroOperacion}, ${via.numeroNormalizado}, ${via.datos.fechaOperacion}::date,
              ${via.comprobanteClave}, ${ipParaAuditoria(pedido.ip)}::inet, ${pedido.actor.id}::uuid,
              ${ahora}::timestamptz, ${claveDelPedido(via)}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)`;
  }
  // La auditoría de la renovación (DT-18): quién eligió el mes, el plan, el horario y la prioridad. Sin DNI, nombres ni datos médicos.
  await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
    actorTipo: 'USUARIO',
    actorId: pedido.actor.id,
    accion: 'RENOVACION_REGISTRADA',
    entidad: 'matricula',
    entidadId: matriculaId,
    datosDespues: {
      mes: pedido.mes,
      // En un cobro de varios meses, también el periodo (039c): con uno solo, `mes` ya lo dice.
      ...(pedido.meses >= 2 ? { periodo: cotizacion.periodo } : {}),
      planId: plan.id,
      horario,
      clasesTotales: cotizacion.clasesTotales,
      montoCalculado: cotizacion.monto,
      total: aTextoMonto(total),
      metodo: via.tipo === 'EFECTIVO' ? 'EFECTIVO' : via.datos.metodo,
      conPrioridad,
    },
    ip: pedido.ip,
  });
  // El ajuste hecho al renovar queda como el de una solicitud, sobre el cobro (007; 039, criterios 10 y 13; 039b): lo lee R13. Antes no había ajuste y el total era el calculado.
  if (ajuste !== undefined) {
    await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
      actorTipo: 'USUARIO',
      actorId: pedido.actor.id,
      accion: 'MATRICULA_MONTO_AJUSTADO',
      entidad: 'cobro',
      entidadId: cobroId,
      motivo: ajuste.motivo,
      datosAntes: { montoAjustado: null, total: cotizacion.monto },
      datosDespues: { montoAjustado: aTextoMonto(total), total: aTextoMonto(total) },
      ip: pedido.ip,
    });
  }
  return { respuesta: await leerRespuestaDelPago(tx, pagoId, false), creada: true };
}
