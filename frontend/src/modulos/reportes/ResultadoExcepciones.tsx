import { type ExcepcionDeReporte, type RespuestaExcepciones, TIPOS_DE_EXCEPCION } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import { Insignia } from '../../componentes/ui';
import { formatearSoles } from '../../lib/dinero';
import { formatearFechaCalendario } from '../../lib/fechas';
import { clasesEnTexto, INSIGNIA_ESTADO_AGENDADA, INSIGNIA_ESTADO_RECUPERABLE } from '../recuperables/etiquetas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { clasePorEscrito, ETIQUETA_DE_TIPO_DE_EXCEPCION, mesEnPalabras, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

const TITULO_DEL_TOTAL = {
  RECUPERABLE: 'Clases recuperables otorgadas',
  RECUPERACION: 'Recuperaciones agendadas',
  FUERA_HORARIO: 'Asistencias en otro horario',
  AJUSTE_MONTO: 'Ajustes de monto',
} as const;

/** El detalle de una excepción según su tipo, en palabras: lo que se otorgó, a qué clase, o cuánto se ajustó. */
function detalleDe(excepcion: ExcepcionDeReporte): ReactNode {
  switch (excepcion.tipo) {
    case 'RECUPERABLE': {
      const { mesOrigen, cantidad, usadas, fechaLimite, estado } = excepcion.detalle;
      const insignia = INSIGNIA_ESTADO_RECUPERABLE[estado];
      return (
        <>
          <Insignia color={insignia.color}>{insignia.texto}</Insignia>
          <span className="mt-1 block">
            {clasesEnTexto(cantidad)} de {mesEnPalabras(mesOrigen)}, {usadas} {usadas === 1 ? 'usada' : 'usadas'}
          </span>
          <span className="block text-pizarra">Hasta el {formatearFechaCalendario(fechaLimite)}</span>
        </>
      );
    }
    case 'RECUPERACION': {
      const { clase, fecha, estado } = excepcion.detalle;
      const insignia = INSIGNIA_ESTADO_AGENDADA[estado];
      return (
        <>
          <Insignia color={insignia.color}>{insignia.texto}</Insignia>
          <span className="mt-1 block">{clasePorEscrito(clase)}</span>
          <span className="block text-pizarra">El {formatearFechaCalendario(fecha)}</span>
        </>
      );
    }
    case 'FUERA_HORARIO': {
      const { clase, horaLlegada } = excepcion.detalle;
      return (
        <>
          <span className="block">{clasePorEscrito(clase)}</span>
          <span className="block text-pizarra">Llegó a las {horaLlegada}</span>
        </>
      );
    }
    case 'AJUSTE_MONTO': {
      const { mes, plan, montoCalculado, montoAnterior, montoAjustado } = excepcion.detalle;
      return (
        <>
          <span className="block">
            {plan.nombre}, {mesEnPalabras(mes)}
          </span>
          <span className="block text-pizarra">
            Calculado {formatearSoles(montoCalculado)}
            {montoAnterior === null ? '' : `, antes ${formatearSoles(montoAnterior)}`}
          </span>
          <span className="block font-semibold">Ajustado a {formatearSoles(montoAjustado)}</span>
        </>
      );
    }
  }
}

const COLUMNAS: readonly Columna<ExcepcionDeReporte>[] = [
  {
    titulo: 'Fecha',
    celda: (fila) => <span className="whitespace-nowrap">{formatearFechaCalendario(fila.fecha)}</span>,
  },
  { titulo: 'Hora', celda: (fila) => fila.hora },
  { titulo: 'Tipo', celda: (fila) => <Insignia color="gris">{ETIQUETA_DE_TIPO_DE_EXCEPCION[fila.tipo]}</Insignia> },
  { titulo: 'Alumno', celda: (fila) => nombreCompleto(fila.alumno) },
  { titulo: 'Registrado por', celda: (fila) => nombreCompleto(fila.registradoPor) },
  {
    titulo: 'Motivo',
    celda: (fila) => (fila.motivo === null ? '—' : <span className="block min-w-40">{fila.motivo}</span>),
  },
  { titulo: 'Detalle', celda: (fila) => <span className="block min-w-48">{detalleDe(fila)}</span> },
];

/**
 * R13 · Excepciones del administrador (spec 034, criterios 27, 28 y 36): la cantidad de cada tipo arriba y, debajo, cada excepción con quién la hizo, su motivo
 * (una recuperación agendada no lo guarda) y su detalle. Con un tipo elegido, los demás salen en 0.
 */
export function ResultadoExcepciones({ datos }: { datos: RespuestaExcepciones }) {
  if (datos.excepciones.length === 0) return <SinDatos />;
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Excepciones del periodo"
        indice={1}
        nota="La fecha es la del día en que se hizo la excepción, en hora de Lima. Un ajuste repetido de la misma matrícula sale una vez por cada vez que se hizo."
      >
        {TIPOS_DE_EXCEPCION.map((tipo) => (
          <Dato key={tipo} titulo={TITULO_DEL_TOTAL[tipo]}>
            {String(totales[tipo])}
          </Dato>
        ))}
      </BloqueDeTotales>

      <Tabla
        titulo="Excepciones"
        filas={datos.excepciones}
        clave={(fila, indice) => `${fila.fecha}-${fila.hora}-${fila.tipo}-${indice}`}
        columnas={COLUMNAS}
      />
    </div>
  );
}
