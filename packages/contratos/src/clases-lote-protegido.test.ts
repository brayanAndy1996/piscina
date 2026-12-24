// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): el lote lleva de 1 a 6 días (sin domingo). No se quitó ni se cambió nada más.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 31 y 43; D-43 punto 9, aprobada por Bryan el 22/12/2026): el lote ya no lleva `aforo` (antes, criterio 4 de 024: entero de 20 a 50); ahora se rechaza.
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Criterio 31 (crítico, 038b; reemplaza al criterio 4 de 024): el lote de clases ya no lleva `aforo`: el lote sin él es válido y con él se rechaza. Criterio 7 b (crítico, D-23): el esquema es
// estricto, así que `academiaId` (de A o de B) y cualquier campo que no sea del contrato se rechazan: la academia sale solo de la sesión. El esquema se carga con importación dinámica:
// antes de implementarlo la prueba falla con un mensaje claro y no con un error de tipos. Los casos están escritos a mano, de forma independiente de la implementación; se pide solo la
// forma pública del contrato (`safeParse` de zod).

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

const cargarLote = () => cargar<{ crearClasesLoteSchema: Esquema }>('clases.ts', ['crearClasesLoteSchema']);

const LOTE_VALIDO = {
  nivel: 'INTERMEDIO',
  diasSemana: [1, 3, 5],
  horaInicio: '19:00',
  entrenadorId: randomUUID(),
};

describe('criterio 31: el lote de clases sin aforo', () => {
  it('criterio 31 (control): el lote de ejemplo, sin aforo, es válido con uno y con seis días', async () => {
    const { crearClasesLoteSchema } = await cargarLote();

    for (const diasSemana of [[4], LOTE_VALIDO.diasSemana, [1, 2, 3, 4, 5, 6]]) {
      const resultado = crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, diasSemana });
      expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    }
  });

  it.each([20, 30, 50, '30', null])('criterio 31: con aforo %j el lote se rechaza', async (aforo) => {
    const { crearClasesLoteSchema } = await cargarLote();

    expect(crearClasesLoteSchema.safeParse({ ...LOTE_VALIDO, aforo }).success).toBe(false);
  });

  it('criterio 31: crearClaseSchema tampoco lleva aforo: sin él es válida y con él se rechaza', async () => {
    const { crearClaseSchema } = await cargar<{ crearClaseSchema: Esquema }>('clases.ts', ['crearClaseSchema']);
    const clase = { nivel: 'INTERMEDIO', diaSemana: 1, horaInicio: '19:00', entrenadorId: LOTE_VALIDO.entrenadorId };

    expect(crearClaseSchema.safeParse(clase).success).toBe(true);
    expect(crearClaseSchema.safeParse({ ...clase, aforo: 30 }).success).toBe(false);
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
