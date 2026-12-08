import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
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
  // Se recuerda en qué página se abrió: al cambiar de página el menú deja de estar abierto sin necesidad de un efecto.
  const [abiertoEn, setAbiertoEn] = useState<string | null>(null);
  const abierto = largo && abiertoEn === ubicacion.pathname;
  const idOpciones = useId();
  const menu = useRef<HTMLElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alPulsarTecla = (evento: KeyboardEvent) => {
      if (evento.key !== 'Escape') return;
      setAbiertoEn(null);
      boton.current?.focus();
    };
    const alTocarFuera = (evento: PointerEvent) => {
      if (evento.target instanceof Node && !menu.current?.contains(evento.target)) setAbiertoEn(null);
    };
    document.addEventListener('keydown', alPulsarTecla);
    document.addEventListener('pointerdown', alTocarFuera);
    // Al pasar a PC el menú lateral ya muestra todo: se cierra para que no vuelva abierto al achicar la ventana.
    const aPc = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 64rem)') : null;
    const alCambiarAncho = () => {
      if (aPc?.matches) setAbiertoEn(null);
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
      >
        {largo ? (
          <button
            ref={boton}
            type="button"
            aria-expanded={abierto}
            aria-controls={idOpciones}
            onClick={() => setAbiertoEn(abierto ? null : ubicacion.pathname)}
            className="menu-item menu-boton"
          >
            <Icono icono={Menu} className="size-5.5" />
            <TextoDelAcceso corto="Menú" completo="Menú" largo={largo} abierto={abierto} />
          </button>
        ) : null}
        <NavLink to="/panel" end data-inicio="" className="menu-item" title={largo ? 'Inicio' : undefined}>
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
            const clase = `menu-item ${abierto ? 'max-sm:animate-entrar' : ''}`;
            // Con el riel sin desplegar solo se ve el ícono: la descripción emergente trae el nombre completo.
            const descripcion = largo ? opcion.texto : undefined;
            return opcion.externa ? (
              <a
                key={opcion.texto}
                href={opcion.ruta(nombreCorto)}
                target="_blank"
                rel="noopener noreferrer"
                data-secundaria={secundaria}
                title={descripcion}
                className={clase}
              >
                {contenido}
              </a>
            ) : (
              <NavLink
                key={opcion.texto}
                to={opcion.ruta(nombreCorto)}
                data-secundaria={secundaria}
                title={descripcion}
                className={clase}
              >
                {contenido}
              </NavLink>
            );
          })}
        </nav>
      </nav>
    </>
  );
}
