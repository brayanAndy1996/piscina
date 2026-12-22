import type {
  ClaseParticularDeReporte,
  ClasesParticularesPorEntrenador,
  RespuestaClasesParticularesDeReporte,
} from '@aquagestion/contratos';
import { Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario } from '../../lib/fechas';
import { ETIQUETA_METODO } from '../caja/montos';
import { ETIQUETA_ESTADO } from '../clases-particulares/etiquetas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { ETIQUETA_DE_ESTADO_DEL_PAGO, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

const COLOR_DEL_ESTADO = {
  CREADA: 'gris',
  AUTORIZADA: 'azul',
  PAGADA: 'verde',
  REALIZADA: 'verde',
  CANCELADA: 'rojo',
} as const;

const COLUMNAS_POR_ENTRENADOR: readonly Columna<ClasesParticularesPorEntrenador>[] = [
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  { titulo: 'Generadas', numerica: true, celda: (fila) => String(fila.generadas) },
  { titulo: 'Autorizadas', numerica: true, celda: (fila) => String(fila.autorizadas) },
  { titulo: 'Cobradas', numerica: true, celda: (fila) => String(fila.cobradas) },
  { titulo: 'Realizadas', numerica: true, celda: (fila) => String(fila.realizadas) },
  { titulo: 'Canceladas', numerica: true, celda: (fila) => String(fila.canceladas) },
  { titulo: 'Monto cobrado', numerica: true, celda: (fila) => <strong>{formatearSoles(fila.montoCobrado)}</strong> },
];

const COLUMNAS_DE_CLASES: readonly Columna<ClaseParticularDeReporte>[] = [
  {
    titulo: 'Fecha',
    celda: (fila) => <span className="whitespace-nowrap">{formatearFechaCalendario(fila.fecha)}</span>,
  },
  {
    titulo: 'Horas',
    celda: (fila) => <span className="whitespace-nowrap">{`${fila.horaInicio} a ${fila.horaFin}`}</span>,
  },
  { titulo: 'Duración (min)', numerica: true, celda: (fila) => String(fila.duracionMinutos) },
  { titulo: 'Alumno', celda: (fila) => nombreCompleto(fila.alumno) },
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  {
    titulo: 'Estado',
    celda: (fila) => <Insignia color={COLOR_DEL_ESTADO[fila.estado]}>{ETIQUETA_ESTADO[fila.estado]}</Insignia>,
  },
  { titulo: 'Precio', numerica: true, celda: (fila) => formatearSoles(fila.precio) },
  {
    titulo: 'Último pago',
    celda: (fila) =>
      fila.pago === null ? (
        '—'
      ) : (
        <span className="block">
          {ETIQUETA_METODO[fila.pago.metodo]} · {formatearSoles(fila.pago.monto)}
          <span className="block text-pizarra">{ETIQUETA_DE_ESTADO_DEL_PAGO[fila.pago.estado]}</span>
        </span>
      ),
  },
];

/**
 * R10 · Clases particulares (spec 034, criterios 23, 24 y 36): el embudo generadas → autorizadas → cobradas → realizadas y lo cobrado arriba, y debajo las
 * cifras de cada entrenador y cada clase con su último pago. Las cifras las calcula la API; una clase con el pago en verificación no cuenta como cobrada.
 */
export function ResultadoClasesParticulares({ datos }: { datos: RespuestaClasesParticularesDeReporte }) {
  if (datos.clases.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Totales del periodo"
        indice={1}
        nota="Cada paso incluye a los siguientes: las autorizadas cuentan las cobradas y las realizadas. Una clase con el pago en verificación aún no es cobrada. Las generadas incluyen las canceladas."
      >
        <Dato titulo="Generadas">{String(totales.generadas)}</Dato>
        <Dato titulo="Autorizadas">{String(totales.autorizadas)}</Dato>
        <Dato titulo="Cobradas">{String(totales.cobradas)}</Dato>
        <Dato titulo="Realizadas">{String(totales.realizadas)}</Dato>
        <Dato titulo="Canceladas">{String(totales.canceladas)}</Dato>
        <Dato titulo="Monto cobrado">{formatearSoles(totales.montoCobrado)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Por entrenador"
        filas={datos.porEntrenador}
        clave={(fila) => `${fila.entrenador.apellidos}-${fila.entrenador.nombres}`}
        columnas={COLUMNAS_POR_ENTRENADOR}
      />
      <Tabla
        titulo="Clases particulares"
        filas={datos.clases}
        clave={(fila, indice) => `${fila.fecha}-${fila.horaInicio}-${indice}`}
        columnas={COLUMNAS_DE_CLASES}
      />
    </div>
  );
}
