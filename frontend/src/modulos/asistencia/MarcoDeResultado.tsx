import type { ReactNode } from 'react';
import { IconoResultado } from '../../componentes/ui';

/** Los colores con los tokens de estado (criterio 104): fondo suave, borde y banda del color del estado; el texto del cuerpo, en azul noche. */
const ESTILO_COLOR = {
  verde: { marco: 'border-exito bg-exito-fondo', banda: 'bg-exito' },
  rojo: { marco: 'border-error bg-error-fondo', banda: 'bg-error' },
  amarillo: { marco: 'border-atencion bg-atencion-fondo', banda: 'bg-atencion' },
} as const;

export type ColorDeResultado = keyof typeof ESTILO_COLOR;

/**
 * El marco de un resultado del escáner (HU-14), el mismo para alumnos y entrenadores: verde, rojo o amarillo, con su título escrito para que el
 * color no vaya solo. El contenido va debajo de la banda.
 */
export function MarcoDeResultado({
  color,
  titulo,
  claveDelIcono,
  children,
}: {
  color: ColorDeResultado;
  titulo: string;
  claveDelIcono: number;
  children: ReactNode;
}) {
  const estilo = ESTILO_COLOR[color];
  return (
    <article
      aria-label={`Resultado: ${titulo}`}
      data-color={color}
      className={`overflow-hidden rounded-tarjeta border-2 text-noche shadow-tarjeta ${estilo.marco}`}
    >
      <div className={`flex items-center gap-3 px-4 py-3 text-sobre-aqua ${estilo.banda}`}>
        {/* Decorativo y fuera del `h2`: no cambia el nombre del resultado. Éxito con el check; error con el aspa y la sacudida, en rojo y en amarillo (DT-45). */}
        <IconoResultado key={claveDelIcono} tipo={color === 'verde' ? 'exito' : 'error'} className="size-11 shrink-0" />
        <h2 className="text-xl font-bold sm:text-2xl">{titulo}</h2>
      </div>
      {children}
    </article>
  );
}
