import type { ClaseParticular } from '@aquagestion/contratos';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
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
    <div className="flex flex-col gap-4">
      <p className="max-w-4xl text-pizarra">
        Aquí están las clases que el administrador autorizó y todavía no se pagan. Cobra en efectivo o con el
        comprobante de Yape o transferencia; el total es el precio autorizado.
      </p>
      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la lista. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.clasesParticulares.length === 0 ? (
            <p className="tarjeta p-6 text-center text-pizarra">No hay clases particulares por cobrar.</p>
          ) : (
            <ul aria-label="Clases por cobrar" className="flex flex-col gap-3">
              {datos.clasesParticulares.map((clase, indice) => (
                <li key={clase.id} className="animate-entrar" style={retrasoEscalonado(indice)}>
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
