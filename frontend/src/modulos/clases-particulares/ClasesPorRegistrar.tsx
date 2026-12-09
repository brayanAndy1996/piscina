import type { ClaseParticular } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useHoyEnLima } from '../caja/hooks';
import { useAlPerderSesion } from '../sesion/hooks';
import { nombreDeLaPersona } from './etiquetas';
import { useClasesPorRegistrar } from './hooks';
import { TarjetaDeClase } from './TarjetaDeClase';
import { momentoDeLaClase } from './ventana';

interface Propiedades {
  alRegistrar: (clase: ClaseParticular) => void;
}

/** Dónde está la clase respecto de ahora, para que quien registra sepa qué se le va a pedir. */
function notaDeLaClase(clase: ClaseParticular): string {
  const momento = momentoDeLaClase(clase);
  if (momento === 'ANTES') return `Todavía no empieza: empieza a las ${clase.horaInicio}.`;
  if (momento === 'DURANTE') return 'En curso ahora: se registra con un clic.';
  return `Ya terminó (${formatearFechaCalendario(clase.fecha)}, ${clase.horaFin}): se registra con la hora de llegada y el motivo.`;
}

/**
 * La pestaña «Por registrar» (016b, criterio 40): las clases pagadas de hoy y de días anteriores cuya asistencia falta. «Registrar asistencia»
 * abre el diálogo; durante la clase basta un clic y después se piden la hora de llegada y el motivo.
 */
export function ClasesPorRegistrar({ alRegistrar }: Propiedades) {
  const consulta = useClasesPorRegistrar();
  useAlPerderSesion(consulta.error);
  const hoy = useHoyEnLima();
  const datos = consulta.data;

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-4xl text-pizarra">
        Aquí están las clases particulares ya pagadas de hoy y de días anteriores cuya asistencia falta registrar.
        Cuando la persona asiste, la clase pasa a realizada.
      </p>
      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.clasesParticulares.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">No hay clases particulares por registrar.</p>
          ) : (
            <ul aria-label="Clases por registrar" className="flex flex-col gap-3">
              {datos.clasesParticulares.map((clase, indice) => (
                <li key={clase.id} className="animate-entrar" style={retrasoEscalonado(indice)}>
                  <TarjetaDeClase
                    clase={clase}
                    hoy={hoy}
                    nota={notaDeLaClase(clase)}
                    acciones={
                      <button
                        type="button"
                        onClick={() => alRegistrar(clase)}
                        aria-label={`Registrar la asistencia de la clase de ${nombreDeLaPersona(clase)} del ${formatearFechaCalendario(clase.fecha)} a las ${clase.horaInicio}`}
                        className={ESTILO_BOTON.primario}
                      >
                        Registrar la asistencia
                      </button>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
          {datos.hayMas ? <p className="text-sm text-pizarra">Se muestran las primeras 200 clases.</p> : null}
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>No se pudieron cargar las clases. {mensajeGeneral(consulta.error)}</Alerta>
          )}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando clases…" />
      )}
    </div>
  );
}
