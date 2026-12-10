import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SelectorDeArchivo } from './SelectorDeArchivo';

// Spec 021e, criterios 161 y 202: el selector de archivo es el input nativo transparente encima de un botón falso decorativo. El input conserva todo lo
// que le pasa quien lo usa; el botón falso no es un botón ni tiene rol, foco ni nombre.

function dibujar(extra: Partial<React.ComponentProps<typeof SelectorDeArchivo>> = {}) {
  return render(
    <div>
      <label htmlFor="foto-de-prueba">Elegir una foto</label>
      <SelectorDeArchivo
        id="foto-de-prueba"
        texto="Elegir imagen"
        icono="imagen"
        accept="image/jpeg,image/png"
        {...extra}
      />
    </div>,
  );
}

const input = () => screen.getByLabelText('Elegir una foto');

describe('SelectorDeArchivo (criterio 161)', () => {
  it('el input nativo conserva su etiqueta: getByLabelText lo encuentra', () => {
    dibujar();
    expect(input().tagName).toBe('INPUT');
    expect(input()).toHaveAttribute('type', 'file');
    expect(input()).toHaveAttribute('id', 'foto-de-prueba');
  });

  it('conserva accept, multiple y capture que le pasa quien lo usa', () => {
    dibujar({ multiple: true, capture: 'environment' });
    expect(input()).toHaveAttribute('accept', 'image/jpeg,image/png');
    expect(input()).toHaveAttribute('multiple');
    expect(input()).toHaveAttribute('capture', 'environment');
  });

  it('sin multiple ni capture, no los pone', () => {
    dibujar();
    expect(input()).not.toHaveAttribute('multiple');
    expect(input()).not.toHaveAttribute('capture');
  });

  it('conserva aria-invalid y aria-describedby', () => {
    dibujar({ 'aria-invalid': true, 'aria-describedby': 'aviso-de-prueba' });
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    expect(input()).toHaveAttribute('aria-describedby', 'aviso-de-prueba');
  });

  it('entrega la referencia al input', () => {
    const referencia = createRef<HTMLInputElement>();
    dibujar({ ref: referencia });
    expect(referencia.current).toBe(input());
  });

  it('onChange recibe los archivos elegidos', async () => {
    const alCambiar = vi.fn();
    dibujar({ onChange: alCambiar, multiple: true });
    const a = new File(['a'], 'a.png', { type: 'image/png' });
    const b = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
    await userEvent.setup().upload(input(), [a, b]);
    expect(alCambiar).toHaveBeenCalledTimes(1);
    const evento = alCambiar.mock.calls[0]?.[0] as { target: HTMLInputElement };
    expect(Array.from(evento.target.files ?? [])).toEqual([a, b]);
  });

  it('el botón falso muestra el texto, es aria-hidden y no es un botón', () => {
    const { container } = dibujar();
    const falso = screen.getByText('Elegir imagen');
    expect(falso.tagName).toBe('SPAN');
    expect(falso).toHaveAttribute('aria-hidden', 'true');
    expect(falso).not.toHaveAttribute('role');
    expect(falso).not.toHaveAttribute('tabindex');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(container.querySelector('button')).toBeNull();
    // Ni el texto ni el ícono entran en el árbol de accesibilidad: el nombre del control es el de su etiqueta.
    expect(screen.queryByText('Elegir imagen', { ignore: '[aria-hidden="true"]' })).not.toBeInTheDocument();
    expect(input()).toHaveAccessibleName('Elegir una foto');
  });

  it('el ícono es decorativo (aria-hidden) en las dos variantes', () => {
    for (const icono of ['imagen', 'camara'] as const) {
      const { unmount } = dibujar({ icono });
      const falso = screen.getByText('Elegir imagen');
      const svg = falso.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      unmount();
    }
  });

  it('el input va antes que el botón falso en el DOM (los estilos peer-* lo exigen) y es hermano suyo', () => {
    dibujar();
    const falso = screen.getByText('Elegir imagen');
    expect(input().nextElementSibling).toBe(falso);
  });

  it('un input desactivado sigue siendo el input nativo desactivado', () => {
    dibujar({ disabled: true });
    expect(input()).toBeDisabled();
  });

  it('el texto del botón es el que se le pasa, sin cambiar la etiqueta del input', () => {
    dibujar({ texto: 'Abrir la cámara', icono: 'camara' });
    expect(screen.getByText('Abrir la cámara')).toBeInTheDocument();
    expect(input()).toHaveAccessibleName('Elegir una foto');
  });
});
