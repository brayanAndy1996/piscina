import { Inject, Injectable } from '@nestjs/common';
import {
  consultaAuditoriaSchema,
  FILAS_POR_PAGINA_DE_AUDITORIA,
  respuestaAuditoriaSchema,
  type RespuestaAuditoria,
} from '@aquagestion/contratos';
import { BaseDatos, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import type { SesionVerificada } from '../autenticacion/tipos';
import { instantesDelRangoEnLima } from '../reportes/dominio/instantes';
import { consultaInvalida } from '../reportes/errores';
import { resolverConsultaDeAuditoria } from './consulta';
import { filaDelRegistro } from './filas';
import { leerPagina, leerRegistro, type Posicion } from './lectura';
import { leerObjetosDelAlumno } from './objetos-del-alumno';
import { Referencias } from './referencias';

/**
 * `GET /api/auditoria` (spec 036, criterios 6 a 10): una sola transacción `REPEATABLE READ` de la academia de la sesión, sin bloqueos y sin escribir nada
 * (criterio 17). Los parámetros se comprueban antes de abrirla.
 */
@Injectable()
export class ListaDeAuditoriaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async leer(sesion: SesionVerificada, cruda: Record<string, string | string[]>): Promise<RespuestaAuditoria> {
    const consulta = resolverConsultaDeAuditoria(consultaAuditoriaSchema, cruda, this.reloj.ahora());
    const { filas, hayMas } = await this.baseDatos.conAcademia(
      sesion.usuario.academiaId,
      async (tx) => {
        const despuesDe = consulta.despuesDe === undefined ? undefined : await this.posicion(tx, consulta.despuesDe);
        const objetos =
          consulta.alumnoId === undefined ? undefined : await leerObjetosDelAlumno(tx, consulta.alumnoId.toLowerCase());
        const registros = await leerPagina(tx, {
          ...instantesDelRangoEnLima(consulta.desde, consulta.hasta),
          tipo: consulta.tipo,
          quien: consulta.quien,
          objetos,
          despuesDe,
        });
        const pagina = registros.slice(0, FILAS_POR_PAGINA_DE_AUDITORIA);
        const referencias = await Referencias.leer(tx, pagina, false);
        return {
          filas: pagina.map((registro) => filaDelRegistro(registro, referencias)),
          hayMas: registros.length > pagina.length,
        };
      },
      { aislamiento: 'RepeatableRead' },
    );
    return respuestaAuditoriaSchema.parse({ desde: consulta.desde, hasta: consulta.hasta, operaciones: filas, hayMas });
  }

  /** La posición del último registro de la página anterior: uno de esta academia. */
  private async posicion(tx: TransaccionAcademia, id: string): Promise<Posicion> {
    const registro = await leerRegistro(tx, id.toLowerCase());
    if (registro === null) throw consultaInvalida('despuesDe', 'No existe esa operación.');
    return { fechaHora: registro.fechaHora, id: registro.id };
  }
}
