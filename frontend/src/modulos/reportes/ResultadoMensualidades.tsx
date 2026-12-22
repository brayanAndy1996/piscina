import {
  type AlumnoConMensualidad,
  type EstadoMensualidad,
  ESTADOS_MENSUALIDAD,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type RespuestaMensualidades,
} from '@aquagestion/contratos';
import { useId } from 'react';
import { Link } from 'react-router';
import { estiloSegmento, Insignia, retrasoEscalonado } from '../../componentes/ui';
import { ETIQUETA_ESTADO_MENSUALIDAD, COLOR_ESTADO_MENSUALIDAD } from '../mensualidades/etiquetas';
import { Dato, SinDatos } from './Bloques';
import { mesEnPalabras, nombreCompleto } from './formato';
import { type Columna, Tabla } from './Tabla';

const ETIQUETA_DEL_SIGUIENTE: Readonly<Record<'PAGADA' | 'EN_VERIFICACION', string>> = {
  PAGADA: 'pagada',
  EN_VERIFICACION: 'en verificación',
};

/** Las clases de la mensualidad: «Lunes 18:00 a 19:00, Miércoles 18:00 a 19:00». */
function clasesPorEscrito(clases: AlumnoConMensualidad['mensualidad']['clases']): string {
  if (clases.length === 0) return '—';
  return clases.map((c) => `${NOMBRE_DIA[c.diaSemana]} ${c.horaInicio} a ${c.horaFin}`).join(', ');
}

const COLUMNAS: readonly Columna<AlumnoConMensualidad>[] = [
  {
    titulo: 'Alumno',
    celda: (alumno) => (
      <Link
        to={`/panel/alumnos/${encodeURIComponent(alumno.alumnoId)}`}
        aria-label={`Ficha de ${nombreCompleto(alumno)}`}
        className="inline-flex min-h-11 items-center rounded-control font-semibold text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
      >
        {nombreCompleto(alumno)}
      </Link>
    ),
  },
  { titulo: 'Nivel', celda: (alumno) => NOMBRE_NIVEL[alumno.nivel] },
  {
    titulo: 'Estado',
    celda: (alumno) => (
      <Insignia color={COLOR_ESTADO_MENSUALIDAD[alumno.estado]}>{ETIQUETA_ESTADO_MENSUALIDAD[alumno.estado]}</Insignia>
    ),
  },
  { titulo: 'Mes pagado', celda: (alumno) => (alumno.mesPagado ? 'Sí' : 'No') },
  { titulo: 'Plan', celda: (alumno) => alumno.mensualidad.plan.nombre },
  { titulo: 'Clases', celda: (alumno) => clasesPorEscrito(alumno.mensualidad.clases) },
  {
    titulo: 'Clases usadas',
    numerica: true,
    celda: (alumno) => `${alumno.mensualidad.clasesUsadas} de ${alumno.mensualidad.clasesTotales}`,
  },
  {
    titulo: 'Mes siguiente',
    celda: (alumno) =>
      alumno.siguiente === null
        ? '—'
        : `${mesEnPalabras(alumno.siguiente.mes)}: ${ETIQUETA_DEL_SIGUIENTE[alumno.siguiente.estado]}`,
  },
];

interface Propiedades {
  datos: RespuestaMensualidades;
  /** El estado con el que se pidió el reporte, si se pidió con uno. */
  estadoElegido: string | undefined;
  /** Los totales por estado son filtros rápidos: piden el reporte de nuevo con ese estado (o sin él). Sin esta función solo se leen. */
  alElegirEstado: ((estado: EstadoMensualidad | undefined) => void) | undefined;
}

/**
 * R7 · Mensualidades (spec 034, criterios 21 y 36): la cantidad por estado arriba, que sirve de filtro rápido, y la tabla de alumnos con su enlace a la ficha.
 * El estado de cada alumno lo calcula la API con la misma regla de «Mensualidades» (010b); sin montos.
 */
export function ResultadoMensualidades({ datos, estadoElegido, alElegirEstado }: Propiedades) {
  const idTitulo = useId();
  const { totales } = datos;
  return (
    <div className="space-y-5">
      <section
        aria-labelledby={idTitulo}
        className="tarjeta animate-entrar space-y-3 p-4 sm:p-5"
        style={retrasoEscalonado(1)}
      >
        <h3 id={idTitulo} className="titulo-tarjeta">
          Alumnos por estado
        </h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
          <Dato titulo="Con el mes pagado">{String(totales.conMesPagado)}</Dato>
        </dl>
        <div
          role="group"
          aria-label="Filtrar por estado"
          className="hundido grid grid-cols-2 gap-1.5 p-2 sm:grid-cols-3 lg:grid-cols-5"
        >
          <button
            type="button"
            disabled={alElegirEstado === undefined}
            aria-pressed={estadoElegido === undefined}
            onClick={() => alElegirEstado?.(undefined)}
            className={`${estiloSegmento(estadoElegido === undefined)} h-full`}
          >
            Todos
          </button>
          {ESTADOS_MENSUALIDAD.map((estado) => (
            <button
              key={estado}
              type="button"
              disabled={alElegirEstado === undefined}
              aria-pressed={estadoElegido === estado}
              onClick={() => alElegirEstado?.(estado)}
              className={`${estiloSegmento(estadoElegido === estado)} h-full flex-col gap-0.5 py-2`}
            >
              <span className="text-sm">{ETIQUETA_ESTADO_MENSUALIDAD[estado]}</span>{' '}
              <span className="text-xl font-extrabold tabular-nums">{totales[estado]}</span>
            </button>
          ))}
        </div>
        <p className="text-sm text-pizarra">
          Con el mes pagado: los alumnos activos del mes. Toca un estado para ver solo esos alumnos.
        </p>
      </section>

      {datos.alumnos.length === 0 ? (
        <SinDatos />
      ) : (
        <Tabla
          titulo="Alumnos"
          filas={datos.alumnos}
          clave={(alumno) => alumno.alumnoId}
          columnas={COLUMNAS}
          nota="Los alumnos son los del listado de «Mensualidades»: con el mes pagado o en verificación, o con el mes anterior pagado."
        />
      )}
    </div>
  );
}
