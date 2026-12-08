import type { ReactNode } from 'react';

/** Una tarjeta centrada con un título y un texto, para los avisos que ocupan toda la página. */
export function MensajeDePagina({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <section className="seccion w-full max-w-md animate-entrar p-6 text-center sm:p-8">
        <h1 className="text-2xl font-bold text-noche">{titulo}</h1>
        <div className="mt-2 text-pizarra">{children}</div>
      </section>
    </main>
  );
}
