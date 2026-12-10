// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Spec 021e, criterios 193 y 194 (DT-76): ningún archivo de `frontend/src` (fuera de las pruebas) usa la paleta por defecto de Tailwind, blanco o negro
// sueltos, colores escritos a mano, radios o sombras sueltos, `focus-visible:outline-2` ni `animate-pulse`. Todo sale de los tokens de `estilos.css`.
// Es la búsqueda del criterio 76 de la 021b, ahora una prueba que corre con la suite. El texto de una coincidencia se cuenta también si está en un
// comentario o en el nombre de una variable CSS (`--color-sky-50`).

interface Regla {
  nombre: string;
  expresion: RegExp;
  /** Los colores escritos a mano son los tokens de `estilos.css`: ahí sí se escriben. */
  soloFueraDeEstilos?: true;
}

const REGLAS: readonly Regla[] = [
  {
    nombre: 'tono de la paleta por defecto',
    expresion:
      /(sky|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}/g,
  },
  {
    nombre: 'blanco o negro sueltos',
    expresion:
      /\b(bg|text|ring|border|outline|fill|stroke|divide|from|via|to|accent|caret|decoration|placeholder)-(white|black)\b/g,
  },
  { nombre: 'color hexadecimal', expresion: /#[0-9a-fA-F]{3,8}\b/g, soloFueraDeEstilos: true },
  { nombre: 'color rgb o rgba', expresion: /rgba?\(/g, soloFueraDeEstilos: true },
  { nombre: 'color hsl o hsla', expresion: /hsla?\(/g, soloFueraDeEstilos: true },
  { nombre: 'color oklch', expresion: /oklch\(/g, soloFueraDeEstilos: true },
  { nombre: 'radio suelto', expresion: /rounded(-[trblse]{1,2})?-(xs|sm|md|lg|xl|2xl|3xl|4xl)\b/g },
  { nombre: 'sombra suelta', expresion: /shadow-(2xs|xs|sm|md|lg|xl|2xl)\b/g },
  { nombre: 'anillo de foco de la 021a', expresion: /focus-visible:outline-2\b/g },
  { nombre: 'pulso por defecto', expresion: /animate-pulse/g },
];

interface Excepcion {
  /** Ruta relativa a `frontend/src`, con `/`. */
  archivo: string;
  /** El texto exacto de la línea que se permite. */
  texto: string;
  /** La única regla que la excepción calla: las demás reglas siguen valiendo en esa misma línea. */
  regla: string;
  motivo: string;
}

/**
 * Lista cerrada (criterio 193): una sola excepción. Cada una lleva su archivo, su texto exacto y su motivo, y no puede ser un estilo. Si se borra el
 * código que la necesita, la prueba «cada excepción sigue existiendo» obliga a borrar la excepción.
 */
const EXCEPCIONES: readonly Excepcion[] = [
  {
    archivo: 'modulos/multimedia/reducirEnNavegador.ts',
    texto: "'#ffffff'",
    regla: 'color hexadecimal',
    motivo:
      'el fondo blanco del lienzo donde se achica la foto (un JPG no tiene transparencia): es dato de la imagen y no un estilo',
  },
];

interface Coincidencia {
  archivo: string;
  linea: number;
  regla: string;
  coincidencia: string;
  texto: string;
}

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const ESTILOS = 'estilos.css';

const esPrueba = (nombre: string) => /\.test\.tsx?$/.test(nombre);
const esDeCodigo = (nombre: string) => /\.(ts|tsx|css)$/.test(nombre) && !esPrueba(nombre);

/** Todos los `.ts`, `.tsx` y `.css` de `frontend/src` que no son pruebas, con su ruta relativa y con `/` también en Windows. */
function archivosDeCodigo(directorio: string): string[] {
  const salida: string[] = [];
  for (const entrada of readdirSync(directorio, { withFileTypes: true })) {
    const completa = path.join(directorio, entrada.name);
    if (entrada.isDirectory()) salida.push(...archivosDeCodigo(completa));
    else if (entrada.isFile() && esDeCodigo(entrada.name)) salida.push(completa);
  }
  return salida;
}

const relativa = (completa: string) => path.relative(RAIZ, completa).split(path.sep).join('/');

function buscar(contenido: string, archivo: string): Coincidencia[] {
  const encontradas: Coincidencia[] = [];
  contenido.split(/\r?\n/).forEach((texto, i) => {
    for (const regla of REGLAS) {
      if (regla.soloFueraDeEstilos && archivo === ESTILOS) continue;
      for (const coincidencia of texto.matchAll(regla.expresion)) {
        const permitida = EXCEPCIONES.some(
          (e) => e.archivo === archivo && e.regla === regla.nombre && texto.includes(e.texto),
        );
        if (!permitida)
          encontradas.push({
            archivo,
            linea: i + 1,
            regla: regla.nombre,
            coincidencia: coincidencia[0],
            texto: texto.trim(),
          });
      }
    }
  });
  return encontradas;
}

const describir = (c: Coincidencia) => `${c.archivo}:${c.linea} [${c.regla}] «${c.coincidencia}» en: ${c.texto}`;

const ARCHIVOS = archivosDeCodigo(RAIZ).map((completa) => ({ ruta: relativa(completa), completa }));

describe('el frontend no usa la paleta por defecto (criterios 193 y 194)', () => {
  it('lee el frontend: al menos 100 archivos, entre ellos estilos.css y componentes/ui.tsx, y ninguna prueba', () => {
    const rutas = ARCHIVOS.map((a) => a.ruta);
    expect(rutas.length).toBeGreaterThanOrEqual(100);
    expect(rutas).toContain('estilos.css');
    expect(rutas).toContain('componentes/ui.tsx');
    expect(rutas.filter((r) => esPrueba(r))).toEqual([]);
    expect(rutas.filter((r) => r.includes('\\'))).toEqual([]);
    expect(rutas).not.toContain('sin-paleta-por-defecto.test.ts');
  });

  it('cada regla encuentra su muestra mala', () => {
    const malas: Array<[string, string]> = [
      ['tono de la paleta por defecto', 'className="bg-sky-700 text-slate-900"'],
      ['tono de la paleta por defecto', '--color-sky-50: oklch(97.7% 0.013 236.62);'],
      ['tono de la paleta por defecto', '// antes era text-emerald-900'],
      ['blanco o negro sueltos', 'className="text-white"'],
      ['blanco o negro sueltos', 'className="bg-white"'],
      ['blanco o negro sueltos', 'className="hover:border-black"'],
      ['blanco o negro sueltos', 'className="ring-white"'],
      ['color hexadecimal', "const color = '#0b7a7e';"],
      ['color hexadecimal', 'fill: #fff;'],
      ['color rgb o rgba', 'background: rgba(0, 0, 0, 0.5)'],
      ['color rgb o rgba', 'background: rgb(0 0 0)'],
      ['color hsl o hsla', 'color: hsl(200 50% 50%)'],
      ['color hsl o hsla', 'color: hsla(200, 50%, 50%, .5)'],
      ['color oklch', 'color: oklch(70.4% 0.04 256.788)'],
      ['radio suelto', 'className="rounded-2xl"'],
      ['radio suelto', 'className="rounded-lg"'],
      ['radio suelto', 'className="rounded-t-xl"'],
      ['sombra suelta', 'className="shadow-sm"'],
      ['sombra suelta', 'className="shadow-2xl"'],
      ['anillo de foco de la 021a', 'className="focus-visible:outline-2 focus-visible:outline-sky-700"'],
      ['pulso por defecto', 'className="animate-pulse"'],
    ];
    for (const [regla, muestra] of malas) {
      const hallazgos = buscar(muestra, 'modulos/ejemplo/Ejemplo.tsx');
      expect(
        hallazgos.map((h) => h.regla),
        `«${muestra}» debe encontrarse con la regla «${regla}»`,
      ).toContain(regla);
    }
    // Cada una de las diez reglas tiene al menos una muestra mala en la lista.
    expect(new Set(malas.map(([regla]) => regla))).toEqual(new Set(REGLAS.map((r) => r.nombre)));
  });

  it('la muestra mala de cada regla da una sola coincidencia con el texto, la línea y el archivo', () => {
    const [primera, ...otras] = buscar('<p>\n  <b className="bg-sky-700">x</b>\n</p>', 'modulos/ejemplo/Ejemplo.tsx');
    expect(otras).toEqual([]);
    expect(primera).toMatchObject({
      archivo: 'modulos/ejemplo/Ejemplo.tsx',
      linea: 2,
      coincidencia: 'sky-700',
      texto: '<b className="bg-sky-700">x</b>',
    });
    expect(describir(primera as Coincidencia)).toBe(
      'modulos/ejemplo/Ejemplo.tsx:2 [tono de la paleta por defecto] «sky-700» en: <b className="bg-sky-700">x</b>',
    );
  });

  it('una muestra buena, con tokens, no da coincidencias', () => {
    const buenas = [
      'className="bg-aqua-profundo text-sobre-aqua rounded-control shadow-tarjeta focus-visible:outline-3 focus-visible:outline-offset-2"',
      'className="tarjeta p-4 text-noche border border-borde-suave bg-superficie rounded-tarjeta ring-1 ring-borde-suave"',
      'className="text-pizarra bg-hundido shadow-relieve animate-entrar tabular-nums"',
      'return <a href="#contenido" className="titulo-pagina">Ir al contenido</a>;',
      'const ancho = rounded(3);',
    ];
    for (const buena of buenas) expect(buscar(buena, 'modulos/ejemplo/Ejemplo.tsx'), buena).toEqual([]);
  });

  it('los colores de los tokens se escriben en estilos.css y en ningún otro archivo', () => {
    const token = '  --color-borde-ticket: oklch(70.4% 0.04 256.788);';
    expect(buscar(token, ESTILOS)).toEqual([]);
    expect(buscar('  --color-aqua-profundo: #0b7a7e;', ESTILOS)).toEqual([]);
    expect(buscar(token, 'modulos/ejemplo/Ejemplo.tsx').map((h) => h.regla)).toEqual(['color oklch']);
    // Los tonos de la paleta por defecto, en cambio, tampoco se permiten en estilos.css.
    expect(buscar('  --color-sky-50: oklch(97.7% 0.013 236.62);', ESTILOS).map((h) => h.regla)).toEqual([
      'tono de la paleta por defecto',
    ]);
  });

  it('las líneas con retorno de carro (Windows) se leen igual', () => {
    const hallazgos = buscar('uno\r\ndos bg-white\r\ntres', 'modulos/ejemplo/Ejemplo.tsx');
    expect(hallazgos.map((h) => [h.linea, h.coincidencia])).toEqual([[2, 'bg-white']]);
    expect(hallazgos[0]?.texto).toBe('dos bg-white');
  });

  describe('lista de excepciones', () => {
    it('es cerrada: una sola, con su archivo, su texto exacto y su motivo', () => {
      expect(EXCEPCIONES).toHaveLength(1);
      expect(EXCEPCIONES[0]).toMatchObject({
        archivo: 'modulos/multimedia/reducirEnNavegador.ts',
        texto: "'#ffffff'",
        regla: 'color hexadecimal',
      });
      for (const excepcion of EXCEPCIONES) expect(REGLAS.map((r) => r.nombre)).toContain(excepcion.regla);
      for (const excepcion of EXCEPCIONES) expect(excepcion.motivo.length).toBeGreaterThan(20);
    });

    it('vale solo en su archivo y para su texto exacto', () => {
      const linea = "contexto.fillStyle = '#ffffff';";
      expect(buscar(linea, 'modulos/multimedia/reducirEnNavegador.ts')).toEqual([]);
      expect(buscar(linea, 'modulos/multimedia/SubirFotos.tsx').map((h) => h.coincidencia)).toEqual(['#ffffff']);
      expect(buscar("contexto.fillStyle = '#000000';", 'modulos/multimedia/reducirEnNavegador.ts')).toHaveLength(1);
      // La excepción no cubre otras reglas en la misma línea.
      expect(
        buscar('\'#ffffff\' ; className="bg-white"', 'modulos/multimedia/reducirEnNavegador.ts').map((h) => [
          h.regla,
          h.coincidencia,
        ]),
      ).toEqual([['blanco o negro sueltos', 'bg-white']]);
    });

    it('cada excepción sigue existiendo: su texto aparece en su archivo', () => {
      for (const excepcion of EXCEPCIONES) {
        const archivo = ARCHIVOS.find((a) => a.ruta === excepcion.archivo);
        expect(archivo, `${excepcion.archivo} existe`).toBeDefined();
        const contenido = readFileSync(archivo?.completa ?? '', 'utf8');
        expect(contenido, `${excepcion.archivo} contiene ${excepcion.texto}`).toContain(excepcion.texto);
      }
    });

    it('la excepción es la única coincidencia del archivo que la tiene (y sí se detecta sin ella)', () => {
      const archivo = ARCHIVOS.find((a) => a.ruta === EXCEPCIONES[0]?.archivo);
      const contenido = readFileSync(archivo?.completa ?? '', 'utf8');
      expect(buscar(contenido, archivo?.ruta ?? '')).toEqual([]);
      expect(buscar(contenido, 'modulos/otro/Otro.ts').map((h) => h.coincidencia)).toEqual(['#ffffff']);
    });
  });

  it('ningún archivo usa la paleta por defecto, colores a mano, radios o sombras sueltos (criterios 193 y 194)', () => {
    const coincidencias = ARCHIVOS.flatMap(({ ruta, completa }) => buscar(readFileSync(completa, 'utf8'), ruta));
    // El mensaje lista cada coincidencia con su archivo, su línea y su texto.
    expect(coincidencias.map(describir)).toEqual([]);
  });

  it('el puente de paleta ya no está en estilos.css (criterio 192)', () => {
    const estilos = readFileSync(path.join(RAIZ, ESTILOS), 'utf8');
    expect(estilos).not.toMatch(/--color-(sky|slate)-\d+/);
    expect(estilos).not.toMatch(/puente de paleta/i);
  });
});
