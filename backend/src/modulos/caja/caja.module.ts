import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria';
import { AutenticacionModule } from '../autenticacion';
import { CajasController } from './cajas.controller';
import { CajasService } from './cajas.service';
import { HistorialService } from './historial.service';
import { GENERADOR_PDF_CIERRE, generarPdfCierre } from './pdf/cierre-pdf';
import { ColaPdfCierre } from './pdf/cola-pdf';
import { ResumenDelDiaService } from './resumen-del-dia.service';

/**
 * La caja de cada persona de la academia (spec 006a y 030): apertura, egresos, cierre y ajustes (sin reapertura); y su historial (spec 006b): la lista de cajas, el
 * detalle y el PDF de cada cierre. Los cobros de la 007 entran por `registrarIngresoEnCaja`. El generador del PDF se provee con un token para
 * que las pruebas de integración lo reemplacen con `overrideProvider(GENERADOR_PDF_CIERRE)` (PQ8). `ColaPdfCierre` es una sola por proceso: acota
 * las generaciones a la vez y las descargas en espera, con sus límites por persona y por academia (criterios 49 b y c, y 52). Importa
 * `AutenticacionModule` para volver a comprobar la sesión cuando una descarga recibe su turno (criterio 53).
 */
@Module({
  imports: [AuditoriaModule, AutenticacionModule],
  controllers: [CajasController],
  providers: [
    CajasService,
    HistorialService,
    ResumenDelDiaService,
    ColaPdfCierre,
    { provide: GENERADOR_PDF_CIERRE, useValue: { generar: generarPdfCierre } },
  ],
  exports: [CajasService],
})
export class CajaModule {}
