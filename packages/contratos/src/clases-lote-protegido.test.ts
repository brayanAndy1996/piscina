// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): el lote lleva de 1 a 6 días (sin domingo). No se quitó ni se cambió nada más.
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Criterio 4 (crítico, RN-11, HU-17): `aforo` de `crearClasesLoteSchema` es un entero de 20 a 50 con los dos extremos incluidos, con el
// mismo esquema que `crearClaseSchema`: 20 y 50 se aceptan; 19, 51, 0, -20, 20.5, "30", null y la falta del campo se rechazan con el
// error en `aforo`. Criterio 7 b (crítico, D-23): el esquema es estricto, así que `academiaId` (de A o de B) y cualquier campo que no
// sea del contrato se rechazan: la academia sale solo de la sesión. El esquema se carga con importación dinámica: antes de
// implementarlo la prueba falla con un mensaje claro y no con un error de tipos. Los casos están escritos a mano, de forma
// independiente de la implementación; se pide solo la forma pública del contrato (`safeParse` de zod).

interface Resultado {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}
interface Esquema {
  safeParse(valor: unknown): Resultado;
}

async function cargar<T>(archivo: string, exportaciones: readonly string[]): Promise<T> {
  const ruta = fileURLToPath(new URL(`./${archivo}`, import.meta.url));
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 024: no se pudo cargar "packages/contratos/src/${archivo}" (${motivo}).`,
      { cause: error },
    );
  }
  for (const nombre of exportaciones) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 024: "packages/contratos/src/${archivo}" no exporta ${nombre}.`);
    }
  }
  return modulo as T;
}

const camposConError = (resultado: Resultado): string[] =>
  (resultado.error?.issues ?? []).map((problema) => problema.path.map(String).join('.'));

const cargarLote = () => cargar<{ crearClasesLoteSchema: Esquema }>('clases.ts', ['crearClasesLoteSchema']);

const LOTE_VALIDO = {
  nivel: 'INTERMEDIO',
  diasSemana: [1, 3, 5],
  horaInicio: '19:00',
  entrenadorId: randomUUID(),
  aforo: 30,
};

const AFOROS_INVALIDOS: [string, unknown][] = [
  ['19', 19],
  ['51', 51],
  ['0', 0],
  ['-20', -20],
  ['20.5', 20.5],
  ['100', 100],
  ['"30" (un texto)', '30'],
  ['"" (vacío)', ''],
  ['null', null],
  ['true', true],
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['una lista', [30]],
];

describe('criterio 4: el aforo en crearClasesLoteSchema', () => {
  it('criterio 4 (control): el lote de ejemplo es válido', async () => {
    const { crearClasesLoteSchema } = await cargarLote();

    const resultado = crearClasesLoteSchema.safeParse(LOTE_VALIDO);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });

  it('criterio 4: todos los enteros de 20 a 50 se aceptan, con los dos extremos incluidos', async () => {
    const { crearClasesLoteSchema } = await cargarLote();

    for (let aforo = 20; aforo <= 50; aforo++) {
      const resultado = crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, aforo });
      expect(resultado.success, `aforo ${aforo}: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
    }
  });

  it('criterio 4: el aforo se acepta con uno y con seis días en el lote', async () => {
    const { crearClasesLoteSchema } = await cargarLote();

    for (const diasSemana of [[4], [1, 2, 3, 4, 5, 6]]) {
      for (const aforo of [20, 50]) {
        const resultado = crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, diasSemana, aforo });
        expect(resultado.success, `${diasSemana.length} días, aforo ${aforo}`).toBe(true);
      }
    }
  });

  it.each(AFOROS_INVALIDOS)('criterio 4: el aforo %s se rechaza, con el error en aforo', async (_nombre, aforo) => {
    const { crearClasesLoteSchema } = await cargarLote();

    const resultado = crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, aforo });

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toContain('aforo');
  });

  it('criterio 4: sin aforo no se puede crear un lote, con el error en aforo', async () => {
    const { crearClasesLoteSchema } = await cargarLote();
    const sinAforo: Record<string, unknown> = { ...LOTE_VALIDO };
    delete sinAforo['aforo'];

    const resultado = crearClasesLoteSchema.safeParse(sinAforo);

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toContain('aforo');
  });

  it('criterio 4: el aforo inválido se rechaza aunque los demás campos del lote sean válidos, con seis días también', async () => {
    const { crearClasesLoteSchema } = await cargarLote();

    for (const diasSemana of [[1], [1, 2, 3, 4, 5, 6]]) {
      const resultado = crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, diasSemana, aforo: 51 });

      expect(resultado.success).toBe(false);
      expect(camposConError(resultado)).toContain('aforo');
    }
  });

  it('criterio 4: el mismo aforo se acepta y se rechaza igual que en crearClaseSchema (mismo esquema de aforo)', async () => {
    const { crearClasesLoteSchema } = await cargarLote();
    const { crearClaseSchema } = await cargar<{ crearClaseSchema: Esquema }>('clases.ts', ['crearClaseSchema']);
    const clase = { nivel: 'INTERMEDIO', diaSemana: 1, horaInicio: '19:00', entrenadorId: LOTE_VALIDO.entrenadorId };

    for (const aforo of [19, 20, 35, 50, 51, 20.5, '30', null]) {
      expect(crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, aforo }).success, `aforo ${String(aforo)}`).toBe(
        crearClaseSchema.safeParse({ ...clase, aforo }).success,
      );
    }
  });
});

describe('criterio 7 b: crearClasesLoteSchema es estricto (la academia sale de la sesión)', () => {
  it('criterio 7 b: academiaId, de cualquier academia, se rechaza', async () => {
    const { crearClasesLoteSchema } = await cargarLote();

    expect(crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, academiaId: randomUUID() }).success).toBe(false);
    expect(crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, academia_id: randomUUID() }).success).toBe(false);
  });

  it('criterio 7 b / 3: cualquier otro campo que no sea del contrato se rechaza (diaSemana en singular, horasInicio, activo)', async () => {
    const { crearClasesLoteSchema } = await cargarLote();

    for (const extra of [{ diaSemana: 1 }, { horasInicio: ['08:00'] }, { activo: true }, { id: randomUUID() }]) {
      expect(crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
  });
});
