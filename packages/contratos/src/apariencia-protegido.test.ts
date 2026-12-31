// spec: 048-apariencia-academia (pruebas protegidas)
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Contratos públicos de la 048a (criterios 1, 2, 3 y la forma que ven la web en los criterios 10 y 11), cargados con importación dinámica: antes de implementarlos cada prueba falla con un mensaje claro.
//   - `apariencia.ts`: `COLOR_POR_DEFECTO` = { botones: '#0b7a7e', encabezados: '#0b7a7e' }, `COLOR_FONDO` = '#eef2f6', `CONTRASTE_MINIMO` = 4.5.
//   - `contraste(a, b)`: el de WCAG 2.1, sin redondear. `colorDeBotonesLegible(c)` (contra el blanco y contra el fondo liso) y `colorDeEncabezadosLegible(c)` (contra el blanco).
//   - `colorSchema`: `#` y seis hexadecimales; sale en minúsculas.
//   - `coloresDeAcademiaSchema` (entrada del `PUT`): estricto, `{ colorBotones: color | null, colorEncabezados: color | null }`, con la regla de contraste y el campo en el error.
//   - `coloresElegidosSchema` (la sesión) y `aparienciaPublicaSchema` (la página pública): `{ colorBotones?, colorEncabezados? }`.
//   - `academiaPublicaSchema.apariencia` y `usuarioSesionSchema.academia.apariencia`, opcionales.
//   - El índice del paquete los reexporta.

const MENSAJE_NO_SE_LEE = 'Con este color el texto no se lee. Elige uno más oscuro.';

interface Problema {
  path: (string | number)[];
  message: string;
}
interface Resultado {
  success: boolean;
  data?: unknown;
  error?: { issues: Problema[] };
}
interface Esquema {
  safeParse(valor: unknown): Resultado;
}
type Legible = (color: string) => boolean;

async function cargar(archivo: string, exportaciones: readonly string[]): Promise<Record<string, unknown>> {
  const ruta = fileURLToPath(new URL(`./${archivo}`, import.meta.url));
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 048a: no se pudo cargar "packages/contratos/src/${archivo}" (${motivo}).`,
      { cause: error },
    );
  }
  for (const nombre of exportaciones) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 048a: "packages/contratos/src/${archivo}" no exporta ${nombre}.`);
    }
  }
  return modulo;
}

const de = async <T>(nombre: string): Promise<T> => (await cargar('apariencia.ts', [nombre]))[nombre] as T;

/** El cuerpo del `PUT`: un color en un campo y `null` en el otro (para que solo se juzgue el que se prueba). */
const cuerpo = (campo: 'colorBotones' | 'colorEncabezados', valor: unknown) => ({
  colorBotones: null,
  colorEncabezados: null,
  [campo]: valor,
});

const problemasDe = (resultado: Resultado) =>
  (resultado.error?.issues ?? []).map((p) => ({ campo: p.path.join('.'), mensaje: p.message }));

/** Todo lo que el criterio 1 no acepta como color. */
const NO_SON_COLORES: [string, unknown][] = [
  ['tres dígitos', '#abc'],
  ['cuatro dígitos', '#abcd'],
  ['cinco dígitos', '#00000'],
  ['siete dígitos', '#0000000'],
  ['ocho dígitos', '#000000ff'],
  ['sin almohadilla', '000000'],
  ['dos almohadillas', '##000000'],
  ['espacio delante', ' #000000'],
  ['espacio detrás', '#000000 '],
  ['salto de línea detrás', '#000000\n'],
  ['salto de línea delante', '\n#000000'],
  ['tabulador detrás', '#000000\t'],
  ['byte nulo detrás', '#000000\u0000'],
  ['espacio de no separación', '#000000\u00a0'],
  ['un nombre', 'red'],
  ['rgb()', 'rgb(0,0,0)'],
  ['url()', 'url(https://ejemplo.test/x.png)'],
  ['var()', 'var(--color-aqua)'],
  ['con punto y coma', '#000000;'],
  ['otra declaración', '#000000;background:url(x)'],
  ['cierra la regla', '#000000}'],
  ['abre una etiqueta', '#000000"><script>'],
  ['letra fuera del hexadecimal', '#00000g'],
  ['almohadilla de ancho completo', '＃000000'],
  ['dígitos de ancho completo', '#００００００'],
  ['prefijo 0x', '0x000000'],
  ['vacío', ''],
  ['solo la almohadilla', '#'],
  ['un número', 0],
  ['otro número', 123456],
  ['un booleano', true],
  ['un objeto', { valor: '#000000' }],
  ['un arreglo', ['#000000']],
];

describe('constantes (criterios 2 y 3)', () => {
  it('el color por defecto es el aqua profundo, el fondo liso es el de la 021 y el contraste mínimo es 4,5', async () => {
    const modulo = await cargar('apariencia.ts', ['COLOR_POR_DEFECTO', 'COLOR_FONDO', 'CONTRASTE_MINIMO']);

    expect(modulo['COLOR_POR_DEFECTO']).toEqual({ botones: '#0b7a7e', encabezados: '#0b7a7e' });
    expect(modulo['COLOR_FONDO']).toBe('#eef2f6');
    expect(modulo['CONTRASTE_MINIMO']).toBe(4.5);
  });

  it('el índice del paquete reexporta las constantes, las funciones y los esquemas', async () => {
    await cargar('index.ts', [
      'COLOR_POR_DEFECTO',
      'COLOR_FONDO',
      'CONTRASTE_MINIMO',
      'contraste',
      'colorDeBotonesLegible',
      'colorDeEncabezadosLegible',
      'colorSchema',
      'coloresDeAcademiaSchema',
      'coloresElegidosSchema',
      'aparienciaPublicaSchema',
    ]);
  });
});

describe('criterio 1: el formato de un color', () => {
  it.each([
    ['#0b7a7e', '#0b7a7e'],
    ['#0B7A7E', '#0b7a7e'],
    ['#AbCdEf', '#abcdef'],
    ['#000000', '#000000'],
    ['#123456', '#123456'],
  ])('%s se acepta y sale como %s', async (entrada, salida) => {
    const esquema = await de<Esquema>('colorSchema');

    expect(esquema.safeParse(entrada)).toMatchObject({ success: true, data: salida });
  });

  it.each(NO_SON_COLORES)('colorSchema rechaza %s', async (_nombre, valor) => {
    const esquema = await de<Esquema>('colorSchema');

    expect(esquema.safeParse(valor).success).toBe(false);
  });

  describe.each(['colorBotones', 'colorEncabezados'] as const)('en el cuerpo del PUT, %s', (campo) => {
    it.each(NO_SON_COLORES)('rechaza %s y señala el campo', async (_nombre, valor) => {
      const esquema = await de<Esquema>('coloresDeAcademiaSchema');

      const resultado = esquema.safeParse(cuerpo(campo, valor));

      expect(resultado.success).toBe(false);
      expect(problemasDe(resultado).map((p) => p.campo)).toContain(campo);
    });
  });

  it('acepta los dos en null («por defecto») y uno solo elegido', async () => {
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    for (const valor of [
      { colorBotones: null, colorEncabezados: null },
      { colorBotones: '#0b7a7e', colorEncabezados: null },
      { colorBotones: null, colorEncabezados: '#767676' },
    ]) {
      expect(esquema.safeParse(valor), JSON.stringify(valor)).toMatchObject({ success: true, data: valor });
    }
  });

  it('las mayúsculas salen en minúsculas en los dos campos', async () => {
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    expect(esquema.safeParse({ colorBotones: '#0B7A7E', colorEncabezados: '#DC2626' })).toMatchObject({
      success: true,
      data: { colorBotones: '#0b7a7e', colorEncabezados: '#dc2626' },
    });
  });

  it.each([
    ['falta colorBotones', { colorEncabezados: null }, 'colorBotones'],
    ['falta colorEncabezados', { colorBotones: null }, 'colorEncabezados'],
    ['colorBotones es undefined', { colorBotones: undefined, colorEncabezados: null }, 'colorBotones'],
  ])('si %s, se rechaza y señala el campo', async (_nombre, valor, campo) => {
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    const resultado = esquema.safeParse(valor);

    expect(resultado.success).toBe(false);
    expect(problemasDe(resultado).map((p) => p.campo)).toContain(campo);
  });

  it.each([
    ['un campo de más', { colorBotones: null, colorEncabezados: null, colorFondo: '#000000' }],
    ['la academia en el cuerpo', { colorBotones: null, colorEncabezados: null, academiaId: 'x' }],
    ['el objeto vacío', {}],
    ['null', null],
    ['un arreglo', []],
    ['un texto', '#000000'],
  ])('rechaza %s', async (_nombre, valor) => {
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    expect(esquema.safeParse(valor).success).toBe(false);
  });
});

describe('criterios 2 y 3: el contraste', () => {
  it('contraste es el de WCAG 2.1: 21 entre negro y blanco, 1 entre iguales, y no depende del orden', async () => {
    const contraste = await de<(a: string, b: string) => number>('contraste');

    expect(contraste('#000000', '#ffffff')).toBeCloseTo(21, 10);
    expect(contraste('#ffffff', '#000000')).toBeCloseTo(21, 10);
    expect(contraste('#0b7a7e', '#0b7a7e')).toBeCloseTo(1, 10);
    expect(contraste('#6e6e6e', '#eef2f6')).toBeCloseTo(4.532454, 5);
  });

  // Los colores de «sin redondear» quedan a menos de una millonésima de 4,5: con dos decimales parecerían 4,50.
  it.each([
    ['#6e6e6e', true, 'borde: 5,10 con el blanco y 4,53 con el fondo liso'],
    ['#6f6f6f', false, 'borde: 4,47 con el fondo liso'],
    ['#0b7a7e', true, 'el de hoy'],
    ['#000000', true, 'negro'],
    ['#b314e5', true, 'apenas sobre 4,5 con el fondo liso'],
    ['#905d8f', false, '4,4999994 con el fondo liso, sin redondear'],
    ['#dc2626', false, 'se lee sobre blanco pero no sobre el fondo liso'],
    ['#767676', false, 'sirve de encabezado, no de botón'],
    ['#9a6c5a', false, 'no llega ni con el blanco'],
    ['#ffffff', false, 'blanco'],
    ['#ffff00', false, 'amarillo'],
  ])('botones: %s se lee = %s (%s)', async (color, seLee) => {
    const legible = await de<Legible>('colorDeBotonesLegible');
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    expect(legible(color)).toBe(seLee);
    const resultado = esquema.safeParse(cuerpo('colorBotones', color));
    expect(resultado.success).toBe(seLee);
    if (!seLee) {
      expect(problemasDe(resultado)).toEqual([{ campo: 'colorBotones', mensaje: MENSAJE_NO_SE_LEE }]);
    }
  });

  it.each([
    ['#767676', true, 'borde: 4,54 con el blanco'],
    ['#777777', false, 'borde: 4,48'],
    ['#dc2626', true, 'rojo que se lee sobre blanco'],
    ['#905d8f', true, 'con el fondo liso no llega, pero el encabezado solo lleva texto blanco'],
    ['#7c7290', true, 'apenas sobre 4,5'],
    ['#9a6c5a', false, '4,4999999 con el blanco, sin redondear'],
    ['#000000', true, 'negro'],
    ['#ffffff', false, 'blanco'],
  ])('encabezados: %s se lee = %s (%s)', async (color, seLee) => {
    const legible = await de<Legible>('colorDeEncabezadosLegible');
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    expect(legible(color)).toBe(seLee);
    const resultado = esquema.safeParse(cuerpo('colorEncabezados', color));
    expect(resultado.success).toBe(seLee);
    if (!seLee) {
      expect(problemasDe(resultado)).toEqual([{ campo: 'colorEncabezados', mensaje: MENSAJE_NO_SE_LEE }]);
    }
  });

  it('la regla de contraste se aplica también a lo escrito en mayúsculas', async () => {
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    expect(esquema.safeParse(cuerpo('colorBotones', '#6F6F6F')).success).toBe(false);
    expect(esquema.safeParse(cuerpo('colorBotones', '#6E6E6E')).success).toBe(true);
    expect(esquema.safeParse(cuerpo('colorEncabezados', '#FFFFFF')).success).toBe(false);
  });

  it('todo o nada: un color que no se lee invalida el cuerpo aunque el otro sirva', async () => {
    const esquema = await de<Esquema>('coloresDeAcademiaSchema');

    const resultado = esquema.safeParse({ colorBotones: '#0b7a7e', colorEncabezados: '#ffffff' });

    expect(resultado.success).toBe(false);
    expect(problemasDe(resultado)).toEqual([{ campo: 'colorEncabezados', mensaje: MENSAJE_NO_SE_LEE }]);
  });
});

describe('criterios 10 y 11: lo que la web recibe', () => {
  describe.each(['coloresElegidosSchema', 'aparienciaPublicaSchema'])('%s', (nombre) => {
    it('acepta solo lo elegido: cualquiera de los dos colores, o los dos', async () => {
      const esquema = await de<Esquema>(nombre);

      for (const valor of [
        { colorBotones: '#0b7a7e' },
        { colorEncabezados: '#dc2626' },
        { colorBotones: '#000000', colorEncabezados: '#767676' },
      ]) {
        expect(esquema.safeParse(valor), JSON.stringify(valor)).toMatchObject({ success: true, data: valor });
      }
    });

    it.each([
      ['un color en null', { colorBotones: null }],
      ['un texto que no es un color', { colorBotones: '#000000;background:url(x)' }],
      ['el id de la academia', { colorBotones: '#000000', academiaId: 'x' }],
      ['cuándo cambió', { colorBotones: '#000000', actualizadoEn: '2026-12-30T15:00:00.000Z' }],
    ])('rechaza %s', async (_caso, valor) => {
      const esquema = await de<Esquema>(nombre);

      expect(esquema.safeParse(valor).success).toBe(false);
    });
  });

  const academia = { nombreCorto: 'delfines', nombre: 'Academia Los Delfines' };

  it('academiaPublicaSchema acepta la respuesta de hoy y la que trae apariencia', async () => {
    await de('coloresElegidosSchema');
    const esquema = (await cargar('academias.ts', ['academiaPublicaSchema']))['academiaPublicaSchema'] as Esquema;
    const hoy = { ...academia, telefono: null };

    expect(esquema.safeParse(hoy)).toMatchObject({ success: true, data: hoy });
    expect(Object.keys(esquema.safeParse(hoy).data as object)).not.toContain('apariencia');
    const conColores = { ...hoy, apariencia: { colorBotones: '#0b7a7e' } };
    expect(esquema.safeParse(conColores)).toMatchObject({ success: true, data: conColores });
    expect(esquema.safeParse({ ...hoy, apariencia: { colorBotones: 'red' } }).success).toBe(false);
  });

  it('usuarioSesionSchema acepta academia.apariencia y sigue aceptando la de hoy', async () => {
    await de('coloresElegidosSchema');
    const esquema = (await cargar('sesion.ts', ['usuarioSesionSchema']))['usuarioSesionSchema'] as Esquema;
    const usuario = {
      id: '3f2a1b60-9d4e-4c57-8a1f-0b6f2f7a9c11',
      nombres: 'Rosa',
      apellidos: 'Alvarez',
      rol: 'ADMIN',
      debeCambiarClave: false,
      academia,
    };

    expect(esquema.safeParse(usuario)).toMatchObject({ success: true, data: usuario });
    const conColores = {
      ...usuario,
      academia: { ...academia, apariencia: { colorBotones: '#0b7a7e', colorEncabezados: '#dc2626' } },
    };
    expect(esquema.safeParse(conColores)).toMatchObject({ success: true, data: conColores });
    expect(
      esquema.safeParse({ ...usuario, academia: { ...academia, apariencia: { colorBotones: 'red' } } }).success,
    ).toBe(false);
  });
});
