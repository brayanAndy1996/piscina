import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { BaseDatos, errorParaRegistro, type TransaccionAcademia } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { ArchivosEnDosPasos, type FotoConArchivos } from './archivos-en-dos-pasos';
import { limiteParaAnotarElBorrado, limiteParaDescartar } from './dominio/limpieza';

/** Cuántas fotos como mucho procesa una vuelta por academia (DT-15): el resto queda para la siguiente. */
export const LIMITE_DE_LA_VUELTA = 200;

/** Lo que una vuelta hizo en una academia: las subidas vencidas que descartó y las fotos cuyos archivos intentó borrar. */
export interface ResultadoDeLaLimpieza {
  readonly descartadas: number;
  readonly conArchivosPendientes: number;
}

/**
 * La limpieza de multimedia (spec 014, criterio 25; D-23, RNF-05; DT-7, DT-15). `limpiar(ahora)` se puede llamar directamente (las pruebas lo hacen con un instante fijo) y la
 * llama la tarea programada (`LimpiezaMultimediaTarea`) cada 15 minutos y al arrancar. Para cada academia `ACTIVA` (la lista se lee con `comoPlataforma` y esa transacción se cierra;
 * una suspendida no se procesa, y sus pendientes se limpian al reactivarla), en su propia transacción de la academia:
 *
 * 1. Primera sentencia: el bloqueo consultivo `limpieza-multimedia:{academia}` (`pg_try_advisory_xact_lock`): si otra instancia lo tiene, esta vuelta salta la academia.
 * 2. Las filas `SUBIENDO` con `creado_en` de hace más de `MULTIMEDIA_SUBIDA_VENCE_MINUTOS` pasan a `DESCARTADA` (`FOR UPDATE SKIP LOCKED`, con la condición repetida en el `UPDATE`:
 *    una subida que se confirma a la vez no se pisa). La tarea no toma la fila del alumno: no forma ciclos con la subida, el borrado ni la revocación (DT-8).
 * 3. Se leen, como mucho `LIMITE_DE_LA_VUELTA`, las filas con `archivos_borrados_en` nulo y sus claves: las `ELIMINADA`, las `RECHAZADA` (041b, criterio 47) y las `DESCARTADA` cuyo
 *    `creado_en` es anterior a «ahora» menos 30 minutos (`MULTIMEDIA_SUBIDA_VENCE_MINUTOS` más `MULTIMEDIA_MARGEN_DE_BORRADO_MINUTOS`, criterio 33: pasado ese margen ninguna subida
 *    puede seguir escribiendo sus archivos). Las `PENDIENTE` no se tocan nunca, por viejas que sean.
 *
 * Con esa transacción ya confirmada, se borran los dos archivos de cada una (borrar es idempotente) y, si los dos resolvieron, `archivos_borrados_en` se anota en otra transacción corta.
 * Si el almacén falla, la fila queda para la siguiente vuelta, con un `warn` solo con la academia y el tipo del error. La tarea no escribe auditoría. Un error en una academia se
 * registra (sin datos) y la tarea sigue con las demás: `limpiar` no lanza.
 */
@Injectable()
export class LimpiezaMultimediaService {
  /**
   * Por academia, el `id` de la última foto de la última vuelta que llenó su página (`LIMITE_DE_LA_VUELTA`): la vuelta siguiente empieza después de él y vuelve al principio al
   * terminar (M-3 de la revisión). Sin esto, 200 filas cuyo borrado falla siempre taparían a todas las demás. Vive en memoria: al reiniciar, todo empieza desde el principio.
   */
  private readonly cursores = new Map<string, string>();

  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly archivos: ArchivosEnDosPasos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(LimpiezaMultimediaService.name);
  }

  /** Una vuelta con el instante `ahora`: devuelve lo hecho por academia (las saltadas o con error no aparecen). */
  async limpiar(ahora: Date = this.reloj.ahora()): Promise<Map<string, ResultadoDeLaLimpieza>> {
    const resultados = new Map<string, ResultadoDeLaLimpieza>();
    let academias: string[];
    try {
      academias = await this.baseDatos.comoPlataforma(async (tx) => {
        const filas = await tx.cliente.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM academias WHERE estado = 'ACTIVA' ORDER BY id`;
        return filas.map((fila) => fila.id);
      });
    } catch (error) {
      this.registro.error(
        { err: errorParaRegistro(error) },
        'No se pudo leer la lista de academias para limpiar multimedia',
      );
      return resultados;
    }

    for (const academiaId of academias) {
      try {
        const cursor = this.cursores.get(academiaId) ?? null;
        const pendientes = await this.baseDatos.conAcademia(academiaId, (tx) =>
          this.descartarYListar(tx, ahora, cursor),
        );
        if (pendientes === null) {
          this.registro.debug(
            { academiaId },
            'Multimedia: otra instancia limpia esta academia; se salta en esta vuelta',
          );
          continue;
        }
        // Con la transacción confirmada: los archivos.
        if (pendientes.fotos.length > 0) await this.archivos.borrarYAnotar(academiaId, pendientes.fotos);
        const ultima = pendientes.fotos.at(-1);
        if (ultima !== undefined && pendientes.fotos.length >= LIMITE_DE_LA_VUELTA)
          this.cursores.set(academiaId, ultima.id);
        else this.cursores.delete(academiaId);
        resultados.set(academiaId, {
          descartadas: pendientes.descartadas,
          conArchivosPendientes: pendientes.fotos.length,
        });
        if (pendientes.descartadas > 0 || pendientes.fotos.length > 0) {
          this.registro.info(
            { academiaId, descartadas: pendientes.descartadas, conArchivosPendientes: pendientes.fotos.length },
            'Multimedia limpiada',
          );
        }
      } catch (error) {
        this.registro.error(
          { academiaId, err: errorParaRegistro(error) },
          'La limpieza de multimedia de una academia falló',
        );
      }
    }
    return resultados;
  }

  /** La transacción de una academia: el bloqueo consultivo, las `SUBIENDO` vencidas a `DESCARTADA` y las fotos con archivos por borrar. `null` si otra instancia tiene la academia. */
  private async descartarYListar(
    tx: TransaccionAcademia,
    ahora: Date,
    cursor: string | null,
  ): Promise<{ descartadas: number; fotos: FotoConArchivos[] } | null> {
    const bloqueo = await tx.cliente.$queryRaw<{ tomado: boolean }[]>`
      SELECT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('limpieza-multimedia:' || ${tx.academiaId}::text, 0)) AS tomado`;
    if (bloqueo[0]?.tomado !== true) return null;

    const limite = limiteParaDescartar(ahora);
    const margen = limiteParaAnotarElBorrado(ahora);
    const descartadas = await tx.cliente.$executeRaw`
      UPDATE multimedia SET estado = 'DESCARTADA', actualizado_en = ${ahora}::timestamptz
       WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'SUBIENDO' AND creado_en < ${limite}::timestamptz
         AND id IN (
           SELECT id FROM multimedia
            WHERE academia_id = ${tx.academiaId}::uuid AND estado = 'SUBIENDO' AND creado_en < ${limite}::timestamptz
            ORDER BY creado_en, id
            LIMIT ${LIMITE_DE_LA_VUELTA}::int
              FOR UPDATE SKIP LOCKED)`;
    const filas = await tx.cliente.$queryRaw<{ id: string; archivo_clave: string; miniatura_clave: string }[]>`
      SELECT id::text AS id, archivo_clave, miniatura_clave FROM multimedia
       WHERE academia_id = ${tx.academiaId}::uuid AND archivos_borrados_en IS NULL
         AND (estado IN ('ELIMINADA', 'RECHAZADA') OR (estado = 'DESCARTADA' AND creado_en < ${margen}::timestamptz))
       ORDER BY (${cursor}::uuid IS NOT NULL AND id > ${cursor}::uuid) DESC, id
       LIMIT ${LIMITE_DE_LA_VUELTA}::int`;
    return {
      descartadas,
      fotos: filas.map((fila) => ({
        id: fila.id,
        archivoClave: fila.archivo_clave,
        miniaturaClave: fila.miniatura_clave,
      })),
    };
  }
}
