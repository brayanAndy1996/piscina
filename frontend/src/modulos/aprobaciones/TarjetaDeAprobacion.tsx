import { NOMBRE_NIVEL, type PendienteDeAprobacion } from '@aquagestion/contratos';
import { type ReactNode } from 'react';
import { Link } from 'react-router';
import { ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { formatearFechaHora, formatearMes } from '../../lib/fechas';
import { ComparacionDeEvaluacion } from './ComparacionDeEvaluacion';

/** Las fotos tienen su propia tarjeta (`GrupoDeFotos`). */
export type PendienteSinFoto = Exclude<PendienteDeAprobacion, { tipo: 'FOTO' }>;
export type PendienteDeFoto = Extract<PendienteDeAprobacion, { tipo: 'FOTO' }>;

export const nombreDelAlumno = (pendiente: PendienteDeAprobacion) =>
  `${pendiente.alumno.nombres} ${pendiente.alumno.apellidos}`;

/** El nombre accesible de la tarjeta, que también dice de qué es. */
function tituloDe(pendiente: PendienteSinFoto): string {
  const nombre = nombreDelAlumno(pendiente);
  if (pendiente.tipo === 'NIVEL') return `Cambio de nivel de ${nombre}`;
  if (pendiente.tipo === 'EVALUACION') return `Evaluación de ${formatearMes(pendiente.evaluacion.mes)} de ${nombre}`;
  return `Comentario sobre ${nombre}`;
}

/** Cómo se nombra en «Aprobar …» y «Rechazar …». */
function objetoDe(pendiente: PendienteSinFoto): string {
  const nombre = nombreDelAlumno(pendiente);
  if (pendiente.tipo === 'NIVEL') return `el cambio de nivel de ${nombre}`;
  if (pendiente.tipo === 'EVALUACION') return `la evaluación de ${nombre}`;
  return `el comentario sobre ${nombre}`;
}

const NOMBRE_TIPO = { NIVEL: 'Cambio de nivel', EVALUACION: 'Evaluación', COMENTARIO: 'Comentario' } as const;

interface Propiedades {
  pendiente: PendienteSinFoto;
  /** Hay una aprobación en camino (de cualquier tarjeta): no se envía otra. */
  ocupado: boolean;
  /** La aprobación en camino es de esta tarjeta. */
  aprobando: boolean;
  alAprobar: () => void;
  alRechazar: () => void;
}

/**
 * Una propuesta por resolver (spec 041a, criterios 22 y 33): todo lo que se va a confirmar, quién lo envió y cuándo. Nadie cambia el contenido: se aprueba o se
 * rechaza.
 */
export function TarjetaDeAprobacion({ pendiente, ocupado, aprobando, alAprobar, alRechazar }: Propiedades) {
  const nombre = nombreDelAlumno(pendiente);
  const objeto = objetoDe(pendiente);
  // Recepción pudo cambiar el nivel directamente (lote 029, criterios 2.8 y 2.10): si el nivel de ahora ya no es el de la recomendación, aprobarla daría un 409.
  const nivelCambio = pendiente.tipo === 'NIVEL' && pendiente.alumno.nivel !== pendiente.nivelActual;

  return (
    <article aria-label={tituloDe(pendiente)} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="titulo-tarjeta break-words">{nombre}</p>
          <p className="text-sm text-pizarra">
            {pendiente.tipo === 'EVALUACION'
              ? `Evaluación de ${formatearMes(pendiente.evaluacion.mes)}`
              : NOMBRE_TIPO[pendiente.tipo]}{' '}
            · Nivel {NOMBRE_NIVEL[pendiente.alumno.nivel]}
          </p>
        </div>
        <Insignia color="ambar" latido>
          Pendiente
        </Insignia>
      </div>

      <Contenido pendiente={pendiente} />

      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="font-medium text-pizarra">{pendiente.tipo === 'NIVEL' ? 'Recomendado por' : 'Enviado por'}</dt>
        <dd className="break-words text-noche">
          {pendiente.entrenador.nombres} {pendiente.entrenador.apellidos}
        </dd>
        <dt className="font-medium text-pizarra">Fecha</dt>
        <dd className="text-noche tabular-nums">{formatearFechaHora(pendiente.creadaEn)}</dd>
      </dl>

      {nivelCambio ? (
        <p
          role="note"
          className="rounded-control border border-atencion/30 bg-atencion-fondo p-3 text-sm text-atencion"
        >
          El nivel ya cambió a <strong>{NOMBRE_NIVEL[pendiente.alumno.nivel]}</strong>: esta recomendación quedó
          desactualizada. Ya no se puede aprobar; recházala para quitarla de la bandeja.
        </p>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <Link
          to={`/panel/alumnos/${encodeURIComponent(pendiente.alumno.id)}`}
          aria-label={`Ver la ficha de ${nombre}`}
          className={ESTILO_BOTON.secundario}
        >
          Ver la ficha
        </Link>
        <button
          type="button"
          onClick={alRechazar}
          disabled={ocupado}
          aria-label={`Rechazar ${objeto}`}
          className={ESTILO_BOTON.secundario}
        >
          Rechazar
        </button>
        {nivelCambio ? null : (
          <button
            type="button"
            onClick={alAprobar}
            disabled={ocupado}
            aria-label={`Aprobar ${objeto}`}
            className={ESTILO_BOTON.primario}
          >
            {aprobando ? 'Aprobando…' : 'Aprobar'}
          </button>
        )}
      </div>
    </article>
  );
}

function Contenido({ pendiente }: { pendiente: PendienteSinFoto }): ReactNode {
  if (pendiente.tipo === 'NIVEL') {
    return (
      <>
        <p className="text-lg text-noche">
          {NOMBRE_NIVEL[pendiente.nivelActual]} → <strong>{NOMBRE_NIVEL[pendiente.nivelPropuesto]}</strong>
        </p>
        <p className="text-sm break-words text-noche">
          <span className="font-medium text-pizarra">Motivo: </span>
          {pendiente.motivo}
        </p>
      </>
    );
  }
  if (pendiente.tipo === 'EVALUACION') {
    return (
      <>
        <p className="text-sm text-noche">
          {pendiente.confirmada
            ? 'Es una corrección: si la apruebas, reemplaza lo que hoy ve la familia.'
            : 'Todavía no hay una evaluación confirmada de ese mes: la familia la verá al aprobarla.'}
        </p>
        <ComparacionDeEvaluacion nueva={pendiente.evaluacion} actual={pendiente.confirmada} />
      </>
    );
  }
  return (
    <p className="rounded-control border border-separador bg-suave p-3 break-words whitespace-pre-line text-noche">
      {pendiente.texto}
    </p>
  );
}
