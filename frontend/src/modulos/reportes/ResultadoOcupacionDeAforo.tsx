import type { OcupacionDeClase, RespuestaOcupacionDeAforo } from '@aquagestion/contratos';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { clasePorEscrito, formatearPorcentaje, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

const COLUMNAS: readonly Columna<OcupacionDeClase>[] = [
  { titulo: 'Clase', celda: (fila) => clasePorEscrito(fila.clase) },
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  { titulo: 'Aforo', numerica: true, celda: (fila) => String(fila.aforo) },
  { titulo: 'Pagados', numerica: true, celda: (fila) => String(fila.pagados) },
  { titulo: 'Reservados', numerica: true, celda: (fila) => String(fila.reservados) },
  { titulo: 'Extras', numerica: true, celda: (fila) => String(fila.extras) },
  { titulo: 'Ocupados', numerica: true, celda: (fila) => <strong>{fila.ocupados}</strong> },
  { titulo: 'Libres', numerica: true, celda: (fila) => String(fila.libres) },
  { titulo: 'Ocupación', numerica: true, celda: (fila) => formatearPorcentaje(fila.porcentajeOcupacion) },
];

/**
 * R11 · Ocupación de aforo (spec 034, criterios 25, 26 y 36): por cada clase del mes de hoy, cuántos lugares están pagados, reservados o son extras, cuántos
 * quedan libres y qué porcentaje del aforo está ocupado. Es la misma cifra que el inicio y que las clases; la API la calcula y aquí solo se muestra.
 */
export function ResultadoOcupacionDeAforo({ datos }: { datos: RespuestaOcupacionDeAforo }) {
  if (datos.clases.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales titulo="Totales del mes" indice={1}>
        <Dato titulo="Clases">{String(totales.clases)}</Dato>
        <Dato titulo="Aforo">{String(totales.aforo)}</Dato>
        <Dato titulo="Ocupados">{String(totales.ocupados)}</Dato>
        <Dato titulo="Libres">{String(totales.libres)}</Dato>
        <Dato titulo="Ocupación">{formatearPorcentaje(totales.porcentajeOcupacion)}</Dato>
      </BloqueDeTotales>

      <Tabla
        titulo="Ocupación por clase"
        filas={datos.clases}
        clave={(fila) => fila.clase.id}
        columnas={COLUMNAS}
        nota="Ocupados son los pagados, los reservados con el pago pendiente o la reserva vigente, y los extras (recuperaciones y asistencias en otro horario). Si una clase pasa de su aforo, los libres son 0."
      />
    </div>
  );
}
