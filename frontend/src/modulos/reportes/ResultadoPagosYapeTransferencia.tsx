import type { PagoDeReporte, RespuestaPagosYapeTransferencia } from '@aquagestion/contratos';
import { Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario, formatearFechaHora } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { CeldaDePeriodo } from './CeldaDePeriodo';
import { ETIQUETA_DE_CONCEPTO, ETIQUETA_DE_ESTADO_DE_PAGO } from './formato';
import { type Columna, Tabla } from './Tabla';

const SIN_VALOR = '—';

function nombreDe(persona: { nombres: string; apellidos: string } | null): string {
  return persona === null ? SIN_VALOR : `${persona.nombres} ${persona.apellidos}`;
}

const COLUMNAS_DE_PAGO: readonly Columna<PagoDeReporte>[] = [
  { titulo: 'Enviado', celda: (pago) => formatearFechaHora(pago.enviadoEn) },
  { titulo: 'Método', celda: (pago) => ETIQUETA_METODO[pago.metodo] },
  {
    titulo: 'Estado',
    celda: (pago) => (
      <Insignia color={pago.estado === 'RECHAZADO' ? 'rojo' : 'ambar'}>
        {ETIQUETA_DE_ESTADO_DE_PAGO[pago.estado]}
      </Insignia>
    ),
  },
  { titulo: 'Monto', numerica: true, celda: (pago) => <strong>{formatearSoles(pago.monto)}</strong> },
  { titulo: 'Alumno o cliente', celda: (pago) => nombreDe(pago.persona) },
  { titulo: 'Concepto', celda: (pago) => ETIQUETA_DE_CONCEPTO[pago.concepto] },
  { titulo: 'Mes', celda: (pago) => <CeldaDePeriodo periodo={pago.periodo} /> },
  { titulo: 'N.º de operación', celda: (pago) => pago.numeroOperacion ?? SIN_VALOR },
  {
    titulo: 'Fecha de la operación',
    celda: (pago) => (pago.fechaOperacion === null ? SIN_VALOR : formatearFechaCalendario(pago.fechaOperacion)),
  },
  { titulo: 'Rechazado por', celda: (pago) => nombreDe(pago.verificadoPor) },
  {
    titulo: 'Rechazado el',
    celda: (pago) => (pago.verificadoEn === null ? SIN_VALOR : formatearFechaHora(pago.verificadoEn)),
  },
  { titulo: 'Motivo del rechazo', celda: (pago) => pago.motivoRechazo ?? SIN_VALOR },
];

/**
 * R8 · Pagos por Yape y transferencia (spec 033b, criterios 27, 28 y 42): los totales de pendientes y rechazados arriba y la lista de pagos debajo. Lo que
 * cada persona ve (la secretaria, todos los pendientes y solo los rechazados por ella) lo decide la API; aquí solo se muestra.
 */
export function ResultadoPagosYapeTransferencia({ datos }: { datos: RespuestaPagosYapeTransferencia }) {
  if (datos.pagos.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales titulo="Totales del periodo" indice={1}>
        <Dato titulo="Pendientes de verificar">{String(totales.pendientes.cantidad)}</Dato>
        <Dato titulo="Monto pendiente">{formatearSoles(totales.pendientes.monto)}</Dato>
        <Dato titulo="Rechazados">{String(totales.rechazados.cantidad)}</Dato>
        <Dato titulo="Monto rechazado">{formatearSoles(totales.rechazados.monto)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Pagos"
        filas={datos.pagos}
        clave={(_pago, indice) => String(indice)}
        columnas={COLUMNAS_DE_PAGO}
        nota="Los pagos confirmados no salen aquí: ya están en los reportes de ingresos."
      />
    </div>
  );
}
