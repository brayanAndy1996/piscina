import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BarraDeAcciones } from './BarraDeAcciones';

// spec 021b, DT-27 («Varias barras a la vez»; pruebas no protegidas): `--alto-barra-acciones` en `<html>` vale el mayor alto entre las
// barras pegadas y solo se borra cuando ya no queda ninguna. jsdom no calcula estilos ni medidas: `getComputedStyle`, `offsetHeight` y
// `ResizeObserver` se simulan. Cada barra declara su posición y su alto con `data-posicion` y `data-alto`.

const VARIABLE = '--alto-barra-acciones';

/** Los observadores vivos, para avisar de un cambio de tamaño como lo haría el navegador. */
let observadores: Array<{ avisar: () => void; objetivos: Set<Element> }> = [];

class ResizeObserverSimulado {
  private readonly registro: { avisar: () => void; objetivos: Set<Element> };
  constructor(alAvisar: () => void) {
    this.registro = { avisar: alAvisar, objetivos: new Set() };
    observadores.push(this.registro);
  }
  observe(elemento: Element) {
    this.registro.objetivos.add(elemento);
  }
  unobserve(elemento: Element) {
    this.registro.objetivos.delete(elemento);
  }
  disconnect() {
    this.registro.objetivos.clear();
    observadores = observadores.filter((o) => o !== this.registro);
  }
}

function valor(): string {
  return document.documentElement.style.getPropertyValue(VARIABLE);
}

/** Avisa a los observadores que miran este elemento, como el cambio de tamaño del navegador. */
function cambiarAlto(barra: HTMLElement, alto: number, posicion: 'sticky' | 'static' = 'sticky') {
  barra.dataset['alto'] = String(alto);
  barra.dataset['posicion'] = posicion;
  // El observador mira el contenedor de la barra, que es el padre del `span` con los datos.
  const contenedor = barra.parentElement;
  act(() => {
    for (const observador of observadores) if (contenedor && observador.objetivos.has(contenedor)) observador.avisar();
  });
}

function barraDe(contenedor: HTMLElement, nombre: string): HTMLElement {
  const barra = contenedor.querySelector<HTMLElement>(`[data-barra="${nombre}"]`);
  if (!barra) throw new Error(`No hay barra ${nombre}`);
  return barra;
}

/** Una barra cuyo alto y posición simulados salen de sus `data-*`. */
function Barra({
  nombre,
  alto,
  posicion = 'sticky',
}: {
  nombre: string;
  alto: number;
  posicion?: 'sticky' | 'static';
}) {
  return (
    <BarraDeAcciones>
      <span data-barra={nombre} data-alto={alto} data-posicion={posicion} />
    </BarraDeAcciones>
  );
}

beforeEach(() => {
  observadores = [];
  document.documentElement.style.removeProperty(VARIABLE);
  vi.stubGlobal('ResizeObserver', ResizeObserverSimulado);
  // La barra es el padre del `span` con los datos: se leen de su primer hijo.
  const datos = (elemento: Element) => elemento.querySelector<HTMLElement>('[data-barra]');
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (elemento: Element) => ({ position: datos(elemento)?.dataset['posicion'] ?? 'static' }) as CSSStyleDeclaration,
  );
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return Number(datos(this)?.dataset['alto'] ?? 0);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty(VARIABLE);
});

describe('BarraDeAcciones y --alto-barra-acciones (DT-27)', () => {
  it('una barra pegada fija la variable con su alto más 8 px y la borra al desmontarse', () => {
    const { unmount } = render(<Barra nombre="a" alto={56} />);
    expect(valor()).toBe('64px');
    unmount();
    expect(valor()).toBe('');
  });

  it('una barra que no está pegada (tablet o PC) no fija la variable', () => {
    render(<Barra nombre="a" alto={56} posicion="static" />);
    expect(valor()).toBe('');
  });

  it('sigue el alto de la barra cuando cambia y borra la variable si deja de estar pegada', () => {
    const { container } = render(<Barra nombre="a" alto={56} />);
    expect(valor()).toBe('64px');
    cambiarAlto(barraDe(container, 'a'), 100);
    expect(valor()).toBe('108px');
    cambiarAlto(barraDe(container, 'a'), 100, 'static');
    expect(valor()).toBe('');
    cambiarAlto(barraDe(container, 'a'), 72, 'sticky');
    expect(valor()).toBe('80px');
  });

  it('con dos barras pegadas la variable vale la mayor', () => {
    const { container } = render(
      <>
        <Barra nombre="chica" alto={40} />
        <Barra nombre="grande" alto={120} />
      </>,
    );
    expect(valor()).toBe('128px');
    // El orden de montaje no importa: la mayor gana también si la mide después.
    cambiarAlto(barraDe(container, 'chica'), 60);
    expect(valor()).toBe('128px');
    cambiarAlto(barraDe(container, 'chica'), 200);
    expect(valor()).toBe('208px');
  });

  it('al desmontar la mayor, la variable pasa a la otra; al desmontar la última, se borra', () => {
    function Pantalla({ conGrande }: { conGrande: boolean }) {
      return (
        <>
          <Barra nombre="chica" alto={40} />
          {conGrande ? <Barra nombre="grande" alto={120} /> : null}
        </>
      );
    }
    const { rerender, unmount } = render(<Pantalla conGrande />);
    expect(valor()).toBe('128px');
    rerender(<Pantalla conGrande={false} />);
    expect(valor()).toBe('48px');
    unmount();
    expect(valor()).toBe('');
  });

  it('desmontar una barra no borra la variable mientras quede otra pegada', () => {
    function Pantalla({ conPrimera }: { conPrimera: boolean }) {
      return (
        <>
          {conPrimera ? <Barra nombre="primera" alto={50} /> : null}
          <Barra nombre="segunda" alto={50} />
        </>
      );
    }
    const { rerender, unmount } = render(<Pantalla conPrimera />);
    expect(valor()).toBe('58px');
    rerender(<Pantalla conPrimera={false} />);
    expect(valor()).toBe('58px');
    unmount();
    expect(valor()).toBe('');
  });

  it('una barra que se monta mientras otra se desmonta no deja la variable vacía', () => {
    function Pantalla({ cual }: { cual: 'a' | 'b' }) {
      return (
        <>
          <Barra nombre="fija" alto={30} />
          <Barra key={cual} nombre={cual} alto={cual === 'a' ? 90 : 70} />
        </>
      );
    }
    const { rerender } = render(<Pantalla cual="a" />);
    expect(valor()).toBe('98px');
    rerender(<Pantalla cual="b" />);
    expect(valor()).toBe('78px');
  });

  it('una barra que deja de estar pegada sale del registro y la otra queda sola', () => {
    const { container } = render(
      <>
        <Barra nombre="a" alto={40} />
        <Barra nombre="b" alto={120} />
      </>,
    );
    expect(valor()).toBe('128px');
    cambiarAlto(barraDe(container, 'b'), 120, 'static');
    expect(valor()).toBe('48px');
    cambiarAlto(barraDe(container, 'a'), 40, 'static');
    expect(valor()).toBe('');
  });

  it('recalcula al cambiar el ancho de la ventana', () => {
    const { container } = render(<Barra nombre="a" alto={56} />);
    expect(valor()).toBe('64px');
    barraDe(container, 'a').dataset['posicion'] = 'static';
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(valor()).toBe('');
  });
});
