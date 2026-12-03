import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type ClaseParticular,
  COMPROBANTE_LADO_GUARDADO,
  DATOS_PAGO_LARGO_MAXIMO,
  type DatosComprobante,
  datosComprobanteSchema,
  type FotoTipo,
  normalizarNumeroOperacion,
  type Pago,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aDecimal, aTextoMonto, montosIguales } from '../../comun/dinero';
import { ErrorNegocio } from '../../comun/errores';
import { hoyEnLima } from '../../comun/fechas';
import { recodificarImagen } from '../../comun/http/recodificar-imagen';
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
import { bloquearFilasDeLaClase, ClaseParticularCambioDePersona, leerPago } from '../pagos';
import { decidirCobro } from './dominio/transiciones';
import {
  claseParticularNoCobrable,
  claseParticularYaPagada,
  claveYaUsada,
  fechaOperacionNoValida,
  montoDistinto,
  noEncontrado,
  numeroOperacionYaUsado,
  pagoEnVerificacion,
  solicitudInvalida,
} from './errores';
import { leerClaseParticular } from './lectura';

/** Lo máximo que espera la relectura de `resolverConfirmacionIncierta` a que termine la transacción del registro (criterio 61 de 005). */
const ESPERA_RELECTURA_MS = 5000;

/** Las decisiones de la propia transacción (409, 404, 401, academia): con ellas es seguro que no se confirmó nada. */
function esRechazoDeLaTransaccion(error: unknown): boolean {
  return (
    error instanceof ErrorAcademiaNoEncontrada ||
    error instanceof ErrorAcademiaSuspendida ||
    error instanceof ErrorNegocio ||
    error instanceof ClaseParticularCambioDePersona
  );
}

/** Lo que responde el registro: el pago pendiente, la clase como está y si se creó ahora (201) o ya estaba (200, un reintento con la misma clave). */
export interface ResultadoDelComprobante {
  readonly pago: Pago;
  readonly claseParticular: ClaseParticular;
  readonly creada: boolean;
}

interface FilaDelPagoDeLaClave {
  id: string;
  clase_particular_id: string | null;
  metodo: string;
  estado: string;
  monto: string;
  numero_operacion_normalizado: string | null;
  fecha_operacion: string | null;
}

/**
 * El comprobante de Yape o transferencia de una clase particular en recepción (spec 016a, criterio 21; HU-24, HU-08, RN-04, RN-13, D-04, DR-8). Es una ruta con sesión de `ADMIN` o
 * `SECRETARIA`: recepción sube la foto que le muestra la persona. Es el esqueleto de `RenovacionComprobanteService` (010a). Orden de las comprobaciones (las de la sesión, el
 * permiso, el tipo y el tamaño las deciden el middleware, el guard y el lector binario antes de leer el cuerpo):
 *
 * 1. `X-Pago-Datos` (`datosComprobanteSchema`, el mismo contrato del comprobante público, DT-7): 400 `SOLICITUD_INVALIDA`.
 * 2. Una lectura corta, sin bloquear la clase y sin tocar archivos: `bloquearActorVigente` (401), la clase (404) y la clave de idempotencia (200 con lo ya registrado o 409
 *    `CLAVE_YA_USADA`).
 * 3. La imagen, fuera de toda transacción: firma, `sharp`, lados y megapíxeles (400 `IMAGEN_NO_VALIDA`), recodificada como JPEG de como mucho 2000 píxeles y sin metadatos. Se guarda
 *    con `academias/{academiaId}/pagos/{pagoId}/comprobante-{uuid}.jpg` **antes** de la transacción (un archivo sin referencia no lo ve nadie; una referencia a un archivo que no
 *    existe, sí).
 * 4. La transacción de escritura: bloquea en el orden de la regla (actor → alumno → clase → pagos), decide otra vez con lo ya confirmado (clave, estado, monto, fecha y número de
 *    operación) y escribe el pago `PENDIENTE_VERIFICACION` y la auditoría. No toca la caja (D-04) ni el estado de la clase.
 * 5. Si la transacción rechazó (o ya existía: 200), se borra el archivo nuevo. Con cualquier otro error no se sabe si el `COMMIT` llegó: se relee el pago por su id (criterios 61 y
 *    64 de 005) y se decide con lo que se ve. Un comprobante guardado nunca se borra después (es evidencia).
 */
@Injectable()
export class ComprobanteService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ComprobanteService.name);
  }

  /** `datosCrudos` es la cabecera cruda: cualquier cosa que no tenga su forma exacta es un 400, nunca un error del servidor. */
  async registrar(
    sesion: SesionVerificada,
    claseIdPedido: string,
    datosCrudos: unknown,
    cuerpo: Buffer,
    tipo: FotoTipo,
    ip: string | null,
  ): Promise<ResultadoDelComprobante> {
    const actor = actorDeSesion(sesion);
    const datos = this.leerDatos(datosCrudos);
    const numeroNormalizado = normalizarNumeroOperacion(datos.numeroOperacion);
    if (numeroNormalizado === null) {
      throw solicitudInvalida([{ campo: 'numeroOperacion', mensaje: 'El número de operación no es válido.' }]);
    }
    const pagoId = randomUUID();
    const clave = `academias/${actor.academiaId}/pagos/${pagoId}/comprobante-${randomUUID()}.jpg`;

    // Lectura corta (actor, clase y clave): una clave repetida responde sin procesar la imagen.
    const yaRegistrado = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      const clase = await leerClaseParticular(tx, claseIdPedido);
      if (clase === null) throw noEncontrado();
      return this.decidirLaClave(tx, datos, clase.id);
    });
    if (yaRegistrado !== null) return { ...yaRegistrado, creada: false };

    // La imagen, fuera de toda transacción.
    const jpeg = await recodificarImagen(cuerpo, tipo, COMPROBANTE_LADO_GUARDADO);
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
      throw new Error('No se pudo guardar el comprobante de la clase particular.');
    }

    let resultado: ResultadoDelComprobante;
    try {
      resultado = await this.escribir(actor, claseIdPedido, datos, numeroNormalizado, { pagoId, clave, ip });
    } catch (error) {
      const decidido = this.rechazoDeLaBase(error);
      if (decidido !== null || esRechazoDeLaTransaccion(error)) {
        // Lo decidió la propia transacción (409, 404, 401, academia o un índice único): es seguro que no se confirmó nada.
        await this.borrarSinFallar(actor.academiaId, clave);
        throw decidido ?? error;
      }
      return this.resolverConfirmacionIncierta(actor.academiaId, pagoId, clave, error);
    }
    // Un reintento que ganó la carrera (200): el archivo nuevo no lo referencia nadie.
    if (!resultado.creada) await this.borrarSinFallar(actor.academiaId, clave);
    else this.registro.info({ academiaId: actor.academiaId }, 'Comprobante de la clase particular guardado');
    return resultado;
  }

  /**
   * `X-Pago-Datos`: un JSON ASCII de hasta 1024 bytes que cumple `datosComprobanteSchema` (criterio 21). Sin la cabecera, repetida (Node la junta con una coma y deja de ser un
   * JSON), de otro tipo, con bytes fuera de ASCII, demasiado larga o que no es JSON: 400 `SOLICITUD_INVALIDA`; un valor que no cumple el esquema: 400 con los campos.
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
    if (restriccion === 'pagos_un_abierto_por_clase_particular') return pagoEnVerificacion();
    return null;
  }

  /** El pago de la academia con esa clave de idempotencia, de cualquier método y estado (la clave es única por academia). */
  private async leerPagoDeLaClave(tx: TransaccionAcademia, clave: string): Promise<FilaDelPagoDeLaClave | undefined> {
    const filas = await tx.cliente.$queryRaw<FilaDelPagoDeLaClave[]>`
      SELECT id::text AS id, clase_particular_id::text AS clase_particular_id, metodo::text AS metodo, estado::text AS estado, monto::text AS monto,
             numero_operacion_normalizado, fecha_operacion::text AS fecha_operacion
        FROM pagos
       WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${clave.toLowerCase()}::uuid`;
    return filas[0];
  }

  /**
   * La decisión de la clave (criterio 21), sin bloquear: la respuesta repetida (200) si el pago de esa clave es el mismo comprobante de esta clase (el mismo método, monto, fecha y
   * número de operación normalizado, y no rechazado); `CLAVE_YA_USADA` si no; `null` si la clave es nueva.
   */
  private async decidirLaClave(
    tx: TransaccionAcademia,
    datos: DatosComprobante,
    claseId: string,
  ): Promise<{ pago: Pago; claseParticular: ClaseParticular } | null> {
    const previo = await this.leerPagoDeLaClave(tx, datos.claveIdempotencia);
    if (!previo) return null;
    const mismo =
      previo.clase_particular_id === claseId &&
      previo.metodo === datos.metodo &&
      previo.estado !== 'RECHAZADO' &&
      montosIguales(previo.monto, datos.monto) &&
      previo.fecha_operacion === datos.fechaOperacion &&
      previo.numero_operacion_normalizado === normalizarNumeroOperacion(datos.numeroOperacion);
    if (!mismo) throw claveYaUsada();
    return this.respuestaDe(tx, previo.id, claseId);
  }

  /**
   * La transacción de escritura. Con una carrera por la clave o por la clase que otra transacción ya tomó, se vuelve a decidir una vez con lo que esa transacción confirmó (200
   * repetida o el 409 de su estado); si el choque sigue, el 409 de su restricción.
   */
  private async escribir(
    actor: ReturnType<typeof actorDeSesion>,
    claseIdPedido: string,
    datos: DatosComprobante,
    numeroNormalizado: string,
    nuevo: { pagoId: string; clave: string; ip: string | null },
  ): Promise<ResultadoDelComprobante> {
    for (let intento = 0; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.registrarEnTransaccion(tx, actor, claseIdPedido, datos, numeroNormalizado, nuevo),
        );
      } catch (error) {
        if (error instanceof ClaseParticularCambioDePersona && intento < 2) continue;
        const restriccion = restriccionDeUnicidadViolada(error);
        if (
          restriccion !== null &&
          ['pagos_academia_id_clave_idempotencia_key', 'pagos_un_abierto_por_clase_particular'].includes(restriccion) &&
          intento === 0
        ) {
          continue;
        }
        throw error;
      }
    }
  }

  /**
   * La transacción de la subida: bloquea las filas (actor → alumno → clase → pagos), decide otra vez con lo ya confirmado (la clave, el estado, el monto, la fecha y el número de
   * operación) y escribe el pago y la auditoría. No toca la caja ni la clase.
   */
  private async registrarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    claseIdPedido: string,
    datos: DatosComprobante,
    numeroNormalizado: string,
    nuevo: { pagoId: string; clave: string; ip: string | null },
  ): Promise<ResultadoDelComprobante> {
    // 1. El actor sigue vigente: 401 antes que cualquier 404 o 409.
    await bloquearActorVigente(
      tx,
      { id: actor.id, versionToken: actor.versionToken },
      { registro: this.registro, ip: nuevo.ip },
    );
    // 2. Las filas, en el orden de la regla: alumno → clase → pagos de la clase.
    const filas = await bloquearFilasDeLaClase(tx, { claseId: claseIdPedido });
    if (filas === null) throw noEncontrado();
    const { clase } = filas;
    // 3. «Ahora» después de bloquear: toda decisión de la transacción usa este instante.
    const ahora = this.reloj.ahora();

    // 4. La clave de idempotencia con lo que otra transacción ya confirmó (criterio 21).
    const repetido = await this.decidirLaClave(tx, datos, clase.id);
    if (repetido !== null) return { ...repetido, creada: false };

    // 5. El estado, en el orden del cobro (criterio 20).
    const decision = decidirCobro(
      clase.estado,
      filas.pagos.some((pago) => pago.estado === 'PENDIENTE_VERIFICACION'),
    );
    if (decision === 'YA_PAGADA') throw claseParticularYaPagada(clase.estado);
    if (decision === 'NO_COBRABLE') throw claseParticularNoCobrable(clase.estado);
    if (decision === 'PAGO_EN_VERIFICACION') throw pagoEnVerificacion();

    // 6. El monto: ni parcial ni de más; es el precio autorizado (DT-4).
    if (!montosIguales(aDecimal(datos.monto), clase.precio)) throw montoDistinto(aTextoMonto(clase.precio));

    // 7. La fecha de la operación: ni posterior a hoy ni anterior al día en que se creó la clase, los dos en Lima (RNF-12).
    if (datos.fechaOperacion > hoyEnLima(ahora) || datos.fechaOperacion < hoyEnLima(clase.creadoEn)) {
      throw fechaOperacionNoValida();
    }

    // 8. El número de operación sin duplicados entre los pagos abiertos del mismo método, de una solicitud, una renovación o una clase (DR-9 de 007). El índice único lo vuelve a
    //    decidir si dos subidas de personas distintas llegan a la vez.
    const usados = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM pagos
       WHERE academia_id = ${tx.academiaId}::uuid AND metodo = ${datos.metodo}::metodo_pago
         AND numero_operacion_normalizado = ${numeroNormalizado}
         AND estado IN ('PENDIENTE_VERIFICACION'::estado_pago, 'CONFIRMADO'::estado_pago)
       LIMIT 1`;
    if (usados.length > 0) throw numeroOperacionYaUsado();

    // 9. El pago pendiente (sin caja: el Yape entra al verificarlo, D-04) y la auditoría.
    await tx.cliente.$executeRaw`
      INSERT INTO pagos (id, academia_id, alumno_id, matricula_id, clase_particular_id, concepto, metodo, estado, monto, numero_operacion,
                         numero_operacion_normalizado, fecha_operacion, comprobante_clave, ip_origen, registrado_por, registrado_en,
                         clave_idempotencia, creado_en, actualizado_en)
      VALUES (${nuevo.pagoId}::uuid, ${tx.academiaId}::uuid, ${filas.alumno.id}::uuid, NULL, ${clase.id}::uuid,
              'CLASE_PARTICULAR'::concepto_movimiento_caja, ${datos.metodo}::metodo_pago, 'PENDIENTE_VERIFICACION'::estado_pago,
              ${aTextoMonto(clase.precio)}::numeric, ${datos.numeroOperacion}, ${numeroNormalizado}, ${datos.fechaOperacion}::date,
              ${nuevo.clave}, ${ipParaAuditoria(nuevo.ip)}::inet, ${actor.id}::uuid, ${ahora}::timestamptz,
              ${datos.claveIdempotencia.toLowerCase()}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)`;
    await this.auditoria.registrarEnAcademia(tx, {
      actorTipo: 'USUARIO',
      actorId: actor.id,
      accion: 'PAGO_COMPROBANTE_REGISTRADO',
      entidad: 'pago',
      entidadId: nuevo.pagoId,
      datosDespues: {
        claseParticularId: clase.id,
        metodo: datos.metodo,
        monto: aTextoMonto(clase.precio),
        numeroOperacionNormalizado: numeroNormalizado,
        fechaOperacion: datos.fechaOperacion,
      },
      ip: nuevo.ip,
    });
    return { ...(await this.respuestaDe(tx, nuevo.pagoId, clase.id)), creada: true };
  }

  private async respuestaDe(
    tx: TransaccionAcademia,
    pagoId: string,
    claseId: string,
  ): Promise<{ pago: Pago; claseParticular: ClaseParticular }> {
    const pago = await leerPago(tx, pagoId);
    const claseParticular = await leerClaseParticular(tx, claseId);
    if (!pago || !claseParticular) throw new Error('El comprobante no dejó su pago o su clase.');
    return { pago, claseParticular };
  }

  /**
   * La transacción terminó con un error que no decidió ella (de la base, de la conexión, del `COMMIT`): no se sabe si el `COMMIT` llegó (criterios 61 y 64 de 005). No se borra
   * ningún archivo todavía: se relee el pago por su id en una transacción nueva de la academia que no escribe nada, con `FOR SHARE` (espera a que la transacción del registro
   * termine) y `lock_timeout` de `ESPERA_RELECTURA_MS`. Si el pago está con esta clave de archivo, el registro quedó (201 y el archivo se conserva); si no está, no quedó (se borra el
   * archivo nuevo y se relanza el error original, 500); si la relectura falla o la espera se agota, no se borra nada y se relanza el error original. La clave del archivo lleva un
   * UUID nuevo: si el pago no está ahora, no lo estará nunca, y borrarla es seguro.
   */
  private async resolverConfirmacionIncierta(
    academiaId: string,
    pagoId: string,
    clave: string,
    errorOriginal: unknown,
  ): Promise<ResultadoDelComprobante> {
    try {
      this.registro.warn(
        { academiaId, error: { tipo: tipoDeError(errorOriginal) } },
        'Confirmación del comprobante de la clase particular incierta',
      );
    } catch {
      // Un registro que falla no cambia la respuesta.
    }
    let respuesta: { pago: Pago; claseParticular: ClaseParticular } | null;
    try {
      respuesta = await this.baseDatos.conAcademia(
        academiaId,
        async (tx) => {
          const filas = await tx.cliente.$queryRaw<
            { comprobante_clave: string | null; clase_particular_id: string | null }[]
          >`
            SELECT comprobante_clave, clase_particular_id::text AS clase_particular_id FROM pagos
             WHERE academia_id = ${tx.academiaId}::uuid AND id = ${pagoId}::uuid
               FOR SHARE`;
          const fila = filas[0];
          if (fila?.comprobante_clave !== clave || fila.clase_particular_id === null) return null;
          return this.respuestaDe(tx, pagoId, fila.clase_particular_id);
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
    this.registro.info({ academiaId }, 'Comprobante de la clase particular guardado');
    return { ...respuesta, creada: true };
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
