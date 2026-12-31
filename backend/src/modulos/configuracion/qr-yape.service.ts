import { Inject, Injectable } from '@nestjs/common';
import type { LogoTipo, RespuestaQrYape } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { recodificarQrYape } from '../../comun/http/recodificar-imagen';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import type { SesionVerificada } from '../autenticacion/tipos';
import { actorDeLaSesion, type DefinicionDeImagen, type FilaDeImagen, ImagenDeAcademia } from './imagen-de-academia';
import { leerImagenDelQr, leerClaveDelQr } from './qr-yape.lectura';

/** Acciones de auditoría del QR de Yape (lote 037b, criterios 6.2 y 6.4). La entidad es `qr_yape_academia` y su id es el de la academia. */
export const ACCION_QR_YAPE_ACTUALIZADO = 'QR_YAPE_ACTUALIZADO';
export const ACCION_QR_YAPE_QUITADO = 'QR_YAPE_QUITADO';
const ENTIDAD_QR_YAPE = 'qr_yape_academia';

/** El QR en `qrs_yape_academia`: como el logo, más la huella SHA-256 del PNG guardado, que también se audita (un QR cambiado desvía el dinero). */
const QR_YAPE: DefinicionDeImagen = {
  archivo: { carpeta: 'qr-yape', nombre: 'qr-yape', extension: 'png', tipo: 'image/png' },
  entidad: ENTIDAD_QR_YAPE,
  accionActualizada: ACCION_QR_YAPE_ACTUALIZADO,
  accionQuitada: ACCION_QR_YAPE_QUITADO,
  textos: {
    noSePudoGuardar: 'No se pudo guardar el QR de Yape',
    errorAlGuardar: 'No se pudo guardar el QR de Yape de la academia.',
    guardada: 'QR de Yape de la academia guardado',
  },
  async recodificar(cuerpo, tipo) {
    const { png, ancho, alto } = await recodificarQrYape(cuerpo, tipo);
    return { contenido: png, ancho, alto };
  },

  async leer(tx) {
    const filas = await tx.cliente.$queryRaw<{ ancho: number; alto: number; actualizado_en: Date }[]>`
      SELECT ancho, alto, actualizado_en FROM qrs_yape_academia
       WHERE academia_id = ${tx.academiaId}::uuid AND clave IS NOT NULL`;
    return filas[0];
  },

  async crearSiFalta(tx, hora) {
    await tx.cliente.$executeRaw`
      INSERT INTO qrs_yape_academia (academia_id, actualizado_en)
      VALUES (${tx.academiaId}::uuid, ${hora}::timestamptz)
      ON CONFLICT (academia_id) DO NOTHING`;
  },

  async bloquear(tx) {
    const filas = await tx.cliente.$queryRaw<FilaDeImagen[]>`
      SELECT clave, ancho, alto, sha256 FROM qrs_yape_academia
       WHERE academia_id = ${tx.academiaId}::uuid
         FOR UPDATE`;
    return filas[0];
  },

  async escribir(tx, imagen) {
    await tx.cliente.$executeRaw`
      UPDATE qrs_yape_academia
         SET clave = ${imagen.clave}, version = ${imagen.version}::uuid, ancho = ${imagen.ancho}, alto = ${imagen.alto},
             bytes = ${imagen.bytes}, sha256 = ${imagen.sha256}, actualizado_en = ${imagen.hora}::timestamptz,
             actualizado_por = ${imagen.actorId}::uuid
       WHERE academia_id = ${tx.academiaId}::uuid`;
  },

  async vaciar(tx, hora, actorId) {
    await tx.cliente.$executeRaw`
      UPDATE qrs_yape_academia
         SET clave = NULL, version = NULL, ancho = NULL, alto = NULL, bytes = NULL, sha256 = NULL,
             actualizado_en = ${hora}::timestamptz, actualizado_por = ${actorId}::uuid
       WHERE academia_id = ${tx.academiaId}::uuid`;
  },

  auditado: (hay, { ancho, alto, sha256 }) => ({ tieneQr: hay, ancho, alto, sha256 }),
  auditadoAlQuitar: { tieneQr: false },
};

/**
 * El QR de Yape de la academia para su personal (lote 037b, criterios 6.2, 6.4 y 6.5): subir o cambiar, quitar y consultar desde la configuración, y la imagen que ve
 * recepción. El flujo de escritura es el de `ImagenDeAcademia`, común con el logo. La imagen pública, con el token de la solicitud, la sirve el seguimiento.
 */
@Injectable()
export class QrYapeService {
  private readonly imagen: ImagenDeAcademia;

  constructor(
    private readonly baseDatos: BaseDatos,
    auditoria: AuditoriaService,
    @Inject(RELOJ) reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly registro: PinoLogger,
  ) {
    registro.setContext(QrYapeService.name);
    this.imagen = new ImagenDeAcademia(QR_YAPE, { baseDatos, auditoria, reloj, almacen, registro });
  }

  /** `GET /api/configuracion/qr-yape`: `{ qrYape: null }` sin QR. */
  async leer(academiaId: string): Promise<RespuestaQrYape> {
    return { qrYape: await this.imagen.leer(academiaId) };
  }

  /** `PUT /api/configuracion/qr-yape`. */
  async subir(sesion: SesionVerificada, cuerpo: Buffer, tipo: LogoTipo, ip: string | null): Promise<RespuestaQrYape> {
    const actor = actorDeLaSesion(sesion, this.registro, ip);
    return { qrYape: await this.imagen.subir(actor, cuerpo, tipo, ip) };
  }

  /** `DELETE /api/configuracion/qr-yape`: idempotente; sin QR no escribe ni audita. */
  quitar(sesion: SesionVerificada, ip: string | null): Promise<void> {
    return this.imagen.quitar(actorDeLaSesion(sesion, this.registro, ip), ip);
  }

  /** `GET /api/qr-yape`: los bytes del PNG vigente de la academia de la sesión, o 404. */
  imagenDe(academiaId: string): Promise<Buffer> {
    return leerImagenDelQr({ almacen: this.almacen, registro: this.registro }, academiaId, () =>
      this.baseDatos.conAcademia(academiaId, (tx) => leerClaveDelQr(tx)),
    );
  }
}
