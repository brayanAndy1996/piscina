import type { ConceptoMovimiento, MovimientoCaja } from '@aquagestion/contratos';
import { Insignia, retrasoEscalonado } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario, formatearHora } from '../../lib/fechas';
import { ETIQUETA_METODO } from './montos';

const ETIQUETA_CONCEPTO: Readonly<Record<ConceptoMovimiento, string>> = {
  INSCRIPCION: 'Inscripción',
  MENSUALIDAD: 'Mensualidad',
  CLASE_PARTICULAR: 'Clase particular',
  EGRESO_MENOR: 'Egreso',
  PAGO_ENTRENADOR: 'Pago a entrenador',
  AJUSTE: 'Ajuste',
};

/**
 * Lo que se lee de un movimiento: el concepto y, si lo hay, la descripción del egreso o el nombre del alumno. El pago a un entrenador (019,
 * criterio 25) ya trae el concepto en su descripción («Pago a entrenador: Mario Castro Vega (11/2026)»): se lee tal cual, sin repetirlo.
 */
function titulo(movimiento: MovimientoCaja): string {
  const concepto = ETIQUETA_CONCEPTO[movimiento.concepto];
  if (movimiento.concepto === 'PAGO_ENTRENADOR') return movimiento.descripcion ?? concepto;
  if (movimiento.descripcion) return `${concepto}: ${movimiento.descripcion}`;
  if (movimiento.alumno) return `${concepto}: ${movimiento.alumno.nombres} ${movimiento.alumno.apellidos}`;
  return concepto;
}

/**
 * Los movimientos de la caja en el orden en que entraron (hora, concepto o descripción, método, alumno y monto; criterio 38 b de 006).
 * En la PC son filas de una sola tarjeta; en el celular, una tarjeta por movimiento (DT-28 de 021b).
 */
export function ListaMovimientos({ movimientos }: { movimientos: readonly MovimientoCaja[] }) {
  if (movimientos.length === 0) {
    return <p className="tarjeta p-6 text-center text-pizarra">Todavía no hay movimientos en esta caja.</p>;
  }
  return (
    <ul aria-label="Movimientos" className="grid gap-3 lg:tarjeta lg:gap-0 lg:divide-y lg:divide-separador">
      {movimientos.map((movimiento, indice) => {
        const esEgreso = movimiento.tipo === 'EGRESO';
        return (
          <li
            key={movimiento.id}
            className="flex animate-entrar flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 max-lg:tarjeta lg:px-6 lg:py-3.5"
            style={retrasoEscalonado(indice)}
          >
            <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
              <p className="break-words font-semibold text-noche">{titulo(movimiento)}</p>
              <p className="break-words text-sm tabular-nums text-pizarra">
                {formatearHora(movimiento.registradoEn)} · N.º {movimiento.numero}
                {movimiento.comprobante ? ` · Comprobante: ${movimiento.comprobante}` : ''} · Registró{' '}
                {movimiento.registradoPor.nombres} {movimiento.registradoPor.apellidos}
              </p>
              {movimiento.cajaCorregida ? (
                <p className="break-words text-sm tabular-nums text-pizarra">
                  Corrige la caja del {formatearFechaCalendario(movimiento.cajaCorregida.fecha)} de{' '}
                  {movimiento.cajaCorregida.abiertaPor.nombres} {movimiento.cajaCorregida.abiertaPor.apellidos}
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-3">
              <Insignia color="gris">{ETIQUETA_METODO[movimiento.metodo]}</Insignia>
              <p className={`text-right font-bold tabular-nums lg:min-w-28 ${esEgreso ? 'text-error' : 'text-noche'}`}>
                <span className="sr-only">{esEgreso ? 'Egreso de ' : 'Ingreso de '}</span>
                <span aria-hidden="true">{esEgreso ? '−' : '+'} </span>
                {formatearSoles(movimiento.monto)}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
