// spec: 048-apariencia-academia (criterios 35 a 38; pruebas de la implementación)
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mostrar, sesionDe, simularApi } from '../pruebas-api';

const ESCRITORIO = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d';
const CELULAR = '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e';
const DIRECCION = (forma: string, version: string) => `/api/a/delfines/fondo/${forma}?v=${version}`;

function publica(fondos?: Record<string, string>) {
  return {
    estado: 200,
    cuerpo: {
      nombreCorto: 'delfines',
      nombre: 'Academia delfines',
      telefono: null,
      ...(fondos ? { apariencia: { fondos } } : {}),
    },
  };
}

const capa = () => document.querySelector('[data-fondo-de-academia]');

async function abrir(ruta: string, fondos?: Record<string, string>) {
  simularApi({ 'GET /api/a/delfines': () => publica(fondos) });
  const vista = mostrar(ruta);
  await screen.findAllByText('Academia delfines');
  return vista;
}

const PAGINAS = [
  ['el ingreso', '/a/delfines/ingresar'],
  ['la inscripción', '/a/delfines/inscripcion'],
  ['la consulta de solicitud', '/a/delfines/solicitud'],
] as const;

describe('048: imágenes de fondo en las páginas públicas', () => {
  it.each(PAGINAS)('%s pone la de celular en vertical y la de escritorio en el resto', async (_, ruta) => {
    await abrir(ruta, { escritorio: ESCRITORIO, celular: CELULAR });
    expect(capa()).toHaveAttribute('aria-hidden', 'true');
    expect(capa()).toHaveClass('fixed', '-z-10', 'print:hidden', 'pointer-events-none');
    const fuente = capa()!.querySelector('source')!;
    expect(fuente).toHaveAttribute('media', '(orientation: portrait)');
    expect(fuente).toHaveAttribute('srcset', DIRECCION('celular', CELULAR));
    const imagen = capa()!.querySelector('img')!;
    expect(imagen).toHaveAttribute('src', DIRECCION('escritorio', ESCRITORIO));
    expect(imagen).toHaveAttribute('alt', '');
    expect(imagen).toHaveClass('object-cover', 'object-center');
    expect(capa()!.querySelector('.bg-fondo\\/35')).not.toBeNull();
  });

  it.each([
    ['escritorio', { escritorio: ESCRITORIO }, ESCRITORIO],
    ['celular', { celular: CELULAR }, CELULAR],
  ])('con solo la de %s la usa en las dos formas', async (forma, fondos, version) => {
    await abrir('/a/delfines/ingresar', fondos);
    expect(capa()!.querySelector('source')).toBeNull();
    expect(capa()!.querySelector('img')).toHaveAttribute('src', DIRECCION(forma, version));
  });

  it.each(PAGINAS)('sin imágenes, %s no lleva capa ni panel', async (_, ruta) => {
    await abrir(ruta);
    expect(capa()).toBeNull();
    expect(document.querySelector('main')!.className).not.toContain('bg-fondo');
  });

  it('con imagen, la cabecera y el contenido van sobre un panel opaco', async () => {
    await abrir('/a/delfines/inscripcion', { escritorio: ESCRITORIO });
    expect(document.querySelector('header > div')).toHaveClass('bg-fondo', 'mt-4', 'rounded-t-seccion');
    expect(document.querySelector('main')).toHaveClass('bg-fondo', 'rounded-b-seccion', 'w-[calc(100%-1.5rem)]');
  });

  it('si la imagen falla queda el fondo liso, sin ícono roto ni mensaje; si luego llega, se ve', async () => {
    await abrir('/a/delfines/ingresar', { escritorio: ESCRITORIO });
    const imagen = capa()!.querySelector('img')!;
    fireEvent.error(imagen);
    expect(imagen).toHaveClass('invisible');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.load(imagen);
    expect(imagen).not.toHaveClass('invisible');
  });

  it('el panel de la academia no lleva imagen', async () => {
    simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ADMIN') }) });
    mostrar('/panel');
    await screen.findByRole('navigation', { name: 'Menú principal' });
    expect(capa()).toBeNull();
  });

  it.each([
    ['/', 'Mybra Tech'],
    ['/no-existe', 'Página no encontrada'],
  ])('%s no lleva imagen', async (ruta) => {
    simularApi({});
    mostrar(ruta);
    await screen.findByRole('main');
    expect(capa()).toBeNull();
  });
});
