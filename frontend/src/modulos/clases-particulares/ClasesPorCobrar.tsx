import type { ClaseParticular } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useHoyEnLima } from '../caja/hooks';
import { useAlPerderSesion } from '../sesion/hooks';
import { estaEnVerificacion, nombreDeLaPersona } from './etiquetas';
import { useClasesPorCobrar } from './hooks';
import { TarjetaDeClase } from './TarjetaDeClase';

interface Propiedades {
  alCobrar: (clase: ClaseParticular) => void;
}

/**
 * La pestaña «Por cobrar» (HU-24, criterio 17 de 016): las clases autorizadas, de cualquier fecha. Una con un comprobante en verificación
 * dice «Pago en verificación» y no se cobra; una con el último pago rechazado muestra su motivo y se cobra otra vez. La única pestaña de la
 * secretaria.
 */
export function ClasesPorCobrar({ alCobrar }: Propiedades) {
  const consulta = useClasesPorCobrar();
  useAlPerderSesion(consulta.error);
  const hoy = useHoyEnLima();
  const datos = consulta.data;

  return (
    <div className="space-y-4">
      <p className="text-slate-700">
        Aquí están las clases que el administrador autorizó y todavía no se pagan. Cobra en efectivo o con el
        comprobante de Yape o transferencia; el total es el precio autorizado.
      </p>
      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.clasesParticulares.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-center text-slate-700 ring-1 ring-sky-100">
              No hay clases particulares por cobrar.
            </p>
          ) : (
            <ul aria-label="Clases por cobrar" className="space-y-3">
              {datos.clasesParticulares.map((clase) => (
                <li key={clase.id}>
                  <TarjetaDeClase
                    clase={clase}
                    hoy={hoy}
                    acciones={
                      estaEnVerificacion(clase) ? (
                        <Link to="/panel/pagos" className={ESTILO_BOTON.secundario}>
                          Ver el pago en verificación
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => alCobrar(clase)}
                          aria-label={`Cobrar la clase de ${nombreDeLaPersona(clase)} del ${formatearFechaCalendario(clase.fecha)} a las ${clase.horaInicio}`}
                          className={ESTILO_BOTON.primario}
                        >
                          Cobrar
                        </button>
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )}
          {datos.hayMas ? <p className="text-sm text-slate-700">Se muestran las primeras 200 clases.</p> : null}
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
        <p role="status" className="text-slate-700">
          Cargando clases…
        </p>
      )}
    </div>
  );
}
