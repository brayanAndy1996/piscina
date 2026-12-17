import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { LogoTipo, RespuestaLogo } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import { recodificarLogo } from '../../comun/http/recodificar-imagen';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import {
  BaseDatos,
  ErrorAcademiaNoEncontrada,
  ErrorAcademiaSuspendida,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente, noAutenticado } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';

/** Acciones de auditoría del logo (spec 022a, criterios 10 y 12). La entidad es `logo_academia` y su id es el de la academia. */
export const ACCION_LOGO_ACTUALIZADO = 'LOGO_ACADEMIA_ACTUALIZADO';
export const ACCION_LOGO_QUITADO = 'LOGO_ACADEMIA_QUITADO';
const ENTIDAD_LOGO = 'logo_academia';

/** La fila de `logos_academia` tal como la leen las escrituras (con `FOR UPDATE`). */
interface FilaDeLogo {
  clave: string | null;
  ancho: number | null;
  alto: number | null;
}

/** Los rechazos que decide la propia transacción: con ellos es seguro que no se confirmó nada y el archivo nuevo no lo referencia nadie. */
function esRechazoDeLaTransaccion(error: unknown): boolean {
  if (error instanceof ErrorAcademiaNoEncontrada || error instanceof ErrorAcademiaSuspendida) return true;
  return error instanceof ErrorNegocio && error.codigo === 'NO_AUTENTICADO';
}

/**
 * El logo de la academia desde la configuración (spec 022a): subir o cambiar (`PUT`), quitar (`DELETE`) y consultar (`GET`) de `/api/configuracion/logo`. La academia sale
 * siempre de la sesión. El permiso, el tipo, la codificación y el tamaño ya los decidieron el middleware, el lector binario y el guard.
 *
 * Subir (criterios 5 a 11; DT-6): comprobación previa del actor vigente sin bloqueos (d), imagen (e), archivo nuevo con clave del servidor **antes** de la transacción,
 * transacción de la academia (actor, fila con `FOR UPDATE`, fila nueva y auditoría) y, **después de confirmar**, borrado del archivo anterior. Si la transacción la rechaza ella
 * misma (401), se borra el nuevo; con cualquier otro error no se sabe si el `COMMIT` llegó y no se borra nada (lo peor es un archivo sin referencia, riesgo aceptado).
 */
@Injectable()
export class LogoService {
  constructor(
    private readonly baseDatos: BaseDatos,
    private readonly auditoria: AuditoriaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(LogoService.name);
  }

  /** `GET /api/configuracion/logo` (criterio 13): una lectura sin bloqueos; `{ logo: null }` sin logo. */
  async leer(academiaId: string): Promise<RespuestaLogo> {
    const filas = await this.baseDatos.conAcademia(
      academiaId,
      (tx) =>
        tx.cliente.$queryRaw<{ ancho: number; alto: number; actualizado_en: Date }[]>`
        SELECT ancho, alto, actualizado_en FROM logos_academia
         WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`,
    );
    const fila = filas[0];
    if (!fila) return { logo: null };
    return { logo: { ancho: fila.ancho, alto: fila.alto, actualizadoEn: fila.actualizado_en.toISOString() } };
  }

  /** `PUT /api/configuracion/logo` (criterios 5 a 11). */
  async subir(sesion: SesionVerificada, cuerpo: Buffer, tipo: LogoTipo, ip: string | null): Promise<RespuestaLogo> {
    const actor = actorDeSesion(sesion);
    const bloqueo = { id: actor.id, versionToken: actor.versionToken };
    const opciones = { registro: this.registro, ip };

    // (d) Actor vigente: una lectura corta y sin bloqueos, antes de mirar la imagen.
    await this.baseDatos.conAcademia(actor.academiaId, (tx) => this.comprobarActorVigente(tx, bloqueo, ip));

    // (e) Imagen, fuera de toda transacción.
    const logo = await recodificarLogo(cuerpo, tipo);

    const version = randomUUID();
    const clave = `academias/${actor.academiaId}/logo/logo-${version}.png`;
    const guardado = await Promise.resolve()
      .then(() => this.almacen.guardar(actor.academiaId, clave, logo.png, 'image/png'))
      .then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
    if (!guardado.ok) {
      this.registro.error(
        { academiaId: actor.academiaId, error: { tipo: tipoDeError(guardado.error) } },
        'No se pudo guardar el logo',
      );
      // Un error nuevo y sin causa: el del almacén lleva la ruta. La respuesta es 500 `ERROR_INTERNO` y la base no cambió.
      throw new Error('No se pudo guardar el logo de la academia.');
    }

    let anterior: FilaDeLogo;
    let ahora: Date;
    try {
      ({ anterior, ahora } = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
        await bloquearActorVigente(tx, bloqueo, opciones);
        // «Ahora» después de los bloqueos: si la transacción esperó, la hora es la de después de esperar.
        const hora = this.reloj.ahora();
        // La primera subida crea la fila vacía; dos primeras subidas a la vez no chocan (la segunda espera a la primera y sigue).
        await tx.cliente.$executeRaw`
          INSERT INTO logos_academia (academia_id, actualizado_en)
          VALUES (${tx.academiaId}::uuid, ${hora}::timestamptz)
          ON CONFLICT (academia_id) DO NOTHING`;
        const previa = await this.bloquearFila(tx);
        await tx.cliente.$executeRaw`
          UPDATE logos_academia
             SET clave = ${clave}, version = ${version}::uuid, ancho = ${logo.ancho}, alto = ${logo.alto},
                 bytes = ${logo.png.length}, actualizado_en = ${hora}::timestamptz, actualizado_por = ${actor.id}::uuid
           WHERE academia_id = ${tx.academiaId}::uuid`;
        await this.auditoria.registrarEnAcademia(tx, {
          actorTipo: 'USUARIO',
          actorId: actor.id,
          accion: ACCION_LOGO_ACTUALIZADO,
          entidad: ENTIDAD_LOGO,
          entidadId: tx.academiaId,
          datosAntes: { tieneLogo: previa.clave !== null, ancho: previa.ancho, alto: previa.alto },
          datosDespues: { tieneLogo: true, ancho: logo.ancho, alto: logo.alto },
          ip,
        });
        return { anterior: previa, ahora: hora };
      }));
    } catch (error) {
      // Lo decidió la propia transacción (401, academia): es seguro que no se confirmó nada y el archivo nuevo no lo referencia nadie.
      if (esRechazoDeLaTransaccion(error)) await this.borrarSinFallar(actor.academiaId, clave);
      // Con cualquier otro error no se sabe si el `COMMIT` llegó: no se borra ningún archivo.
      throw error;
    }

    if (anterior.clave !== null && anterior.clave !== clave)
      await this.borrarSinFallar(actor.academiaId, anterior.clave);
    this.registro.info({ academiaId: actor.academiaId }, 'Logo de la academia guardado');
    return { logo: { ancho: logo.ancho, alto: logo.alto, actualizadoEn: ahora.toISOString() } };
  }

  /** `DELETE /api/configuracion/logo` (criterio 12): idempotente; sin logo no escribe ni audita. */
  async quitar(sesion: SesionVerificada, ip: string | null): Promise<void> {
    const actor = actorDeSesion(sesion);
    const bloqueo = { id: actor.id, versionToken: actor.versionToken };
    const opciones = { registro: this.registro, ip };

    const anterior = await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(tx, bloqueo, opciones);
      const previa = await this.bloquearFila(tx);
      if (previa.clave === null) return null;
      const ahora = this.reloj.ahora();
      await tx.cliente.$executeRaw`
        UPDATE logos_academia
           SET clave = NULL, version = NULL, ancho = NULL, alto = NULL, bytes = NULL,
               actualizado_en = ${ahora}::timestamptz, actualizado_por = ${actor.id}::uuid
         WHERE academia_id = ${tx.academiaId}::uuid`;
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_LOGO_QUITADO,
        entidad: ENTIDAD_LOGO,
        entidadId: tx.academiaId,
        datosAntes: { tieneLogo: true, ancho: previa.ancho, alto: previa.alto },
        datosDespues: { tieneLogo: false },
        ip,
      });
      return previa.clave;
    });

    if (anterior !== null) await this.borrarSinFallar(actor.academiaId, anterior);
  }

  /** La fila de la academia con `FOR UPDATE`; sin fila, como una academia sin logo. */
  private async bloquearFila(tx: TransaccionAcademia): Promise<FilaDeLogo> {
    const filas = await tx.cliente.$queryRaw<FilaDeLogo[]>`
      SELECT clave, ancho, alto FROM logos_academia
       WHERE academia_id = ${tx.academiaId}::uuid
         FOR UPDATE`;
    return filas[0] ?? { clave: null, ancho: null, alto: null };
  }

  /**
   * La comprobación previa de quien pide (criterio 5 d): una lectura sin bloqueos de su fila (el middleware ya la leyó al empezar la petición; aquí se repite justo antes de recodificar y guardar
   * un archivo). La escritura vuelve a comprobarlo con bloqueo dentro de la transacción. Con el mismo 401 y el mismo aviso de `bloquearActorVigente`.
   */
  private async comprobarActorVigente(
    tx: TransaccionAcademia,
    actor: { id: string; versionToken: number },
    ip: string | null,
  ): Promise<void> {
    const filas = await tx.cliente.$queryRaw<{ estado: string; version_token: number; debe_cambiar_clave: boolean }[]>`
      SELECT estado::text AS estado, version_token, debe_cambiar_clave
        FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${actor.id}::uuid`;
    const fila = filas[0];
    if (
      !fila ||
      fila.estado !== 'ACTIVO' ||
      Number(fila.version_token) !== actor.versionToken ||
      fila.debe_cambiar_clave
    ) {
      this.registro.warn(
        { usuarioId: actor.id, academiaId: tx.academiaId, ip },
        'Escritura rechazada: quien pide ya no tiene una sesión vigente',
      );
      throw noAutenticado();
    }
  }

  /** Borra un archivo después de confirmar (o tras un rechazo): un borrado que falla deja un aviso con la academia y el tipo del error, nunca la clave ni la ruta. */
  private async borrarSinFallar(academiaId: string, clave: string): Promise<void> {
    try {
      await this.almacen.borrar(academiaId, clave);
    } catch (error) {
      try {
        this.registro.warn({ academiaId, error: { tipo: tipoDeError(error) } }, 'No se pudo borrar un archivo');
      } catch {
        // Un registro que falla no cambia la respuesta.
      }
    }
  }
}
