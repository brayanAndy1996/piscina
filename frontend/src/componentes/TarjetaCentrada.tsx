import type { ReactNode } from 'react';
import { Distintivo } from './Distintivo';

/**
 * La tarjeta centrada de las pantallas sueltas (spec 021d, criterio 122; DT-57): `/`, la página no encontrada y los dos ingresos. Dibuja el
 * único `main` de la página, con una `section` que entra con `entrar`, el distintivo grande arriba y los hijos debajo. Cada página pone su
 * `h1` y el resto. Con `nombreCorto` (solo el ingreso de una academia con datos, spec 022a, criterio 26) el distintivo es su logo.
 */
export function TarjetaCentrada({
  children,
  ancho = 'sm',
  nombreCorto,
}: {
  children: ReactNode;
  ancho?: 'sm' | 'md';
  nombreCorto?: string;
}) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-8">
      <section className={`seccion w-full ${ancho === 'md' ? 'max-w-md' : 'max-w-sm'} animate-entrar p-6 sm:p-8`}>
        <div className="mb-4 flex justify-center">
          <Distintivo tamano="grande" {...(nombreCorto ? { nombreCorto } : {})} />
        </div>
        {children}
      </section>
    </main>
  );
}
