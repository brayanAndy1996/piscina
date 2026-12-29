import type { Multimedia } from '@aquagestion/contratos';
import { useEffect, useRef, useState } from 'react';
import { ESTILO_BOTON } from '../../componentes/ui';
import { entregarArchivo } from '../caja/descarga';
import { armarZipDeFotos, NOMBRE_DEL_ZIP } from './descarga';
import { mensajeDeDescargaDeTodas, textoDeFotosOmitidas } from './mensajes';
import { useDescargaDeFotos } from './useDescargaDeFotos';

/** «Descargar todas» de «Mis fotos» (lote 037, criterios 8.2 y 8.3): un ZIP con las fotos de la lista ya cargada, con avance y «Cancelar». */
export function DescargarTodas({ fotos }: { fotos: readonly Multimedia[] }) {
  const { pendiente, mensaje, cerrandoLaSesion, descargar, cancelar } = useDescargaDeFotos(mensajeDeDescargaDeTodas);
  const [avance, setAvance] = useState({ terminadas: 0, total: 0 });
  const botonDescargar = useRef<HTMLButtonElement>(null);
  const botonCancelar = useRef<HTMLButtonElement>(null);
  const estabaPendiente = useRef(pendiente);

  // Al empezar, «Descargar todas» se desactiva y, al terminar o cancelar, «Cancelar» desaparece: el foco no debe caer al `body`. Si la persona
  // ya está en otra parte de la página, no se le quita.
  useEffect(() => {
    if (estabaPendiente.current === pendiente) return;
    estabaPendiente.current = pendiente;
    const conFoco = document.activeElement;
    if (conFoco && conFoco !== document.body && conFoco !== botonDescargar.current) return;
    (pendiente ? botonCancelar : botonDescargar).current?.focus();
  }, [pendiente]);

  const empezar = () => {
    // La lista de este momento: si cambia mientras tanto, la descarga sigue con la que se pidió.
    const lista = [...fotos];
    setAvance({ terminadas: 0, total: lista.length });
    void descargar(async ({ senal, sigue }) => {
      const { zip, omitidas } = await armarZipDeFotos(lista, senal, (terminadas) =>
        setAvance({ terminadas, total: lista.length }),
      );
      if (zip && sigue()) entregarArchivo(zip, NOMBRE_DEL_ZIP);
      return omitidas > 0 ? textoDeFotosOmitidas(omitidas) : null;
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-3">
        <button
          ref={botonDescargar}
          type="button"
          onClick={empezar}
          disabled={pendiente || cerrandoLaSesion}
          className={`${ESTILO_BOTON.secundario} max-sm:w-full`}
        >
          Descargar todas ({fotos.length})
        </button>
        {pendiente ? (
          <button
            ref={botonCancelar}
            type="button"
            onClick={cancelar}
            className={`${ESTILO_BOTON.secundario} max-sm:w-full`}
          >
            Cancelar
          </button>
        ) : null}
      </div>
      <p role="status" className="text-sm text-noche">
        {pendiente ? `Preparando ${Math.min(avance.terminadas + 1, avance.total)} de ${avance.total}…` : mensaje}
      </p>
    </div>
  );
}
