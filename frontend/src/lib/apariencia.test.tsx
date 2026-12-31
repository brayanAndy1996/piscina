// spec: 048-apariencia-academia (criterios 13 a 16; pruebas de la implementación)
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { carnetDePrueba, ID_ALUMNO } from '../modulos/carnet/pruebas-carnet';
import { error, mostrar, sesionDe, simularApi } from '../pruebas-api';

const PROPIOS = { colorBotones: '#7a1f5c', colorEncabezados: '#1f3f7a' };

const variable = (nombre: string) => document.documentElement.style.getPropertyValue(nombre);
const franja = () => document.querySelector('[data-franja-de-academia]');

function publica(nombreCorto: string, apariencia?: Record<string, string>) {
  return {
    estado: 200,
    cuerpo: { nombreCorto, nombre: `Academia ${nombreCorto}`, telefono: null, ...(apariencia ? { apariencia } : {}) },
  };
}

function sesionCon(apariencia: Record<string, string> | undefined) {
  const sesion = sesionDe('ADMIN');
  return {
    usuario: { ...sesion.usuario, academia: { ...sesion.usuario.academia, ...(apariencia ? { apariencia } : {}) } },
  };
}

beforeEach(() => {
  document.documentElement.removeAttribute('style');
});

describe('048: colores en las páginas públicas', () => {
  it.each([
    ['el ingreso', '/a/delfines/ingresar'],
    ['la inscripción', '/a/delfines/inscripcion'],
    ['la consulta de solicitud', '/a/delfines/solicitud'],
  ])('%s lleva los colores elegidos y la franja decorativa', async (_, ruta) => {
    simularApi({ 'GET /api/a/delfines': () => publica('delfines', PROPIOS) });
    const vista = mostrar(ruta);
    await screen.findAllByText('Academia delfines');

    expect(variable('--color-aqua-profundo')).toBe('#7a1f5c');
    expect(variable('--color-aqua-oscuro')).toBe('#571642');
    expect(variable('--color-encabezado')).toBe('#1f3f7a');
    expect(franja()).toHaveAttribute('aria-hidden', 'true');
    expect(franja()).toHaveClass('h-2', 'bg-encabezado', 'print:hidden');
    expect(franja()).toBeEmptyDOMElement();

    // Al salir de la página no queda nada puesto.
    vista.unmount();
    expect(document.documentElement.getAttribute('style') ?? '').toBe('');
  });

  it('sin nada elegido lleva la franja y ninguna variable', async () => {
    simularApi({ 'GET /api/a/delfines': () => publica('delfines') });
    mostrar('/a/delfines/ingresar');
    await screen.findByLabelText('DNI');
    expect(franja()).not.toBeNull();
    expect(document.documentElement.getAttribute('style') ?? '').toBe('');
  });

  it('solo cambia lo elegido: con el color de los encabezados, los botones siguen como siempre', async () => {
    simularApi({ 'GET /api/a/delfines': () => publica('delfines', { colorEncabezados: '#1f3f7a' }) });
    mostrar('/a/delfines/ingresar');
    await screen.findByLabelText('DNI');
    expect(variable('--color-encabezado')).toBe('#1f3f7a');
    expect(variable('--color-aqua-profundo')).toBe('');
    expect(variable('--color-aqua-oscuro')).toBe('');
  });

  it.each([
    ['inexistente', 404, 'ACADEMIA_NO_ENCONTRADA'],
    ['suspendida', 403, 'ACADEMIA_SUSPENDIDA'],
  ])('el ingreso de una academia %s no lleva franja ni colores', async (_, estado, codigo) => {
    simularApi({ 'GET /api/a/delfines': () => error(codigo, estado) });
    mostrar('/a/delfines/ingresar');
    await screen.findByRole('alert');
    expect(franja()).toBeNull();
    expect(document.documentElement.getAttribute('style') ?? '').toBe('');
  });

  it('las pantallas sin academia no llevan franja', () => {
    simularApi({});
    mostrar('/una-direccion-que-no-existe');
    expect(franja()).toBeNull();
  });

  it('al pasar de la academia A a la B en la misma pestaña no quedan los colores de A', async () => {
    simularApi({
      'GET /api/a/delfines': () => publica('delfines', PROPIOS),
      'GET /api/a/tiburones': () => publica('tiburones'),
    });
    const primera = mostrar('/a/delfines/ingresar');
    await screen.findByLabelText('DNI');
    expect(variable('--color-aqua-profundo')).toBe('#7a1f5c');
    primera.unmount();
    mostrar('/a/tiburones/ingresar');
    await screen.findByText('Academia tiburones');
    expect(document.documentElement.getAttribute('style') ?? '').toBe('');
  });
});

describe('048: colores en el panel', () => {
  it('toma los de la sesión y los quita al cerrar sesión hacia un ingreso sin colores', async () => {
    const usuario = userEvent.setup();
    simularApi({
      'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionCon(PROPIOS) }),
      'DELETE /api/sesion': () => ({ estado: 204 }),
      'GET /api/a/delfines': () => publica('delfines'),
    });
    mostrar('/panel');
    await screen.findByRole('button', { name: 'Cerrar sesión' });
    expect(variable('--color-aqua-profundo')).toBe('#7a1f5c');
    expect(variable('--color-encabezado')).toBe('#1f3f7a');
    expect(franja()).toHaveAttribute('aria-hidden', 'true');

    await usuario.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    await screen.findByLabelText('DNI');
    expect(document.documentElement.getAttribute('style') ?? '').toBe('');
  });

  it('un cambio de colores se ve al volver a la ventana', async () => {
    let apariencia: Record<string, string> | undefined = PROPIOS;
    simularApi({ 'GET /api/sesion': () => ({ estado: 200, cuerpo: sesionCon(apariencia) }) });
    mostrar('/panel');
    await screen.findByRole('button', { name: 'Cerrar sesión' });
    expect(variable('--color-encabezado')).toBe('#1f3f7a');

    apariencia = undefined;
    window.dispatchEvent(new Event('focus'));
    await expect.poll(() => document.documentElement.getAttribute('style') ?? '').toBe('');
  });
});

describe('048: color de los encabezados en el carnet (criterio 16)', () => {
  const ENTRENADOR = {
    academia: { nombre: 'Academia de Natación Los Delfines' },
    entrenador: { id: ID_ALUMNO, nombres: 'Mario', apellidos: 'Castro Vega', dni: '45678912' },
    foto: null,
    qr: null,
  };

  function conSesion(rol: 'ALUMNO' | 'ENTRENADOR') {
    const sesion = sesionDe(rol);
    simularApi({
      'GET /api/sesion': () => ({
        estado: 200,
        cuerpo: { usuario: { ...sesion.usuario, academia: { ...sesion.usuario.academia, apariencia: PROPIOS } } },
      }),
      'GET /api/mi-carnet': () => ({ estado: 200, cuerpo: carnetDePrueba() }),
      'GET /api/mi-carnet-entrenador': () => ({ estado: 200, cuerpo: ENTRENADOR }),
    });
  }

  function comprobarEncabezado(encabezado: Element | null) {
    expect(encabezado).toHaveClass('bg-encabezado', 'text-sobre-aqua');
    expect(encabezado).not.toHaveClass('bg-aqua-profundo');
    expect(variable('--color-encabezado')).toBe('#1f3f7a');
  }

  it.each([
    ['ALUMNO', '/panel/mi-carnet', 'Carnet de Lucía Fernanda Prado Quispe', 'Carnet de alumno'],
    ['ENTRENADOR', '/panel/mi-carnet-de-entrenador', 'Carnet de Mario Castro Vega', 'Carnet de entrenador'],
  ] as const)('el carnet del %s lo usa, con texto blanco', async (rol, ruta, nombre, titulo) => {
    conSesion(rol);
    mostrar(ruta);
    const tarjeta = await screen.findByRole('article', { name: nombre });
    comprobarEncabezado(within(tarjeta).getByText(titulo).closest('header'));
  });
});
