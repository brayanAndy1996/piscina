import { act, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fijarVersionDeLogo, marcarLogoQuitado, olvidarVersionesDeLogo } from '../lib/logo';
import { mostrar, sesionDe, simularApi } from '../pruebas-api';
import { simularImagenes } from '../pruebas-logo';
import { Distintivo } from './Distintivo';
import { MarcaAcademia } from './MarcaAcademia';
import { TarjetaCentrada } from './TarjetaCentrada';

// Spec 022a, criterios 24 a 29 (pruebas no protegidas): el logo se pide con un objeto `Image`, no con `fetch`, y solo se dibuja cuando carga; sin
// logo el DOM es el de la 021; el nombre de la academia se sigue viendo; el logo está en la cabecera del panel, en las páginas públicas de la
// academia y en su ingreso, y en ningún otro lugar; y `?v=` cambia al guardar o quitar. jsdom no carga imágenes: `simularImagenes` decide si cargó.

const ACADEMIA = { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines', telefono: '01 555 0000' };
const LOGO = '/api/a/delfines/logo';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  olvidarVersionesDeLogo();
});

function direccionesDeFetch(simulado: ReturnType<typeof simularApi>): string[] {
  return simulado.mock.calls.map(([url]) => String(url));
}

describe('Distintivo con logo (criterio 24)', () => {
  it('sin nombre corto no pide nada y es el distintivo genérico', () => {
    const imagenes = simularImagenes();
    const { container } = render(<Distintivo />);
    expect(imagenes.pedidas()).toEqual([]);
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });

  it('con nombre corto pide `/api/a/{nombreCorto}/logo` con una imagen y, mientras no cargue, el DOM es el mismo de siempre', () => {
    const imagenes = simularImagenes();
    const sin = render(<Distintivo />).container.innerHTML;
    const { container } = render(<Distintivo nombreCorto="delfines" />);
    expect(imagenes.pedidas()).toEqual([LOGO]);
    expect(container.innerHTML).toBe(sin);
    expect(container.querySelector('img')).toBeNull();
  });

  it('codifica el nombre corto en la dirección', () => {
    const imagenes = simularImagenes();
    render(<Distintivo nombreCorto="a b/c" />);
    expect(imagenes.pedidas()).toEqual(['/api/a/a%20b%2Fc/logo']);
  });

  it('no usa `fetch`: la petición es de la imagen (criterio 27)', () => {
    simularImagenes();
    const api = simularApi({});
    render(<Distintivo nombreCorto="delfines" />);
    expect(api).not.toHaveBeenCalled();
  });

  it('un 404, un 403, un 429 o un fallo (`onerror`) dejan el DOM de la 021', () => {
    const imagenes = simularImagenes();
    const sin = render(<Distintivo />).container.innerHTML;
    const { container } = render(<Distintivo nombreCorto="delfines" />);
    act(() => imagenes.ultima()?.onerror?.());
    expect(container.innerHTML).toBe(sin);
    expect(container.querySelector('img')).toBeNull();
  });

  it('cuando carga, dibuja un cuadro blanco del mismo tamaño con la imagen entera, decorativa y sin texto', () => {
    const imagenes = simularImagenes();
    const { container, rerender } = render(<Distintivo nombreCorto="delfines" />);
    act(() => imagenes.ultima()?.onload?.());
    const cuadro = container.firstElementChild as HTMLElement;
    expect(cuadro.tagName).toBe('SPAN');
    expect(cuadro).toHaveAttribute('aria-hidden', 'true');
    expect(cuadro).toHaveClass('size-11', 'rounded-marca', 'bg-superficie', 'shadow-relieve');
    expect(cuadro).not.toHaveClass('bg-aqua-profundo');
    expect(cuadro.textContent).toBe('');
    const imagen = cuadro.querySelector('img') as HTMLImageElement;
    expect(imagen).toHaveAttribute('src', LOGO);
    expect(imagen).toHaveAttribute('alt', '');
    expect(imagen).toHaveClass('size-full', 'object-contain');
    expect(imagen).not.toHaveClass('object-cover');
    expect(container.querySelector('svg')).toBeNull();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    rerender(<Distintivo nombreCorto="delfines" tamano="grande" />);
    expect(container.firstElementChild).toHaveClass('size-14');
    expect(container.firstElementChild).not.toHaveClass('size-11');
  });

  it('un logo que ya se vio y luego falla (por ejemplo, se quitó) vuelve al distintivo genérico', () => {
    const imagenes = simularImagenes();
    const { container } = render(<Distintivo nombreCorto="delfines" />);
    act(() => imagenes.ultima()?.onload?.());
    expect(container.querySelector('img')).not.toBeNull();
    act(() => marcarLogoQuitado('delfines'));
    act(() => imagenes.ultima()?.onerror?.());
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });
});

describe('versión en memoria (criterio 28)', () => {
  it('al guardar el logo, todos los cuadros lo piden de nuevo con `?v=` y el logo nuevo se ve sin recargar', () => {
    const imagenes = simularImagenes();
    const { container } = render(
      <>
        <Distintivo nombreCorto="delfines" />
        <Distintivo nombreCorto="delfines" tamano="grande" />
      </>,
    );
    expect(imagenes.pedidas()).toEqual([LOGO, LOGO]);
    act(() => fijarVersionDeLogo('delfines', '2026-12-16T10:00:00.000Z'));
    const nueva = `${LOGO}?v=2026-12-16T10%3A00%3A00.000Z`;
    expect(imagenes.pedidas()).toEqual([LOGO, LOGO, nueva, nueva]);
    // Al cargar la imagen nueva, el cuadro la muestra: sin recargar la página.
    act(() => imagenes.cargar(nueva));
    expect(container.querySelector('img')).toHaveAttribute('src', nueva);
  });

  it('al quitarlo, la versión cambia con un contador y cada quitado es una dirección distinta', () => {
    const imagenes = simularImagenes();
    render(<Distintivo nombreCorto="delfines" />);
    act(() => marcarLogoQuitado('delfines'));
    act(() => marcarLogoQuitado('delfines'));
    expect(imagenes.pedidas()).toEqual([LOGO, `${LOGO}?v=quitado-1`, `${LOGO}?v=quitado-2`]);
  });

  it('la versión de una academia no cambia las peticiones de otra', () => {
    const imagenes = simularImagenes();
    render(<Distintivo nombreCorto="tiburones" />);
    act(() => fijarVersionDeLogo('delfines', 'x'));
    expect(imagenes.pedidas()).toEqual(['/api/a/tiburones/logo']);
  });
});

describe('el nombre se sigue viendo (criterio 25)', () => {
  it('`MarcaAcademia` con el logo cargado dice lo mismo: el nombre y «AquaGestión»', () => {
    const imagenes = simularImagenes();
    const { container } = render(<MarcaAcademia nombre="Delfines Dorados" nombreCorto="delfines" />);
    act(() => imagenes.ultima()?.onload?.());
    expect(container.querySelector('img')).not.toBeNull();
    expect(container.textContent).toBe('Delfines DoradosAquaGestión');
    expect(screen.getByText('Delfines Dorados')).toBeInTheDocument();
    expect(screen.getAllByText('AquaGestión')).toHaveLength(1);
  });

  it('`MarcaAcademia` con nombre corto, mientras el logo no carga, es la misma de la 021', () => {
    simularImagenes();
    const sin = render(<MarcaAcademia nombre="Delfines Dorados" />).container.innerHTML;
    const con = render(<MarcaAcademia nombre="Delfines Dorados" nombreCorto="delfines" />).container.innerHTML;
    expect(con).toBe(sin);
  });

  it('`TarjetaCentrada` con nombre corto muestra el logo grande y conserva su estructura', () => {
    const imagenes = simularImagenes();
    const { container } = render(
      <TarjetaCentrada nombreCorto="delfines">
        <h1>Título</h1>
      </TarjetaCentrada>,
    );
    act(() => imagenes.ultima()?.onload?.());
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelector('section span.size-14 img')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Título' })).toBeInTheDocument();
  });
});

describe('dónde se ve el logo (criterio 26)', () => {
  const TODOS_LOS_ROLES = ['ADMIN', 'SECRETARIA', 'ENTRENADOR', 'ALUMNO'] as const;

  it.each(TODOS_LOS_ROLES)(
    'la cabecera del panel de %s lo pide con el nombre corto de la sesión y lo muestra al cargar',
    async (rol) => {
      const imagenes = simularImagenes();
      const api = simularApi({
        'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe(rol) }),
        'GET /api/mi-academia': () => ({ estado: 200, cuerpo: { academia: ACADEMIA } }),
      });
      mostrar('/panel');
      await screen.findByRole('banner');
      await waitFor(() => expect(imagenes.pedidas()).toContain(LOGO));
      act(() => imagenes.cargar(LOGO));
      const cabecera = screen.getByRole('banner');
      expect(cabecera.querySelector('span.size-11 img')).toHaveAttribute('src', LOGO);
      expect(within(cabecera).getByText('Academia de Natación Los Delfines')).toBeInTheDocument();
      expect(within(cabecera).getByText('AquaGestión')).toBeInTheDocument();
      // El logo no agrega peticiones de `fetch` (criterio 27).
      expect(direccionesDeFetch(api).filter((url) => url.includes('/logo'))).toEqual([]);
    },
  );

  it('también con el cambio de contraseña obligatorio', async () => {
    const imagenes = simularImagenes();
    simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO', { debeCambiarClave: true }) }) });
    mostrar('/cambiar-clave');
    await screen.findByRole('banner');
    await waitFor(() => expect(imagenes.pedidas()).toContain(LOGO));
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it.each([
    '/a/delfines/inscripcion',
    '/a/delfines/solicitud',
    '/a/delfines/solicitud/abcdefghijklmnopqrstuvwxyz0123456789',
  ])('la cabecera de las páginas públicas (%s) lo pide solo cuando ya hay datos de la academia', async (ruta) => {
    const imagenes = simularImagenes();
    let responder: (() => void) | undefined;
    simularApi({
      'GET /api/a/delfines': () =>
        new Promise((resolver) => {
          responder = () => resolver({ estado: 200, cuerpo: ACADEMIA });
        }),
    });
    mostrar(ruta);
    await waitFor(() => expect(responder).toBeDefined());
    // Cargando: nada.
    expect(imagenes.pedidas()).toEqual([]);
    await act(async () => {
      responder?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(imagenes.pedidas()).toContain(LOGO));
    act(() => imagenes.cargar(LOGO));
    expect(screen.getByRole('banner').querySelector('span.size-11 img')).toHaveAttribute('src', LOGO);
    expect(within(screen.getByRole('banner')).getByText(ACADEMIA.nombre)).toBeInTheDocument();
  });

  it('una academia que no existe o está suspendida no pide el logo', async () => {
    const imagenes = simularImagenes();
    simularApi({
      'GET /api/a/delfines': () => ({ estado: 404, cuerpo: { codigo: 'ACADEMIA_NO_ENCONTRADA', mensaje: 'x' } }),
    });
    mostrar('/a/delfines/solicitud');
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos esa academia');
    expect(imagenes.pedidas()).toEqual([]);
  });

  it('el ingreso de la academia muestra el logo grande solo con datos; sin ellos, no lo pide', async () => {
    const imagenes = simularImagenes();
    simularApi({ 'GET /api/a/delfines': () => ({ estado: 200, cuerpo: ACADEMIA }) });
    const { container } = mostrar('/a/delfines/ingresar');
    expect(await screen.findByRole('heading', { level: 1, name: ACADEMIA.nombre })).toBeInTheDocument();
    await waitFor(() => expect(imagenes.pedidas()).toEqual([LOGO]));
    act(() => imagenes.cargar(LOGO));
    expect(container.querySelector('main section span.size-14 img')).toHaveAttribute('src', LOGO);
  });

  it('el ingreso de una academia suspendida o inexistente no lo pide', async () => {
    const imagenes = simularImagenes();
    simularApi({
      'GET /api/a/delfines': () => ({ estado: 403, cuerpo: { codigo: 'ACADEMIA_SUSPENDIDA', mensaje: 'x' } }),
    });
    mostrar('/a/delfines/ingresar');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(imagenes.pedidas()).toEqual([]);
  });

  it.each(['/', '/una-direccion-que-no-existe', '/plataforma/ingresar'])('%s no pide ningún logo', async (ruta) => {
    const imagenes = simularImagenes();
    const api = simularApi({});
    mostrar(ruta);
    await screen.findByRole('heading', { level: 1 });
    expect(imagenes.pedidas()).toEqual([]);
    expect(direccionesDeFetch(api).filter((url) => url.startsWith('/api/a/'))).toEqual([]);
  });

  it('la plataforma del Superadmin sigue con el distintivo genérico y no pide nada bajo `/api/a/`', async () => {
    const imagenes = simularImagenes();
    const api = simularApi({
      'GET /api/plataforma/sesion': () => ({
        estado: 200,
        cuerpo: { superadmin: { id: '3e4f5a6b-7c8d-4d9e-8f0a-2b3c4d5e6f71', correo: 'plataforma@ejemplo.pe' } },
      }),
      'GET /api/plataforma/academias': () => ({ estado: 200, cuerpo: { academias: [] } }),
    });
    const { container } = mostrar('/plataforma/academias');
    expect(await screen.findByRole('heading', { name: 'Academias' })).toBeInTheDocument();
    expect(imagenes.pedidas()).toEqual([]);
    expect(container.querySelector('header img')).toBeNull();
    expect(direccionesDeFetch(api).filter((url) => url.startsWith('/api/a/'))).toEqual([]);
  });
});
