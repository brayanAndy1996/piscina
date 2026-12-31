import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  aparienciaPublicaSchema,
  COLOR_FONDO,
  COLOR_POR_DEFECTO,
  colorDeBotonesLegible,
  colorDeEncabezadosLegible,
  FONDO_LADO_GUARDADO,
  respuestaAparienciaSchema,
  tonoDeHover,
  tonoLegibleMasCercano,
} from './apariencia';

const estilos = readFileSync(
  fileURLToPath(new URL('../../../frontend/src/estilos.css', import.meta.url)),
  'utf8',
).toLowerCase();
const token = (nombre: string): string | undefined => new RegExp(`--${nombre}:\\s*(#[0-9a-f]{6});`).exec(estilos)?.[1];

describe('048: las constantes son las de estilos.css', () => {
  it('el color por defecto, el fondo liso y el hover de hoy', () => {
    expect(token('color-aqua-profundo')).toBe(COLOR_POR_DEFECTO.botones);
    expect(token('color-aqua-profundo')).toBe(COLOR_POR_DEFECTO.encabezados);
    expect(token('color-fondo')).toBe(COLOR_FONDO);
    expect(token('color-aqua-oscuro')).toBe(tonoDeHover(COLOR_POR_DEFECTO.botones));
  });
});

describe('048 criterio 4: tonoDeHover', () => {
  it.each([
    ['#0b7a7e', '#08575a'],
    ['#000000', '#000000'],
    ['#ffffff', '#b6b6b6'],
    ['#6E6E6E', '#4f4f4f'],
  ])('%s con el cursor encima es %s', (color, esperado) => {
    expect(tonoDeHover(color)).toBe(esperado);
  });
});

describe('048 criterio 18c: tonoLegibleMasCercano', () => {
  it('un color que ya se lee queda igual, en minúsculas', () => {
    expect(tonoLegibleMasCercano('#0B7A7E', colorDeBotonesLegible)).toBe('#0b7a7e');
  });

  it('el primer tono más oscuro que pasa, multiplicando los tres canales por el mismo factor', () => {
    // #777777 por 0,99 es #767676, que ya se lee como encabezado.
    expect(tonoLegibleMasCercano('#777777', colorDeEncabezadosLegible)).toBe('#767676');
    expect(tonoLegibleMasCercano('#6f6f6f', colorDeBotonesLegible)).toBe('#6e6e6e');
  });

  it('el blanco se oscurece hasta que se lee, y lo devuelto cumple la regla', () => {
    for (const legible of [colorDeBotonesLegible, colorDeEncabezadosLegible]) {
      const tono = tonoLegibleMasCercano('#ffffff', legible);

      expect(legible(tono)).toBe(true);
      expect(tono).toMatch(/^#[0-9a-f]{6}$/);
      expect(tono).not.toBe('#000000');
    }
  });

  it('si nada pasa, termina en el negro', () => {
    expect(tonoLegibleMasCercano('#ffffff', (color) => color === '#000000')).toBe('#000000');
  });
});

describe('048b criterios 22 y 34: las imágenes de fondo en los contratos', () => {
  const version = '3f2a1b60-9d4e-4c57-8a1f-0b6f2f7a9c11';
  const fondo = { ancho: FONDO_LADO_GUARDADO, alto: 1, version, actualizadoEn: '2026-12-31T15:00:00.000Z' };
  const sinColores = { colorBotones: null, colorEncabezados: null };

  it('la respuesta de la plataforma trae las dos formas, cada una con sus medidas o en null', () => {
    const respuesta = { ...sinColores, fondos: { escritorio: fondo, celular: null } };

    expect(respuestaAparienciaSchema.parse(respuesta)).toEqual(respuesta);
    for (const fondos of [{ escritorio: fondo }, { escritorio: { ...fondo, clave: 'x' }, celular: null }]) {
      expect(respuestaAparienciaSchema.safeParse({ ...sinColores, fondos }).success).toBe(false);
    }
    expect(
      respuestaAparienciaSchema.safeParse({
        ...sinColores,
        fondos: { escritorio: { ...fondo, ancho: 1921 }, celular: null },
      }).success,
    ).toBe(false);
  });

  it('la página pública trae solo la versión de cada imagen que existe', () => {
    for (const apariencia of [{ fondos: { escritorio: version } }, { fondos: { celular: version } }]) {
      expect(aparienciaPublicaSchema.parse(apariencia)).toEqual(apariencia);
    }
    for (const apariencia of [{ fondos: { escritorio: fondo } }, { fondos: { escritorio: null } }]) {
      expect(aparienciaPublicaSchema.safeParse(apariencia).success).toBe(false);
    }
  });
});
