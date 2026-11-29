// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  actualizarSolicitud,
  type Columnas,
  exigirTablasDe013,
  filaSolicitudValida,
  insertarSolicitud,
  leerSolicitudes,
  type PadresDeLaSolicitud,
} from '../../utilidades/escenario-evaluaciones';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearUsuarioDePrueba, type UsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 2 (crítico, HU-21, D-07, D-23), parte del comportamiento: un INSERT o un UPDATE directo en `solicitudes_cambio_nivel`, como app y como dueño de las tablas (los `CHECK`, el único, el trigger y las llaves valen también para el dueño), falla con:
//   - 23505 (`solicitudes_cambio_nivel_una_pendiente_key`) con dos `PENDIENTE` del mismo alumno; una `PENDIENTE` junto a varias resueltas (APROBADA o RECHAZADA) sí se acepta, y otro alumno no choca;
//   - 23514 con el mismo nivel actual y propuesto, un motivo de menos de 3 o de más de 300 caracteres o de menos de 3 visibles, una `PENDIENTE` con `resuelta_por`, `resuelta_en` o `motivo_rechazo`, una `APROBADA` o `RECHAZADA` sin `resuelta_por` o sin `resuelta_en`, una
//     `APROBADA` con `motivo_rechazo`, una `RECHAZADA` sin `motivo_rechazo` o con uno de menos de 3 o de más de 200 caracteres;
//   - 23514 del trigger `solicitudes_cambio_nivel_se_resuelve_una_vez` al volver una resuelta a `PENDIENTE`, al pasar una `APROBADA` a `RECHAZADA` (o al revés), al cambiar quién o cuándo resolvió, al hacer un `UPDATE` sobre una `PENDIENTE` que la deja `PENDIENTE`, y, como dueño, al cambiar
//     cualquier otra columna (por ejemplo `nivel_propuesto`) junto con la resolución; como app, la base lo corta antes con 42501 (sin privilegio de columna);
//   - 23503 con un alumno, un entrenador o un `resuelta_por` de otra academia.
// Una `PENDIENTE` sí pasa una vez a `APROBADA` o a `RECHAZADA` (con la resolución completa), como app y como dueño. Como app, además, `DELETE` y `TRUNCATE` fallan con 42501, y con la academia A en el contexto ninguna fila de B se lee ni se cambia (RLS).
// Lecturas estrictas elegidas: cada rol corre con su propia base de filas; el trigger se prueba con `UPDATE` que cumplen los `CHECK` (para que el rechazo sea del trigger y no de la restricción); la tabla no dice qué restricción corta primero un cambio incoherente, así que solo se exige el código.

const ROLES = ['propietario', 'app'] as const;
const AHORA = new Date('2026-11-15T15:00:00.000Z');
/** Marca de «la secretaria de A» en las tablas de casos, que se arman antes de que exista el escenario; se cambia por su id al usarla. */
const SECRETARIA = '__secretaria__';

/** Los valores de una resolución completa: quién y cuándo (la `APROBADA`, sin motivo del rechazo). */
const aprobada = (sobre: Columnas = {}): Columnas => ({
  estado: 'APROBADA',
  resuelta_por: SECRETARIA,
  resuelta_en: AHORA,
  motivo_rechazo: null,
  ...sobre,
});
const rechazada = (sobre: Columnas = {}): Columnas => ({
  estado: 'RECHAZADA',
  resuelta_por: SECRETARIA,
  resuelta_en: AHORA,
  motivo_rechazo: 'Todavía no domina la respiración',
  ...sobre,
});

describe.each(ROLES)('criterio 2: CHECK, único, trigger y llaves de solicitudes_cambio_nivel, como %s', (rol) => {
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

  type Padres = PadresDeLaSolicitud & { academiaId: string };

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

  const secretaria = () => e.secretariaA.id;
  const sustituir = (columnas: Columnas): Columnas =>
    Object.fromEntries(
      Object.entries(columnas).map(([clave, valor]) => [clave, valor === SECRETARIA ? secretaria() : valor]),
    );
  const fila = (p: Padres, sobre: Columnas = {}) => filaSolicitudValida(p, sustituir(sobre));
  const insertar = (p: Padres, columnas: Columnas) => insertarSolicitud(rol, p.academiaId, columnas);
  const actualizar = (p: Padres, id: string, cambios: Columnas) =>
    actualizarSolicitud(rol, p.academiaId, id, sustituir(cambios));
  const leida = async (p: Padres, id: string) => (await leerSolicitudes(p.academiaId)).find((f) => f.id === id);

  /** La fila se rechaza con `code` (y, si se indica, por esa restricción) y la academia no gana ninguna recomendación. */
  async function filaRechazada(p: Padres, columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerSolicitudes(p.academiaId)).length;
    await expect(insertar(p, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerSolicitudes(p.academiaId)).toHaveLength(antes);
  }

  /** El `UPDATE` se rechaza con `code` y la recomendación queda como estaba. */
  async function actualizacionRechazada(p: Padres, id: string, cambios: Columnas, code: string): Promise<void> {
    const antes = await leida(p, id);
    await expect(actualizar(p, id, cambios)).rejects.toMatchObject({ code });
    expect(await leida(p, id), 'la recomendación no cambia').toEqual(antes);
  }

  /** Una recomendación ya sembrada en el estado pedido (la resuelta, con su resolución completa). */
  async function sembrada(p: Padres, estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA'): Promise<string> {
    const datos = estado === 'PENDIENTE' ? fila(p) : fila(p, estado === 'APROBADA' ? aprobada() : rechazada());
    await insertarSolicitud('propietario', p.academiaId, datos);
    return datos['id'] as string;
  }

  describe('el control: una recomendación válida se acepta', () => {
    it('criterio 2: una PENDIENTE sin resolución se acepta', async () => {
      const p = await padresNuevos();
      const datos = fila(p);

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toMatchObject({
        alumno_id: p.alumnoId,
        entrenador_id: p.entrenadorId,
        nivel_actual: 'AVANZADO',
        nivel_propuesto: 'INTERMEDIO',
        estado: 'PENDIENTE',
        resuelta_por: null,
        resuelta_en: null,
        motivo_rechazo: null,
      });
    });

    it('criterio 2: una APROBADA y una RECHAZADA con su resolución completa se aceptan', async () => {
      const p = await padresNuevos();
      const otra = await padresNuevos();

      const deP = fila(p, aprobada());
      const deOtra = fila(otra, rechazada());

      await insertar(p, deP);
      await insertar(otra, deOtra);

      expect((await leida(p, deP['id'] as string))?.estado).toBe('APROBADA');
      expect((await leida(otra, deOtra['id'] as string))?.estado).toBe('RECHAZADA');
    });
  });

  describe('una PENDIENTE por alumno (solicitudes_cambio_nivel_una_pendiente_key)', () => {
    it('criterio 2: dos PENDIENTE del mismo alumno fallan con 23505 en solicitudes_cambio_nivel_una_pendiente_key (aunque sean de otro entrenador o de otro nivel)', async () => {
      const p = await padresNuevos();
      await insertar(p, fila(p));

      await filaRechazada(p, fila(p), '23505', 'solicitudes_cambio_nivel_una_pendiente_key');
      await filaRechazada(
        p,
        fila(p, { nivel_propuesto: 'BASICO' }),
        '23505',
        'solicitudes_cambio_nivel_una_pendiente_key',
      );
    });

    it('criterio 2: una PENDIENTE junto a varias APROBADA y RECHAZADA del mismo alumno se acepta, y otro alumno puede tener su propia PENDIENTE', async () => {
      const p = await padresNuevos();
      const otro = await padresNuevos();
      await insertar(p, fila(p, aprobada()));
      await insertar(p, fila(p, aprobada({ resuelta_en: new Date('2026-11-14T15:00:00.000Z') })));
      await insertar(p, fila(p, rechazada()));

      await insertar(p, fila(p));
      await insertar(otro, fila(otro));

      const delAlumno = (await leerSolicitudes(p.academiaId)).filter((f) => f.alumno_id === p.alumnoId);
      expect(delAlumno.map((f) => f.estado).sort()).toEqual(['APROBADA', 'APROBADA', 'PENDIENTE', 'RECHAZADA']);
    });

    it('criterio 2: resolver la PENDIENTE libera el cupo del único: después se acepta otra PENDIENTE del alumno', async () => {
      const p = await padresNuevos();
      const primera = fila(p);
      await insertar(p, primera);
      await actualizar(p, primera['id'] as string, rechazada());

      await insertar(p, fila(p));

      const delAlumno = (await leerSolicitudes(p.academiaId)).filter((f) => f.alumno_id === p.alumnoId);
      expect(delAlumno.map((f) => f.estado).sort()).toEqual(['PENDIENTE', 'RECHAZADA']);
    });
  });

  describe('los CHECK de una fila nueva', () => {
    it.each([
      ['el mismo nivel actual y propuesto', { nivel_actual: 'INTERMEDIO', nivel_propuesto: 'INTERMEDIO' }],
      ['un motivo de 2 caracteres', { motivo: 'ab' }],
      ['un motivo vacío', { motivo: '' }],
      ['un motivo con solo 2 caracteres visibles', { motivo: '  ab  ' }],
      ['un motivo solo con espacios', { motivo: '          ' }],
      ['un motivo de 301 caracteres', { motivo: 'a'.repeat(301) }],
      ['una PENDIENTE con resuelta_por', { resuelta_por: SECRETARIA }],
      ['una PENDIENTE con resuelta_en', { resuelta_en: AHORA }],
      ['una PENDIENTE con motivo_rechazo', { motivo_rechazo: 'Todavía no' }],
      ['una APROBADA sin resuelta_por', aprobada({ resuelta_por: null })],
      ['una APROBADA sin resuelta_en', aprobada({ resuelta_en: null })],
      ['una APROBADA con motivo_rechazo', aprobada({ motivo_rechazo: 'No debería tenerlo' })],
      ['una RECHAZADA sin resuelta_por', rechazada({ resuelta_por: null })],
      ['una RECHAZADA sin resuelta_en', rechazada({ resuelta_en: null })],
      ['una RECHAZADA sin motivo_rechazo', rechazada({ motivo_rechazo: null })],
      ['una RECHAZADA con motivo_rechazo de 2 caracteres', rechazada({ motivo_rechazo: 'no' })],
      ['una RECHAZADA con motivo_rechazo de 201 caracteres', rechazada({ motivo_rechazo: 'a'.repeat(201) })],
    ])('criterio 2: %s falla con 23514', async (_nombre, sobre) => {
      const p = await padresNuevos();

      await filaRechazada(p, fila(p, sobre), '23514');
    });

    it.each([
      ['un motivo de 3 caracteres', { motivo: 'abc' }],
      ['un motivo de 300 caracteres', { motivo: 'a'.repeat(300) }],
      ['subir de dos niveles (de BASICO a AVANZADO)', { nivel_actual: 'BASICO', nivel_propuesto: 'AVANZADO' }],
      ['bajar de nivel (de AVANZADO a BASICO)', { nivel_actual: 'AVANZADO', nivel_propuesto: 'BASICO' }],
    ])('criterio 2: %s se acepta (los bordes de los CHECK)', async (_nombre, sobre) => {
      const p = await padresNuevos();
      const datos = fila(p, sobre);

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toBeDefined();
    });

    it.each([
      ['un motivo de rechazo de 3 caracteres', { motivo_rechazo: 'nop' }],
      ['un motivo de rechazo de 200 caracteres', { motivo_rechazo: 'a'.repeat(200) }],
    ])('criterio 2: una RECHAZADA con %s se acepta', async (_nombre, sobre) => {
      const p = await padresNuevos();
      const datos = fila(p, rechazada(sobre));

      await insertar(p, datos);

      expect(await leida(p, datos['id'] as string)).toBeDefined();
    });
  });

  describe('el trigger solicitudes_cambio_nivel_se_resuelve_una_vez', () => {
    it('criterio 2: una PENDIENTE pasa a APROBADA con quién y cuándo, y queda así', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'PENDIENTE');

      const afectadas = await actualizar(p, id, { ...aprobada(), actualizado_en: AHORA });

      expect(afectadas).toBe(1);
      expect(await leida(p, id)).toMatchObject({
        estado: 'APROBADA',
        resuelta_por: secretaria(),
        motivo_rechazo: null,
        nivel_propuesto: 'INTERMEDIO',
        nivel_actual: 'AVANZADO',
      });
    });

    it('criterio 2: una PENDIENTE pasa a RECHAZADA con quién, cuándo y el motivo del rechazo', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'PENDIENTE');

      const afectadas = await actualizar(p, id, { ...rechazada(), actualizado_en: AHORA });

      expect(afectadas).toBe(1);
      expect(await leida(p, id)).toMatchObject({
        estado: 'RECHAZADA',
        resuelta_por: secretaria(),
        motivo_rechazo: 'Todavía no domina la respiración',
      });
    });

    it.each(['APROBADA', 'RECHAZADA'] as const)(
      'criterio 2: volver una %s a PENDIENTE (con la resolución en nulos, para cumplir los CHECK) falla con 23514 y queda resuelta',
      async (estado) => {
        const p = await padresNuevos();
        const id = await sembrada(p, estado);

        await actualizacionRechazada(
          p,
          id,
          { estado: 'PENDIENTE', resuelta_por: null, resuelta_en: null, motivo_rechazo: null, actualizado_en: AHORA },
          '23514',
        );
      },
    );

    it('criterio 2: pasar una APROBADA a RECHAZADA falla con 23514', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'APROBADA');

      await actualizacionRechazada(p, id, { ...rechazada(), actualizado_en: AHORA }, '23514');
    });

    it('criterio 2: pasar una RECHAZADA a APROBADA falla con 23514', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'RECHAZADA');

      await actualizacionRechazada(p, id, { ...aprobada(), actualizado_en: AHORA }, '23514');
    });

    it('criterio 2: volver a resolver una resuelta (otra persona o otra hora) falla con 23514', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'APROBADA');
      const otraPersona = await crearUsuarioDePrueba({
        academiaId: e.A.id,
        rol: 'ADMIN',
        nombres: 'Otro',
        apellidos: 'AdminZq',
      });

      await actualizacionRechazada(p, id, { resuelta_por: otraPersona.id }, '23514');
      await actualizacionRechazada(p, id, { resuelta_en: new Date('2026-11-16T15:00:00.000Z') }, '23514');
      await actualizacionRechazada(p, id, { actualizado_en: new Date('2026-11-16T15:00:00.000Z') }, '23514');
    });

    it('criterio 2: un UPDATE que deja la PENDIENTE como PENDIENTE (también uno que no cambia nada) falla con 23514', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'PENDIENTE');

      await actualizacionRechazada(p, id, { actualizado_en: new Date('2026-11-16T15:00:00.000Z') }, '23514');
      await actualizacionRechazada(p, id, { estado: 'PENDIENTE' }, '23514');
    });

    it(
      rol === 'app'
        ? 'criterio 2: cambiar el nivel propuesto junto con la resolución falla con 42501 (la app no tiene el privilegio de la columna) y la recomendación queda PENDIENTE'
        : 'criterio 2: cambiar el nivel propuesto junto con la resolución falla con 23514 del trigger y la recomendación queda PENDIENTE',
      async () => {
        const p = await padresNuevos();
        const id = await sembrada(p, 'PENDIENTE');

        await actualizacionRechazada(
          p,
          id,
          { ...aprobada(), nivel_propuesto: 'BASICO', actualizado_en: AHORA },
          rol === 'app' ? '42501' : '23514',
        );
      },
    );

    it('criterio 2: resolver con un resuelta_por de otra academia falla con 23503 y la recomendación queda PENDIENTE', async () => {
      const p = await padresNuevos();
      const id = await sembrada(p, 'PENDIENTE');

      await actualizacionRechazada(
        p,
        id,
        { ...aprobada({ resuelta_por: e.secretariaB.id }), actualizado_en: AHORA },
        '23503',
      );
    });
  });

  describe('las llaves compuestas', () => {
    it('criterio 2: un alumno de otra academia falla con 23503 y B no recibe nada', async () => {
      const p = await padresNuevos();
      const deB = await padresNuevos('B');

      await filaRechazada(p, fila(p, { alumno_id: deB.alumnoId }), '23503');

      expect(await leerSolicitudes(e.B.id)).toEqual([]);
    });

    it('criterio 2: un entrenador de otra academia falla con 23503', async () => {
      const p = await padresNuevos();

      await filaRechazada(p, fila(p, { entrenador_id: entrenadoraB.id }), '23503');
    });

    it('criterio 2: quien resuelve, de otra academia, falla con 23503 en una fila nueva ya resuelta', async () => {
      const p = await padresNuevos();

      await filaRechazada(p, fila(p, aprobada({ resuelta_por: e.secretariaB.id })), '23503');
    });

    it('criterio 2: un alumno, un entrenador o un resuelta_por que no existe falla con 23503', async () => {
      const p = await padresNuevos();
      const inexistente = '00000000-0000-4000-8000-000000000013';

      await filaRechazada(p, fila(p, { alumno_id: inexistente }), '23503');
      await filaRechazada(p, fila(p, { entrenador_id: inexistente }), '23503');
      await filaRechazada(p, fila(p, aprobada({ resuelta_por: inexistente })), '23503');
    });
  });
});

describe('criterio 2: lo que el rol de la app puede y no puede escribir en solicitudes_cambio_nivel', () => {
  let e: EscenarioPagos;
  let p: PadresDeLaSolicitud;
  let solicitudId: string;

  beforeEach(async () => {
    await exigirTablasDe013();
    e = await crearEscenarioDePagos();
    const cliente = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });
    p = { alumnoId: cliente.alumnoId, entrenadorId: e.entrenadorA.id };
    const datos = filaSolicitudValida(p);
    await insertarSolicitud('propietario', e.A.id, datos);
    solicitudId = datos['id'] as string;
  });

  const comoApp = (sql: string, parametros: unknown[] = []) =>
    ejecutarComo('app', sql, parametros, { academiaId: e.A.id });

  it('criterio 2: no puede borrar ni corregir a quién, quién propuso ni qué se propuso: DELETE, TRUNCATE y UPDATE de alumno_id, entrenador_id, niveles, motivo, id, academia_id y creado_en fallan con 42501', async () => {
    const intentos: [string, string, unknown[]][] = [
      [
        'alumno_id',
        'UPDATE solicitudes_cambio_nivel SET alumno_id = gen_random_uuid() WHERE id = $1::uuid',
        [solicitudId],
      ],
      [
        'entrenador_id',
        'UPDATE solicitudes_cambio_nivel SET entrenador_id = gen_random_uuid() WHERE id = $1::uuid',
        [solicitudId],
      ],
      [
        'nivel_actual',
        "UPDATE solicitudes_cambio_nivel SET nivel_actual = 'BASICO' WHERE id = $1::uuid",
        [solicitudId],
      ],
      [
        'nivel_propuesto',
        "UPDATE solicitudes_cambio_nivel SET nivel_propuesto = 'BASICO' WHERE id = $1::uuid",
        [solicitudId],
      ],
      ['motivo', "UPDATE solicitudes_cambio_nivel SET motivo = 'Otro motivo' WHERE id = $1::uuid", [solicitudId]],
      ['id', 'UPDATE solicitudes_cambio_nivel SET id = gen_random_uuid() WHERE id = $1::uuid', [solicitudId]],
      [
        'academia_id',
        'UPDATE solicitudes_cambio_nivel SET academia_id = $2::uuid WHERE id = $1::uuid',
        [solicitudId, e.B.id],
      ],
      ['creado_en', 'UPDATE solicitudes_cambio_nivel SET creado_en = now() WHERE id = $1::uuid', [solicitudId]],
      ['DELETE', 'DELETE FROM solicitudes_cambio_nivel WHERE id = $1::uuid', [solicitudId]],
      ['TRUNCATE', 'TRUNCATE solicitudes_cambio_nivel', []],
    ];
    for (const [nombre, sql, parametros] of intentos) {
      await expect(comoApp(sql, parametros), nombre).rejects.toMatchObject({ code: '42501' });
    }

    const filas = await leerSolicitudes(e.A.id);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ id: solicitudId, estado: 'PENDIENTE', nivel_propuesto: 'INTERMEDIO' });
  });

  it('criterio 2: sí puede resolver una PENDIENTE de su academia con estado, resuelta_por, resuelta_en, motivo_rechazo y actualizado_en', async () => {
    const afectadas = await actualizarSolicitud('app', e.A.id, solicitudId, {
      estado: 'RECHAZADA',
      resuelta_por: e.secretariaA.id,
      resuelta_en: AHORA,
      motivo_rechazo: 'Todavía no',
      actualizado_en: AHORA,
    });

    expect(afectadas).toBe(1);
    expect((await leerSolicitudes(e.A.id))[0]).toMatchObject({ estado: 'RECHAZADA', motivo_rechazo: 'Todavía no' });
  });
});

describe('criterio 2: RLS de solicitudes_cambio_nivel', () => {
  let e: EscenarioPagos;
  let entrenadoraB: UsuarioDePrueba;
  const sembradas: { A: string[]; B: string[] } = { A: [], B: [] };

  async function nueva(academia: 'A' | 'B', sobre: Columnas = {}): Promise<Columnas> {
    const esA = academia === 'A';
    const cliente = await sembrarSolicitud(esA ? e.A.id : e.B.id, {
      planId: esA ? e.plan.id : e.planB.id,
      claseIds: [esA ? e.lunes.id : e.lunesB.id],
    });
    return filaSolicitudValida(
      { alumnoId: cliente.alumnoId, entrenadorId: esA ? e.entrenadorA.id : entrenadoraB.id },
      sobre,
    );
  }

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
        await insertarSolicitud('propietario', academia === 'A' ? e.A.id : e.B.id, fila);
        sembradas[academia].push(fila['id'] as string);
      }
    }
  });

  const idsDe = async (contexto: { academiaId?: string; plataforma?: boolean | string }) => {
    const { rows } = await ejecutarComo(
      'app',
      'SELECT id::text AS id FROM solicitudes_cambio_nivel ORDER BY 1',
      [],
      contexto,
    );
    return (rows as { id: string }[]).map((fila) => fila.id);
  };

  describe('SELECT', () => {
    it('criterio 2: en contexto de A devuelve solo las recomendaciones de A; en el de B, solo las de B (cada una tiene dos)', async () => {
      expect((await idsDe({ academiaId: e.A.id })).sort()).toEqual([...sembradas.A].sort());
      expect((await idsDe({ academiaId: e.B.id })).sort()).toEqual([...sembradas.B].sort());
    });

    it('criterio 2: en contexto de plataforma, sin contexto o con la academia vacía devuelve 0 filas (el Superadmin no ve recomendaciones, D-29)', async () => {
      expect(await idsDe({ plataforma: true })).toEqual([]);
      expect(await idsDe({})).toEqual([]);
      expect(await idsDe({ academiaId: '' })).toEqual([]);
    });

    it('criterio 2: en contexto de plataforma y de A a la vez solo se ven las de A (la marca de plataforma no abre nada)', async () => {
      expect(await idsDe({ plataforma: true, academiaId: e.A.id })).toEqual(await idsDe({ academiaId: e.A.id }));
    });

    it('criterio 2: en contexto de A, pedir las de B por su academia_id, por su id, por su alumno o por su entrenador no devuelve nada', async () => {
      const deB = (await leerSolicitudes(e.B.id))[0]!;
      const consulta = (sql: string, valor: unknown) => ejecutarComo('app', sql, [valor], { academiaId: e.A.id });

      expect(
        (await consulta('SELECT id FROM solicitudes_cambio_nivel WHERE academia_id = $1::uuid', e.B.id)).rows,
      ).toEqual([]);
      expect((await consulta('SELECT id FROM solicitudes_cambio_nivel WHERE id = $1::uuid', deB.id)).rows).toEqual([]);
      expect(
        (await consulta('SELECT id FROM solicitudes_cambio_nivel WHERE alumno_id = $1::uuid', deB.alumno_id)).rows,
      ).toEqual([]);
      expect(
        (await consulta('SELECT id FROM solicitudes_cambio_nivel WHERE entrenador_id = $1::uuid', entrenadoraB.id))
          .rows,
      ).toEqual([]);
    });
  });

  describe('INSERT', () => {
    it('criterio 2: un INSERT con la academia_id de B en contexto de A falla con 42501 y B no recibe nada', async () => {
      const fila = await nueva('B');

      await expect(insertarSolicitud('app', e.B.id, fila, { contexto: { academiaId: e.A.id } })).rejects.toMatchObject({
        code: '42501',
      });

      expect(await leerSolicitudes(e.B.id)).toHaveLength(2);
    });

    it('criterio 2: en contexto de plataforma o sin contexto, un INSERT falla con 42501 (con la academia de A o de B)', async () => {
      for (const contexto of [{ plataforma: true }, {}] as const) {
        for (const academia of ['A', 'B'] as const) {
          await expect(
            insertarSolicitud('app', academia === 'A' ? e.A.id : e.B.id, await nueva(academia), { contexto }),
            `${JSON.stringify(contexto)} en ${academia}`,
          ).rejects.toMatchObject({ code: '42501' });
        }
      }
    });

    it('criterio 2: un INSERT de la propia academia en su contexto sí se acepta (control)', async () => {
      await insertarSolicitud('app', e.A.id, await nueva('A'));

      expect(await leerSolicitudes(e.A.id)).toHaveLength(3);
    });
  });

  describe('UPDATE', () => {
    const resolucion = (usuarioId: string) => ({
      estado: 'RECHAZADA',
      resuelta_por: usuarioId,
      resuelta_en: AHORA,
      motivo_rechazo: 'Todavía no',
      actualizado_en: AHORA,
    });

    it('criterio 2: desde el contexto de A, resolver una recomendación de B afecta 0 filas (RLS) y la de B sigue PENDIENTE', async () => {
      const deB = (await leerSolicitudes(e.B.id))[0]!;

      const afectadas = await actualizarSolicitud('app', e.B.id, deB.id, resolucion(e.secretariaB.id), {
        contexto: { academiaId: e.A.id },
      });

      expect(afectadas).toBe(0);
      expect((await leerSolicitudes(e.B.id)).find((f) => f.id === deB.id)).toEqual(deB);
    });

    it('criterio 2: en contexto de plataforma o sin contexto, resolver una recomendación afecta 0 filas', async () => {
      const deA = (await leerSolicitudes(e.A.id))[0]!;

      for (const contexto of [{ plataforma: true }, {}] as const) {
        const afectadas = await actualizarSolicitud('app', e.A.id, deA.id, resolucion(e.secretariaA.id), { contexto });
        expect(afectadas, JSON.stringify(contexto)).toBe(0);
      }
      expect((await leerSolicitudes(e.A.id)).find((f) => f.id === deA.id)).toEqual(deA);
    });

    it('criterio 2: desde el contexto de A, resolver una recomendación de A sí afecta 1 fila (control)', async () => {
      const deA = (await leerSolicitudes(e.A.id))[0]!;

      const afectadas = await actualizarSolicitud('app', e.A.id, deA.id, resolucion(e.secretariaA.id));

      expect(afectadas).toBe(1);
    });
  });
});
