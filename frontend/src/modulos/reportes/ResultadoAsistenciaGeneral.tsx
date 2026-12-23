import type { AsistenciaPorClase, RespuestaAsistenciaGeneral, SesionDeReporte } from '@aquagestion/contratos';
import { useState } from 'react';
import { ESTILO_SEGMENTADO, estiloSegmento, Insignia } from '../../componentes/ui';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { formatearFechaCalendario } from '../../lib/fechas';
import { BloqueDeTotales, Dato, SinDatos } from './Bloques';
import { clasePorEscrito, ETIQUETA_DE_TIPO_DE_SESION, formatearPorcentaje, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

type Vista = 'CLASE' | 'SESIONES';

const VISTAS: readonly { valor: Vista; texto: string }[] = [
  { valor: 'CLASE', texto: 'Por clase' },
  { valor: 'SESIONES', texto: 'Sesiones' },
];

const COLUMNAS_POR_CLASE: readonly Columna<AsistenciaPorClase>[] = [
  { titulo: 'Clase', celda: (fila) => clasePorEscrito(fila.clase) },
  { titulo: 'Entrenador', celda: (fila) => nombreCompleto(fila.entrenador) },
  { titulo: 'Aforo', numerica: true, celda: (fila) => String(fila.aforo) },
  { titulo: 'Sesiones', numerica: true, celda: (fila) => String(fila.sesiones) },
  { titulo: 'Asistentes', numerica: true, celda: (fila) => <strong>{fila.asistentes}</strong> },
  { titulo: 'Puntuales', numerica: true, celda: (fila) => String(fila.puntuales) },
  { titulo: 'Tarde', numerica: true, celda: (fila) => String(fila.tardes) },
  { titulo: 'Otro horario', numerica: true, celda: (fila) => String(fila.deOtroHorario) },
  { titulo: 'Recuperando', numerica: true, celda: (fila) => String(fila.recuperando) },
  { titulo: 'Faltas', numerica: true, celda: (fila) => String(fila.faltas) },
  { titulo: 'Promedio por sesión', numerica: true, celda: (fila) => fila.promedioPorSesion },
  { titulo: 'Ocupación', numerica: true, celda: (fila) => formatearPorcentaje(fila.porcentajeOcupacion) },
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
  // Una sesión de un horario sin clase (038a) no tiene entrenador ni aforo, así que tampoco ocupación.
  {
    titulo: 'Entrenador',
    celda: (fila) => (fila.entrenador === null ? SIN_ENTRENADOR : nombreCompleto(fila.entrenador)),
  },
  { titulo: 'Aforo', numerica: true, celda: (fila) => (fila.aforo === null ? '—' : String(fila.aforo)) },
  { titulo: 'Asistentes', numerica: true, celda: (fila) => <strong>{fila.asistentes}</strong> },
  { titulo: 'Puntuales', numerica: true, celda: (fila) => String(fila.puntuales) },
  { titulo: 'Tarde', numerica: true, celda: (fila) => String(fila.tardes) },
  { titulo: 'Otro horario', numerica: true, celda: (fila) => String(fila.deOtroHorario) },
  { titulo: 'Recuperando', numerica: true, celda: (fila) => String(fila.recuperando) },
  { titulo: 'Faltas', numerica: true, celda: (fila) => String(fila.faltas) },
  {
    titulo: 'Ocupación',
    numerica: true,
    celda: (fila) => (fila.porcentajeOcupacion === null ? '—' : formatearPorcentaje(fila.porcentajeOcupacion)),
  },
];

/**
 * R4 · Asistencia general (spec 034, criterios 15, 16 y 36): los totales del periodo arriba y, debajo, una tabla «Por clase» o las «Sesiones» una por una. Sin
 * nombres de alumnos. Las cifras y los porcentajes (texto con un decimal) los calcula la API.
 */
export function ResultadoAsistenciaGeneral({ datos }: { datos: RespuestaAsistenciaGeneral }) {
  const [vista, setVista] = useState<Vista>('CLASE');
  if (datos.sesiones.length === 0) return <SinDatos />;
  const { totales } = datos;
  const haySesionesSinClase = datos.sesiones.some((sesion) => sesion.clase.id === null);
  return (
    <div className="space-y-5">
      <BloqueDeTotales
        titulo="Totales del periodo"
        indice={1}
        nota={`Una sesión es una clase en un día con al menos una asistencia o una falta. La ocupación es asistentes entre aforo.${
          haySesionesSinClase
            ? ' Las sesiones sin entrenador asignado no tienen aforo y no salen en «Por clase»: míralas en «Sesiones».'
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
        <Dato titulo="Ocupación">
          {totales.porcentajeOcupacion === null ? '—' : formatearPorcentaje(totales.porcentajeOcupacion)}
        </Dato>
      </BloqueDeTotales>

      <div className="flex flex-col gap-3">
        <div role="group" aria-label="Vista del reporte" className={ESTILO_SEGMENTADO}>
          {VISTAS.map(({ valor, texto }) => (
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
        {vista === 'CLASE' && datos.porClase.length === 0 ? (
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
            nota="El aforo, el nivel, las horas y el entrenador son los de ahora."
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
