import type { MesInscripcion } from '@aquagestion/contratos';
import { capitalizar, formatearDiaYMes, formatearMes, nombreDelMes } from '../../../lib/fechas';

interface Propiedades {
  /** Los meses en que se puede elegir el plan (uno o dos). */
  meses: readonly MesInscripcion[];
  /** El mes en curso (`AAAA-MM`). */
  mesEnCurso: string;
  /** El mes elegido, o `null` si hay dos y todavía no eligió. */
  valor: string | null;
  alElegir: (mes: string) => void;
  error: string | undefined;
}

/** «Diciembre, desde hoy» o «Enero completo», con desde cuándo se empieza. Las fechas son las que dio la API, nunca el reloj del navegador. */
function textos(mes: MesInscripcion, mesEnCurso: string): { titulo: string; detalle: string } {
  const nombre = capitalizar(nombreDelMes(mes.mes));
  const cuando = capitalizar(formatearMes(mes.mes));
  return mes.mes === mesEnCurso
    ? {
        titulo: `${nombre}, desde hoy`,
        detalle: `${cuando}. Empiezas hoy, ${formatearDiaYMes(mes.fechaInicio)}, y pagas las clases que quedan del mes.`,
      }
    : {
        titulo: `${nombre} completo`,
        detalle: `${cuando}. Empiezas el ${formatearDiaYMes(mes.fechaInicio)} con el mes entero.`,
      };
}

/**
 * El mes dentro del paso del plan (038c, criterio 48): solo se pregunta si el plan tiene dos, sin marcar ninguno por la persona (DR-5 de 010d);
 * con uno, se muestra.
 */
export function CampoMes({ meses, mesEnCurso, valor, alElegir, error }: Propiedades) {
  const [unico, siguiente] = meses;
  if (!unico) return null;
  if (!siguiente) {
    const { titulo, detalle } = textos(unico, mesEnCurso);
    return (
      <div>
        <p className="text-etiqueta font-semibold text-noche">Mes</p>
        <p className="titulo-tarjeta">{titulo}</p>
        <p className="text-sm text-pizarra">{detalle}</p>
      </div>
    );
  }
  return (
    <fieldset className="min-w-0" aria-describedby={error ? 'error-mes' : undefined}>
      <legend className="text-etiqueta font-semibold text-noche">Mes</legend>
      <div className="mt-1 grid gap-2 sm:grid-cols-2">
        {meses.map((mes) => {
          const { titulo, detalle } = textos(mes, mesEnCurso);
          return (
            <label
              key={mes.mes}
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo"
            >
              <input
                type="radio"
                name="mes-de-inscripcion"
                value={mes.mes}
                checked={valor === mes.mes}
                onChange={() => alElegir(mes.mes)}
                className="mt-1 size-5 shrink-0 accent-aqua-profundo"
              />
              <span className="min-w-0">
                <span className="titulo-tarjeta block">{titulo}</span>
                <span className="block text-sm text-pizarra">{detalle}</span>
              </span>
            </label>
          );
        })}
      </div>
      <p className="mt-1 text-sm text-pizarra">
        Puedes elegir {nombreDelMes(siguiente.mes)} hasta el {formatearDiaYMes(siguiente.inscripcionHasta)}.
      </p>
      {error ? (
        <p id="error-mes" role="alert" className="mt-1 text-etiqueta font-medium text-error">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
