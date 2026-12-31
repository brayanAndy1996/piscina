import { Inject, Injectable } from '@nestjs/common';
import type { LogoTipo, RespuestaLogo } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { recodificarLogo } from '../../comun/http/recodificar-imagen';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import type { SesionVerificada } from '../autenticacion/tipos';
import { actorDeLaSesion, type DefinicionDeImagen, type FilaDeImagen, ImagenDeAcademia } from './imagen-de-academia';

/** Acciones de auditoría del logo (spec 022a, criterios 10 y 12). La entidad es `logo_academia` y su id es el de la academia. */
export const ACCION_LOGO_ACTUALIZADO = 'LOGO_ACADEMIA_ACTUALIZADO';
export const ACCION_LOGO_QUITADO = 'LOGO_ACADEMIA_QUITADO';
const ENTIDAD_LOGO = 'logo_academia';

/** El logo en `logos_academia`: la recodificación, la auditoría y el SQL de su tabla. */
const LOGO: DefinicionDeImagen = {
  archivo: { carpeta: 'logo', nombre: 'logo', extension: 'png', tipo: 'image/png' },
  entidad: ENTIDAD_LOGO,
  accionActualizada: ACCION_LOGO_ACTUALIZADO,
  accionQuitada: ACCION_LOGO_QUITADO,
  textos: {
    noSePudoGuardar: 'No se pudo guardar el logo',
    errorAlGuardar: 'No se pudo guardar el logo de la academia.',
    guardada: 'Logo de la academia guardado',
  },
  async recodificar(cuerpo, tipo) {
    const { png, ancho, alto } = await recodificarLogo(cuerpo, tipo);
    return { contenido: png, ancho, alto };
  },

  async leer(tx) {
    const filas = await tx.cliente.$queryRaw<{ ancho: number; alto: number; actualizado_en: Date }[]>`
      SELECT ancho, alto, actualizado_en FROM logos_academia
       WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`;
    return filas[0];
  },

  async crearSiFalta(tx, hora) {
    await tx.cliente.$executeRaw`
      INSERT INTO logos_academia (academia_id, actualizado_en)
      VALUES (${tx.academiaId}::uuid, ${hora}::timestamptz)
      ON CONFLICT (academia_id) DO NOTHING`;
  },

  async bloquear(tx) {
    const filas = await tx.cliente.$queryRaw<FilaDeImagen[]>`
      SELECT clave, ancho, alto FROM logos_academia
       WHERE academia_id = ${tx.academiaId}::uuid
         FOR UPDATE`;
    return filas[0];
  },

  async escribir(tx, imagen) {
    await tx.cliente.$executeRaw`
      UPDATE logos_academia
         SET clave = ${imagen.clave}, version = ${imagen.version}::uuid, ancho = ${imagen.ancho}, alto = ${imagen.alto},
             bytes = ${imagen.bytes}, actualizado_en = ${imagen.hora}::timestamptz, actualizado_por = ${imagen.actorId}::uuid
       WHERE academia_id = ${tx.academiaId}::uuid`;
  },

  async vaciar(tx, hora, actorId) {
    await tx.cliente.$executeRaw`
      UPDATE logos_academia
         SET clave = NULL, version = NULL, ancho = NULL, alto = NULL, bytes = NULL,
             actualizado_en = ${hora}::timestamptz, actualizado_por = ${actorId}::uuid
       WHERE academia_id = ${tx.academiaId}::uuid`;
  },

  auditado: (hay, { ancho, alto }) => ({ tieneLogo: hay, ancho, alto }),
  auditadoAlQuitar: { tieneLogo: false },
};

/**
 * El logo de la academia desde la configuración (spec 022a): subir o cambiar (`PUT`), quitar (`DELETE`) y consultar (`GET`) de `/api/configuracion/logo`. El flujo (orden
 * de las comprobaciones, archivo antes de la transacción, auditoría y borrado después de confirmar) es el de `ImagenDeAcademia`, común con el QR de Yape.
 */
@Injectable()
export class LogoService {
  private readonly imagen: ImagenDeAcademia;
  private readonly registro: PinoLogger;

  constructor(
    baseDatos: BaseDatos,
    auditoria: AuditoriaService,
    @Inject(RELOJ) reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) almacen: AlmacenArchivos,
    registro: PinoLogger,
  ) {
    registro.setContext(LogoService.name);
    this.registro = registro;
    this.imagen = new ImagenDeAcademia(LOGO, { baseDatos, auditoria, reloj, almacen, registro });
  }

  /** `GET /api/configuracion/logo` (criterio 13): `{ logo: null }` sin logo. */
  async leer(academiaId: string): Promise<RespuestaLogo> {
    return { logo: await this.imagen.leer(academiaId) };
  }

  /** `PUT /api/configuracion/logo` (criterios 5 a 11). */
  async subir(sesion: SesionVerificada, cuerpo: Buffer, tipo: LogoTipo, ip: string | null): Promise<RespuestaLogo> {
    const actor = actorDeLaSesion(sesion, this.registro, ip);
    return { logo: await this.imagen.subir(actor, cuerpo, tipo, ip) };
  }

  /** `DELETE /api/configuracion/logo` (criterio 12): idempotente; sin logo no escribe ni audita. */
  quitar(sesion: SesionVerificada, ip: string | null): Promise<void> {
    return this.imagen.quitar(actorDeLaSesion(sesion, this.registro, ip), ip);
  }
}
