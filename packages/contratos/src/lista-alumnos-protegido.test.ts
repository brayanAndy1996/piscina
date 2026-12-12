// spec: 025-lista-alumnos (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Criterio 4 (crítico, RN-20, RN-21, RNF-05, D-35, P10): `alumnoDeLaListaSchema` tiene exactamente `id`, `nombres`, `apellidos`, `nivel`, `estado`, `mensualidad`, `tieneFoto` y
// `pagoPendiente` y rechaza cualquier otra clave (`dni`, `fechaNacimiento`, `apoderado`, `fichaMedica`, `edad`, el teléfono, el correo, la foto, el QR…); `listaAlumnosSchema` tiene exactamente
// `mes`, `pagina`, `porPagina`, `total`, `clase` y `alumnos` (como mucho 50) y también es estricto. Criterio 8: `pagina` es un entero de 1 a 10 000 y `porPagina` es siempre 50.
// Criterios 11 a 14 y 3 c: `consultaListaAlumnosSchema` es estricto (rechaza `academiaId`, `dni`, `porPagina`, `limite`, `orden`), `texto` se recorta y tiene de 2 a 60 caracteres visibles sin
// caracteres de control, `estado` no acepta `CLIENTE`, `nivel` acepta los tres niveles generales, `conFoto` es un booleano y `mensualidad` acepta los cinco valores del contrato. Los esquemas se
// cargan con importación dinámica del archivo (`packages/contratos/src/lista-alumnos.ts` y `index.ts`): antes de implementarlos la prueba falla con un mensaje claro y no con un error de tipos.
// Los casos están escritos a mano, de forma independiente de la implementación; se pide solo la forma pública del contrato (`safeParse` de zod). Esta entrega (025a) no usa `claseId` ni `mes`
// como ejemplo de clave desconocida (la 025b los agrega).

interface Resultado {
  success: boolean;
  data?: unknown;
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
      `Falta la funcionalidad de la 025: no se pudo cargar "packages/contratos/src/${archivo}" (${motivo}).`,
      { cause: error },
    );
  }
  for (const nombre of exportaciones) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 025: "packages/contratos/src/${archivo}" no exporta ${nombre}.`);
    }
  }
  return modulo as T;
}

const camposConError = (resultado: Resultado): string[] =>
  (resultado.error?.issues ?? []).map((problema) => problema.path.map(String).join('.'));

const cargarConsulta = () =>
  cargar<{ consultaListaAlumnosSchema: Esquema }>('lista-alumnos.ts', ['consultaListaAlumnosSchema']);
const cargarFila = () => cargar<{ alumnoDeLaListaSchema: Esquema }>('lista-alumnos.ts', ['alumnoDeLaListaSchema']);
const cargarLista = () => cargar<{ listaAlumnosSchema: Esquema }>('lista-alumnos.ts', ['listaAlumnosSchema']);

// ---------------------------------------------------------------------------------------------------------------------
// La fila
// ---------------------------------------------------------------------------------------------------------------------

const FILA_VALIDA = {
  id: randomUUID(),
  nombres: 'Ana María',
  apellidos: 'Pérez Soto',
  nivel: 'BASICO',
  estado: 'ALUMNO_ACTIVO',
  mensualidad: 'AL_DIA',
  tieneFoto: true,
  pagoPendiente: false,
};

const CLAVES_DE_LA_FILA = [
  'apellidos',
  'estado',
  'id',
  'mensualidad',
  'nivel',
  'nombres',
  'pagoPendiente',
  'tieneFoto',
];

describe('criterio 4: alumnoDeLaListaSchema (la fila de la lista)', () => {
  it('criterio 4 (control): la fila de ejemplo es válida y tiene exactamente las ocho claves del contrato', async () => {
    const { alumnoDeLaListaSchema } = await cargarFila();

    const resultado = alumnoDeLaListaSchema.safeParse(FILA_VALIDA);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    expect(Object.keys(resultado.data as object).sort()).toEqual(CLAVES_DE_LA_FILA);
  });

  it('criterio 4: los cuatro estados del alumno, incluido CLIENTE (la 025b lo usa en la vista por clase), son válidos', async () => {
    const { alumnoDeLaListaSchema } = await cargarFila();

    for (const estado of ['CLIENTE', 'ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO']) {
      const resultado = alumnoDeLaListaSchema.safeParse({ ...FILA_VALIDA, estado });
      expect(resultado.success, `${estado}: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
    }
  });

  it('criterio 4: la mensualidad es uno de los cuatro estados de la 010b o null (sin mensualidad); SIN_MENSUALIDAD es solo de la consulta y no de la fila', async () => {
    const { alumnoDeLaListaSchema } = await cargarFila();

    for (const mensualidad of ['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION', null]) {
      const resultado = alumnoDeLaListaSchema.safeParse({ ...FILA_VALIDA, mensualidad });
      expect(resultado.success, `${String(mensualidad)}: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
    }
    for (const mensualidad of ['SIN_MENSUALIDAD', 'VIGENTE', 'ATRASADO', '', 0, false]) {
      const resultado = alumnoDeLaListaSchema.safeParse({ ...FILA_VALIDA, mensualidad });
      expect(resultado.success, `${String(mensualidad)} se rechaza`).toBe(false);
      expect(camposConError(resultado)).toContain('mensualidad');
    }
  });

  it('criterio 4: los tres niveles generales son válidos y un nivel por estilo no', async () => {
    const { alumnoDeLaListaSchema } = await cargarFila();

    for (const nivel of ['BASICO', 'INTERMEDIO', 'AVANZADO']) {
      expect(alumnoDeLaListaSchema.safeParse({ ...FILA_VALIDA, nivel }).success, nivel).toBe(true);
    }
    for (const nivel of ['CROLL', 'PRINCIPIANTE', '', null]) {
      const resultado = alumnoDeLaListaSchema.safeParse({ ...FILA_VALIDA, nivel });
      expect(resultado.success, String(nivel)).toBe(false);
      expect(camposConError(resultado)).toContain('nivel');
    }
  });

  it.each([
    ['dni', '12345678'],
    ['fechaNacimiento', '2014-03-10'],
    ['edad', 11],
    ['esMenor', true],
    ['apoderado', { nombres: 'Rosa', apellidos: 'Soto', dni: '87654321', telefono: '955123456' }],
    ['fichaMedica', { alergias: 'ninguna' }],
    ['telefono', '987654321'],
    ['correo', 'ana@ejemplo.invalid'],
    ['direccion', 'Jr. Ejemplo 123'],
    ['gradoColegio', 'PRIMARIA_5'],
    ['fotoClave', 'academias/x/alumnos/foto.jpg'],
    ['qrToken', 'x'.repeat(43)],
    ['academiaId', randomUUID()],
    ['matriculaId', randomUUID()],
    ['clases', []],
  ])('criterio 4: una fila con la clave %s (dato protegido o ajeno al contrato) se rechaza', async (clave, valor) => {
    const { alumnoDeLaListaSchema } = await cargarFila();

    const resultado = alumnoDeLaListaSchema.safeParse({ ...FILA_VALIDA, [clave]: valor });

    expect(resultado.success, `la clave ${clave} no puede pasar`).toBe(false);
  });

  it.each(CLAVES_DE_LA_FILA)('criterio 4: una fila sin %s se rechaza', async (clave) => {
    const { alumnoDeLaListaSchema } = await cargarFila();
    const incompleta: Record<string, unknown> = { ...FILA_VALIDA };
    delete incompleta[clave];

    const resultado = alumnoDeLaListaSchema.safeParse(incompleta);

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toContain(clave);
  });

  it('criterio 4: id es un UUID y tieneFoto y pagoPendiente son booleanos de verdad', async () => {
    const { alumnoDeLaListaSchema } = await cargarFila();

    for (const cambio of [{ id: 'no-es-un-uuid' }, { tieneFoto: 'true' }, { pagoPendiente: 0 }, { tieneFoto: null }]) {
      expect(alumnoDeLaListaSchema.safeParse({ ...FILA_VALIDA, ...cambio }).success, JSON.stringify(cambio)).toBe(
        false,
      );
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// La respuesta
// ---------------------------------------------------------------------------------------------------------------------

const RESPUESTA_VALIDA = { mes: '2026-11', pagina: 1, porPagina: 50, total: 1, clase: null, alumnos: [FILA_VALIDA] };
const CLAVES_DE_LA_RESPUESTA = ['alumnos', 'clase', 'mes', 'pagina', 'porPagina', 'total'];
const CLASE_VALIDA = {
  id: randomUUID(),
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  activo: true,
};

describe('criterio 4 y 8: listaAlumnosSchema (la respuesta)', () => {
  it('criterio 4 (control): la respuesta de ejemplo es válida y tiene exactamente las seis claves del contrato', async () => {
    const { listaAlumnosSchema } = await cargarLista();

    const resultado = listaAlumnosSchema.safeParse(RESPUESTA_VALIDA);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    expect(Object.keys(resultado.data as object).sort()).toEqual(CLAVES_DE_LA_RESPUESTA);
  });

  it('criterio 8: una página vacía más allá de la última es válida (200 con alumnos: [] y el total)', async () => {
    const { listaAlumnosSchema } = await cargarLista();

    const resultado = listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, pagina: 4, total: 121, alumnos: [] });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });

  it('criterio 8: como mucho 50 alumnos por página: 50 es válido y 51 no', async () => {
    const { listaAlumnosSchema } = await cargarLista();
    const filas = (n: number) => Array.from({ length: n }, () => ({ ...FILA_VALIDA, id: randomUUID() }));

    expect(listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, total: 50, alumnos: filas(50) }).success).toBe(true);
    const demasiados = listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, total: 51, alumnos: filas(51) });
    expect(demasiados.success).toBe(false);
    expect(camposConError(demasiados).some((campo) => campo.startsWith('alumnos'))).toBe(true);
  });

  it.each([25, 49, 51, 100, '50', null, 50.5])(
    'criterio 8: porPagina siempre es 50 y %s se rechaza, con el error en porPagina',
    async (porPagina) => {
      const { listaAlumnosSchema } = await cargarLista();

      const resultado = listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, porPagina });

      expect(resultado.success).toBe(false);
      expect(camposConError(resultado)).toContain('porPagina');
    },
  );

  it.each([
    ['pagina 0', { pagina: 0 }],
    ['pagina 1.5', { pagina: 1.5 }],
    ['pagina "1"', { pagina: '1' }],
    ['total -1', { total: -1 }],
    ['total 1.5', { total: 1.5 }],
    ['total "1"', { total: '1' }],
    ['mes 2026-13', { mes: '2026-13' }],
    ['mes 2026-1', { mes: '2026-1' }],
    ['mes 2026-11-01', { mes: '2026-11-01' }],
    ['mes null', { mes: null }],
    ['alumnos null', { alumnos: null }],
    ['clase undefined (falta la clave)', { clase: undefined }],
  ])('criterio 4 y 8: %s se rechaza', async (_nombre, cambio) => {
    const { listaAlumnosSchema } = await cargarLista();

    const resultado = listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, ...cambio });

    expect(resultado.success).toBe(false);
  });

  it.each([
    ['dni', '12345678'],
    ['edad', 11],
    ['limite', 50],
    ['academiaId', randomUUID()],
    ['hayMas', false],
    ['orden', 'apellidos'],
  ])('criterio 4: una respuesta con la clave %s se rechaza (el esquema es estricto)', async (clave, valor) => {
    const { listaAlumnosSchema } = await cargarLista();

    expect(listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, [clave]: valor }).success, clave).toBe(false);
  });

  it('criterio 4: una fila con un dato protegido dentro de alumnos hace inválida toda la respuesta', async () => {
    const { listaAlumnosSchema } = await cargarLista();

    const resultado = listaAlumnosSchema.safeParse({
      ...RESPUESTA_VALIDA,
      alumnos: [{ ...FILA_VALIDA, dni: '12345678' }],
    });

    expect(resultado.success).toBe(false);
  });

  it('criterio 4 (DT-6): la clase, cuando no es null, tiene exactamente id, nivel, diaSemana, horaInicio, horaFin y activo (la 025a siempre responde null)', async () => {
    const { listaAlumnosSchema } = await cargarLista();

    expect(listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, clase: CLASE_VALIDA }).success).toBe(true);
    expect(
      listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, clase: { ...CLASE_VALIDA, entrenadorId: randomUUID() } })
        .success,
      'una clase con el entrenador',
    ).toBe(false);
    expect(
      listaAlumnosSchema.safeParse({ ...RESPUESTA_VALIDA, clase: { ...CLASE_VALIDA, aforo: 20 } }).success,
      'una clase con el aforo',
    ).toBe(false);
  });
});

describe('criterio 8: las constantes y la exportación del paquete', () => {
  it('criterio 8: ALUMNOS_POR_PAGINA es 50 y PAGINA_MAXIMA_LISTA es 10000', async () => {
    const modulo = await cargar<{ ALUMNOS_POR_PAGINA: number; PAGINA_MAXIMA_LISTA: number }>('lista-alumnos.ts', [
      'ALUMNOS_POR_PAGINA',
      'PAGINA_MAXIMA_LISTA',
    ]);

    expect(modulo.ALUMNOS_POR_PAGINA).toBe(50);
    expect(modulo.PAGINA_MAXIMA_LISTA).toBe(10000);
  });

  it('criterio 4: index.ts exporta los esquemas y las constantes de la lista para que la API y la web los compartan', async () => {
    const modulo = await cargar<Record<string, unknown>>('index.ts', [
      'consultaListaAlumnosSchema',
      'alumnoDeLaListaSchema',
      'claseDeLaListaSchema',
      'listaAlumnosSchema',
      'ALUMNOS_POR_PAGINA',
      'PAGINA_MAXIMA_LISTA',
    ]);

    expect(modulo['ALUMNOS_POR_PAGINA']).toBe(50);
    expect(modulo['PAGINA_MAXIMA_LISTA']).toBe(10000);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// La consulta
// ---------------------------------------------------------------------------------------------------------------------

describe('criterio 8 y 11 a 14: consultaListaAlumnosSchema (el cuerpo de POST /api/alumnos/lista)', () => {
  it('criterio 14: {} es válido (página 1 sin filtros) y un cuerpo con todos los campos válidos también', async () => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();

    expect(consultaListaAlumnosSchema.safeParse({}).success).toBe(true);
    const completo = consultaListaAlumnosSchema.safeParse({
      texto: 'perez ana',
      estado: 'ALUMNO_VENCIDO',
      nivel: 'INTERMEDIO',
      mensualidad: 'POR_VENCER',
      conFoto: false,
      pagina: 3,
    });
    expect(completo.success, JSON.stringify(completo.error?.issues)).toBe(true);
  });

  describe('pagina (criterio 8)', () => {
    it('criterio 8: 1, 2, 50, 9999 y 10000 se aceptan', async () => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      for (const pagina of [1, 2, 50, 9999, 10000]) {
        const resultado = consultaListaAlumnosSchema.safeParse({ pagina });
        expect(resultado.success, `pagina ${pagina}: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
      }
    });

    it.each([
      ['0', 0],
      ['-1', -1],
      ['1.5', 1.5],
      ['"2" (un texto)', '2'],
      ['null', null],
      ['10001', 10001],
      ['100000', 100000],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['true', true],
      ['una lista', [1]],
    ])('criterio 8: pagina %s se rechaza, con el error en pagina', async (_nombre, pagina) => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      const resultado = consultaListaAlumnosSchema.safeParse({ pagina });

      expect(resultado.success).toBe(false);
      expect(camposConError(resultado)).toContain('pagina');
    });
  });

  describe('texto (criterio 11)', () => {
    it('criterio 11: de 2 a 60 caracteres visibles se acepta (con tildes, ñ y espacios por dentro)', async () => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      for (const texto of ['ab', '12345678', 'Ana María Pérez Soto', 'Núñez', 'x'.repeat(60), 'perez ana']) {
        const resultado = consultaListaAlumnosSchema.safeParse({ texto });
        expect(resultado.success, `${texto}: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
      }
    });

    it('criterio 11: el texto se recorta: con espacios a los lados se acepta y queda sin ellos', async () => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      const resultado = consultaListaAlumnosSchema.safeParse({ texto: '   perez ana  ' });

      expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
      expect((resultado.data as { texto?: string }).texto).toBe('perez ana');
    });

    it('criterio 11: vacío o solo espacios equivale a no filtrar: se acepta y no deja ningún texto que buscar', async () => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      for (const texto of ['', ' ', '      ']) {
        const resultado = consultaListaAlumnosSchema.safeParse({ texto });
        expect(resultado.success, `«${texto}»: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
        expect([undefined, ''], `«${texto}» no filtra`).toContain((resultado.data as { texto?: string }).texto);
      }
    });

    it.each([
      ['un solo carácter', 'a'],
      ['un solo carácter con espacios', '  a  '],
      ['61 caracteres', 'x'.repeat(61)],
      ['más de 60 aunque con espacios a los lados valdría', ` ${'x'.repeat(61)} `],
      ['un carácter de control en medio', 'ab\u0007cd'],
      ['un salto de línea en medio', 'ab\ncd'],
      ['un carácter NUL', 'ab\u0000cd'],
      ['un número', 12345678],
      ['null', null],
      ['una lista', ['ana']],
      ['un objeto', { valor: 'ana' }],
      ['un booleano', true],
    ])('criterio 11: texto con %s se rechaza, con el error en texto', async (_nombre, texto) => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      const resultado = consultaListaAlumnosSchema.safeParse({ texto });

      expect(resultado.success).toBe(false);
      expect(camposConError(resultado)).toContain('texto');
    });
  });

  describe('estado, nivel, conFoto y mensualidad (criterios 12 y 13)', () => {
    it.each(['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO', 'INACTIVO'])('criterio 12: estado %s se acepta', async (estado) => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      expect(consultaListaAlumnosSchema.safeParse({ estado }).success).toBe(true);
    });

    it.each([['CLIENTE'], ['ACTIVO'], ['alumno_activo'], [''], [null], [1], [true]])(
      'criterio 12: estado %s se rechaza, con el error en estado (un CLIENTE no es alumno, RN-05)',
      async (estado) => {
        const { consultaListaAlumnosSchema } = await cargarConsulta();

        const resultado = consultaListaAlumnosSchema.safeParse({ estado });

        expect(resultado.success).toBe(false);
        expect(camposConError(resultado)).toContain('estado');
      },
    );

    it.each(['BASICO', 'INTERMEDIO', 'AVANZADO'])('criterio 12: nivel %s se acepta', async (nivel) => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      expect(consultaListaAlumnosSchema.safeParse({ nivel }).success).toBe(true);
    });

    it.each([['CROLL'], ['ESPALDA'], ['PRINCIPIANTE'], ['basico'], [''], [null], [1]])(
      'criterio 12: nivel %s (un nivel por estilo u otro valor) se rechaza, con el error en nivel',
      async (nivel) => {
        const { consultaListaAlumnosSchema } = await cargarConsulta();

        const resultado = consultaListaAlumnosSchema.safeParse({ nivel });

        expect(resultado.success).toBe(false);
        expect(camposConError(resultado)).toContain('nivel');
      },
    );

    it('criterio 12: conFoto acepta true y false', async () => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      expect(consultaListaAlumnosSchema.safeParse({ conFoto: true }).success).toBe(true);
      expect(consultaListaAlumnosSchema.safeParse({ conFoto: false }).success).toBe(true);
    });

    it.each([
      ['"true"', 'true'],
      ['"false"', 'false'],
      ['1', 1],
      ['0', 0],
      ['null', null],
      ['"si"', 'si'],
    ])(
      'criterio 12: conFoto %s (un booleano en texto, un número o null) se rechaza, con el error en conFoto',
      async (_nombre, conFoto) => {
        const { consultaListaAlumnosSchema } = await cargarConsulta();

        const resultado = consultaListaAlumnosSchema.safeParse({ conFoto });

        expect(resultado.success).toBe(false);
        expect(camposConError(resultado)).toContain('conFoto');
      },
    );

    it.each(['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION', 'SIN_MENSUALIDAD'])(
      'criterio 13: mensualidad %s se acepta',
      async (mensualidad) => {
        const { consultaListaAlumnosSchema } = await cargarConsulta();

        expect(consultaListaAlumnosSchema.safeParse({ mensualidad }).success).toBe(true);
      },
    );

    it.each([['VIGENTE'], ['VENCIDA'], ['al_dia'], ['SIN_ESTADO'], [''], [null], [0]])(
      'criterio 13: mensualidad %s se rechaza, con el error en mensualidad',
      async (mensualidad) => {
        const { consultaListaAlumnosSchema } = await cargarConsulta();

        const resultado = consultaListaAlumnosSchema.safeParse({ mensualidad });

        expect(resultado.success).toBe(false);
        expect(camposConError(resultado)).toContain('mensualidad');
      },
    );
  });

  describe('el esquema es estricto (criterios 3 c y 14)', () => {
    it('criterio 3 c: academiaId (de A o de B) y academia_id se rechazan: la academia sale solo de la sesión', async () => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      expect(consultaListaAlumnosSchema.safeParse({ academiaId: randomUUID() }).success).toBe(false);
      expect(consultaListaAlumnosSchema.safeParse({ academia_id: randomUUID() }).success).toBe(false);
      expect(consultaListaAlumnosSchema.safeParse({ pagina: 1, academiaId: randomUUID() }).success).toBe(false);
    });

    it.each([
      ['dni', '12345678'],
      ['porPagina', 50],
      ['limite', 100],
      ['orden', 'apellidos'],
      ['ordenarPor', 'nombres'],
      ['offset', 50],
      ['desde', 0],
      ['hayMas', true],
      ['alumnoId', randomUUID()],
      ['planId', randomUUID()],
      ['filtros', {}],
    ])('criterio 14: la clave %s no es del contrato y el cuerpo se rechaza', async (clave, valor) => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      expect(consultaListaAlumnosSchema.safeParse({ [clave]: valor }).success, clave).toBe(false);
      expect(consultaListaAlumnosSchema.safeParse({ texto: 'ana', [clave]: valor }).success, `${clave} con texto`).toBe(
        false,
      );
    });

    it.each([
      ['null', null],
      ['un texto', 'ana'],
      ['un número', 1],
      ['una lista', []],
      ['una lista con un objeto', [{}]],
      ['un booleano', true],
    ])('criterio 14: un cuerpo que es %s y no un objeto JSON se rechaza', async (_nombre, cuerpo) => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      expect(consultaListaAlumnosSchema.safeParse(cuerpo).success).toBe(false);
    });
  });
});
