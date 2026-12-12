import { Fragment, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ESTILO_BOTON } from './ui';
import { ChevronDown, Icono } from './iconos';

/** Una opción del menú: un botón que hace algo (casi siempre abrir un diálogo) o un enlace a otra dirección. */
export type OpcionDeMenu =
  | { tipo: 'boton'; clave: string; texto: string; alElegir: () => void }
  | { tipo: 'enlace'; clave: string; texto: string; a: string; estado?: unknown };

interface Propiedades {
  /** El nombre accesible del botón, que repite el texto visible y dice de quién es («Acciones de Lucía Prado»). */
  etiqueta: string;
  /** El texto visible del botón. */
  texto?: string;
  /** Las opciones, en grupos: entre dos grupos con opciones se dibuja un separador. Un grupo vacío no se dibuja. */
  grupos: readonly (readonly OpcionDeMenu[])[];
}

const ESTILO_OPCION =
  'flex min-h-11 w-full items-center rounded-control px-3 py-2 text-left text-cuerpo font-semibold text-noche hover:bg-menu-hover focus-visible:bg-menu-hover focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-aqua-profundo';

/**
 * Un botón de menú (spec 025a, criterio 18; DT-12; el patrón de botón de menú de WAI-ARIA, hecho a mano como el resto de `componentes/`). El
 * botón lleva `aria-haspopup="menu"` y `aria-expanded`; el menú se dibuja solo abierto, así que cerrado no deja ningún enlace en la página.
 * Con el teclado: Enter, Espacio o la flecha abajo lo abren en la primera opción, la flecha arriba en la última; dentro, flechas, Inicio y Fin
 * se mueven (dando la vuelta), Escape cierra y devuelve el foco al botón, Tab cierra y sigue con el elemento que toca. Un clic fuera lo cierra.
 * Al elegir un botón del menú el foco vuelve al botón antes de actuar, para que un diálogo que se abra lo devuelva ahí al cerrarse.
 */
export function MenuDeAcciones({ etiqueta, texto = 'Acciones', grupos }: Propiedades) {
  const [abierto, setAbierto] = useState(false);
  const [entrada, setEntrada] = useState<'primera' | 'ultima'>('primera');
  const idMenu = useId();
  const contenedor = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const conOpciones = grupos.filter((grupo) => grupo.length > 0);

  const opciones = (): HTMLElement[] => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  // Al abrir, el foco pasa a la primera opción (o a la última, con la flecha arriba).
  useEffect(() => {
    if (!abierto) return;
    const lista = opciones();
    (entrada === 'ultima' ? lista[lista.length - 1] : lista[0])?.focus();
  }, [abierto, entrada]);

  // Un clic o un toque fuera del menú lo cierra.
  useEffect(() => {
    if (!abierto) return;
    function alPulsar(evento: PointerEvent) {
      if (evento.target instanceof Node && !contenedor.current?.contains(evento.target)) setAbierto(false);
    }
    document.addEventListener('pointerdown', alPulsar);
    return () => document.removeEventListener('pointerdown', alPulsar);
  }, [abierto]);

  if (conOpciones.length === 0) return null;

  const cerrarYEnfocar = () => {
    boton.current?.focus();
    setAbierto(false);
  };

  const alPulsarEnElBoton = (evento: KeyboardEvent<HTMLButtonElement>) => {
    if (evento.key !== 'ArrowDown' && evento.key !== 'ArrowUp') return;
    evento.preventDefault();
    setEntrada(evento.key === 'ArrowUp' ? 'ultima' : 'primera');
    setAbierto(true);
  };

  const alPulsarEnElMenu = (evento: KeyboardEvent<HTMLDivElement>) => {
    const lista = opciones();
    const actual = lista.findIndex((opcion) => opcion === document.activeElement);
    const mover = (indice: number) => {
      evento.preventDefault();
      lista[(indice + lista.length) % lista.length]?.focus();
    };
    switch (evento.key) {
      case 'ArrowDown':
        return mover(actual + 1);
      case 'ArrowUp':
        return mover(actual < 0 ? lista.length - 1 : actual - 1);
      case 'Home':
        return mover(0);
      case 'End':
        return mover(lista.length - 1);
      case 'Escape':
        evento.preventDefault();
        evento.stopPropagation();
        return cerrarYEnfocar();
      case 'Tab':
        // El foco sale del menú por donde toca: desde el botón, hacia adelante o hacia atrás.
        return cerrarYEnfocar();
      case ' ':
        // Un enlace no se activa con Espacio por sí solo: el menú lo trata como un botón.
        if (document.activeElement instanceof HTMLAnchorElement) {
          evento.preventDefault();
          document.activeElement.click();
        }
        return;
      default:
        return;
    }
  };

  return (
    <div
      ref={contenedor}
      className="relative inline-block"
      onBlur={(evento) => {
        // El foco pasó a otro elemento de la página (no al vacío, que es lo que dejan algunos navegadores al pulsar un botón): el menú se cierra.
        if (evento.relatedTarget instanceof Node && !evento.currentTarget.contains(evento.relatedTarget))
          setAbierto(false);
      }}
    >
      <button
        ref={boton}
        type="button"
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? idMenu : undefined}
        aria-label={etiqueta}
        onClick={() => {
          setEntrada('primera');
          setAbierto((previo) => !previo);
        }}
        onKeyDown={alPulsarEnElBoton}
        className={`${ESTILO_BOTON.secundario} px-4`}
      >
        {texto}
        <Icono
          icono={ChevronDown}
          className={`size-4 transition-transform duration-120 ${abierto ? 'rotate-180' : ''}`}
        />
      </button>
      {abierto ? (
        <div
          ref={menu}
          id={idMenu}
          role="menu"
          aria-label={etiqueta}
          onKeyDown={alPulsarEnElMenu}
          className="absolute right-0 top-full z-30 mt-1.5 flex w-64 max-w-[calc(100vw-2rem)] flex-col rounded-tarjeta border border-borde-suave bg-superficie p-1.5 shadow-elevado"
        >
          {conOpciones.map((grupo, indice) => (
            <Fragment key={grupo[0]?.clave ?? indice}>
              {indice > 0 ? <div role="separator" className="mx-2 my-1 border-t border-separador" /> : null}
              {grupo.map((opcion) =>
                opcion.tipo === 'enlace' ? (
                  <Link
                    key={opcion.clave}
                    role="menuitem"
                    tabIndex={-1}
                    to={opcion.a}
                    {...(opcion.estado !== undefined ? { state: opcion.estado } : {})}
                    onClick={() => setAbierto(false)}
                    className={ESTILO_OPCION}
                  >
                    {opcion.texto}
                  </Link>
                ) : (
                  <button
                    key={opcion.clave}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      cerrarYEnfocar();
                      opcion.alElegir();
                    }}
                    className={ESTILO_OPCION}
                  >
                    {opcion.texto}
                  </button>
                ),
              )}
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}
