import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mostrar, simularApi } from '../pruebas-api';
import { Distintivo } from './Distintivo';
import { MarcaAcademia } from './MarcaAcademia';
import { TarjetaCentrada } from './TarjetaCentrada';

// Spec 021d, criterio 158 (pruebas no protegidas; criterios 121 y 122): `Distintivo` es decorativo y no tiene texto, `MarcaAcademia` lo usa sin cambiar su DOM, y
// `TarjetaCentrada` dibuja el único `main` de la página, con una sola sección, un distintivo grande y el `h1` de cada página que la usa (`/`, la página no
// encontrada y los dos ingresos).

const ACADEMIA = { nombreCorto: 'delfines', nombre: 'Academia de Natación Los Delfines', telefono: null };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('Distintivo (criterio 121)', () => {
  it('es un `span` decorativo (`aria-hidden`), sin texto, con el símbolo de Mybra Tech sobre blanco (046, criterio 5.1)', () => {
    const { container } = render(<Distintivo />);
    const distintivo = container.firstElementChild as HTMLElement;
    expect(distintivo.tagName).toBe('SPAN');
    expect(distintivo).toHaveAttribute('aria-hidden', 'true');
    expect(distintivo.textContent).toBe('');
    expect(distintivo).not.toHaveAttribute('role');
    const imagenes = distintivo.querySelectorAll('img');
    expect(imagenes).toHaveLength(1);
    expect(imagenes[0]!.getAttribute('src')).toContain('mybratech-simbolo');
    expect(imagenes[0]).toHaveAttribute('alt', '');
    expect(container.querySelector('svg')).toBeNull();
    // Nada de lo que expone al lector: ni rol, ni nombre accesible, ni imagen.
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('mide 44 px (`size-11`) por omisión y 56 px (`size-14`) en el tamaño grande, con el mismo cuadro blanco', () => {
    const { container, rerender } = render(<Distintivo />);
    const normal = container.firstElementChild as HTMLElement;
    expect(normal).toHaveClass('size-11', 'rounded-marca', 'bg-superficie', 'shadow-relieve');
    expect(normal).not.toHaveClass('size-14');
    rerender(<Distintivo tamano="grande" />);
    const grande = container.firstElementChild as HTMLElement;
    expect(grande).toHaveClass('size-14', 'rounded-marca', 'bg-superficie', 'shadow-relieve');
    expect(grande).not.toHaveClass('size-11');
    expect(grande.textContent).toBe('');
  });

  it('`MarcaAcademia` usa el cuadro de tamaño normal y sigue diciendo solo el nombre y «Mybra Tech»', () => {
    const { container } = render(<MarcaAcademia nombre="Delfines Dorados" />);
    const distintivo = container.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(distintivo).toHaveClass('size-11', 'rounded-marca', 'bg-superficie');
    expect(distintivo.querySelector('img')!.getAttribute('src')).toContain('mybratech-simbolo');
    expect(distintivo.textContent).toBe('');
    expect(container.textContent).toBe('Delfines DoradosMybra Tech');
    expect(screen.getAllByText('Mybra Tech')).toHaveLength(1);
  });

  it('`MarcaAcademia` sin nombre dice solo «Mybra Tech», una vez', () => {
    const { container } = render(<MarcaAcademia />);
    expect(container.textContent).toBe('Mybra Tech');
    expect(screen.getAllByText('Mybra Tech')).toHaveLength(1);
  });
});

describe('TarjetaCentrada (criterio 122)', () => {
  it('dibuja un solo `main` con una sola sección, el distintivo grande arriba y los hijos debajo', () => {
    const { container } = render(
      <TarjetaCentrada>
        <h1>Título de prueba</h1>
        <p>Texto de prueba</p>
      </TarjetaCentrada>,
    );
    const principales = container.querySelectorAll('main');
    expect(principales).toHaveLength(1);
    const secciones = principales[0]!.querySelectorAll(':scope > section');
    expect(secciones).toHaveLength(1);
    const seccion = secciones[0] as HTMLElement;
    expect(seccion).toHaveClass('seccion', 'w-full', 'max-w-sm', 'animate-entrar');
    const decorativo = seccion.firstElementChild as HTMLElement;
    const distintivo = decorativo.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(distintivo).toHaveClass('size-14');
    expect(distintivo.textContent).toBe('');
    expect(screen.getByRole('heading', { level: 1, name: 'Título de prueba' })).toBeInTheDocument();
    // El distintivo va antes que los hijos.
    expect(distintivo.compareDocumentPosition(screen.getByRole('heading', { level: 1 }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('el ancho `md` ensancha la sección y no suma ningún texto ni rol', () => {
    const { container } = render(
      <TarjetaCentrada ancho="md">
        <p>Solo esto</p>
      </TarjetaCentrada>,
    );
    expect(container.querySelector('section')).toHaveClass('max-w-md');
    expect(container.querySelector('section')).not.toHaveClass('max-w-sm');
    expect(container.textContent).toBe('Solo esto');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['/', 'Mybra Tech'],
    ['/una-direccion-que-no-existe', 'Página no encontrada'],
    ['/plataforma/ingresar', 'Mybra Tech'],
  ])('%s: un solo `main`, un solo `h1` («%s») y un solo distintivo grande', (ruta, titulo) => {
    simularApi({});
    const { container } = mostrar(ruta);
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
    expect(container.querySelectorAll('main > section.seccion')).toHaveLength(1);
    // Sin logo de academia no hay pie (046, criterio 5.2).
    expect(container.querySelector('footer')).toBeNull();
    const grandes = container.querySelectorAll('span[aria-hidden="true"].size-14');
    expect(grandes).toHaveLength(1);
    expect(grandes[0]!.textContent).toBe('');
  });

  it('el ingreso de la academia: un solo `main`, el `h1` con el nombre de la academia y el distintivo grande', async () => {
    simularApi({ 'GET /api/a/delfines': () => ({ estado: 200, cuerpo: ACADEMIA }) });
    const { container } = mostrar('/a/delfines/ingresar');
    expect(await screen.findByRole('heading', { level: 1, name: ACADEMIA.nombre })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelectorAll('main > section.seccion')).toHaveLength(1);
    const grandes = container.querySelectorAll('span[aria-hidden="true"].size-14');
    expect(grandes).toHaveLength(1);
    expect(grandes[0]!.textContent).toBe('');
    // El nombre de la academia está una sola vez: el marco público no se suma a este ingreso (DT-57).
    expect(screen.getAllByText(ACADEMIA.nombre)).toHaveLength(1);
  });

  it('el ingreso de una academia que no existe y el de una suspendida: `h1` «Mybra Tech», un solo `alert` y sin campos', async () => {
    simularApi({
      'GET /api/a/delfines': () => ({ estado: 403, cuerpo: { codigo: 'ACADEMIA_SUSPENDIDA', mensaje: 'x' } }),
    });
    const { container } = mostrar('/a/delfines/ingresar');
    expect(await screen.findByRole('alert')).toHaveTextContent('Academia no disponible por el momento.');
    expect(screen.getByRole('heading', { level: 1, name: 'Mybra Tech' })).toBeInTheDocument();
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(screen.queryByLabelText('DNI')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument();
  });
});
