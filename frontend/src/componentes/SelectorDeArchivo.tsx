import type { ComponentProps } from 'react';
import { Camera, Icono, ImageUp } from './iconos';

/**
 * Selector de archivo con la apariencia de la guía (spec 021e, criterio 161; DT-72). Un `input type="file"` nativo, transparente y del mismo
 * tamaño, cubre un botón falso con el aspecto de `ESTILO_BOTON.secundario`: el texto es siempre el de este componente y no el del navegador
 * («Choose file» en un equipo en inglés). El input conserva el `id`, la etiqueta, `accept`, `multiple`, `capture`, `aria-*` y el `onChange`
 * de quien lo usa. El botón falso es decorativo (`aria-hidden`, sin rol ni foco): el anillo de foco, el hover, el desactivado y el borde de
 * error se dibujan en él según el estado del input (`peer-*`), por eso va después del input en el DOM.
 */

interface PropiedadesSelectorDeArchivo extends Omit<ComponentProps<'input'>, 'className' | 'type' | 'children'> {
  /** Lo que dice el botón falso («Elegir imagen», «Elegir fotos», «Abrir la cámara»). */
  texto: string;
  icono: 'imagen' | 'camara';
}

export function SelectorDeArchivo({ texto, icono, ...entrada }: PropiedadesSelectorDeArchivo) {
  return (
    <div className="relative mt-1.5 inline-grid w-full sm:w-auto">
      <input
        type="file"
        className="peer absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        {...entrada}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none inline-flex min-h-[46px] items-center justify-center gap-2 rounded-control border border-transparent bg-fondo px-5.5 text-cuerpo font-semibold text-noche shadow-relieve transition duration-120 peer-hover:bg-menu-hover peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-aqua-profundo peer-active:scale-[.97] peer-active:shadow-presionado peer-disabled:bg-desactivado peer-disabled:text-texto-desactivado peer-disabled:shadow-none peer-aria-invalid:border-[1.5px] peer-aria-invalid:border-error"
      >
        <Icono icono={icono === 'camara' ? Camera : ImageUp} className="size-5 shrink-0" />
        {texto}
      </span>
    </div>
  );
}
