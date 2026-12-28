import { Injectable, NotFoundException } from '@nestjs/common';
import { detalleDeAuditoriaSchema, type DetalleDeAuditoria } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import type { SesionVerificada } from '../autenticacion/tipos';
import { CATALOGO } from './dominio/catalogo';
import { describirDatos, motivoVisible } from './dominio/descripcion';
import { filaDelRegistro } from './filas';
import { leerRegistro, type Registro } from './lectura';
import { Referencias } from './referencias';

/**
 * `GET /api/auditoria/{id}` (spec 036, criterios 11 a 16): la fila y los datos del catálogo en palabras. Una sola transacción `REPEATABLE READ`, sin bloqueos y sin
 * escribir nada (criterio 17). Un registro de otra academia o que no existe, el mismo 404. Si guarda un dato que el catálogo no conoce, el registro técnico anota la
 * operación y el nombre del dato, nunca el valor (criterio 14).
 */
@Injectable()
export class DetalleDeAuditoriaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(DetalleDeAuditoriaService.name);
  }

  async leer(sesion: SesionVerificada, id: string): Promise<DetalleDeAuditoria> {
    const { detalle, accion, desconocidos } = await this.baseDatos.conAcademia(
      sesion.usuario.academiaId,
      async (tx) => {
        const registro = await leerRegistro(tx, id);
        if (registro === null) throw new NotFoundException();
        return this.armar(tx, registro);
      },
      { aislamiento: 'RepeatableRead' },
    );
    if (desconocidos.length > 0) {
      this.registro.warn(
        { operacion: accion, datos: desconocidos },
        'Auditoría: hay datos guardados que el catálogo no conoce y no se muestran.',
      );
    }
    return detalleDeAuditoriaSchema.parse(detalle);
  }

  private async armar(tx: TransaccionAcademia, registro: Registro) {
    const referencias = await Referencias.leer(tx, [registro], true);
    const operacion = CATALOGO.get(registro.accion);
    const { datos, desconocidos } =
      operacion === undefined
        ? { datos: [], desconocidos: [] }
        : describirDatos(operacion, registro, {
            nombre: referencias.nombre,
            pago: () => referencias.pago(registro),
            desconocido: () => undefined,
          });
    // De una operación que no está en el catálogo no se sabe qué guarda: no se muestra nada y se dice que hay algo.
    const hayOtrosDatos =
      operacion === undefined ? registro.antes !== null || registro.despues !== null : desconocidos.length > 0;
    const detalle: DetalleDeAuditoria = {
      ...filaDelRegistro(registro, referencias),
      ip: referencias.ip(registro),
      datos,
      motivo: motivoVisible(operacion, registro.motivo),
      hayOtrosDatos,
      tieneDatosAnteriores: await this.tieneDatosAnteriores(tx, registro),
    };
    return { detalle, accion: registro.accion, desconocidos };
  }

  /** Si la edición de un alumno guardó los valores de antes (042). Solo se mira que exista: los valores no se leen aquí. */
  private async tieneDatosAnteriores(tx: TransaccionAcademia, registro: Registro): Promise<boolean> {
    if (registro.accion !== 'ALUMNO_DATOS_EDITADOS') return false;
    const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM cambios_datos_alumno
       WHERE academia_id = ${tx.academiaId}::uuid AND auditoria_id = ${registro.id}::uuid`;
    return filas.length > 0;
  }
}
