import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';

/** Lo máximo que espera la relectura de una confirmación incierta a que termine la transacción que no se sabe si se confirmó (criterio 61 de 005, criterio 14). */
export const ESPERA_RELECTURA_MS = 5000;

/** Las dos claves de los archivos de una foto: la foto y su miniatura (DT-6). */
export interface ClavesDeLaFoto {
  readonly archivoClave: string;
  readonly miniaturaClave: string;
}

/** Una foto con sus claves y su id: lo que hace falta para borrar sus archivos y anotarlo. */
export interface FotoConArchivos extends ClavesDeLaFoto {
  readonly id: string;
}

/**
 * Los pasos de archivo de la subida en dos pasos y del borrado (spec 014, DT-7 y DT-18): guardar los dos archivos fuera de toda transacción, borrar sin fallar después de confirmar
 * y anotar `archivos_borrados_en`, y decidir el destino de una confirmación incierta. Ningún método deja que un fallo del almacén o del registro cambie la respuesta de quien
 * llama, salvo `guardarLosDos`, que informa el fallo. Nada de lo que escribe en el registro lleva claves, rutas del almacén, ids de fotos ni el texto del error: solo la academia y el
 * tipo del error (criterios 6, 14 y 19).
 */
@Injectable()
export class ArchivosEnDosPasos {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(ArchivosEnDosPasos.name);
  }

  /**
   * Guarda la foto y, después, su miniatura (en ese orden, una tras otra). Antes de cada escritura pregunta a `puedeEscribir` (DT-22: una subida vencida no escribe nada más). Devuelve
   * el fallo en lugar de lanzarlo: el almacén lleva la ruta en sus errores.
   */
  async guardarLosDos(
    academiaId: string,
    claves: ClavesDeLaFoto,
    foto: Buffer,
    miniatura: Buffer,
    puedeEscribir: () => boolean,
  ): Promise<{ ok: true } | { ok: false; error: unknown }> {
    try {
      if (!puedeEscribir()) throw new Error('La subida venció antes de guardar la foto.');
      await this.almacen.guardar(academiaId, claves.archivoClave, foto, 'image/jpeg');
      if (!puedeEscribir()) throw new Error('La subida venció antes de guardar la miniatura.');
      await this.almacen.guardar(academiaId, claves.miniaturaClave, miniatura, 'image/jpeg');
      return { ok: true };
    } catch (error) {
      this.avisar('error', academiaId, error, 'No se pudo guardar una foto');
      return { ok: false, error };
    }
  }

  /** Borra un archivo; `true` si el almacén resolvió (borrar es idempotente), `false` si falló (la tarea de limpieza lo reintenta). Nunca lanza. */
  async borrarSinFallar(academiaId: string, clave: string): Promise<boolean> {
    try {
      await this.almacen.borrar(academiaId, clave);
      return true;
    } catch (error) {
      this.avisar('warn', academiaId, error, 'No se pudo borrar un archivo');
      return false;
    }
  }

  /**
   * Borra los dos archivos de cada foto `DESCARTADA` sin anotar nada (criterio 33, DT-27): la subida o la revocación que la descartó no sabe si su subida todavía puede escribir, así
   * que no da el borrado por hecho; solo la tarea de limpieza anota `archivos_borrados_en` de una `DESCARTADA`, pasado el margen. Un borrado que falla no cambia nada para quien llama.
   */
  async borrarSinAnotar(academiaId: string, fotos: readonly ClavesDeLaFoto[]): Promise<void> {
    for (const foto of fotos) {
      await this.borrarSinFallar(academiaId, foto.archivoClave);
      await this.borrarSinFallar(academiaId, foto.miniaturaClave);
    }
  }

  /**
   * Borra los dos archivos de cada foto (que ya está `ELIMINADA` o `RECHAZADA`, o `DESCARTADA` pasado el margen, y confirmada en la base) y, si los dos resolvieron, anota `archivos_borrados_en` en una transacción
   * corta. Un borrado o una anotación que falla no cambia nada para quien llama: la fila queda con `archivos_borrados_en` nulo y la tarea de limpieza lo reintenta (criterio 25).
   */
  async borrarYAnotar(academiaId: string, fotos: readonly FotoConArchivos[]): Promise<void> {
    for (const foto of fotos) {
      const archivo = await this.borrarSinFallar(academiaId, foto.archivoClave);
      const miniatura = await this.borrarSinFallar(academiaId, foto.miniaturaClave);
      if (!archivo || !miniatura) continue;
      try {
        const ahora = this.reloj.ahora();
        await this.baseDatos.conAcademia(academiaId, async (tx) => {
          await tx.cliente.$executeRaw`
            UPDATE multimedia SET archivos_borrados_en = ${ahora}::timestamptz, actualizado_en = ${ahora}::timestamptz
             WHERE academia_id = ${tx.academiaId}::uuid AND id = ${foto.id}::uuid
               AND estado IN ('ELIMINADA', 'DESCARTADA', 'RECHAZADA') AND archivos_borrados_en IS NULL`;
        });
      } catch (error) {
        this.avisar('warn', academiaId, error, 'No se pudo anotar el borrado de los archivos');
      }
    }
  }

  /**
   * Pasa una fila `SUBIENDO` a `DESCARTADA` en una transacción corta (la subida que no terminó). Devuelve `true` si la fila quedó `DESCARTADA` (ya lo estaba o la actualizó esta
   * llamada); `false` si no se pudo (la base falla): la tarea de limpieza la descarta cuando venza. Nunca lanza.
   */
  async descartar(academiaId: string, id: string): Promise<boolean> {
    try {
      const ahora = this.reloj.ahora();
      return await this.baseDatos.conAcademia(academiaId, async (tx) => {
        await tx.cliente.$executeRaw`
          UPDATE multimedia SET estado = 'DESCARTADA', actualizado_en = ${ahora}::timestamptz
           WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid AND estado = 'SUBIENDO'`;
        const filas = await tx.cliente.$queryRaw<{ estado: string }[]>`
          SELECT estado::text AS estado FROM multimedia WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid`;
        return filas[0]?.estado === 'DESCARTADA';
      });
    } catch (error) {
      this.avisar('warn', academiaId, error, 'No se pudo descartar una subida');
      return false;
    }
  }

  /**
   * La confirmación terminó con un error que no decidió ella (de la base, de la conexión, del `COMMIT`): no se sabe si el `COMMIT` llegó (criterio 14). Relee el estado de la fila
   * en una transacción nueva con `FOR SHARE` (espera a que termine la que no se sabe) y espera máxima de `ESPERA_RELECTURA_MS`: `PENDIENTE` o `VISIBLE` (se confirmó), `SUBIENDO` (no se
   * confirmó), otro estado o `DESCONOCIDO` si la relectura falla (no se sabe nada: no se borra nada y la tarea decide después).
   */
  async releerEstado(
    academiaId: string,
    id: string,
    error: unknown,
  ): Promise<'PENDIENTE' | 'VISIBLE' | 'SUBIENDO' | 'OTRO' | 'DESCONOCIDO'> {
    this.avisar('warn', academiaId, error, 'Confirmación de la foto incierta');
    try {
      return await this.baseDatos.conAcademia(
        academiaId,
        async (tx) => {
          const filas = await tx.cliente.$queryRaw<{ estado: string }[]>`
            SELECT estado::text AS estado FROM multimedia
             WHERE academia_id = ${tx.academiaId}::uuid AND id = ${id}::uuid
               FOR SHARE`;
          const estado = filas[0]?.estado;
          if (estado === 'PENDIENTE' || estado === 'VISIBLE' || estado === 'SUBIENDO') return estado;
          return 'OTRO';
        },
        // `lock_timeout` local a esta transacción: la espera agotada es `55P03`.
        { esperaMaximaDeBloqueoMs: ESPERA_RELECTURA_MS },
      );
    } catch {
      return 'DESCONOCIDO';
    }
  }

  /** Una línea de registro con solo la academia y el tipo del error; un registro que falla no cambia la respuesta. */
  avisar(nivel: 'warn' | 'error', academiaId: string, error: unknown, mensaje: string): void {
    try {
      this.registro[nivel]({ academiaId, error: { tipo: tipoDeError(error) } }, mensaje);
    } catch {
      // Un registro que falla no cambia la respuesta.
    }
  }
}
