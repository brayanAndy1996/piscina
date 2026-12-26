import { periodoDeMeses } from '@aquagestion/contratos';
import { Aviso } from '../../../componentes/ui';
import { CampoCantidadDeMeses } from '../../../componentes/CampoCantidadDeMeses';
import { formatearSoles } from '../../../lib/dinero';
import { capitalizar, formatearDiaYMes, formatearMes, formatearPeriodo, nombreDelMes } from '../../../lib/fechas';
import { mesesSeguidos } from '../../../lib/meses';

interface Propiedades {
  /** Todos los meses del plan (`AAAA-MM`, en orden), tal como los dice la API. */
  meses: readonly string[];
  /** Los que se pueden elegir aquí: sin el mes en curso cuando ya solo se elige en recepción. */
  posibles: readonly string[];
  /** El mes en curso (`AAAA-MM`) y la fecha de hoy (`AAAA-MM-DD`), de la API. */
  mesEnCurso: string;
  hoy: string;
  /** El mes elegido, o `null` si hay varios y todavía no eligió. */
  valor: string | null;
  cantidad: number;
  alElegirMes: (mes: string) => void;
  alElegirCantidad: (meses: number) => void;
  /** «Diciembre ya no se puede elegir en línea…» o `null` si el mes en curso sí se puede (o el plan no lo tiene). */
  mensajeDelMesCerrado: string | null;
  /** Con sesión de recepción y el día 15 pasado: el mes en curso se cobra completo. */
  avisoDeRecepcion: boolean;
  /** El monto de la cotización de lo elegido, cuando ya está todo; mientras no, `null`. */
  total: string | null;
  error: string | undefined;
  errorDeMeses: string | undefined;
}

/** «Diciembre, desde hoy» o «Enero completo», con el año, y desde cuándo se empieza. Las fechas son las que dio la API. */
function tituloDeMes(mes: string, mesEnCurso: string): string {
  const nombre = capitalizar(nombreDelMes(mes));
  return mes === mesEnCurso ? `${nombre}, desde hoy` : `${nombre} completo`;
}

function detalleDeMes(mes: string, mesEnCurso: string, hoy: string): string {
  return mes === mesEnCurso
    ? `${capitalizar(formatearMes(mes))}. Empiezas hoy, ${formatearDiaYMes(hoy)}, y pagas el mes completo.`
    : `${capitalizar(formatearMes(mes))}. Empiezas el ${formatearDiaYMes(`${mes}-01`)} con el mes entero.`;
}

const ESTILO_MES =
  'flex min-h-11 items-center gap-2 rounded-control border border-borde-suave bg-superficie px-2 py-2 text-sm has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo';

/**
 * «¿Desde qué mes?» y «¿Cuántos meses?» dentro del paso del plan (039, criterios 49 y 50): los meses que permite el plan, sin marcar ninguno por
 * la persona si hay varios (con uno solo, se muestra), y el total de lo elegido. Desde el día 15, sin sesión de recepción, el mes en curso sale
 * desactivado con su mensaje.
 */
export function CampoMes({
  meses,
  posibles,
  mesEnCurso,
  hoy,
  valor,
  cantidad,
  alElegirMes,
  alElegirCantidad,
  mensajeDelMesCerrado,
  avisoDeRecepcion,
  total,
  error,
  errorDeMeses,
}: Propiedades) {
  const unico = posibles.length === 1 && meses.length === 1 ? posibles[0] : undefined;
  const maximo = valor === null ? 0 : mesesSeguidos(posibles, valor);
  return (
    <div className="space-y-3">
      {unico !== undefined ? (
        <div>
          <p className="text-etiqueta font-semibold text-noche">¿Desde qué mes?</p>
          <p className="titulo-tarjeta">{tituloDeMes(unico, mesEnCurso)}</p>
          <p className="text-sm text-pizarra">{detalleDeMes(unico, mesEnCurso, hoy)}</p>
        </div>
      ) : (
        <fieldset
          className="min-w-0"
          aria-describedby={error ? 'error-mes' : mensajeDelMesCerrado ? 'mes-cerrado' : undefined}
        >
          <legend className="text-etiqueta font-semibold text-noche">¿Desde qué mes?</legend>
          <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {meses.map((mes) => {
              const desactivado = !posibles.includes(mes);
              return (
                <label
                  key={mes}
                  className={`${ESTILO_MES} ${desactivado ? 'cursor-not-allowed bg-hundido text-pizarra' : 'cursor-pointer text-noche'}`}
                >
                  <input
                    type="radio"
                    name="mes-de-inscripcion"
                    value={mes}
                    disabled={desactivado}
                    checked={valor === mes}
                    onChange={() => alElegirMes(mes)}
                    className="size-5 shrink-0 accent-aqua-profundo"
                  />
                  <span className="min-w-0">
                    <span className="block break-words font-medium">{tituloDeMes(mes, mesEnCurso)}</span>
                    <span className="block text-xs tabular-nums text-pizarra">{mes.slice(0, 4)}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {valor !== null ? <p className="mt-1 text-sm text-pizarra">{detalleDeMes(valor, mesEnCurso, hoy)}</p> : null}
          {error ? (
            <p id="error-mes" role="alert" className="mt-1 text-etiqueta font-medium text-error">
              {error}
            </p>
          ) : null}
        </fieldset>
      )}

      {mensajeDelMesCerrado ? (
        <div id="mes-cerrado">
          <Aviso>{mensajeDelMesCerrado}</Aviso>
        </div>
      ) : null}
      {avisoDeRecepcion ? <p className="text-sm font-medium text-noche">Precio completo del mes</p> : null}

      {valor !== null && maximo > 0 ? (
        <>
          <CampoCantidadDeMeses maximo={maximo} valor={cantidad} alElegir={alElegirCantidad} error={errorDeMeses} />
          <p className="titulo-tarjeta tabular-nums" role="status">
            {cantidad === 1 ? '1 mes' : `${cantidad} meses`} · {formatearPeriodo(periodoDeMeses(valor, cantidad))}
            {total !== null ? ` · ${formatearSoles(total)}` : ''}
          </p>
          {total === null ? <p className="text-sm text-pizarra">El total sale al elegir tus días y tu hora.</p> : null}
        </>
      ) : null}
    </div>
  );
}
