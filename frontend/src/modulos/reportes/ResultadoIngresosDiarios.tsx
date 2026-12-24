import type { CobroDeReporte, RespuestaIngresosDiarios } from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { CeldaDePeriodo } from './CeldaDePeriodo';
import { ETIQUETA_DE_CONCEPTO } from './formato';
import { type Columna, Tabla } from './Tabla';

const SIN_VALOR = '—';

function nombreDe(persona: { nombres: string; apellidos: string } | null): string {
  return persona === null ? SIN_VALOR : `${persona.nombres} ${persona.apellidos}`;
}

const COLUMNAS_DE_COBRO: readonly Columna<CobroDeReporte>[] = [
  { titulo: 'Fecha', celda: (cobro) => formatearFechaCalendario(cobro.fecha) },
  { titulo: 'Hora', celda: (cobro) => cobro.hora },
  { titulo: 'Caja de', celda: (cobro) => nombreDe(cobro.persona) },
  { titulo: 'Concepto', celda: (cobro) => ETIQUETA_DE_CONCEPTO[cobro.concepto] },
  { titulo: 'Método', celda: (cobro) => ETIQUETA_METODO[cobro.metodo] },
  { titulo: 'Monto', numerica: true, celda: (cobro) => <strong>{formatearSoles(cobro.monto)}</strong> },
  { titulo: 'Alumno', celda: (cobro) => nombreDe(cobro.alumno) },
  { titulo: 'Plan', celda: (cobro) => cobro.plan ?? SIN_VALOR },
  { titulo: 'Mes', celda: (cobro) => <CeldaDePeriodo periodo={cobro.periodo} /> },
  { titulo: 'N.º de operación', celda: (cobro) => cobro.numeroOperacion ?? SIN_VALOR },
  { titulo: 'Detalle', celda: (cobro) => cobro.detalle ?? SIN_VALOR },
];

/**
 * R2 · Ingresos diarios (spec 033, criterios 23, 24 y 42): los totales del periodo arriba, el total de cada día y la lista de cobros debajo.
 * Las filas de la API no llevan ids: la posición en la lista es su llave.
 */
export function ResultadoIngresosDiarios({ datos }: { datos: RespuestaIngresosDiarios }) {
  if (datos.cobros.length === 0) return <SinDatos />;
  return (
    <div className="space-y-5">
      <BloqueDeTotales titulo="Totales del periodo" indice={1}>
        <Dato titulo="Total">{formatearSoles(datos.totales.total)}</Dato>
        <Dato titulo="Efectivo">{formatearSoles(datos.totales.efectivo)}</Dato>
        <Dato titulo="Yape">{formatearSoles(datos.totales.yape)}</Dato>
        <Dato titulo="Transferencia">{formatearSoles(datos.totales.transferencia)}</Dato>
        <Dato titulo="Cobros">{String(datos.totales.cantidad)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Total de cada día"
        filas={datos.porDia}
        clave={(fila) => fila.fecha}
        columnas={[
          { titulo: 'Día', celda: (fila) => formatearFechaCalendario(fila.fecha) },
          { titulo: 'Efectivo', numerica: true, celda: (fila) => formatearSoles(fila.efectivo) },
          { titulo: 'Yape', numerica: true, celda: (fila) => formatearSoles(fila.yape) },
          { titulo: 'Transferencia', numerica: true, celda: (fila) => formatearSoles(fila.transferencia) },
          { titulo: 'Total', numerica: true, celda: (fila) => <strong>{formatearSoles(fila.total)}</strong> },
          { titulo: 'Cobros', numerica: true, celda: (fila) => String(fila.cantidad) },
        ]}
      />

      <Tabla
        titulo="Cobros"
        filas={datos.cobros}
        clave={(_cobro, indice) => String(indice)}
        columnas={COLUMNAS_DE_COBRO}
        nota="Cada cobro cuenta en el día de la caja en que entró."
      />
    </div>
  );
}
