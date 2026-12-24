import {
  type AsistenciaPorClase,
  type AsistenciaPorHora,
  NOMBRE_DIA,
  type RespuestaAsistenciaGeneral,
  type SesionDeReporte,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { ESTILO_SEGMENTADO, estiloSegmento, Insignia } from '../../componentes/ui';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { formatearFechaCalendario } from '../../lib/fechas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { clasePorEscrito, ETIQUETA_DE_TIPO_DE_SESION, formatearPorcentaje, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

type Vista = 'CLASE' | 'HORA' | 'SESIONES';

const VISTAS: readonly { valor: Vista; texto: string }[] = [
  { valor: 'CLASE', texto: 'Por clase' },
  { valor: 'HORA', texto: 'Por hora' },
  { valor: 'SESIONES', texto: 'Sesiones' },
];

const COLUMNAS_POR_HORA: readonly Columna<AsistenciaPorHora>[] = [
  { titulo: 'Día', celda: (fila) => NOMBRE_DIA[fila.diaSemana] },
  { titulo: 'Hora', celda: (fila) => fila.horaInicio },
  { titulo: 'Días con clase', numerica: true, celda: (fila) => String(fila.fechas) },
  { titulo: 'Cupo', numerica: true, celda: (fila) => (fila.cupo === null ? 'Cerrada' : String(fila.cupo)) },
  { titulo: 'Asistentes', numerica: true, celda: (fila) => <strong>{fila.asistentes}</strong> },
  { titulo: 'Promedio por día', numerica: true, celda: (fila) => fila.promedioPorFecha },
  {
    titulo: 'Ocupación',
    numerica: true,
    celda: (fila) => (fila.porcentajeOcupacion === null ? '—' : formatearPorcentaje(fila.porcentajeOcupacion)),
  },
];

const COLUMNAS_POR_CLASE: readonly Columna<AsistenciaPorClase>[] = [
  { titulo: 'Clase', celda: (fila) => clasePorEscrito(fila.clase) },
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  { titulo: 'Sesiones', numerica: true, celda: (fila) => String(fila.sesiones) },
  { titulo: 'Asistentes', numerica: true, celda: (fila) => <strong>{fila.asistentes}</strong> },
  { titulo: 'Puntuales', numerica: true, celda: (fila) => String(fila.puntuales) },
  { titulo: 'Tarde', numerica: true, celda: (fila) => String(fila.tardes) },
  { titulo: 'Otro horario', numerica: true, celda: (fila) => String(fila.deOtroHorario) },
  { titulo: 'Recuperando', numerica: true, celda: (fila) => String(fila.recuperando) },
  { titulo: 'Faltas', numerica: true, celda: (fila) => String(fila.faltas) },
  { titulo: 'Promedio por sesión', numerica: true, celda: (fila) => fila.promedioPorSesion },
];

const COLUMNAS_DE_SESIONES: readonly Columna<SesionDeReporte>[] = [
  {
    titulo: 'Fecha',
    celda: (fila) => <span className="whitespace-nowrap">{formatearFechaCalendario(fila.fecha)}</span>,
  },
  {
    titulo: 'Tipo',
    celda: (fila) => (
      <Insignia color={fila.tipo === 'NORMAL' ? 'gris' : 'azul'}>{ETIQUETA_DE_TIPO_DE_SESION[fila.tipo]}</Insignia>
    ),
  },
  { titulo: 'Clase', celda: (fila) => clasePorEscrito(fila.clase) },
  { titulo: 'Horas', celda: (fila) => `${fila.horaInicio} a ${fila.horaFin}` },
  // Una sesión de un horario sin clase (038a) no tiene entrenador.
  {
    titulo: 'Entrenador',
    celda: (fila) => (fila.entrenador === null ? SIN_ENTRENADOR : nombreCompleto(fila.entrenador)),
  },
  { titulo: 'Asistentes', numerica: true, celda: (fila) => <strong>{fila.asistentes}</strong> },
  { titulo: 'Puntuales', numerica: true, celda: (fila) => String(fila.puntuales) },
  { titulo: 'Tarde', numerica: true, celda: (fila) => String(fila.tardes) },
  { titulo: 'Otro horario', numerica: true, celda: (fila) => String(fila.deOtroHorario) },
  { titulo: 'Recuperando', numerica: true, celda: (fila) => String(fila.recuperando) },
  { titulo: 'Faltas', numerica: true, celda: (fila) => String(fila.faltas) },
];

/**
 * R4 · Asistencia general (spec 034, criterios 15, 16 y 36; 038b, criterio 36): los totales del periodo arriba y, debajo, una tabla «Por clase», «Por hora» o
 * las «Sesiones» una por una. Sin nombres de alumnos. Las cifras y los porcentajes (texto con un decimal) los calcula la API. Con un filtro de clase, nivel o
 * entrenador, y para el entrenador, no hay «Por hora» ni ocupación: medirían una parte contra el cupo de toda la hora.
 */
export function ResultadoAsistenciaGeneral({ datos }: { datos: RespuestaAsistenciaGeneral }) {
  const [vistaElegida, setVista] = useState<Vista>('CLASE');
  if (datos.sesiones.length === 0) return <SinDatos />;
  const { totales, porHora } = datos;
  const vistas = porHora === null ? VISTAS.filter((opcion) => opcion.valor !== 'HORA') : VISTAS;
  const vista = porHora === null && vistaElegida === 'HORA' ? 'CLASE' : vistaElegida;
  const haySesionesSinClase = datos.sesiones.some((sesion) => sesion.clase.id === null);
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Totales del periodo"
        indice={1}
        nota={`Una sesión es una clase en un día con al menos una asistencia o una falta. ${
          porHora === null
            ? 'Aquí no se calcula la ocupación: mediría solo una parte frente al cupo de toda la hora.'
            : 'La ocupación es los asistentes entre el cupo de ahora de cada hora por sus días con clase.'
        }${
          haySesionesSinClase
            ? ' Las sesiones sin entrenador asignado no salen en «Por clase»: míralas en «Sesiones».'
            : ''
        }`}
      >
        <Dato titulo="Sesiones">{String(totales.sesiones)}</Dato>
        <Dato titulo="Asistentes">{String(totales.asistentes)}</Dato>
        <Dato titulo="Puntuales">{String(totales.puntuales)}</Dato>
        <Dato titulo="Tarde">{String(totales.tardes)}</Dato>
        <Dato titulo="Otro horario">{String(totales.deOtroHorario)}</Dato>
        <Dato titulo="Recuperando">{String(totales.recuperando)}</Dato>
        <Dato titulo="Faltas">{String(totales.faltas)}</Dato>
        <Dato titulo="Promedio por sesión">{totales.promedioPorSesion}</Dato>
        {porHora === null ? null : (
          <Dato titulo="Ocupación">
            {totales.porcentajeOcupacion === null ? '—' : formatearPorcentaje(totales.porcentajeOcupacion)}
          </Dato>
        )}
      </BloqueDeTotales>

      <div className="flex flex-col gap-3">
        <div role="group" aria-label="Vista del reporte" className={ESTILO_SEGMENTADO}>
          {vistas.map(({ valor, texto }) => (
            <button
              key={valor}
              type="button"
              aria-pressed={vista === valor}
              onClick={() => setVista(valor)}
              className={estiloSegmento(vista === valor)}
            >
              {texto}
            </button>
          ))}
        </div>
        {vista === 'HORA' && porHora !== null ? (
          <Tabla
            key={vista}
            titulo="Asistencia por día y hora"
            filas={porHora}
            clave={(fila) => `${fila.diaSemana}-${fila.horaInicio}`}
            columnas={COLUMNAS_POR_HORA}
            nota="El cupo es el de ahora. Una recuperación de cierre cuenta en el día y la hora en que se dictó."
          />
        ) : vista === 'CLASE' && datos.porClase.length === 0 ? (
          <p className="tarjeta p-4 text-pizarra">
            Ninguna sesión del periodo es de una clase con entrenador. Míralas en «Sesiones».
          </p>
        ) : vista === 'CLASE' ? (
          <Tabla
            key={vista}
            titulo="Asistencia por clase"
            filas={datos.porClase}
            clave={(fila) => fila.clase.id}
            columnas={COLUMNAS_POR_CLASE}
            nota="El nivel, las horas y el entrenador son los de ahora."
          />
        ) : (
          <Tabla
            key={vista}
            titulo="Sesiones del periodo"
            filas={datos.sesiones}
            clave={(fila, indice) => `${fila.clase.id ?? 'sin-clase'}-${fila.fecha}-${fila.tipo}-${indice}`}
            columnas={COLUMNAS_DE_SESIONES}
          />
        )}
      </div>
    </div>
  );
}
