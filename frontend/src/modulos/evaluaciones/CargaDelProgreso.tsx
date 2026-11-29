import { useId } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';

interface Propiedades {
  titulo: string;
  /** Lo que se está esperando: «tu progreso», «el progreso». */
  cargando: string;
  error: unknown;
  /** El mensaje de un error que no es un 401. */
  mensaje: (error: unknown) => string;
  /** Vuelve a pedir lo mismo; un 404 no ofrece reintentar, porque no se arregla pidiendo otra vez. */
  reintentar: () => void;
}

const ESTILO_SECCION = 'space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-100 sm:p-6';

/**
 * El marco de una sección de progreso mientras carga o cuando falla (spec 013, criterios 27 a 29): un error del progreso no afecta al resto de la
 * página. Con un 401 no muestra nada (la web ya lleva a pedir la sesión).
 */
export function CargaDelProgreso({ titulo, cargando, error, mensaje, reintentar }: Propiedades) {
  const id = useId();
  const fallo = error !== null && error !== undefined;
  if (fallo && esErrorDeApi(error, 401)) return null;
  return (
    <section aria-labelledby={id} className={ESTILO_SECCION}>
      <h2 id={id} className="text-xl font-semibold text-slate-900">
        {titulo}
      </h2>
      {fallo ? (
        <>
          <Alerta>{mensaje(error)}</Alerta>
          {esErrorDeApi(error, 404) ? null : (
            <button type="button" onClick={reintentar} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          )}
        </>
      ) : (
        <p role="status" className="text-slate-700">
          Cargando {cargando}…
        </p>
      )}
    </section>
  );
}
