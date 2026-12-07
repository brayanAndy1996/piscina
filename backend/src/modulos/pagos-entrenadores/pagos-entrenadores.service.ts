import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  AnularPagoEntrenador,
  FiltroPagosEntrenadores,
  MiPago,
  PagoEntrenador,
  RegistrarPagoEntrenador,
  RespuestaListaPagosEntrenadores,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aDecimal, aTextoMonto, montosIguales } from '../../comun/dinero';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { registrarEgresoEnCajaAbierta } from '../caja';
import { descripcionDelEgreso } from './dominio/descripcion';
import { errorDeLaFechaDePago, errorDelPeriodo, primerDiaDelPeriodo } from './dominio/periodo';
import { rangoDelListado } from './dominio/rango';
import { claveYaUsada, entrenadorNoValido, noEncontrado, periodoOFechaNoValidos, solicitudInvalida } from './errores';
import { bloquearPago, leerPago, leerPagoPorClave, listarMisPagos, listarPagos, type PagoPrevio } from './lectura';

/** El choque que dice que la clave del pago ya se usó (dos envíos con la misma clave que no se ordenaron en el bloqueo del entrenador). */
const RESTRICCION_CLAVE_DEL_PAGO = 'pagos_entrenadores_academia_id_clave_idempotencia_key';

/** Resultado de registrar: el pago como está ahora y si se creó (201) o ya existía con esa clave (200). */
export interface ResultadoDeRegistro {
  readonly pagoEntrenador: PagoEntrenador;
  readonly creado: boolean;
}

type Actor = ReturnType<typeof actorDeSesion>;

/** ¿El pedido nuevo es el mismo que guardó la clave? El concepto ya viene recortado; el monto se compara por valor (`'300'` y `'300.00'`); la fecha, solo en el pago externo (el de caja no la lleva). */
function esElMismoPedido(previo: PagoPrevio, cuerpo: RegistrarPagoEntrenador): boolean {
  return (
    previo.entrenadorId === cuerpo.entrenadorId.toLowerCase() &&
    previo.periodo === cuerpo.periodo &&
    montosIguales(previo.monto, cuerpo.monto) &&
    previo.concepto === cuerpo.concepto &&
    previo.origen === cuerpo.origen &&
    (cuerpo.origen === 'EXTERNO' ? previo.fechaPago === cuerpo.fechaPago : true)
  );
}

/**
 * Pagos a entrenadores (spec 019; HU-39, RN-31, RN-35, RN-17, RN-22; D-02, D-23). La academia sale siempre de la sesión: ninguna ruta la recibe en la dirección, la consulta o el cuerpo. Cada escritura va en una
 * sola transacción, con este orden de bloqueos (DT-8; el de la 006, con la caja al final):
 * 1. `bloquearActorVigente`, primera sentencia (DT-5 de 002); al registrar, con el entrenador como `objetivoId` (las dos filas de `usuarios` en una sola sentencia, `ORDER BY id FOR UPDATE`);
 * 2. solo al anular, la fila del pago con `FOR UPDATE`;
 * 3. solo al pagar desde caja, la caja abierta con `FOR UPDATE` (`registrarEgresoEnCajaAbierta`);
 * 4. el `INSERT` o el `UPDATE` del pago y la auditoría.
 * Las lecturas corren en una transacción de la academia sin bloqueos, sin escribir y sin auditar. Un rechazo no escribe ni audita. No hay efectos secundarios después de confirmar (sin correo ni PDF; DR-8).
 */
@Injectable()
export class PagosEntrenadoresService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(PagosEntrenadoresService.name);
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // Lecturas (criterios 19 a 21)
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * `GET /api/pagos-entrenadores` (criterio 19): los pagos de la academia con `periodo` entre `desde` y `hasta`, de todos los entrenadores o del indicado. Con un solo extremo el otro se completa; sin ninguno, de M−11 a
   * M+1 (DT-14, DT-22). El rango final no puede ser invertido ni pasar de 36 meses: 400 en `desde`. Un `entrenadorId` de otra academia da la lista vacía (la RLS y el filtro de academia no lo ven).
   */
  async listar(academiaId: string, filtro: FiltroPagosEntrenadores): Promise<RespuestaListaPagosEntrenadores> {
    const rango = rangoDelListado(filtro, this.reloj.ahora());
    if (!rango.ok) throw solicitudInvalida([{ campo: rango.campo, mensaje: rango.mensaje }]);
    const entrenadorId = filtro.entrenadorId?.toLowerCase();
    const pagos = await this.baseDatos.conAcademia(academiaId, (tx) =>
      listarPagos(tx, { desde: rango.desde, hasta: rango.hasta, entrenadorId }),
    );
    return { desde: rango.desde, hasta: rango.hasta, pagos };
  }

  /** `GET /api/mis-pagos` (criterio 20): los pagos del entrenador de la sesión. El entrenador sale de la sesión: nada de lo que mande la persona lo cambia. */
  async misPagos(sesion: SesionVerificada): Promise<MiPago[]> {
    return this.baseDatos.conAcademia(sesion.usuario.academiaId, (tx) => listarMisPagos(tx, sesion.usuario.id));
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/pagos-entrenadores (criterios 8 a 15)
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * Registra un pago. Orden de las respuestas (el de la spec): 400 del esquema (ya respondió el controlador) → 401 (actor vigente) → la clave (200 o 409 `CLAVE_YA_USADA`) → `ENTRENADOR_NO_VALIDO` → 400 del periodo o de la
   * fecha frente a hoy → solo desde caja: `SIN_CAJA_ABIERTA` → `CAJA_DE_OTRO_DIA` → `EFECTIVO_INSUFICIENTE` → 201.
   */
  async registrar(
    sesion: SesionVerificada,
    cuerpo: RegistrarPagoEntrenador,
    ip: string | null,
  ): Promise<ResultadoDeRegistro> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.registrarEnTransaccion(actor, cuerpo, ip);
    } catch (error) {
      // La misma clave en dos transacciones que no se ordenaron en el bloqueo (otro administrador, otro entrenador): la segunda ya ve el pago de la primera y se decide con lo confirmado (regla «El 409 de un choque»).
      if (restriccionDeUnicidadViolada(error) === RESTRICCION_CLAVE_DEL_PAGO) {
        return this.registrarEnTransaccion(actor, cuerpo, ip);
      }
      throw error;
    }
  }

  private registrarEnTransaccion(
    actor: Actor,
    cuerpo: RegistrarPagoEntrenador,
    ip: string | null,
  ): Promise<ResultadoDeRegistro> {
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      const entrenadorId = cuerpo.entrenadorId.toLowerCase();
      const claveIdempotencia = cuerpo.claveIdempotencia.toLowerCase();
      // 1. El actor y el entrenador, en una sola sentencia ordenada por id: 401 antes que cualquier 404 o 409 (criterio 7).
      const { objetivo } = await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { objetivoId: entrenadorId, registro: this.registro, ip },
      );

      // 2. La clave de idempotencia: antes que el entrenador, las fechas y la caja (criterio 14).
      const previo = await leerPagoPorClave(tx, claveIdempotencia);
      if (previo) {
        if (!esElMismoPedido(previo, cuerpo)) throw claveYaUsada();
        const existente = await leerPago(tx, previo.id);
        if (existente === null) throw noEncontrado();
        return { pagoEntrenador: existente, creado: false };
      }

      // 3. El entrenador: existe en la academia y es un `ENTRENADOR` (activo o no, DR-9).
      if (objetivo === undefined || objetivo.rol !== 'ENTRENADOR') throw entrenadorNoValido();

      // 4. «Ahora», después de bloquear: el periodo y la fecha frente a hoy en Lima (criterio 10).
      const ahora = this.reloj.ahora();
      const errores: { campo: 'periodo' | 'fechaPago'; mensaje: string }[] = [];
      const errorDelMes = errorDelPeriodo(cuerpo.periodo, ahora);
      if (errorDelMes !== null) errores.push({ campo: 'periodo', mensaje: errorDelMes });
      if (cuerpo.origen === 'EXTERNO') {
        const errorDeLaFecha = errorDeLaFechaDePago(cuerpo.fechaPago, ahora);
        if (errorDeLaFecha !== null) errores.push({ campo: 'fechaPago', mensaje: errorDeLaFecha });
      }
      if (errores.length > 0) throw periodoOFechaNoValidos(errores);

      // 5. Desde caja: el egreso en la caja abierta del día, al final del orden de bloqueos (criterios 12 y 13). La clave del egreso es el id del pago (DT-6).
      const id = randomUUID();
      const monto = aTextoMonto(aDecimal(cuerpo.monto));
      let fechaPago: string;
      let movimientoCajaId: string | null = null;
      if (cuerpo.origen === 'DESDE_CAJA') {
        const movimiento = await registrarEgresoEnCajaAbierta(
          tx,
          {
            claveIdempotencia: id,
            concepto: 'PAGO_ENTRENADOR',
            descripcion: descripcionDelEgreso(await this.nombreDe(tx, entrenadorId), cuerpo.periodo),
            monto: aDecimal(cuerpo.monto),
            comprobante: null,
            usuarioId: actor.id,
            ip,
          },
          ahora,
        );
        movimientoCajaId = movimiento.id;
        fechaPago = await this.fechaDeLaCaja(tx, movimiento.cajaId);
      } else {
        fechaPago = cuerpo.fechaPago;
      }

      // 6. El pago, con la fecha de la caja si salió de ella.
      await tx.cliente.$executeRaw`
        INSERT INTO pagos_entrenadores (id, academia_id, entrenador_id, periodo, monto, fecha_pago, concepto, origen, movimiento_caja_id, estado,
                                        registrado_por, registrado_en, clave_idempotencia, actualizado_en)
        VALUES (${id}::uuid, ${tx.academiaId}::uuid, ${entrenadorId}::uuid, ${primerDiaDelPeriodo(cuerpo.periodo)}::date, ${monto}::numeric,
                ${fechaPago}::date, ${cuerpo.concepto}, ${cuerpo.origen}::origen_pago_entrenador, ${movimientoCajaId}::uuid,
                'CANCELADO'::estado_pago_entrenador, ${actor.id}::uuid, ${ahora}::timestamptz, ${claveIdempotencia}::uuid, ${ahora}::timestamptz)`;

      // 7. La auditoría del pago (el egreso ya dejó la suya, `CAJA_EGRESO_REGISTRADO`).
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'PAGO_ENTRENADOR_REGISTRADO',
        entidad: 'pago_entrenador',
        entidadId: id,
        datosDespues: {
          entrenadorId,
          periodo: cuerpo.periodo,
          monto,
          fechaPago,
          concepto: cuerpo.concepto,
          origen: cuerpo.origen,
          movimientoCajaId,
        },
        ip,
      });

      const pagoEntrenador = await leerPago(tx, id);
      if (pagoEntrenador === null) throw new Error('El pago recién registrado no se pudo leer.');
      return { pagoEntrenador, creado: true };
    });
  }

  /** Los nombres del entrenador, para la descripción del egreso (DT-7). El entrenador ya está bloqueado en esta transacción. */
  private async nombreDe(tx: TransaccionAcademia, usuarioId: string): Promise<{ nombres: string; apellidos: string }> {
    const filas = await tx.cliente.$queryRaw<{ nombres: string; apellidos: string }[]>`
      SELECT nombres, apellidos FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${usuarioId}::uuid`;
    const fila = filas[0];
    if (!fila) throw entrenadorNoValido();
    return fila;
  }

  /** La fecha de la caja en la que entró el egreso (`AAAA-MM-DD`): la del pago desde caja (DR-5). La caja ya está bloqueada por la transacción. */
  private async fechaDeLaCaja(tx: TransaccionAcademia, cajaId: string): Promise<string> {
    const filas = await tx.cliente.$queryRaw<{ fecha: string }[]>`
      SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha FROM cajas WHERE academia_id = ${tx.academiaId}::uuid AND id = ${cajaId}::uuid`;
    const fila = filas[0];
    if (!fila) throw new Error('La caja del egreso no existe.');
    return fila.fecha;
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/pagos-entrenadores/{id}/anulacion (criterio 18)
  // -------------------------------------------------------------------------------------------------------------------------------

  /**
   * Anula un pago `CANCELADO` (DR-3). Orden: 400 del motivo (ya respondió el controlador) → 401 → 404 (el id no es UUID, no existe o es de otra academia: el mismo cuerpo) → 200. Un pago ya `ANULADO` responde 200 con
   * su anulación original, sin escribir ni auditar. No toca la caja (DR-5 y DR-11 de 006): el egreso de un pago desde caja se queda.
   */
  async anular(
    sesion: SesionVerificada,
    idPedido: string,
    cuerpo: AnularPagoEntrenador,
    ip: string | null,
  ): Promise<PagoEntrenador> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      if (!PATRON_UUID.test(idPedido)) throw noEncontrado();
      const id = idPedido.toLowerCase();
      const pago = await bloquearPago(tx, id);
      if (pago === null) throw noEncontrado();

      if (pago.estado === 'CANCELADO') {
        const ahora = this.reloj.ahora();
        // `anulado_en` nunca precede a `registrado_en` (CHECK; DT-20): con el reloj de otra instancia unos milisegundos atrás se toma el instante del registro.
        const anuladoEn = ahora.getTime() < pago.registradoEn.getTime() ? pago.registradoEn : ahora;
        await tx.cliente.$executeRaw`
          UPDATE pagos_entrenadores
             SET estado = 'ANULADO'::estado_pago_entrenador, anulado_por = ${actor.id}::uuid, anulado_en = ${anuladoEn}::timestamptz,
                 motivo_anulacion = ${cuerpo.motivo}, actualizado_en = ${anuladoEn}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
        await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, anuladoEn, {
          actorTipo: 'USUARIO',
          actorId: actor.id,
          accion: 'PAGO_ENTRENADOR_ANULADO',
          entidad: 'pago_entrenador',
          entidadId: id,
          motivo: cuerpo.motivo,
          datosAntes: { estado: 'CANCELADO' },
          datosDespues: { estado: 'ANULADO' },
          ip,
        });
      }
      const anulado = await leerPago(tx, id);
      if (anulado === null) throw noEncontrado();
      return anulado;
    });
  }
}
