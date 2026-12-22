import { createHash, randomUUID } from 'node:crypto';
import type { LogoTipo } from '@aquagestion/contratos';
import type { PinoLogger } from 'nestjs-pino';
import { ErrorNegocio } from '../../comun/errores';
import type { AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import {
  type BaseDatos,
  ErrorAcademiaNoEncontrada,
  ErrorAcademiaSuspendida,
  type TransaccionAcademia,
} from '../../infraestructura/prisma';
import type { Reloj } from '../../infraestructura/reloj';
import type { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente, noAutenticado } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';

/** La imagen vigente de una academia, tal como la responde la configuración: sin id, clave, versión, bytes ni huella. */
export interface VistaDeImagen {
  readonly ancho: number;
  readonly alto: number;
  readonly actualizadoEn: string;
}

/** La fila de la tabla de la imagen, como la leen las escrituras (con `FOR UPDATE`). `sha256` solo la tienen las tablas que la guardan. */
export interface FilaDeImagen {
  readonly clave: string | null;
  readonly ancho: number | null;
  readonly alto: number | null;
  readonly sha256?: string | null;
}

/** El PNG que se guarda, con sus medidas. */
export interface ImagenRecodificada {
  readonly png: Buffer;
  readonly ancho: number;
  readonly alto: number;
}

/** Lo que se escribe en la fila de una imagen nueva. */
export interface ImagenNueva {
  readonly clave: string;
  readonly version: string;
  readonly ancho: number;
  readonly alto: number;
  readonly bytes: number;
  readonly sha256: string;
  readonly hora: Date;
  readonly actorId: string;
}

/** Las medidas y la huella que se pueden auditar (nunca la imagen, la clave ni la versión). */
export interface MedidasAuditadas {
  readonly ancho: number | null;
  readonly alto: number | null;
  readonly sha256: string | null;
}

/**
 * Lo que cambia entre las imágenes que el administrador sube por academia (el logo de la 022a y el QR de Yape de la 037b): la recodificación, la carpeta, la auditoría,
 * los textos y el SQL de su tabla. Cada tabla escribe su propio SQL (el nombre de una tabla no viaja como parámetro).
 */
export interface DefinicionDeImagen {
  /** La clave del archivo es `academias/{academiaId}/{carpeta}/{carpeta}-{version}.png`. */
  readonly carpeta: 'logo' | 'qr-yape';
  readonly entidad: string;
  readonly accionActualizada: string;
  readonly accionQuitada: string;
  readonly textos: {
    /** El error del registro técnico cuando el almacén no puede guardar. */
    readonly noSePudoGuardar: string;
    /** El mensaje del error interno (sin causa: el del almacén lleva la ruta). */
    readonly errorAlGuardar: string;
    readonly guardada: string;
  };
  recodificar(cuerpo: Buffer, tipo: LogoTipo): Promise<ImagenRecodificada>;
  /** La imagen vigente de `tx.academiaId`, sin bloqueos; `undefined` si no tiene. */
  leer(tx: TransaccionAcademia): Promise<{ ancho: number; alto: number; actualizado_en: Date } | undefined>;
  /** Crea la fila vacía si la academia no la tiene (dos primeras subidas a la vez no chocan: la segunda espera a la primera y sigue). */
  crearSiFalta(tx: TransaccionAcademia, hora: Date): Promise<void>;
  /** La fila de la academia con `FOR UPDATE`; `undefined` si no hay fila. */
  bloquear(tx: TransaccionAcademia): Promise<FilaDeImagen | undefined>;
  escribir(tx: TransaccionAcademia, imagen: ImagenNueva): Promise<void>;
  vaciar(tx: TransaccionAcademia, hora: Date, actorId: string): Promise<void>;
  /** `datosAntes` y `datosDespues` de una imagen (`hay: false` es «sin imagen», con todo nulo). */
  auditado(hay: boolean, medidas: MedidasAuditadas): Record<string, unknown>;
  /** `datosDespues` al quitarla. */
  readonly auditadoAlQuitar: Record<string, unknown>;
}

export interface DependenciasDeImagen {
  readonly baseDatos: BaseDatos;
  readonly auditoria: AuditoriaService;
  readonly reloj: Reloj;
  readonly almacen: AlmacenArchivos;
  readonly registro: PinoLogger;
}

/** Los rechazos que decide la propia transacción: con ellos es seguro que no se confirmó nada y el archivo nuevo no lo referencia nadie. */
function esRechazoDeLaTransaccion(error: unknown): boolean {
  if (error instanceof ErrorAcademiaNoEncontrada || error instanceof ErrorAcademiaSuspendida) return true;
  return error instanceof ErrorNegocio && error.codigo === 'NO_AUTENTICADO';
}

/**
 * Una imagen que el administrador sube por academia: subir o cambiar, quitar y consultar (spec 022a, criterios 4 a 13; lote 037b, criterios 6.2 y 6.4). La academia sale
 * siempre de la sesión. El permiso, el tipo, la codificación y el tamaño ya los decidieron el middleware, el lector binario y el guard.
 *
 * Subir (criterios 5 a 11 de 022a; DT-6): comprobación previa del actor vigente sin bloqueos, imagen, archivo nuevo con clave del servidor **antes** de la transacción,
 * transacción de la academia (actor, fila con `FOR UPDATE`, fila nueva y auditoría) y, **después de confirmar**, borrado del archivo anterior. Si la transacción la
 * rechaza ella misma (401), se borra el nuevo; con cualquier otro error no se sabe si el `COMMIT` llegó y no se borra nada (lo peor es un archivo sin referencia,
 * riesgo aceptado).
 */
export class ImagenDeAcademia {
  constructor(
    private readonly definicion: DefinicionDeImagen,
    private readonly dependencias: DependenciasDeImagen,
  ) {}

  /** Una lectura sin bloqueos; `null` sin imagen. */
  async leer(academiaId: string): Promise<VistaDeImagen | null> {
    const fila = await this.dependencias.baseDatos.conAcademia(academiaId, (tx) => this.definicion.leer(tx));
    if (!fila) return null;
    return { ancho: fila.ancho, alto: fila.alto, actualizadoEn: fila.actualizado_en.toISOString() };
  }

  async subir(sesion: SesionVerificada, cuerpo: Buffer, tipo: LogoTipo, ip: string | null): Promise<VistaDeImagen> {
    const { baseDatos, auditoria, reloj, almacen, registro } = this.dependencias;
    const definicion = this.definicion;
    const actor = actorDeSesion(sesion);
    const bloqueo = { id: actor.id, versionToken: actor.versionToken };
    const opciones = { registro, ip };

    // (d) Actor vigente: una lectura corta y sin bloqueos, antes de mirar la imagen.
    await baseDatos.conAcademia(actor.academiaId, (tx) => this.comprobarActorVigente(tx, bloqueo, ip));

    // (e) Imagen, fuera de toda transacción.
    const imagen = await definicion.recodificar(cuerpo, tipo);
    const sha256 = createHash('sha256').update(imagen.png).digest('hex');

    const version = randomUUID();
    const clave = `academias/${actor.academiaId}/${definicion.carpeta}/${definicion.carpeta}-${version}.png`;
    const guardado = await Promise.resolve()
      .then(() => almacen.guardar(actor.academiaId, clave, imagen.png, 'image/png'))
      .then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
    if (!guardado.ok) {
      registro.error(
        { academiaId: actor.academiaId, error: { tipo: tipoDeError(guardado.error) } },
        definicion.textos.noSePudoGuardar,
      );
      // Un error nuevo y sin causa: el del almacén lleva la ruta. La respuesta es 500 `ERROR_INTERNO` y la base no cambió.
      throw new Error(definicion.textos.errorAlGuardar);
    }

    let anterior: FilaDeImagen;
    let ahora: Date;
    try {
      ({ anterior, ahora } = await baseDatos.conAcademia(actor.academiaId, async (tx) => {
        await bloquearActorVigente(tx, bloqueo, opciones);
        // «Ahora» después de los bloqueos: si la transacción esperó, la hora es la de después de esperar.
        const hora = reloj.ahora();
        await definicion.crearSiFalta(tx, hora);
        const previa = await this.bloquearFila(tx);
        await definicion.escribir(tx, {
          clave,
          version,
          ancho: imagen.ancho,
          alto: imagen.alto,
          bytes: imagen.png.length,
          sha256,
          hora,
          actorId: actor.id,
        });
        await auditoria.registrarEnAcademia(tx, {
          actorTipo: 'USUARIO',
          actorId: actor.id,
          accion: definicion.accionActualizada,
          entidad: definicion.entidad,
          entidadId: tx.academiaId,
          datosAntes: definicion.auditado(previa.clave !== null, medidasDe(previa)),
          datosDespues: definicion.auditado(true, { ancho: imagen.ancho, alto: imagen.alto, sha256 }),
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
    registro.info({ academiaId: actor.academiaId }, definicion.textos.guardada);
    return { ancho: imagen.ancho, alto: imagen.alto, actualizadoEn: ahora.toISOString() };
  }

  /** Idempotente: sin imagen no escribe ni audita. */
  async quitar(sesion: SesionVerificada, ip: string | null): Promise<void> {
    const { baseDatos, auditoria, reloj, registro } = this.dependencias;
    const definicion = this.definicion;
    const actor = actorDeSesion(sesion);
    const bloqueo = { id: actor.id, versionToken: actor.versionToken };
    const opciones = { registro, ip };

    const anterior = await baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(tx, bloqueo, opciones);
      const previa = await this.bloquearFila(tx);
      if (previa.clave === null) return null;
      await definicion.vaciar(tx, reloj.ahora(), actor.id);
      await auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: definicion.accionQuitada,
        entidad: definicion.entidad,
        entidadId: tx.academiaId,
        datosAntes: definicion.auditado(true, medidasDe(previa)),
        datosDespues: definicion.auditadoAlQuitar,
        ip,
      });
      return previa.clave;
    });

    if (anterior !== null) await this.borrarSinFallar(actor.academiaId, anterior);
  }

  /** La fila de la academia con `FOR UPDATE`; sin fila, como una academia sin imagen. */
  private async bloquearFila(tx: TransaccionAcademia): Promise<FilaDeImagen> {
    return (await this.definicion.bloquear(tx)) ?? { clave: null, ancho: null, alto: null, sha256: null };
  }

  /**
   * La comprobación previa de quien pide (criterio 5 d de 022a): una lectura sin bloqueos de su fila (el middleware ya la leyó al empezar la petición; aquí se repite justo antes de recodificar y guardar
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
      this.dependencias.registro.warn(
        { usuarioId: actor.id, academiaId: tx.academiaId, ip },
        'Escritura rechazada: quien pide ya no tiene una sesión vigente',
      );
      throw noAutenticado();
    }
  }

  /** Borra un archivo después de confirmar (o tras un rechazo): un borrado que falla deja un aviso con la academia y el tipo del error, nunca la clave ni la ruta. */
  private async borrarSinFallar(academiaId: string, clave: string): Promise<void> {
    try {
      await this.dependencias.almacen.borrar(academiaId, clave);
    } catch (error) {
      try {
        this.dependencias.registro.warn(
          { academiaId, error: { tipo: tipoDeError(error) } },
          'No se pudo borrar un archivo',
        );
      } catch {
        // Un registro que falla no cambia la respuesta.
      }
    }
  }
}

function medidasDe(fila: FilaDeImagen): MedidasAuditadas {
  return { ancho: fila.ancho, alto: fila.alto, sha256: fila.sha256 ?? null };
}
