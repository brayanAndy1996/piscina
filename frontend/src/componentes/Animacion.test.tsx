import { formatearSoles } from '@aquagestion/contratos';
import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MontoAnimado, usePrefiereMenosMovimiento } from './ui';

// Spec 021, criterio 48 (pruebas no protegidas): `MontoAnimado` (criterio 15) y el movimiento reducido (criterio 36), con y sin la preferencia.
// Sin `matchMedia` (jsdom) cuenta como movimiento reducido. Las animaciones de CSS (entrar, pop, latido…) se prueban en el navegador, en
// `e2e/pruebas/diseno.spec.ts`.

/** Simula la preferencia del sistema: `reducir` es el valor inicial de `prefers-reduced-motion: reduce`; `cambiar` la mueve y avisa a quien escucha. */
function simularPreferencia(reducir: boolean) {
  const escuchas = new Set<(evento: { matches: boolean }) => void>();
  const consulta = {
    matches: reducir,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: (_tipo: string, escucha: (evento: { matches: boolean }) => void) => escuchas.add(escucha),
    removeEventListener: (_tipo: string, escucha: (evento: { matches: boolean }) => void) => escuchas.delete(escucha),
    addListener: (escucha: (evento: { matches: boolean }) => void) => escuchas.add(escucha),
    removeListener: (escucha: (evento: { matches: boolean }) => void) => escuchas.delete(escucha),
    dispatchEvent: () => true,
  };
  const matchMedia = vi.fn<(texto: string) => typeof consulta>(() => consulta);
  vi.stubGlobal('matchMedia', matchMedia);
  return {
    matchMedia,
    cambiar(valor: boolean) {
      consulta.matches = valor;
      act(() => {
        for (const escucha of [...escuchas]) escucha({ matches: valor });
      });
    },
  };
}

/** Los elementos que no tienen hijos y cuyo texto es exactamente `texto` (lo que ve y lee una persona). */
function conTexto(contenedor: HTMLElement, texto: string): Element[] {
  return [...contenedor.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent === texto);
}

/** Pasa el tiempo falso en pasos, dentro de `act`, y entrega el contenedor tras cada paso. */
function avanzar(milisegundos: number, alCadaPaso?: () => void, paso = 16) {
  for (let transcurrido = 0; transcurrido < milisegundos; transcurrido += paso) {
    act(() => {
      vi.advanceTimersByTime(paso);
    });
    alCadaPaso?.();
  }
}

/** El número de «S/ 1,240.50» como céntimos enteros, solo para comparar en la prueba. */
function centimosDe(texto: string): number {
  return Number(texto.replace('S/ ', '').replace(/,/g, '').replace('.', ''));
}

function Sonda() {
  return <p>{usePrefiereMenosMovimiento() ? 'reducido' : 'normal'}</p>;
}

describe('usePrefiereMenosMovimiento (criterio 36)', () => {
  it('sin matchMedia (jsdom) cuenta como movimiento reducido', () => {
    expect(typeof window.matchMedia).not.toBe('function');
    const { container } = render(<Sonda />);
    expect(container).toHaveTextContent('reducido');
  });

  it('con la preferencia de menos movimiento, es reducido', () => {
    simularPreferencia(true);
    const { container } = render(<Sonda />);
    expect(container).toHaveTextContent('reducido');
  });

  it('sin la preferencia, no es reducido', () => {
    simularPreferencia(false);
    const { container } = render(<Sonda />);
    expect(container).toHaveTextContent('normal');
  });

  it('si la preferencia cambia mientras la página está abierta, el cambio se refleja en los dos sentidos', () => {
    const preferencia = simularPreferencia(false);
    const { container } = render(<Sonda />);
    expect(container).toHaveTextContent('normal');
    preferencia.cambiar(true);
    expect(container).toHaveTextContent('reducido');
    preferencia.cambiar(false);
    expect(container).toHaveTextContent('normal');
  });

  it('lee la consulta `prefers-reduced-motion: reduce`', () => {
    const preferencia = simularPreferencia(false);
    render(<Sonda />);
    expect(preferencia.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
  });
});

describe('MontoAnimado con movimiento reducido (criterios 15 y 36)', () => {
  it('sin matchMedia muestra el valor final desde el primer dibujo, en un solo elemento y sin partes ocultas', () => {
    const { container } = render(<MontoAnimado monto="1240.00" />);
    expect(container).toHaveTextContent('S/ 1,240.00');
    expect(container.textContent).toBe('S/ 1,240.00');
    expect(conTexto(container, 'S/ 1,240.00')).toHaveLength(1);
    expect(container.querySelector('[aria-hidden]')).toBeNull();
  });

  it('con la preferencia de menos movimiento muestra el valor final desde el primer dibujo y nunca cuenta', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    simularPreferencia(true);
    const { container, rerender } = render(<MontoAnimado monto="1240.00" />);
    expect(container.textContent).toBe('S/ 1,240.00');
    expect(container.querySelector('[aria-hidden]')).toBeNull();
    // Si el monto cambia, también salta directo al valor nuevo.
    rerender(<MontoAnimado monto="80.50" />);
    expect(container.textContent).toBe('S/ 80.50');
    avanzar(700, () => {
      expect(container.textContent).toBe('S/ 80.50');
      expect(container.querySelector('[aria-hidden]')).toBeNull();
    });
  });
});

describe('MontoAnimado sin la preferencia: cuenta hasta el monto en 500 ms (criterio 15)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    simularPreferencia(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('empieza en cero, sube sin pasarse y termina en el valor final, en un solo elemento', () => {
    const { container } = render(<MontoAnimado monto="1240.10" />);
    const final = 'S/ 1,240.10';
    // Al aparecer: lo que se ve es el cero y es `aria-hidden`; el valor final está para los lectores de pantalla.
    const visible = container.querySelector('[aria-hidden="true"]');
    expect(visible).not.toBeNull();
    expect(visible).toHaveTextContent('S/ 0.00');
    expect(conTexto(container, final)).toHaveLength(1);
    expect(conTexto(container, final)[0]!.closest('[aria-hidden="true"]')).toBeNull();

    const vistos: number[] = [];
    avanzar(500, () => {
      // En ningún momento hay dos elementos con el texto final.
      expect(conTexto(container, final).length).toBeLessThanOrEqual(1);
      const cifra = container.querySelector('[aria-hidden="true"]');
      if (cifra) {
        expect(cifra.textContent).toMatch(/^S\/ \d{1,3}(,\d{3})*\.\d{2}$/);
        vistos.push(centimosDe(cifra.textContent ?? ''));
      }
    });
    // Subió de a poco (hubo valores intermedios), sin bajar nunca y sin pasarse del final.
    expect(vistos.length).toBeGreaterThan(3);
    expect(vistos.some((v) => v > 0 && v < 124010)).toBe(true);
    for (let i = 1; i < vistos.length; i += 1) expect(vistos[i]!).toBeGreaterThanOrEqual(vistos[i - 1]!);
    expect(Math.max(...vistos)).toBeLessThanOrEqual(124010);

    avanzar(300);
    expect(container.textContent).toBe(final);
    expect(container.children).toHaveLength(1);
    expect(conTexto(container, final)).toHaveLength(1);
    expect(container.querySelector('[aria-hidden]')).toBeNull();
  });

  it('a mitad del conteo todavía no muestra el valor final a quien lo ve', () => {
    const { container } = render(<MontoAnimado monto="1000.00" />);
    avanzar(160);
    const cifra = container.querySelector('[aria-hidden="true"]');
    expect(cifra).not.toBeNull();
    expect(cifra?.textContent).not.toBe('S/ 1,000.00');
    expect(cifra?.textContent).not.toBe('S/ 0.00');
  });

  it.each(['0.01', '0.10', '19.99', '1240.05', '99999.99', '1234567.89'])(
    'el monto %s termina exacto, con sus céntimos, como lo escribe formatearSoles (sin errores de coma flotante)',
    (monto) => {
      const { container } = render(<MontoAnimado monto={monto} />);
      avanzar(1000);
      expect(container.textContent).toBe(formatearSoles(monto));
      expect(container.children).toHaveLength(1);
      expect(container.querySelector('[aria-hidden]')).toBeNull();
    },
  );

  it('si el monto cambia mientras cuenta, sigue hacia el valor nuevo y termina en él, sin duplicar textos', () => {
    const { container, rerender } = render(<MontoAnimado monto="1000.00" />);
    avanzar(250);
    rerender(<MontoAnimado monto="250.00" />);
    avanzar(1000, () => {
      expect(conTexto(container, 'S/ 250.00').length).toBeLessThanOrEqual(1);
      expect(container.textContent).not.toContain('NaN');
    });
    expect(container.textContent).toBe('S/ 250.00');
    expect(container.children).toHaveLength(1);
    expect(container.querySelector('[aria-hidden]')).toBeNull();
  });

  it('un monto nuevo después de terminar vuelve a contar desde el valor anterior hasta el nuevo', () => {
    const { container, rerender } = render(<MontoAnimado monto="100.00" />);
    avanzar(700);
    expect(container.textContent).toBe('S/ 100.00');
    rerender(<MontoAnimado monto="300.00" />);
    avanzar(100);
    const cifra = container.querySelector('[aria-hidden="true"]');
    expect(cifra).not.toBeNull();
    // Cuenta desde donde estaba (100), no desde cero: nunca baja de 100.
    expect(centimosDe(cifra?.textContent ?? '')).toBeGreaterThanOrEqual(10000);
    avanzar(700);
    expect(container.textContent).toBe('S/ 300.00');
    expect(container.querySelector('[aria-hidden]')).toBeNull();
  });

  it('en modo estricto (efectos dos veces) termina igual: un solo elemento con el valor final', () => {
    const { container } = render(
      <StrictMode>
        <MontoAnimado monto="1240.00" />
      </StrictMode>,
    );
    avanzar(1000, () => {
      expect(conTexto(container, 'S/ 1,240.00').length).toBeLessThanOrEqual(1);
    });
    expect(container.textContent).toBe('S/ 1,240.00');
    expect(container.children).toHaveLength(1);
    expect(container.querySelector('[aria-hidden]')).toBeNull();
  });

  it('si mientras cuenta se pide menos movimiento, pasa al valor final de inmediato', () => {
    vi.unstubAllGlobals();
    const preferencia = simularPreferencia(false);
    const { container } = render(<MontoAnimado monto="1240.00" />);
    avanzar(100);
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    preferencia.cambiar(true);
    expect(container.textContent).toBe('S/ 1,240.00');
    expect(container.querySelector('[aria-hidden]')).toBeNull();
  });

  it('el valor final está para los lectores de pantalla desde el primer dibujo', () => {
    const { container } = render(<MontoAnimado monto="75.00" />);
    const leido = conTexto(container, 'S/ 75.00');
    expect(leido).toHaveLength(1);
    expect(leido[0]!.closest('[aria-hidden="true"]')).toBeNull();
  });
});
