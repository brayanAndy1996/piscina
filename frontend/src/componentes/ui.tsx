import { type ComponentProps, type ReactNode, useEffect, useId, useRef } from 'react';
import { desplazamientoParaVerEntero, useFocoDeTeclado } from '../lib/foco-a-la-vista';
import { PuntoLatido } from './animacion';

/**
 * Piezas visuales compartidas, con la guía de estilo de la 021 (tokens de `estilos.css`) y objetivos táctiles de al menos 44 px.
 * Este archivo sigue siendo el punto de importación (DT-15): los componentes nuevos de `componentes/` se reexportan al final.
 */

const BASE_BOTON =
  'inline-flex min-h-[46px] items-center justify-center gap-2 rounded-control text-cuerpo font-semibold transition duration-120 active:scale-[.97] active:shadow-presionado focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo disabled:cursor-not-allowed disabled:bg-desactivado disabled:text-texto-desactivado disabled:shadow-none';

export const ESTILO_BOTON = {
  primario: `${BASE_BOTON} border border-transparent bg-aqua-profundo px-5.5 text-sobre-aqua shadow-primario hover:bg-aqua-oscuro`,
  secundario: `${BASE_BOTON} border border-transparent bg-fondo px-5.5 text-noche shadow-relieve hover:bg-menu-hover`,
  // Cada variante pone su borde: `BASE_BOTON` no lo fija, así dos utilidades del mismo grupo no compiten y el resultado no depende del orden de la hoja (DT-73).
  peligro: `${BASE_BOTON} border-[1.5px] border-error bg-superficie px-5.5 text-error hover:bg-error-fondo disabled:border-transparent`,
  /** 46 × 46 px con solo un ícono: el botón necesita un nombre accesible (`aria-label`). */
  icono: `${BASE_BOTON} min-w-[46px] border border-transparent bg-fondo p-0 text-aqua-profundo shadow-relieve hover:bg-menu-hover`,
} as const;

/** Un enlace suelto de «volver» o «ir a…» que no es un botón: al menos 44 px de alto, subrayado y en aqua profundo (criterio 79 de 021b). */
export const ESTILO_ENLACE =
  'inline-flex min-h-11 items-center gap-1.5 self-start rounded-control font-semibold text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo';

/**
 * Control segmentado (spec 021b, criterios 70 y 75): un grupo de botones con `aria-pressed` sobre un fondo hundido. `ESTILO_SEGMENTADO` va en
 * el contenedor (`role="group"`), que se desplaza por dentro en el celular y no ensancha la página; `estiloSegmento(activo)`, en cada botón.
 */
export const ESTILO_SEGMENTADO = 'hundido flex max-w-full gap-1.5 self-start overflow-x-auto p-2';

/** `compacto` achica la letra a 13 px y el relleno, para segmentos con textos largos en una grilla estrecha (los días de la grilla de clases en el celular). */
export function estiloSegmento(activo: boolean, compacto = false): string {
  return `inline-flex min-h-11 shrink-0 items-center justify-center rounded-control ${compacto ? 'px-1 text-[13px]' : 'px-4 text-cuerpo'} font-semibold transition duration-120 active:scale-[.97] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo disabled:cursor-not-allowed disabled:text-texto-desactivado ${
    activo ? 'bg-aqua-profundo text-sobre-aqua shadow-primario' : 'text-noche hover:bg-menu-hover'
  }`;
}

export function Alerta({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-control border border-error/30 bg-error-fondo px-3 py-2 text-sm text-error">
      {children}
    </p>
  );
}

/** Un aviso que no es un error (un monto que cambió, textos que se actualizaron): se anuncia sin interrumpir. */
export function Aviso({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="rounded-control border border-atencion/30 bg-atencion-fondo px-3 py-2 text-sm text-atencion"
    >
      {children}
    </div>
  );
}

interface PropiedadesCampo extends Omit<ComponentProps<'input'>, 'className'> {
  etiqueta: string;
  error?: string | undefined;
  ayuda?: string;
}

/** Etiqueta, entrada y mensaje de error enlazados para los lectores de pantalla. */
export function CampoTexto({ etiqueta, error, ayuda, ...entrada }: PropiedadesCampo) {
  const id = useId();
  const idError = `${id}-error`;
  const idAyuda = `${id}-ayuda`;
  const descripcion = [error ? idError : null, ayuda ? idAyuda : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-etiqueta font-semibold text-noche">
        {etiqueta}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={descripcion}
        className="mt-1.5 block min-h-[46px] w-full rounded-control border border-borde-campo bg-campo px-3.5 text-base font-medium text-noche shadow-campo sm:text-cuerpo focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo aria-invalid:border-[1.5px] aria-invalid:border-error aria-invalid:bg-error-campo"
        {...entrada}
      />
      {ayuda ? (
        <p id={idAyuda} className="mt-1 text-etiqueta text-pizarra">
          {ayuda}
        </p>
      ) : null}
      {error ? (
        <p id={idError} role="alert" className="mt-1 text-etiqueta font-medium text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface PropiedadesAreaTexto extends Omit<ComponentProps<'textarea'>, 'className'> {
  etiqueta: string;
  error?: string | undefined;
  ayuda?: string;
}

/** Texto de varias líneas con etiqueta y mensaje de error enlazados, con el mismo aspecto que `CampoTexto`. */
export function CampoAreaTexto({ etiqueta, error, ayuda, ...entrada }: PropiedadesAreaTexto) {
  const id = useId();
  const idError = `${id}-error`;
  const idAyuda = `${id}-ayuda`;
  const descripcion = [error ? idError : null, ayuda ? idAyuda : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-etiqueta font-semibold text-noche">
        {etiqueta}
      </label>
      <textarea
        id={id}
        rows={3}
        aria-invalid={error ? true : undefined}
        aria-describedby={descripcion}
        className="mt-1.5 block w-full rounded-control border border-borde-campo bg-campo px-3.5 py-3 text-base font-medium text-noche shadow-campo sm:text-cuerpo focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo aria-invalid:border-[1.5px] aria-invalid:border-error aria-invalid:bg-error-campo"
        {...entrada}
      />
      {ayuda ? (
        <p id={idAyuda} className="mt-1 text-etiqueta text-pizarra">
          {ayuda}
        </p>
      ) : null}
      {error ? (
        <p id={idError} role="alert" className="mt-1 text-etiqueta font-medium text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface PropiedadesSelect extends Omit<ComponentProps<'select'>, 'className'> {
  etiqueta: string;
  error?: string | undefined;
  children: ReactNode;
}

/** Lista desplegable con etiqueta y mensaje de error enlazados, con el mismo aspecto que `CampoTexto`. */
export function CampoSelect({ etiqueta, error, children, ...seleccion }: PropiedadesSelect) {
  const id = useId();
  const idError = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block text-etiqueta font-semibold text-noche">
        {etiqueta}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? idError : undefined}
        className="mt-1.5 block min-h-[46px] w-full rounded-control border border-borde-campo bg-campo px-3.5 text-base font-medium text-noche shadow-campo sm:text-cuerpo focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo aria-invalid:border-[1.5px] aria-invalid:border-error aria-invalid:bg-error-campo"
        {...seleccion}
      >
        {children}
      </select>
      {error ? (
        <p id={idError} role="alert" className="mt-1 text-etiqueta font-medium text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface PropiedadesCasilla extends Omit<ComponentProps<'input'>, 'className' | 'type'> {
  etiqueta: string;
  ayuda?: string;
  error?: string | undefined;
}

/** Una casilla de verificación con su etiqueta, con el área táctil de al menos 44 px de alto. */
export function CampoCasilla({ etiqueta, ayuda, error, ...entrada }: PropiedadesCasilla) {
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  const idError = `${id}-error`;
  const descripcion = [error ? idError : null, ayuda ? idAyuda : null].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label
        htmlFor={id}
        className="flex min-h-11 cursor-pointer items-center gap-3 text-cuerpo font-medium text-noche"
      >
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={descripcion}
          className="size-5 shrink-0 accent-aqua-profundo"
          {...entrada}
        />
        <span className="min-w-0 break-words">{etiqueta}</span>
      </label>
      {ayuda ? (
        <p id={idAyuda} className="text-etiqueta text-pizarra">
          {ayuda}
        </p>
      ) : null}
      {error ? (
        <p id={idError} role="alert" className="text-etiqueta font-medium text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface PropiedadesGrupoCasillas<T extends string | number> {
  leyenda: string;
  ayuda?: string;
  error?: string | undefined;
  opciones: readonly { valor: T; etiqueta: string }[];
  seleccionados: readonly T[];
  alCambiar: (nuevos: T[]) => void;
}

/** Varias casillas de un mismo campo (días, franjas, niveles), con "Marcar todo" y "Quitar todo". Se desactiva con su `fieldset` padre. */
export function GrupoCasillas<T extends string | number>({
  leyenda,
  ayuda,
  error,
  opciones,
  seleccionados,
  alCambiar,
}: PropiedadesGrupoCasillas<T>) {
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  const idError = `${id}-error`;
  const descripcion = [error ? idError : null, ayuda ? idAyuda : null].filter(Boolean).join(' ') || undefined;
  const alternar = (valor: T) => {
    const nuevos = seleccionados.includes(valor) ? seleccionados.filter((v) => v !== valor) : [...seleccionados, valor];
    // En el orden de las opciones, no en el de los clics.
    alCambiar(opciones.map((o) => o.valor).filter((v) => nuevos.includes(v)));
  };
  const todas = seleccionados.length === opciones.length;
  return (
    <fieldset aria-describedby={descripcion} className="min-w-0">
      <legend className="text-etiqueta font-semibold text-noche">{leyenda}</legend>
      {ayuda ? (
        <p id={idAyuda} className="text-etiqueta text-pizarra">
          {ayuda}
        </p>
      ) : null}
      <div className="mt-1 grid grid-cols-1 gap-x-4 min-[420px]:grid-cols-2 sm:grid-cols-3">
        {opciones.map((opcion) => (
          <label
            key={opcion.valor}
            className="flex min-h-11 cursor-pointer items-center gap-3 text-cuerpo font-medium text-noche"
          >
            <input
              type="checkbox"
              checked={seleccionados.includes(opcion.valor)}
              onChange={() => alternar(opcion.valor)}
              className="size-5 shrink-0 accent-aqua-profundo"
            />
            <span>{opcion.etiqueta}</span>
          </label>
        ))}
      </div>
      <button
        type="button"
        onClick={() => alCambiar(todas ? [] : opciones.map((o) => o.valor))}
        aria-label={`${todas ? 'Quitar todo' : 'Marcar todo'} en ${leyenda}`}
        className="mt-1 min-h-11 rounded-control px-2 text-etiqueta font-semibold text-aqua-profundo underline hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo disabled:cursor-not-allowed disabled:text-texto-desactivado"
      >
        {todas ? 'Quitar todo' : 'Marcar todo'}
      </button>
      {error ? (
        <p id={idError} role="alert" className="text-etiqueta font-medium text-error">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

const COLOR_INSIGNIA = {
  verde: 'bg-exito-fondo text-exito',
  ambar: 'bg-atencion-fondo text-atencion',
  gris: 'bg-hundido text-pizarra',
  azul: 'bg-informacion-fondo text-informacion',
  rojo: 'bg-error-fondo text-error-insignia',
  aqua: 'bg-estado-aqua-fondo text-estado-aqua',
} as const;

/**
 * Etiqueta pequeña de estado ("Activo", "Bloqueado"…). El texto lleva el significado; el color solo lo refuerza. Con `latido` suma un
 * punto aqua que late, para lo que espera atención.
 */
export function Insignia({
  color,
  latido = false,
  children,
}: {
  color: keyof typeof COLOR_INSIGNIA;
  latido?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-etiqueta font-semibold ${COLOR_INSIGNIA[color]}`}
    >
      {latido ? <PuntoLatido className="size-2.5" /> : null}
      {children}
    </span>
  );
}

const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])';

interface PropiedadesModal {
  titulo: string;
  alCerrar: () => void;
  /** `amplio` para formularios con varios grupos de opciones. */
  ancho?: 'normal' | 'amplio';
  children: ReactNode;
}

/**
 * Ventana de confirmación: se cierra con Escape o tocando el fondo, mantiene el foco dentro mientras está abierta y lo
 * devuelve al elemento que la abrió.
 */
export function Modal({ titulo, alCerrar, ancho = 'normal', children }: PropiedadesModal) {
  const idTitulo = useId();
  const panel = useRef<HTMLDivElement>(null);
  const { alPulsarPuntero, esFocoDeTeclado } = useFocoDeTeclado();
  const cerrar = useRef(alCerrar);
  useEffect(() => {
    cerrar.current = alCerrar;
  });

  useEffect(() => {
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.querySelector<HTMLElement>(ENFOCABLES)?.focus();

    // En el documento y no en el panel: al deshabilitarse el botón que se acaba de pulsar, el foco pasa al cuerpo.
    function alPulsarTecla(evento: globalThis.KeyboardEvent) {
      if (evento.key === 'Escape') {
        cerrar.current();
        return;
      }
      if (evento.key !== 'Tab' || !panel.current) return;
      const enfocables = [...panel.current.querySelectorAll<HTMLElement>(ENFOCABLES)];
      const primero = enfocables[0];
      const ultimo = enfocables[enfocables.length - 1];
      if (!primero || !ultimo) return;
      const activo = document.activeElement;
      const dentro = activo !== null && panel.current.contains(activo);
      // El foco puede estar en algo que no es un control (un título al que se llevó): si queda antes del primero o después del último, también da la vuelta.
      const antesDelPrimero =
        dentro && Boolean(primero.compareDocumentPosition(activo) & Node.DOCUMENT_POSITION_PRECEDING);
      const despuesDelUltimo =
        dentro && Boolean(ultimo.compareDocumentPosition(activo) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!dentro) {
        evento.preventDefault();
        (evento.shiftKey ? ultimo : primero).focus();
      } else if (evento.shiftKey && (activo === primero || antesDelPrimero)) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && (activo === ultimo || despuesDelUltimo)) {
        evento.preventDefault();
        primero.focus();
      }
    }
    document.addEventListener('keydown', alPulsarTecla);
    return () => {
      document.removeEventListener('keydown', alPulsarTecla);
      anterior?.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-60 flex animate-fundido items-end justify-center bg-noche/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget) alCerrar();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        onPointerDown={alPulsarPuntero}
        onFocus={(evento) => {
          // Un campo de texto con el cursor a la vista no se desplaza solo al enfocarlo con Tab, aunque su borde quede cortado: se lleva entero a la vista.
          // Si el foco llega justo después de un clic o un toque, el panel no se mueve: el usuario ya está mirando el campo.
          if (!esFocoDeTeclado(evento)) return;
          const marco = evento.currentTarget;
          const margen = 16;
          const limite = marco.getBoundingClientRect();
          marco.scrollTop += desplazamientoParaVerEntero(
            evento.target.getBoundingClientRect(),
            limite.top + margen,
            limite.bottom - margen,
          );
        }}
        className={`max-h-[90dvh] w-full ${ancho === 'amplio' ? 'sm:max-w-2xl' : 'sm:max-w-md'} scroll-py-4 overflow-y-auto rounded-t-seccion bg-superficie p-5 shadow-elevado max-sm:animate-hoja sm:animate-aparecer sm:rounded-seccion sm:p-6`}
      >
        <h2 id={idTitulo} className="text-xl font-bold text-noche">
          {titulo}
        </h2>
        {children}
      </div>
    </div>
  );
}

export { Cargando, Esqueleto } from './carga';
export { IconoResultado, MontoAnimado, PuntoLatido, retrasoEscalonado, usePrefiereMenosMovimiento } from './animacion';
export { Anillo, BarraDeProgreso } from './progreso';
export { BarraDeAcciones } from './BarraDeAcciones';
export { Icono, type ComponenteIcono } from './iconos';
