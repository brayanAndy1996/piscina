import { Inject, Injectable } from '@nestjs/common';
import {
  horaFinDeClaseParticular,
  type PagoPendiente,
  periodoDeMeses,
  type RechazarPago,
  type RespuestaPago,
  type RespuestaPagosPendientes,
  TOPE_DE_LA_BANDEJA,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { aTextoMonto } from '../../comun/dinero';
import { anioYMesEnLima } from '../../comun/fechas';
import { periodoDelCobro } from '../../comun/periodo';
import { PATRON_UUID } from '../../comun/validacion/patron-uuid';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { ENVIADOR_CORREO, type EnviadorCorreo, tipoDeError } from '../../infraestructura/correo';
import { BaseDatos, Decimal, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { hashearClave } from '../../infraestructura/seguridad';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { bloquearHorasParaCupo } from '../clases';
import { UsuariosService } from '../usuarios/usuarios.service';
import {
  type AcademiaDelAviso,
  type AvisoDeRenovacion,
  avisarPagoConfirmado,
  avisarPagoRechazado,
  avisarRenovacionConfirmada,
  avisarRenovacionRechazada,
  avisoDeRenovacion,
  type DestinatarioDelAviso,
  destinatariosDelAviso,
} from './avisos';
import {
  bloquearFilasDeLaClase,
  bloquearFilasDelPago,
  type DatosDelPagoLeido,
  type FilasDeLaClase,
  type FilasDelPago,
  horasDelCobro,
  leerDatosDelPago,
} from './bloqueos';
import { confirmarPagoEnTransaccion } from './confirmacion';
import { leerPago } from './cobros.service';
import { decidirAprobacion, decidirRechazo } from './dominio/estado-pago';
import { noEncontrado, pagoYaConfirmado, pagoYaRechazado } from './errores';

/** El aviso que se envía después de confirmar: el del cobro de una solicitud o el de una renovación; ninguno en un reintento (200). */
type AvisoPendiente =
  | { readonly tipo: 'PAGO'; readonly aviso: DestinatarioDelAviso }
  | { readonly tipo: 'RENOVACION'; readonly aviso: AvisoDeRenovacion }
  | null;

interface FilaPendiente {
  id: string;
  metodo: PagoPendiente['metodo'];
  monto: string;
  numero_operacion: string;
  fecha_operacion: string;
  registrado_en: Date;
  /** Nulo en una renovación (010a): el cobro no tiene solicitud. */
  solicitud_id: string | null;
  codigo: string | null;
  nombres: string;
  apellidos: string;
  dni: string;
  /** El primer mes y la cantidad de meses del cobro; nulos en el pago de una clase particular (016): no tiene cobro. */
  anio: number | null;
  mes: number | null;
  meses: number | null;
  /** Solo en el pago de una clase particular (016, criterio 22). */
  clase_id: string | null;
  clase_fecha: string | null;
  clase_hora_inicio: string | null;
  clase_duracion: number | null;
  entrenador_nombres: string | null;
  entrenador_apellidos: string | null;
}

/** Las filas bloqueadas de un pago: las de su cobro o las de su clase particular (016), y el pago entre ellas. */
type PagoBloqueadoConSusFilas =
  | { readonly tipo: 'COBRO'; readonly filas: FilasDelPago; readonly pago: FilasDelPago['pagos'][number] }
  | { readonly tipo: 'CLASE'; readonly filas: FilasDeLaClase; readonly pago: FilasDeLaClase['pagos'][number] };

/**
 * Verificación de los pagos de Yape y transferencia (spec 007b, criterios 45 a 52; HU-09, RN-21, D-04, D-23). La academia sale siempre de la
 * sesión. Las lecturas de la bandeja (la lista y el comprobante) y las dos escrituras:
 *
 * - `aprobar`: una lectura corta previa (sin bloqueos) trae el alumno y su DNI desde el pago y, solo si todavía es un cliente, se calcula el
 *   hash argon2 de su contraseña inicial **antes** de abrir la transacción (criterio 23). La transacción toma `usuarios` (actor) → consultivo del
 *   DNI → `alumnos` → `solicitudes_inscripcion` → `cobros` → `matriculas` → `pagos` → las horas de todos los meses (`bloquearHorasParaCupo`: confirmada, aparta su lugar para el mes siguiente, D-06) → la caja, al final
 *   (criterio 19). Orden de las decisiones: 404 → 200 si ya está `CONFIRMADO` → `PAGO_YA_RECHAZADO` → `DNI_DEL_PERSONAL` → la caja.
 * - `rechazar`: las mismas filas y, como libera el cupo de las matrículas, las horas antes de escribir (`bloquearHorasParaCupo`); no toca la caja.
 *
 * Los correos van después de confirmar, sin esperar (D-19). Un reintento (200) no escribe, no audita y no envía nada.
 */
@Injectable()
export class VerificacionService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    private readonly usuarios: UsuariosService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    @Inject(ENVIADOR_CORREO) private readonly correo: EnviadorCorreo,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(VerificacionService.name);
  }

  /**
   * `GET /api/pagos/pendientes` (criterio 45): los pagos `PENDIENTE_VERIFICACION` de la academia, del más antiguo al más nuevo (y, a igual
   * instante, por id: el orden es estable), como mucho 200. Una lectura: no bloquea, no escribe y no audita. `mesTerminado` compara el mes de la
   * matrícula con el mes de «hoy» en Lima (criterio 52). Sin datos médicos, apoderado, token, clave del archivo, número normalizado ni IP.
   */
  async listarPendientes(academiaId: string): Promise<RespuestaPagosPendientes> {
    const hoy = anioYMesEnLima(this.reloj.ahora());
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) =>
        tx.cliente.$queryRaw<FilaPendiente[]>`
        SELECT p.id::text AS id, p.metodo::text AS metodo, p.monto::text AS monto, p.numero_operacion,
               p.fecha_operacion::text AS fecha_operacion, p.registrado_en, s.id::text AS solicitud_id, s.codigo,
               a.nombres, a.apellidos, a.dni, c.anio::int AS anio, c.mes::int AS mes, c.meses::int AS meses,
               cp.id::text AS clase_id, to_char(cp.fecha, 'YYYY-MM-DD') AS clase_fecha, to_char(cp.hora_inicio, 'HH24:MI') AS clase_hora_inicio,
               cp.duracion_minutos::int AS clase_duracion, ue.nombres AS entrenador_nombres, ue.apellidos AS entrenador_apellidos
          FROM pagos p
          LEFT JOIN cobros c ON c.academia_id = p.academia_id AND c.id = p.cobro_id
          LEFT JOIN clases_particulares cp ON cp.academia_id = p.academia_id AND cp.id = p.clase_particular_id
          LEFT JOIN usuarios ue ON ue.academia_id = cp.academia_id AND ue.id = cp.entrenador_id
          LEFT JOIN solicitudes_inscripcion s ON s.academia_id = c.academia_id AND s.id = c.solicitud_id
          JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
         WHERE p.academia_id = ${academiaId}::uuid AND p.estado = 'PENDIENTE_VERIFICACION'::estado_pago
         ORDER BY p.registrado_en, p.id
         LIMIT ${TOPE_DE_LA_BANDEJA}::int`,
    );
    return {
      pagos: filas.map((fila) => {
        // El pago de una clase particular (016, criterio 22): sin solicitud, con el mes de la fecha de la clase, `mesTerminado` falso y la clave `claseParticular`, que solo
        // aparece en esos pagos (la bandeja de una matrícula no cambia).
        if (
          fila.clase_id !== null &&
          fila.clase_fecha !== null &&
          fila.clase_hora_inicio !== null &&
          fila.clase_duracion !== null
        ) {
          return {
            id: fila.id,
            metodo: fila.metodo,
            monto: aTextoMonto(fila.monto),
            numeroOperacion: fila.numero_operacion,
            fechaOperacion: fila.fecha_operacion,
            enviadoEn: fila.registrado_en.toISOString(),
            solicitud: null,
            cliente: { nombres: fila.nombres, apellidos: fila.apellidos, dni: fila.dni },
            periodo: periodoDeMeses(fila.clase_fecha.slice(0, 7), 1),
            mesTerminado: false,
            claseParticular: {
              id: fila.clase_id,
              fecha: fila.clase_fecha,
              horaInicio: fila.clase_hora_inicio,
              horaFin: horaFinDeClaseParticular(fila.clase_hora_inicio, fila.clase_duracion),
              entrenador: { nombres: fila.entrenador_nombres ?? '', apellidos: fila.entrenador_apellidos ?? '' },
            },
          };
        }
        // Es la única comprobación de que un pago pendiente tiene matrícula o clase particular.
        const { anio, mes, meses } = fila;
        if (anio === null || mes === null || meses === null)
          throw new Error('Un pago no tiene cobro ni clase particular.');
        return {
          id: fila.id,
          metodo: fila.metodo,
          monto: aTextoMonto(fila.monto),
          numeroOperacion: fila.numero_operacion,
          fechaOperacion: fila.fecha_operacion,
          enviadoEn: fila.registrado_en.toISOString(),
          solicitud:
            fila.solicitud_id === null || fila.codigo === null ? null : { id: fila.solicitud_id, codigo: fila.codigo },
          cliente: { nombres: fila.nombres, apellidos: fila.apellidos, dni: fila.dni },
          periodo: periodoDelCobro({ anio, mes, meses }),
          // El primer mes del cobro (039b): los demás siguen vigentes al aprobarlo.
          mesTerminado: anio * 12 + mes < hoy.anio * 12 + hoy.mes,
        };
      }),
    };
  }

  /**
   * `GET /api/pagos/{id}/comprobante` (criterio 46): la imagen guardada de un pago de Yape o transferencia, en cualquier estado. Una lectura
   * corta del pago (método y clave del archivo) y, fuera de la transacción, la lectura del archivo con la academia de la sesión. Un pago en
   * efectivo, inexistente, de otra academia o con un id que no es UUID responde el mismo 404 `NO_ENCONTRADO`, sin tocar el almacén. Si el
   * archivo falta, es un fallo del servidor (500) sin datos del archivo: la respuesta nunca lleva la clave ni la ruta. No audita.
   */
  async leerComprobante(academiaId: string, idPedido: string): Promise<Buffer> {
    if (!PATRON_UUID.test(idPedido)) throw noEncontrado();
    const id = idPedido.toLowerCase();
    const clave = await this.baseDatos.conAcademia(academiaId, async (tx) => {
      const filas = await tx.cliente.$queryRaw<{ comprobante_clave: string | null }[]>`
        SELECT comprobante_clave FROM pagos
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND metodo <> 'EFECTIVO'::metodo_pago`;
      return filas[0]?.comprobante_clave ?? null;
    });
    if (clave === null) throw noEncontrado();
    try {
      return await this.almacen.leer(academiaId, clave);
    } catch (error) {
      this.registro.error({ academiaId, error: { tipo: tipoDeError(error) } }, 'No se pudo leer el comprobante');
      // El filtro de errores responde 500 `ERROR_INTERNO` sin el mensaje ni la causa; los errores del almacén nunca llevan la ruta ni la clave.
      throw new Error('No se pudo leer el comprobante del pago.', { cause: error });
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/pagos/{id}/aprobacion (criterios 47, 48 y 52)
  // -------------------------------------------------------------------------------------------------------------------------------

  async aprobar(sesion: SesionVerificada, pagoIdPedido: string, ip: string | null): Promise<RespuestaPago> {
    const actor = actorDeSesion(sesion);
    // Lectura corta, sin bloqueos y fuera de la transacción: el DNI del alumno y, solo si es un cliente (hay cuenta por crear), el hash de su
    // contraseña inicial, que tarda decenas de milisegundos (criterio 23).
    const leido = await this.baseDatos.conAcademia(actor.academiaId, (tx) => leerDatosDelPago(tx, pagoIdPedido));
    const claveHash = leido?.esCliente === true ? await hashearClave(leido.dni) : null;

    const resultado = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      // 1. El actor sigue vigente: 401 antes que cualquier 404 o 409.
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      const bloqueadas = await this.bloquearElPago(tx, pagoIdPedido, leido);
      const pago = bloqueadas.pago;
      // 2. La decisión (criterio 48): ya confirmado, 200 con el mismo pago; rechazado, 409.
      const decision = decidirAprobacion(pago.estado);
      if (decision === 'RECHAZADO_ANTES') throw pagoYaRechazado();
      if (decision === 'YA_CONFIRMADO') return { respuesta: await this.respuestaDelPago(tx, pago.id), aviso: null };

      // Las horas de todos los meses del cobro (038b, criterio 20; 039b): al confirmarse, la matrícula de este mes aparta su lugar para el siguiente (D-06), así que se ordena con quien cuenta esas horas.
      if (bloqueadas.tipo === 'COBRO') {
        await bloquearHorasParaCupo(tx, horasDelCobro(bloqueadas.filas));
      }

      // 3. «Ahora» después de bloquear las filas: toda decisión de la transacción usa este instante (DT-10).
      const ahora = this.reloj.ahora();
      // El pago de una clase particular (016, criterio 22): la confirmación deja la clase `PAGADA`, aunque su fecha ya haya pasado o se haya reprogramado; sin cuenta que crear y
      // sin correo (DR-8). La caja entra con el método real, sin sumar al efectivo (D-04).
      if (bloqueadas.tipo === 'CLASE') {
        await confirmarPagoEnTransaccion(
          tx,
          this.usuarios,
          {
            pagoId: pago.id,
            alumnoId: bloqueadas.filas.alumno.id,
            cobroId: null,
            claseParticularId: bloqueadas.filas.clase.id,
            solicitudId: null,
            concepto: pago.concepto,
            metodo: pago.metodo,
            monto: new Decimal(pago.monto),
            claveHash: null,
            actor: { id: actor.id },
            ip,
          },
          ahora,
        );
        return { respuesta: await this.respuestaDelPago(tx, pago.id), aviso: null };
      }
      const { filas } = bloqueadas;
      // 4. La confirmación (criterio 20): el DNI del personal y la caja, al final, los decide ella. Con el método real del pago (YAPE o
      //    TRANSFERENCIA), que no suma al efectivo esperado (D-04).
      await confirmarPagoEnTransaccion(
        tx,
        this.usuarios,
        {
          pagoId: pago.id,
          alumnoId: filas.alumno.id,
          cobroId: filas.cobro.id,
          solicitudId: filas.solicitud?.id ?? null,
          concepto: pago.concepto,
          metodo: pago.metodo,
          monto: new Decimal(pago.monto),
          claveHash,
          actor: { id: actor.id },
          ip,
        },
        ahora,
      );
      return {
        respuesta: await this.respuestaDelPago(tx, pago.id),
        aviso: await this.avisoDe(tx, filas, ahora),
      };
    });
    if (resultado.aviso?.tipo === 'PAGO') {
      avisarPagoConfirmado(this.correo, this.registro, this.academiaDe(sesion), resultado.aviso.aviso);
    } else if (resultado.aviso?.tipo === 'RENOVACION') {
      avisarRenovacionConfirmada(this.correo, this.registro, this.academiaDe(sesion), resultado.aviso.aviso);
    }
    return resultado.respuesta;
  }

  // -------------------------------------------------------------------------------------------------------------------------------
  // POST /api/pagos/{id}/rechazo (criterios 49, 50 y 52)
  // -------------------------------------------------------------------------------------------------------------------------------

  async rechazar(
    sesion: SesionVerificada,
    pagoIdPedido: string,
    datos: RechazarPago,
    ip: string | null,
  ): Promise<RespuestaPago> {
    const actor = actorDeSesion(sesion);
    const leido = await this.baseDatos.conAcademia(actor.academiaId, (tx) => leerDatosDelPago(tx, pagoIdPedido));

    const resultado = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      const bloqueadas = await this.bloquearElPago(tx, pagoIdPedido, leido);
      const pago = bloqueadas.pago;
      // La decisión (criterio 49): ya rechazado, 200 con el pago como está (sin escribir, auditar ni avisar); confirmado, 409.
      const decision = decidirRechazo(pago.estado);
      if (decision === 'CONFIRMADO_ANTES') throw pagoYaConfirmado();
      if (decision === 'YA_RECHAZADO') return { respuesta: await this.respuestaDelPago(tx, pago.id), aviso: null };

      // El pago de una clase particular no libera cupo ni toca matrículas: no hay cupo que liberar (016, criterio 22). La clase sigue `AUTORIZADA` y vuelve a «por cobrar».
      // Las horas de todos los meses del cobro, en una sola llamada y antes de escribir: el rechazo libera su cupo (RN-28, criterio 50; 039b, criterio 20). Quien las
      // tuvo antes (un envío o un cobro por el último cupo) ya terminó.
      if (bloqueadas.tipo === 'COBRO') {
        await bloquearHorasParaCupo(tx, horasDelCobro(bloqueadas.filas));
      }
      const ahora = this.reloj.ahora();
      await tx.cliente.$executeRaw`
        UPDATE pagos
           SET estado = 'RECHAZADO'::estado_pago, verificado_por = ${actor.id}::uuid, verificado_en = ${ahora}::timestamptz,
               motivo_rechazo = ${datos.motivo}, actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND id = ${pago.id}::uuid`;
      if (bloqueadas.tipo === 'COBRO') {
        // Todos los meses del cobro dejan de ocupar cupo a la vez: `CANCELADA` y sin vencimiento (lo exige `matriculas_reserva_coherente`). La solicitud sigue
        // `PENDIENTE_PAGO` en la fila y se ve `PAGO_RECHAZADO` (o `VENCIDA` si el primer mes ya terminó, criterio 52; 039b, criterio 20).
        await tx.cliente.$executeRaw`
          UPDATE matriculas SET estado = 'CANCELADA'::estado_matricula, reserva_vence_en = NULL, actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND cobro_id = ${bloqueadas.filas.cobro.id}::uuid`;
      }
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: 'PAGO_RECHAZADO',
        entidad: 'pago',
        entidadId: pago.id,
        motivo: datos.motivo,
        datosAntes: { estado: 'PENDIENTE_VERIFICACION' },
        datosDespues: { estado: 'RECHAZADO' },
        ip,
      });
      // Sin avisos para la clase particular (DR-8): la persona está en recepción y se lleva su ticket.
      if (bloqueadas.tipo === 'CLASE') return { respuesta: await this.respuestaDelPago(tx, pago.id), aviso: null };
      return {
        respuesta: await this.respuestaDelPago(tx, pago.id),
        aviso: await this.avisoDe(tx, bloqueadas.filas, ahora),
      };
    });
    if (resultado.aviso?.tipo === 'PAGO') {
      avisarPagoRechazado(this.correo, this.registro, this.academiaDe(sesion), resultado.aviso.aviso, datos.motivo);
    } else if (resultado.aviso?.tipo === 'RENOVACION') {
      avisarRenovacionRechazada(
        this.correo,
        this.registro,
        this.academiaDe(sesion),
        resultado.aviso.aviso,
        datos.motivo,
      );
    }
    return resultado.respuesta;
  }

  /**
   * Las filas del pago, en el orden de la regla, y el pago entre ellas. 404 `NO_ENCONTRADO` si el id no es un UUID, no existe, es de otra
   * academia o las filas cambiaron de forma que ya no coinciden. Va después de `bloquearActorVigente` (AT-2 de 004).
   */
  private async bloquearElPago(
    tx: TransaccionAcademia,
    pagoIdPedido: string,
    leido: DatosDelPagoLeido | null,
  ): Promise<PagoBloqueadoConSusFilas> {
    if (leido === null) throw noEncontrado();
    const pagoId = pagoIdPedido.toLowerCase();
    // El pago de una clase particular (016): alumno → clase → pagos de la clase, el mismo orden que el cobro (criterio 26).
    if (leido.claseParticularId !== null) {
      const filas = await bloquearFilasDeLaClase(tx, {
        claseId: leido.claseParticularId,
        alumnoIdsAdicionales: [leido.alumnoId],
      });
      const pago = filas?.pagos.find((fila) => fila.id === pagoId);
      if (filas === null || pago === undefined) throw noEncontrado();
      return { tipo: 'CLASE', filas, pago };
    }
    if (leido.cobroId === null) throw noEncontrado();
    const filas = await bloquearFilasDelPago(tx, {
      pagoId: pagoIdPedido,
      leido: { ...leido, cobroId: leido.cobroId },
    });
    const pago = filas?.pagos.find((fila) => fila.id === pagoId);
    if (filas === null || pago === undefined) throw noEncontrado();
    return { tipo: 'COBRO', filas, pago };
  }

  /**
   * A quién avisar después de confirmar la aprobación o el rechazo: con solicitud, el aviso del cobro de la 007 (con su código); sin ella (una
   * renovación, spec 010a, DR-7), el de la renovación (con el periodo y el plan). Se lee dentro de la transacción; el envío va después de confirmarla.
   */
  private async avisoDe(tx: TransaccionAcademia, filas: FilasDelPago, ahora: Date): Promise<AvisoPendiente> {
    if (filas.solicitud !== null) {
      const periodo = periodoDelCobro(filas.cobro);
      const aviso = await destinatariosDelAviso(tx, filas.alumno.id, filas.solicitud.codigo, periodo, ahora);
      return { tipo: 'PAGO', aviso };
    }
    return { tipo: 'RENOVACION', aviso: await avisoDeRenovacion(tx, filas.alumno.id, filas.cobro.id, ahora) };
  }

  private async respuestaDelPago(tx: TransaccionAcademia, pagoId: string): Promise<RespuestaPago> {
    const pago = await leerPago(tx, pagoId);
    if (pago === null) throw new Error('El pago verificado no existe.');
    return { pago };
  }

  private academiaDe(sesion: SesionVerificada): AcademiaDelAviso {
    return { id: sesion.usuario.academiaId, nombre: sesion.academia.nombre, nombreCorto: sesion.academia.nombreCorto };
  }
}
