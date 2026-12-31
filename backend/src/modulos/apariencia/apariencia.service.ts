import { Inject, Injectable } from '@nestjs/common';
import type { ColoresDeAcademia, RespuestaApariencia } from '@aquagestion/contratos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { leerAparienciaDePlataforma, leerColores } from './lectura';

/** Acción y entidad de la auditoría de los colores (spec 048, criterio 7). El id de la entidad es el de la academia. */
export const ACCION_COLORES_DE_ACADEMIA_CAMBIADOS = 'COLORES_DE_ACADEMIA_CAMBIADOS';
const ENTIDAD_APARIENCIA = 'apariencia_academia';

const sonIguales = (a: ColoresDeAcademia, b: ColoresDeAcademia): boolean =>
  a.colorBotones === b.colorBotones && a.colorEncabezados === b.colorEncabezados;

/**
 * La apariencia de una academia vista por el Superadmin (spec 048): consultar y guardar los colores (las imágenes, en `FondosService`). Todo corre con `conAcademia` de la academia de la dirección,
 * que responde 404 `ACADEMIA_NO_ENCONTRADA` o 403 `ACADEMIA_SUSPENDIDA`.
 */
@Injectable()
export class AparienciaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  /** `GET /api/plataforma/academias/{id}/apariencia`: no escribe. */
  consultar(academiaId: string): Promise<RespuestaApariencia> {
    return this.baseDatos.conAcademia(academiaId, (tx) => leerAparienciaDePlataforma(tx));
  }

  /**
   * `PUT …/apariencia/colores`: los dos colores a la vez, con la auditoría en la misma transacción. Con los mismos valores no
   * escribe ni audita. El `FOR UPDATE` de la fila ordena los cambios simultáneos: el «antes» del segundo es el «después» del
   * primero.
   */
  guardarColores(
    academiaId: string,
    nuevos: ColoresDeAcademia,
    superadminId: string,
    ip: string | null,
  ): Promise<RespuestaApariencia> {
    return this.baseDatos.conAcademia(academiaId, async (tx) => {
      // Sin cambios no se crea ni la fila.
      if (sonIguales(await leerColores(tx), nuevos)) return leerAparienciaDePlataforma(tx);

      const ahora = this.reloj.ahora();
      await tx.cliente.$executeRaw`
        INSERT INTO apariencias_academia (academia_id, creado_en, actualizado_en)
        VALUES (${tx.academiaId}::uuid, ${ahora}::timestamptz, ${ahora}::timestamptz)
        ON CONFLICT (academia_id) DO NOTHING`;
      await tx.cliente.$queryRaw`
        SELECT academia_id FROM apariencias_academia WHERE academia_id = ${tx.academiaId}::uuid FOR UPDATE`;
      // Con la fila bloqueada se lee lo último confirmado: es el «antes» de la auditoría.
      const previos = await leerColores(tx);
      if (sonIguales(previos, nuevos)) return leerAparienciaDePlataforma(tx);

      await tx.cliente.$executeRaw`
        UPDATE apariencias_academia
           SET color_botones = ${nuevos.colorBotones}, color_encabezados = ${nuevos.colorEncabezados},
               actualizado_en = ${ahora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'SUPERADMIN',
        actorId: superadminId,
        accion: ACCION_COLORES_DE_ACADEMIA_CAMBIADOS,
        entidad: ENTIDAD_APARIENCIA,
        entidadId: tx.academiaId,
        datosAntes: previos,
        datosDespues: nuevos,
        ip,
      });
      return leerAparienciaDePlataforma(tx);
    });
  }
}
