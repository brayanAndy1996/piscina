import {
  type EstadoRecomendacion,
  ESTILOS,
  type EvaluacionDelAlumno,
  NIVELES,
  NOMBRE_ESTILO,
  NOMBRE_NIVEL,
  type NivelNatacion,
  type NivelesPorEstilo,
} from '@aquagestion/contratos';
import { useId, type ReactNode } from 'react';
import { BarraDeProgreso, Insignia } from '../../componentes/ui';
import { formatearFecha } from '../../lib/fechas';
import { EstadoDePropuesta } from '../aprobaciones/EstadoDePropuesta';
import {
  COLOR_ESTADO_RECOMENDACION,
  ETIQUETA_ESTADO_RECOMENDACION,
  filasDeLaEvaluacion,
  posicionDelNivel,
  textoDeNivel,
  tituloDelMes,
} from './etiquetas';

const ESTILO_SECCION = 'space-y-4 seccion p-4 sm:p-6';

interface Nombre {
  nombres: string;
  apellidos: string;
}

/** Una evaluación como se muestra: la del alumno (sin ids ni `actualizadaEn`) es el mínimo; las del entrenador y recepción traen más y se aceptan igual. */
export type EvaluacionMostrada = Omit<EvaluacionDelAlumno, 'entrenador'> & {
  entrenador: Nombre;
  /** Solo en la lista del entrenador: la evaluación es suya. */
  esMia?: boolean;
};

/** Una recomendación como se muestra: la más reciente del entrenador (con `esMia`) o la lista de recepción (con quién la hizo y quién la resolvió). */
export interface RecomendacionMostrada {
  estado: EstadoRecomendacion;
  nivelActual: NivelNatacion;
  nivelPropuesto: NivelNatacion;
  motivo: string;
  motivoRechazo: string | null;
  creadaEn: string;
  resueltaEn: string | null;
  esMia?: boolean;
  entrenador?: Nombre;
  resueltaPor?: Nombre | null;
  /** El botón del entrenador para corregir y enviar de nuevo una rechazada del mes (041a, criterio 32). */
  accion?: ReactNode;
}

interface Propiedades {
  /** «Progreso» o «Mi progreso». */
  titulo: string;
  /** El nivel general del alumno (D-15: es independiente del de cada estilo). */
  nivel: NivelNatacion;
  estilos: NivelesPorEstilo;
  evaluaciones: readonly EvaluacionMostrada[];
  /** Lo que se dice cuando no hay evaluaciones. */
  sinEvaluaciones: string;
  /** Las recomendaciones de cambio de nivel, de la más nueva a la más vieja. Sin esta propiedad no se muestra la parte de recomendaciones (el panel del alumno no las ve, DR-8). */
  recomendaciones?: readonly RecomendacionMostrada[];
  /** Un aviso que va arriba (por ejemplo, que no se pudo actualizar). */
  aviso?: ReactNode;
  /** Las acciones del entrenador (evaluar, recomendar); el panel del alumno y la ficha de recepción no pasan nada. */
  acciones?: ReactNode;
  /** Lo que el entrenador envió y todavía no está confirmado (spec 041a, criterio 32); solo lo pasa su ficha. */
  propuestas?: ReactNode;
  /** Algo que va al final de la sección: los comentarios confirmados en «Mi progreso» (spec 041a, criterio 34). */
  alFinal?: ReactNode;
  /** Solo «Mi progreso» del alumno (spec 021c, criterio 91; DT-47): una barra con el nivel general entre los tres, debajo de «Nivel». */
  barraDeNivel?: boolean;
}

function nombreCompleto({ nombres, apellidos }: Nombre): string {
  return `${nombres} ${apellidos}`;
}

/**
 * El estado de una recomendación. La del entrenador (con `esMia`) usa las mismas palabras que el resto de lo que él envía (spec 041a, criterio 32):
 * «Pendiente», «Confirmada» o «Rechazada: {motivo}». Recepción conserva «Aprobada» y el motivo aparte (criterio 28).
 */
function EstadoDeLaRecomendacion({ recomendacion }: { recomendacion: RecomendacionMostrada }) {
  const { estado, motivoRechazo, esMia } = recomendacion;
  if (esMia === undefined) {
    return <Insignia color={COLOR_ESTADO_RECOMENDACION[estado]}>{ETIQUETA_ESTADO_RECOMENDACION[estado]}</Insignia>;
  }
  return <EstadoDePropuesta estado={estado === 'APROBADA' ? 'CONFIRMADA' : estado} motivo={motivoRechazo} />;
}

function Recomendacion({ recomendacion }: { recomendacion: RecomendacionMostrada }) {
  const { estado, esMia } = recomendacion;
  return (
    <li className="space-y-1 rounded-control border border-separador bg-suave p-3">
      <div className="flex flex-wrap items-center gap-2 font-medium text-noche">
        <span>
          {NOMBRE_NIVEL[recomendacion.nivelActual]} → {NOMBRE_NIVEL[recomendacion.nivelPropuesto]}
        </span>
        <EstadoDeLaRecomendacion recomendacion={recomendacion} />
        {esMia ? <Insignia color="gris">Tuya</Insignia> : null}
      </div>
      <p className="break-words text-noche">Motivo: {recomendacion.motivo}</p>
      <p className="text-sm text-pizarra">
        Recomendada el {formatearFecha(recomendacion.creadaEn)}
        {recomendacion.entrenador ? ` por ${nombreCompleto(recomendacion.entrenador)}` : ''}
      </p>
      {recomendacion.resueltaEn ? (
        <p className="text-sm text-pizarra">
          {estado === 'APROBADA' ? (esMia === undefined ? 'Aprobada' : 'Confirmada') : 'Rechazada'} el{' '}
          {formatearFecha(recomendacion.resueltaEn)}
          {recomendacion.resueltaPor ? ` por ${nombreCompleto(recomendacion.resueltaPor)}` : ''}
        </p>
      ) : null}
      {recomendacion.motivoRechazo && esMia === undefined ? (
        <p className="break-words text-noche">Motivo del rechazo: {recomendacion.motivoRechazo}</p>
      ) : null}
      {recomendacion.accion}
    </li>
  );
}

/** Los datos de una evaluación que sí se llenaron: los niveles, los tiempos y las observaciones. Lo que quedó «Sin evaluar» no se repite. */
export function DatosDeLaEvaluacion({ evaluacion }: { evaluacion: Omit<EvaluacionMostrada, 'entrenador' | 'esMia'> }) {
  const datos = filasDeLaEvaluacion(evaluacion).filter((fila) => fila.valor !== null && fila.campo !== 'observaciones');
  return (
    <>
      {datos.length > 0 ? (
        <ul
          aria-label={`Datos de ${tituloDelMes(evaluacion.mes)}`}
          className="grid gap-x-4 gap-y-1 text-noche sm:grid-cols-2"
        >
          {datos.map(({ campo, nombre, valor }) => (
            <li key={campo}>
              {nombre}: {valor}
            </li>
          ))}
        </ul>
      ) : null}
      {evaluacion.observaciones ? (
        <p className="whitespace-pre-line break-words text-noche">Observaciones: {evaluacion.observaciones}</p>
      ) : null}
    </>
  );
}

function Evaluacion({ evaluacion }: { evaluacion: EvaluacionMostrada }) {
  return (
    <li className="space-y-2 rounded-control border border-separador bg-suave p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="titulo-tarjeta">{tituloDelMes(evaluacion.mes)}</span>
        <span className="break-words text-noche">Entrenador: {nombreCompleto(evaluacion.entrenador)}</span>
        {evaluacion.esMia ? (
          <>
            <Insignia color="gris">Tuya</Insignia>
            <EstadoDePropuesta estado="CONFIRMADA" />
          </>
        ) : null}
      </div>
      <DatosDeLaEvaluacion evaluacion={evaluacion} />
    </li>
  );
}

/**
 * El progreso de un alumno (spec 013, criterios 27 a 29; D-08, D-12, D-13, D-15): el nivel general, el nivel actual de cada estilo («Sin evaluar»
 * cuando no se evaluó), las recomendaciones de cambio de nivel si se pasan y la evolución mes a mes. Solo muestra lo que da la API: el nivel de cada
 * estilo lo calcula `nivelesPorEstilo` en la API y nada se calcula aquí. La comparten la ficha del entrenador, el panel del alumno y la ficha de
 * recepción; las acciones (evaluar, recomendar) solo las pasa el entrenador.
 */
export function SeccionProgreso({
  titulo,
  nivel,
  estilos,
  evaluaciones,
  sinEvaluaciones,
  recomendaciones,
  aviso,
  acciones,
  propuestas,
  alFinal,
  barraDeNivel = false,
}: Propiedades) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={ESTILO_SECCION}>
      <h2 id={id} className="titulo-seccion">
        {titulo}
      </h2>
      {aviso}
      <p className="text-lg font-semibold text-noche">Nivel: {NOMBRE_NIVEL[nivel]}</p>
      {barraDeNivel ? (
        <BarraDeProgreso
          etiqueta="Nivel general"
          texto={`${NOMBRE_NIVEL[nivel]} · ${posicionDelNivel(nivel)} de ${NIVELES.length}`}
          porcentaje={Math.round((posicionDelNivel(nivel) * 100) / NIVELES.length)}
        />
      ) : null}

      <div className="space-y-2">
        <h3 className="titulo-tarjeta">Nivel por estilo</h3>
        <ul aria-label="Nivel por estilo" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ESTILOS.map((estilo) => (
            <li key={estilo} className="rounded-control border border-separador bg-suave px-3 py-2 text-noche">
              {NOMBRE_ESTILO[estilo]}: {textoDeNivel(estilos[estilo])}
            </li>
          ))}
        </ul>
      </div>

      {recomendaciones && recomendaciones.length > 0 ? (
        <div className="space-y-2">
          <h3 className="titulo-tarjeta">Cambio de nivel</h3>
          <ul aria-label="Recomendaciones de cambio de nivel" className="space-y-2">
            {recomendaciones.map((recomendacion, indice) => (
              <Recomendacion key={`${recomendacion.creadaEn}-${indice}`} recomendacion={recomendacion} />
            ))}
          </ul>
        </div>
      ) : null}

      {propuestas}

      {acciones ? <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{acciones}</div> : null}

      <div className="space-y-2">
        <h3 className="titulo-tarjeta">Evaluaciones por mes</h3>
        {evaluaciones.length === 0 ? (
          <p className="text-noche">{sinEvaluaciones}</p>
        ) : (
          <ul aria-label="Evaluaciones por mes" className="space-y-2">
            {evaluaciones.map((evaluacion, indice) => (
              <Evaluacion key={`${evaluacion.mes}-${indice}`} evaluacion={evaluacion} />
            ))}
          </ul>
        )}
      </div>

      {alFinal}
    </section>
  );
}
