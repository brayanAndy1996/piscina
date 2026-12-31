import { Inject, Injectable } from '@nestjs/common';
import type { FondoTipo, FormaDeFondo, RespuestaApariencia } from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { recodificarFondo } from '../../comun/http/recodificar-imagen';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { exigirAcademiaActivaHastaConfirmar } from '../academias';
import { AuditoriaService } from '../auditoria';
import {
  type ActorDeImagen,
  type DefinicionDeImagen,
  type FilaDeImagen,
  ImagenDeAcademia,
} from '../configuracion/imagen-de-academia';
import { leerAparienciaDePlataforma } from './lectura';

/** Acciones de auditoría de las imágenes de fondo (spec 048b, criterio 28). La entidad es `fondo_academia` y su id es el de la academia. */
export const ACCION_FONDO_DE_ACADEMIA_ACTUALIZADO = 'FONDO_DE_ACADEMIA_ACTUALIZADO';
export const ACCION_FONDO_DE_ACADEMIA_QUITADO = 'FONDO_DE_ACADEMIA_QUITADO';
const ENTIDAD_FONDO = 'fondo_academia';

/** El fondo de una forma en `fondos_academia`: la recodificación, la auditoría (nunca la imagen, la clave ni la versión) y el SQL de su tabla. */
function definicionDeFondo(forma: FormaDeFondo): DefinicionDeImagen {
  return {
    archivo: { carpeta: 'fondos', nombre: forma, extension: 'jpg', tipo: 'image/jpeg' },
    entidad: ENTIDAD_FONDO,
    accionActualizada: ACCION_FONDO_DE_ACADEMIA_ACTUALIZADO,
    accionQuitada: ACCION_FONDO_DE_ACADEMIA_QUITADO,
    textos: {
      noSePudoGuardar: 'No se pudo guardar la imagen de fondo',
      errorAlGuardar: 'No se pudo guardar la imagen de fondo de la academia.',
      guardada: 'Imagen de fondo de la academia guardada',
    },
    async recodificar(cuerpo, tipo) {
      const { jpeg, ancho, alto } = await recodificarFondo(cuerpo, tipo);
      return { contenido: jpeg, ancho, alto };
    },

    async leer(tx) {
      const filas = await tx.cliente.$queryRaw<{ ancho: number; alto: number; actualizado_en: Date }[]>`
        SELECT ancho, alto, actualizado_en FROM fondos_academia
         WHERE academia_id = ${tx.academiaId}::uuid AND forma = ${forma} AND clave IS NOT NULL`;
      return filas[0];
    },

    async crearSiFalta(tx, hora) {
      await tx.cliente.$executeRaw`
        INSERT INTO fondos_academia (academia_id, forma, actualizado_en)
        VALUES (${tx.academiaId}::uuid, ${forma}, ${hora}::timestamptz)
        ON CONFLICT (academia_id, forma) DO NOTHING`;
    },

    async bloquear(tx) {
      const filas = await tx.cliente.$queryRaw<FilaDeImagen[]>`
        SELECT clave, ancho, alto FROM fondos_academia
         WHERE academia_id = ${tx.academiaId}::uuid AND forma = ${forma}
           FOR UPDATE`;
      return filas[0];
    },

    async escribir(tx, imagen) {
      await tx.cliente.$executeRaw`
        UPDATE fondos_academia
           SET clave = ${imagen.clave}, version = ${imagen.version}::uuid, ancho = ${imagen.ancho}, alto = ${imagen.alto},
               bytes = ${imagen.bytes}, actualizado_en = ${imagen.hora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND forma = ${forma}`;
    },

    async vaciar(tx, hora) {
      await tx.cliente.$executeRaw`
        UPDATE fondos_academia
           SET clave = NULL, version = NULL, ancho = NULL, alto = NULL, bytes = NULL,
               actualizado_en = ${hora}::timestamptz
         WHERE academia_id = ${tx.academiaId}::uuid AND forma = ${forma}`;
    },

    auditado: (hay, { ancho, alto }) => ({ forma, tieneFondo: hay, ancho, alto }),
    auditadoAlQuitar: { forma, tieneFondo: false, ancho: null, alto: null },
  };
}

/**
 * El Superadmin como actor de la imagen de una academia: la academia sale solo del id de la dirección. Su sesión ya la comprobó el middleware de la plataforma; al escribir,
 * la academia tiene que seguir activa hasta confirmar (si no, 403 y el archivo nuevo se borra).
 */
function actorSuperadmin(academiaId: string, superadminId: string): ActorDeImagen {
  return {
    // La clave del archivo lleva el id en minúsculas, como lo guarda la base.
    academiaId: academiaId.toLowerCase(),
    id: superadminId,
    tipo: 'SUPERADMIN',
    // `conAcademia` ya responde 404 o 403 antes de mirar la imagen: no hay más que comprobar.
    comprobarAntes: () => Promise.resolve(),
    comprobarAlEscribir: exigirAcademiaActivaHastaConfirmar,
  };
}

/**
 * Las imágenes de fondo de una academia vistas por el Superadmin (spec 048b, criterios 22 a 29). El flujo (archivo antes de la transacción, fila y auditoría, borrado del
 * anterior después de confirmar) es el de `ImagenDeAcademia`, común con el logo y el QR de Yape.
 */
@Injectable()
export class FondosService {
  private readonly imagenes: Readonly<Record<FormaDeFondo, ImagenDeAcademia>>;

  constructor(
    baseDatos: BaseDatos,
    auditoria: AuditoriaService,
    @Inject(RELOJ) reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) almacen: AlmacenArchivos,
    registro: PinoLogger,
  ) {
    registro.setContext(FondosService.name);
    const dependencias = { baseDatos, auditoria, reloj, almacen, registro };
    this.imagenes = {
      escritorio: new ImagenDeAcademia(definicionDeFondo('escritorio'), dependencias),
      celular: new ImagenDeAcademia(definicionDeFondo('celular'), dependencias),
    };
  }

  /** `PUT …/apariencia/fondos/{forma}`: responde lo mismo que el `GET` de la apariencia, leído en la transacción que escribe. */
  subir(
    academiaId: string,
    forma: FormaDeFondo,
    cuerpo: Buffer,
    tipo: FondoTipo,
    superadminId: string,
    ip: string | null,
  ): Promise<RespuestaApariencia> {
    const actor = actorSuperadmin(academiaId, superadminId);
    return this.imagenes[forma].subir(actor, cuerpo, tipo, ip, (tx) => leerAparienciaDePlataforma(tx));
  }

  /** `DELETE …/apariencia/fondos/{forma}`: idempotente; sin imagen no escribe ni audita. */
  quitar(academiaId: string, forma: FormaDeFondo, superadminId: string, ip: string | null): Promise<void> {
    return this.imagenes[forma].quitar(actorSuperadmin(academiaId, superadminId), ip);
  }
}
