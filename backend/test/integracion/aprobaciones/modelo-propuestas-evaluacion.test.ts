// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  columnasDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  politicasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
  AL_ACTUALIZAR,
  AL_INSERTAR,
  ANTES,
  POR_FILA,
} from '../../utilidades/catalogo-evaluaciones';
import { problemasDeLaPolitica } from '../../utilidades/politicas';
import {
  actualizar041,
  type Columnas041,
  crearEscenarioDelModelo,
  type EscenarioDelModelo,
  exigirTablasDe041,
  fila041,
  filas041,
  insertar041,
  type Padres041,
  propuestaValida,
  RESUELTA_041,
} from '../../utilidades/propuestas-041-c';

// Criterio 10 (crítico, D-23, P6): `propuestas_evaluacion` guarda cada versión que envía el entrenador y `evaluaciones` solo lo confirmado. Como app y como dueño de las tablas:
//   - dos `PENDIENTE` del mismo alumno, mes y entrenador, 23505; las reglas de contenido de `evaluaciones` (013) valen también aquí (23514);
//   - un `INSERT` que no es `PENDIENTE` o trae resolución, un cambio de contenido, autor, alumno o mes, y resolver dos veces, 23514 (o 42501 como app);
//   - una confirmada o rechazada sin quién y cuándo, y una rechazada sin motivo, 23514; `DELETE` como app, 42501;
//   - alumno, entrenador o quien resuelve de otra academia, 23503; RLS activada y forzada con la forma del criterio 132 de 001 (sin `DELETE`);
//   - trigger `BEFORE INSERT OR UPDATE` de estados y `UPDATE` de la app solo del estado, la resolución y `actualizado_en` («Cambios al modelo de datos»).
// Lecturas estrictas elegidas: como app un cambio prohibido puede fallar con 23514 (trigger) o 42501 (sin privilegio de columna); como dueño solo con 23514; `ANULADA` no es un estado de una evaluación
// (spec: «`estado` (sin `ANULADA`)»): 23514; `REEMPLAZADA` no lleva resolución (la pone el envío del entrenador, no una persona que resuelve).

const ROLES = ['propietario', 'app'] as const;
const PROHIBIDO: Readonly<Record<RolPruebas, readonly string[]>> = {
  propietario: ['23514'],
  app: ['23514', '42501'],
};
const NUEVE_CAMPOS = [
  'nivel_crol',
  'nivel_espalda',
  'nivel_pecho',
  'nivel_mariposa',
  'resistencia',
  'respiracion',
  'tiempo_25m_cs',
  'tiempo_50m_cs',
  'observaciones',
] as const;

const codigoDe = async (trabajo: Promise<unknown>): Promise<string> => {
  try {
    await trabajo;
    return 'SIN_ERROR';
  } catch (error) {
    return (error as { code?: string }).code ?? (error as Error).message;
  }
};

describe.each(ROLES)('criterio 10: propuestas_evaluacion, como %s', (rol) => {
  let m: EscenarioDelModelo;

  beforeAll(async () => {
    m = await crearEscenarioDelModelo();
  });
  beforeEach(exigirTablasDe041);

  const insertar = (p: Padres041, columnas: Columnas041) =>
    insertar041('propuestas_evaluacion', rol, p.academiaId, columnas);
  const actualizar = (p: Padres041, id: string, cambios: Columnas041) =>
    actualizar041('propuestas_evaluacion', rol, p.academiaId, id, cambios);
  const leida = (p: Padres041, id: string) => fila041('propuestas_evaluacion', p.academiaId, id);

  /** La fila se rechaza con `codigos` y la academia no gana ninguna propuesta. */
  async function rechazada(p: Padres041, columnas: Columnas041, codigos: readonly string[]): Promise<void> {
    const antes = (await filas041('propuestas_evaluacion', p.academiaId)).length;
    expect(codigos, `código recibido`).toContain(await codigoDe(insertar(p, columnas)));
    expect(await filas041('propuestas_evaluacion', p.academiaId)).toHaveLength(antes);
  }

  /** Crea una propuesta `PENDIENTE` (como dueño) y la pasa a `estado` como dueño; devuelve sus padres y su id. */
  async function enEstado(estado: 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'REEMPLAZADA') {
    const p = await m.nuevos();
    const datos = propuestaValida(p);
    const id = datos['id'] as string;
    await insertar041('propuestas_evaluacion', 'propietario', p.academiaId, datos);
    if (estado !== 'PENDIENTE') {
      await actualizar041('propuestas_evaluacion', 'propietario', p.academiaId, id, {
        estado,
        ...(estado === 'REEMPLAZADA' ? {} : { resuelta_por: m.e.secretariaA.id, resuelta_en: RESUELTA_041 }),
        ...(estado === 'RECHAZADA' ? { motivo_rechazo: 'Todavía no domina la respiración' } : {}),
        actualizado_en: RESUELTA_041,
      });
    }
    return { p, id };
  }

  it('criterio 10: una propuesta PENDIENTE válida se acepta, con su contenido tal cual', async () => {
    const p = await m.nuevos();
    const datos = propuestaValida(p, { observaciones: 'Mejoró la patada' });

    await insertar(p, datos);

    expect(await leida(p, datos['id'] as string)).toMatchObject({
      alumno_id: p.alumnoId,
      entrenador_id: p.entrenadorId,
      anio: 2026,
      mes: 11,
      nivel_crol: 'INTERMEDIO',
      observaciones: 'Mejoró la patada',
      estado: 'PENDIENTE',
      resuelta_por: null,
      resuelta_en: null,
      motivo_rechazo: null,
    });
  });

  describe('una sola PENDIENTE por alumno, mes y entrenador', () => {
    it('criterio 10: una segunda PENDIENTE del mismo alumno, mes y entrenador falla con 23505', async () => {
      const p = await m.nuevos();
      await insertar(p, propuestaValida(p));

      await rechazada(p, propuestaValida(p, { nivel_crol: 'AVANZADO' }), ['23505']);
    });

    it('criterio 10: con otro entrenador, otro mes, otro año u otro alumno la segunda PENDIENTE se acepta', async () => {
      const p = await m.nuevos();
      const otro = await m.nuevos();
      await insertar(p, propuestaValida(p));

      await insertar(p, propuestaValida(p, { entrenador_id: m.otroEntrenadorA.id }));
      await insertar(p, propuestaValida(p, { mes: 10 }));
      await insertar(p, propuestaValida(p, { anio: 2027 }));
      await insertar(otro, propuestaValida(otro, { entrenador_id: p.entrenadorId }));
    });

    it('criterio 10: varias versiones REEMPLAZADA, RECHAZADA o CONFIRMADA no chocan con la PENDIENTE', async () => {
      const { p, id } = await enEstado('REEMPLAZADA');
      for (const estado of ['CONFIRMADA', 'RECHAZADA', 'REEMPLAZADA'] as const) {
        const datos = propuestaValida(p);
        await insertar041('propuestas_evaluacion', 'propietario', p.academiaId, datos);
        await actualizar041('propuestas_evaluacion', 'propietario', p.academiaId, datos['id'] as string, {
          estado,
          ...(estado === 'REEMPLAZADA' ? {} : { resuelta_por: m.e.secretariaA.id, resuelta_en: RESUELTA_041 }),
          ...(estado === 'RECHAZADA' ? { motivo_rechazo: 'No corresponde' } : {}),
          actualizado_en: RESUELTA_041,
        });
      }

      await insertar(p, propuestaValida(p));

      expect(await leida(p, id)).toMatchObject({ estado: 'REEMPLAZADA' });
    });
  });

  describe('las reglas de contenido de evaluaciones (013)', () => {
    it('criterio 10: los nueve campos nulos fallan con 23514', async () => {
      const p = await m.nuevos();

      await rechazada(p, propuestaValida(p, { nivel_crol: null }), ['23514']);
    });

    it.each(NUEVE_CAMPOS.slice(1))('criterio 10: %s solo basta para que no esté vacía', async (campo) => {
      const p = await m.nuevos();
      const valor = campo.startsWith('tiempo') ? 1845 : campo === 'observaciones' ? 'Solo esto' : 'BASICO';
      const datos = propuestaValida(p, { nivel_crol: null, [campo]: valor });

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toBeDefined();
    });

    it.each([
      ['mes 13', { mes: 13 }],
      ['mes 0', { mes: 0 }],
      ['año 1999', { anio: 1999 }],
      ['año 2101', { anio: 2101 }],
      ['tiempo de 25 m de 99 centésimas', { tiempo_25m_cs: 99 }],
      ['tiempo de 25 m de 60 000 centésimas', { tiempo_25m_cs: 60_000 }],
      ['tiempo de 50 m de 99 centésimas', { tiempo_50m_cs: 99 }],
      ['tiempo de 50 m de 60 000 centésimas', { tiempo_50m_cs: 60_000 }],
      ['observaciones solo con espacios', { observaciones: '    ' }],
      ['observaciones vacías', { observaciones: '' }],
      ['observaciones de 1 001 caracteres', { observaciones: 'a'.repeat(1001) }],
    ])('criterio 10: %s falla con 23514', async (_nombre, sobre) => {
      const p = await m.nuevos();

      await rechazada(p, propuestaValida(p, sobre), ['23514']);
    });

    it.each([
      ['tiempo de 25 m de 100 centésimas', { tiempo_25m_cs: 100 }],
      ['tiempo de 50 m de 59 999 centésimas', { tiempo_50m_cs: 59_999 }],
      ['observaciones de 1 000 caracteres', { observaciones: 'a'.repeat(1000) }],
    ])('criterio 10: %s se acepta', async (_nombre, sobre) => {
      const p = await m.nuevos();

      await insertar(p, propuestaValida(p, sobre));
    });
  });

  describe('el INSERT solo crea una PENDIENTE sin resolución', () => {
    it.each(['CONFIRMADA', 'RECHAZADA', 'REEMPLAZADA', 'ANULADA'])(
      'criterio 10: un INSERT en estado %s falla con 23514, aunque traiga su resolución completa',
      async (estado) => {
        const p = await m.nuevos();

        await rechazada(
          p,
          propuestaValida(p, {
            estado,
            resuelta_por: m.e.secretariaA.id,
            resuelta_en: RESUELTA_041,
            motivo_rechazo: estado === 'RECHAZADA' ? 'No corresponde' : null,
          }),
          ['23514'],
        );
      },
    );

    it.each([
      ['resuelta_por', (s: string) => ({ resuelta_por: s })],
      ['resuelta_en', () => ({ resuelta_en: RESUELTA_041 })],
      ['motivo_rechazo', () => ({ motivo_rechazo: 'No corresponde' })],
    ])('criterio 10: un INSERT PENDIENTE que trae %s falla con 23514', async (_nombre, sobre) => {
      const p = await m.nuevos();

      await rechazada(p, propuestaValida(p, sobre(m.e.secretariaA.id)), ['23514']);
    });
  });

  describe('las transiciones', () => {
    it.each([
      ['CONFIRMADA', { resuelta_en: RESUELTA_041 }],
      ['RECHAZADA', { resuelta_en: RESUELTA_041, motivo_rechazo: 'No corresponde' }],
      ['REEMPLAZADA', {}],
    ])('criterio 10: PENDIENTE pasa a %s', async (estado, extra) => {
      const { p, id } = await enEstado('PENDIENTE');

      const afectadas = await actualizar(p, id, {
        estado,
        ...extra,
        ...(estado === 'REEMPLAZADA' ? {} : { resuelta_por: m.e.secretariaA.id }),
        actualizado_en: RESUELTA_041,
      });

      expect(afectadas).toBe(1);
      expect(await leida(p, id)).toMatchObject({ estado, nivel_crol: 'INTERMEDIO' });
    });

    it.each([
      ['CONFIRMADA sin quién', { estado: 'CONFIRMADA', resuelta_en: RESUELTA_041 }],
      ['CONFIRMADA sin cuándo', { estado: 'CONFIRMADA', resuelta_por: 'RESUELVE' }],
      ['CONFIRMADA sin quién ni cuándo', { estado: 'CONFIRMADA' }],
      ['RECHAZADA sin quién', { estado: 'RECHAZADA', resuelta_en: RESUELTA_041, motivo_rechazo: 'No corresponde' }],
      ['RECHAZADA sin cuándo', { estado: 'RECHAZADA', resuelta_por: 'RESUELVE', motivo_rechazo: 'No corresponde' }],
      ['RECHAZADA sin motivo', { estado: 'RECHAZADA', resuelta_por: 'RESUELVE', resuelta_en: RESUELTA_041 }],
      ['ANULADA', { estado: 'ANULADA', resuelta_por: 'RESUELVE', resuelta_en: RESUELTA_041 }],
    ])('criterio 10: de PENDIENTE a %s falla con 23514 y queda PENDIENTE', async (_nombre, cambios) => {
      const { p, id } = await enEstado('PENDIENTE');
      const antes = await leida(p, id);
      const conQuien = Object.fromEntries(
        Object.entries(cambios).map(([clave, valor]) => [clave, valor === 'RESUELVE' ? m.e.secretariaA.id : valor]),
      );

      expect(['23514']).toContain(await codigoDe(actualizar(p, id, conQuien)));

      expect(await leida(p, id)).toEqual(antes);
    });

    it.each(['CONFIRMADA', 'RECHAZADA', 'REEMPLAZADA'] as const)(
      'criterio 10: una propuesta %s no se vuelve a resolver ni vuelve a PENDIENTE (23514)',
      async (estado) => {
        const { p, id } = await enEstado(estado);
        const antes = await leida(p, id);
        const intentos: Columnas041[] = [
          { estado: 'CONFIRMADA', resuelta_por: m.e.adminA.id, resuelta_en: RESUELTA_041, motivo_rechazo: null },
          {
            estado: 'RECHAZADA',
            resuelta_por: m.e.adminA.id,
            resuelta_en: RESUELTA_041,
            motivo_rechazo: 'Cambio de opinión',
          },
          { estado: 'PENDIENTE', resuelta_por: null, resuelta_en: null, motivo_rechazo: null },
          { estado: 'REEMPLAZADA' },
          { resuelta_por: m.e.adminA.id },
        ];

        for (const cambios of intentos) {
          expect(PROHIBIDO[rol], `${estado} → ${JSON.stringify(cambios)}`).toContain(
            await codigoDe(actualizar(p, id, cambios)),
          );
        }

        expect(await leida(p, id)).toEqual(antes);
      },
    );
  });

  describe('el contenido, el autor, el alumno y el mes no cambian', () => {
    it.each([
      ['nivel_crol', 'AVANZADO'],
      ['nivel_espalda', 'BASICO'],
      ['nivel_pecho', 'BASICO'],
      ['nivel_mariposa', 'BASICO'],
      ['resistencia', 'BASICO'],
      ['respiracion', 'BASICO'],
      ['tiempo_25m_cs', 1700],
      ['tiempo_50m_cs', 3900],
      ['observaciones', 'Otra cosa'],
      ['anio', 2027],
      ['mes', 10],
      ['creado_en', RESUELTA_041],
    ])(
      'criterio 10: cambiar %s de una PENDIENTE falla, también junto con confirmarla, y la fila queda igual',
      async (columna, valor) => {
        const { p, id } = await enEstado('PENDIENTE');
        const antes = await leida(p, id);

        expect(PROHIBIDO[rol]).toContain(await codigoDe(actualizar(p, id, { [columna]: valor })));
        expect(PROHIBIDO[rol]).toContain(
          await codigoDe(
            actualizar(p, id, {
              [columna]: valor,
              estado: 'CONFIRMADA',
              resuelta_por: m.e.secretariaA.id,
              resuelta_en: RESUELTA_041,
            }),
          ),
        );

        expect(await leida(p, id)).toEqual(antes);
      },
    );

    it('criterio 10: cambiar el alumno o el entrenador (a otros de la misma academia) falla y la fila queda igual', async () => {
      const { p, id } = await enEstado('PENDIENTE');
      const otro = await m.nuevos();
      const antes = await leida(p, id);

      for (const cambios of [{ alumno_id: otro.alumnoId }, { entrenador_id: m.otroEntrenadorA.id }]) {
        expect(PROHIBIDO[rol], JSON.stringify(Object.keys(cambios))).toContain(
          await codigoDe(actualizar(p, id, cambios)),
        );
      }

      expect(await leida(p, id)).toEqual(antes);
    });
  });

  describe('las llaves compuestas', () => {
    it('criterio 10: un alumno o un entrenador de otra academia falla con 23503 y B no recibe nada', async () => {
      const p = await m.nuevos();
      const deB = await m.nuevos('B');

      await rechazada(p, propuestaValida(p, { alumno_id: deB.alumnoId }), ['23503']);
      await rechazada(p, propuestaValida(p, { entrenador_id: m.entrenadorB.id }), ['23503']);

      expect(await filas041('propuestas_evaluacion', m.e.B.id)).toEqual([]);
    });

    it('criterio 10: resolver con una persona de otra academia falla con 23503 y queda PENDIENTE', async () => {
      const { p, id } = await enEstado('PENDIENTE');

      expect(
        await codigoDe(
          actualizar(p, id, {
            estado: 'CONFIRMADA',
            resuelta_por: m.e.secretariaB.id,
            resuelta_en: RESUELTA_041,
          }),
        ),
      ).toBe('23503');

      expect(await leida(p, id)).toMatchObject({ estado: 'PENDIENTE' });
    });
  });
});

describe('criterio 10: catálogo, RLS y privilegios de propuestas_evaluacion', () => {
  let m: EscenarioDelModelo;

  beforeAll(async () => {
    m = await crearEscenarioDelModelo();
  });
  beforeEach(exigirTablasDe041);

  const TABLA = 'propuestas_evaluacion';

  it('criterio 10: tiene las columnas de la spec y el tipo estado_propuesta con sus cinco valores; evaluaciones no cambia', async () => {
    const columnas = await columnasDe(TABLA);
    for (const nombre of [
      'id',
      'academia_id',
      'alumno_id',
      'entrenador_id',
      'anio',
      'mes',
      ...NUEVE_CAMPOS,
      'estado',
      'resuelta_por',
      'resuelta_en',
      'motivo_rechazo',
      'creado_en',
      'actualizado_en',
    ]) {
      expect(columnas.has(nombre), `falta la columna ${nombre}`).toBe(true);
    }
    expect(columnas.get('estado')?.tipo).toBe('estado_propuesta');
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel AS valor FROM pg_catalog.pg_enum e
        WHERE e.enumtypid = 'public.estado_propuesta'::regtype ORDER BY e.enumsortorder`,
    );
    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual([
      'PENDIENTE',
      'CONFIRMADA',
      'RECHAZADA',
      'REEMPLAZADA',
      'ANULADA',
    ]);
    const evaluaciones = await columnasDe('evaluaciones');
    for (const nombre of ['estado', 'resuelta_por', 'resuelta_en', 'motivo_rechazo']) {
      expect(evaluaciones.has(nombre), `evaluaciones no gana ${nombre}`).toBe(false);
    }
  });

  it('criterio 10: sus llaves son compuestas, empiezan por academia_id y ninguna borra en cascada', async () => {
    expect(await llavesCompuestasDe(TABLA)).toEqual(
      expect.arrayContaining([
        'academia_id,alumno_id->alumnos(academia_id,id)',
        'academia_id,entrenador_id->usuarios(academia_id,id)',
        'academia_id,resuelta_por->usuarios(academia_id,id)',
      ]),
    );
    for (const llave of await llavesForaneasDe(TABLA)) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada`).toContain(llave.al_borrar);
      if (llave.destino !== 'academias') expect(llave.columnas[0]).toBe('academia_id');
    }
  });

  it('criterio 10: tiene un trigger BEFORE INSERT OR UPDATE por fila, SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const trigger = (await triggersDe(TABLA)).find(
      (uno) =>
        (uno.tipo & (POR_FILA | ANTES | AL_INSERTAR | AL_ACTUALIZAR)) ===
        (POR_FILA | ANTES | AL_INSERTAR | AL_ACTUALIZAR),
    );

    expect(trigger, 'falta el trigger de estados BEFORE INSERT OR UPDATE').toBeDefined();
    expect(trigger!.habilitado).toBe('O');
    expect(trigger!.security_definer).toBe(false);
    expect((trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor))).toBe(true);
    expect(trigger!.ejecuta_public).toBe(false);
  });

  it('criterio 10: tiene la RLS activada y forzada y políticas de SELECT, INSERT y UPDATE con la forma del criterio 132 de 001, sin DELETE', async () => {
    expect(await rlsDe(TABLA)).toEqual([{ activada: true, forzada: true }]);
    const politicas = await politicasDe(TABLA);
    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
  });

  it('criterio 10: la app tiene SELECT e INSERT y solo actualiza el estado, la resolución y actualizado_en', async () => {
    expect(await privilegiosDeTabla(TABLA)).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
    const { actualizables, conReferences } = await privilegiosDeColumna(TABLA);
    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'estado', 'motivo_rechazo', 'resuelta_en', 'resuelta_por'].sort(),
    );
    expect(conReferences).toEqual([]);
  });

  it('criterio 10: como app, DELETE y TRUNCATE fallan con 42501 y la fila sigue', async () => {
    const p = await m.nuevos();
    const datos = propuestaValida(p);
    await insertar041(TABLA, 'propietario', p.academiaId, datos);
    const comoApp = (sql: string, parametros: unknown[] = []) =>
      ejecutarComo('app', sql, parametros, { academiaId: p.academiaId });

    expect(await codigoDe(comoApp('DELETE FROM propuestas_evaluacion WHERE id = $1', [datos['id']]))).toBe('42501');
    expect(await codigoDe(comoApp('TRUNCATE propuestas_evaluacion'))).toBe('42501');

    expect(await fila041(TABLA, p.academiaId, datos['id'] as string)).toBeDefined();
  });

  it('criterio 10: con la academia A en el contexto, las de B no se leen, no se cambian y no se crean; sin contexto o en plataforma no se ve nada (D-23, D-29)', async () => {
    const a = await m.nuevos();
    const b = await m.nuevos('B');
    const deA = propuestaValida(a);
    const deB = propuestaValida(b);
    await insertar041(TABLA, 'propietario', a.academiaId, deA);
    await insertar041(TABLA, 'propietario', b.academiaId, deB);
    const idsDe = async (contexto: { academiaId?: string; plataforma?: boolean | string }) => {
      const { rows } = await ejecutarComo(
        'app',
        'SELECT id::text AS id FROM propuestas_evaluacion ORDER BY 1',
        [],
        contexto,
      );
      return (rows as { id: string }[]).map((fila) => fila.id);
    };

    const vistas = await idsDe({ academiaId: a.academiaId });
    expect(vistas).toContain(deA['id']);
    expect(vistas).not.toContain(deB['id']);
    expect(await idsDe({ plataforma: true })).toEqual([]);
    expect(await idsDe({})).toEqual([]);
    expect(await idsDe({ academiaId: '' })).toEqual([]);

    expect(
      await actualizar041(
        TABLA,
        'app',
        b.academiaId,
        deB['id'] as string,
        { estado: 'REEMPLAZADA', actualizado_en: RESUELTA_041 },
        { academiaId: a.academiaId },
      ),
    ).toBe(0);
    expect(await fila041(TABLA, b.academiaId, deB['id'] as string)).toMatchObject({ estado: 'PENDIENTE' });
    expect(
      await codigoDe(
        insertar041(TABLA, 'app', b.academiaId, propuestaValida(await m.nuevos('B')), { academiaId: a.academiaId }),
      ),
    ).toBe('42501');
  });
});
