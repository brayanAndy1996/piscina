import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import type { AlmacenArchivos } from '../../infraestructura/almacen-archivos';
import { leerImagenDelQr } from './qr-yape.lectura';

// Lote 037b, ataque ronda 1 (falla 3): el QR se cambia entre la lectura de la clave y la del archivo. No protegida.

const ACADEMIA = '00000000-0000-4000-8000-000000000001';

function preparar(archivos: Record<string, string>, claves: (string | null)[]) {
  const leer = vi.fn((_academiaId: string, clave: string) => {
    const contenido = archivos[clave];
    return contenido === undefined
      ? Promise.reject(new Error(`no existe ${clave}`))
      : Promise.resolve(Buffer.from(contenido));
  });
  const warn = vi.fn();
  const leerClave = vi.fn(() => Promise.resolve(claves.shift() ?? null));
  const dependencias = { almacen: { leer } as unknown as AlmacenArchivos, registro: { warn } as unknown as PinoLogger };
  return { pedir: () => leerImagenDelQr(dependencias, ACADEMIA, leerClave), leer, leerClave, warn };
}

describe('leerImagenDelQr', () => {
  it('con el archivo en su sitio lee la clave y el archivo una sola vez', async () => {
    const caso = preparar({ a: 'A' }, ['a', 'a']);
    expect((await caso.pedir()).toString()).toBe('A');
    expect(caso.leerClave).toHaveBeenCalledTimes(1);
  });

  it('si el QR cambió entre las dos lecturas, sirve el nuevo y no avisa', async () => {
    const caso = preparar({ b: 'B' }, ['a', 'b']);
    expect((await caso.pedir()).toString()).toBe('B');
    expect(caso.warn).not.toHaveBeenCalled();
  });

  it('si lo quitaron entre las dos lecturas, es 404 sin aviso', async () => {
    const caso = preparar({}, ['a', null]);
    await expect(caso.pedir()).rejects.toMatchObject({ codigo: 'NO_ENCONTRADO' });
    expect(caso.warn).not.toHaveBeenCalled();
  });

  it('un archivo vigente ilegible es 404 con un solo aviso, sin la clave, y no se reintenta sin fin', async () => {
    const caso = preparar({}, ['clave-secreta', 'clave-secreta', 'clave-secreta']);
    await expect(caso.pedir()).rejects.toMatchObject({ codigo: 'NO_ENCONTRADO' });
    expect(caso.leer).toHaveBeenCalledTimes(1);
    expect(caso.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(caso.warn.mock.calls)).not.toContain('clave-secreta');
  });
});
