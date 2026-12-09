import {
  type CSSProperties,
  type FocusEvent,
  type PointerEvent as EventoDePuntero,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { House, Icono, Menu } from '../../componentes/iconos';
import { LIMITE_MENU_CORTO, type Opcion } from './opciones';

/** Las barras caben 60 columnas: cada acceso ocupa su parte exacta, sea cual sea la cantidad (2 a 5 accesos). */
const COLUMNAS_DE_LA_BARRA = 60;

interface PropiedadesTexto {
  corto: string;
  completo: string;
  largo: boolean;
  abierto: boolean;
}

/**
 * El texto de un acceso. El nombre accesible es siempre el texto completo (WCAG 2.5.3; DT-17): el texto corto es `aria-hidden` y se
 * ve en la barra inferior y en el riel de menú corto; el completo se ve en el menú lateral (desde 1024 px) y con el riel desplegado, y en
 * los demás casos queda solo para los lectores de pantalla.
 */
function TextoDelAcceso({ corto, completo, largo, abierto }: PropiedadesTexto) {
  const completoVisible = abierto && largo ? 'sm:not-sr-only lg:not-sr-only' : 'lg:not-sr-only';
  return (
    <>
      <span aria-hidden="true" className={`lg:hidden ${largo ? 'sm:hidden' : ''}`}>
        {corto}
      </span>
      <span className={`sr-only ${completoVisible}`}>{completo}</span>
    </>
  );
}

/** La descripción emergente del riel: el nombre completo del acceso y dónde dibujarla (a su derecha, centrada en vertical). */
interface DescripcionEmergente {
  texto: string;
  izquierda: number;
  centro: number;
}

function mostrarDescripcion(
  texto: string,
  acceso: HTMLElement,
  fijar: (descripcion: DescripcionEmergente) => void,
): void {
  const caja = acceso.getBoundingClientRect();
  fijar({ texto, izquierda: caja.right + 8, centro: caja.top + caja.height / 2 });
}

/** Si el elemento tiene el foco del teclado; los navegadores sin `:focus-visible` caen en el foco a secas. */
function conFocoVisible(elemento: HTMLElement): boolean {
  try {
    return elemento.matches(':focus-visible');
  } catch {
    return true;
  }
}

interface PropiedadesMenu {
  opciones: readonly Opcion[];
  nombreCorto: string;
}

/**
 * El menú del panel (spec 021, criterios 22 a 26; DT-6): un solo árbol con tres presentaciones que decide el CSS (`estilos.css`): barra
 * inferior en el celular, riel de íconos en tablet y menú lateral desde 1024 px. Sale de `MATRIZ_PERMISOS` (las `opciones` ya vienen
 * filtradas por el rol) y no consulta la API. Con menú largo (Admin y Secretaria) tiene el botón «Menú»: en el celular abre una hoja sobre
 * la barra con las opciones que no caben; en tablet despliega el riel con los textos. Se cierra con el mismo botón, con Escape (el foco
 * vuelve al botón), al tocar fuera y al cambiar de página.
 */
export function MenuPrincipal({ opciones, nombreCorto }: PropiedadesMenu) {
  const ubicacion = useLocation();
  const largo = opciones.length > LIMITE_MENU_CORTO;
  const [desplegado, setDesplegado] = useState(false);
  const [paginaVista, setPaginaVista] = useState(ubicacion.pathname);
  // Al cambiar de página el menú se cierra: se ajusta durante el render, sin un efecto, y queda cerrado al volver a esa página.
  if (paginaVista !== ubicacion.pathname) {
    setPaginaVista(ubicacion.pathname);
    setDesplegado(false);
  }
  const abierto = largo && desplegado;
  const [descripcion, setDescripcion] = useState<DescripcionEmergente | null>(null);
  const idOpciones = useId();
  const menu = useRef<HTMLElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alPulsarTecla = (evento: KeyboardEvent) => {
      if (evento.key !== 'Escape') return;
      setDesplegado(false);
      boton.current?.focus();
    };
    const alTocarFuera = (evento: PointerEvent) => {
      if (evento.target instanceof Node && !menu.current?.contains(evento.target)) setDesplegado(false);
    };
    document.addEventListener('keydown', alPulsarTecla);
    document.addEventListener('pointerdown', alTocarFuera);
    // Al pasar a PC el menú lateral ya muestra todo: se cierra para que no vuelva abierto al achicar la ventana.
    const aPc = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 64rem)') : null;
    const alCambiarAncho = () => {
      if (aPc?.matches) setDesplegado(false);
    };
    aPc?.addEventListener('change', alCambiarAncho);
    return () => {
      document.removeEventListener('keydown', alPulsarTecla);
      document.removeEventListener('pointerdown', alTocarFuera);
      aPc?.removeEventListener('change', alCambiarAncho);
    };
  }, [abierto]);

  // En el celular, de un menú largo solo van en la barra las opciones principales (DR-14); en uno corto, todas.
  const esPrincipal = (opcion: Opcion) => !largo || opcion.principalEnCelular === true;
  const accesosEnLaBarra = 1 + opciones.filter(esPrincipal).length + (largo ? 1 : 0);
  const tramo = Math.max(1, Math.floor(COLUMNAS_DE_LA_BARRA / accesosEnLaBarra));
  const estiloTramo = { '--tramo': tramo } as CSSProperties;

  // Con el riel sin desplegar solo se ve el ícono: al pasar el cursor o al enfocar con el teclado aparece el nombre completo (criterio 24).
  // Va fuera del riel porque este se desplaza por dentro y recortaría una descripción que sobresale; el CSS la muestra solo en tablet.
  const conDescripcion = (texto: string) =>
    largo && !abierto
      ? {
          onPointerEnter: (evento: EventoDePuntero<HTMLElement>) => {
            if (evento.pointerType !== 'touch') mostrarDescripcion(texto, evento.currentTarget, setDescripcion);
          },
          onPointerLeave: () => setDescripcion(null),
          onFocus: (evento: FocusEvent<HTMLElement>) => {
            if (conFocoVisible(evento.currentTarget)) mostrarDescripcion(texto, evento.currentTarget, setDescripcion);
          },
          onBlur: () => setDescripcion(null),
        }
      : {};

  return (
    <>
      {abierto ? (
        <div aria-hidden="true" className="fixed inset-0 z-35 animate-fundido bg-noche/30 lg:hidden print:hidden" />
      ) : null}
      <nav
        ref={menu}
        aria-label="Menú principal"
        data-largo={largo}
        data-abierto={abierto}
        className="menu print:hidden"
        style={estiloTramo}
        onScroll={() => setDescripcion(null)}
      >
        {largo ? (
          <button
            ref={boton}
            type="button"
            aria-expanded={abierto}
            aria-controls={idOpciones}
            onClick={() => setDesplegado(!abierto)}
            className="menu-item menu-boton"
            {...conDescripcion('Menú')}
          >
            <Icono icono={Menu} className="size-5.5" />
            <TextoDelAcceso corto="Menú" completo="Menú" largo={largo} abierto={abierto} />
          </button>
        ) : null}
        <NavLink to="/panel" end data-inicio="" className="menu-item" {...conDescripcion('Inicio')}>
          <Icono icono={House} className="size-5.5" />
          <TextoDelAcceso corto="Inicio" completo="Inicio" largo={largo} abierto={abierto} />
        </NavLink>
        <nav id={idOpciones} aria-label="Opciones" className="menu-opciones">
          {opciones.map((opcion) => {
            const contenido = (
              <>
                <Icono icono={opcion.icono} className="size-5.5" />
                <TextoDelAcceso corto={opcion.etiquetaCorta} completo={opcion.texto} largo={largo} abierto={abierto} />
              </>
            );
            const secundaria = esPrincipal(opcion) ? undefined : '';
            // La entrada animada es solo de los accesos que la hoja del celular muestra al abrirse; los de la barra ya estaban a la vista.
            const clase = `menu-item ${abierto && secundaria !== undefined ? 'max-sm:animate-entrar' : ''}`;
            return opcion.externa ? (
              <a
                key={opcion.texto}
                href={opcion.ruta(nombreCorto)}
                target="_blank"
                rel="noopener noreferrer"
                data-secundaria={secundaria}
                {...conDescripcion(opcion.texto)}
                className={clase}
              >
                {contenido}
              </a>
            ) : opcion.ancla ? (
              <Link
                key={opcion.texto}
                to={opcion.ruta(nombreCorto)}
                data-secundaria={secundaria}
                {...conDescripcion(opcion.texto)}
                className={clase}
              >
                {contenido}
              </Link>
            ) : (
              <NavLink
                key={opcion.texto}
                to={opcion.ruta(nombreCorto)}
                data-secundaria={secundaria}
                {...conDescripcion(opcion.texto)}
                className={clase}
              >
                {contenido}
              </NavLink>
            );
          })}
        </nav>
      </nav>
      {descripcion && !abierto ? (
        <span
          aria-hidden="true"
          style={{ left: descripcion.izquierda, top: descripcion.centro }}
          className="pointer-events-none fixed z-50 hidden -translate-y-1/2 animate-fundido rounded-control bg-noche px-3 py-2 text-etiqueta font-semibold whitespace-nowrap text-sobre-aqua shadow-elevado sm:block lg:hidden print:hidden"
        >
          {descripcion.texto}
        </span>
      ) : null}
    </>
  );
}
