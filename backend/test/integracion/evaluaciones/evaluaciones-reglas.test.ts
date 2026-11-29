// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  actualizarEvaluacion,
  type Columnas,
  exigirTablasDe013,
  filaEvaluacionValida,
  insertarEvaluacion,
  leerEvaluaciones,
  type PadresDeLaEvaluacion,
} from '../../utilidades/escenario-evaluaciones';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 1 (crítico, HU-21, D-12, D-23), parte del comportamiento: un INSERT o un UPDATE directo en `evaluaciones`, como app y como dueño de las tablas (los `CHECK`, el único y las llaves valen también para el dueño), falla con:
//   - 23505 (`evaluaciones_alumno_mes_entrenador_key`) con dos filas del mismo alumno, mes y entrenador; otro entrenador, otro mes u otro alumno no chocan;
//   - 23514 con una evaluación vacía (los nueve campos nulos), un mes 13 o 0, un año fuera de 2000 a 2100, un tiempo de 99 o de 60 000 centésimas (100 y 59 999 se aceptan), observaciones solo con espacios, vacías o de más de 1 000 caracteres (1 000 se aceptan);
//   - 23503 con un alumno o un entrenador de otra academia (las llaves compuestas).
// Como app, además: `DELETE` y `TRUNCATE` y el `UPDATE` de `alumno_id`, `entrenador_id`, `anio` o `mes` fallan con 42501 (sin privilegio), y el `UPDATE` de los nueve campos y de `actualizado_en` sí funciona. Con la academia A en el contexto, ninguna fila de B se lee ni se cambia (RLS):
// el `INSERT` con la academia de B falla con 42501 y el `UPDATE` de una fila de B afecta 0 filas; sin contexto o en contexto de plataforma, 0 filas (D-29).
// Lecturas estrictas elegidas: cada rol corre con su propia base de filas; cada uno de los nueve campos, solo, basta para que la evaluación no esté vacía; un `UPDATE` que deja los nueve campos nulos también es 23514; las filas se leen como dueño filtrando por `academia_id`
// (sirve con un dueño superusuario o no).

const ROLES = ['propietario', 'app'] as const;

describe.each(ROLES)('criterio 1: CHECK, único y llaves de evaluaciones, como %s', (rol) => {
  let e: EscenarioPagos;
  let entrenadoraB: UsuarioDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    entrenadoraB = await crearUsuarioDePrueba({
      academiaId: e.B.id,
      rol: 'ENTRENADOR',
      nombres: 'Berta',
      apellidos: 'DeBZq',
    });
  });
  beforeEach(exigirTablasDe013);

  type Padres = PadresDeLaEvaluacion & { academiaId: string };

  /** Un alumno nuevo (de A o de B) y su entrenador. */
  async function padresNuevos(academia: 'A' | 'B' = 'A'): Promise<Padres> {
    const esA = academia === 'A';
    const cliente = await sembrarSolicitud(esA ? e.A.id : e.B.id, {
      planId: esA ? e.plan.id : e.planB.id,
      claseIds: [esA ? e.lunes.id : e.lunesB.id],
    });
    return {
      academiaId: esA ? e.A.id : e.B.id,
      alumnoId: cliente.alumnoId,
      entrenadorId: esA ? e.entrenadorA.id : entrenadoraB.id,
    };
  }

  const fila = (p: Padres, sobre: Columnas = {}) => filaEvaluacionValida(p, sobre);
  const insertar = (p: Padres, columnas: Columnas) => insertarEvaluacion(rol, p.academiaId, columnas);
  const leida = async (p: Padres, id: string) => (await leerEvaluaciones(p.academiaId)).find((f) => f.id === id);

  /** La fila se rechaza con `code` (y, si se indica, por esa restricción) y la academia no gana ninguna evaluación. */
  async function rechazada(p: Padres, columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerEvaluaciones(p.academiaId)).length;
    await expect(insertar(p, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerEvaluaciones(p.academiaId)).toHaveLength(antes);
  }

  describe('el control: una evaluación válida se acepta', () => {
    it('criterio 1: una evaluación con el nivel de crol y sin más datos se acepta', async () => {
      const p = await padresNuevos();
      const datos = fila(p);

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toMatchObject({
        alumno_id: p.alumnoId,
        entrenador_id: p.entrenadorId,
        anio: 2026,
        mes: 11,
        nivel_crol: 'INTERMEDIO',
        nivel_espalda: null,
        tiempo_25m_cs: null,
        observaciones: null,
      });
    });

    it('criterio 1: una evaluación con los nueve campos llenos se acepta', async () => {
      const p = await padresNuevos();
      const datos = fila(p, {
        nivel_crol: 'BASICO',
        nivel_espalda: 'INTERMEDIO',
        nivel_pecho: 'AVANZADO',
        nivel_mariposa: 'BASICO',
        resistencia: 'INTERMEDIO',
        respiracion: 'AVANZADO',
        tiempo_25m_cs: 1845,
        tiempo_50m_cs: 4020,
        observaciones: 'Mejoró la patada',
      });

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toMatchObject({ nivel_pecho: 'AVANZADO', tiempo_50m_cs: 4020 });
    });
  });

  describe('una evaluación por alumno, mes y entrenador (evaluaciones_alumno_mes_entrenador_key)', () => {
    it('criterio 1: dos filas del mismo alumno, mes y entrenador fallan con 23505 en evaluaciones_alumno_mes_entrenador_key', async () => {
      const p = await padresNuevos();
      await insertar(p, fila(p));

      await rechazada(p, fila(p, { nivel_crol: 'AVANZADO' }), '23505', 'evaluaciones_alumno_mes_entrenador_key');
    });

    it('criterio 1: otro entrenador (mismo alumno y mes), otro mes u otro año (mismo entrenador) y otro alumno (mismo entrenador y mes) se aceptan', async () => {
      const p = await padresNuevos();
      const otro = await padresNuevos();
      const otroEntrenador = await crearUsuarioDePrueba({
        academiaId: e.A.id,
        rol: 'ENTRENADOR',
        nombres: 'Otro',
        apellidos: 'EntrenadorZq',
      });
      await insertar(p, fila(p));

      await insertar(p, fila(p, { entrenador_id: otroEntrenador.id }));
      await insertar(p, fila(p, { mes: 10 }));
      await insertar(p, fila(p, { anio: 2027 }));
      await insertar({ ...p, alumnoId: otro.alumnoId }, fila({ ...p, alumnoId: otro.alumnoId }));

      expect((await leerEvaluaciones(p.academiaId)).filter((f) => f.alumno_id === p.alumnoId)).toHaveLength(4);
    });
  });

  describe('los CHECK', () => {
    it('criterio 1: una evaluación con los nueve campos nulos falla con 23514', async () => {
      const p = await padresNuevos();

      await rechazada(p, fila(p, { nivel_crol: null }), '23514');
    });

    it.each([
      ['nivel_crol', 'BASICO'],
      ['nivel_espalda', 'INTERMEDIO'],
      ['nivel_pecho', 'AVANZADO'],
      ['nivel_mariposa', 'BASICO'],
      ['resistencia', 'INTERMEDIO'],
      ['respiracion', 'AVANZADO'],
      ['tiempo_25m_cs', 1845],
      ['tiempo_50m_cs', 4020],
      ['observaciones', 'Solo una observación'],
    ])(
      'criterio 1: %s solo, con los otros ocho campos nulos, basta para que la evaluación no esté vacía',
      async (campo, valor) => {
        const p = await padresNuevos();
        const datos = fila(p, { nivel_crol: null, [campo]: valor });

        await insertar(p, datos);

        expect(await leida(p, datos['id'] as string)).toBeDefined();
      },
    );

    it.each([
      ['mes 13', { mes: 13 }],
      ['mes 0', { mes: 0 }],
      ['mes negativo', { mes: -1 }],
      ['año 1999', { anio: 1999 }],
      ['año 2101', { anio: 2101 }],
      ['tiempo de 25 m de 99 centésimas', { tiempo_25m_cs: 99 }],
      ['tiempo de 25 m de 60 000 centésimas', { tiempo_25m_cs: 60_000 }],
      ['tiempo de 25 m negativo', { tiempo_25m_cs: -1 }],
      ['tiempo de 50 m de 99 centésimas', { tiempo_50m_cs: 99 }],
      ['tiempo de 50 m de 60 000 centésimas', { tiempo_50m_cs: 60_000 }],
      ['observaciones solo con espacios', { observaciones: '    ' }],
      ['observaciones vacías', { observaciones: '' }],
      ['observaciones de 1 001 caracteres', { observaciones: 'a'.repeat(1001) }],
    ])('criterio 1: %s falla con 23514', async (_nombre, sobre) => {
      const p = await padresNuevos();

      await rechazada(p, fila(p, sobre), '23514');
    });

    it.each([
      ['mes 1', { mes: 1 }],
      ['mes 12', { mes: 12 }],
      ['año 2000', { anio: 2000 }],
      ['año 2100', { anio: 2100 }],
      ['tiempo de 25 m de 100 centésimas', { tiempo_25m_cs: 100 }],
      ['tiempo de 25 m de 59 999 centésimas', { tiempo_25m_cs: 59_999 }],
      ['tiempo de 50 m de 100 centésimas', { tiempo_50m_cs: 100 }],
      ['tiempo de 50 m de 59 999 centésimas', { tiempo_50m_cs: 59_999 }],
      ['observaciones de un carácter', { observaciones: 'x' }],
      ['observaciones de 1 000 caracteres', { observaciones: 'a'.repeat(1000) }],
    ])('criterio 1: %s se acepta (los bordes de los CHECK)', async (_nombre, sobre) => {
      const p = await padresNuevos();
      const datos = fila(p, sobre);

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toBeDefined();
    });

    it('criterio 1: un UPDATE que deja los nueve campos nulos falla con 23514 y la evaluación queda como estaba', async () => {
      const p = await padresNuevos();
      const datos = fila(p);
      await insertar(p, datos);
      const antes = await leida(p, datos['id'] as string);

      await expect(
        actualizarEvaluacion(rol, p.academiaId, datos['id'] as string, { nivel_crol: null }),
      ).rejects.toMatchObject({ code: '23514' });

      expect(await leida(p, datos['id'] as string)).toEqual(antes);
    });

    it('criterio 1: un UPDATE de un tiempo a 99 o de las observaciones a espacios falla con 23514', async () => {
      const p = await padresNuevos();
      const datos = fila(p);
      await insertar(p, datos);

      for (const cambios of [{ tiempo_25m_cs: 99 }, { tiempo_50m_cs: 60_000 }, { observaciones: '   ' }]) {
        await expect(
          actualizarEvaluacion(rol, p.academiaId, datos['id'] as string, cambios),
          JSON.stringify(cambios),
        ).rejects.toMatchObject({ code: '23514' });
      }
    });
  });

  describe('las llaves compuestas', () => {
    it('criterio 1: un alumno de otra academia falla con 23503 y B no recibe nada', async () => {
      const p = await padresNuevos();
      const deB = await padresNuevos('B');

      await rechazada(p, fila(p, { alumno_id: deB.alumnoId }), '23503');

      expect(await leerEvaluaciones(e.B.id)).toEqual([]);
    });

    it('criterio 1: un entrenador de otra academia falla con 23503', async () => {
      const p = await padresNuevos();

      await rechazada(p, fila(p, { entrenador_id: entrenadoraB.id }), '23503');
    });

    it('criterio 1: un alumno o un entrenador que no existe falla con 23503', async () => {
      const p = await padresNuevos();
      const inexistente = '00000000-0000-4000-8000-000000000013';

      await rechazada(p, fila(p, { alumno_id: inexistente }), '23503');
      await rechazada(p, fila(p, { entrenador_id: inexistente }), '23503');
    });
  });
});

describe('criterio 1: lo que el rol de la app puede y no puede escribir en evaluaciones', () => {
  let e: EscenarioPagos;
  let p: PadresDeLaEvaluacion;
  let evaluacionId: string;

  beforeEach(async () => {
    await exigirTablasDe013();
    e = await crearEscenarioDePagos();
    const cliente = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });
    p = { alumnoId: cliente.alumnoId, entrenadorId: e.entrenadorA.id };
    const datos = filaEvaluacionValida(p, { observaciones: 'Evaluación sembrada' });
    await insertarEvaluacion('propietario', e.A.id, datos);
    evaluacionId = datos['id'] as string;
  });

  const comoApp = (sql: string, parametros: unknown[] = []) =>
    ejecutarComo('app', sql, parametros, { academiaId: e.A.id });

  it('criterio 1: no puede borrar ni corregir quién, a quién ni cuándo: DELETE, TRUNCATE y UPDATE de alumno_id, entrenador_id, anio, mes, id, academia_id y creado_en fallan con 42501', async () => {
    const intentos: [string, string, unknown[]][] = [
      ['alumno_id', 'UPDATE evaluaciones SET alumno_id = gen_random_uuid() WHERE id = $1::uuid', [evaluacionId]],
      [
        'entrenador_id',
        'UPDATE evaluaciones SET entrenador_id = gen_random_uuid() WHERE id = $1::uuid',
        [evaluacionId],
      ],
      ['anio', 'UPDATE evaluaciones SET anio = 2027 WHERE id = $1::uuid', [evaluacionId]],
      ['mes', 'UPDATE evaluaciones SET mes = 10 WHERE id = $1::uuid', [evaluacionId]],
      ['id', 'UPDATE evaluaciones SET id = gen_random_uuid() WHERE id = $1::uuid', [evaluacionId]],
      ['academia_id', 'UPDATE evaluaciones SET academia_id = $2::uuid WHERE id = $1::uuid', [evaluacionId, e.B.id]],
      ['creado_en', 'UPDATE evaluaciones SET creado_en = now() WHERE id = $1::uuid', [evaluacionId]],
      ['DELETE', 'DELETE FROM evaluaciones WHERE id = $1::uuid', [evaluacionId]],
      ['TRUNCATE', 'TRUNCATE evaluaciones', []],
    ];
    for (const [nombre, sql, parametros] of intentos) {
      await expect(comoApp(sql, parametros), nombre).rejects.toMatchObject({ code: '42501' });
    }

    const filas = await leerEvaluaciones(e.A.id);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: evaluacionId,
      alumno_id: p.alumnoId,
      entrenador_id: p.entrenadorId,
      anio: 2026,
      mes: 11,
    });
  });

  it('criterio 1: sí puede cambiar los nueve campos y actualizado_en de una evaluación de su academia', async () => {
    const nuevoMomento = new Date('2026-11-12T15:00:00.000Z');

    const afectadas = await actualizarEvaluacion('app', e.A.id, evaluacionId, {
      nivel_crol: 'AVANZADO',
      nivel_espalda: 'BASICO',
      nivel_pecho: 'INTERMEDIO',
      nivel_mariposa: 'BASICO',
      resistencia: 'AVANZADO',
      respiracion: 'INTERMEDIO',
      tiempo_25m_cs: 1700,
      tiempo_50m_cs: 3900,
      observaciones: 'Corregida',
      actualizado_en: nuevoMomento,
    });

    expect(afectadas).toBe(1);
    const fila = (await leerEvaluaciones(e.A.id))[0];
    expect(fila).toMatchObject({ nivel_crol: 'AVANZADO', tiempo_25m_cs: 1700, observaciones: 'Corregida' });
    expect(fila?.actualizado_en.toISOString()).toBe(nuevoMomento.toISOString());
  });
});

describe('criterio 1: RLS de evaluaciones', () => {
  let e: EscenarioPagos;
  let entrenadoraB: UsuarioDePrueba;
  const sembradas: { A: string[]; B: string[] } = { A: [], B: [] };

  beforeEach(async () => {
    await exigirTablasDe013();
    e = await crearEscenarioDePagos();
    entrenadoraB = await crearUsuarioDePrueba({
      academiaId: e.B.id,
      rol: 'ENTRENADOR',
      nombres: 'Berta',
      apellidos: 'DeBZq',
    });
    sembradas.A = [];
    sembradas.B = [];
    for (const academia of ['A', 'B'] as const) {
      for (let i = 0; i < 2; i++) {
        const fila = await nueva(academia);
        await insertarEvaluacion('propietario', academia === 'A' ? e.A.id : e.B.id, fila);
        sembradas[academia].push(fila['id'] as string);
      }
    }
  });

  async function nueva(academia: 'A' | 'B', sobre: Columnas = {}): Promise<Columnas> {
    const esA = academia === 'A';
    const cliente = await sembrarSolicitud(esA ? e.A.id : e.B.id, {
      planId: esA ? e.plan.id : e.planB.id,
      claseIds: [esA ? e.lunes.id : e.lunesB.id],
    });
    return filaEvaluacionValida(
      { alumnoId: cliente.alumnoId, entrenadorId: esA ? e.entrenadorA.id : entrenadoraB.id },
      sobre,
    );
  }

  const idsDe = async (contexto: { academiaId?: string; plataforma?: boolean | string }) => {
    const { rows } = await ejecutarComo('app', 'SELECT id::text AS id FROM evaluaciones ORDER BY 1', [], contexto);
    return (rows as { id: string }[]).map((fila) => fila.id);
  };

  describe('SELECT', () => {
    it('criterio 1: en contexto de A devuelve solo las evaluaciones de A; en el de B, solo las de B (cada una tiene dos)', async () => {
      expect((await idsDe({ academiaId: e.A.id })).sort()).toEqual([...sembradas.A].sort());
      expect((await idsDe({ academiaId: e.B.id })).sort()).toEqual([...sembradas.B].sort());
    });

    it('criterio 1: en contexto de plataforma, sin contexto o con la academia vacía devuelve 0 filas (el Superadmin no ve evaluaciones, D-29)', async () => {
      expect(await idsDe({ plataforma: true })).toEqual([]);
      expect(await idsDe({})).toEqual([]);
      expect(await idsDe({ academiaId: '' })).toEqual([]);
    });

    it('criterio 1: en contexto de plataforma y de A a la vez solo se ven las de A (la marca de plataforma no abre nada)', async () => {
      expect(await idsDe({ plataforma: true, academiaId: e.A.id })).toEqual(await idsDe({ academiaId: e.A.id }));
    });

    it('criterio 1: en contexto de A, pedir las de B por su academia_id, por su id, por su alumno o por su entrenador no devuelve nada', async () => {
      const deB = (await leerEvaluaciones(e.B.id))[0]!;
      const consulta = (sql: string, valor: unknown) => ejecutarComo('app', sql, [valor], { academiaId: e.A.id });

      expect((await consulta('SELECT id FROM evaluaciones WHERE academia_id = $1::uuid', e.B.id)).rows).toEqual([]);
      expect((await consulta('SELECT id FROM evaluaciones WHERE id = $1::uuid', deB.id)).rows).toEqual([]);
      expect((await consulta('SELECT id FROM evaluaciones WHERE alumno_id = $1::uuid', deB.alumno_id)).rows).toEqual(
        [],
      );
      expect(
        (await consulta('SELECT id FROM evaluaciones WHERE entrenador_id = $1::uuid', entrenadoraB.id)).rows,
      ).toEqual([]);
    });
  });

  describe('INSERT', () => {
    it('criterio 1: un INSERT con la academia_id de B en contexto de A falla con 42501 y B no recibe nada', async () => {
      const fila = await nueva('B');

      await expect(insertarEvaluacion('app', e.B.id, fila, { contexto: { academiaId: e.A.id } })).rejects.toMatchObject(
        { code: '42501' },
      );

      expect(await leerEvaluaciones(e.B.id)).toHaveLength(2);
    });

    it('criterio 1: en contexto de plataforma o sin contexto, un INSERT falla con 42501 (con la academia de A o de B)', async () => {
      for (const contexto of [{ plataforma: true }, {}] as const) {
        for (const academia of ['A', 'B'] as const) {
          await expect(
            insertarEvaluacion('app', academia === 'A' ? e.A.id : e.B.id, await nueva(academia), { contexto }),
            `${JSON.stringify(contexto)} en ${academia}`,
          ).rejects.toMatchObject({ code: '42501' });
        }
      }
    });

    it('criterio 1: un INSERT de la propia academia en su contexto sí se acepta (control)', async () => {
      await insertarEvaluacion('app', e.A.id, await nueva('A'));

      expect(await leerEvaluaciones(e.A.id)).toHaveLength(3);
    });
  });

  describe('UPDATE', () => {
    it('criterio 1: desde el contexto de A, corregir una evaluación de B afecta 0 filas (RLS) y la de B queda como estaba', async () => {
      const deB = (await leerEvaluaciones(e.B.id))[0]!;

      const afectadas = await actualizarEvaluacion(
        'app',
        e.B.id,
        deB.id,
        { nivel_crol: 'AVANZADO', actualizado_en: new Date('2026-11-12T15:00:00.000Z') },
        { contexto: { academiaId: e.A.id } },
      );

      expect(afectadas).toBe(0);
      expect((await leerEvaluaciones(e.B.id)).find((f) => f.id === deB.id)).toEqual(deB);
    });

    it('criterio 1: en contexto de plataforma o sin contexto, corregir una evaluación afecta 0 filas', async () => {
      const deA = (await leerEvaluaciones(e.A.id))[0]!;

      for (const contexto of [{ plataforma: true }, {}] as const) {
        const afectadas = await actualizarEvaluacion('app', e.A.id, deA.id, { nivel_crol: 'AVANZADO' }, { contexto });
        expect(afectadas, JSON.stringify(contexto)).toBe(0);
      }
      expect((await leerEvaluaciones(e.A.id)).find((f) => f.id === deA.id)).toEqual(deA);
    });

    it('criterio 1: desde el contexto de A, corregir una evaluación de A sí afecta 1 fila (control)', async () => {
      const deA = (await leerEvaluaciones(e.A.id))[0]!;

      const afectadas = await actualizarEvaluacion('app', e.A.id, deA.id, { nivel_crol: 'AVANZADO' });

      expect(afectadas).toBe(1);
    });
  });
});
