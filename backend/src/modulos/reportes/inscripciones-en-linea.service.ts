import { Inject, Injectable } from '@nestjs/common';
import {
  MENSAJE_DEMASIADAS_INSCRIPCIONES_PARA_UN_ARCHIVO,
  MENSAJE_REPORTE_DEMASIADO_GRANDE,
  respuestaInscripcionesEnLineaSchema,
  type RespuestaInscripcionesEnLinea,
  TOPE_DE_FILAS_DE_REPORTE,
  TOPE_DE_INSCRIPCIONES_POR_ARCHIVO,
} from '@aquagestion/contratos';
import { PinoLogger } from 'nestjs-pino';
import { medirJpeg, reducirJpeg } from '../../comun/http/recodificar-imagen';
import { ALMACEN_ARCHIVOS, type AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { tipoDeError } from '../../infraestructura/correo';
import { BaseDatos } from '../../infraestructura/prisma';
import { RELOJ, type Reloj } from '../../infraestructura/reloj';
import { AuditoriaService } from '../auditoria';
import { actorDeSesion, bloquearActorVigente } from '../autenticacion/actor-vigente';
import type { SesionVerificada } from '../autenticacion/tipos';
import {
  contarInscripcionesEnLineaPorDia,
  errorDeAborto,
  esErrorDeAborto,
  leerInscripcionesEnLineaPorRango,
} from '../caja';
import { type ConsultaCruda, type ConsultaResueltaDeInscripciones, resolverInscripciones } from './acceso';
import { armarInscripcionesEnLinea, partirPorFechas } from './dominio/inscripciones-en-linea';
import { reporteDemasiadoGrande } from './errores';
import type { DefinicionDeReporte } from './exportacion/definicion';
import type { ImagenDeReporte } from './exportacion/documento';
import {
  type CeldaDeImagen,
  documentoDeInscripciones,
  IMAGEN_NO_DISPONIBLE,
  type ImagenesDeInscripciones,
  SIN_FOTO,
} from './exportacion/documentos-inscripciones';
import { conPlazo, LecturaSinRespuesta, PLAZO_DE_LECTURA_MS } from './exportacion/plazos';

export const ACCION_REPORTE_INSCRIPCIONES_DESCARGADO = 'REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO';

/** El lado mayor, en píxeles, con el que va cada imagen al archivo (044, criterio 11; DT-5). */
const LADO_DEL_VOUCHER = 1200;
const LADO_DE_LA_FOTO = 300;

/** Con esta cantidad de lecturas sin respuesta el almacén se da por caído: 500 y se libera el lugar, en vez de esperar el plazo de cada imagen (criterio 13). */
const MAXIMO_DE_LECTURAS_SIN_RESPUESTA = 3;

/** La lectura del reporte: la respuesta ya validada y, aparte, las claves de los archivos de cada fila, que nunca salen de la API. */
export interface LecturaDeInscripciones {
  readonly respuesta: RespuestaInscripcionesEnLinea;
  readonly claves: readonly { readonly comprobante: string; readonly foto: string | null }[];
  /** Solo en la descarga: las imágenes ya leídas y reducidas (`preparar`). */
  readonly imagenes?: ImagenesDeInscripciones;
}

/** El máximo de filas de una lectura y el 422 que da al pasarlo: la pantalla admite 5 000 y un archivo, 200. */
interface TopeDeLectura {
  readonly tope: number;
  readonly mensaje: string;
}

const TOPE_DE_LA_PANTALLA: TopeDeLectura = {
  tope: TOPE_DE_FILAS_DE_REPORTE,
  mensaje: MENSAJE_REPORTE_DEMASIADO_GRANDE,
};
const TOPE_DEL_ARCHIVO: TopeDeLectura = {
  tope: TOPE_DE_INSCRIPCIONES_POR_ARCHIVO,
  mensaje: MENSAJE_DEMASIADAS_INSCRIPCIONES_PARA_UN_ARCHIVO,
};

/**
 * «Inscripciones en línea» (spec 044; D-43 punto 21): el único reporte con DNI, celulares y fotos. Tiene su propio servicio (DT-9) y no toca los demás. Una sola
 * transacción `REPEATABLE READ` de la academia de la sesión, sin bloqueos: cuenta por día (422 pasado el tope, antes de traer el detalle), lee y arma la respuesta. La
 * descarga, además: con la transacción cerrada, lee del almacén las imágenes (una fila a la vez, con la academia de la sesión) y, con el archivo ya armado, escribe
 * la auditoría en su propia transacción. La pantalla no lee ningún archivo ni registra nada.
 */
@Injectable()
export class InscripcionesEnLineaService {
  constructor(
    private readonly baseDatos: BaseDatos,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ALMACEN_ARCHIVOS) private readonly almacen: AlmacenArchivos,
    private readonly auditoria: AuditoriaService,
    private readonly registro: PinoLogger,
  ) {
    this.registro.setContext(InscripcionesEnLineaService.name);
  }

  /** `GET /api/reportes/inscripciones-en-linea`. */
  async leerEnJson(sesion: SesionVerificada, cruda: ConsultaCruda): Promise<RespuestaInscripcionesEnLinea> {
    const consulta = resolverInscripciones(sesion, cruda, this.reloj.ahora());
    return (await this.leer(sesion.usuario.academiaId, consulta, TOPE_DE_LA_PANTALLA)).respuesta;
  }

  /** La definición del archivo para `ExportacionService`, con sus pasos de imágenes y de auditoría. */
  definicion(): DefinicionDeReporte<ConsultaResueltaDeInscripciones, LecturaDeInscripciones> {
    return {
      permiso: 'VER_REPORTES_FINANCIEROS',
      nombreEnArchivo: 'inscripciones-en-linea',
      resolver: (sesion, cruda) => resolverInscripciones(sesion, cruda, this.reloj.ahora()),
      leer: (academiaId, consulta) => this.leer(academiaId, consulta, TOPE_DEL_ARCHIVO),
      preparar: (lectura, academiaId, senal) => this.conImagenes(lectura, academiaId, senal),
      documento: ({ respuesta, imagenes }, contexto) =>
        documentoDeInscripciones(respuesta, imagenes ?? { imagenes: [], filas: [] }, contexto),
      periodoEnElNombre: ({ respuesta }) => `${respuesta.desde}-al-${respuesta.hasta}`,
      antesDeEntregar: (vigente, lectura, ip) => this.registrarDescarga(vigente, lectura, ip),
    };
  }

  private leer(
    academiaId: string,
    consulta: ConsultaResueltaDeInscripciones,
    { tope, mensaje }: TopeDeLectura,
  ): Promise<LecturaDeInscripciones> {
    return this.baseDatos.conAcademia(
      academiaId,
      async (tx) => {
        const ahora = this.reloj.ahora();
        const rango = {
          desde: consulta.desde,
          hasta: consulta.hasta,
          rol: consulta.rol,
          usuarioId: consulta.usuarioId,
        };
        const porDia = await contarInscripcionesEnLineaPorDia(tx, rango);
        const total = porDia.reduce((suma, dia) => suma + dia.cantidad, 0);
        if (total > tope) throw reporteDemasiadoGrande(tope, mensaje);
        const filas = await leerInscripcionesEnLineaPorRango(tx, rango);
        const respuesta = respuestaInscripcionesEnLineaSchema.parse({
          reporte: 'INSCRIPCIONES_EN_LINEA',
          desde: consulta.desde,
          hasta: consulta.hasta,
          generadoEn: ahora.toISOString(),
          alcance: consulta.alcance,
          filtros: null,
          ...armarInscripcionesEnLinea(filas),
          archivos: partirPorFechas({
            porDia,
            desde: consulta.desde,
            hasta: consulta.hasta,
            tope: TOPE_DE_INSCRIPCIONES_POR_ARCHIVO,
          }),
        });
        return {
          respuesta,
          claves: filas.map((fila) => ({ comprobante: fila.comprobante_clave, foto: fila.foto_clave })),
        };
      },
      { aislamiento: 'RepeatableRead' },
    );
  }

  /** Las imágenes de cada fila, de a una (así el original se descarta antes de leer el siguiente). Si el cliente cortó, deja de leer, también a mitad de una lectura. */
  private async conImagenes(
    lectura: LecturaDeInscripciones,
    academiaId: string,
    senal: AbortSignal,
  ): Promise<LecturaDeInscripciones> {
    const imagenes: ImagenDeReporte[] = [];
    const filas: { voucher: CeldaDeImagen; foto: CeldaDeImagen }[] = [];
    let sinRespuesta = 0;
    const leer = async (clave: string): Promise<Buffer> => {
      try {
        return await conPlazo(this.almacen.leer(academiaId, clave), senal, PLAZO_DE_LECTURA_MS);
      } catch (error) {
        if (error instanceof LecturaSinRespuesta) sinRespuesta += 1;
        throw error;
      }
    };
    const celda = async (clave: string, lado: number): Promise<CeldaDeImagen> => {
      if (senal.aborted) throw errorDeAborto();
      const imagen = await this.leerImagen(academiaId, () => leer(clave), lado);
      if (senal.aborted) throw errorDeAborto();
      if (sinRespuesta >= MAXIMO_DE_LECTURAS_SIN_RESPUESTA) throw new LecturaSinRespuesta();
      return imagen === null ? IMAGEN_NO_DISPONIBLE : imagenes.push(imagen) - 1;
    };
    for (const { comprobante, foto } of lectura.claves) {
      filas.push({
        voucher: await celda(comprobante, LADO_DEL_VOUCHER),
        foto: foto === null ? SIN_FOTO : await celda(foto, LADO_DE_LA_FOTO),
      });
    }
    return { ...lectura, imagenes: { imagenes, filas } };
  }

  /** La imagen guardada, reducida y sin metadatos, o `null` si falta o no se puede leer. */
  private async leerImagen(
    academiaId: string,
    leer: () => Promise<Buffer>,
    lado: number,
  ): Promise<ImagenDeReporte | null> {
    try {
      const contenido = await reducirJpeg(await leer(), lado, { rapido: true });
      return { contenido, ...(await medirJpeg(contenido)) };
    } catch (error) {
      if (esErrorDeAborto(error)) throw error;
      // Solo el tipo del error: su mensaje lleva la ruta del archivo (como `leerFotoComoData`).
      this.registro.warn(
        { academiaId, error: { tipo: tipoDeError(error) } },
        'No se pudo leer una imagen del reporte de inscripciones en línea',
      );
      return null;
    }
  }

  /**
   * Quién descargó, cuándo, desde qué IP, de qué fechas y cuántas inscripciones, sin nombres ni DNI (044, criterio 14; P-3). Como toda escritura pedida por un usuario,
   * empieza por `bloquearActorVigente`: si la persona dejó de estar vigente mientras se armaba, 401 y sin archivo.
   */
  private async registrarDescarga(
    vigente: SesionVerificada,
    { respuesta }: LecturaDeInscripciones,
    ip: string | null,
  ): Promise<void> {
    const actor = actorDeSesion(vigente);
    await this.baseDatos.conAcademia(actor.academiaId, async (tx) => {
      await bloquearActorVigente(
        tx,
        { id: actor.id, versionToken: actor.versionToken },
        { registro: this.registro, ip },
      );
      await this.auditoria.registrarEnAcademia(tx, {
        actorTipo: 'USUARIO',
        actorId: actor.id,
        accion: ACCION_REPORTE_INSCRIPCIONES_DESCARGADO,
        entidad: 'reporte',
        entidadId: null,
        datosDespues: {
          desde: respuesta.desde,
          hasta: respuesta.hasta,
          cantidad: respuesta.totales.cantidad,
        },
        ip,
      });
    });
  }
}
