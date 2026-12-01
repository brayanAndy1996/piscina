import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ClaseParticular, CobrarEnEfectivo, Pago } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aTextoMonto, montosIguales } from '../../comun/dinero';
import { BaseDatos, restriccionDeUnicidadViolada, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearFilasDeLaClase, ClaseParticularCambioDePersona, confirmarPagoEnTransaccion, leerPago } from '../pagos';
import { UsuariosService } from '../usuarios/usuarios.service';
import { decidirCobro } from './dominio/transiciones';
import {
  claseParticularNoCobrable,
  claseParticularYaPagada,
  claveYaUsada,
  montoCambioDelCobro,
  noEncontrado,
  pagoEnVerificacion,
} from './errores';
import { leerClaseParticular } from './lectura';

/** Las restricciones únicas que, al chocar, indican que otra transacción llegó antes: se vuelve a decidir con lo que ya se confirmó. */
const RESTRICCIONES_DE_CARRERA: readonly string[] = [
  'pagos_academia_id_clave_idempotencia_key',
  'pagos_un_abierto_por_clase_particular',
  'pagos_academia_id_numero_ticket_key',
];

/** Lo que responde el cobro: el pago, la clase como quedó y si se creó ahora (201) o ya estaba (200, un reintento). */
export interface ResultadoDelCobro {
  readonly pago: Pago;
  readonly claseParticular: ClaseParticular;
  readonly creado: boolean;
}

/**
 * El cobro en efectivo de una clase particular en recepción (spec 016a, criterios 18 a 20, 23 a 26; HU-24, HU-07, RN-04, RN-13, RN-17, D-03). La academia sale siempre de la sesión.
 * Como el cobro de la 007a, pero sin cuenta que crear (no hay hash fuera de la transacción: quien paga una clase sigue siendo cliente, DR-2) y con el total igual al precio
 * autorizado, sin cálculo proporcional, ajuste ni código de descuento (DT-4). La transacción toma `usuarios` (actor) → `alumnos` → `clases_particulares` → `pagos` de la clase →
 * la caja, al final (criterio 26). «Ahora» se lee después de bloquear. El orden de las decisiones es el del criterio 20: el actor (401) → la clase (404) → la clave (200 o
 * `CLAVE_YA_USADA`) → el estado (`CLASE_PARTICULAR_YA_PAGADA`, `CLASE_PARTICULAR_NO_COBRABLE`, `PAGO_EN_VERIFICACION`) → el monto (`MONTO_CAMBIO`) → la caja. Sin correo (DR-8).
 */
@Injectable()
export class CobroService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly usuarios: UsuariosService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CobroService.name);
  }

  async cobrarEnEfectivo(
    sesion: SesionVerificada,
    claseIdPedido: string,
    datos: CobrarEnEfectivo,
    ip: string | null,
  ): Promise<ResultadoDelCobro> {
    const actor = actorDeSesion(sesion);
    // Con una carrera por la clave o por la clase que otro cobro ya tomó, se vuelve a decidir con lo que esa transacción confirmó (una vez, después del `ROLLBACK`).
    for (let intento = 0; ; intento++) {
      try {
        return await this.baseDatos.conAcademia(actor.academiaId, (tx) =>
          this.cobrarEnTransaccion(tx, actor, claseIdPedido, datos, ip),
        );
      } catch (error) {
        if (error instanceof ClaseParticularCambioDePersona && intento < 2) continue;
        const restriccion = restriccionDeUnicidadViolada(error);
        if (restriccion !== null && RESTRICCIONES_DE_CARRERA.includes(restriccion) && intento === 0) continue;
        if (restriccion === 'pagos_un_abierto_por_clase_particular') throw claseParticularYaPagada('PAGADA');
        if (restriccion === 'pagos_academia_id_clave_idempotencia_key') throw claveYaUsada();
        throw error;
      }
    }
  }

  private async cobrarEnTransaccion(
    tx: TransaccionAcademia,
    actor: ReturnType<typeof actorDeSesion>,
    claseIdPedido: string,
    datos: CobrarEnEfectivo,
    ip: string | null,
  ): Promise<ResultadoDelCobro> {
    // 1. El actor sigue vigente: 401 antes que cualquier 404 o 409.
    await bloquearActorVigente(tx, { id: actor.id, versionToken: actor.versionToken }, { registro: this.registro, ip });
    // 2. Las filas, en el orden de la regla: alumno → clase → pagos de la clase.
    const filas = await bloquearFilasDeLaClase(tx, { claseId: claseIdPedido });
    if (filas === null) throw noEncontrado();
    const { clase } = filas;
    // 3. «Ahora» después de bloquear (DT-10 de 007): toda decisión de la transacción usa este instante.
    const ahora = this.reloj.ahora();
    const claveIdempotencia = datos.claveIdempotencia.toLowerCase();

    // 4. La clave de idempotencia (criterio 20): antes que el estado y que la caja, así que un reintento responde 200 aunque la caja ya esté cerrada.
    const previos = await tx.cliente.$queryRaw<
      { id: string; clase_particular_id: string | null; metodo: string; estado: string; monto: string }[]
    >`
      SELECT id::text AS id, clase_particular_id::text AS clase_particular_id, metodo::text AS metodo, estado::text AS estado, monto::text AS monto
        FROM pagos WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${claveIdempotencia}::uuid`;
    const repetido = previos[0];
    if (repetido) {
      const mismoCobro =
        repetido.clase_particular_id === clase.id &&
        repetido.metodo === 'EFECTIVO' &&
        repetido.estado === 'CONFIRMADO' &&
        montosIguales(repetido.monto, datos.montoMostrado);
      if (!mismoCobro) throw claveYaUsada();
      return { ...(await this.respuestaDe(tx, repetido.id, clase.id)), creado: false };
    }

    // 5. El estado (criterio 20): pagada, no autorizada o con un comprobante en verificación.
    const decision = decidirCobro(
      clase.estado,
      filas.pagos.some((pago) => pago.estado === 'PENDIENTE_VERIFICACION'),
    );
    if (decision === 'YA_PAGADA') throw claseParticularYaPagada(clase.estado);
    if (decision === 'NO_COBRABLE') throw claseParticularNoCobrable(clase.estado);
    if (decision === 'PAGO_EN_VERIFICACION') throw pagoEnVerificacion();

    // 6. El monto que vio quien cobra es el precio autorizado (DT-4): sin cobro proporcional, ajuste ni descuento.
    if (!montosIguales(datos.montoMostrado, clase.precio)) throw montoCambioDelCobro(aTextoMonto(clase.precio));

    // 7. El pago: la caja, al final, la decide la confirmación; deja el pago confirmado, su ingreso, el ticket y la clase `PAGADA`.
    const pagoId = randomUUID();
    await confirmarPagoEnTransaccion(
      tx,
      this.usuarios,
      {
        pagoId,
        alumnoId: filas.alumno.id,
        matriculaId: null,
        claseParticularId: clase.id,
        solicitudId: null,
        concepto: 'CLASE_PARTICULAR',
        metodo: 'EFECTIVO',
        monto: clase.precio,
        claveHash: null,
        actor: { id: actor.id },
        ip,
        nuevo: { claveIdempotencia },
      },
      ahora,
    );
    return { ...(await this.respuestaDe(tx, pagoId, clase.id)), creado: true };
  }

  private async respuestaDe(
    tx: TransaccionAcademia,
    pagoId: string,
    claseId: string,
  ): Promise<{ pago: Pago; claseParticular: ClaseParticular }> {
    const pago = await leerPago(tx, pagoId);
    const claseParticular = await leerClaseParticular(tx, claseId);
    if (!pago || !claseParticular) throw new Error('El cobro no dejó su pago o su clase.');
    return { pago, claseParticular };
  }
}
