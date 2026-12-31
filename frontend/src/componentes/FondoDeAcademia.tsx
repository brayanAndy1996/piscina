import type { FondosElegidos } from '@aquagestion/contratos';
import { useState } from 'react';
import { direccionDelFondo } from '../lib/apariencia';

/**
 * La imagen de fondo de una academia en sus páginas públicas (spec 048b, criterios 35 a 38): una capa fija detrás de todo, con un velo del color
 * del fondo liso. Con las dos imágenes el navegador elige (`orientation: portrait`, que incluye la pantalla cuadrada), descarga solo la que
 * muestra y la cambia al girar; con una sola, vale para las dos formas. Es decorativa, no ocupa lugar (nada se mueve cuando llega) y no se
 * imprime. `h-lvh` la deja quieta aunque el celular esconda la barra de direcciones al desplazarse.
 */
export function FondoDeAcademia({ nombreCorto, fondos }: { nombreCorto: string; fondos: FondosElegidos | undefined }) {
  const escritorio = fondos?.escritorio ? direccionDelFondo(nombreCorto, 'escritorio', fondos.escritorio) : undefined;
  const celular = fondos?.celular ? direccionDelFondo(nombreCorto, 'celular', fondos.celular) : undefined;
  if (!escritorio && !celular) return null;
  // Con otra academia u otra versión se monta de nuevo: nunca se ve un momento la imagen anterior.
  return <Capa key={`${escritorio} ${celular}`} escritorio={escritorio} celular={celular} />;
}

function Capa({ escritorio, celular }: { escritorio: string | undefined; celular: string | undefined }) {
  // Si no llega (sin conexión, límite, archivo ilegible) queda el fondo liso, sin ícono de imagen rota. Si al girar la otra sí llega, se ve.
  const [fallo, setFallo] = useState(false);
  return (
    <div
      aria-hidden="true"
      data-fondo-de-academia=""
      className="pointer-events-none fixed top-0 left-0 -z-10 h-lvh w-full overflow-hidden print:hidden"
    >
      <picture>
        {escritorio && celular ? <source media="(orientation: portrait)" srcSet={celular} /> : null}
        <img
          alt=""
          src={escritorio ?? celular}
          onError={() => setFallo(true)}
          onLoad={() => setFallo(false)}
          className={`size-full object-cover object-center ${fallo ? 'invisible' : ''}`}
        />
      </picture>
      <div className="absolute inset-0 bg-fondo/35" />
    </div>
  );
}
