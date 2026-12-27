import { Inject, Injectable } from '@nestjs/common';
import type { SesionVerificada } from '../../autenticacion/tipos';
import { type ColaDeGeneracion, errorDeAborto } from '../../caja';
import type { ConsultaCruda } from '../acceso';
import { ColaDeExportacion } from './cola';
import type { DefinicionDeReporte } from './definicion';
import { GENERADOR_EXCEL_REPORTE, GENERADOR_PDF_REPORTE, type GeneradorDeReporte } from './documento';

export type FormatoDeArchivo = 'xlsx' | 'pdf';

/** Lo que el servicio necesita del controlador (criterios 37 y 38): la señal de la descarga abandonada y la nueva comprobación de la sesión. */
export interface OpcionesDeLaExportacion {
  readonly senal: AbortSignal;
  readonly volverAVerificar: () => Promise<SesionVerificada>;
  /** La IP del cliente, para los reportes que auditan la descarga (044). */
  readonly ip?: string | null;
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

/** Lanza el `AbortError` de la descarga abandonada si el cliente ya cortó la conexión. */
function exigirQueSigaViva(senal: AbortSignal): void {
  if (senal.aborted) throw errorDeAborto();
}

/**
 * La base de la exportación a Excel y PDF (spec 033, criterios 32 a 39; DT-4): calcada de `HistorialService.pdf`. La reutilizan la 034 y la 036: cada reporte nuevo solo
 * aporta su `DefinicionDeReporte` (permiso, resolución, lectura, documento y nombre en el archivo, 034 DT-5). Orden:
 * 1. el acceso y los parámetros (`definicion.resolver`): 403 o 400, sin ocupar la cola ni leer nada;
 * 2. el turno de la cola de exportación (`ColaDeExportacion`, una sola para los dos formatos): 429 `DEMASIADAS_SOLICITUDES` si no hay lugar, sin leer;
 * 3. la espera del turno, sin ninguna transacción abierta;
 * 4. la sesión se vuelve a comprobar (criterio 38) y la consulta se resuelve otra vez con el rol vigente: 401 o 403 igual que una petición nueva, o el archivo sale con el
 *    alcance vigente;
 * 5. una sola lectura del reporte (la misma función y la misma validación del JSON);
 * 6. fuera de la transacción, el documento (puro) y el generador (con la señal). El archivo vive solo en memoria (criterio 36).
 * El turno se libera siempre (200, 4xx, 500 o descarga abandonada).
 *
 * Los pasos opcionales de la definición (044) van entre 5 y 6 (`preparar`, ya sin transacción) y después de 6 (`antesDeEntregar`, con el archivo armado y la conexión
 * viva). Hay una segunda instancia con su propia cola para «Inscripciones en línea» (`EXPORTACION_CON_IMAGENES`): no comparte turno ni orden de arranque.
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
    @Inject(ColaDeExportacion) private readonly cola: ColaDeGeneracion,
    @Inject(GENERADOR_EXCEL_REPORTE) private readonly excel: GeneradorDeReporte,
    @Inject(GENERADOR_PDF_REPORTE) private readonly pdf: GeneradorDeReporte,
  ) {}

  async exportar<Consulta, Lectura>(
    sesion: SesionVerificada,
    definicion: DefinicionDeReporte<Consulta, Lectura>,
    cruda: ConsultaCruda,
    formato: FormatoDeArchivo,
    opciones: OpcionesDeLaExportacion,
  ): Promise<ArchivoExportado> {
    definicion.resolver(sesion, cruda);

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
      const consulta = definicion.resolver(vigente, cruda);
      let lectura = await definicion.leer(vigente.usuario.academiaId, consulta);
      exigirQueSigaViva(senal);
      if (definicion.preparar !== undefined) {
        lectura = await definicion.preparar(lectura, vigente.usuario.academiaId, senal);
        exigirQueSigaViva(senal);
      }

      // La transacción ya terminó: nada de la base queda abierto mientras se arma el archivo.
      const documento = definicion.documento(lectura, { academia: vigente.academia.nombre, usuario: vigente.usuario });
      const generador = formato === 'xlsx' ? this.excel : this.pdf;
      await anterior;
      exigirQueSigaViva(senal);
      const generacion = generador.generar(documento, senal);
      yaArranco();
      const contenido = await generacion;
      // Un generador que ignora la señal termina como sea: si el cliente ya cortó, el resultado no se entrega.
      exigirQueSigaViva(senal);
      if (definicion.antesDeEntregar !== undefined) {
        await definicion.antesDeEntregar(vigente, lectura, opciones.ip ?? null);
      }
      return {
        nombreArchivo: `${vigente.academia.nombreCorto}-${definicion.nombreEnArchivo}-${definicion.periodoEnElNombre(lectura)}.${formato}`,
        tipo: TIPO_DE_CONTENIDO[formato],
        contenido,
      };
    } finally {
      yaArranco();
      liberarTurno();
    }
  }
}
