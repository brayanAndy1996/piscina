// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_ACTUALIZAR,
  AL_INSERTAR,
  ANTES,
  columnasDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  politicasDe,
  POR_FILA,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { problemasDeLaPolitica } from '../../utilidades/politicas';
import {
  actualizar041,
  type Columnas041,
  comentarioValido,
  crearEscenarioDelModelo,
  type EscenarioDelModelo,
  exigirTablasDe041,
  fila041,
  filas041,
  insertar041,
  type Padres041,
  RESUELTA_041,
} from '../../utilidades/propuestas-041-c';

// Criterio 11 (crítico, P7): `comentarios_alumno`, con las mismas pruebas de estado, llaves, RLS y privilegios que `propuestas_evaluacion` (criterio 10) y además: texto de 3 a 1 000 caracteres;
// `ANULADA` solo desde `CONFIRMADA`, con quién, cuándo y motivo; `clave_idempotencia` única por entrenador. Como app y como dueño de las tablas.
// Lecturas estrictas elegidas: como app un cambio prohibido puede fallar con 23514 (trigger) o 42501 (sin privilegio de columna); como dueño solo con 23514; `REEMPLAZADA` no es un estado de un comentario
// (spec: «`estado` (sin `REEMPLAZADA`)»): 23514; al anular, quién confirmó y cuándo no cambian; la clave es única por entrenador aunque la anterior ya esté resuelta.

const ROLES = ['propietario', 'app'] as const;
const PROHIBIDO: Readonly<Record<RolPruebas, readonly string[]>> = {
  propietario: ['23514'],
  app: ['23514', '42501'],
};
const ANULADA_EN = new Date('2026-11-13T17:00:00.000Z');
type Estado = 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'ANULADA';

const codigoDe = async (trabajo: Promise<unknown>): Promise<string> => {
  try {
    await trabajo;
    return 'SIN_ERROR';
  } catch (error) {
    return (error as { code?: string }).code ?? (error as Error).message;
  }
};

describe.each(ROLES)('criterio 11: comentarios_alumno, como %s', (rol) => {
  let m: EscenarioDelModelo;

  beforeAll(async () => {
    m = await crearEscenarioDelModelo();
  });
  beforeEach(exigirTablasDe041);

  const TABLA = 'comentarios_alumno';
  const insertar = (p: Padres041, columnas: Columnas041) => insertar041(TABLA, rol, p.academiaId, columnas);
  const actualizar = (p: Padres041, id: string, cambios: Columnas041) =>
    actualizar041(TABLA, rol, p.academiaId, id, cambios);
  const leida = (p: Padres041, id: string) => fila041(TABLA, p.academiaId, id);
  const anulacion = () => ({
    estado: 'ANULADA',
    anulada_por: m.e.adminA.id,
    anulada_en: ANULADA_EN,
    motivo_anulacion: 'Contiene un error',
    actualizado_en: ANULADA_EN,
  });

  async function rechazado(p: Padres041, columnas: Columnas041, codigos: readonly string[]): Promise<void> {
    const antes = (await filas041(TABLA, p.academiaId)).length;
    expect(codigos, 'código recibido').toContain(await codigoDe(insertar(p, columnas)));
    expect(await filas041(TABLA, p.academiaId)).toHaveLength(antes);
  }

  async function enEstado(estado: Estado) {
    const p = await m.nuevos();
    const datos = comentarioValido(p);
    const id = datos['id'] as string;
    await insertar041(TABLA, 'propietario', p.academiaId, datos);
    const resolver = (cambios: Columnas041) => actualizar041(TABLA, 'propietario', p.academiaId, id, cambios);
    const quien = { resuelta_por: m.e.secretariaA.id, resuelta_en: RESUELTA_041, actualizado_en: RESUELTA_041 };
    if (estado === 'CONFIRMADA' || estado === 'ANULADA') await resolver({ estado: 'CONFIRMADA', ...quien });
    if (estado === 'RECHAZADA') await resolver({ estado: 'RECHAZADA', motivo_rechazo: 'No corresponde', ...quien });
    if (estado === 'ANULADA') await resolver(anulacion());
    return { p, id };
  }

  it('criterio 11: un comentario PENDIENTE válido se acepta', async () => {
    const p = await m.nuevos();
    const datos = comentarioValido(p, { texto: 'Cuida la respiración, ¡muy bien! Año nuevo' });

    await insertar(p, datos);

    expect(await leida(p, datos['id'] as string)).toMatchObject({
      alumno_id: p.alumnoId,
      entrenador_id: p.entrenadorId,
      texto: 'Cuida la respiración, ¡muy bien! Año nuevo',
      estado: 'PENDIENTE',
      resuelta_por: null,
      resuelta_en: null,
      motivo_rechazo: null,
      anulada_por: null,
      anulada_en: null,
      motivo_anulacion: null,
    });
  });

  describe('el texto, de 3 a 1 000 caracteres', () => {
    it.each([
      ['vacío', ''],
      ['de 2 caracteres', 'ab'],
      ['de 1 001 caracteres', 'a'.repeat(1001)],
    ])('criterio 11: un texto %s falla con 23514', async (_nombre, texto) => {
      const p = await m.nuevos();

      await rechazado(p, comentarioValido(p, { texto }), ['23514']);
    });

    it.each([
      ['de 3 caracteres', 'abc'],
      ['de 1 000 caracteres', 'a'.repeat(1000)],
    ])('criterio 11: un texto %s se acepta', async (_nombre, texto) => {
      const p = await m.nuevos();

      await insertar(p, comentarioValido(p, { texto }));
    });
  });

  describe('el INSERT solo crea un PENDIENTE sin resolución ni anulación', () => {
    it.each(['CONFIRMADA', 'RECHAZADA', 'ANULADA', 'REEMPLAZADA'])(
      'criterio 11: un INSERT en estado %s falla con 23514, aunque traiga todo lo que le corresponde',
      async (estado) => {
        const p = await m.nuevos();

        await rechazado(
          p,
          comentarioValido(p, {
            estado,
            resuelta_por: m.e.secretariaA.id,
            resuelta_en: RESUELTA_041,
            motivo_rechazo: estado === 'RECHAZADA' ? 'No corresponde' : null,
            anulada_por: estado === 'ANULADA' ? m.e.adminA.id : null,
            anulada_en: estado === 'ANULADA' ? ANULADA_EN : null,
            motivo_anulacion: estado === 'ANULADA' ? 'Error' : null,
          }),
          ['23514'],
        );
      },
    );

    it.each([
      ['resuelta_por', (id: string) => ({ resuelta_por: id })],
      ['resuelta_en', () => ({ resuelta_en: RESUELTA_041 })],
      ['motivo_rechazo', () => ({ motivo_rechazo: 'No corresponde' })],
      ['anulada_por', (id: string) => ({ anulada_por: id })],
      ['anulada_en', () => ({ anulada_en: ANULADA_EN })],
      ['motivo_anulacion', () => ({ motivo_anulacion: 'Error' })],
    ])('criterio 11: un INSERT PENDIENTE que trae %s falla con 23514', async (_nombre, sobre) => {
      const p = await m.nuevos();

      await rechazado(p, comentarioValido(p, sobre(m.e.adminA.id)), ['23514']);
    });
  });

  describe('las transiciones', () => {
    it.each([
      ['CONFIRMADA', {}],
      ['RECHAZADA', { motivo_rechazo: 'No corresponde' }],
    ])('criterio 11: PENDIENTE pasa a %s con quién y cuándo', async (estado, extra) => {
      const { p, id } = await enEstado('PENDIENTE');

      expect(
        await actualizar(p, id, {
          estado,
          ...extra,
          resuelta_por: m.e.secretariaA.id,
          resuelta_en: RESUELTA_041,
          actualizado_en: RESUELTA_041,
        }),
      ).toBe(1);

      expect(await leida(p, id)).toMatchObject({ estado });
    });

    it('criterio 11: CONFIRMADA pasa a ANULADA con quién, cuándo y motivo, y conserva quién la confirmó', async () => {
      const { p, id } = await enEstado('CONFIRMADA');
      const antes = await leida(p, id);

      expect(await actualizar(p, id, anulacion())).toBe(1);

      expect(await leida(p, id)).toMatchObject({
        estado: 'ANULADA',
        anulada_por: m.e.adminA.id,
        motivo_anulacion: 'Contiene un error',
        resuelta_por: antes!['resuelta_por'],
        resuelta_en: antes!['resuelta_en'],
        texto: antes!['texto'],
      });
    });

    it.each([
      ['sin quién', { resuelta_en: RESUELTA_041 }],
      ['sin cuándo', { resuelta_por: 'QUIEN' }],
      ['sin ninguno', {}],
    ])('criterio 11: confirmar o rechazar %s falla con 23514', async (_nombre, extra) => {
      const { p, id } = await enEstado('PENDIENTE');
      const antes = await leida(p, id);
      const quien = Object.fromEntries(
        Object.entries(extra).map(([clave, valor]) => [clave, valor === 'QUIEN' ? m.e.secretariaA.id : valor]),
      );

      for (const cambios of [
        { estado: 'CONFIRMADA', ...quien },
        { estado: 'RECHAZADA', motivo_rechazo: 'No corresponde', ...quien },
      ]) {
        expect(await codigoDe(actualizar(p, id, cambios)), JSON.stringify(Object.keys(cambios))).toBe('23514');
      }

      expect(await leida(p, id)).toEqual(antes);
    });

    it('criterio 11: rechazar sin motivo falla con 23514', async () => {
      const { p, id } = await enEstado('PENDIENTE');

      expect(
        await codigoDe(
          actualizar(p, id, { estado: 'RECHAZADA', resuelta_por: m.e.secretariaA.id, resuelta_en: RESUELTA_041 }),
        ),
      ).toBe('23514');

      expect(await leida(p, id)).toMatchObject({ estado: 'PENDIENTE' });
    });

    it.each(['anulada_por', 'anulada_en', 'motivo_anulacion'])(
      'criterio 11: anular sin %s falla con 23514 y queda CONFIRMADA',
      async (falta) => {
        const { p, id } = await enEstado('CONFIRMADA');
        const cambios: Columnas041 = { ...anulacion() };
        delete cambios[falta];

        expect(await codigoDe(actualizar(p, id, cambios))).toBe('23514');

        expect(await leida(p, id)).toMatchObject({ estado: 'CONFIRMADA' });
      },
    );

    it.each(['PENDIENTE', 'RECHAZADA', 'ANULADA'] as const)(
      'criterio 11: ANULADA solo desde CONFIRMADA: desde %s falla con 23514',
      async (estado) => {
        const { p, id } = await enEstado(estado);
        const antes = await leida(p, id);
        const cambios: Columnas041 = {
          ...anulacion(),
          anulada_en: new Date('2026-11-14T17:00:00.000Z'),
          ...(estado === 'PENDIENTE' ? { resuelta_por: m.e.secretariaA.id, resuelta_en: RESUELTA_041 } : {}),
        };

        expect(await codigoDe(actualizar(p, id, cambios))).toBe('23514');

        expect(await leida(p, id)).toEqual(antes);
      },
    );

    it.each(['CONFIRMADA', 'RECHAZADA', 'ANULADA'] as const)(
      'criterio 11: un comentario %s no se vuelve a resolver ni vuelve a PENDIENTE',
      async (estado) => {
        const { p, id } = await enEstado(estado);
        const antes = await leida(p, id);
        const intentos: Columnas041[] = [
          { estado: 'PENDIENTE', resuelta_por: null, resuelta_en: null, motivo_rechazo: null },
          { estado: 'CONFIRMADA', resuelta_por: m.e.adminA.id, resuelta_en: ANULADA_EN },
          {
            estado: 'RECHAZADA',
            resuelta_por: m.e.adminA.id,
            resuelta_en: ANULADA_EN,
            motivo_rechazo: 'Otra opinión',
          },
          { resuelta_por: m.e.adminA.id },
        ];

        for (const cambios of intentos) {
          // Desde CONFIRMADA, «volver a CONFIRMADA con otra persona» y los demás son resolver dos veces.
          expect(PROHIBIDO[rol], `${estado} → ${JSON.stringify(cambios)}`).toContain(
            await codigoDe(actualizar(p, id, cambios)),
          );
        }

        expect(await leida(p, id)).toEqual(antes);
      },
    );

    it('criterio 11: PENDIENTE a REEMPLAZADA falla con 23514 (un comentario no se reemplaza)', async () => {
      const { p, id } = await enEstado('PENDIENTE');

      expect(await codigoDe(actualizar(p, id, { estado: 'REEMPLAZADA' }))).toBe('23514');

      expect(await leida(p, id)).toMatchObject({ estado: 'PENDIENTE' });
    });
  });

  describe('el texto, el autor y el alumno no cambian', () => {
    it.each(['PENDIENTE', 'CONFIRMADA'] as const)(
      'criterio 11: en un comentario %s, cambiar el texto, el alumno, el autor, la clave o la creación falla y queda igual',
      async (estado) => {
        const { p, id } = await enEstado(estado);
        const otro = await m.nuevos();
        const antes = await leida(p, id);
        const resolucion =
          estado === 'PENDIENTE'
            ? { estado: 'CONFIRMADA', resuelta_por: m.e.secretariaA.id, resuelta_en: RESUELTA_041 }
            : anulacion();
        const cambios: Columnas041[] = [
          { texto: 'Otro texto distinto' },
          { alumno_id: otro.alumnoId },
          { entrenador_id: m.otroEntrenadorA.id },
          { clave_idempotencia: '00000000-0000-4000-8000-000000000041' },
          { creado_en: ANULADA_EN },
        ];

        for (const cambio of cambios) {
          expect(PROHIBIDO[rol], JSON.stringify(Object.keys(cambio))).toContain(
            await codigoDe(actualizar(p, id, cambio)),
          );
          expect(PROHIBIDO[rol], `${Object.keys(cambio)[0]} junto con la resolución`).toContain(
            await codigoDe(actualizar(p, id, { ...resolucion, ...cambio })),
          );
        }

        expect(await leida(p, id)).toEqual(antes);
      },
    );
  });

  describe('la clave de idempotencia, única por entrenador', () => {
    it('criterio 11: la misma clave del mismo entrenador falla con 23505, aunque sea para otro alumno y la primera ya esté resuelta', async () => {
      const { p, id } = await enEstado('CONFIRMADA');
      const clave = (await leida(p, id))!['clave_idempotencia'] as string;
      const otro = await m.nuevos();

      await rechazado(p, comentarioValido(p, { clave_idempotencia: clave }), ['23505']);
      await rechazado(otro, comentarioValido(otro, { clave_idempotencia: clave }), ['23505']);
    });

    it('criterio 11: la misma clave de otro entrenador se acepta', async () => {
      const { p, id } = await enEstado('PENDIENTE');
      const clave = (await leida(p, id))!['clave_idempotencia'] as string;

      await insertar(p, comentarioValido(p, { clave_idempotencia: clave, entrenador_id: m.otroEntrenadorA.id }));
    });
  });

  describe('las llaves compuestas', () => {
    it('criterio 11: un alumno o un entrenador de otra academia falla con 23503 y B no recibe nada', async () => {
      const p = await m.nuevos();
      const deB = await m.nuevos('B');

      await rechazado(p, comentarioValido(p, { alumno_id: deB.alumnoId }), ['23503']);
      await rechazado(p, comentarioValido(p, { entrenador_id: m.entrenadorB.id }), ['23503']);

      expect(await filas041(TABLA, m.e.B.id)).toEqual([]);
    });

    it('criterio 11: quien confirma o anula de otra academia falla con 23503', async () => {
      const pendiente = await enEstado('PENDIENTE');
      const confirmada = await enEstado('CONFIRMADA');

      expect(
        await codigoDe(
          actualizar(pendiente.p, pendiente.id, {
            estado: 'CONFIRMADA',
            resuelta_por: m.e.secretariaB.id,
            resuelta_en: RESUELTA_041,
          }),
        ),
      ).toBe('23503');
      expect(
        await codigoDe(actualizar(confirmada.p, confirmada.id, { ...anulacion(), anulada_por: m.e.secretariaB.id })),
      ).toBe('23503');

      expect(await leida(pendiente.p, pendiente.id)).toMatchObject({ estado: 'PENDIENTE' });
      expect(await leida(confirmada.p, confirmada.id)).toMatchObject({ estado: 'CONFIRMADA' });
    });
  });
});

describe('criterio 11: catálogo, RLS y privilegios de comentarios_alumno', () => {
  let m: EscenarioDelModelo;

  beforeAll(async () => {
    m = await crearEscenarioDelModelo();
  });
  beforeEach(exigirTablasDe041);

  const TABLA = 'comentarios_alumno';

  it('criterio 11: tiene las columnas de la spec', async () => {
    const columnas = await columnasDe(TABLA);
    for (const nombre of [
      'id',
      'academia_id',
      'alumno_id',
      'entrenador_id',
      'texto',
      'estado',
      'resuelta_por',
      'resuelta_en',
      'motivo_rechazo',
      'anulada_por',
      'anulada_en',
      'motivo_anulacion',
      'clave_idempotencia',
      'creado_en',
      'actualizado_en',
    ]) {
      expect(columnas.has(nombre), `falta la columna ${nombre}`).toBe(true);
    }
    expect(columnas.get('estado')?.tipo).toBe('estado_propuesta');
  });

  it('criterio 11: sus llaves son compuestas, empiezan por academia_id y ninguna borra en cascada', async () => {
    expect(await llavesCompuestasDe(TABLA)).toEqual(
      expect.arrayContaining([
        'academia_id,alumno_id->alumnos(academia_id,id)',
        'academia_id,entrenador_id->usuarios(academia_id,id)',
        'academia_id,resuelta_por->usuarios(academia_id,id)',
        'academia_id,anulada_por->usuarios(academia_id,id)',
      ]),
    );
    for (const llave of await llavesForaneasDe(TABLA)) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada`).toContain(llave.al_borrar);
      if (llave.destino !== 'academias') expect(llave.columnas[0]).toBe('academia_id');
    }
  });

  it('criterio 11: tiene un trigger BEFORE INSERT OR UPDATE por fila, SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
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

  it('criterio 11: tiene la RLS activada y forzada y políticas de SELECT, INSERT y UPDATE con la forma del criterio 132 de 001, sin DELETE', async () => {
    expect(await rlsDe(TABLA)).toEqual([{ activada: true, forzada: true }]);
    const politicas = await politicasDe(TABLA);
    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
  });

  it('criterio 11: la app tiene SELECT e INSERT y solo actualiza el estado, la resolución, la anulación y actualizado_en', async () => {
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
      [
        'actualizado_en',
        'anulada_en',
        'anulada_por',
        'estado',
        'motivo_anulacion',
        'motivo_rechazo',
        'resuelta_en',
        'resuelta_por',
      ].sort(),
    );
    expect(conReferences).toEqual([]);
  });

  it('criterio 11: como app, DELETE y TRUNCATE fallan con 42501 y la fila sigue', async () => {
    const p = await m.nuevos();
    const datos = comentarioValido(p);
    await insertar041(TABLA, 'propietario', p.academiaId, datos);
    const comoApp = (sql: string, parametros: unknown[] = []) =>
      ejecutarComo('app', sql, parametros, { academiaId: p.academiaId });

    expect(await codigoDe(comoApp('DELETE FROM comentarios_alumno WHERE id = $1', [datos['id']]))).toBe('42501');
    expect(await codigoDe(comoApp('TRUNCATE comentarios_alumno'))).toBe('42501');

    expect(await fila041(TABLA, p.academiaId, datos['id'] as string)).toBeDefined();
  });

  it('criterio 11: con la academia A en el contexto, los de B no se leen, no se cambian y no se crean; sin contexto o en plataforma no se ve nada (D-23, D-29)', async () => {
    const a = await m.nuevos();
    const b = await m.nuevos('B');
    const deA = comentarioValido(a);
    const deB = comentarioValido(b);
    await insertar041(TABLA, 'propietario', a.academiaId, deA);
    await insertar041(TABLA, 'propietario', b.academiaId, deB);
    const idsDe = async (contexto: { academiaId?: string; plataforma?: boolean | string }) => {
      const { rows } = await ejecutarComo(
        'app',
        'SELECT id::text AS id FROM comentarios_alumno ORDER BY 1',
        [],
        contexto,
      );
      return (rows as { id: string }[]).map((fila) => fila.id);
    };

    const vistos = await idsDe({ academiaId: a.academiaId });
    expect(vistos).toContain(deA['id']);
    expect(vistos).not.toContain(deB['id']);
    expect(await idsDe({ plataforma: true })).toEqual([]);
    expect(await idsDe({})).toEqual([]);
    expect(await idsDe({ academiaId: '' })).toEqual([]);

    expect(
      await actualizar041(
        TABLA,
        'app',
        b.academiaId,
        deB['id'] as string,
        { estado: 'CONFIRMADA', resuelta_por: m.e.secretariaA.id, resuelta_en: RESUELTA_041 },
        { academiaId: a.academiaId },
      ),
    ).toBe(0);
    expect(await fila041(TABLA, b.academiaId, deB['id'] as string)).toMatchObject({ estado: 'PENDIENTE' });
    expect(
      await codigoDe(
        insertar041(TABLA, 'app', b.academiaId, comentarioValido(await m.nuevos('B')), { academiaId: a.academiaId }),
      ),
    ).toBe('42501');
  });
});
