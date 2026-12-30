import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { olvidarVersionesDeLogo } from '../../lib/logo';
import { mostrar, sesionDe, simularApi } from '../../pruebas-api';
import { simularImagenes } from '../../pruebas-logo';
import { carnetDePrueba } from './pruebas-carnet';

// Spec 022b, criterio 32 (prueba obligatoria): el carnet en pantalla muestra el cuadro del logo junto al nombre de la academia, con el nombre corto
// de la sesión; sin logo, el cuadro lleva el símbolo de Mybra Tech (046, criterio 5.1) y el carnet no dice «Mybra Tech» (criterio 5.2). jsdom no carga imágenes: `simularImagenes` decide si cargó.

const LOGO = '/api/a/delfines/logo';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  olvidarVersionesDeLogo();
  simularApi({
    'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionDe('ALUMNO') }),
    'GET /api/mi-carnet': () => ({ estado: 200, cuerpo: carnetDePrueba() }),
  });
});

describe('logo en el carnet (criterio 32)', () => {
  it('con logo muestra el cuadro junto al nombre de la academia, pedido con el nombre corto de la sesión', async () => {
    const imagenes = simularImagenes();
    mostrar('/panel/mi-carnet');
    const carnet = await screen.findByRole('article', { name: /^Carnet de / });
    await waitFor(() => expect(imagenes.pedidas()).toContain(LOGO));
    act(() => imagenes.cargar(LOGO));
    const encabezado = carnet.querySelector('header') as HTMLElement;
    const cuadro = encabezado.querySelector('span.size-11') as HTMLElement;
    expect(cuadro).toHaveAttribute('aria-hidden', 'true');
    expect(cuadro.querySelector('img')).toHaveAttribute('src', LOGO);
    expect(cuadro.querySelector('img')).toHaveAttribute('alt', '');
    expect(within(encabezado).getByText('Academia de Natación Los Delfines')).toBeInTheDocument();
    expect(within(encabezado).getByText('Carnet de alumno')).toBeInTheDocument();
    expect(carnet).not.toHaveTextContent('Mybra Tech');
  });

  it('sin logo (mientras carga, o si falla) el cuadro lleva el símbolo de Mybra Tech, sin el texto', async () => {
    const imagenes = simularImagenes();
    mostrar('/panel/mi-carnet');
    const carnet = await screen.findByRole('article', { name: /^Carnet de / });
    const encabezado = carnet.querySelector('header') as HTMLElement;
    const simbolo = () => encabezado.querySelector('span.size-11 img');
    expect(simbolo()?.getAttribute('src')).toContain('mybratech-simbolo');
    await waitFor(() => expect(imagenes.pedidas()).toContain(LOGO));
    act(() => imagenes.fallar(LOGO));
    expect(simbolo()?.getAttribute('src')).toContain('mybratech-simbolo');
    expect(encabezado.textContent).toBe('Carnet de alumnoAcademia de Natación Los Delfines');
    expect(carnet).not.toHaveTextContent('Mybra Tech');
  });
});
