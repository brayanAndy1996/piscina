import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ESTILO_BOTON } from '../../componentes/ui';
import { ImagenQr } from './ImagenQr';

/**
 * «Mostrar QR de Yape» en los diálogos de cobro (lote 037b, criterio 6.10): abre la imagen a pantalla completa para girar la pantalla hacia
 * quien paga. Sin imagen (`url` en `null`) no hay nada.
 */
export function BotonQrDeRecepcion({ url }: { url: string | null }) {
  const [abierto, setAbierto] = useState(false);
  if (!url) return null;
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}>
        Mostrar QR de Yape
      </button>
      {abierto ? <PantallaQr url={url} alCerrar={() => setAbierto(false)} /> : null}
    </>
  );
}

/**
 * Se abre sobre un diálogo (`Modal`), que escucha el teclado en `document`: aquí se escucha antes, en `window` y en la fase de captura, para
 * que Escape cierre solo esta pantalla y el foco no salga de ella. Va en un portal para no quedar recortada por el panel del diálogo.
 */
function PantallaQr({ url, alCerrar }: { url: string; alCerrar: () => void }) {
  const idTitulo = useId();
  const boton = useRef<HTMLButtonElement>(null);
  const cerrar = useRef(alCerrar);
  useEffect(() => {
    cerrar.current = alCerrar;
  });
  useEffect(() => {
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    boton.current?.focus();
    function alPulsarTecla(evento: KeyboardEvent) {
      if (evento.key !== 'Escape' && evento.key !== 'Tab') return;
      evento.preventDefault();
      evento.stopPropagation();
      if (evento.key === 'Escape') cerrar.current();
      else boton.current?.focus();
    }
    window.addEventListener('keydown', alPulsarTecla, true);
    return () => {
      window.removeEventListener('keydown', alPulsarTecla, true);
      anterior?.focus();
    };
  }, []);

  return createPortal(
    // Los eventos de un portal suben por el árbol de React: no deben llegar al diálogo de abajo.
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitulo}
      onMouseDown={(evento) => evento.stopPropagation()}
      onPointerDown={(evento) => evento.stopPropagation()}
      onFocus={(evento) => evento.stopPropagation()}
      className="fixed inset-0 z-70 flex animate-fundido flex-col items-center gap-3 bg-superficie p-4"
    >
      <h2 id={idTitulo} className="titulo-seccion">
        QR de Yape
      </h2>
      <div className="min-h-0 w-full flex-1">
        <ImagenQr src={url} alt="Código QR de Yape de la academia" className="size-full" />
      </div>
      <button ref={boton} type="button" onClick={alCerrar} className={`${ESTILO_BOTON.primario} w-full sm:w-auto`}>
        Cerrar el QR
      </button>
    </div>,
    document.body,
  );
}
