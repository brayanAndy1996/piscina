import {
  type FichaMedicaDelEntrenador,
  type FichaMedicaVisible,
  NOMBRE_TIPO_SANGRE,
  tieneTextoVisible,
} from '@aquagestion/contratos';
import { type ReactNode, useId } from 'react';
import { enlaceTelefono } from '../../componentes/Telefono';

export const TEXTO_SIN_DATOS = 'Sin datos registrados';
export const TEXTO_SIN_FICHA = 'Sin ficha médica registrada. Avisa a recepción.';

interface PropiedadesDato {
  etiqueta: string;
  valor: string | null;
  destacado?: boolean;
  sinDato?: string;
}

function Dato({ etiqueta, valor, destacado = false, sinDato = TEXTO_SIN_DATOS }: PropiedadesDato) {
  // Un valor vacío o solo con espacios o caracteres invisibles cuenta como «sin datos» (misma regla que `tieneAvisoMedico`).
  const hayValor = tieneTextoVisible(valor);
  return (
    <div className="min-w-0">
      <dt className="text-etiqueta font-semibold text-atencion">{etiqueta}</dt>
      <dd
        className={`break-words whitespace-pre-line ${
          !hayValor ? 'text-pizarra' : destacado ? 'text-lg font-bold text-noche' : 'text-noche'
        }`}
      >
        {hayValor ? valor : sinDato}
      </dd>
    </div>
  );
}

interface Propiedades {
  /** La de recepción (completa) o la del entrenador, que solo trae alergias, enfermedades y medicamentos (spec 041a, criterio 3). */
  ficha: FichaMedicaVisible | FichaMedicaDelEntrenador | null;
  /** Una nota al final del recuadro. */
  pie?: ReactNode;
}

/**
 * Los datos médicos de un alumno, destacados arriba de la ficha (RN-21, DR-1 y DR-6 de 012): alergias, enfermedades y medicamentos (o «Sin datos
 * registrados») y, solo si la respuesta los trae (recepción), el tipo de sangre (o «No registrado»), el seguro y el contacto de emergencia con su teléfono para
 * llamar. La comparten la ficha del entrenador y la de recepción (DT-17). Solo muestra: sin campos ni acciones de edición.
 */
export function DatosMedicos({ ficha, pie }: Propiedades) {
  const idTitulo = useId();
  return (
    <section
      aria-labelledby={idTitulo}
      className="space-y-3 rounded-tarjeta border-2 border-atencion bg-atencion-fondo p-4 sm:p-6"
    >
      <h2 id={idTitulo} className="titulo-seccion">
        Datos médicos
      </h2>
      {ficha === null ? (
        <p className="text-noche">{TEXTO_SIN_FICHA}</p>
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">
            <Dato etiqueta="Alergias" valor={ficha.alergias} destacado />
            <Dato etiqueta="Enfermedades" valor={ficha.enfermedades} destacado />
            <Dato etiqueta="Medicamentos" valor={ficha.medicamentos} destacado />
          </dl>
          {'tipoSangre' in ficha ? <DatosDeEmergencia ficha={ficha} /> : null}
        </>
      )}
      {pie}
    </section>
  );
}

/** El tipo de sangre, el seguro y el contacto de emergencia: solo los ve recepción. */
function DatosDeEmergencia({ ficha }: { ficha: FichaMedicaVisible }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {/* `null`: no lo indicó; «No sé» es una respuesta (lote 037, criterio 4.4 y DT-1). */}
      <Dato
        etiqueta="Tipo de sangre"
        valor={ficha.tipoSangre === null ? null : NOMBRE_TIPO_SANGRE[ficha.tipoSangre]}
        sinDato="No registrado"
      />
      <Dato etiqueta="Seguro" valor={ficha.seguro} />
      <div className="min-w-0 sm:col-span-2">
        <dt className="text-etiqueta font-semibold text-atencion">Contacto de emergencia</dt>
        <dd className="break-words text-noche">
          {ficha.contactoEmergencia === null ? (
            'No registrado'
          ) : (
            <>
              {ficha.contactoEmergencia.nombre}
              {' · '}
              <a
                href={enlaceTelefono(ficha.contactoEmergencia.telefono)}
                className="inline-flex min-h-11 items-center rounded-control font-semibold text-aqua-oscuro underline"
              >
                {ficha.contactoEmergencia.telefono}
              </a>
            </>
          )}
        </dd>
      </div>
    </dl>
  );
}
