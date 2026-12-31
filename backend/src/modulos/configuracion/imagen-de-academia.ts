import { createHash, randomUUID } from 'node:crypto';
import type { FotoTipo } from '@aquagestion/contratos';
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

/** El archivo que se guarda (PNG o JPEG, según la definición), con sus medidas. */
export interface ImagenRecodificada {
  readonly contenido: Buffer;
  readonly ancho: number;
  readonly alto: number;
}

/**
 * Quién sube o quita la imagen (048b): el administrador de la academia (logo y QR de Yape, con su sesión) o el Superadmin (fondos). Cada uno trae sus propias comprobaciones;
 * la academia de la imagen sale solo de aquí.
 */
export interface ActorDeImagen {
  readonly academiaId: string;
  readonly id: string;
  readonly tipo: 'USUARIO' | 'SUPERADMIN';
  /** Antes de mirar la imagen: una lectura corta, sin bloqueos, en su propia transacción de la academia (que ya responde 404 o 403). */
  comprobarAntes(tx: TransaccionAcademia): Promise<void>;
  /** Al empezar la transacción que escribe o quita: los bloqueos y comprobaciones de quien pide, antes de «ahora». */
  comprobarAlEscribir(tx: TransaccionAcademia): Promise<void>;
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
 * Lo que cambia entre las imágenes por academia (el logo de la 022a, el QR de Yape de la 037b y las imágenes de fondo de la 048b): la recodificación, la carpeta, el formato,
 * la auditoría, los textos y el SQL de su tabla. Cada tabla escribe su propio SQL (el nombre de una tabla no viaja como parámetro).
 */
export interface DefinicionDeImagen {
  /** La clave del archivo es `academias/{academiaId}/{carpeta}/{nombre}-{version}.{extension}`. */
  readonly archivo: {
    readonly carpeta: 'logo' | 'qr-yape' | 'fondos';
    readonly nombre: 'logo' | 'qr-yape' | 'escritorio' | 'celular';
    readonly extension: 'png' | 'jpg';
    readonly tipo: 'image/png' | 'image/jpeg';
  };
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
  recodificar(cuerpo: Buffer, tipo: FotoTipo): Promise<ImagenRecodificada>;
  /** La imagen vigente de `tx.academiaId`, sin bloqueos; `undefined` si no tiene. */
  leer(tx: TransaccionAcademia): Promise<{ ancho: number; alto: number; actualizado_en: Date } | undefined>;
  /** Crea la fila vacía si la academia no la tiene (dos primeras subidas a la vez no chocan: la segunda espera a la primera y sigue). */
  crearSiFalta(tx: TransaccionAcademia, hora: Date): Promise<void>;
  /** La fila de la academia con `FOR UPDATE`; `undefined` si no hay fila. */
  bloquear(tx: TransaccionAcademia): Promise<FilaDeImagen | undefined>;
  escribir(tx: TransaccionAcademia, imagen: ImagenNueva): Promise<void>;
  /** `actorId` es quien la quita: las tablas que no lo guardan lo ignoran. */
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
 * El administrador de la academia de la sesión como actor (logo y QR de Yape). Antes de mirar la imagen, una lectura sin bloqueos de su fila (el middleware ya la leyó al
 * empezar la petición; aquí se repite justo antes de recodificar y guardar un archivo); al escribir, la fila bloqueada (`bloquearActorVigente`). Con el mismo 401 y el mismo aviso.
 */
export function actorDeLaSesion(sesion: SesionVerificada, registro: PinoLogger, ip: string | null): ActorDeImagen {
  const actor = actorDeSesion(sesion);
  const bloqueo = { id: actor.id, versionToken: actor.versionToken };
  return {
    academiaId: actor.academiaId,
    id: actor.id,
    tipo: 'USUARIO',
    async comprobarAntes(tx) {
      const filas = await tx.cliente.$queryRaw<
        { estado: string; version_token: number; debe_cambiar_clave: boolean }[]
      >`
        SELECT estado::text AS estado, version_token, debe_cambiar_clave
          FROM usuarios WHERE academia_id = ${tx.academiaId}::uuid AND id = ${actor.id}::uuid`;
      const fila = filas[0];
      if (
        !fila ||
        fila.estado !== 'ACTIVO' ||
        Number(fila.version_token) !== actor.versionToken ||
        fila.debe_cambiar_clave
      ) {
        registro.warn(
          { usuarioId: actor.id, academiaId: tx.academiaId, ip },
          'Escritura rechazada: quien pide ya no tiene una sesión vigente',
        );
        throw noAutenticado();
      }
    },
    async comprobarAlEscribir(tx) {
      await bloquearActorVigente(tx, bloqueo, { registro, ip });
    },
  };
}

/**
 * Una imagen por academia: subir o cambiar, quitar y consultar (spec 022a, criterios 4 a 13; lote 037b, criterios 6.2 y 6.4; spec 048b, criterios 22 a 29). La academia sale
 * siempre del actor (la sesión o la dirección de la plataforma). La sesión, el permiso, el tipo, la codificación y el tamaño ya los decidieron el middleware, el lector binario
 * y el guard.
 *
 * Subir (criterios 5 a 11 de 022a; DT-6): comprobación previa sin bloqueos, imagen, archivo nuevo con clave del servidor **antes** de la transacción, transacción de la
 * academia (actor, fila con `FOR UPDATE`, fila nueva y auditoría) y, **después de confirmar**, borrado del archivo anterior. Si la transacción la rechaza ella misma (401,
 * academia), se borra el nuevo; con cualquier otro error no se sabe si el `COMMIT` llegó y no se borra nada (lo peor es un archivo sin referencia, riesgo aceptado).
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

  /**
   * `responder` arma la respuesta dentro de la misma transacción que escribe (048b: la apariencia entera), así no falla si algo cambia justo después de confirmar. Recibe
   * la vista de la imagen guardada.
   */
  async subir<T = VistaDeImagen>(
    actor: ActorDeImagen,
    cuerpo: Buffer,
    tipo: FotoTipo,
    ip: string | null,
    responder?: (tx: TransaccionAcademia, vista: VistaDeImagen) => Promise<T>,
  ): Promise<T> {
    const { baseDatos, auditoria, reloj, almacen, registro } = this.dependencias;
    const definicion = this.definicion;

    // (d) Academia y actor vigentes: una lectura corta y sin bloqueos, antes de mirar la imagen.
    await baseDatos.conAcademia(actor.academiaId, (tx) => actor.comprobarAntes(tx));

    // (e) Imagen, fuera de toda transacción.
    const imagen = await definicion.recodificar(cuerpo, tipo);
    const sha256 = createHash('sha256').update(imagen.contenido).digest('hex');

    const version = randomUUID();
    const { carpeta, nombre, extension } = definicion.archivo;
    const clave = `academias/${actor.academiaId}/${carpeta}/${nombre}-${version}.${extension}`;
    const guardado = await Promise.resolve()
      .then(() => almacen.guardar(actor.academiaId, clave, imagen.contenido, definicion.archivo.tipo))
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
    let respuesta: T;
    try {
      ({ anterior, respuesta } = await baseDatos.conAcademia(actor.academiaId, async (tx) => {
        await actor.comprobarAlEscribir(tx);
        // «Ahora» después de los bloqueos: si la transacción esperó, la hora es la de después de esperar.
        const hora = reloj.ahora();
        await definicion.crearSiFalta(tx, hora);
        const previa = await this.bloquearFila(tx);
        await definicion.escribir(tx, {
          clave,
          version,
          ancho: imagen.ancho,
          alto: imagen.alto,
          bytes: imagen.contenido.length,
          sha256,
          hora,
          actorId: actor.id,
        });
        await auditoria.registrarEnAcademia(tx, {
          actorTipo: actor.tipo,
          actorId: actor.id,
          accion: definicion.accionActualizada,
          entidad: definicion.entidad,
          entidadId: tx.academiaId,
          datosAntes: definicion.auditado(previa.clave !== null, medidasDe(previa)),
          datosDespues: definicion.auditado(true, { ancho: imagen.ancho, alto: imagen.alto, sha256 }),
          ip,
        });
        const vista = { ancho: imagen.ancho, alto: imagen.alto, actualizadoEn: hora.toISOString() };
        return { anterior: previa, respuesta: responder ? await responder(tx, vista) : (vista as T) };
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
    return respuesta;
  }

  /** Idempotente: sin imagen no escribe ni audita. */
  async quitar(actor: ActorDeImagen, ip: string | null): Promise<void> {
    const { baseDatos, auditoria, reloj } = this.dependencias;
    const definicion = this.definicion;

    const anterior = await baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await actor.comprobarAlEscribir(tx);
      const previa = await this.bloquearFila(tx);
      if (previa.clave === null) return null;
      await definicion.vaciar(tx, reloj.ahora(), actor.id);
      await auditoria.registrarEnAcademia(tx, {
        actorTipo: actor.tipo,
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
