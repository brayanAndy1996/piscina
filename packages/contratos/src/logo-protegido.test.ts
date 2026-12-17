// spec: 022-logo-academia (pruebas protegidas)
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Contratos públicos de la 022a (criterios 6, 11 y 13), cargados con importación dinámica: antes de implementarlos la prueba falla con un mensaje claro y no con un error de tipos.
//   - `logo.ts`: `LOGO_TIPOS` = ['image/jpeg', 'image/png'], `LOGO_TAMANO_MAXIMO` = 5 242 880, `LOGO_LADO_MINIMO` = 100, `LOGO_LADO_MAXIMO` = 8000, `LOGO_PIXELES_MAXIMOS` = 40 000 000, `LOGO_LADO_GUARDADO` = 512
//     (los cuatro primeros valen lo mismo que los de `fotos.ts`).
//   - `logoAcademiaSchema` = `z.strictObject({ ancho: entero 1..512, alto: entero 1..512, actualizadoEn: fecha ISO })`; `respuestaLogoSchema` = `z.strictObject({ logo: logoAcademiaSchema.nullable() })`.
//   - El paquete los reexporta desde su índice (`@aquagestion/contratos`).

interface Resultado {
  success: boolean;
  data?: unknown;
}
interface Esquema {
  safeParse(valor: unknown): Resultado;
}

async function cargar(archivo: string, exportaciones: readonly string[]): Promise<Record<string, unknown>> {
  const ruta = fileURLToPath(new URL(`./${archivo}`, import.meta.url));
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 022a: no se pudo cargar "packages/contratos/src/${archivo}" (${motivo}).`,
      { cause: error },
    );
  }
  for (const nombre of exportaciones) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 022a: "packages/contratos/src/${archivo}" no exporta ${nombre}.`);
    }
  }
  return modulo;
}

const esquema = async (nombre: string): Promise<Esquema> => (await cargar('logo.ts', [nombre]))[nombre] as Esquema;
const ahora = '2026-03-02T15:04:05.000Z';

describe('constantes del logo (criterio 6)', () => {
  it('logo.ts exporta los tipos, el tamaño, los límites de lado y de píxeles y el lado guardado', async () => {
    const modulo = await cargar('logo.ts', [
      'LOGO_TIPOS',
      'LOGO_TAMANO_MAXIMO',
      'LOGO_LADO_MINIMO',
      'LOGO_LADO_MAXIMO',
      'LOGO_PIXELES_MAXIMOS',
      'LOGO_LADO_GUARDADO',
    ]);

    expect(modulo['LOGO_TIPOS']).toEqual(['image/jpeg', 'image/png']);
    expect(modulo['LOGO_TAMANO_MAXIMO']).toBe(5_242_880);
    expect(modulo['LOGO_LADO_MINIMO']).toBe(100);
    expect(modulo['LOGO_LADO_MAXIMO']).toBe(8000);
    expect(modulo['LOGO_PIXELES_MAXIMOS']).toBe(40_000_000);
    expect(modulo['LOGO_LADO_GUARDADO']).toBe(512);
  });

  it('los cuatro primeros valen lo mismo que los de la foto, porque el lector binario es el mismo', async () => {
    const logo = await cargar('logo.ts', [
      'LOGO_TIPOS',
      'LOGO_TAMANO_MAXIMO',
      'LOGO_LADO_MINIMO',
      'LOGO_LADO_MAXIMO',
      'LOGO_PIXELES_MAXIMOS',
    ]);
    const foto = await cargar('fotos.ts', [
      'FOTO_TIPOS',
      'FOTO_TAMANO_MAXIMO',
      'FOTO_LADO_MINIMO',
      'FOTO_LADO_MAXIMO',
      'FOTO_PIXELES_MAXIMOS',
    ]);

    expect(logo['LOGO_TIPOS']).toEqual(foto['FOTO_TIPOS']);
    expect(logo['LOGO_TAMANO_MAXIMO']).toBe(foto['FOTO_TAMANO_MAXIMO']);
    expect(logo['LOGO_LADO_MINIMO']).toBe(foto['FOTO_LADO_MINIMO']);
    expect(logo['LOGO_LADO_MAXIMO']).toBe(foto['FOTO_LADO_MAXIMO']);
    expect(logo['LOGO_PIXELES_MAXIMOS']).toBe(foto['FOTO_PIXELES_MAXIMOS']);
  });

  it('el paquete los reexporta desde su índice, con los dos esquemas', async () => {
    const indice = await cargar('index.ts', [
      'LOGO_TIPOS',
      'LOGO_TAMANO_MAXIMO',
      'LOGO_LADO_MINIMO',
      'LOGO_LADO_MAXIMO',
      'LOGO_PIXELES_MAXIMOS',
      'LOGO_LADO_GUARDADO',
      'logoAcademiaSchema',
      'respuestaLogoSchema',
    ]);

    expect(indice['LOGO_LADO_GUARDADO']).toBe(512);
  });
});

describe('logoAcademiaSchema (criterio 11)', () => {
  const valido = { ancho: 512, alto: 256, actualizadoEn: ahora };

  it('acepta ancho y alto enteros de 1 a 512 y una fecha ISO 8601', async () => {
    const schema = await esquema('logoAcademiaSchema');

    for (const [ancho, alto] of [
      [1, 1],
      [512, 512],
      [6, 512],
      [512, 6],
      [300, 200],
    ] as const) {
      expect(schema.safeParse({ ...valido, ancho, alto }).success, `${ancho} × ${alto}`).toBe(true);
    }
    expect(schema.safeParse(valido).success).toBe(true);
  });

  it('rechaza ancho o alto fuera de 1 a 512, no enteros o que no son números', async () => {
    const schema = await esquema('logoAcademiaSchema');

    for (const malo of [0, -1, 513, 1000, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '300', null, undefined]) {
      expect(schema.safeParse({ ...valido, ancho: malo }).success, `ancho ${String(malo)}`).toBe(false);
      expect(schema.safeParse({ ...valido, alto: malo }).success, `alto ${String(malo)}`).toBe(false);
    }
  });

  it('rechaza una fecha que no es ISO 8601 o falta', async () => {
    const schema = await esquema('logoAcademiaSchema');

    for (const mala of ['ayer', '', '02/03/2026', 1_772_464_000_000, null, undefined]) {
      expect(schema.safeParse({ ...valido, actualizadoEn: mala }).success, String(mala)).toBe(false);
    }
  });

  it('es estricto: rechaza cualquier clave de más (id de la academia, clave, versión, bytes) y la falta de una', async () => {
    const schema = await esquema('logoAcademiaSchema');

    for (const extra of ['academiaId', 'clave', 'version', 'bytes', 'actualizadoPor', 'tieneLogo']) {
      expect(schema.safeParse({ ...valido, [extra]: 'x' }).success, extra).toBe(false);
    }
    for (const falta of ['ancho', 'alto', 'actualizadoEn']) {
      const sin: Record<string, unknown> = { ...valido };
      delete sin[falta];
      expect(schema.safeParse(sin).success, `sin ${falta}`).toBe(false);
    }
  });
});

describe('respuestaLogoSchema (criterios 11 y 13)', () => {
  it('acepta un logo y acepta logo nulo (sin logo)', async () => {
    const schema = await esquema('respuestaLogoSchema');

    expect(schema.safeParse({ logo: { ancho: 300, alto: 200, actualizadoEn: ahora } }).success).toBe(true);
    expect(schema.safeParse({ logo: null }).success).toBe(true);
  });

  it('exige la clave logo (ni el objeto vacío ni undefined) y rechaza lo que no sea un logo', async () => {
    const schema = await esquema('respuestaLogoSchema');

    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse({ logo: undefined }).success).toBe(false);
    expect(schema.safeParse({ logo: {} }).success).toBe(false);
    expect(schema.safeParse({ logo: 'x' }).success).toBe(false);
    expect(schema.safeParse(null).success).toBe(false);
    expect(schema.safeParse({ logo: { ancho: 600, alto: 200, actualizadoEn: ahora } }).success).toBe(false);
  });

  it('es estricto: rechaza claves de más en la respuesta y dentro del logo', async () => {
    const schema = await esquema('respuestaLogoSchema');
    const logo = { ancho: 300, alto: 200, actualizadoEn: ahora };

    expect(schema.safeParse({ logo, academiaId: 'x' }).success).toBe(false);
    expect(schema.safeParse({ logo: null, extra: 1 }).success).toBe(false);
    expect(schema.safeParse({ logo: { ...logo, clave: 'academias/x/logo/logo-1.png' } }).success).toBe(false);
    expect(schema.safeParse({ logo: { ...logo, version: 'x', bytes: 10 } }).success).toBe(false);
  });
});
