import { Injectable } from '@nestjs/common';
import { ColaDeGeneracion, type LimitesDeCola } from '../../caja';

/**
 * Los límites de las exportaciones de los reportes por proceso (spec 033, criterio 37): los mismos de la 006b, 2 generaciones a la vez, 8 en espera, 2 por persona y 4 por
 * academia, pero en una cola propia: una descarga de un reporte no frena el PDF del cierre de caja ni al revés.
 */
export const LIMITES_DE_EXPORTACION: LimitesDeCola = { simultaneos: 2, enEspera: 8, porPersona: 2, porAcademia: 4 };

/** La cola de las exportaciones a Excel y PDF: una sola por proceso (proveedor de Nest) para los dos formatos juntos. La reutilizan la 034 y la 036. */
@Injectable()
export class ColaDeExportacion extends ColaDeGeneracion {
  constructor() {
    super(LIMITES_DE_EXPORTACION);
  }
}

/**
 * Los límites de la cola del archivo de «Inscripciones en línea» (044, criterio 13; DT-6): leer y reducir 400 imágenes tarda más que cualquier otro reporte y ocupa mucha
 * memoria, así que se arma de a uno y en una cola propia, que no frena a los demás reportes.
 */
export const LIMITES_DE_EXPORTACION_CON_IMAGENES: LimitesDeCola = {
  simultaneos: 1,
  enEspera: 4,
  porPersona: 1,
  porAcademia: 2,
};

/** La cola de las exportaciones con imágenes (044): una sola por proceso. */
@Injectable()
export class ColaDeExportacionConImagenes extends ColaDeGeneracion {
  constructor() {
    super(LIMITES_DE_EXPORTACION_CON_IMAGENES);
  }
}
