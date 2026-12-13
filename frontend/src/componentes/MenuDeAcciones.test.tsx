import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { MenuDeAcciones, type OpcionDeMenu } from './MenuDeAcciones';

// Spec 025a, criterio 18 (pruebas no protegidas; DT-12): el menú «Acciones» es un componente propio. Botón con `aria-haspopup="menu"` y
// `aria-expanded`, menú dibujado solo abierto, teclado (flechas, Inicio, Fin, Escape, Tab), clic fuera y foco de vuelta.

function Ubicacion() {
  return <p data-testid="ubicacion">{useLocation().pathname + useLocation().hash}</p>;
}

function montar(grupos: readonly (readonly OpcionDeMenu[])[], etiqueta = 'Acciones de Lucía Prado') {
  return render(
    <MemoryRouter>
      <button type="button">Antes</button>
      <MenuDeAcciones etiqueta={etiqueta} grupos={grupos} />
      <button type="button">Después</button>
      <Ubicacion />
    </MemoryRouter>,
  );
}

function opciones(alElegir: () => void = () => undefined): OpcionDeMenu[][] {
  return [
    [
      { tipo: 'boton', clave: 'carnet', texto: 'Ver carnet', alElegir },
      { tipo: 'boton', clave: 'foto', texto: 'Agregar foto', alElegir },
    ],
    [{ tipo: 'enlace', clave: 'ficha', texto: 'Ficha', a: '/panel/alumnos/1#ficha' }],
  ];
}

describe('MenuDeAcciones', () => {
  it('cerrado solo hay el botón: nada del menú y `aria-expanded` en falso', () => {
    montar(opciones());
    const boton = screen.getByRole('button', { name: 'Acciones de Lucía Prado' });
    expect(boton).toHaveTextContent('Acciones');
    expect(boton).toHaveAttribute('aria-haspopup', 'menu');
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('un clic lo abre con las opciones en su orden y el foco en la primera', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    const boton = screen.getByRole('button', { name: 'Acciones de Lucía Prado' });
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    expect(boton).toHaveAttribute('aria-controls', screen.getByRole('menu').id);
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Ver carnet', 'Agregar foto', 'Ficha']);
    expect(screen.getByRole('menuitem', { name: 'Ficha' })).toHaveAttribute('href', '/panel/alumnos/1#ficha');
    expect(screen.getAllByRole('separator')).toHaveLength(1);
    expect(items[0]).toHaveFocus();
    // Un segundo clic en el botón lo cierra.
    await usuario.click(boton);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(boton).toHaveAttribute('aria-expanded', 'false');
  });

  it('las flechas, Inicio y Fin mueven el foco y dan la vuelta', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    const [carnet, foto, ficha] = screen.getAllByRole('menuitem');
    await usuario.keyboard('{ArrowDown}');
    expect(foto).toHaveFocus();
    await usuario.keyboard('{ArrowDown}');
    expect(ficha).toHaveFocus();
    await usuario.keyboard('{ArrowDown}');
    expect(carnet).toHaveFocus();
    await usuario.keyboard('{ArrowUp}');
    expect(ficha).toHaveFocus();
    await usuario.keyboard('{Home}');
    expect(carnet).toHaveFocus();
    await usuario.keyboard('{End}');
    expect(ficha).toHaveFocus();
  });

  it('la flecha abajo en el botón abre en la primera opción y la flecha arriba, en la última', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    screen.getByRole('button', { name: 'Acciones de Lucía Prado' }).focus();
    await usuario.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('menuitem')[0]).toHaveFocus();
    await usuario.keyboard('{Escape}');
    await usuario.keyboard('{ArrowUp}');
    expect(screen.getAllByRole('menuitem')[2]).toHaveFocus();
  });

  it('Enter abre el menú desde el botón y activa la opción enfocada', async () => {
    const alElegir = vi.fn();
    montar(opciones(alElegir));
    const usuario = userEvent.setup();
    screen.getByRole('button', { name: 'Acciones de Lucía Prado' }).focus();
    await usuario.keyboard('{Enter}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await usuario.keyboard('{ArrowDown}{Enter}');
    expect(alElegir).toHaveBeenCalledTimes(1);
  });

  it('Escape cierra el menú y devuelve el foco al botón', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    const boton = screen.getByRole('button', { name: 'Acciones de Lucía Prado' });
    await usuario.click(boton);
    await usuario.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(boton).toHaveFocus();
    expect(boton).toHaveAttribute('aria-expanded', 'false');
  });

  it('un clic fuera lo cierra', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Después' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('Tab cierra el menú y sigue con el elemento que toca (hacia adelante o hacia atrás)', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    await usuario.tab();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Después' })).toHaveFocus();

    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    await usuario.tab({ shift: true });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Antes' })).toHaveFocus();
  });

  it('si el foco pasa a otro elemento de la página, el menú se cierra', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Después' }).focus());
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('elegir un botón cierra el menú, deja el foco en el botón «Acciones» y avisa a quien lo usa', async () => {
    const alElegir = vi.fn(() => {
      // Cuando quien lo usa actúa, el foco ya está en el botón: un diálogo lo recordará para devolverlo al cerrarse.
      expect(screen.getByRole('button', { name: 'Acciones de Lucía Prado' })).toHaveFocus();
    });
    montar(opciones(alElegir));
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    await usuario.click(screen.getByRole('menuitem', { name: 'Agregar foto' }));
    expect(alElegir).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Acciones de Lucía Prado' })).toHaveFocus();
  });

  it('un enlace del menú lleva a su dirección y cierra el menú', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    await usuario.click(screen.getByRole('menuitem', { name: 'Ficha' }));
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/panel/alumnos/1#ficha');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('un enlace del menú también se activa con Espacio', async () => {
    montar(opciones());
    const usuario = userEvent.setup();
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/');
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    await usuario.keyboard('{End}{ }');
    expect(screen.getByTestId('ubicacion')).toHaveTextContent('/panel/alumnos/1#ficha');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('un grupo vacío no se dibuja ni deja separadores sueltos, y sin opciones no hay botón', async () => {
    const { unmount } = montar([[], [{ tipo: 'boton', clave: 'a', texto: 'Una', alElegir: () => undefined }], []]);
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole('button', { name: 'Acciones de Lucía Prado' }));
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    unmount();
    montar([[], []]);
    expect(screen.queryByRole('button', { name: 'Acciones de Lucía Prado' })).not.toBeInTheDocument();
  });
});
