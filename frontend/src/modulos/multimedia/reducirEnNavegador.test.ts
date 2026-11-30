import { FOTO_TAMANO_MAXIMO } from '@aquagestion/contratos';
import { describe, expect, it, vi } from 'vitest';
import {
  escalarA,
  FotoNoSeAchica,
  hayQueAchicar,
  type ImagenDecodificada,
  LADO_MAXIMO_SIN_ACHICAR,
  type MotorDeImagen,
  prepararFoto,
} from './reducirEnNavegador';

// Spec 014a, criterio 28 y DT-11: la web achica en el navegador lo que pasa de 5 MB o de 4 000 píxeles de lado. El navegador real (decodificar y
// volver a codificar) se simula; lo que se prueba es la decisión y los intentos.

const archivo = (bytes: number) => new File([new Uint8Array(bytes)], 'foto.jpg', { type: 'image/jpeg' });

function imagen(ancho: number, alto: number): ImagenDecodificada {
  return { ancho, alto, fuente: {} as CanvasImageSource, liberar: vi.fn() };
}

function motor(decodificada: ImagenDecodificada | null, pesos: number[] = [1000]) {
  const codificar = vi.fn<MotorDeImagen['codificar']>(() => {
    const peso = pesos.shift() ?? 1000;
    return Promise.resolve(new Blob([new Uint8Array(peso)], { type: 'image/jpeg' }));
  });
  const simulado: MotorDeImagen = { decodificar: () => Promise.resolve(decodificada), codificar };
  return { simulado, codificar };
}

describe('hayQueAchicar', () => {
  it('no achica 5 242 880 bytes ni 4 000 píxeles; achica un byte o un píxel más', () => {
    expect(hayQueAchicar(FOTO_TAMANO_MAXIMO, { ancho: LADO_MAXIMO_SIN_ACHICAR, alto: 3000 })).toBe(false);
    expect(hayQueAchicar(FOTO_TAMANO_MAXIMO + 1, { ancho: 100, alto: 100 })).toBe(true);
    expect(hayQueAchicar(10, { ancho: LADO_MAXIMO_SIN_ACHICAR + 1, alto: 100 })).toBe(true);
    expect(hayQueAchicar(10, { ancho: 100, alto: LADO_MAXIMO_SIN_ACHICAR + 1 })).toBe(true);
  });

  it('sin dimensiones decide solo por el peso', () => {
    expect(hayQueAchicar(10, null)).toBe(false);
    expect(hayQueAchicar(FOTO_TAMANO_MAXIMO + 1, null)).toBe(true);
  });
});

describe('escalarA', () => {
  it('deja el lado mayor en el tamaño pedido y mantiene la proporción', () => {
    expect(escalarA({ ancho: 4800, alto: 3200 }, 2400)).toEqual({ ancho: 2400, alto: 1600 });
    expect(escalarA({ ancho: 3000, alto: 6000 }, 2400)).toEqual({ ancho: 1200, alto: 2400 });
  });

  it('no agranda y nunca deja un lado en cero', () => {
    expect(escalarA({ ancho: 800, alto: 600 }, 2400)).toEqual({ ancho: 800, alto: 600 });
    expect(escalarA({ ancho: 20000, alto: 2 }, 2400)).toEqual({ ancho: 2400, alto: 1 });
  });
});

describe('prepararFoto', () => {
  it('una foto que ya cabe se sube tal cual, sin volver a codificarla', async () => {
    const original = archivo(1000);
    const { simulado, codificar } = motor(imagen(3000, 2000));
    expect(await prepararFoto(original, simulado)).toBe(original);
    expect(codificar).not.toHaveBeenCalled();
  });

  it('una de más de 4 000 píxeles se achica a JPEG de 2 400 de lado mayor', async () => {
    const decodificada = imagen(4800, 3200);
    const { simulado, codificar } = motor(decodificada);
    const resultado = await prepararFoto(archivo(1000), simulado);
    expect(resultado.type).toBe('image/jpeg');
    expect(codificar).toHaveBeenCalledTimes(1);
    expect(codificar).toHaveBeenCalledWith(decodificada, 2400, 1600, 0.85);
    expect(decodificada.liberar).toHaveBeenCalledTimes(1);
  });

  it('una de más de 5 MB se achica aunque tenga pocos píxeles', async () => {
    const { simulado, codificar } = motor(imagen(3000, 2000));
    const resultado = await prepararFoto(archivo(FOTO_TAMANO_MAXIMO + 1), simulado);
    expect(codificar).toHaveBeenCalledTimes(1);
    expect(resultado.size).toBeLessThanOrEqual(FOTO_TAMANO_MAXIMO);
  });

  it('si el resultado aún pesa más de 5 MB, prueba un tamaño y una calidad menores', async () => {
    const { simulado, codificar } = motor(imagen(6000, 4000), [FOTO_TAMANO_MAXIMO + 1, 900]);
    const resultado = await prepararFoto(archivo(FOTO_TAMANO_MAXIMO + 10), simulado);
    expect(resultado.size).toBe(900);
    expect(codificar.mock.calls.map(([, ancho, , calidad]) => [ancho, calidad])).toEqual([
      [2400, 0.85],
      [1800, 0.75],
    ]);
  });

  it('si ningún intento deja la foto en 5 MB, falla y libera la imagen', async () => {
    const decodificada = imagen(6000, 4000);
    const { simulado } = motor(decodificada, [FOTO_TAMANO_MAXIMO + 1, FOTO_TAMANO_MAXIMO + 1, FOTO_TAMANO_MAXIMO + 1]);
    await expect(prepararFoto(archivo(FOTO_TAMANO_MAXIMO + 10), simulado)).rejects.toBeInstanceOf(FotoNoSeAchica);
    expect(decodificada.liberar).toHaveBeenCalledTimes(1);
  });

  it('si el navegador no puede leerla: la sube tal cual si cabe, y falla si pesa más de 5 MB', async () => {
    const chica = archivo(1000);
    expect(await prepararFoto(chica, motor(null).simulado)).toBe(chica);
    await expect(prepararFoto(archivo(FOTO_TAMANO_MAXIMO + 1), motor(null).simulado)).rejects.toBeInstanceOf(
      FotoNoSeAchica,
    );
  });
});
