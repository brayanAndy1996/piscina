import type { PagoAEntrenadorDeReporte, RespuestaPagosEntrenadores } from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario } from '../../lib/fechas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { mesEnPalabras } from './formato';
import { type Columna, Tabla } from './Tabla';

const SIN_VALOR = '—';

function nombreDe(persona: { nombres: string; apellidos: string }): string {
  return `${persona.nombres} ${persona.apellidos}`;
}

const COLUMNAS_DE_PAGO: readonly Columna<PagoAEntrenadorDeReporte>[] = [
  { titulo: 'Periodo', celda: (pago) => mesEnPalabras(pago.periodo) },
  { titulo: 'Fecha de pago', celda: (pago) => formatearFechaCalendario(pago.fechaPago) },
  { titulo: 'Entrenador', celda: (pago) => nombreDe(pago.entrenador) },
  { titulo: 'Concepto', celda: (pago) => pago.concepto },
  { titulo: 'Origen', celda: (pago) => (pago.origen === 'DESDE_CAJA' ? 'Desde caja' : 'Externo') },
  { titulo: 'Monto', numerica: true, celda: (pago) => <strong>{formatearSoles(pago.monto)}</strong> },
  {
    titulo: 'Caja del',
    celda: (pago) => (pago.cajaFecha === null ? SIN_VALOR : formatearFechaCalendario(pago.cajaFecha)),
  },
  { titulo: 'Registrado por', celda: (pago) => nombreDe(pago.registradoPor) },
];

/**
 * R14 · Pagos a entrenadores (spec 033b, criterios 31 y 42): los totales arriba (con lo que salió de caja y lo externo), el total de cada entrenador y la
 * lista de pagos cancelados. Los anulados no entran: siguen en la pantalla de pagos a entrenadores.
 */
export function ResultadoPagosAEntrenadores({ datos }: { datos: RespuestaPagosEntrenadores }) {
  if (datos.pagos.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Totales del periodo"
        indice={1}
        nota="Solo cuentan los pagos cancelados; los anulados no entran."
      >
        <Dato titulo="Pagos">{String(totales.cantidad)}</Dato>
        <Dato titulo="Total pagado">{formatearSoles(totales.monto)}</Dato>
        <Dato titulo="Desde caja">{formatearSoles(totales.desdeCaja)}</Dato>
        <Dato titulo="Externo">{formatearSoles(totales.externo)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Por entrenador"
        filas={datos.porEntrenador}
        clave={(fila, indice) => `${indice}-${nombreDe(fila.entrenador)}`}
        columnas={[
          { titulo: 'Entrenador', celda: (fila) => nombreDe(fila.entrenador) },
          { titulo: 'Pagos', numerica: true, celda: (fila) => String(fila.cantidad) },
          { titulo: 'Monto', numerica: true, celda: (fila) => <strong>{formatearSoles(fila.monto)}</strong> },
        ]}
      />

      <Tabla titulo="Pagos" filas={datos.pagos} clave={(_pago, indice) => String(indice)} columnas={COLUMNAS_DE_PAGO} />
    </div>
  );
}
