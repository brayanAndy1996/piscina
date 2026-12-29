// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 017b, ronda 1 (spec 017-dias-cierre-recuperacion, criterio 42, M-2 y A8, aprobado por Bryan el 05/12/2026): `recuperaciones_cierre_una_por_dia_key` pasa a ser un único parcial `WHERE vigente` y la lista exacta de columnas que la app puede cambiar suma `vigente`. Nada se quitó.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las horas van de 06:00 a 20:00 de inicio (antes de 08:00 a 19:00) y no hay recuperaciones en domingo. No se quitó ninguna otra comprobación.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_BORRAR,
  columnasDe,
  indicesDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  politicasDe,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { exigirTablaDeRecuperaciones, leerRecuperaciones } from '../../utilidades/escenario-recuperaciones';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 23 (crítico, HU-41, RN-33, D-23), en lo que dice la tabla: la migración `<marca>_recuperaciones_cierre` crea la tabla (`id`, `academia_id`, `cierre_id`, `clase_id`, `fecha date`, `hora_inicio time(0)`, `hora_fin time(0)`, `asignada_por`, `asignada_en`, `actualizado_por`, `actualizado_en`) con: únicos `(academia_id, id)`,
// `recuperaciones_cierre_una_por_clase_key` (`academia_id, cierre_id, clase_id`) y `recuperaciones_cierre_una_por_dia_key` (`academia_id, clase_id, fecha`); llaves compuestas a `cierres`, `clases` y `usuarios` sin cascada; índice `(academia_id, fecha)`; `CHECK` de que `hora_inicio` es en punto de 08:00 a 19:00 y `hora_fin = hora_inicio + 1 hora`
// y de que `fecha` está entre 2000 y 2100; RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` y sin `DELETE`; `aquagestion_app` con `SELECT`, `INSERT` y `UPDATE` solo de `fecha`, `hora_inicio`, `hora_fin`, `actualizado_por` y `actualizado_en`. Se prueba como app y como dueño: cada `CHECK` con su borde, los dos únicos, otra academia (23503) y lo que no puede la app (42501).
// Lecturas estrictas elegidas: (1) lo de catálogo se lee del catálogo; el comportamiento, como dueño y como app, y la RLS solo como app; (2) cada fila usa un lunes distinto para el cierre (franja 18:00–19:00, la clase de los lunes de las 18:00 de A es afectada) y el martes siguiente para la recuperación: el mismo mes y otro día de la semana, así que el trigger de coherencia (reglas en `modelo-triggers.test.ts`) no interviene; (3) los dos
// `CHECK` se prueban con filas válidas en todo lo demás y solo se exige 23514 (el spec no nombra los `CHECK`); (4) con un usuario de otra academia como `asignada_por` o `actualizado_por` la fila llega a la llave compuesta (23503); un cierre o una clase de otra academia puede ser rechazado antes por el trigger de coherencia (23514), así que ahí se exige solo que no se inserte (lo mismo con una fila de B escrita con el contexto de A: 42501 de la RLS o 23514 del trigger, que corre antes).

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

describe('criterio 23: la tabla existe', () => {
  it('criterio 23: recuperaciones_cierre está en public (la migración de la 017b está aplicada)', async () => {
    await exigirTablaDeRecuperaciones();
  });
});

describe('criterio 23: columnas, claves, únicos, llaves e índices', () => {
  beforeEach(exigirTablaDeRecuperaciones);

  it('criterio 23: tiene las columnas de la spec con su tipo y su nulabilidad, y su id nace con gen_random_uuid()', async () => {
    const columnas = await columnasDe('recuperaciones_cierre');
    const marca = /^timestamp(\(3\))? with time zone$/;
    const hora = /^time(\(0\))? without time zone$/;
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      cierre_id: { tipo: /^uuid$/, obligatoria: true },
      clase_id: { tipo: /^uuid$/, obligatoria: true },
      fecha: { tipo: /^date$/, obligatoria: true },
      hora_inicio: { tipo: hora, obligatoria: true },
      hora_fin: { tipo: hora, obligatoria: true },
      asignada_por: { tipo: /^uuid$/, obligatoria: true },
      asignada_en: { tipo: marca, obligatoria: true },
      actualizado_por: { tipo: /^uuid$/, obligatoria: true },
      actualizado_en: { tipo: marca, obligatoria: true },
    };

    for (const [nombre, regla] of Object.entries(esperado)) {
      const columna = columnas.get(nombre);
      expect(columna, `falta la columna ${nombre}`).toBeDefined();
      expect(columna?.tipo, `tipo de ${nombre}`).toMatch(regla.tipo);
      expect(columna?.obligatoria, `${nombre} obligatoria`).toBe(regla.obligatoria);
    }
    expect(columnas.get('id')?.por_defecto).toMatch(/gen_random_uuid\(\)/);
    const demas = [...columnas.values()].filter(
      (columna) => !(columna.columna in esperado) && columna.obligatoria && columna.por_defecto === null,
    );
    expect(
      demas.map((columna) => columna.columna),
      'columnas obligatorias que la spec no pide',
    ).toEqual([]);
  });

  it('criterio 23: tiene su clave primaria (id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const indices = await indicesDe('recuperaciones_cierre');
    const haciaAcademias = (await llavesForaneasDe('recuperaciones_cierre')).filter(
      (llave) => llave.destino === 'academias',
    );

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 23: tiene UNIQUE (academia_id, id), recuperaciones_cierre_una_por_clase_key y recuperaciones_cierre_una_por_dia_key (esta parcial, WHERE vigente, desde la ronda 1)', async () => {
    const unicos = (await indicesDe('recuperaciones_cierre')).filter((i) => i.unico && !i.primaria);

    expect(
      unicos.some((i) => i.parcial === null && i.columnas.join(',') === 'academia_id,id'),
      'falta UNIQUE (academia_id, id)',
    ).toBe(true);
    const porClase = unicos.find((i) => i.nombre === 'recuperaciones_cierre_una_por_clase_key');
    expect(porClase, 'falta recuperaciones_cierre_una_por_clase_key').toBeDefined();
    expect(porClase?.columnas).toEqual(['academia_id', 'cierre_id', 'clase_id']);
    expect(porClase?.parcial).toBeNull();
    const porDia = unicos.find((i) => i.nombre === 'recuperaciones_cierre_una_por_dia_key');
    expect(porDia, 'falta recuperaciones_cierre_una_por_dia_key').toBeDefined();
    expect(porDia?.columnas).toEqual(['academia_id', 'clase_id', 'fecha']);
    // Ronda 1 (M-2, criterio 42, A8): la recuperación de un cierre anulado deja de ocupar su fecha; PostgreSQL escribe el predicado con o sin paréntesis.
    expect(porDia?.parcial, 'único parcial WHERE vigente').toMatch(/^\(?"?vigente"?\)?$/);
    expect(
      unicos.some((i) => i.columnas.join(',') === 'id'),
      'id no puede ser único global',
    ).toBe(false);
  });

  it('criterio 23: todas las llaves hacia otras tablas son compuestas con academia_id (cierres, clases y usuarios: asignada_por y actualizado_por) y ninguna borra en cascada', async () => {
    expect(await llavesCompuestasDe('recuperaciones_cierre')).toEqual(
      [
        'academia_id,cierre_id->cierres(academia_id,id)',
        'academia_id,clase_id->clases(academia_id,id)',
        'academia_id,asignada_por->usuarios(academia_id,id)',
        'academia_id,actualizado_por->usuarios(academia_id,id)',
      ].sort(),
    );
    for (const llave of await llavesForaneasDe('recuperaciones_cierre')) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 23: tiene el índice (academia_id, fecha)', async () => {
    const columnas = (await indicesDe('recuperaciones_cierre')).map((indice) => indice.columnas.join(','));

    expect(columnas).toContain('academia_id,fecha');
  });

  it('criterio 23: tiene CHECK sobre la hora de inicio, la hora de fin y la fecha', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.recuperaciones_cierre'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of ['hora_inicio', 'hora_fin', 'fecha']) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 23: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablaDeRecuperaciones);

  it('criterio 23: recuperaciones_cierre tiene la RLS activada y forzada', async () => {
    expect(await rlsDe('recuperaciones_cierre')).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 23: tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe('recuperaciones_cierre');

    expect(politicas.map((politica) => politica.comando).sort()).toEqual(['a', 'r', 'w']);
    expect(politicas.every((politica) => politica.permisiva)).toBe(true);
    expect(politicas.flatMap(problemasDeLaPolitica)).toEqual([]);
    for (const politica of politicas) {
      expect(`${politica.usando ?? ''} ${politica.comprobando ?? ''}`).toMatch(
        /academia_id\s*=\s*\(?\s*(SELECT )?\s*app_academia_actual\(\)/,
      );
    }
  });
});

describe('criterio 23: privilegios exactos de aquagestion_app sobre recuperaciones_cierre', () => {
  beforeEach(exigirTablaDeRecuperaciones);

  it('criterio 23: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla('recuperaciones_cierre')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 23: la app puede cambiar exactamente fecha, hora_inicio, hora_fin, actualizado_por, actualizado_en y vigente (criterio 42)', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna('recuperaciones_cierre');

    expect(columnas).toBeGreaterThanOrEqual(11);
    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'actualizado_por', 'fecha', 'hora_fin', 'hora_inicio', 'vigente'].sort(),
    );
    for (const nunca of ['id', 'academia_id', 'cierre_id', 'clase_id', 'asignada_por', 'asignada_en']) {
      expect(actualizables, `${nunca} no se actualiza`).not.toContain(nunca);
    }
    expect(conReferences).toEqual([]);
  });

  it('criterio 23: la tabla no tiene triggers de DELETE', async () => {
    for (const trigger of await triggersDe('recuperaciones_cierre')) {
      expect(trigger.tipo & AL_BORRAR, `${trigger.nombre} no es de DELETE`).toBeFalsy();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Comportamiento, como dueño y como app
// ---------------------------------------------------------------------------------------------------------------------

const TIPO_DE_COLUMNA: Record<string, string> = {
  id: 'uuid',
  academia_id: 'uuid',
  cierre_id: 'uuid',
  clase_id: 'uuid',
  fecha: 'date',
  hora_inicio: 'time(0)',
  hora_fin: 'time(0)',
  asignada_por: 'uuid',
  asignada_en: 'timestamptz',
  actualizado_por: 'uuid',
  actualizado_en: 'timestamptz',
};

type Columnas = Record<string, unknown>;

async function insertar(rol: RolPruebas, academiaId: string, columnas: Columnas): Promise<void> {
  const todas: Columnas = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarComo(
    rol,
    `INSERT INTO recuperaciones_cierre (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    Object.values(todas),
    { academiaId },
  );
}

const ASIGNADA = '2026-11-10T16:00:00.000Z';

/** El `code` de PostgreSQL con el que falla la operación (`undefined` si no falla). */
async function codigoDelError(operacion: Promise<unknown>): Promise<string | undefined> {
  try {
    await operacion;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}
let contadorDeLunes = 0;

/** Un lunes de 2032 en adelante, distinto en cada llamada (cada cuatro semanas, para que el lunes anterior de una ranura no sea el de otra) y con el día del mes entre el 9 y el 20 (el lunes anterior y el siguiente son del mismo mes), y el martes siguiente. */
function ranuraNueva(): { lunes: string; martes: string } {
  for (;;) {
    const lunes = new Date(Date.UTC(2032, 0, 5 + 28 * contadorDeLunes++));
    if (lunes.getUTCDate() < 9 || lunes.getUTCDate() > 20) continue;
    const texto = (f: Date) => f.toISOString().slice(0, 10);
    return { lunes: texto(lunes), martes: texto(new Date(lunes.getTime() + 24 * 60 * 60 * 1000)) };
  }
}

describe.each(ROLES)('criterio 23: CHECK, únicos y llaves de recuperaciones_cierre, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperaciones);

  /** Un cierre vigente de A el lunes de la ranura (franja 18:00–19:00: la clase de los lunes de las 18:00 es afectada) y una fila válida de su recuperación el martes siguiente a las 10:00. */
  async function preparar(sobre: Columnas = {}): Promise<{ cierreId: string; fila: Columnas }> {
    const { lunes, martes } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });
    return {
      cierreId: cierre.id,
      fila: {
        id: randomUUID(),
        cierre_id: cierre.id,
        clase_id: e.lunes.id,
        fecha: martes,
        hora_inicio: '10:00',
        hora_fin: '11:00',
        asignada_por: e.adminA.id,
        asignada_en: ASIGNADA,
        actualizado_por: e.adminA.id,
        actualizado_en: ASIGNADA,
        ...sobre,
      },
    };
  }

  async function rechazada(columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerRecuperaciones(e.A.id)).length;
    await expect(insertar(rol, e.A.id, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerRecuperaciones(e.A.id)).toHaveLength(antes);
  }

  it('criterio 23: una fila válida se acepta, con el id que se da o con el que genera la base', async () => {
    const { fila } = await preparar();
    const sinId = { ...fila };
    delete sinId['id'];

    await insertar(rol, e.A.id, sinId);

    const guardada = (await leerRecuperaciones(e.A.id)).find((r) => r.cierre_id === fila['cierre_id']);
    expect(guardada).toMatchObject({
      clase_id: e.lunes.id,
      fecha: fila['fecha'],
      hora_inicio: '10:00',
      hora_fin: '11:00',
      asignada_por: e.adminA.id,
      actualizado_por: e.adminA.id,
    });
    expect(guardada?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ['una hora de inicio de las 05:00 (antes de las 06:00)', { hora_inicio: '05:00', hora_fin: '06:00' }],
    ['una hora de inicio de las 21:00 (después de las 20:00)', { hora_inicio: '21:00', hora_fin: '22:00' }],
    ['una fecha en domingo (13/12/2026)', { fecha: '2026-12-13' }],
    ['una hora de inicio de las 19:30', { hora_inicio: '19:30', hora_fin: '20:30' }],
    ['una hora de inicio que no es en punto (10:30)', { hora_inicio: '10:30', hora_fin: '11:30' }],
    ['una hora con segundos (10:00:30)', { hora_inicio: '10:00:30', hora_fin: '11:00:30' }],
    ['una hora de fin de dos horas (10:00 a 12:00)', { hora_inicio: '10:00', hora_fin: '12:00' }],
    ['una hora de fin de media hora (10:00 a 10:30)', { hora_inicio: '10:00', hora_fin: '10:30' }],
    ['una hora de fin igual a la de inicio (10:00 a 10:00)', { hora_inicio: '10:00', hora_fin: '10:00' }],
    ['una hora de fin anterior a la de inicio (10:00 a 09:00)', { hora_inicio: '10:00', hora_fin: '09:00' }],
  ] as [string, Columnas][])('criterio 23: %s se rechaza con 23514', async (_nombre, sobre) => {
    const { fila } = await preparar(sobre);

    await rechazada(fila, '23514');
  });

  it.each([
    ['las 08:00 a 09:00', { hora_inicio: '08:00', hora_fin: '09:00' }],
    ['las 19:00 a 20:00', { hora_inicio: '19:00', hora_fin: '20:00' }],
    ['la primera hora nueva (06:00 a 07:00)', { hora_inicio: '06:00', hora_fin: '07:00' }],
    ['la última hora (20:00 a 21:00)', { hora_inicio: '20:00', hora_fin: '21:00' }],
    ['las 12:00 a las 13:00', { hora_inicio: '12:00', hora_fin: '13:00' }],
  ] as [string, Columnas][])('criterio 23 (límite válido): %s se acepta', async (_nombre, sobre) => {
    const { fila } = await preparar(sobre);

    await insertar(rol, e.A.id, fila);

    expect((await leerRecuperaciones(e.A.id)).some((r) => r.id === fila['id'])).toBe(true);
  });

  it('criterio 23: una fecha fuera de 2000 a 2100 se rechaza con 23514', async () => {
    const { fila } = await preparar();

    await rechazada({ ...fila, fecha: '2101-01-04' }, '23514');
    await rechazada({ ...fila, fecha: '1999-12-28' }, '23514');
  });

  it('criterio 23: dos recuperaciones de la misma clase en el mismo cierre responden 23505 por recuperaciones_cierre_una_por_clase_key', async () => {
    const { cierreId, fila } = await preparar();
    await insertar(rol, e.A.id, fila);

    await rechazada(
      {
        ...fila,
        id: randomUUID(),
        fecha: new Date(Date.parse(`${String(fila['fecha'])}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10),
        cierre_id: cierreId,
      },
      '23505',
      'recuperaciones_cierre_una_por_clase_key',
    );
  });

  it('criterio 23: dos recuperaciones de la misma clase en la misma fecha (de dos cierres) responden 23505 por recuperaciones_cierre_una_por_dia_key', async () => {
    const primera = await preparar();
    await insertar(rol, e.A.id, primera.fila);
    // El lunes anterior (del mismo mes): la clase de las 18:00 también es afectada y la recuperación cae en el mismo martes.
    const otroLunes = new Date(Date.parse(`${String(primera.fila['fecha'])}T12:00:00Z`) - 8 * 86_400_000);
    const otroCierre = await sembrarCierre(
      { e },
      { fecha: otroLunes.toISOString().slice(0, 10), horaInicio: '18:00', horaFin: '19:00' },
    );

    await rechazada(
      { ...primera.fila, id: randomUUID(), cierre_id: otroCierre.id },
      '23505',
      'recuperaciones_cierre_una_por_dia_key',
    );
  });

  it('criterio 23: un usuario (asignada_por, actualizado_por) de otra academia, o inexistente, se rechaza con 23503, y una clase o un cierre de otra academia no se inserta', async () => {
    const { fila } = await preparar();

    await rechazada({ ...fila, asignada_por: e.adminB.id }, '23503');
    await rechazada({ ...fila, asignada_por: randomUUID() }, '23503');
    await rechazada({ ...fila, actualizado_por: e.adminB.id }, '23503');
    await rechazada({ ...fila, actualizado_por: randomUUID() }, '23503');
    const antes = (await leerRecuperaciones(e.A.id)).length;
    for (const sobre of [{ clase_id: e.lunesB.id }, { clase_id: randomUUID() }, { cierre_id: randomUUID() }]) {
      expect(['23503', '23514'], JSON.stringify(sobre)).toContain(
        await codigoDelError(insertar(rol, e.A.id, { ...fila, ...sobre })),
      );
    }
    expect(await leerRecuperaciones(e.A.id)).toHaveLength(antes);
  });

  it('criterio 23: el cambio de fecha y hora (con actualizado_por y actualizado_en) se acepta mientras la nueva sigue siendo coherente', async () => {
    const { fila } = await preparar();
    await insertar(rol, e.A.id, fila);
    const nuevaFecha = new Date(Date.parse(`${String(fila['fecha'])}T12:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);

    await ejecutarComo(
      rol,
      `UPDATE recuperaciones_cierre SET fecha = $2::date, hora_inicio = '12:00', hora_fin = '13:00', actualizado_por = $3::uuid, actualizado_en = $4::timestamptz
        WHERE academia_id = $5::uuid AND id = $1::uuid`,
      [fila['id'], nuevaFecha, e.adminA2.id, '2026-11-10T17:00:00.000Z', e.A.id],
      { academiaId: e.A.id },
    );

    expect((await leerRecuperaciones(e.A.id)).find((r) => r.id === fila['id'])).toMatchObject({
      fecha: nuevaFecha,
      hora_inicio: '12:00',
      hora_fin: '13:00',
      actualizado_por: e.adminA2.id,
      asignada_por: e.adminA.id,
    });
  });
});

describe('criterio 23: privilegios y RLS de recuperaciones_cierre como aquagestion_app', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeRecuperaciones);

  async function sembrada(): Promise<{ id: string; cierreId: string }> {
    const { lunes, martes } = ranuraNueva();
    const cierre = await sembrarCierre({ e }, { fecha: lunes, horaInicio: '18:00', horaFin: '19:00' });
    const id = randomUUID();
    await insertar('propietario', e.A.id, {
      id,
      cierre_id: cierre.id,
      clase_id: e.lunes.id,
      fecha: martes,
      hora_inicio: '10:00',
      hora_fin: '11:00',
      asignada_por: e.adminA.id,
      asignada_en: ASIGNADA,
      actualizado_por: e.adminA.id,
      actualizado_en: ASIGNADA,
    });
    return { id, cierreId: cierre.id };
  }

  it('criterio 23: DELETE, TRUNCATE y el UPDATE de cierre_id, clase_id, academia_id, asignada_por y asignada_en fallan con 42501, y la fila queda como estaba', async () => {
    const { id } = await sembrada();
    const antes = await leerRecuperaciones(e.A.id);

    await expect(
      ejecutarComo('app', 'DELETE FROM recuperaciones_cierre WHERE id = $1::uuid', [id], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      ejecutarComo('app', 'TRUNCATE recuperaciones_cierre', [], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    for (const [columna, valor, tipo] of [
      ['cierre_id', randomUUID(), 'uuid'],
      ['clase_id', e.martes.id, 'uuid'],
      ['academia_id', e.B.id, 'uuid'],
      ['asignada_por', e.secretariaA.id, 'uuid'],
      ['asignada_en', '2026-11-01T00:00:00.000Z', 'timestamptz'],
      ['id', randomUUID(), 'uuid'],
    ] as const) {
      await expect(
        ejecutarComo(
          'app',
          `UPDATE recuperaciones_cierre SET ${columna} = $2::${tipo} WHERE id = $1::uuid`,
          [id, valor],
          { academiaId: e.A.id },
        ),
        `UPDATE de ${columna}`,
      ).rejects.toMatchObject({ code: '42501' });
    }

    expect(await leerRecuperaciones(e.A.id)).toEqual(antes);
  });

  it('criterio 23: con la academia A en el contexto, ninguna fila de B se lee ni se cambia, y no se inserta una fila de B', async () => {
    const deA = await sembrada();
    const antesA = await leerRecuperaciones(e.A.id);

    const lectura = await ejecutarComo('app', 'SELECT id FROM recuperaciones_cierre ORDER BY id', [], {
      academiaId: e.A.id,
    });
    const deLaB = await ejecutarComo('app', 'SELECT id FROM recuperaciones_cierre ORDER BY id', [], {
      academiaId: e.B.id,
    });
    const cambio = await ejecutarComo(
      'app',
      `UPDATE recuperaciones_cierre SET actualizado_en = actualizado_en WHERE id = ANY($1::uuid[])`,
      [antesA.map((fila) => fila.id)],
      { academiaId: e.B.id },
    );

    expect((lectura.rows as { id: string }[]).map((fila) => fila.id)).toContain(deA.id);
    expect(deLaB.rows, 'B no ve las filas de A').toEqual([]);
    expect(cambio.rowCount, 'el UPDATE de una fila de A con el contexto de B no afecta ninguna fila').toBe(0);
    expect(await leerRecuperaciones(e.A.id)).toEqual(antesA);
    expect(['42501', '23514'], 'la RLS (42501) o el trigger de coherencia, que corre antes (23514)').toContain(
      await codigoDelError(
        ejecutarComo(
          'app',
          `INSERT INTO recuperaciones_cierre (id, academia_id, cierre_id, clase_id, fecha, hora_inicio, hora_fin, asignada_por, asignada_en, actualizado_por, actualizado_en)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, DATE '2032-06-02', '10:00', '11:00', $5::uuid, now(), $5::uuid, now())`,
          [randomUUID(), e.B.id, deA.cierreId, e.lunesB.id, e.adminB.id],
          { academiaId: e.A.id },
        ),
      ),
    );
    expect(await leerRecuperaciones(e.B.id)).toEqual([]);
    const sinContexto = await ejecutarComo('app', 'SELECT id FROM recuperaciones_cierre');
    expect(sinContexto.rows).toEqual([]);
  });
});
