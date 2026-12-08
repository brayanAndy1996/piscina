import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BarraDeAcciones } from './BarraDeAcciones';
import { Anillo, BarraDeProgreso } from './progreso';
import { IconoResultado } from './ui';

// Spec 021, criterios 14, 16 y 18 (pruebas no protegidas): lo que los componentes de la base visual dicen a los lectores de pantalla.
// jsdom no aplica CSS: la posición fija de `BarraDeAcciones` y las animaciones se ven en el navegador (`e2e/pruebas/diseno.spec.ts`).

describe('Anillo (criterio 14)', () => {
  it('es una imagen con el nombre «Usó {valor} de {total}» y el valor en texto en el centro', () => {
    const { container } = render(<Anillo valor={8} total={12} />);
    expect(screen.getByRole('img', { name: 'Usó 8 de 12' })).toBeInTheDocument();
    expect(container).toHaveTextContent('8/12');
  });

  it('acepta un nombre y un texto propios', () => {
    const { container } = render(<Anillo valor={3} total={4} nombre="Clases usadas del mes" texto="75 %" />);
    expect(screen.getByRole('img', { name: 'Clases usadas del mes' })).toBeInTheDocument();
    expect(container).toHaveTextContent('75 %');
  });

  it('con un total de cero no falla y el anillo queda vacío', () => {
    const { container } = render(<Anillo valor={5} total={0} />);
    expect(screen.getByRole('img', { name: 'Usó 5 de 0' })).toBeInTheDocument();
    const relleno = container.querySelectorAll('circle')[1]!;
    expect(Number(relleno.getAttribute('stroke-dashoffset'))).toBeCloseTo(
      Number(relleno.getAttribute('stroke-dasharray')),
    );
  });
});

describe('BarraDeProgreso (criterio 14)', () => {
  it('es una barra de progreso con el nombre de lo que mide y sus valores de 0 a 100', () => {
    render(<BarraDeProgreso porcentaje={70} etiqueta="Efectivo" />);
    const barra = screen.getByRole('progressbar', { name: 'Efectivo' });
    expect(barra).toHaveAttribute('aria-valuemin', '0');
    expect(barra).toHaveAttribute('aria-valuemax', '100');
    expect(barra).toHaveAttribute('aria-valuenow', '70');
    expect(screen.getByText('70 %')).toBeInTheDocument();
  });

  it('el valor queda entre 0 y 100 y redondeado; un valor que no es número cuenta como 0', () => {
    const { rerender } = render(<BarraDeProgreso porcentaje={140} etiqueta="Yape" />);
    expect(screen.getByRole('progressbar', { name: 'Yape' })).toHaveAttribute('aria-valuenow', '100');
    rerender(<BarraDeProgreso porcentaje={-5} etiqueta="Yape" />);
    expect(screen.getByRole('progressbar', { name: 'Yape' })).toHaveAttribute('aria-valuenow', '0');
    rerender(<BarraDeProgreso porcentaje={33.6} etiqueta="Yape" />);
    expect(screen.getByRole('progressbar', { name: 'Yape' })).toHaveAttribute('aria-valuenow', '34');
    rerender(<BarraDeProgreso porcentaje={Number.NaN} etiqueta="Yape" />);
    expect(screen.getByRole('progressbar', { name: 'Yape' })).toHaveAttribute('aria-valuenow', '0');
  });

  it('muestra el texto que se le pasa en lugar del porcentaje', () => {
    render(<BarraDeProgreso porcentaje={50} etiqueta="Transferencia" texto="S/ 44.00" />);
    expect(screen.getByText('S/ 44.00')).toBeInTheDocument();
    expect(screen.queryByText('50 %')).not.toBeInTheDocument();
  });
});

describe('IconoResultado (criterio 16)', () => {
  it.each(['exito', 'error'] as const)(
    'el resultado «%s» es decorativo: está oculto a los lectores y no es una imagen con nombre',
    (tipo) => {
      const { container } = render(<IconoResultado tipo={tipo} />);
      expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(container).toHaveTextContent('');
    },
  );
});

describe('BarraDeAcciones (criterio 18)', () => {
  it('conserva a sus hijos en el mismo orden del DOM y los botones siguen siendo botones', () => {
    render(
      <main>
        <p>Contenido</p>
        <BarraDeAcciones>
          <button type="button">Guardar</button>
          <button type="button">Cancelar</button>
        </BarraDeAcciones>
      </main>,
    );
    const botones = within(screen.getByRole('main')).getAllByRole('button');
    expect(botones.map((b) => b.textContent)).toEqual(['Guardar', 'Cancelar']);
    expect(botones[0]!.parentElement).toBe(botones[1]!.parentElement);
    // Es el último elemento de su contenido: sigue al texto, no lo tapa.
    expect(
      screen.getByText('Contenido').compareDocumentPosition(botones[0]!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('no se imprime y suma la clase que se le pasa', () => {
    render(
      <BarraDeAcciones className="mt-6">
        <button type="button">Guardar</button>
      </BarraDeAcciones>,
    );
    const barra = screen.getByRole('button', { name: 'Guardar' }).parentElement!;
    expect(barra).toHaveClass('print:hidden', 'mt-6');
  });
});
