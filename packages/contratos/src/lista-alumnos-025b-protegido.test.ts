// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): ya no hay clases en domingo: la lista de clases se prueba con el sábado (`diaSemanaHoy` sigue admitiendo el 7).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 39; D-43 punto 9, aprobada por Bryan el 22/12/2026): el filtro de clases suma los grupos «Sin entrenador asignado» (`id: null`).
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Entrega 025b. Criterios 25, 27, 29 y 33 (contratos públicos de `specs/025-lista-alumnos/spec.md`, sección «Contrato»):
// - `consultaListaAlumnosSchema` suma `claseId` (UUID, opcional) y `mes` (`EN_CURSO` | `SIGUIENTE`) que solo vale con `claseId` (un `superRefine` lo exige: `mes` sin `claseId`
//   es un error en el campo `mes`); un `claseId` que no es UUID es un error en el campo `claseId`; el esquema sigue siendo estricto (criterios 25 y 27).
// - `clasesDeLaListaSchema` (estricto, en `lista-alumnos.ts`): `mes` y `clases` de `{ id, nivel, diaSemana, horaInicio, horaFin, total, pagoPendiente }`: sin entrenador, aforo ni nombres (criterio 29).
// - `asistenciaDeHoySchema` (estricto, en `panel-entrenador.ts`): `hoy`, `diaSemanaHoy` y `clases` de `{ claseId, alumnos: { alumnoId, estado, horaLlegada }[] }`, con `estado` `PUNTUAL`, `TARDE`,
//   `FALTA` o `SIN_REGISTRO` y `horaLlegada` (`HH:MM`) no nula si y solo si el estado es `PUNTUAL` o `TARDE`; sin nombres, DNI, edad, método, motivo ni quién registró (criterio 33).
// Los esquemas se cargan con importación dinámica del archivo: antes de implementarlos la prueba falla con un mensaje claro y no con un error de tipos. Los casos están escritos a mano, de
// forma independiente de la implementación; se pide solo la forma pública del contrato (`safeParse` de zod). El archivo de la 025a (`lista-alumnos-protegido.test.ts`) no se toca.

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
      `Falta la funcionalidad de la 025b: no se pudo cargar "packages/contratos/src/${archivo}" (${motivo}).`,
      { cause: error },
    );
  }
  for (const nombre of exportaciones) {
    if (modulo[nombre] === undefined) {
      throw new Error(`Falta la funcionalidad de la 025b: "packages/contratos/src/${archivo}" no exporta ${nombre}.`);
    }
  }
  return modulo as T;
}

const camposConError = (resultado: Resultado): string[] =>
  (resultado.error?.issues ?? []).map((problema) => problema.path.map(String).join('.'));

const cargarConsulta = () =>
  cargar<{ consultaListaAlumnosSchema: Esquema }>('lista-alumnos.ts', ['consultaListaAlumnosSchema']);
const cargarClases = () => cargar<{ clasesDeLaListaSchema: Esquema }>('lista-alumnos.ts', ['clasesDeLaListaSchema']);
const cargarAsistencia = () =>
  cargar<{ asistenciaDeHoySchema: Esquema }>('panel-entrenador.ts', ['asistenciaDeHoySchema']);

// ---------------------------------------------------------------------------------------------------------------------
// La consulta con la clase (criterios 25 y 27)
// ---------------------------------------------------------------------------------------------------------------------

describe('criterios 25 y 27: consultaListaAlumnosSchema con claseId y mes', () => {
  it('criterio 25: claseId (UUID) solo, y claseId con mes EN_CURSO o SIGUIENTE, son válidos', async () => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();
    const claseId = randomUUID();

    for (const cuerpo of [{ claseId }, { claseId, mes: 'EN_CURSO' }, { claseId, mes: 'SIGUIENTE' }]) {
      const resultado = consultaListaAlumnosSchema.safeParse(cuerpo);

      expect(resultado.success, `${JSON.stringify(cuerpo)}: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
    }
  });

  it('criterio 25: sin mes, el mes es el en curso (la consulta no trae SIGUIENTE por omisión)', async () => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();

    const resultado = consultaListaAlumnosSchema.safeParse({ claseId: randomUUID() });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    expect([undefined, 'EN_CURSO']).toContain((resultado.data as { mes?: string }).mes);
  });

  it('criterio 25: claseId se conserva tal cual en los datos validados', async () => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();
    const claseId = randomUUID();

    const resultado = consultaListaAlumnosSchema.safeParse({ claseId, mes: 'SIGUIENTE' });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    expect(resultado.data).toMatchObject({ claseId, mes: 'SIGUIENTE' });
  });

  it('criterio 27: con la clase siguen valiendo texto, estado, nivel, conFoto, mensualidad y pagina', async () => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();

    const resultado = consultaListaAlumnosSchema.safeParse({
      claseId: randomUUID(),
      mes: 'SIGUIENTE',
      texto: 'perez ana',
      estado: 'ALUMNO_VENCIDO',
      nivel: 'INTERMEDIO',
      mensualidad: 'POR_VENCER',
      conFoto: true,
      pagina: 2,
    });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });

  it.each([['EN_CURSO'], ['SIGUIENTE']])(
    'criterio 27: mes %s sin claseId es un error en el campo mes (también con otros filtros)',
    async (mes) => {
      const { consultaListaAlumnosSchema } = await cargarConsulta();

      for (const cuerpo of [{ mes }, { mes, pagina: 1 }, { mes, texto: 'ana', nivel: 'BASICO' }]) {
        const resultado = consultaListaAlumnosSchema.safeParse(cuerpo);

        expect(resultado.success, JSON.stringify(cuerpo)).toBe(false);
        expect(camposConError(resultado), JSON.stringify(cuerpo)).toContain('mes');
      }
    },
  );

  it.each([
    ['siguiente (minúsculas)', 'siguiente'],
    ['en_curso (minúsculas)', 'en_curso'],
    ['PROXIMO', 'PROXIMO'],
    ['2026-12', '2026-12'],
    ['una cadena vacía', ''],
    ['un número', 12],
    ['null', null],
    ['un booleano', true],
  ])('criterio 27: mes con %s (con claseId) es un error en el campo mes', async (_nombre, mes) => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();

    const resultado = consultaListaAlumnosSchema.safeParse({ claseId: randomUUID(), mes });

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toContain('mes');
  });

  it.each([
    ['un texto cualquiera', 'no-es-un-uuid'],
    ['una cadena vacía', ''],
    ['un UUID incompleto', '3f2c1d9a-0000-4000-8000'],
    ['un número', 1],
    ['null', null],
    ['una lista', [randomUUID()]],
    ['un objeto', { id: randomUUID() }],
  ])('criterio 27: claseId con %s es un error en el campo claseId', async (_nombre, claseId) => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();

    for (const cuerpo of [{ claseId }, { claseId, mes: 'SIGUIENTE' }]) {
      const resultado = consultaListaAlumnosSchema.safeParse(cuerpo);

      expect(resultado.success, JSON.stringify(cuerpo)).toBe(false);
      expect(camposConError(resultado), JSON.stringify(cuerpo)).toContain('claseId');
    }
  });

  it('criterio 25: el esquema sigue siendo estricto con la clase: academiaId, claseIds, clase y entrenadorId se rechazan', async () => {
    const { consultaListaAlumnosSchema } = await cargarConsulta();
    const claseId = randomUUID();

    expect(consultaListaAlumnosSchema.safeParse({ claseId }).success, 'control: el cuerpo base es válido').toBe(true);
    for (const [clave, valor] of [
      ['academiaId', randomUUID()],
      ['claseIds', [claseId]],
      ['clase', claseId],
      ['entrenadorId', randomUUID()],
      ['porPagina', 50],
    ] as const) {
      expect(consultaListaAlumnosSchema.safeParse({ claseId, [clave]: valor }).success, clave).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Las clases para filtrar y contar (criterio 29)
// ---------------------------------------------------------------------------------------------------------------------

const CLASE_CON_CONTEO = {
  id: randomUUID(),
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  total: 4,
  pagoPendiente: 2,
};
const CLAVES_DE_LA_CLASE_CON_CONTEO = ['diaSemana', 'horaFin', 'horaInicio', 'id', 'nivel', 'pagoPendiente', 'total'];
const CLASES_VALIDAS = { mes: '2026-11', clases: [CLASE_CON_CONTEO] };

describe('criterio 29: clasesDeLaListaSchema (GET /api/alumnos/clases)', () => {
  it('control: la respuesta de ejemplo es válida y tiene exactamente las claves del contrato', async () => {
    const { clasesDeLaListaSchema } = await cargarClases();

    const resultado = clasesDeLaListaSchema.safeParse(CLASES_VALIDAS);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    const datos = resultado.data as { clases: object[] };
    expect(Object.keys(datos).sort()).toEqual(['clases', 'mes']);
    expect(Object.keys(datos.clases[0] as object).sort()).toEqual(CLAVES_DE_LA_CLASE_CON_CONTEO);
  });

  it('038b, criterio 39: un grupo «Sin entrenador asignado» es un elemento con `id: null` y las mismas claves', async () => {
    const { clasesDeLaListaSchema } = await cargarClases();

    const resultado = clasesDeLaListaSchema.safeParse({
      ...CLASES_VALIDAS,
      clases: [CLASE_CON_CONTEO, { ...CLASE_CON_CONTEO, id: null, nivel: 'AVANZADO' }],
    });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });

  it('una academia sin clases activas responde clases: [] y es válido', async () => {
    const { clasesDeLaListaSchema } = await cargarClases();

    expect(clasesDeLaListaSchema.safeParse({ mes: '2026-11', clases: [] }).success).toBe(true);
  });

  it('los tres niveles y el sábado son válidos; un total y un pagoPendiente en cero también', async () => {
    const { clasesDeLaListaSchema } = await cargarClases();

    for (const nivel of ['BASICO', 'INTERMEDIO', 'AVANZADO']) {
      const resultado = clasesDeLaListaSchema.safeParse({
        mes: '2027-01',
        clases: [{ ...CLASE_CON_CONTEO, nivel, diaSemana: 6, total: 0, pagoPendiente: 0 }],
      });
      expect(resultado.success, `${nivel}: ${JSON.stringify(resultado.error?.issues)}`).toBe(true);
    }
  });

  it.each([
    ['entrenadorId', randomUUID()],
    ['entrenador', 'Elena'],
    ['aforo', 20],
    ['activo', true],
    ['alumnos', []],
    ['nombres', 'Ana'],
    ['inscritos', 3],
  ])(
    'una clase con la clave %s (que no es del contrato) se rechaza: sin entrenador, aforo ni nombres',
    async (clave, valor) => {
      const { clasesDeLaListaSchema } = await cargarClases();

      const resultado = clasesDeLaListaSchema.safeParse({
        ...CLASES_VALIDAS,
        clases: [{ ...CLASE_CON_CONTEO, [clave]: valor }],
      });

      expect(resultado.success, clave).toBe(false);
    },
  );

  it('la respuesta con una clave de más en la raíz se rechaza', async () => {
    const { clasesDeLaListaSchema } = await cargarClases();

    expect(clasesDeLaListaSchema.safeParse({ ...CLASES_VALIDAS, pagina: 1 }).success).toBe(false);
    expect(clasesDeLaListaSchema.safeParse({ ...CLASES_VALIDAS, total: 4 }).success).toBe(false);
  });

  it.each(['id', 'nivel', 'diaSemana', 'horaInicio', 'horaFin', 'total', 'pagoPendiente'])(
    'una clase sin la clave %s se rechaza',
    async (clave) => {
      const { clasesDeLaListaSchema } = await cargarClases();
      const clase: Record<string, unknown> = { ...CLASE_CON_CONTEO };
      delete clase[clave];

      expect(clasesDeLaListaSchema.safeParse({ ...CLASES_VALIDAS, clases: [clase] }).success).toBe(false);
    },
  );

  it.each([
    ['mes', { ...CLASES_VALIDAS, mes: '2026-13' }],
    ['mes', { ...CLASES_VALIDAS, mes: 'noviembre' }],
    ['clases.0.id', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, id: 'no-es-un-uuid' }] }],
    ['clases.0.nivel', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, nivel: 'EXPERTO' }] }],
    ['clases.0.diaSemana', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, diaSemana: 0 }] }],
    ['clases.0.diaSemana', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, diaSemana: 8 }] }],
    ['clases.0.horaInicio', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, horaInicio: '18' }] }],
    ['clases.0.horaFin', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, horaFin: '25:00' }] }],
    ['clases.0.total', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, total: -1 }] }],
    ['clases.0.total', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, total: 1.5 }] }],
    ['clases.0.total', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, total: '4' }] }],
    ['clases.0.pagoPendiente', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, pagoPendiente: -1 }] }],
    ['clases.0.pagoPendiente', { ...CLASES_VALIDAS, clases: [{ ...CLASE_CON_CONTEO, pagoPendiente: true }] }],
  ])('el valor inválido en %s se rechaza y el error apunta a ese campo', async (campo, valor) => {
    const { clasesDeLaListaSchema } = await cargarClases();

    const resultado = clasesDeLaListaSchema.safeParse(valor);

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toContain(campo);
  });

  it('index.ts exporta clasesDeLaListaSchema y asistenciaDeHoySchema para que la API y la web los compartan', async () => {
    const modulo = await cargar<Record<string, unknown>>('index.ts', [
      'clasesDeLaListaSchema',
      'asistenciaDeHoySchema',
      'consultaListaAlumnosSchema',
      'miHorarioSchema',
    ]);

    expect(typeof (modulo['clasesDeLaListaSchema'] as Esquema).safeParse).toBe('function');
    expect(typeof (modulo['asistenciaDeHoySchema'] as Esquema).safeParse).toBe('function');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// La asistencia de hoy del entrenador (criterio 33)
// ---------------------------------------------------------------------------------------------------------------------

const ALUMNO_PUNTUAL = { alumnoId: randomUUID(), estado: 'PUNTUAL', horaLlegada: '18:04' };
const ALUMNO_TARDE = { alumnoId: randomUUID(), estado: 'TARDE', horaLlegada: '18:15' };
const ALUMNO_FALTA = { alumnoId: randomUUID(), estado: 'FALTA', horaLlegada: null };
const ALUMNO_SIN_REGISTRO = { alumnoId: randomUUID(), estado: 'SIN_REGISTRO', horaLlegada: null };
const ASISTENCIA_VALIDA = {
  hoy: '2026-11-16',
  diaSemanaHoy: 1,
  clases: [
    { claseId: randomUUID(), alumnos: [ALUMNO_PUNTUAL, ALUMNO_TARDE, ALUMNO_FALTA, ALUMNO_SIN_REGISTRO] },
    { claseId: randomUUID(), alumnos: [] },
  ],
};

describe('criterio 33: asistenciaDeHoySchema (GET /api/mi-horario/asistencia-de-hoy)', () => {
  it('control: la respuesta de ejemplo es válida y tiene exactamente hoy, diaSemanaHoy y clases; cada clase, claseId y alumnos; cada alumno, alumnoId, estado y horaLlegada', async () => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();

    const resultado = asistenciaDeHoySchema.safeParse(ASISTENCIA_VALIDA);

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    const datos = resultado.data as { clases: { alumnos: object[] }[] };
    expect(Object.keys(datos).sort()).toEqual(['clases', 'diaSemanaHoy', 'hoy']);
    expect(Object.keys(datos.clases[0] as object).sort()).toEqual(['alumnos', 'claseId']);
    expect(Object.keys(datos.clases[0]?.alumnos[0] as object).sort()).toEqual(['alumnoId', 'estado', 'horaLlegada']);
  });

  it('un entrenador sin clases hoy responde clases: [] y es válido', async () => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();

    expect(asistenciaDeHoySchema.safeParse({ hoy: '2026-11-15', diaSemanaHoy: 7, clases: [] }).success).toBe(true);
  });

  it.each([
    ['PUNTUAL', '18:04'],
    ['TARDE', '18:15'],
    ['PUNTUAL', '00:00'],
    ['TARDE', '23:59'],
  ])('%s con la hora de llegada %s es válido', async (estado, horaLlegada) => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();

    const resultado = asistenciaDeHoySchema.safeParse({
      ...ASISTENCIA_VALIDA,
      clases: [{ claseId: randomUUID(), alumnos: [{ alumnoId: randomUUID(), estado, horaLlegada }] }],
    });

    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
  });

  it.each([['PUNTUAL'], ['TARDE']])(
    'horaLlegada nula con %s se rechaza: la hora de llegada es obligatoria con una asistencia',
    async (estado) => {
      const { asistenciaDeHoySchema } = await cargarAsistencia();

      const resultado = asistenciaDeHoySchema.safeParse({
        ...ASISTENCIA_VALIDA,
        clases: [{ claseId: randomUUID(), alumnos: [{ alumnoId: randomUUID(), estado, horaLlegada: null }] }],
      });

      expect(resultado.success).toBe(false);
    },
  );

  it.each([['FALTA'], ['SIN_REGISTRO']])(
    '%s con una hora de llegada se rechaza: sin asistencia no hay hora',
    async (estado) => {
      const { asistenciaDeHoySchema } = await cargarAsistencia();

      const resultado = asistenciaDeHoySchema.safeParse({
        ...ASISTENCIA_VALIDA,
        clases: [{ claseId: randomUUID(), alumnos: [{ alumnoId: randomUUID(), estado, horaLlegada: '18:04' }] }],
      });

      expect(resultado.success).toBe(false);
    },
  );

  it('horaLlegada no puede faltar como clave: la clave va siempre, con null cuando no hay asistencia', async () => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();

    const sinClave = asistenciaDeHoySchema.safeParse({
      ...ASISTENCIA_VALIDA,
      clases: [{ claseId: randomUUID(), alumnos: [{ alumnoId: randomUUID(), estado: 'FALTA' }] }],
    });

    expect(sinClave.success).toBe(false);
  });

  it.each(['18:4', '1804', '18:04:00', '24:00', '18:60', 'tarde', '', 1804])(
    'la hora de llegada %j (que no es HH:MM) se rechaza',
    async (horaLlegada) => {
      const { asistenciaDeHoySchema } = await cargarAsistencia();

      const resultado = asistenciaDeHoySchema.safeParse({
        ...ASISTENCIA_VALIDA,
        clases: [{ claseId: randomUUID(), alumnos: [{ alumnoId: randomUUID(), estado: 'PUNTUAL', horaLlegada }] }],
      });

      expect(resultado.success).toBe(false);
    },
  );

  it.each(['AUSENTE', 'ASISTIO', 'puntual', 'JUSTIFICADA', '', null, 1])(
    'el estado %j (que no es PUNTUAL, TARDE, FALTA ni SIN_REGISTRO) se rechaza',
    async (estado) => {
      const { asistenciaDeHoySchema } = await cargarAsistencia();

      const resultado = asistenciaDeHoySchema.safeParse({
        ...ASISTENCIA_VALIDA,
        clases: [{ claseId: randomUUID(), alumnos: [{ alumnoId: randomUUID(), estado, horaLlegada: null }] }],
      });

      expect(resultado.success).toBe(false);
    },
  );

  it.each([
    ['nombres', 'Ana'],
    ['apellidos', 'Perez'],
    ['dni', '12345678'],
    ['edad', 12],
    ['nivel', 'BASICO'],
    ['metodo', 'QR'],
    ['motivo', 'Llegó tarde'],
    ['registradoPor', randomUUID()],
    ['avisoMedico', true],
    ['claseId', randomUUID()],
  ])(
    'un alumno con la clave %s (que no es del contrato) se rechaza: sin nombres, DNI, edad, método, motivo ni quién registró',
    async (clave, valor) => {
      const { asistenciaDeHoySchema } = await cargarAsistencia();

      const resultado = asistenciaDeHoySchema.safeParse({
        ...ASISTENCIA_VALIDA,
        clases: [{ claseId: randomUUID(), alumnos: [{ ...ALUMNO_PUNTUAL, [clave]: valor }] }],
      });

      expect(resultado.success, clave).toBe(false);
    },
  );

  it.each([
    ['nivel', 'BASICO'],
    ['horaInicio', '18:00'],
    ['inscritos', 3],
    ['entrenadorId', randomUUID()],
  ])('una clase con la clave %s (que no es del contrato) se rechaza', async (clave, valor) => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();

    const resultado = asistenciaDeHoySchema.safeParse({
      ...ASISTENCIA_VALIDA,
      clases: [{ claseId: randomUUID(), alumnos: [], [clave]: valor }],
    });

    expect(resultado.success, clave).toBe(false);
  });

  it('la respuesta con una clave de más en la raíz (mes, entrenadorId, academiaId) se rechaza', async () => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();

    for (const [clave, valor] of [
      ['mes', '2026-11'],
      ['entrenadorId', randomUUID()],
      ['academiaId', randomUUID()],
    ] as const) {
      expect(asistenciaDeHoySchema.safeParse({ ...ASISTENCIA_VALIDA, [clave]: valor }).success, clave).toBe(false);
    }
  });

  it.each([
    ['hoy', { ...ASISTENCIA_VALIDA, hoy: '16/11/2026' }],
    ['hoy', { ...ASISTENCIA_VALIDA, hoy: '2026-02-30' }],
    ['diaSemanaHoy', { ...ASISTENCIA_VALIDA, diaSemanaHoy: 0 }],
    ['diaSemanaHoy', { ...ASISTENCIA_VALIDA, diaSemanaHoy: 8 }],
    ['diaSemanaHoy', { ...ASISTENCIA_VALIDA, diaSemanaHoy: 1.5 }],
    ['clases.0.claseId', { ...ASISTENCIA_VALIDA, clases: [{ claseId: 'no-es-un-uuid', alumnos: [] }] }],
    [
      'clases.0.alumnos.0.alumnoId',
      { ...ASISTENCIA_VALIDA, clases: [{ claseId: randomUUID(), alumnos: [{ ...ALUMNO_PUNTUAL, alumnoId: '123' }] }] },
    ],
  ])('el valor inválido en %s se rechaza y el error apunta a ese campo', async (campo, valor) => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();

    const resultado = asistenciaDeHoySchema.safeParse(valor);

    expect(resultado.success).toBe(false);
    expect(camposConError(resultado)).toContain(campo);
  });

  it.each(['hoy', 'diaSemanaHoy', 'clases'])('la respuesta sin la clave %s se rechaza', async (clave) => {
    const { asistenciaDeHoySchema } = await cargarAsistencia();
    const respuesta: Record<string, unknown> = { ...ASISTENCIA_VALIDA };
    delete respuesta[clave];

    expect(asistenciaDeHoySchema.safeParse(respuesta).success).toBe(false);
  });
});
