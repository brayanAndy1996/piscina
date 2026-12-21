import type {
  CodigoDeDescuentoDeReporte,
  RespuestaUsoDeDescuentos,
  UsoDeDescuentoDeReporte,
} from '@aquagestion/contratos';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario, formatearMesCorto } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { formatearValorDeDescuento } from '../descuentos/formato';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { type Columna, Tabla } from './Tabla';

const SIN_VALOR = '—';

const TIPO_EN_PALABRAS = { PORCENTAJE: 'Porcentaje', MONTO_FIJO: 'Monto fijo' } as const;

const COLUMNAS_DE_CODIGO: readonly Columna<CodigoDeDescuentoDeReporte>[] = [
  { titulo: 'Código', celda: (fila) => <span className="font-mono">{fila.codigo}</span> },
  { titulo: 'Tipo', celda: (fila) => TIPO_EN_PALABRAS[fila.tipo] },
  { titulo: 'Valor', numerica: true, celda: (fila) => formatearValorDeDescuento(fila.tipo, fila.valor) },
  { titulo: 'Usos', numerica: true, celda: (fila) => String(fila.usos) },
  { titulo: 'Total sin descuento', numerica: true, celda: (fila) => formatearSoles(fila.totalSinDescuento) },
  { titulo: 'Descontado', numerica: true, celda: (fila) => <strong>{formatearSoles(fila.montoDescontado)}</strong> },
  { titulo: 'Total cobrado', numerica: true, celda: (fila) => formatearSoles(fila.totalCobrado) },
];

const COLUMNAS_DE_USO: readonly Columna<UsoDeDescuentoDeReporte>[] = [
  { titulo: 'Fecha', celda: (uso) => formatearFechaCalendario(uso.fecha) },
  { titulo: 'Código', celda: (uso) => <span className="font-mono">{uso.codigo}</span> },
  { titulo: 'Alumno', celda: (uso) => `${uso.alumno.nombres} ${uso.alumno.apellidos}` },
  { titulo: 'Plan', celda: (uso) => uso.plan ?? SIN_VALOR },
  { titulo: 'Mes', celda: (uso) => (uso.mes === null ? SIN_VALOR : formatearMesCorto(uso.mes)) },
  { titulo: 'Método', celda: (uso) => ETIQUETA_METODO[uso.metodo] },
  { titulo: 'Total sin descuento', numerica: true, celda: (uso) => formatearSoles(uso.totalSinDescuento) },
  { titulo: 'Descontado', numerica: true, celda: (uso) => <strong>{formatearSoles(uso.montoDescontado)}</strong> },
  { titulo: 'Total cobrado', numerica: true, celda: (uso) => formatearSoles(uso.totalCobrado) },
];

/**
 * R9 · Uso de descuentos (spec 033b, criterios 29, 30 y 42): los totales arriba, una fila por código y cada uso debajo. Un uso es un ingreso con código ya
 * confirmado; las sumas las calcula la API.
 */
export function ResultadoUsoDeDescuentos({ datos }: { datos: RespuestaUsoDeDescuentos }) {
  if (datos.usos.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales titulo="Totales del periodo" indice={1}>
        <Dato titulo="Usos">{String(totales.usos)}</Dato>
        <Dato titulo="Total sin descuento">{formatearSoles(totales.totalSinDescuento)}</Dato>
        <Dato titulo="Monto descontado">{formatearSoles(totales.montoDescontado)}</Dato>
        <Dato titulo="Total cobrado">{formatearSoles(totales.totalCobrado)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Códigos"
        filas={datos.codigos}
        clave={(fila) => fila.codigo}
        columnas={COLUMNAS_DE_CODIGO}
        nota="Una matrícula reservada o con el pago en verificación todavía no cuenta como uso."
      />

      <Tabla titulo="Usos" filas={datos.usos} clave={(_uso, indice) => String(indice)} columnas={COLUMNAS_DE_USO} />
    </div>
  );
}
