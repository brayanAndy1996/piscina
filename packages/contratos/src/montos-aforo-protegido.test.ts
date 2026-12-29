// spec: 004-planes-clases-aforo (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 31 y 43; D-43 punto 9, aprobada por Bryan el 22/12/2026): se retira el aforo por clase (criterio 18 de 004: AFORO_MINIMO, AFORO_MAXIMO y `aforo` en los esquemas de clase); quedan los montos.
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Criterio 10 (crítico, RN-25, D-03): `montoSchema` es un texto con hasta dos decimales, mayor que 0 y como mucho "99999.99";
// `clasesPorMes` es un entero de 1 en adelante. Los esquemas se cargan con importación dinámica: antes de implementarlos la prueba
// falla con un mensaje claro y no con un error de tipos. Los casos están escritos a mano, de forma independiente de la
// implementación. Se pide la forma pública del contrato (`safeParse` de zod). (El aforo por clase de la 004, criterio 18, se retiró
// con la 038b: el cupo es por hora.)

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
      `Falta la funcionalidad de la 004: no se pudo cargar "packages/contratos/src/${archivo}" (${motivo}).`,
      {
        cause: error,
      },
    );
  }
  for (const nombre of exportaciones) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 004: "packages/contratos/src/${archivo}" no exporta ${nombre}.`);
    }
  }
  return modulo as T;
}

const camposConError = (resultado: Resultado): string[] =>
  (resultado.error?.issues ?? []).map((problema) => problema.path.map(String).join('.'));

// ---------------------------------------------------------------------------------------------------------------------------
// montoSchema
// ---------------------------------------------------------------------------------------------------------------------------

describe('criterio 10: montoSchema', () => {
  const montoSchema = async () => (await cargar<{ montoSchema: Esquema }>('dinero.ts', ['montoSchema'])).montoSchema;

  it.each([
    '120',
    '120.5',
    '120.50',
    '120.0',
    '120.00',
    '0.01',
    '0.5',
    '0.57',
    '1.15',
    '8.2',
    '99999.99',
    '99999',
    '1',
    '19.99',
  ])('criterio 10: acepta el texto "%s"', async (texto) => {
    expect((await montoSchema()).safeParse(texto).success).toBe(true);
  });

  it.each([
    ['un número JSON (120)', 120],
    ['un número JSON con decimales (120.5)', 120.5],
    ['el número 0', 0],
    ['"0"', '0'],
    ['"0.0"', '0.0'],
    ['"0.00"', '0.00'],
    ['"-1"', '-1'],
    ['"-0.01"', '-0.01'],
    ['"120.505"', '120.505'],
    ['"99999.995"', '99999.995'],
    ['"1e2"', '1e2'],
    ['"1E2"', '1E2'],
    ['"120,50"', '120,50'],
    ['" 120" (espacio delante)', ' 120'],
    ['"120 " (espacio detrás)', '120 '],
    ['"120\\n" (salto de línea)', '120\n'],
    ['"\\t120" (tabulación)', '\t120'],
    ['"100000" (por encima del máximo)', '100000'],
    ['"100000.00"', '100000.00'],
    ['"100000.01"', '100000.01'],
    ['"" (vacío)', ''],
    ['null', null],
    ['undefined', undefined],
    ['true', true],
    ['una lista', ['120']],
    ['un objeto', { valor: '120' }],
    ['"abc"', 'abc'],
    ['"1.2.3"', '1.2.3'],
    ['"+120"', '+120'],
    ['"NaN"', 'NaN'],
    ['"Infinity"', 'Infinity'],
    ['"0x10"', '0x10'],
    ['dígitos de ancho completo ("１２０")', '１２０'],
    ['dígitos arábigos ("١٢٠")', '١٢٠'],
    ['"S/ 120"', 'S/ 120'],
  ])('criterio 10: rechaza %s', async (_nombre, valor) => {
    expect((await montoSchema()).safeParse(valor).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Planes: precio y clases por mes
// ---------------------------------------------------------------------------------------------------------------------------

const PLAN_VALIDO = {
  nombre: 'Plan Mensual',
  vecesPorSemana: 3,
  clasesPorMes: 12,
  precio: '120.00',
  diasPermitidos: [1, 3, 5],
  franjasPermitidas: ['08:00', '09:00'],
  nivelesAplicables: ['BASICO', 'INTERMEDIO'],
};

describe('criterio 10: precio y clases por mes en crearPlanSchema y actualizarPlanSchema', () => {
  const esquemas = () =>
    cargar<{ crearPlanSchema: Esquema; actualizarPlanSchema: Esquema }>('planes.ts', [
      'crearPlanSchema',
      'actualizarPlanSchema',
    ]);

  it('criterio 10 (control): el plan de ejemplo es válido al crear', async () => {
    const { crearPlanSchema } = await esquemas();

    const resultado = crearPlanSchema.safeParse(PLAN_VALIDO);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });

  it.each(['120', '120.5', '0.01', '99999.99'])(
    'criterio 10: el precio "%s" se acepta al crear y al editar',
    async (precio) => {
      const { crearPlanSchema, actualizarPlanSchema } = await esquemas();

      expect(crearPlanSchema.safeParse({ ...PLAN_VALIDO, precio }).success).toBe(true);
      expect(actualizarPlanSchema.safeParse({ precio }).success).toBe(true);
    },
  );

  it.each([120, '0', '0.00', '-1', '120.505', '1e2', '120,50', ' 120', '100000', '', null, true])(
    'criterio 10: el precio %j se rechaza al crear y al editar, con el error en precio',
    async (precio) => {
      const { crearPlanSchema, actualizarPlanSchema } = await esquemas();

      const crear = crearPlanSchema.safeParse({ ...PLAN_VALIDO, precio });
      const editar = actualizarPlanSchema.safeParse({ precio });

      expect(crear.success).toBe(false);
      expect(camposConError(crear)).toContain('precio');
      expect(editar.success).toBe(false);
      expect(camposConError(editar)).toContain('precio');
    },
  );

  it('criterio 10: sin precio no se puede crear un plan', async () => {
    const { crearPlanSchema } = await esquemas();
    const sinPrecio: Record<string, unknown> = { ...PLAN_VALIDO };
    delete sinPrecio['precio'];

    const resultado = crearPlanSchema.safeParse(sinPrecio);

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toContain('precio');
  });

  it.each([1, 8, 12])('criterio 10: clasesPorMes %i se acepta al crear y al editar', async (clasesPorMes) => {
    const { crearPlanSchema, actualizarPlanSchema } = await esquemas();

    expect(crearPlanSchema.safeParse({ ...PLAN_VALIDO, clasesPorMes }).success).toBe(true);
    expect(actualizarPlanSchema.safeParse({ clasesPorMes }).success).toBe(true);
  });

  it.each([0, -1, 1.5, '12', null, true, ''])(
    'criterio 10: clasesPorMes %j se rechaza al crear y al editar, con el error en clasesPorMes (es el divisor de RN-25)',
    async (clasesPorMes) => {
      const { crearPlanSchema, actualizarPlanSchema } = await esquemas();

      const crear = crearPlanSchema.safeParse({ ...PLAN_VALIDO, clasesPorMes });
      const editar = actualizarPlanSchema.safeParse({ clasesPorMes });

      expect(crear.success).toBe(false);
      expect(camposConError(crear)).toContain('clasesPorMes');
      expect(editar.success).toBe(false);
      expect(camposConError(editar)).toContain('clasesPorMes');
    },
  );

  it('criterio 6/10: los esquemas son estrictos: un campo que no es del contrato (academiaId) se rechaza al crear y al editar', async () => {
    const { crearPlanSchema, actualizarPlanSchema } = await esquemas();
    const academiaId = randomUUID();

    expect(crearPlanSchema.safeParse({ ...PLAN_VALIDO, academiaId }).success).toBe(false);
    expect(actualizarPlanSchema.safeParse({ precio: '120', academiaId }).success).toBe(false);
  });
});
