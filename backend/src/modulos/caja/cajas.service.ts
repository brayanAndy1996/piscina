import { Inject, Injectable } from '@nestjs/common';
import {
  type AbrirCaja,
  type CerrarCaja,
  type ClaveDenominacion,
  DENOMINACIONES,
  type RegistrarAjuste,
  type RegistrarEgreso,
  type RespuestaCaja,
  type RespuestaCajaActual,
  type RespuestaEgreso,
  sumarDesglose,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aDecimal, aTextoMonto, montosIguales } from '../../comun/dinero';
import { hoyEnLima } from '../../comun/fechas';
import {
  BaseDatos,
  errorParaRegistro,
  restriccionDeUnicidadViolada,
  type Fragmento,
  sql,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { insertarEnAuditoriaDeAcademia } from '../auditoria/insercion';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { alcanceDeCajas } from './alcance';
import { esCierreTardio } from './dominio/dia';
import { calcularDiferencias } from './dominio/esperado';
import {
  cajaCambio,
  cajaCerrada,
  cajaPendienteDeCierre,
  cajaYaAbierta,
  claveYaUsada,
  noEncontrado,
  observacionObligatoria,
} from './errores';
import { leerCaja, leerResumen } from './lectura';
import { bloquearCaja, registrarAjusteEnCaja, registrarEgresoEnCaja } from './movimientos';

/** Los choques de los índices únicos que la apertura traduce a su 409 (regla «El 409 de un choque» de 004). */
const RESTRICCION_UNA_ABIERTA = 'cajas_una_abierta_por_usuario';
const RESTRICCION_CLAVE_DE_CAJA = 'cajas_academia_id_clave_idempotencia_key';
const RESTRICCION_CLAVE_DE_EGRESO = 'movimientos_caja_academia_id_clave_idempotencia_key';
const RESTRICCION_CLAVE_DE_CIERRE = 'cierres_caja_academia_id_clave_idempotencia_key';
const RESTRICCION_UN_CIERRE_VIGENTE = 'cierres_caja_un_vigente_por_caja';

/**
 * El bloqueo consultivo `'caja:' || academia_id || ':' || usuario_id`, el segundo en el orden de bloqueos (después del actor, antes de la fila de la
 * caja): ordena las aperturas de una misma persona y decide sus 409 en un orden fijo. Ya no hay un bloqueo de toda la academia (spec 030, DT-1): dos
 * personas abren a la vez sin esperarse; la garantía de una sola caja abierta por persona sigue en el índice único parcial.
 */
async function bloquearAperturaDeLaPersona(tx: TransaccionAcademia, usuarioId: string): Promise<void> {
  await tx.cliente.$executeRaw`
    SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`caja:${tx.academiaId}:${usuarioId}`}::text, 0))`;
}

interface FilaDeCaja {
  id: string;
  fecha: string;
  monto_inicial: string;
  abierta_por: string;
}

/** Lo que define «los mismos datos» de un cierre repetido (spec 040, criterio 11), además de la caja. */
interface FilaDeCierrePrevio extends Record<ClaveDenominacion, number> {
  caja_id: string;
  declarado_yape: string;
  declarado_transferencia: string;
  recibido_por: string;
}

/** Las once cantidades, los dos declarados (`"88"` y `"88.00"` son iguales) y el nombre recortado. La observación y lo visto no se comparan. */
function sonLosMismosDatos(previo: FilaDeCierrePrevio, datos: CerrarCaja): boolean {
  return (
    DENOMINACIONES.every(({ clave }) => previo[clave] === datos.desglose[clave]) &&
    montosIguales(previo.declarado_yape, datos.declaradoYape) &&
    montosIguales(previo.declarado_transferencia, datos.declaradoTransferencia) &&
    previo.recibido_por === datos.recibidoPor
  );
}

/** Resultado de la apertura: la caja y si se creó ahora (201) o ya existía con esa clave (200). */
export interface ResultadoDeApertura {
  readonly caja: RespuestaCaja['caja'];
  readonly creada: boolean;
}

/** Resultado del egreso: el movimiento y la caja como están ahora, y si se registró ahora (201) o ya existía con esa clave (200). */
export interface ResultadoDeEgreso {
  readonly respuesta: RespuestaEgreso;
  readonly creado: boolean;
}

/**
 * La caja de cada persona (spec 006a y 030; HU-25 a HU-27, RN-17, RN-22; D-04, D-23, D-39). Todo corre con `conAcademia(<academia de la sesión>, …)`: la
 * academia nunca viene de la dirección, la consulta ni el cuerpo. Cada persona abre, usa y cierra la suya; puede haber varias abiertas a la vez, una por
 * persona. Cada escritura va en una sola transacción, con este orden de bloqueos (el de la 007: la caja, al final):
 * 1. `bloquearActorVigente`, primera sentencia (DT-5 de 002);
 * 2. solo la apertura: el bloqueo consultivo `'caja:' || academia_id || ':' || usuario_id`, que ordena las aperturas de una misma persona y decide los 409
 *    de la apertura en un orden fijo;
 * 3. la fila de la caja con `FOR UPDATE` (egreso, ajuste y cierre; solo la de quien opera, salvo el cierre del administrador, P1);
 * 4. escrituras y auditoría. Ninguna transacción de esta historia bloquea `alumnos`, `solicitudes_inscripcion`, `matriculas` ni `clases`.
 *
 * Los 23505 que lleguen igual (una escritura fuera del bloqueo) se traducen por el nombre de la restricción después del `ROLLBACK`: nunca un
 * 500. Las respuestas de una clave repetida no escriben ni auditan (regla de idempotencia). El servicio no guarda nada entre peticiones.
 */
@Injectable()
export class CajasService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(CajasService.name);
  }

  /**
   * `GET /api/cajas/actual` (criterio 14 de 030; antes, 28 de 006): la caja `ABIERTA` de quien pide (de hoy o de otro día); si no tiene, su caja de hoy
   * cerrada más reciente (mayor `abierta_en`); si tampoco, `null`. Nunca la de otra persona. Lectura sin bloqueos, sin escritura y sin auditoría.
   */
  async actual(sesion: SesionVerificada): Promise<RespuestaCajaActual> {
    const ahora = this.reloj.ahora();
    const hoy = hoyEnLima(ahora);
    const caja = await this.baseDatos.conAcademia(sesion.usuario.academiaId, async (tx) => {
      const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM cajas
         WHERE academia_id = ${tx.academiaId}::uuid AND abierta_por = ${sesion.usuario.id}::uuid
           AND (estado = 'ABIERTA'::estado_caja OR fecha = ${hoy}::date)
         ORDER BY CASE WHEN estado = 'ABIERTA'::estado_caja THEN 0 ELSE 1 END, abierta_en DESC
         LIMIT 1`;
      const fila = filas[0];
      return fila ? leerCaja(tx, fila.id, ahora) : null;
    });
    return { caja };
  }

  /**
   * `POST /api/cajas` (criterios 10 a 13 de 030): abre la caja de hoy de quien pide. Orden de los errores: `CLAVE_YA_USADA` (o el 200 de la clave repetida
   * de la misma persona) → `CAJA_YA_ABIERTA` / `CAJA_PENDIENTE_DE_CIERRE` (solo mirando la caja abierta de esa persona). La fecha sale del reloj en
   * America/Lima, nunca del cliente.
   */
  async abrir(sesion: SesionVerificada, datos: AbrirCaja, ip: string | null): Promise<ResultadoDeApertura> {
    const academiaId = sesion.usuario.academiaId;
    try {
      return await this.abrirEnTransaccion(sesion, datos, ip);
    } catch (error) {
      // La misma clave en dos transacciones a la vez que no se ordenaron en el bloqueo consultivo: la segunda ya ve la caja de la primera.
      if (restriccionDeUnicidadViolada(error) === RESTRICCION_CLAVE_DE_CAJA) {
        try {
          return await this.abrirEnTransaccion(sesion, datos, ip);
        } catch (otro) {
          throw await this.traducirChoque(otro, academiaId, 'apertura', sesion.usuario.id);
        }
      }
      throw await this.traducirChoque(error, academiaId, 'apertura', sesion.usuario.id);
    }
  }

  private abrirEnTransaccion(
    sesion: SesionVerificada,
    datos: AbrirCaja,
    ip: string | null,
  ): Promise<ResultadoDeApertura> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      await bloquearAperturaDeLaPersona(tx, actor.id);
      const ahora = this.reloj.ahora();
      const hoy = hoyEnLima(ahora);

      const conLaClave = await tx.cliente.$queryRaw<FilaDeCaja[]>`
        SELECT id::text AS id, fecha::text AS fecha, monto_inicial::text AS monto_inicial, abierta_por::text AS abierta_por FROM cajas
         WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${datos.claveIdempotencia}::uuid`;
      const repetida = conLaClave[0];
      if (repetida) {
        // La clave es de la caja de quien la abrió: otra persona con la misma clave no recibe esa caja (criterio 13).
        if (repetida.abierta_por !== actor.id || !montosIguales(repetida.monto_inicial, datos.montoInicial)) {
          throw claveYaUsada();
        }
        const caja = await leerCaja(tx, repetida.id, ahora);
        if (!caja) throw noEncontrado();
        return { caja, creada: false };
      }

      // Solo cuenta la caja abierta de esta persona: las de las demás nunca impiden abrir (criterio 11).
      const abiertas = await tx.cliente.$queryRaw<FilaDeCaja[]>`
        SELECT id::text AS id, fecha::text AS fecha, monto_inicial::text AS monto_inicial, abierta_por::text AS abierta_por FROM cajas
         WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'ABIERTA'::estado_caja AND abierta_por = ${actor.id}::uuid`;
      const abierta = abiertas[0];
      if (abierta) {
        throw abierta.fecha === hoy
          ? cajaYaAbierta(abierta.id, abierta.fecha)
          : cajaPendienteDeCierre(abierta.id, abierta.fecha);
      }

      const montoInicial = aTextoMonto(aDecimal(datos.montoInicial));
      const creadas = await tx.cliente.$queryRaw<{ id: string }[]>`
        INSERT INTO cajas (academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, actualizado_en)
        VALUES (${tx.academiaId}::uuid, ${hoy}::date, 'ABIERTA'::estado_caja, ${montoInicial}::numeric, ${actor.id}::uuid,
                ${ahora}::timestamptz, ${datos.claveIdempotencia}::uuid, ${ahora}::timestamptz)
        RETURNING id::text AS id`;
      const creada = creadas[0];
      if (!creada) throw new Error('La apertura de la caja no devolvió fila.');
      await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'CAJA_ABIERTA',
        entidad: 'caja',
        entidadId: creada.id,
        datosDespues: { fecha: hoy, montoInicial },
        ip,
      });
      const caja = await leerCaja(tx, creada.id, ahora);
      if (!caja) throw noEncontrado();
      return { caja, creada: true };
    });
  }

  /**
   * `POST /api/cajas/{id}/egresos` (criterios 17 a 22): `registrarEgresoEnCaja` con la caja de la dirección (D4: el egreso nunca cae en una
   * caja distinta de la que la persona tiene en pantalla) y, después, la caja como está ahora con el movimiento. El `{id}` lo valida la
   * transacción después de `bloquearActorVigente`: un id que no es UUID responde el mismo 404 que uno inexistente o de otra academia.
   */
  async registrarEgreso(
    sesion: SesionVerificada,
    idPedido: string,
    datos: RegistrarEgreso,
    ip: string | null,
  ): Promise<ResultadoDeEgreso> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
        await bloquearActorVigente(
          tx,
          { id: actor.id, versionToken: actor.versionToken },
          { registro: this.registro, ip },
        );
        const ahora = this.reloj.ahora();
        const registrado = await registrarEgresoEnCaja(
          tx,
          {
            cajaId: idPedido,
            claveIdempotencia: datos.claveIdempotencia,
            descripcion: datos.descripcion,
            monto: aDecimal(datos.monto),
            comprobante: datos.comprobante,
            usuarioId: actor.id,
            ip,
          },
          ahora,
        );
        const caja = await leerCaja(tx, registrado.cajaId, ahora);
        const movimiento = caja?.movimientos.find((candidato) => candidato.id === registrado.id);
        if (!caja || !movimiento) throw noEncontrado();
        return { respuesta: { movimiento, caja }, creado: !registrado.repetido };
      });
    } catch (error) {
      throw await this.traducirChoque(error, actor.academiaId, 'egreso', actor.id);
    }
  }

  /**
   * `POST /api/cajas/{id}/cierre` (criterios 29 a 34 de 006; 23 y 24 de 030; 6 a 14 de 040): calcula el resumen con los movimientos de la caja (ya bloqueada),
   * suma el efectivo del desglose (nunca un total del cliente), calcula la diferencia de los tres métodos contra ese resumen, crea el cierre con la foto de
   * lo calculado, pasa la caja a `CERRADA` y audita, todo en una transacción. Cada persona cierra solo la suya; quien ve todas las cajas
   * (`VER_REPORTES_FINANCIEROS` en `TODO`: el administrador, P1) puede cerrar la caja abierta de otra persona, contando el efectivo. Orden de los errores: 404
   * (no existe, es de otra academia o es de otra persona) → `CLAVE_YA_USADA` (o el 200 de la clave repetida) → `CAJA_CERRADA` → `CAJA_CAMBIO` → 400 `observacion`.
   * El nombre de quien recibió queda en el cierre y en la auditoría, nunca en el registro técnico.
   */
  async cerrar(
    sesion: SesionVerificada,
    idPedido: string,
    datos: CerrarCaja,
    ip: string | null,
  ): Promise<RespuestaCaja> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
        const { actor: filaDelActor } = await bloquearActorVigente(
          tx,
          { id: actor.id, versionToken: actor.versionToken },
          { registro: this.registro, ip },
        );
        const ahora = this.reloj.ahora();
        // La caja de otra persona es como una inexistente (DT-6), salvo para quien ve todas las cajas (decide la matriz de permisos, no el nombre del rol).
        const caja = await bloquearCaja(
          tx,
          idPedido,
          alcanceDeCajas(filaDelActor.rol) === 'TODO' ? undefined : actor.id,
        );
        if (!caja) throw noEncontrado();

        const previos = await tx.cliente.$queryRaw<FilaDeCierrePrevio[]>`
          SELECT caja_id::text AS caja_id, declarado_yape::text AS declarado_yape, declarado_transferencia::text AS declarado_transferencia, recibido_por,
                 moneda_010::int AS moneda010, moneda_020::int AS moneda020, moneda_050::int AS moneda050, moneda_1::int AS moneda1,
                 moneda_2::int AS moneda2, moneda_5::int AS moneda5, billete_10::int AS billete10, billete_20::int AS billete20,
                 billete_50::int AS billete50, billete_100::int AS billete100, billete_200::int AS billete200
            FROM cierres_caja
           WHERE academia_id = ${tx.academiaId}::uuid AND clave_idempotencia = ${datos.claveIdempotencia}::uuid`;
        const previo = previos[0];
        if (previo) {
          if (previo.caja_id !== caja.id || !sonLosMismosDatos(previo, datos)) throw claveYaUsada();
          return this.respuestaDeCaja(tx, caja.id, ahora);
        }

        if (caja.estado === 'CERRADA') throw cajaCerrada();
        const resumen = await leerResumen(tx, caja.id, caja.monto_inicial);
        if (resumen.ultimoMovimiento !== datos.ultimoMovimientoVisto) throw cajaCambio(resumen.ultimoMovimiento);
        const declarado = {
          efectivo: aDecimal(sumarDesglose(datos.desglose)),
          yape: aDecimal(datos.declaradoYape),
          transferencia: aDecimal(datos.declaradoTransferencia),
        };
        const diferencias = calcularDiferencias(declarado, resumen.montos.esperado);
        const observacion = datos.observacion ?? null;
        if (diferencias.resultado !== 'CUADRA' && observacion === null) throw observacionObligatoria();

        const numeros = await tx.cliente.$queryRaw<{ numero: number }[]>`
          SELECT (coalesce(max(numero), 0) + 1)::int AS numero FROM cierres_caja
           WHERE academia_id = ${tx.academiaId}::uuid AND caja_id = ${caja.id}::uuid`;
        const numero = numeros[0]?.numero ?? 1;
        const tardio = esCierreTardio(caja.fecha, ahora);
        const esperado = {
          efectivo: aTextoMonto(resumen.montos.esperado.efectivo),
          yape: aTextoMonto(resumen.montos.esperado.yape),
          transferencia: aTextoMonto(resumen.montos.esperado.transferencia),
        };
        const conteo = datos.desglose;
        const contado = {
          montoDeclarado: aTextoMonto(declarado.efectivo),
          diferencia: aTextoMonto(diferencias.efectivo),
          declaradoYape: aTextoMonto(declarado.yape),
          declaradoTransferencia: aTextoMonto(declarado.transferencia),
          diferenciaYape: aTextoMonto(diferencias.yape),
          diferenciaTransferencia: aTextoMonto(diferencias.transferencia),
        };
        await tx.cliente.$executeRaw`
          INSERT INTO cierres_caja (academia_id, caja_id, numero, movimientos_hasta, monto_inicial, ingresos_efectivo, ingresos_yape,
                                    ingresos_transferencia, egresos_efectivo, esperado_efectivo, monto_declarado, diferencia, observacion,
                                    tardio, cerrado_por, cerrado_en, clave_idempotencia, creado_en, moneda_010, moneda_020, moneda_050,
                                    moneda_1, moneda_2, moneda_5, billete_10, billete_20, billete_50, billete_100, billete_200,
                                    declarado_yape, declarado_transferencia, diferencia_yape, diferencia_transferencia, recibido_por)
          VALUES (${tx.academiaId}::uuid, ${caja.id}::uuid, ${numero}::smallint, ${resumen.ultimoMovimiento}::int,
                  ${aTextoMonto(caja.monto_inicial)}::numeric, ${aTextoMonto(resumen.montos.ingresos.efectivo)}::numeric,
                  ${aTextoMonto(resumen.montos.ingresos.yape)}::numeric, ${aTextoMonto(resumen.montos.ingresos.transferencia)}::numeric,
                  ${aTextoMonto(resumen.montos.egresos.efectivo)}::numeric, ${esperado.efectivo}::numeric,
                  ${contado.montoDeclarado}::numeric, ${contado.diferencia}::numeric, ${observacion}, ${tardio}::boolean,
                  ${actor.id}::uuid, ${ahora}::timestamptz, ${datos.claveIdempotencia}::uuid, ${ahora}::timestamptz,
                  ${conteo.moneda010}::smallint, ${conteo.moneda020}::smallint, ${conteo.moneda050}::smallint, ${conteo.moneda1}::smallint,
                  ${conteo.moneda2}::smallint, ${conteo.moneda5}::smallint, ${conteo.billete10}::smallint, ${conteo.billete20}::smallint,
                  ${conteo.billete50}::smallint, ${conteo.billete100}::smallint, ${conteo.billete200}::smallint,
                  ${contado.declaradoYape}::numeric, ${contado.declaradoTransferencia}::numeric, ${contado.diferenciaYape}::numeric,
                  ${contado.diferenciaTransferencia}::numeric, ${datos.recibidoPor})`;
        await tx.cliente.$executeRaw`
          UPDATE cajas SET estado = 'CERRADA'::estado_caja, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${caja.id}::uuid`;
        await insertarEnAuditoriaDeAcademia(tx.cliente, tx.academiaId, ahora, {
          actorTipo: 'USUARIO',
          actorId: actor.id,
          accion: 'CAJA_CERRADA',
          entidad: 'caja',
          entidadId: caja.id,
          datosDespues: {
            numeroCierre: numero,
            esperado,
            desglose: conteo,
            ...contado,
            diferenciaTotal: aTextoMonto(diferencias.total),
            resultado: diferencias.resultado,
            recibidoPor: datos.recibidoPor,
            observacion,
            tardio,
          },
          ip,
        });
        return this.respuestaDeCaja(tx, caja.id, ahora);
      });
    } catch (error) {
      throw await this.traducirChoque(error, actor.academiaId, 'cierre', actor.id);
    }
  }

  /**
   * `POST /api/cajas/{id}/ajustes` (criterios 25 a 29 de 030; solo el administrador, `AJUSTAR_CAJA`): `registrarAjusteEnCaja` en la caja de la dirección (la
   * abierta de hoy de quien pide) y, después, la caja como está ahora con el movimiento. El `{id}` lo valida la transacción después de `bloquearActorVigente`:
   * un id que no es UUID, de otra academia o de otra persona responde el mismo 404 que uno inexistente. 201 con el ajuste nuevo; 200 si repite la clave.
   */
  async registrarAjuste(
    sesion: SesionVerificada,
    idPedido: string,
    datos: RegistrarAjuste,
    ip: string | null,
  ): Promise<ResultadoDeEgreso> {
    const actor = actorDeSesion(sesion);
    try {
      return await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
        await bloquearActorVigente(
          tx,
          { id: actor.id, versionToken: actor.versionToken },
          { registro: this.registro, ip },
        );
        const ahora = this.reloj.ahora();
        const registrado = await registrarAjusteEnCaja(
          tx,
          {
            cajaId: idPedido,
            claveIdempotencia: datos.claveIdempotencia,
            tipo: datos.tipo,
            monto: aDecimal(datos.monto),
            motivo: datos.motivo,
            cajaCorregidaId: datos.cajaCorregidaId,
            usuarioId: actor.id,
            ip,
          },
          ahora,
        );
        const caja = await leerCaja(tx, registrado.cajaId, ahora);
        const movimiento = caja?.movimientos.find((candidato) => candidato.id === registrado.id);
        if (!caja || !movimiento) throw noEncontrado();
        return { respuesta: { movimiento, caja }, creado: !registrado.repetido };
      });
    } catch (error) {
      throw await this.traducirChoque(error, actor.academiaId, 'ajuste', actor.id);
    }
  }

  private async respuestaDeCaja(tx: TransaccionAcademia, cajaId: string, ahora: Date): Promise<RespuestaCaja> {
    const caja = await leerCaja(tx, cajaId, ahora);
    if (!caja) throw noEncontrado();
    return { caja };
  }

  /**
   * El error que se responde cuando una escritura choca con un índice único (23505) que la lógica no alcanzó a decidir, por el nombre de la
   * restricción y después del `ROLLBACK` (regla «El 409 de un choque» de 004): nunca un 500. Para afinar el 409 de la apertura se relee la
   * caja en otra transacción; si esa lectura falla, se responde el 409 sin detalles. Cualquier otro error sube tal cual.
   */
  private async traducirChoque(
    error: unknown,
    academiaId: string,
    operacion: 'apertura' | 'egreso' | 'ajuste' | 'cierre',
    usuarioId: string,
  ): Promise<unknown> {
    const restriccion = restriccionDeUnicidadViolada(error);
    if (restriccion === null) return error;
    switch (restriccion) {
      case RESTRICCION_CLAVE_DE_CAJA:
      case RESTRICCION_CLAVE_DE_EGRESO:
      case RESTRICCION_CLAVE_DE_CIERRE:
        return claveYaUsada();
      case RESTRICCION_UN_CIERRE_VIGENTE:
        return cajaCerrada();
      case RESTRICCION_UNA_ABIERTA: {
        // La caja abierta de esta persona (solo de quien pide): nunca la de otra.
        const abierta = await this.cajaDeLaRestriccion(
          academiaId,
          sql`estado = 'ABIERTA'::estado_caja AND abierta_por = ${usuarioId}::uuid`,
        );
        if (operacion === 'apertura' && abierta !== null && abierta.fecha !== hoyEnLima(this.reloj.ahora())) {
          return cajaPendienteDeCierre(abierta.id, abierta.fecha);
        }
        return cajaYaAbierta(abierta?.id, abierta?.fecha);
      }
      default:
        return error;
    }
  }

  /** La caja (id y fecha) que cumple la condición, leída en una transacción nueva; `null` si no se encuentra o la lectura falla. */
  private async cajaDeLaRestriccion(
    academiaId: string,
    condicion: Fragmento,
  ): Promise<{ id: string; fecha: string } | null> {
    try {
      return await this.baseDatos.conAcademia(academiaId, async (tx) => {
        const filas = await tx.cliente.$queryRaw<{ id: string; fecha: string }[]>`
          SELECT id::text AS id, fecha::text AS fecha FROM cajas
           WHERE academia_id = ${tx.academiaId}::uuid AND ${condicion}
           ORDER BY fecha DESC LIMIT 1`;
        return filas[0] ?? null;
      });
    } catch (error) {
      this.registro.warn(
        { error: errorParaRegistro(error) },
        'No se pudo releer la caja del choque; se responde el 409 sin detalles',
      );
      return null;
    }
  }
}
