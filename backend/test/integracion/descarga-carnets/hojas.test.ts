// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pngSolido, sembrarLogo } from '../../utilidades/escenario-logo';
import { extraerTextoPdf } from '../../utilidades/pdf';
import type { Escenario035 } from '../asistencia-entrenadores/utilidades';
import {
  type Celda,
  celdaDe,
  imagenesDeCelda,
  ladosSinCorte,
  leerGeometria,
  nombreDeCelda,
  type Pagina,
  textoDeCelda,
  textoDePagina,
} from './geometria-pdf';
import {
  type AlumnoSembrado,
  type AppLote,
  contexto,
  crearApp047b,
  desactivarUsuarios,
  enA,
  prepararEscenario047b,
  RUTA_PDF,
  RUTA_RESUMEN,
  resumenDe,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterios 39 y 40 (D-44.9, D-44.4, DT-14): A4 vertical, 3 × 3 tarjetas a tamaño real con sus líneas de corte a 2 mm, las vecinas comparten la línea; una
// hoja de frentes y la de sus dorsos con las columnas en espejo. Sin logo, solo frentes. Todo se comprueba en el PDF real.

const INSTRUCCION = /Imprime a doble cara, por el borde largo, en tamaño real \(100 ?%\)/;

const TODAS: Celda[] = [0, 1, 2].flatMap((fila) => [0, 1, 2].map((columna) => ({ fila, columna })));

/** Las celdas con algo dibujado dentro. */
function ocupadas(pagina: Pagina): Celda[] {
  return TODAS.filter((celda) => textoDeCelda(pagina, celda) !== '' || imagenesDeCelda(pagina, celda).length > 0);
}
const nombres = (celdas: Celda[]): string[] => celdas.map(nombreDeCelda).sort();
const espejo = (celdas: Celda[]): string[] =>
  nombres(celdas.map(({ fila, columna }) => ({ fila, columna: 2 - columna })));

describe('las hojas del archivo (criterios 39 y 40)', () => {
  let ctx: AppLote;
  let esc: Escenario035;
  let alumnos: AlumnoSembrado[];

  beforeAll(async () => {
    ctx = await crearApp047b();
  });
  beforeEach(async () => {
    esc = await prepararEscenario047b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  /** `cantidad` carnets en A: con 1, un alumno; con más, los dos entrenadores y el resto alumnos. */
  async function sembrarCarnets(cantidad: number): Promise<void> {
    if (cantidad === 1) await desactivarUsuarios(esc.A.id, [esc.e1.id, esc.e2.id]);
    alumnos = await sembrarAlumnos(
      ctx,
      enA(esc),
      Array.from({ length: cantidad === 1 ? 1 : cantidad - 2 }, (_, i) => ({ apellidos: `Hoja ${i + 1}` })),
    );
  }

  async function descargar(): Promise<{ paginas: Pagina[]; texto: string }> {
    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    return { paginas: leerGeometria(respuesta.cuerpo).paginas, texto: extraerTextoPdf(respuesta.cuerpo).texto };
  }
  const resumen = async () => resumenDe(await ctx.get(RUTA_RESUMEN, sesiones(ctx, esc).secretaria));

  const dnis = () => [...alumnos.map((a) => a.dni), esc.e1.dni, esc.e2.dni];

  function comprobarA4YCortes(paginas: Pagina[]): void {
    for (const [i, pagina] of paginas.entries()) {
      expect(pagina.ancho, `hoja ${i + 1}`).toBeCloseTo(210, 0);
      expect(pagina.alto, `hoja ${i + 1}`).toBeCloseTo(297, 0);
      const sinCorte = ocupadas(pagina).flatMap((celda) => ladosSinCorte(pagina, celda));
      expect(sinCorte, `hoja ${i + 1}: lados sin línea de corte`).toEqual([]);
    }
  }

  function comprobarFrente(pagina: Pagina, celdas: number): void {
    expect(ocupadas(pagina)).toHaveLength(celdas);
    for (const celda of ocupadas(pagina)) {
      const texto = textoDeCelda(pagina, celda);
      expect(texto, `frente en ${nombreDeCelda(celda)}`).toMatch(/CARNET DE (ALUMNO|ENTRENADOR)/);
      expect(dnis().filter((dni) => texto.includes(dni))).toHaveLength(1);
    }
    expect(textoDePagina(pagina)).toMatch(INSTRUCCION);
    const fuera = pagina.textos.filter((t) => INSTRUCCION.test(t.texto) || t.texto.includes('Imprime'));
    for (const linea of fuera) expect(celdaDe(linea), 'la instrucción va en el margen').toBeNull();
  }

  function comprobarDorso(pagina: Pagina, frente: Pagina): void {
    expect(nombres(ocupadas(pagina)), 'los dorsos caen detrás de sus frentes: columnas en espejo').toEqual(
      espejo(ocupadas(frente)),
    );
    for (const celda of ocupadas(pagina)) {
      const texto = textoDeCelda(pagina, celda);
      expect(texto).toContain('Academia A');
      expect(texto).not.toContain('CARNET DE');
      for (const dni of dnis()) expect(texto, 'el dorso no lleva datos de la persona').not.toContain(dni);
      expect(imagenesDeCelda(pagina, celda), 'solo el logo').toHaveLength(1);
    }
    expect(textoDePagina(pagina)).not.toContain('Hoja ');
  }

  const conLogo = async () => {
    await sembrarLogo(ctx.raiz, esc.A.id, { png: await pngSolido(300, 200) });
  };

  it('criterio 39: con 1 carnet, 2 hojas: el frente arriba a la izquierda y el dorso arriba a la derecha', async () => {
    await conLogo();
    await sembrarCarnets(1);

    const { paginas, texto } = await descargar();

    expect(paginas).toHaveLength(2);
    comprobarA4YCortes(paginas);
    comprobarFrente(paginas[0]!, 1);
    comprobarDorso(paginas[1]!, paginas[0]!);
    expect(nombres(ocupadas(paginas[0]!))).toEqual(['0,0']);
    expect(nombres(ocupadas(paginas[1]!))).toEqual(['0,2']);
    expect(texto).not.toContain('Datos al');
    expect((await resumen()).conDorso).toBe(true);
  });

  it('criterio 39: con 10 carnets, 4 hojas: 9 frentes, 9 dorsos, 1 frente arriba a la izquierda y 1 dorso arriba a la derecha', async () => {
    await conLogo();
    await sembrarCarnets(10);

    const { paginas, texto } = await descargar();

    expect(paginas).toHaveLength(4);
    comprobarA4YCortes(paginas);
    comprobarFrente(paginas[0]!, 9);
    comprobarDorso(paginas[1]!, paginas[0]!);
    comprobarFrente(paginas[2]!, 1);
    comprobarDorso(paginas[3]!, paginas[2]!);
    expect(nombres(ocupadas(paginas[2]!))).toEqual(['0,0']);
    expect(nombres(ocupadas(paginas[3]!))).toEqual(['0,2']);
    const enOrden = [paginas[0]!, paginas[2]!].flatMap((pagina) =>
      ocupadas(pagina).map((celda) => dnis().find((dni) => textoDeCelda(pagina, celda).includes(dni))),
    );
    expect([...enOrden].sort(), 'cada persona una vez').toEqual([...dnis()].sort());
    expect(texto).not.toContain('Datos al');
  });

  it('criterio 39: con 5 carnets, cada fila se refleja en su misma fila', async () => {
    await conLogo();
    await sembrarCarnets(5);

    const { paginas } = await descargar();

    expect(paginas).toHaveLength(2);
    comprobarA4YCortes(paginas);
    comprobarFrente(paginas[0]!, 5);
    comprobarDorso(paginas[1]!, paginas[0]!);
  });

  it.each([1, 10])(
    'criterio 40: academia sin logo, %s carnets: solo hojas de frentes y `conDorso: false`',
    async (n) => {
      await sembrarCarnets(n);

      const { paginas } = await descargar();

      expect(paginas).toHaveLength(Math.ceil(n / 9));
      comprobarA4YCortes(paginas);
      expect(paginas.map((pagina) => ocupadas(pagina).length)).toEqual(n === 1 ? [1] : [9, 1]);
      for (const pagina of paginas) {
        for (const celda of ocupadas(pagina)) expect(textoDeCelda(pagina, celda)).toContain('CARNET DE');
      }
      expect((await resumen()).conDorso).toBe(false);
    },
  );

  it('criterio 40: un logo cuyo archivo no está en el almacén cuenta como sin logo: solo frentes', async () => {
    await sembrarLogo(ctx.raiz, esc.A.id, { sinArchivo: true });
    await sembrarCarnets(1);

    const { paginas } = await descargar();

    expect(paginas).toHaveLength(1);
    comprobarA4YCortes(paginas);
  });
});
