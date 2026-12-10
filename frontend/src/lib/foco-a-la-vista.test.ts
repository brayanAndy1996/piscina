import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alinearPorArribaEnLaVentana, desplazamientoParaVerEntero, llevarALaVistaEnLaVentana } from './foco-a-la-vista';

// Entre 16 y 784 px de una ventana de 800 px (el margen de `scroll-padding`).
const ver = (top: number, bottom: number) =>
  desplazamientoParaVerEntero({ top, bottom, height: bottom - top }, 16, 784);

describe('desplazamientoParaVerEntero (DT-34 y DT-55 de 021c)', () => {
  it('no mueve nada si el control ya se ve entero', () => {
    expect(ver(100, 200)).toBe(0);
    expect(ver(16, 784)).toBe(0);
  });

  it('un control cortado por abajo se baja lo justo para verlo entero', () => {
    expect(ver(727, 823)).toBe(39);
  });

  it('un control cortado por arriba se sube lo justo', () => {
    expect(ver(-20, 60)).toBe(-36);
  });

  it('un control más alto que lo visible se alinea por arriba', () => {
    expect(ver(-100, 900)).toBe(-116);
    expect(ver(300, 1300)).toBe(284);
  });
});

// Spec 021e, criterio 202 (deuda (b) de la 021c): `llevarALaVistaEnLaVentana` y `alinearPorArribaEnLaVentana` con la ventana simulada. jsdom no calcula
// posiciones ni el `scroll-padding` de `<html>`, así que `getBoundingClientRect`, `innerHeight`, `getComputedStyle` y `window.scrollBy` se simulan.

describe('en la ventana (DT-71 de 021c)', () => {
  // La ventana mide 800 px; `scroll-padding` deja 16 px arriba (el marco) y 64 px abajo (la barra inferior): se ve entre 16 y 736 px.
  const ARRIBA = 16;
  const ABAJO = 800 - 64;

  let desplazar: ReturnType<typeof vi.fn>;
  let estilos: Map<Element, Record<string, string>>;

  beforeEach(() => {
    desplazar = vi.fn();
    estilos = new Map();
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('scrollBy', desplazar);
    const original = window.getComputedStyle.bind(window);
    vi.stubGlobal('getComputedStyle', (elemento: Element, pseudo?: string | null) => {
      if (elemento === document.documentElement) {
        return {
          position: 'static',
          overflowY: 'visible',
          scrollPaddingTop: `${ARRIBA}px`,
          scrollPaddingBottom: '64px',
        };
      }
      const propio = estilos.get(elemento);
      return propio ? { position: 'static', overflowY: 'visible', ...propio } : original(elemento, pseudo);
    });
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Un control dentro de `<body>`, con la caja que tiene en la ventana. */
  function control(top: number, bottom: number): HTMLButtonElement {
    const boton = document.createElement('button');
    document.body.append(boton);
    vi.spyOn(boton, 'getBoundingClientRect').mockReturnValue({
      top,
      bottom,
      height: bottom - top,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: top,
      toJSON: () => ({}),
    });
    return boton;
  }

  describe('llevarALaVistaEnLaVentana', () => {
    it('no mueve la ventana si el control ya se ve entero', () => {
      llevarALaVistaEnLaVentana(control(100, 150));
      llevarALaVistaEnLaVentana(control(ARRIBA, ABAJO));
      expect(desplazar).not.toHaveBeenCalled();
    });

    it('un control tapado por la barra de abajo se sube lo justo, al instante', () => {
      llevarALaVistaEnLaVentana(control(700, 760));
      expect(desplazar).toHaveBeenCalledTimes(1);
      expect(desplazar).toHaveBeenCalledWith({ top: 24, behavior: 'instant' });
    });

    it('un control que queda abajo de la ventana se baja hasta verlo entero', () => {
      llevarALaVistaEnLaVentana(control(790, 836));
      expect(desplazar).toHaveBeenCalledWith({ top: 100, behavior: 'instant' });
    });

    it('un control arriba de la ventana se sube lo justo', () => {
      llevarALaVistaEnLaVentana(control(-20, 30));
      expect(desplazar).toHaveBeenCalledWith({ top: -36, behavior: 'instant' });
    });

    it('un control cortado apenas por el margen de arriba se mueve ese tramo', () => {
      llevarALaVistaEnLaVentana(control(10, 60));
      expect(desplazar).toHaveBeenCalledWith({ top: -6, behavior: 'instant' });
    });

    it('un desajuste menor de 1 px no mueve nada', () => {
      llevarALaVistaEnLaVentana(control(ABAJO - 50, ABAJO + 0.4));
      expect(desplazar).not.toHaveBeenCalled();
    });

    it('no actúa si el control está dentro de un contenedor fijo (por ejemplo, un diálogo)', () => {
      const contenedor = document.createElement('div');
      document.body.append(contenedor);
      estilos.set(contenedor, { position: 'fixed' });
      const boton = control(700, 760);
      contenedor.append(boton);
      llevarALaVistaEnLaVentana(boton);
      expect(desplazar).not.toHaveBeenCalled();
    });

    it('no actúa si el control está dentro de un contenedor con su propio desplazamiento', () => {
      const contenedor = document.createElement('div');
      document.body.append(contenedor);
      estilos.set(contenedor, { overflowY: 'auto' });
      Object.defineProperty(contenedor, 'scrollHeight', { value: 900 });
      Object.defineProperty(contenedor, 'clientHeight', { value: 300 });
      const boton = control(700, 760);
      contenedor.append(boton);
      llevarALaVistaEnLaVentana(boton);
      expect(desplazar).not.toHaveBeenCalled();
    });
  });

  describe('alinearPorArribaEnLaVentana', () => {
    it('deja el borde de arriba justo debajo del margen de arriba', () => {
      alinearPorArribaEnLaVentana(control(300, 500));
      expect(desplazar).toHaveBeenCalledWith({ top: 284, behavior: 'instant' });
    });

    it('si la sección está arriba del margen, sube la ventana', () => {
      alinearPorArribaEnLaVentana(control(-100, 100));
      expect(desplazar).toHaveBeenCalledWith({ top: -116, behavior: 'instant' });
    });

    it('si la sección es más alta que la ventana, igual alinea su comienzo', () => {
      alinearPorArribaEnLaVentana(control(500, 2500));
      expect(desplazar).toHaveBeenCalledWith({ top: 484, behavior: 'instant' });
    });

    it('no mueve nada si ya está alineada (menos de 1 px de diferencia)', () => {
      alinearPorArribaEnLaVentana(control(ARRIBA, 400));
      alinearPorArribaEnLaVentana(control(ARRIBA + 0.5, 400));
      expect(desplazar).not.toHaveBeenCalled();
    });
  });
});
