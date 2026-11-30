import { Inject, Injectable } from '@nestjs/common';
import type { AplicarDescuento, RespuestaSolicitudPanel } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import { buscarIdPorTexto, escribirDescuentoAplicado, exigirDescuento, paraEscribir } from '../descuentos/aplicacion';
import { descuentoNoAplicable } from '../descuentos/errores';
import { estadoVisible } from '../inscripciones/estado-visible';
import { leerElementosDelPanel } from '../inscripciones/panel-solicitudes';
import { aTextoMonto } from '../../comun/dinero';
import { type FilasDelCobro, bloquearFilasDelCobro, leerDniDeLaSolicitud } from './bloqueos';
import { descuentoAplicadoDe, totalACobrar } from './dominio/total';
import { noEncontrado, solicitudNoAjustable } from './errores';

/** Lo que se audita de la matrícula antes y después: el descuento aplicado (o `null`) y el total con dos decimales. Sin DNI. */
interface InstantaneaDelDescuento {
  descuento: ReturnType<typeof descuentoAplicadoDe> | null;
  total: string;
}

/**
 * Aplicar, reemplazar o quitar un código de descuento en una solicitud sin pagar (spec 015, criterios 21 a 23 y 26; HU-10, 2.1, RN-22, DR-7). La academia sale siempre de
 * la sesión. Toma las mismas filas que el cobro y el ajuste (`bloquearFilasDelCobro`, sin clases ni caja): `usuarios` (actor) → consultivo del DNI → `alumnos` →
 * `solicitudes_inscripcion` → `matriculas` → `pagos`; así un cobro, un ajuste y un cambio de código sobre la misma solicitud se ordenan sin interbloqueos (criterio 22). Después,
 * los códigos (el nuevo y el que tenía, en una sola sentencia por id, criterio 30). Orden de las respuestas: actor (401) → solicitud (404) → estado (409
 * `SOLICITUD_NO_AJUSTABLE`) → código (409 `DESCUENTO_NO_APLICABLE`, con `LIMITE_DEL_ALUMNO`).
 */
@Injectable()
export class DescuentoSolicitudService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DescuentoSolicitudService.name);
  }

  /** `PUT /api/solicitudes/{id}/descuento` (criterio 21). El mismo código que ya tiene: 200 sin escribir ni auditar. */
  async aplicar(
    sesion: SesionVerificada,
    solicitudIdPedido: string,
    datos: AplicarDescuento,
    ip: string | null,
  ): Promise<RespuestaSolicitudPanel> {
    return this.cambiar(sesion, solicitudIdPedido, ip, async (tx, filas, ahora) => {
      const idNuevo = await buscarIdPorTexto(tx, datos.codigo);
      // El mismo código que ya tiene (aunque ya esté agotado por ella misma o vencido): nada que escribir.
      if (idNuevo !== null && idNuevo === filas.matricula.descuentoId) return { cambia: false };
      if (idNuevo === null) throw descuentoNoAplicable('NO_EXISTE');
      const descuento = await exigirDescuento(tx, {
        texto: datos.codigo,
        planId: filas.matricula.planId,
        alumnoId: filas.alumno.id,
        ahora,
        excluirMatriculaId: filas.matricula.id,
        bloquearTambien: filas.matricula.descuentoId === null ? [] : [filas.matricula.descuentoId],
      });
      return { cambia: true, nuevo: paraEscribir(descuento), accion: 'MATRICULA_DESCUENTO_APLICADO' };
    });
  }

  /** `DELETE /api/solicitudes/{id}/descuento` (criterio 21). Sin código que quitar: 200 sin escribir ni auditar. */
  async quitar(
    sesion: SesionVerificada,
    solicitudIdPedido: string,
    ip: string | null,
  ): Promise<RespuestaSolicitudPanel> {
    return this.cambiar(sesion, solicitudIdPedido, ip, (_tx, filas) =>
      Promise.resolve(
        filas.matricula.descuentoId === null
          ? { cambia: false as const }
          : { cambia: true as const, nuevo: null, accion: 'MATRICULA_DESCUENTO_QUITADO' as const },
      ),
    );
  }

  private async cambiar(
    sesion: SesionVerificada,
    solicitudIdPedido: string,
    ip: string | null,
    decidir: (
      tx: TransaccionAcademia,
      filas: FilasDelCobro,
      ahora: Date,
    ) => Promise<
      | { cambia: false }
      | {
          cambia: true;
          nuevo: ReturnType<typeof paraEscribir> | null;
          accion: 'MATRICULA_DESCUENTO_APLICADO' | 'MATRICULA_DESCUENTO_QUITADO';
        }
    >,
  ): Promise<RespuestaSolicitudPanel> {
    const actor = actorDeSesion(sesion);
    return this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      // 1. El actor sigue vigente: 401 antes que cualquier 404 o 409.
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      // 2. La solicitud (404) y sus filas, en el orden de la regla: consultivo del DNI → alumno → solicitud → matrícula → pagos.
      const previa = await leerDniDeLaSolicitud(tx, solicitudIdPedido);
      if (previa === null) throw noEncontrado();
      const filas = await bloquearFilasDelCobro(tx, {
        solicitudId: solicitudIdPedido,
        alumnoId: previa.alumnoId,
        dni: previa.dni,
      });
      if (filas === null) throw noEncontrado();
      const ahora = this.reloj.ahora();
      // 3. El estado: solo `PENDIENTE_PAGO` y `PAGO_RECHAZADO` (con un comprobante en revisión o ya pagada, el monto es el del pago).
      const estado = estadoVisible(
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
      if (estado !== 'PENDIENTE_PAGO' && estado !== 'PAGO_RECHAZADO') throw solicitudNoAjustable(estado);

      // 4. El código: validarlo y bloquearlo (el nuevo y el que tenía, en una sola sentencia). Nada se escribe si no se acepta.
      const decision = await decidir(tx, filas, ahora);
      if (decision.cambia) {
        const antes = await this.instantanea(tx, filas.matricula, filas.matricula.descuentoId);
        await escribirDescuentoAplicado(tx, filas.matricula.id, decision.nuevo, ahora);
        const despues = await this.instantanea(
          tx,
          {
            ...filas.matricula,
            descuentoId: decision.nuevo?.id ?? null,
            descuento: decision.nuevo === null ? null : { tipo: decision.nuevo.tipo, valor: decision.nuevo.valor },
          },
          decision.nuevo?.id ?? null,
        );
        await this.auditoria.registrarEnAcademia(tx, {
          actorTipo: 'USUARIO',
          actorId: actor.id,
          accion: decision.accion,
          entidad: 'matricula',
          entidadId: filas.matricula.id,
          datosAntes: antes,
          datosDespues: despues,
          ip,
        });
      }
      const [solicitud] = await leerElementosDelPanel(tx, ahora, { id: filas.solicitud.id });
      if (!solicitud) throw noEncontrado();
      return { solicitud };
    });
  }

  /** El descuento aplicado y el total de una matrícula, para la auditoría (sin DNI ni ids): el código sale de su fila, que no cambia nunca. */
  private async instantanea(
    tx: TransaccionAcademia,
    matricula: FilasDelCobro['matricula'],
    descuentoId: string | null,
  ): Promise<InstantaneaDelDescuento> {
    const codigo = await this.codigoDe(tx, descuentoId);
    return {
      descuento: descuentoAplicadoDe(matricula, codigo) ?? null,
      total: aTextoMonto(totalACobrar(matricula)),
    };
  }

  private async codigoDe(tx: TransaccionAcademia, descuentoId: string | null): Promise<string | null> {
    if (descuentoId === null) return null;
    const filas = await tx.cliente.$queryRaw<{ codigo: string }[]>`
      SELECT codigo FROM descuentos WHERE academia_id = ${tx.academiaId}::uuid AND id = ${descuentoId}::uuid`;
    return filas[0]?.codigo ?? null;
  }
}
