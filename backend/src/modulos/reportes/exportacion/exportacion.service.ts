import { Inject, Injectable } from '@nestjs/common';
import type { SesionVerificada } from '../../autenticacion/tipos';
import { errorDeAborto } from '../../caja';
import { type ConsultaCruda, type ReporteDeDinero } from '../acceso';
import { ReportesService } from '../reportes.service';
import { ColaDeExportacion } from './cola';
import { documentoDeLectura } from './documentos';
import { GENERADOR_EXCEL_REPORTE, GENERADOR_PDF_REPORTE, type GeneradorDeReporte } from './documento';

export type FormatoDeArchivo = 'xlsx' | 'pdf';

/** Lo que el servicio necesita del controlador (criterios 37 y 38): la señal de la descarga abandonada y la nueva comprobación de la sesión. */
export interface OpcionesDeLaExportacion {
  readonly senal: AbortSignal;
  readonly volverAVerificar: () => Promise<SesionVerificada>;
}

/** El archivo ya armado: su nombre, su tipo y los bytes completos. */
export interface ArchivoExportado {
  readonly nombreArchivo: string;
  readonly tipo: string;
  readonly contenido: Buffer;
}

const TIPO_DE_CONTENIDO: Readonly<Record<FormatoDeArchivo, string>> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/** El nombre de la ruta de cada reporte en el nombre del archivo (DT-16). */
const NOMBRE_EN_EL_ARCHIVO: Readonly<Record<ReporteDeDinero, string>> = {
  INGRESOS: 'ingresos',
  INGRESOS_DIARIOS: 'ingresos-diarios',
  CIERRES_CAJA: 'cierres-caja',
  PAGOS_YAPE_TRANSFERENCIA: 'pagos-yape-transferencia',
  DESCUENTOS: 'descuentos',
  PAGOS_ENTRENADORES: 'pagos-entrenadores',
};

/** Lanza el `AbortError` de la descarga abandonada si el cliente ya cortó la conexión. */
function exigirQueSigaViva(senal: AbortSignal): void {
  if (senal.aborted) throw errorDeAborto();
}

/**
 * La base de la exportación a Excel y PDF (spec 033, criterios 32 a 39; DT-4): calcada de `HistorialService.pdf`. La reutilizan la 034 y la 036: cada reporte nuevo solo
 * aporta su lectura y su función de documento. Orden:
 * 1. el acceso y los parámetros (`ReportesService.resolver`): 403 o 400, sin ocupar la cola ni leer nada;
 * 2. el turno de la cola de exportación (`ColaDeExportacion`, una sola para los dos formatos): 429 `DEMASIADAS_SOLICITUDES` si no hay lugar, sin leer;
 * 3. la espera del turno, sin ninguna transacción abierta;
 * 4. la sesión se vuelve a comprobar (criterio 38) y la consulta se resuelve otra vez con el rol vigente: 401 o 403 igual que una petición nueva, o el archivo sale con el
 *    alcance vigente;
 * 5. una sola lectura del reporte (la misma función y la misma validación del JSON);
 * 6. fuera de la transacción, el documento (puro) y el generador (con la señal). El archivo vive solo en memoria (criterio 36).
 * El turno se libera siempre (200, 4xx, 500 o descarga abandonada).
 */
@Injectable()
export class ExportacionService {
  /**
   * El orden de arranque de los generadores: la última descarga que recibió su turno completa esta promesa cuando llama a su generador (o termina sin llamarlo). Cada descarga
   * espera a la anterior antes de llamar al suyo, así los generadores se llaman en el orden en que la cola dio los turnos aunque la lectura de una tarde más que la de otra:
   * la cola es justa de punta a punta y no depende de qué consulta fue más rápida.
   */
  private ultimoArranque: Promise<void> = Promise.resolve();

  constructor(
    private readonly reportes: ReportesService,
    private readonly cola: ColaDeExportacion,
    @Inject(GENERADOR_EXCEL_REPORTE) private readonly excel: GeneradorDeReporte,
    @Inject(GENERADOR_PDF_REPORTE) private readonly pdf: GeneradorDeReporte,
  ) {}

  async exportar(
    sesion: SesionVerificada,
    reporte: ReporteDeDinero,
    cruda: ConsultaCruda,
    formato: FormatoDeArchivo,
    opciones: OpcionesDeLaExportacion,
  ): Promise<ArchivoExportado> {
    this.reportes.resolver(reporte, sesion, cruda);

    const { senal } = opciones;
    const liberarTurno = await this.cola.turno(
      { usuarioId: sesion.usuario.id, academiaId: sesion.usuario.academiaId },
      senal,
    );
    // El lugar en el orden de arranque se toma en el mismo paso síncrono en que se recibe el turno.
    const anterior = this.ultimoArranque;
    let yaArranco: () => void = () => undefined;
    this.ultimoArranque = new Promise<void>((resolver) => {
      yaArranco = resolver;
    });
    try {
      exigirQueSigaViva(senal);
      // Con el turno, la sesión se vuelve a comprobar: una descarga puede haber esperado decenas de segundos (criterio 38).
      const vigente = await opciones.volverAVerificar();
      exigirQueSigaViva(senal);
      const consulta = this.reportes.resolver(reporte, vigente, cruda);
      const lectura = await this.reportes.leer(vigente.usuario.academiaId, consulta);
      exigirQueSigaViva(senal);

      // La transacción ya terminó: nada de la base queda abierto mientras se arma el archivo.
      const documento = documentoDeLectura(lectura, { academia: vigente.academia.nombre, usuario: vigente.usuario });
      const generador = formato === 'xlsx' ? this.excel : this.pdf;
      await anterior;
      exigirQueSigaViva(senal);
      const generacion = generador.generar(documento, senal);
      yaArranco();
      const contenido = await generacion;
      // Un generador que ignora la señal termina como sea: si el cliente ya cortó, el resultado no se entrega.
      exigirQueSigaViva(senal);
      const { desde, hasta } = lectura.respuesta;
      return {
        nombreArchivo: `${vigente.academia.nombreCorto}-${NOMBRE_EN_EL_ARCHIVO[reporte]}-${desde}-al-${hasta}.${formato}`,
        tipo: TIPO_DE_CONTENIDO[formato],
        contenido,
      };
    } finally {
      yaArranco();
      liberarTurno();
    }
  }
}
