import { type ReactNode, useId } from 'react';
import { retrasoEscalonado } from '../../componentes/ui';

/** Una cifra con su título, como en «Cajas del día». */
export function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-pizarra">{titulo}</dt>
      <dd className="break-words font-semibold tabular-nums text-noche">{children}</dd>
    </div>
  );
}

/** Un bloque de totales con su título: los totales van arriba y las tablas, debajo (criterio 42). */
export function BloqueDeTotales({
  titulo,
  indice,
  nota,
  children,
}: {
  titulo: string;
  indice: number;
  nota?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="tarjeta animate-entrar space-y-3 p-4 sm:p-5"
      style={retrasoEscalonado(indice)}
    >
      <h3 id={id} className="titulo-tarjeta">
        {titulo}
      </h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">{children}</dl>
      {nota ? <p className="text-sm text-pizarra">{nota}</p> : null}
    </section>
  );
}

export const SIN_DATOS = 'Sin datos en el periodo';

/** El aviso de un periodo sin movimientos (criterio 13). */
export function SinDatos() {
  return <p className="tarjeta p-6 text-center text-pizarra">{SIN_DATOS}</p>;
}
