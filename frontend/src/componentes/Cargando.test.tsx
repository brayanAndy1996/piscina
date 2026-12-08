import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Cargando, Esqueleto } from './ui';

// Spec 021, criterio 48 (pruebas no protegidas): `Cargando` conserva el texto exacto y el rol de cada uso de hoy (criterio 12): «Cargando…», «Cargando
// la caja…» y «Cargando planes…», con `role="status"` donde hoy lo hay y sin él donde hoy no lo hay. El esqueleto es decorativo y no hay círculos girando.

describe('Cargando (criterio 12)', () => {
  it.each(['Cargando…', 'Cargando la caja…', 'Cargando planes…'])(
    'con «%s» expone ese texto exacto con rol status, y nada más que ese texto para el lector',
    (texto) => {
      render(<Cargando texto={texto} />);
      const estado = screen.getByRole('status');
      expect(estado).toHaveTextContent(texto);
      expect(estado.textContent).toBe(texto);
      expect(screen.getAllByText(texto)).toHaveLength(1);
      expect(screen.getAllByRole('status')).toHaveLength(1);
    },
  );

  it('con el texto visible también conserva el texto y el rol status', () => {
    render(<Cargando texto="Cargando…" textoVisible />);
    expect(screen.getByRole('status').textContent).toBe('Cargando…');
    expect(screen.getAllByText('Cargando…')).toHaveLength(1);
  });

  it('con rol nulo no tiene rol status ni ningún otro rol de aviso, pero conserva el texto exacto', () => {
    const { container } = render(<Cargando texto="Cargando la caja…" rol={null} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByText('Cargando la caja…')).toBeInTheDocument();
    expect(container.textContent).toBe('Cargando la caja…');
  });

  it.each(['bloque', 'linea'] as const)(
    'la variante %s conserva el texto y el rol, y el esqueleto no tiene texto',
    (variante) => {
      const { container } = render(<Cargando texto="Cargando planes…" variante={variante} />);
      expect(screen.getByRole('status').textContent).toBe('Cargando planes…');
      const decorativos = container.querySelectorAll('[aria-hidden="true"]');
      expect(decorativos.length).toBeGreaterThan(0);
      for (const decorativo of decorativos) expect(decorativo.textContent).toBe('');
    },
  );

  it('no dibuja círculos que giran ni íconos: solo el esqueleto', () => {
    const { container } = render(<Cargando texto="Cargando…" />);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('.animate-spin')).toBeNull();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});

describe('Esqueleto (criterio 12)', () => {
  it('es decorativo: aria-hidden y sin texto', () => {
    const { container } = render(<Esqueleto className="h-4 w-1/2" />);
    const bloque = container.firstElementChild;
    expect(bloque).not.toBeNull();
    expect(bloque).toHaveAttribute('aria-hidden', 'true');
    expect(bloque?.textContent).toBe('');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
