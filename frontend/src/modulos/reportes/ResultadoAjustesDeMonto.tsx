import type {
  AjustesPorPersonaDeReporte,
  CobroAjustadoDeReporte,
  RespuestaAjustesDeMonto,
  TotalesDeAjustes,
} from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { CeldaDePeriodo } from './CeldaDePeriodo';
import { ETIQUETA_DE_CONCEPTO, formatearSolesConSigno, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

const SIN_VALOR = '—';

const COLUMNAS_DE_PERSONA: readonly Columna<AjustesPorPersonaDeReporte>[] = [
  { titulo: 'Quién ajustó', celda: (fila) => nombreCompleto(fila.ajustadoPor) },
  { titulo: 'Cobros', numerica: true, celda: (fila) => String(fila.cantidad) },
  { titulo: 'Monto calculado', numerica: true, celda: (fila) => formatearSoles(fila.montoCalculado) },
  { titulo: 'Rebajas', numerica: true, celda: (fila) => formatearSoles(fila.rebajas) },
  { titulo: 'Recargos', numerica: true, celda: (fila) => formatearSoles(fila.recargos) },
  { titulo: 'Cobrado', numerica: true, celda: (fila) => <strong>{formatearSoles(fila.montoCobrado)}</strong> },
];

const COLUMNAS_DE_COBRO: readonly Columna<CobroAjustadoDeReporte>[] = [
  { titulo: 'Fecha', celda: (cobro) => formatearFechaCalendario(cobro.fecha) },
  { titulo: 'Alumno', celda: (cobro) => nombreCompleto(cobro.alumno) },
  { titulo: 'Plan', celda: (cobro) => cobro.plan ?? SIN_VALOR },
  { titulo: 'Mes', celda: (cobro) => <CeldaDePeriodo periodo={cobro.periodo} /> },
  { titulo: 'Concepto', celda: (cobro) => ETIQUETA_DE_CONCEPTO[cobro.concepto] },
  { titulo: 'Método', celda: (cobro) => ETIQUETA_METODO[cobro.metodo] },
  { titulo: 'Calculado', numerica: true, celda: (cobro) => formatearSoles(cobro.montoCalculado) },
  { titulo: 'Cobrado', numerica: true, celda: (cobro) => <strong>{formatearSoles(cobro.montoCobrado)}</strong> },
  { titulo: 'Diferencia', numerica: true, celda: (cobro) => formatearSolesConSigno(cobro.diferencia) },
  { titulo: 'Motivo', celda: (cobro) => <span className="block min-w-40">{cobro.motivo}</span> },
  { titulo: 'Quién ajustó', celda: (cobro) => nombreCompleto(cobro.ajustadoPor) },
];

/** Los totales de los cobros con el monto ajustado: los de R9 y el bloque de R1 (039, criterios 12 y 13). Todas las cifras las da la API. */
export function TotalesDeLosAjustes({
  titulo,
  indice,
  totales,
}: {
  titulo: string;
  indice: number;
  totales: TotalesDeAjustes;
}) {
  return (
    <BloqueDeTotales titulo={titulo} indice={indice}>
      <Dato titulo="Cobros con ajuste">{String(totales.cantidad)}</Dato>
      <Dato titulo="Monto calculado">{formatearSoles(totales.montoCalculado)}</Dato>
      <Dato titulo="Rebajas">{formatearSoles(totales.rebajas)}</Dato>
      <Dato titulo="Recargos">{formatearSoles(totales.recargos)}</Dato>
      <Dato titulo="Monto cobrado">{formatearSoles(totales.montoCobrado)}</Dato>
    </BloqueDeTotales>
  );
}

/**
 * R9 · Ajustes de monto (039, criterio 12): los totales arriba, una fila por persona que ajustó y cada cobro debajo. Solo salen los ajustes con el pago
 * confirmado; las sumas las calcula la API.
 */
export function ResultadoAjustesDeMonto({ datos }: { datos: RespuestaAjustesDeMonto }) {
  if (datos.cobros.length === 0) return <SinDatos />;
  return (
    <div className="space-y-5">
      <TotalesDeLosAjustes titulo="Totales del periodo" indice={1} totales={datos.totales} />

      <Tabla
        titulo="Por persona"
        filas={datos.porPersona}
        clave={(_fila, indice) => String(indice)}
        columnas={COLUMNAS_DE_PERSONA}
      />

      <Tabla
        titulo="Ajustes"
        filas={datos.cobros}
        clave={(_cobro, indice) => String(indice)}
        columnas={COLUMNAS_DE_COBRO}
        nota="Un ajuste todavía sin pago confirmado no sale aquí."
      />
    </div>
  );
}
