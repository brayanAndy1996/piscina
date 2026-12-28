import type { RespuestaDatosAnteriores } from '@aquagestion/contratos';
import { useEffect, useId, useRef } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { useDatosAnteriores } from './hooks';
import { TablaDeCambios } from './TablaDeCambios';

export const AVISO_DE_LOS_ANTERIORES = 'Queda registrado que los viste.';

/**
 * Los datos anteriores de una edición de alumno (spec 036, criterios 23, 24 y 30), dentro de su detalle. No se piden hasta pulsar el botón; al cerrar el
 * detalle este componente se desmonta y lo recibido desaparece. De un dato de salud solo se dice que cambió (la API no manda su valor).
 */
export function DatosAnteriores({ id, alPerderAcceso }: { id: string; alPerderAcceso: (error: unknown) => void }) {
  const { estado, pedir } = useDatosAnteriores(id, alPerderAcceso);
  const idTitulo = useId();
  const idAviso = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const visto = estado.paso === 'visto';
  const pidiendo = estado.paso === 'pidiendo';
  const noExiste = estado.paso === 'error' && esErrorDeApi(estado.error, 404);

  // El botón que se pulsó desaparece: el foco del teclado pasa al título de lo que llegó, en vez de perderse.
  useEffect(() => {
    if (visto) titulo.current?.focus();
  }, [visto]);

  return (
    <section aria-labelledby={idTitulo} className="space-y-3 border-t border-separador pt-4">
      <h3
        ref={titulo}
        id={idTitulo}
        tabIndex={-1}
        className="titulo-seccion rounded-control focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
      >
        Datos anteriores
      </h3>
      <p id={idAviso} className="text-sm font-semibold text-atencion">
        {AVISO_DE_LOS_ANTERIORES}
      </p>
      {estado.paso === 'error' ? (
        <Alerta>
          {noExiste
            ? 'No encontramos esta operación.'
            : `No se pudieron cargar los datos anteriores. ${mensajeGeneral(estado.error)}`}
        </Alerta>
      ) : null}
      {estado.paso === 'visto' ? (
        <Valores datos={estado.datos.datos} idTitulo={idTitulo} />
      ) : noExiste ? null : (
        // `aria-disabled` y no `disabled`: el foco del teclado se queda en el botón mientras llegan.
        <button
          type="button"
          aria-disabled={pidiendo}
          aria-describedby={idAviso}
          onClick={pedir}
          className={`${ESTILO_BOTON.secundario} max-sm:w-full aria-disabled:cursor-progress`}
        >
          {pidiendo ? 'Cargando los datos…' : 'Ver datos anteriores'}
        </button>
      )}
    </section>
  );
}

function Valores({ datos, idTitulo }: { datos: RespuestaDatosAnteriores['datos']; idTitulo: string }) {
  const conValores = datos.flatMap((uno) =>
    'reservado' in uno ? [] : [{ dato: uno.dato, antes: uno.antes ?? 'Sin dato', despues: uno.despues ?? 'Sin dato' }],
  );
  const reservados = datos.filter((uno) => 'reservado' in uno);
  return (
    <>
      {conValores.length > 0 ? <TablaDeCambios idTitulo={idTitulo} datos={conValores} /> : null}
      {reservados.length > 0 ? (
        <ul className="space-y-1 text-noche">
          {reservados.map(({ dato }) => (
            <li key={dato}>
              <span className="font-semibold">{dato}:</span> cambió. El valor no se muestra
            </li>
          ))}
        </ul>
      ) : null}
      {datos.length === 0 ? <p className="text-pizarra">No hay datos anteriores que mostrar.</p> : null}
    </>
  );
}
