import type { FondosElegidos } from '@aquagestion/contratos';
import type { ReactNode } from 'react';
import simboloMybraTech from '../assets/mybratech-simbolo.png';
import { hayFondos } from '../lib/apariencia';
import { CuadroDeLogo } from './Distintivo';
import { FondoDeAcademia } from './FondoDeAcademia';
import { FranjaDeAcademia } from './FranjaDeAcademia';
import { PieMybraTech } from './PieMybraTech';

/**
 * La tarjeta centrada de las pantallas sueltas (spec 021d, criterio 122; DT-57): `/`, la página no encontrada y los dos ingresos. Dibuja el
 * único `main` de la página, con una `section` que entra con `entrar`, el distintivo grande arriba y los hijos debajo. Cada página pone su
 * `h1` y el resto. El distintivo es el símbolo de Mybra Tech (046, criterios 5.1 y 5.3); con `logo` (solo el ingreso de una academia con
 * logo, spec 022a, criterio 26) es el de la academia, y «Mybra Tech» va al pie de la página (046, criterio 5.2). Con `franja` (solo el ingreso de una
 * academia que existe, spec 048a, criterio 14) va arriba la franja con su color. Con `fondo` (también solo ese ingreso, spec 048b) va detrás
 * la imagen de la academia, y el pie lleva una base opaca para que nada se lea sobre la imagen (criterio 36).
 */
export function TarjetaCentrada({
  children,
  ancho = 'sm',
  logo = null,
  franja = false,
  fondo,
}: {
  children: ReactNode;
  ancho?: 'sm' | 'md';
  logo?: string | null;
  franja?: boolean;
  fondo?: { nombreCorto: string; fondos: FondosElegidos | undefined };
}) {
  const conFondo = hayFondos(fondo?.fondos);
  return (
    <div className="flex min-h-dvh flex-col">
      {fondo && conFondo ? <FondoDeAcademia nombreCorto={fondo.nombreCorto} fondos={fondo.fondos} /> : null}
      {franja ? <FranjaDeAcademia /> : null}
      <main className="grid flex-1 place-items-center px-4 py-8">
        <section className={`seccion w-full ${ancho === 'md' ? 'max-w-md' : 'max-w-sm'} animate-entrar p-6 sm:p-8`}>
          <div className="mb-4 flex justify-center">
            <CuadroDeLogo src={logo ?? simboloMybraTech} tamano="grande" />
          </div>
          {children}
        </section>
      </main>
      {logo ? (
        <PieMybraTech className={conFondo ? 'mx-auto mb-4 rounded-control bg-fondo px-4 py-1' : 'px-4 pb-6'} />
      ) : null}
    </div>
  );
}
