import type { MesesInscripcion } from '@aquagestion/contratos';
import { Alerta, Cargando, ESTILO_BOTON } from '../../../componentes/ui';
import { capitalizar, formatearDiaYMes, formatearMes, nombreDelMes } from '../../../lib/fechas';

interface Propiedades {
  meses: MesesInscripcion;
  /** El mes elegido (`AAAA-MM`), o vacío si todavía no eligió. */
  valor: string;
  alElegir: (mes: string) => void;
  error: string | undefined;
  /** La oferta del mes elegido: cargando, o con su error y la forma de pedirla otra vez. */
  oferta: { cargando: boolean; error: string | null; reintentar: () => void };
}

/**
 * Paso «¿Desde cuándo?» (010d, criterio 17): solo aparece cuando la API ofrece dos meses. «Este mes, desde hoy» o «{Mes siguiente} completo,
 * desde el 1», con la fecha límite para elegir el mes siguiente. Las dos opciones se muestran con el mismo peso: la web no sugiere ninguna
 * (DR-5). Las fechas son las que dio la API; nada se calcula con el reloj del navegador.
 */
export function PasoMes({ meses, valor, alElegir, error, oferta }: Propiedades) {
  const [enCurso, siguiente] = meses.meses;
  if (!enCurso || !siguiente) return null;
  const opciones = [
    {
      mes: enCurso.mes,
      titulo: 'Este mes, desde hoy',
      detalle: `${capitalizar(formatearMes(enCurso.mes))}. Empiezas hoy, ${formatearDiaYMes(enCurso.fechaInicio)}, y pagas las clases que quedan del mes.`,
    },
    {
      mes: siguiente.mes,
      titulo: `${capitalizar(nombreDelMes(siguiente.mes))} completo, desde el 1`,
      detalle: `${capitalizar(formatearMes(siguiente.mes))}. Empiezas el ${formatearDiaYMes(siguiente.fechaInicio)} con el mes entero.`,
    },
  ];
  return (
    <div className="space-y-4">
      <fieldset className="min-w-0" aria-describedby={error ? 'error-mes' : undefined}>
        <legend className="text-etiqueta font-semibold text-noche">Elige desde cuándo empiezas</legend>
        <div className="mt-1 space-y-2">
          {opciones.map((opcion) => (
            <label
              key={opcion.mes}
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo"
            >
              <input
                type="radio"
                name="mes-de-inscripcion"
                value={opcion.mes}
                checked={valor === opcion.mes}
                onChange={() => alElegir(opcion.mes)}
                className="mt-1 size-5 shrink-0 accent-aqua-profundo"
              />
              <span className="min-w-0">
                <span className="titulo-tarjeta block">{opcion.titulo}</span>
                <span className="block text-sm text-pizarra">{opcion.detalle}</span>
              </span>
            </label>
          ))}
        </div>
        {error ? (
          <p id="error-mes" role="alert" className="mt-1 text-etiqueta font-medium text-error">
            {error}
          </p>
        ) : null}
      </fieldset>
      <p className="text-sm text-pizarra">
        Puedes elegir {nombreDelMes(siguiente.mes)} hasta el {formatearDiaYMes(siguiente.inscripcionHasta)}.
      </p>
      {oferta.error ? (
        <div className="space-y-2">
          <Alerta>{oferta.error}</Alerta>
          <button type="button" onClick={oferta.reintentar} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : oferta.cargando ? (
        <Cargando texto="Cargando los planes y los cupos de ese mes…" textoVisible />
      ) : null}
    </div>
  );
}
