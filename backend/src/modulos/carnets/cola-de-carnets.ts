import { Injectable } from '@nestjs/common';
import { ColaDeGeneracion, type LimitesDeCola } from '../caja';

/**
 * Los límites de «descargar todos» (spec 047b, criterio 36; DT-7): hasta 180 fotos y 180 QR por archivo, así que se arma de a uno y en una cola propia, que no frena
 * a los reportes ni a los PDF individuales.
 */
export const LIMITES_DE_CARNETS: LimitesDeCola = { simultaneos: 1, enEspera: 4, porPersona: 1, porAcademia: 2 };

/** La cola de la descarga de todos: una sola por proceso (proveedor de Nest). */
@Injectable()
export class ColaDeCarnets extends ColaDeGeneracion {
  constructor() {
    super(LIMITES_DE_CARNETS);
  }
}
