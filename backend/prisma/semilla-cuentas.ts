// Las cuentas de ejemplo de pagos pendientes de `delfines` (spec 043a, criterio 21, y 043b, criterio 39), inventadas: una con aviso, una bloqueada, una por reactivar y una con permiso para asistir sin pagar. Cada una es un alumno con su cuenta (usuario y contraseña = DNI, con el
// cambio obligatorio, como las que crea un pago), su QR y su horario de martes y jueves a las 18:00 (Básico), con el plan de 2 veces por semana. Las fechas salen de `calendarioDeLasCuentas` y `fechasDeAsistenciaSinPago` (desde «hoy» en Lima). Como el
// resto de la semilla, solo agrega lo que falta (cada una se reconoce por su DNI) y no deja auditoría. `tiburones` queda sin ellas. El permiso es del mes en que se siembra: en los meses siguientes ya no vale.
import { DENOMINACIONES, sumarDesglose, type Desglose } from '@aquagestion/contratos';
import { randomUUID } from 'node:crypto';
import { type crearClienteDelDueno, enAcademia } from '../src/cli/conexion';
import { calendarioDeLasCuentas, fechasDeAsistenciaSinPago, TOPE_DE_EJEMPLO } from '../src/cli/cuentas-de-ejemplo';
import { aTextoMonto } from '../src/comun/dinero';
import { hoyEnLima } from '../src/comun/fechas';
import { Decimal } from '../src/infraestructura/prisma';
import { hashearClave } from '../src/infraestructura/seguridad/claves';
import { nuevoTokenQr } from '../src/modulos/alumnos/dominio/token-qr';
import { instanteEnLima } from '../src/modulos/asistencia/dominio/ventana';
import { calcularDiferencia, calcularResumen } from '../src/modulos/caja/dominio/esperado';
import { totalDelCobro } from '../src/modulos/matriculas/dominio/cobro';
import {
  type MesDeCalendario,
  mesAnterior,
  mesDeTexto,
  primerDiaDelMes,
  ultimoDiaDelMes,
} from '../src/modulos/mensualidades/dominio/ventana';

type Cliente = ReturnType<typeof crearClienteDelDueno>;
type Transaccion = Parameters<Parameters<typeof enAcademia>[2]>[0];

const PLAN = '2 veces por semana';
/** Martes y jueves a las 18:00: las clases de Básico de ese plan. */
const DIAS = [2, 4];
const HORA = '18:00';
const SECRETARIA = '10000002';

export const CUENTAS_DE_EJEMPLO = {
  conAviso: { dni: '20000008', nombres: 'Andrea', apellidos: 'Flores Díaz', fechaNacimiento: '1995-02-14' },
  bloqueada: { dni: '20000009', nombres: 'Bruno', apellidos: 'García León', fechaNacimiento: '1990-06-23' },
  porReactivar: { dni: '20000010', nombres: 'Carla', apellidos: 'Herrera Poma', fechaNacimiento: '1997-10-08' },
} as const;

/** 043b: la que puede asistir sin pagar este mes. Pagó el mes anterior. */
export const ALUMNA_CON_PERMISO = {
  dni: '20000011',
  nombres: 'Diana',
  apellidos: 'Ibáñez Rojas',
  fechaNacimiento: '1993-04-17',
} as const;

/** La caja de la secretaria donde entró el efectivo de la cuenta por reactivar: cerrada y cuadrada. Claves fijas. */
const CAJA_DEL_PAGO = {
  montoInicial: '50.00',
  recibidoPor: 'Carmen Salazar',
  claveDeLaCaja: '043a0001-0000-4000-8000-000000000001',
  claveDelPago: '043a0001-0000-4000-8000-000000000002',
  claveDelCierre: '043a0001-0000-4000-8000-000000000003',
} as const;

const DESGLOSE_EN_CERO: Desglose = {
  moneda010: 0,
  moneda020: 0,
  moneda050: 0,
  moneda1: 0,
  moneda2: 0,
  moneda5: 0,
  billete10: 0,
  billete20: 0,
  billete50: 0,
  billete100: 0,
  billete200: 0,
};

interface Plan {
  readonly id: string;
  readonly precio: string;
  readonly clasesPorMes: number;
}

interface Contexto {
  readonly tx: Transaccion;
  readonly academiaId: string;
  readonly plan: Plan;
  readonly ahora: Date;
}

type Persona = (typeof CUENTAS_DE_EJEMPLO)[keyof typeof CUENTAS_DE_EJEMPLO] | typeof ALUMNA_CON_PERMISO;

/** `true` si ya hay un alumno o un usuario con ese DNI: entonces no se toca nada. */
async function yaExiste({ tx, academiaId }: Contexto, dni: string): Promise<boolean> {
  const filas = await tx.$queryRaw<{ existe: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM alumnos WHERE academia_id = ${academiaId}::uuid AND dni = ${dni})
        OR EXISTS (SELECT 1 FROM usuarios WHERE academia_id = ${academiaId}::uuid AND dni = ${dni}) AS existe`;
  return filas[0]?.existe === true;
}

/** El usuario, el alumno (con su QR) y la ficha médica. Devuelve el id del alumno. */
async function crearAlumnoConCuenta(
  { tx, academiaId, ahora }: Contexto,
  persona: Persona,
  claveHash: string,
  estado: 'ALUMNO_ACTIVO' | 'ALUMNO_VENCIDO',
): Promise<string> {
  const usuarios = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave, estado, version_token, intentos_fallidos, creado_en, actualizado_en)
    VALUES (gen_random_uuid(), ${academiaId}::uuid, ${persona.dni}, ${persona.nombres}, ${persona.apellidos}, 'ALUMNO'::rol_usuario, ${claveHash}, true,
            'ACTIVO'::estado_usuario, 0, 0, ${ahora}::timestamptz, ${ahora}::timestamptz)
    RETURNING id::text AS id`;
  const alumnos = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, usuario_id, qr_token, qr_generado_en, creado_en, actualizado_en)
    VALUES (gen_random_uuid(), ${academiaId}::uuid, ${persona.dni}, ${persona.nombres}, ${persona.apellidos}, ${persona.fechaNacimiento}::date, '987000111',
            'BASICO'::nivel_natacion, ${estado}::estado_alumno, ${usuarios[0]!.id}::uuid, ${nuevoTokenQr()}, ${ahora}::timestamptz, ${ahora}::timestamptz, ${ahora}::timestamptz)
    RETURNING id::text AS id`;
  const alumnoId = alumnos[0]!.id;
  await tx.$executeRaw`
    INSERT INTO fichas_medicas (alumno_id, academia_id, tipo_sangre, contacto_emergencia_nombre, contacto_emergencia_telefono, creado_en, actualizado_en)
    VALUES (${alumnoId}::uuid, ${academiaId}::uuid, 'O_POSITIVO'::tipo_sangre, 'Contacto de ejemplo', '987000222', ${ahora}::timestamptz, ${ahora}::timestamptz)`;
  return alumnoId;
}

/**
 * Un cobro de un mes y su matrícula `VIGENTE` con su horario. `creadaEn` es cuándo se escribió (la de la liberada, antes de liberarse).
 */
async function crearMes(
  { tx, academiaId, plan, ahora }: Contexto,
  alumnoId: string,
  mes: MesDeCalendario,
  creadaEn: Date,
): Promise<{ cobroId: string; matriculaId: string; monto: string }> {
  const monto = totalDelCobro({ precioPlan: new Decimal(plan.precio), meses: 1 }).toFixed(2);
  const hoy = hoyEnLima(ahora);
  // El mes en curso empieza hoy y los demás, el día 1.
  const primero = primerDiaDelMes(mes);
  const inicio = hoy.slice(0, 7) === primero.slice(0, 7) ? hoy : primero;
  const cobros = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
    VALUES (gen_random_uuid(), ${academiaId}::uuid, ${alumnoId}::uuid, ${plan.id}::uuid, ${mes.anio}::smallint, ${mes.mes}::smallint, 1,
            ${plan.precio}::numeric(10,2), ${monto}::numeric(10,2), ${creadaEn}::timestamptz, ${creadaEn}::timestamptz)
    RETURNING id::text AS id`;
  const cobroId = cobros[0]!.id;
  const matriculas = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas, estado, reserva_vence_en, creado_en, actualizado_en)
    VALUES (gen_random_uuid(), ${academiaId}::uuid, ${alumnoId}::uuid, ${plan.id}::uuid, ${cobroId}::uuid, ${mes.anio}::smallint, ${mes.mes}::smallint, ${inicio}::date,
            ${ultimoDiaDelMes(mes)}::date, ${plan.clasesPorMes}::smallint, 0, 'VIGENTE'::estado_matricula, NULL, ${creadaEn}::timestamptz, ${creadaEn}::timestamptz)
    RETURNING id::text AS id`;
  const matriculaId = matriculas[0]!.id;
  // Antes de cerrar la matrícula: el horario de una matrícula cerrada no cambia.
  await tx.$executeRaw`
    INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
    SELECT ${academiaId}::uuid, ${matriculaId}::uuid, dia, ${HORA}::time(0), 'BASICO'::nivel_natacion FROM unnest(${DIAS}::smallint[]) AS dia`;
  return { cobroId, matriculaId, monto };
}

async function finalizar({ tx, academiaId }: Contexto, matriculaId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE matriculas SET estado = 'FINALIZADA'::estado_matricula WHERE academia_id = ${academiaId}::uuid AND id = ${matriculaId}::uuid`;
}

async function sembrarConAviso(contexto: Contexto, claveHash: string): Promise<boolean> {
  const persona = CUENTAS_DE_EJEMPLO.conAviso;
  if (await yaExiste(contexto, persona.dni)) return false;
  const { conAviso } = calendarioDeLasCuentas(contexto.ahora);
  const alumnoId = await crearAlumnoConCuenta(contexto, persona, claveHash, 'ALUMNO_VENCIDO');
  const creadaEn = new Date(conAviso.liberadaEn.getTime() - 60 * 60 * 1000);
  const { matriculaId } = await crearMes(contexto, alumnoId, conAviso.mes, creadaEn);
  // «Liberar meses»: un disparador toma `liberada_en` de `actualizado_en` al pasar de `VIGENTE` a `CANCELADA`.
  await contexto.tx.$executeRaw`
    UPDATE matriculas SET estado = 'CANCELADA'::estado_matricula, actualizado_en = ${conAviso.liberadaEn}::timestamptz
     WHERE academia_id = ${contexto.academiaId}::uuid AND id = ${matriculaId}::uuid`;
  return true;
}

async function sembrarBloqueada(contexto: Contexto, claveHash: string): Promise<boolean> {
  const persona = CUENTAS_DE_EJEMPLO.bloqueada;
  if (await yaExiste(contexto, persona.dni)) return false;
  const { bloqueada } = calendarioDeLasCuentas(contexto.ahora);
  const alumnoId = await crearAlumnoConCuenta(contexto, persona, claveHash, 'ALUMNO_VENCIDO');
  const { matriculaId } = await crearMes(contexto, alumnoId, bloqueada.mes, contexto.ahora);
  await finalizar(contexto, matriculaId);
  return true;
}

/** `'SIN_CAJA'` si la secretaria tiene una caja abierta: el efectivo necesita la suya y no se toca la que alguien abrió. */
async function sembrarPorReactivar(
  contexto: Contexto,
  claveHash: string,
  secretariaId: string,
): Promise<'CREADA' | 'EXISTIA' | 'SIN_CAJA'> {
  const persona = CUENTAS_DE_EJEMPLO.porReactivar;
  if (await yaExiste(contexto, persona.dni)) return 'EXISTIA';
  const { tx, academiaId, ahora } = contexto;
  const { porReactivar } = calendarioDeLasCuentas(ahora);
  const cajas = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO cajas (id, academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, creado_en, actualizado_en)
    VALUES (gen_random_uuid(), ${academiaId}::uuid, ${hoyEnLima(ahora)}::date, 'ABIERTA'::estado_caja, ${CAJA_DEL_PAGO.montoInicial}::numeric, ${secretariaId}::uuid,
            ${ahora}::timestamptz, ${CAJA_DEL_PAGO.claveDeLaCaja}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)
    ON CONFLICT DO NOTHING
    RETURNING id::text AS id`;
  const caja = cajas[0];
  if (!caja) return 'SIN_CAJA';

  const alumnoId = await crearAlumnoConCuenta(contexto, persona, claveHash, 'ALUMNO_ACTIVO');
  const viejo = await crearMes(contexto, alumnoId, porReactivar.mesAnteriorAlBloqueo, ahora);
  await finalizar(contexto, viejo.matriculaId);
  await tx.$executeRaw`
    INSERT INTO bloqueos_cuenta (academia_id, alumno_id, bloqueada_desde, pagado_hasta, creado_en)
    VALUES (${academiaId}::uuid, ${alumnoId}::uuid, ${porReactivar.bloqueadaDesde}::date, ${porReactivar.pagadoHasta}::date, ${ahora}::timestamptz)`;

  // El pago del mes en curso: en efectivo, en la caja de la secretaria, con su movimiento (un trigger exige los dos) y su ticket.
  const { cobroId, monto } = await crearMes(contexto, alumnoId, porReactivar.mesPagado, ahora);
  const pagoId = randomUUID();
  await tx.$executeRaw`
    INSERT INTO movimientos_caja (id, academia_id, caja_id, numero, tipo, concepto, metodo, monto, alumno_id, pago_id, registrado_por, registrado_en)
    VALUES (gen_random_uuid(), ${academiaId}::uuid, ${caja.id}::uuid, 1, 'INGRESO'::tipo_movimiento_caja, 'MENSUALIDAD'::concepto_movimiento_caja,
            'EFECTIVO'::metodo_pago, ${monto}::numeric, ${alumnoId}::uuid, ${pagoId}::uuid, ${secretariaId}::uuid, ${ahora}::timestamptz)`;
  await tx.$executeRaw`
    INSERT INTO pagos (id, academia_id, alumno_id, cobro_id, concepto, metodo, estado, monto, registrado_por, verificado_por, registrado_en, verificado_en, numero_ticket,
                       clave_idempotencia, creado_en, actualizado_en)
    SELECT ${pagoId}::uuid, ${academiaId}::uuid, ${alumnoId}::uuid, ${cobroId}::uuid, 'MENSUALIDAD'::concepto_movimiento_caja, 'EFECTIVO'::metodo_pago,
           'CONFIRMADO'::estado_pago, ${monto}::numeric, ${secretariaId}::uuid, ${secretariaId}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz,
           (SELECT coalesce(max(numero_ticket), 0) + 1 FROM pagos WHERE academia_id = ${academiaId}::uuid), ${CAJA_DEL_PAGO.claveDelPago}::uuid,
           ${ahora}::timestamptz, ${ahora}::timestamptz`;

  await cerrarCaja(contexto, caja.id, secretariaId, monto);
  return 'CREADA';
}

/** El cierre cuadrado de la caja del pago: las cuentas son las del dominio (la misma función que la API). */
async function cerrarCaja(
  { tx, academiaId, ahora }: Contexto,
  cajaId: string,
  secretariaId: string,
  monto: string,
): Promise<void> {
  const resumen = calcularResumen({
    montoInicial: new Decimal(CAJA_DEL_PAGO.montoInicial),
    movimientos: [{ tipo: 'INGRESO', metodo: 'EFECTIVO', monto: new Decimal(monto) }],
  });
  const d = desgloseDe(resumen.esperado.efectivo);
  const declarado = new Decimal(sumarDesglose(d));
  const { diferencia } = calcularDiferencia(declarado, resumen.esperado.efectivo);
  await tx.$executeRaw`
    INSERT INTO cierres_caja (id, academia_id, caja_id, numero, movimientos_hasta, monto_inicial, ingresos_efectivo, ingresos_yape, ingresos_transferencia, egresos_efectivo,
                              esperado_efectivo, monto_declarado, diferencia, observacion, tardio, cerrado_por, cerrado_en, clave_idempotencia, creado_en, moneda_010,
                              moneda_020, moneda_050, moneda_1, moneda_2, moneda_5, billete_10, billete_20, billete_50, billete_100, billete_200, declarado_yape,
                              declarado_transferencia, diferencia_yape, diferencia_transferencia, recibido_por)
    VALUES (gen_random_uuid(), ${academiaId}::uuid, ${cajaId}::uuid, 1, 1, ${aTextoMonto(CAJA_DEL_PAGO.montoInicial)}::numeric,
            ${aTextoMonto(resumen.ingresos.efectivo)}::numeric, ${aTextoMonto(resumen.ingresos.yape)}::numeric, ${aTextoMonto(resumen.ingresos.transferencia)}::numeric,
            ${aTextoMonto(resumen.egresos.efectivo)}::numeric, ${aTextoMonto(resumen.esperado.efectivo)}::numeric, ${aTextoMonto(declarado)}::numeric,
            ${aTextoMonto(diferencia)}::numeric, NULL, false, ${secretariaId}::uuid, ${ahora}::timestamptz, ${CAJA_DEL_PAGO.claveDelCierre}::uuid, ${ahora}::timestamptz,
            ${d.moneda010}::smallint, ${d.moneda020}::smallint, ${d.moneda050}::smallint, ${d.moneda1}::smallint, ${d.moneda2}::smallint, ${d.moneda5}::smallint,
            ${d.billete10}::smallint, ${d.billete20}::smallint, ${d.billete50}::smallint, ${d.billete100}::smallint, ${d.billete200}::smallint,
            ${aTextoMonto(resumen.ingresos.yape)}::numeric, ${aTextoMonto(resumen.ingresos.transferencia)}::numeric, 0, 0, ${CAJA_DEL_PAGO.recibidoPor})`;
  await tx.$executeRaw`
    UPDATE cajas SET estado = 'CERRADA'::estado_caja, actualizado_en = ${ahora}::timestamptz WHERE academia_id = ${academiaId}::uuid AND id = ${cajaId}::uuid`;
}

/**
 * La alumna con permiso (043b): pagó el mes anterior, tiene permiso este mes y, si el calendario ya dio alguna clase de su horario, las asistió sin pagar (pendientes de avisar).
 */
async function sembrarConPermiso(contexto: Contexto, claveHash: string, secretariaId: string): Promise<boolean> {
  if (await yaExiste(contexto, ALUMNA_CON_PERMISO.dni)) return false;
  const { tx, academiaId, ahora } = contexto;
  const enCurso = mesDeTexto(hoyEnLima(ahora).slice(0, 7));
  const alumnoId = await crearAlumnoConCuenta(contexto, ALUMNA_CON_PERMISO, claveHash, 'ALUMNO_VENCIDO');
  const { matriculaId } = await crearMes(contexto, alumnoId, mesAnterior(enCurso), ahora);
  await finalizar(contexto, matriculaId);

  const cierres = await tx.$queryRaw<{ fecha: string }[]>`
    SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha FROM cierres
     WHERE academia_id = ${academiaId}::uuid AND estado = 'VIGENTE'::estado_cierre
       AND (todo_el_dia OR (hora_inicio < ${HORA}::time(0) + INTERVAL '1 hour' AND ${HORA}::time(0) < hora_fin))`;
  const fechas = fechasDeAsistenciaSinPago(
    ahora,
    DIAS,
    cierres.map((cierre) => cierre.fecha),
  );
  const permiso = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO permisos_sin_pago (academia_id, alumno_id, anio, mes, tope, usadas, concedido_por, concedido_en, actualizado_en)
    VALUES (${academiaId}::uuid, ${alumnoId}::uuid, ${enCurso.anio}::smallint, ${enCurso.mes}::smallint, ${TOPE_DE_EJEMPLO}::smallint,
            ${fechas.length}::smallint, ${secretariaId}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)
    RETURNING id::text AS id`;
  for (const fecha of fechas) {
    const llegada = instanteEnLima(fecha, '18:05');
    const asistencia = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO asistencias (academia_id, alumno_id, clase_id, nivel, hora_inicio, fecha, llegada_en, registrado_en, metodo, tipo, estado_llegada,
                               registrado_por, clave_idempotencia)
      VALUES (${academiaId}::uuid, ${alumnoId}::uuid,
              (SELECT id FROM clases WHERE academia_id = ${academiaId}::uuid AND activo AND nivel = 'BASICO'::nivel_natacion
                  AND dia_semana = EXTRACT(ISODOW FROM ${fecha}::date) AND hora_inicio = ${HORA}::time(0)),
              'BASICO'::nivel_natacion, ${HORA}::time(0), ${fecha}::date, ${llegada}::timestamptz, ${llegada}::timestamptz, 'QR'::metodo_asistencia,
              'SIN_PAGO'::tipo_asistencia, 'PUNTUAL'::estado_llegada, ${secretariaId}::uuid, ${randomUUID()}::uuid)
      RETURNING id::text AS id`;
    await tx.$executeRaw`
      INSERT INTO asistencias_sin_pago (academia_id, asistencia_id, alumno_id, permiso_id)
      VALUES (${academiaId}::uuid, ${asistencia[0]!.id}::uuid, ${alumnoId}::uuid, ${permiso[0]!.id}::uuid)`;
  }
  return true;
}

/** El efectivo contado, en billetes y monedas de mayor a menor. El total siempre es exacto: el cobro se redondea al sol entero. */
function desgloseDe(total: Decimal): Desglose {
  let centimos = total.times(100).toNumber();
  const desglose = { ...DESGLOSE_EN_CERO };
  for (const { clave, centimos: valor } of [...DENOMINACIONES].reverse()) {
    desglose[clave] = Math.floor(centimos / valor);
    centimos -= desglose[clave] * valor;
  }
  return desglose;
}

/** Agrega a la academia `academiaId` (delfines) las cuentas de ejemplo que falten y devuelve las líneas que la semilla muestra (sin DNI). */
export async function sembrarCuentasDeEjemplo(cliente: Cliente, academiaId: string, ahora: Date): Promise<string[]> {
  const planes = await enAcademia(
    cliente,
    academiaId,
    (tx) => tx.$queryRaw<{ id: string; precio: string; clases_por_mes: number }[]>`
      SELECT id::text AS id, precio::text AS precio, clases_por_mes::int AS clases_por_mes FROM planes WHERE academia_id = ${academiaId}::uuid AND nombre = ${PLAN}`,
  );
  const fila = planes[0];
  if (!fila) return ['No se agregaron las cuentas de ejemplo de pagos pendientes a delfines: falta el plan de ejemplo'];
  const plan: Plan = { id: fila.id, precio: fila.precio, clasesPorMes: fila.clases_por_mes };
  // La contraseña inicial es el DNI (RN-02); el hash se calcula antes de abrir las transacciones.
  const hashes = {
    conAviso: await hashearClave(CUENTAS_DE_EJEMPLO.conAviso.dni),
    bloqueada: await hashearClave(CUENTAS_DE_EJEMPLO.bloqueada.dni),
    porReactivar: await hashearClave(CUENTAS_DE_EJEMPLO.porReactivar.dni),
    conPermiso: await hashearClave(ALUMNA_CON_PERMISO.dni),
  };
  const enTransaccion = <T>(trabajo: (contexto: Contexto) => Promise<T>): Promise<T> =>
    enAcademia(cliente, academiaId, (tx) => trabajo({ tx, academiaId, plan, ahora }));

  const conAviso = await enTransaccion((contexto) => sembrarConAviso(contexto, hashes.conAviso));
  const bloqueada = await enTransaccion((contexto) => sembrarBloqueada(contexto, hashes.bloqueada));
  const secretarias = await enAcademia(
    cliente,
    academiaId,
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM usuarios WHERE academia_id = ${academiaId}::uuid AND dni = ${SECRETARIA} AND rol = 'SECRETARIA'::rol_usuario`,
  );
  const secretariaId = secretarias[0]?.id;
  const porReactivar = secretariaId
    ? await enTransaccion((contexto) => sembrarPorReactivar(contexto, hashes.porReactivar, secretariaId))
    : null;
  const conPermiso = secretariaId
    ? await enTransaccion((contexto) => sembrarConPermiso(contexto, hashes.conPermiso, secretariaId))
    : null;

  const linea = (cuenta: string, creada: boolean) =>
    creada
      ? `Cuenta de ejemplo ${cuenta} agregada a delfines`
      : `La cuenta de ejemplo ${cuenta} de delfines ya existía`;
  return [
    linea('con aviso de pago', conAviso),
    linea('bloqueada por falta de pago', bloqueada),
    porReactivar === null
      ? 'No se agregó la cuenta de ejemplo por reactivar a delfines: falta la secretaria de ejemplo'
      : porReactivar === 'SIN_CAJA'
        ? 'No se agregó la cuenta de ejemplo por reactivar a delfines: la secretaria de ejemplo tiene una caja abierta (ciérrala y repite la semilla)'
        : linea('por reactivar', porReactivar === 'CREADA'),
    conPermiso === null
      ? 'No se agregó la cuenta de ejemplo con permiso a delfines: falta la secretaria de ejemplo'
      : linea('con permiso para asistir sin pagar', conPermiso),
  ];
}
