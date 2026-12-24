import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  COMPROBANTE_LADO_GUARDADO,
  DATOS_PAGO_LARGO_MAXIMO,
  type DatosComprobante,
  datosComprobanteSchema,
  type EstadoSolicitud,
  type FotoTipo,
  normalizarNumeroOperacion,
  type Pago,
  type SolicitudPanel,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aDecimal, aTextoMonto, montosIguales } from '../../comun/dinero';
import { ErrorNegocio } from '../../comun/errores';
import { hoyEnLima } from '../../comun/fechas';
import { recodificarImagen } from '../../comun/http/recodificar-imagen';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import {
  BaseDatos,
  ErrorAcademiaNoEncontrada,
  ErrorAcademiaSuspendida,
  restriccionDeUnicidadViolada,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService, ipParaAuditoria } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo } from '../clases';
import { exigirUsoAlVolverAPagar } from '../descuentos/aplicacion';
import { estadoVisible, unirUltimoPago } from '../inscripciones/estado-visible';
import { solicitudInvalida } from '../inscripciones/errores';
import { leerElementosDelPanel } from '../inscripciones/panel-solicitudes';
import { bloquearFilasDelCobro, leerDniDeLaSolicitud } from './bloqueos';
import { leerPago } from './cobros.service';
import { exigirCupoDeLaMatricula } from './cupo';
import { totalACobrar } from './dominio/total';
import {
  claveYaUsada,
  dniDelPersonal,
  montoDistinto,
  noEncontrado,
  numeroOperacionYaUsado,
  pagoEnVerificacion,
  solicitudNoCobrable,
  solicitudYaPagada,
} from './errores';

/** Lo máximo que espera la relectura de `resolverConfirmacionIncierta` a que termine la transacción del registro (criterio 61 de 005). */
const ESPERA_RELECTURA_MS = 5000;

/** Las restricciones únicas que, al chocar, indican que otra transacción llegó antes: se vuelve a decidir una vez con lo que esa transacción confirmó (DT-13). */
const RESTRICCIONES_DE_CARRERA: readonly string[] = [
  'pagos_academia_id_clave_idempotencia_key',
  'pagos_un_abierto_por_matricula',
];

/** Las decisiones de la propia transacción (409, 404, 401, academia): con ellas es seguro que no se confirmó nada. */
function esRechazoDeLaTransaccion(error: unknown): boolean {
  return (
    error instanceof ErrorAcademiaNoEncontrada ||
    error instanceof ErrorAcademiaSuspendida ||
    error instanceof ErrorNegocio
  );
}

/** Lo que responde el registro: el pago pendiente, la solicitud del panel como queda y si se creó ahora (201) o ya estaba (200, un reintento con la misma clave). */
export interface ResultadoDelRegistro {
  readonly pago: Pago;
  readonly solicitud: SolicitudPanel;
  readonly creado: boolean;
}

interface FilaDeLaSolicitud {
  solicitud_id: string;
  matricula_id: string;
  estado_solicitud: EstadoSolicitud;
  estado_matricula: 'RESERVADA' | 'VIGENTE' | 'FINALIZADA' | 'CANCELADA';
  reserva_vence_en: Date | null;
  anio: number;
  mes: number;
  creada_en: Date;
  estado_ultimo_pago: 'PENDIENTE_VERIFICACION' | 'CONFIRMADO' | 'RECHAZADO' | null;
  hay_pago_pendiente: boolean | null;
}

interface FilaDelPagoDeLaClave {
  id: string;
  matricula_id: string | null;
  metodo: string;
  monto: string;
  numero_operacion_normalizado: string | null;
  fecha_operacion: string | null;
}

type Actor = ReturnType<typeof actorDeSesion>;

/**
 * Recepción registra el Yape o la transferencia de una solicitud con la foto del comprobante (spec 023a; HU-08, RN-04, RN-11, RN-22, RN-28, D-04, D-07, D-34). Es una ruta con sesión de `ADMIN` o
 * `SECRETARIA` (`REGISTRAR_INSCRIPCION_Y_COBRO`): la persona muestra su comprobante en el mostrador. Tiene el esqueleto de `clases-particulares/comprobante.service.ts` (016a) y las reglas del
 * comprobante público de la 007b, sin tocar este (DT-2). Orden de las decisiones (las de la sesión, el permiso, el tipo y el tamaño las deciden el middleware, el guard y el lector binario
 * antes de leer el cuerpo):
 *
 * 1. `X-Pago-Datos` (`datosComprobanteSchema`, el mismo contrato del comprobante público): 400 `SOLICITUD_INVALIDA`, antes del 404 del `{id}`.
 * 2. Una lectura corta, sin bloquear la solicitud y sin tocar archivos: `bloquearActorVigente` (401), la solicitud (404), la clave de idempotencia (200 o 409), la fecha de la operación (400)
 *    y el estado visible (409).
 * 3. La imagen, fuera de toda transacción: firma, `sharp`, lados y megapíxeles (400 `IMAGEN_NO_VALIDA`), recodificada como JPEG de como mucho 2000 píxeles y sin metadatos. Se guarda con
 *    `academias/{academiaId}/pagos/{pagoId}/comprobante-{uuid}.jpg` **antes** de la transacción (un archivo sin referencia no lo ve nadie; una referencia a un archivo que no existe, sí).
 * 4. La transacción: `bloquearActorVigente` → consultivo del DNI → `alumnos` → `solicitudes_inscripcion` → `matriculas` → `pagos` → todas las horas de la matrícula → (tras un rechazo)
 *    el código de descuento. «Ahora» se lee después de bloquear las horas. Decide otra vez la clave, el estado, el monto, el número de operación, tras un rechazo el cupo y el
 *    descuento y el DNI del personal; y escribe el pago `PENDIENTE_VERIFICACION`, la matrícula `RESERVADA` sin vencimiento y la auditoría. No toca la caja (el ingreso entra al aprobar, D-04).
 * 5. Si la transacción rechazó (o ya existía: 200), se borra el archivo nuevo. Con cualquier otro error no se sabe si el `COMMIT` llegó: se relee el pago por su id y se decide con lo que
 *    se ve. Un comprobante guardado y referenciado nunca se borra (es evidencia). Sin correos ni otros efectos.
 */
@Injectable()
export class ComprobanteRecepcionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ComprobanteRecepcionService.name);
  }

  /** `datosCrudos` es la cabecera cruda: cualquier cosa que no tenga su forma exacta es un 400, nunca un error del servidor. */
  async registrar(
    sesion: SesionVerificada,
    solicitudIdPedido: string,
    datosCrudos: unknown,
    cuerpo: Buffer,
    tipo: FotoTipo,
    ip: string | null,
  ): Promise<ResultadoDelRegistro> {
    const actor = actorDeSesion(sesion);
    const datos = this.leerDatos(datosCrudos);
    const numeroNormalizado = normalizarNumeroOperacion(datos.numeroOperacion);
    if (numeroNormalizado === null) {
      throw solicitudInvalida([{ campo: 'numeroOperacion', mensaje: 'El número de operación no es válido.' }]);
    }

    // Lectura corta (actor, solicitud, clave, fecha y estado): una decisión que no sirve responde sin procesar la imagen ni guardar nada.
    const previa = await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
      this.comprobarPrevia(tx, actor, solicitudIdPedido, datos, ip),
    );
    if (previa.reintento) return { ...previa.respuesta, creado: false };
    const { fila } = previa;

    // La imagen, fuera de toda transacción.
    const jpeg = await recodificarImagen(cuerpo, tipo, COMPROBANTE_LADO_GUARDADO);
    const pagoId = randomUUID();
    const clave = `academias/${actor.academiaId}/pagos/${pagoId}/comprobante-${randomUUID()}.jpg`;
    const guardado = await Promise.resolve()
      .then(() => this.almacen.guardar(actor.academiaId, clave, jpeg, 'image/jpeg'))
      .then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
    if (!guardado.ok) {
      this.registro.error(
        { academiaId: actor.academiaId, error: { tipo: tipoDeError(guardado.error) } },
        'No se pudo guardar el comprobante',
      );
      // Un error nuevo y sin causa: el del almacén lleva la ruta. La respuesta es 500 `ERROR_INTERNO` y la base no cambió.
      throw new Error('No se pudo guardar el comprobante de la solicitud.');
    }

    let resultado: ResultadoDelRegistro;
    try {
      resultado = await this.escribir(actor, fila, datos, numeroNormalizado, { pagoId, clave, ip });
    } catch (error) {
      const decidido = this.rechazoDeLaBase(error);
      if (decidido !== null || esRechazoDeLaTransaccion(error)) {
        // Lo decidió la propia transacción (409, 404, 401, academia o un índice único): es seguro que no se confirmó nada.
        await this.borrarSinFallar(actor.academiaId, clave);
        throw decidido ?? error;
      }
      return this.resolverConfirmacionIncierta(actor.academiaId, fila.solicitud_id, pagoId, clave, error);
    }
    // Un reintento que ganó la carrera (200): el archivo nuevo no lo referencia nadie.
    if (!resultado.creado) await this.borrarSinFallar(actor.academiaId, clave);
    else this.registro.info({ academiaId: actor.academiaId }, 'Comprobante de la solicitud registrado en recepción');
    return resultado;
  }

  /**
   * `X-Pago-Datos`: un JSON ASCII de hasta 1024 bytes que cumple `datosComprobanteSchema` (criterio 5). Sin la cabecera, repetida (Node la junta con una coma y deja de ser un JSON), de
   * otro tipo, con bytes fuera de ASCII, demasiado larga o que no es JSON: 400 `SOLICITUD_INVALIDA`; un valor que no cumple el esquema: 400 con los campos.
   */
  private leerDatos(crudos: unknown): DatosComprobante {
    if (typeof crudos !== 'string' || crudos.trim() === '') {
      throw solicitudInvalida([{ campo: '', mensaje: 'Faltan los datos del pago (cabecera X-Pago-Datos).' }]);
    }
    if (Buffer.byteLength(crudos, 'latin1') > DATOS_PAGO_LARGO_MAXIMO) {
      throw solicitudInvalida([{ campo: '', mensaje: 'Los datos del pago son demasiado largos.' }]);
    }
    if (Array.from(crudos).some((caracter) => (caracter.codePointAt(0) ?? 0) > 0x7f)) {
      throw solicitudInvalida([{ campo: '', mensaje: 'Los datos del pago solo pueden llevar caracteres ASCII.' }]);
    }
    let valor: unknown;
    try {
      valor = JSON.parse(crudos);
    } catch {
      throw solicitudInvalida([{ campo: '', mensaje: 'Los datos del pago no son un JSON válido.' }]);
    }
    // Un `ZodError` lo convierte el filtro de errores en el 400 con `detalles.errores[].campo`.
    return datosComprobanteSchema.parse(valor);
  }

  /** Los índices únicos que, al chocar en el `INSERT`, dicen por qué se rechazó: el nombre del índice, nunca un 500. */
  private rechazoDeLaBase(error: unknown): ErrorNegocio | null {
    const restriccion = restriccionDeUnicidadViolada(error);
    if (restriccion === 'pagos_numero_operacion_abierto_key') return numeroOperacionYaUsado();
    if (restriccion === 'pagos_academia_id_clave_idempotencia_key') return claveYaUsada();
    if (restriccion === 'pagos_un_abierto_por_matricula') return pagoEnVerificacion();
    return null;
  }

  /**
   * La lectura corta (criterio 6, paso 1): el actor (401), la solicitud (404; un id que no es UUID es «no existe» sin consultar), la clave de idempotencia (200 con lo actual si es el mismo
   * comprobante, 409 `CLAVE_YA_USADA` si no), la fecha de la operación (400) y el estado visible (409).
   */
  private async comprobarPrevia(
    tx: TransaccionAcademia,
    actor: Actor,
    solicitudIdPedido: string,
    datos: DatosComprobante,
    ip: string | null,
  ): Promise<
    | { readonly reintento: false; readonly fila: FilaDeLaSolicitud }
    | { readonly reintento: true; readonly respuesta: { pago: Pago; solicitud: SolicitudPanel } }
  > {
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    const ahora = this.reloj.ahora();
    if (!PATRON_UUID.test(solicitudIdPedido)) throw noEncontrado();
    const filas = await tx.cliente.$queryRaw<FilaDeLaSolicitud[]>`
      SELECT s.id::text AS solicitud_id, m.id::text AS matricula_id, s.estado::text AS estado_solicitud, m.estado::text AS estado_matricula,
             m.reserva_vence_en, m.anio::int AS anio, m.mes::int AS mes, s.creado_en AS creada_en,
             up.estado::text AS estado_ultimo_pago, up.hay_pendiente AS hay_pago_pendiente
        FROM solicitudes_inscripcion s
        JOIN matriculas m ON m.academia_id = s.academia_id AND m.solicitud_id = s.id
        ${unirUltimoPago}
       WHERE s.academia_id = ${tx.academiaId}::uuid AND s.id = ${solicitudIdPedido.toLowerCase()}::uuid
       ORDER BY m.creado_en DESC
       LIMIT 1`;
    const fila = filas[0];
    if (!fila) throw noEncontrado();

    // La clave de idempotencia: antes que la fecha y el estado.
    const repetido = await this.leerPagoDeLaClave(tx, datos.claveIdempotencia);
    if (repetido) {
      if (!this.esElMismoComprobante(repetido, fila.matricula_id, datos)) throw claveYaUsada();
      return { reintento: true, respuesta: await this.respuestaDe(tx, ahora, fila.solicitud_id, repetido.id) };
    }

    // La fecha de la operación: ni posterior a hoy ni anterior al día en que se creó la solicitud, los dos en Lima (criterio 9, RNF-12).
    if (datos.fechaOperacion > hoyEnLima(ahora) || datos.fechaOperacion < hoyEnLima(fila.creada_en)) {
      throw solicitudInvalida([
        {
          campo: 'fechaOperacion',
          mensaje: 'La fecha de la operación no puede ser posterior a hoy ni anterior a la fecha de la solicitud.',
        },
      ]);
    }

    this.exigirEstadoRegistrable(fila, ahora);
    return { reintento: false, fila };
  }

  /** El pago de la academia con esa clave de idempotencia, de cualquier método y estado (la clave es única por academia). */
  private async leerPagoDeLaClave(
    tx: TransaccionAcademia,
    claveIdempotencia: string,
  ): Promise<FilaDelPagoDeLaClave | undefined> {
    const filas = await tx.cliente.$queryRaw<FilaDelPagoDeLaClave[]>`
      SELECT id::text AS id, matricula_id::text AS matricula_id, metodo::text AS metodo, monto::text AS monto,
             numero_operacion_normalizado, fecha_operacion::text AS fecha_operacion
        FROM pagos
       WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${claveIdempotencia.toLowerCase()}::uuid`;
    return filas[0];
  }

  /** «Los mismos datos»: la misma matrícula, el mismo método, el mismo monto, la misma fecha y el mismo número de operación normalizado. */
  private esElMismoComprobante(pago: FilaDelPagoDeLaClave, matriculaId: string, datos: DatosComprobante): boolean {
    return (
      pago.matricula_id === matriculaId &&
      pago.metodo === datos.metodo &&
      montosIguales(pago.monto, datos.monto) &&
      pago.fecha_operacion === datos.fechaOperacion &&
      pago.numero_operacion_normalizado === normalizarNumeroOperacion(datos.numeroOperacion)
    );
  }

  /**
   * Solo se registra con el estado visible `PENDIENTE_PAGO` (reserva vigente) o `PAGO_RECHAZADO` (criterio 7). Los demás, 409 sin escribir: `SOLICITUD_YA_PAGADA`, `PAGO_EN_VERIFICACION` o
   * `SOLICITUD_NO_COBRABLE` con `{ estado }` (`VENCIDA` o `CANCELADA`, también en el instante del vencimiento; DT-3).
   */
  private exigirEstadoRegistrable(
    fila: Pick<
      FilaDeLaSolicitud,
      | 'estado_solicitud'
      | 'estado_matricula'
      | 'reserva_vence_en'
      | 'estado_ultimo_pago'
      | 'hay_pago_pendiente'
      | 'anio'
      | 'mes'
    >,
    ahora: Date,
  ): 'PENDIENTE_PAGO' | 'PAGO_RECHAZADO' {
    const estado = estadoVisible(fila, ahora);
    if (estado === 'CONFIRMADA') throw solicitudYaPagada();
    if (estado === 'EN_VERIFICACION') throw pagoEnVerificacion();
    if (estado === 'PENDIENTE_PAGO' || estado === 'PAGO_RECHAZADO') return estado;
    throw solicitudNoCobrable(estado);
  }

  /**
   * La transacción de escritura. Con una carrera por la clave o por la matrícula que otra transacción ya tomó, se vuelve a decidir una vez con lo que esa transacción confirmó (200
   * repetida o el 409 de su estado); si el choque sigue, el 409 de su restricción (DT-13).
   */
  private async escribir(
    actor: Actor,
    previa: FilaDeLaSolicitud,
    datos: DatosComprobante,
    numeroNormalizado: string,
    nuevo: { pagoId: string; clave: string; ip: string | null },
  ): Promise<ResultadoDelRegistro> {
    for (let intento = 0; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.registrarEnTransaccion(tx, actor, previa, datos, numeroNormalizado, nuevo),
        );
      } catch (error) {
        const restriccion = restriccionDeUnicidadViolada(error);
        if (restriccion !== null && RESTRICCIONES_DE_CARRERA.includes(restriccion) && intento === 0) continue;
        throw error;
      }
    }
  }

  /**
   * La transacción del registro (criterio 6, paso 3): bloquea las filas en el orden de la regla, decide otra vez con lo ya confirmado (la clave, el estado, el monto, el número de operación,
   * tras un rechazo el cupo y el descuento, y el DNI del personal) y escribe el pago, la matrícula y la auditoría. No toca la caja.
   */
  private async registrarEnTransaccion(
    tx: TransaccionAcademia,
    actor: Actor,
    previa: FilaDeLaSolicitud,
    datos: DatosComprobante,
    numeroNormalizado: string,
    nuevo: { pagoId: string; clave: string; ip: string | null },
  ): Promise<ResultadoDelRegistro> {
    // 1. El actor sigue vigente: 401 antes que cualquier 404 o 409 (DT-5 de 002).
    await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { registro: this.registro, ip: nuevo.ip },
    );
    // 2. Las filas, en el orden de la regla: consultivo del DNI → alumno → solicitud → matrícula → pagos.
    const dni = await leerDniDeLaSolicitud(tx, previa.solicitud_id);
    if (dni === null) throw noEncontrado();
    const filas = await bloquearFilasDelCobro(tx, {
      solicitudId: previa.solicitud_id,
      alumnoId: dni.alumnoId,
      dni: dni.dni,
    });
    if (filas === null) throw noEncontrado();
    // 3. Siempre, una sola vez y con todas las horas de la matrícula, antes de leer «ahora» y de decidir: con la reserva vigente no se cuenta el cupo (ya es suyo), pero sí se espera a quien lo
    //    cuenta en el instante del vencimiento.
    const cupos = await bloquearHorasParaCupo(
      tx,
      filas.horario.map((fila) => fila.horaInicio),
    );
    // 4. «Ahora» después de bloquear: toda decisión de la transacción usa este instante.
    const ahora = this.reloj.ahora();

    // 5. La clave de idempotencia con lo que otra transacción ya confirmó (criterio 14).
    const repetido = await this.leerPagoDeLaClave(tx, datos.claveIdempotencia);
    if (repetido) {
      if (!this.esElMismoComprobante(repetido, filas.matricula.id, datos)) throw claveYaUsada();
      return { ...(await this.respuestaDe(tx, ahora, filas.solicitud.id, repetido.id)), creado: false };
    }

    // 6. El estado, otra vez, con las filas bloqueadas (criterio 7).
    const estado = this.exigirEstadoRegistrable(
      {
        estado_solicitud: filas.solicitud.estado,
        estado_matricula: filas.matricula.estado,
        reserva_vence_en: filas.matricula.reservaVenceEn,
        estado_ultimo_pago: filas.pagos[0]?.estado ?? null,
        hay_pago_pendiente: filas.pagos.some((pago) => pago.estado === 'PENDIENTE_VERIFICACION'),
        anio: filas.matricula.anio,
        mes: filas.matricula.mes,
      },
      ahora,
    );

    // 7. El monto: ni parcial ni de más; decide el total con lo ya confirmado (criterio 8).
    const total = totalACobrar(filas.matricula);
    if (!montosIguales(aDecimal(datos.monto), total)) throw montoDistinto(aTextoMonto(total));

    // 8. El número de operación sin duplicados entre los pagos abiertos del mismo método, venga de donde venga (criterio 10). El índice único lo vuelve a decidir si dos registros de
    //    solicitudes distintas llegan a la vez (cada una tiene su propio bloqueo del DNI).
    const usados = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM pagos
       WHERE academia_id = ${tx.academiaId}::uuid AND metodo = ${datos.metodo}::metodo_pago
         AND numero_operacion_normalizado = ${numeroNormalizado}
         AND estado IN ('PENDIENTE_VERIFICACION'::estado_pago, 'CONFIRMADO'::estado_pago)
       LIMIT 1`;
    if (usados.length > 0) throw numeroOperacionYaUsado();

    // 9. El cupo y el descuento, solo tras un rechazo (criterio 11): con la reserva vigente el cupo ya es suyo. El código se bloquea después de las horas.
    if (estado === 'PAGO_RECHAZADO') {
      await exigirCupoDeLaMatricula(tx, filas, cupos, ahora);
      await exigirUsoAlVolverAPagar(
        tx,
        { id: filas.matricula.id, alumnoId: filas.alumno.id, descuentoId: filas.matricula.descuentoId },
        ahora,
      );
    }

    // 10. El DNI del personal (criterio 17, DR-11): un cliente (sin cuenta) con el DNI de un usuario de la academia no se puede aprobar nunca (DR-1 de 007). Sin bloqueo, como la confirmación.
    if (filas.alumno.estado === 'CLIENTE' && filas.alumno.usuarioId === null) {
      const personal = await tx.cliente.$queryRaw<{ existe: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND dni = ${filas.alumno.dni}) AS existe`;
      if (personal[0]?.existe === true) throw dniDelPersonal();
    }

    // 11. El pago pendiente (sin caja: el Yape entra al aprobarlo, D-04), la matrícula reservada sin vencimiento (RN-28) y la auditoría.
    await tx.cliente.$executeRaw`
      INSERT INTO pagos (id, academia_id, alumno_id, matricula_id, concepto, metodo, estado, monto, numero_operacion,
                         numero_operacion_normalizado, fecha_operacion, comprobante_clave, ip_origen, registrado_por,
                         registrado_en, clave_idempotencia, creado_en, actualizado_en)
      VALUES (${nuevo.pagoId}::uuid, ${tx.academiaId}::uuid, ${filas.alumno.id}::uuid, ${filas.matricula.id}::uuid,
              'INSCRIPCION'::concepto_movimiento_caja, ${datos.metodo}::metodo_pago, 'PENDIENTE_VERIFICACION'::estado_pago,
              ${aTextoMonto(total)}::numeric, ${datos.numeroOperacion}, ${numeroNormalizado}, ${datos.fechaOperacion}::date,
              ${nuevo.clave}, ${ipParaAuditoria(nuevo.ip)}::inet, ${actor.id}::uuid, ${ahora}::timestamptz,
              ${datos.claveIdempotencia.toLowerCase()}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)`;
    await tx.cliente.$executeRaw`
      UPDATE matriculas
         SET estado = 'RESERVADA'::estado_matricula, reserva_vence_en = NULL, actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND id = ${filas.matricula.id}::uuid`;
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'PAGO_COMPROBANTE_REGISTRADO',
      entidad: 'pago',
      entidadId: nuevo.pagoId,
      datosDespues: {
        matriculaId: filas.matricula.id,
        metodo: datos.metodo,
        monto: aTextoMonto(total),
        numeroOperacionNormalizado: numeroNormalizado,
        fechaOperacion: datos.fechaOperacion,
      },
      ip: nuevo.ip,
    });
    return { ...(await this.respuestaDe(tx, ahora, filas.solicitud.id, nuevo.pagoId)), creado: true };
  }

  private async respuestaDe(
    tx: TransaccionAcademia,
    ahora: Date,
    solicitudId: string,
    pagoId: string,
  ): Promise<{ pago: Pago; solicitud: SolicitudPanel }> {
    const pago = await leerPago(tx, pagoId);
    const [solicitud] = await leerElementosDelPanel(tx, ahora, { id: solicitudId });
    if (!pago || !solicitud) throw new Error('El registro no dejó su pago o su solicitud.');
    return { pago, solicitud };
  }

  /**
   * La transacción terminó con un error que no decidió ella (de la base, de la conexión, del `COMMIT`): no se sabe si el `COMMIT` llegó (criterios 61 y 64 de 005). No se borra ningún
   * archivo todavía: se relee el pago por su id en una transacción nueva de la academia que no escribe nada, con `FOR SHARE` (espera a que la transacción del registro termine) y
   * `lock_timeout` de `ESPERA_RELECTURA_MS`. Si el pago está con esta clave de archivo, el registro quedó (201 y el archivo se conserva); si no está, no quedó (se borra el archivo nuevo y se
   * relanza el error original, 500); si la relectura falla o la espera se agota, no se borra nada y se relanza el error original. La clave del archivo lleva un UUID nuevo: si el pago no
   * está ahora, no lo estará nunca, y borrarla es seguro.
   */
  private async resolverConfirmacionIncierta(
    academiaId: string,
    solicitudId: string,
    pagoId: string,
    clave: string,
    errorOriginal: unknown,
  ): Promise<ResultadoDelRegistro> {
    try {
      this.registro.warn(
        { academiaId, error: { tipo: tipoDeError(errorOriginal) } },
        'Confirmación del comprobante de recepción incierta',
      );
    } catch {
      // Un registro que falla no cambia la respuesta.
    }
    let respuesta: { pago: Pago; solicitud: SolicitudPanel } | null;
    try {
      respuesta = await this.baseDatos.conAcademia(
        academiaId,
        async (tx) => {
          const filas = await tx.cliente.$queryRaw<{ comprobante_clave: string | null }[]>`
            SELECT comprobante_clave FROM pagos
             WHERE academia_id = ${tx.academiaId}::uuid AND id = ${pagoId}::uuid
               FOR SHARE`;
          if (filas[0]?.comprobante_clave !== clave) return null;
          return this.respuestaDe(tx, this.reloj.ahora(), solicitudId, pagoId);
        },
        // `lock_timeout` local a esta transacción (como `SET LOCAL`, que los módulos no pueden ejecutar): la espera agotada es `55P03`.
        { esperaMaximaDeBloqueoMs: ESPERA_RELECTURA_MS },
      );
    } catch {
      // Ni la base ni la academia responden: no se sabe nada, no se borra nada (queda, como mucho, un archivo sin referencia).
      throw errorOriginal;
    }
    if (respuesta === null) {
      await this.borrarSinFallar(academiaId, clave);
      throw errorOriginal;
    }
    this.registro.info({ academiaId }, 'Comprobante de la solicitud registrado en recepción');
    return { ...respuesta, creado: true };
  }

  /** Borra un archivo nuevo que nadie referencia: un borrado que falla deja un aviso con el tipo del error y nada más. */
  private async borrarSinFallar(academiaId: string, clave: string): Promise<void> {
    try {
      await this.almacen.borrar(academiaId, clave);
    } catch (error) {
      try {
        this.registro.warn({ academiaId, error: { tipo: tipoDeError(error) } }, 'No se pudo borrar un archivo');
      } catch {
        // Un registro que falla no cambia la respuesta.
      }
    }
  }
}
