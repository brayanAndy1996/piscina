import { NOMBRE_DIA, type OcupacionPorHoraDeReporte, type RespuestaOcupacionDeAforo } from '@aquagestion/contratos';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { formatearPorcentaje } from './formato';
import { type Columna, Tabla } from './Tabla';

const COLUMNAS: readonly Columna<OcupacionPorHoraDeReporte>[] = [
  { titulo: 'Día', celda: (fila) => NOMBRE_DIA[fila.diaSemana] },
  { titulo: 'Hora', celda: (fila) => `${fila.horaInicio} a ${fila.horaFin}` },
  { titulo: 'Cupo', numerica: true, celda: (fila) => (fila.cupo === null ? 'Cerrada' : String(fila.cupo)) },
  { titulo: 'Pagados', numerica: true, celda: (fila) => String(fila.pagados) },
  { titulo: 'Reservados', numerica: true, celda: (fila) => String(fila.reservados) },
  { titulo: 'Extras', numerica: true, celda: (fila) => String(fila.extras) },
  { titulo: 'Ocupados', numerica: true, celda: (fila) => <strong>{fila.ocupados}</strong> },
  { titulo: 'Libres', numerica: true, celda: (fila) => String(fila.libres) },
  {
    titulo: 'Ocupación',
    numerica: true,
    celda: (fila) => (fila.porcentajeOcupacion === null ? '—' : formatearPorcentaje(fila.porcentajeOcupacion)),
  },
];

/**
 * R11 · Ocupación por hora (spec 034, criterios 25, 26 y 36; 038b, criterio 37): por cada día y hora del mes de hoy, cuántos lugares están pagados,
 * reservados o son extras, cuántos quedan libres y qué porcentaje del cupo está ocupado. Es la misma cifra que el inicio y que las clases; la API la
 * calcula y aquí solo se muestra.
 */
export function ResultadoOcupacionDeAforo({ datos }: { datos: RespuestaOcupacionDeAforo }) {
  if (datos.horas.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales titulo="Totales del mes" indice={1}>
        <Dato titulo="Horas">{String(totales.horas)}</Dato>
        <Dato titulo="Cupo">{String(totales.cupo)}</Dato>
        <Dato titulo="Ocupados">{String(totales.ocupados)}</Dato>
        <Dato titulo="Libres">{String(totales.libres)}</Dato>
        <Dato titulo="Ocupación">
          {totales.porcentajeOcupacion === null ? '—' : formatearPorcentaje(totales.porcentajeOcupacion)}
        </Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Ocupación por día y hora"
        filas={datos.horas}
        clave={(fila) => `${fila.diaSemana}-${fila.horaInicio}`}
        columnas={COLUMNAS}
        nota="Ocupados son los pagados, los reservados con el pago pendiente o la reserva vigente, y los extras (recuperaciones y asistencias en otro horario). Si una hora pasa de su cupo, los libres son 0."
      />
    </div>
  );
}
