// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las franjas van de 06:00 a 21:00 (antes de 08:00 a 20:00). No se quitó ninguna otra comprobación.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_ACTUALIZAR,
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
import { exigirTablaDeCierres, leerCierres, sembrarCierre } from '../../utilidades/escenario-cierres';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { etiquetasDelTipo } from '../../utilidades/inscripciones';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 1 (crítico, HU-41, RN-09, D-23): la migración `<marca>_cierres` crea los tipos `motivo_cierre` (`FERIADO`, `MANTENIMIENTO`, `OTRO`) y `estado_cierre` (`VIGENTE`, `ANULADO`) y la tabla `cierres` (`id`, `academia_id`, `fecha date`, `todo_el_dia boolean`,
// `hora_inicio` y `hora_fin` `time(0)` nulas, `motivo`, `detalle text` nulo, `estado`, `registrado_por`, `registrado_en`, `anulado_por`, `anulado_en` y `motivo_anulacion` nulas, `clave_idempotencia uuid`, `actualizado_en`) con: únicos `(academia_id, id)` y
// `cierres_academia_id_clave_idempotencia_key`; índice `(academia_id, fecha)`; llaves compuestas a `academias` y `usuarios` (`registrado_por`, `anulado_por`) sin cascada; `CHECK` de que `todo_el_dia` equivale a las dos horas nulas, de la franja (horas en punto, `08:00 ≤ hora_inicio <
// hora_fin ≤ 20:00`), del detalle (nulo o de 3 a 200 caracteres con uno visible, obligatorio con `OTRO`), de la fecha (2000 a 2100) y de la anulación (`ANULADO` equivale a las tres columnas, con `motivo_anulacion` de 3 a 200 caracteres con uno visible y `anulado_en ≥ registrado_en`); RLS
// activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001 y sin `DELETE`; y `aquagestion_app` con `SELECT`, `INSERT` y `UPDATE` solo de `estado`, `anulado_por`, `anulado_en`, `motivo_anulacion` y `actualizado_en`. Se prueba como app y como dueño: cada `CHECK`
// con su borde (franja 07:00–09:00, 08:00–08:00, 08:00–20:00, 19:00–21:00, 08:30–10:00; `OTRO` sin detalle; detalle de 2 y de 201), un usuario de otra academia (23503), como app `DELETE` y `UPDATE` de `fecha`, `hora_inicio` o `academia_id` (42501) y, con la academia A, ninguna fila de B se lee ni se cambia.
// Lecturas estrictas elegidas: (1) todo lo de catálogo se lee del catálogo y no depende de qué rol es el dueño; (2) el comportamiento se prueba como dueño y como app, y la RLS solo como app (el dueño puede ser un superusuario que no pasa por la RLS); (3) los `CHECK` se prueban con filas en las que
// todo lo demás es válido y solo se exige el código 23514 (el spec no nombra los `CHECK`); cada fila usa una fecha distinta para que el trigger de superposición del criterio 2 no intervenga; (4) una hora con segundos (`10:00:30`) se rechaza porque la franja es en punto; (5) un detalle de solo
// espacios no tiene «un carácter visible».

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

describe('criterio 1: los tipos y la tabla existen', () => {
  it('criterio 1: cierres, motivo_cierre y estado_cierre están en public (la migración de la 017a está aplicada)', async () => {
    await exigirTablaDeCierres();
  });

  it('criterio 1: motivo_cierre tiene exactamente FERIADO, MANTENIMIENTO y OTRO, y estado_cierre, ANULADO y VIGENTE', async () => {
    await exigirTablaDeCierres();

    expect([...(await etiquetasDelTipo('motivo_cierre'))].sort()).toEqual(['FERIADO', 'MANTENIMIENTO', 'OTRO']);
    expect([...(await etiquetasDelTipo('estado_cierre'))].sort()).toEqual(['ANULADO', 'VIGENTE']);
  });
});

describe('criterio 1: columnas, claves, únicos, llaves e índices', () => {
  beforeEach(exigirTablaDeCierres);

  it('criterio 1: tiene las columnas de la spec con su tipo y su nulabilidad, y su id nace con gen_random_uuid()', async () => {
    const columnas = await columnasDe('cierres');
    const marca = /^timestamp(\(3\))? with time zone$/;
    const hora = /^time(\(0\))? without time zone$/;
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      fecha: { tipo: /^date$/, obligatoria: true },
      todo_el_dia: { tipo: /^boolean$/, obligatoria: true },
      hora_inicio: { tipo: hora, obligatoria: false },
      hora_fin: { tipo: hora, obligatoria: false },
      motivo: { tipo: /^motivo_cierre$/, obligatoria: true },
      detalle: { tipo: /^text$/, obligatoria: false },
      estado: { tipo: /^estado_cierre$/, obligatoria: true },
      registrado_por: { tipo: /^uuid$/, obligatoria: true },
      registrado_en: { tipo: marca, obligatoria: true },
      anulado_por: { tipo: /^uuid$/, obligatoria: false },
      anulado_en: { tipo: marca, obligatoria: false },
      motivo_anulacion: { tipo: /^text$/, obligatoria: false },
      clave_idempotencia: { tipo: /^uuid$/, obligatoria: true },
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

  it('criterio 1: tiene su clave primaria (id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const indices = await indicesDe('cierres');
    const haciaAcademias = (await llavesForaneasDe('cierres')).filter((llave) => llave.destino === 'academias');

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 1: tiene UNIQUE (academia_id, id) y cierres_academia_id_clave_idempotencia_key sobre (academia_id, clave_idempotencia), ninguno parcial ni global', async () => {
    const unicos = (await indicesDe('cierres')).filter((i) => i.unico && !i.primaria);

    expect(
      unicos.some((i) => i.parcial === null && i.columnas.join(',') === 'academia_id,id'),
      'falta UNIQUE (academia_id, id)',
    ).toBe(true);
    const clave = unicos.find((i) => i.nombre === 'cierres_academia_id_clave_idempotencia_key');
    expect(clave, 'falta el único de la clave de idempotencia').toBeDefined();
    expect(clave?.columnas).toEqual(['academia_id', 'clave_idempotencia']);
    expect(clave?.parcial).toBeNull();
    for (const global of ['clave_idempotencia', 'id']) {
      expect(
        unicos.some((i) => i.columnas.join(',') === global),
        `${global} no puede ser único global`,
      ).toBe(false);
    }
  });

  it('criterio 1: todas las llaves hacia otras tablas son compuestas con academia_id (usuarios: registrado_por y anulado_por) y ninguna borra en cascada', async () => {
    expect(await llavesCompuestasDe('cierres')).toEqual(
      [
        'academia_id,registrado_por->usuarios(academia_id,id)',
        'academia_id,anulado_por->usuarios(academia_id,id)',
      ].sort(),
    );
    for (const llave of await llavesForaneasDe('cierres')) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 1: tiene el índice (academia_id, fecha)', async () => {
    const columnas = (await indicesDe('cierres')).map((indice) => indice.columnas.join(','));

    expect(columnas).toContain('academia_id,fecha');
  });

  it('criterio 1: tiene CHECK sobre la franja, el detalle, la fecha y la anulación', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.cierres'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of [
      'todo_el_dia',
      'hora_inicio',
      'hora_fin',
      'detalle',
      'fecha',
      'estado',
      'anulado_por',
      'anulado_en',
      'motivo_anulacion',
    ]) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 1: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablaDeCierres);

  it('criterio 1: cierres tiene la RLS activada y forzada', async () => {
    expect(await rlsDe('cierres')).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe('cierres');

    // a = INSERT, r = SELECT, w = UPDATE, d = DELETE.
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

describe('criterio 1: privilegios exactos de aquagestion_app sobre cierres', () => {
  beforeEach(exigirTablaDeCierres);

  it('criterio 1: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla('cierres')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 1: la app puede cambiar exactamente estado, anulado_por, anulado_en, motivo_anulacion y actualizado_en', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna('cierres');

    expect(columnas).toBeGreaterThanOrEqual(16);
    expect([...actualizables].sort()).toEqual(
      ['actualizado_en', 'anulado_en', 'anulado_por', 'estado', 'motivo_anulacion'].sort(),
    );
    for (const nunca of [
      'id',
      'academia_id',
      'fecha',
      'todo_el_dia',
      'hora_inicio',
      'hora_fin',
      'motivo',
      'detalle',
      'registrado_por',
      'registrado_en',
      'clave_idempotencia',
    ]) {
      expect(actualizables, `${nunca} no se actualiza`).not.toContain(nunca);
    }
    expect(conReferences).toEqual([]);
  });

  it('criterio 1: la tabla no tiene triggers de DELETE y los de transiciones son de UPDATE', async () => {
    const triggers = await triggersDe('cierres');

    for (const trigger of triggers) expect(trigger.tipo & AL_BORRAR, `${trigger.nombre} no es de DELETE`).toBeFalsy();
    expect(triggers.some((trigger) => (trigger.tipo & AL_ACTUALIZAR) !== 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Comportamiento, como dueño y como app
// ---------------------------------------------------------------------------------------------------------------------

const TIPO_DE_COLUMNA: Record<string, string> = {
  id: 'uuid',
  academia_id: 'uuid',
  fecha: 'date',
  todo_el_dia: 'boolean',
  hora_inicio: 'time(0)',
  hora_fin: 'time(0)',
  motivo: 'motivo_cierre',
  detalle: 'text',
  estado: 'estado_cierre',
  registrado_por: 'uuid',
  registrado_en: 'timestamptz',
  anulado_por: 'uuid',
  anulado_en: 'timestamptz',
  motivo_anulacion: 'text',
  clave_idempotencia: 'uuid',
  actualizado_en: 'timestamptz',
};

type Columnas = Record<string, unknown>;

/** Un `INSERT` directo con los nombres de columna de la base; el error de PostgreSQL (con su `code` y su `constraint`) se propaga tal cual. */
async function insertar(rol: RolPruebas, academiaId: string, columnas: Columnas): Promise<void> {
  const todas: Columnas = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarComo(
    rol,
    `INSERT INTO cierres (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    Object.values(todas),
    {
      academiaId,
    },
  );
}

const REGISTRADO = '2026-11-10T15:00:00.000Z';
const DESPUES = '2026-11-10T16:00:00.000Z';

describe.each(ROLES)('criterio 1: CHECK, únicos y llaves de cierres, como %s', (rol) => {
  let e: EscenarioPagos;
  let diaDeLaFila = 0;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeCierres);

  /** Una fecha distinta para cada fila (a partir del 1/1/2030): dos cierres vigentes de un mismo día que se cruzan los rechaza el criterio 2, no un `CHECK`. */
  const fechaNueva = (): string => new Date(Date.UTC(2030, 0, 1 + diaDeLaFila++)).toISOString().slice(0, 10);

  /** Una fila `VIGENTE` válida de A: una franja de 10:00 a 11:00, feriado, registrada por el administrador. */
  function fila(sobre: Columnas = {}): Columnas {
    return {
      id: randomUUID(),
      fecha: fechaNueva(),
      todo_el_dia: false,
      hora_inicio: '10:00',
      hora_fin: '11:00',
      motivo: 'FERIADO',
      detalle: null,
      estado: 'VIGENTE',
      registrado_por: e.adminA.id,
      registrado_en: REGISTRADO,
      anulado_por: null,
      anulado_en: null,
      motivo_anulacion: null,
      clave_idempotencia: randomUUID(),
      actualizado_en: REGISTRADO,
      ...sobre,
    };
  }

  const anulada = (sobre: Columnas = {}) =>
    fila({
      estado: 'ANULADO',
      anulado_por: e.adminA.id,
      anulado_en: DESPUES,
      motivo_anulacion: 'Se anuló por una prueba',
      ...sobre,
    });

  /** La fila se rechaza con `code` (y, si se indica, por esa restricción) y la academia no gana ninguna. */
  async function rechazada(columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerCierres(e.A.id)).length;
    await expect(insertar(rol, e.A.id, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerCierres(e.A.id)).toHaveLength(antes);
  }

  async function aceptada(columnas: Columnas): Promise<void> {
    await insertar(rol, e.A.id, columnas);
    expect((await leerCierres(e.A.id)).some((c) => c.id === columnas['id'])).toBe(true);
  }

  it('criterio 1: una fila válida se acepta, con el id que se da o con el que genera la base, y queda con lo escrito y VIGENTE', async () => {
    const sinId = fila({ detalle: 'El feriado del 1 de noviembre' });
    delete sinId['id'];

    await insertar(rol, e.A.id, sinId);

    const guardado = (await leerCierres(e.A.id)).find((c) => c.clave_idempotencia === sinId['clave_idempotencia']);
    expect(guardado).toMatchObject({
      fecha: sinId['fecha'],
      todo_el_dia: false,
      hora_inicio: '10:00',
      hora_fin: '11:00',
      motivo: 'FERIADO',
      detalle: 'El feriado del 1 de noviembre',
      estado: 'VIGENTE',
      registrado_por: e.adminA.id,
      anulado_por: null,
      anulado_en: null,
      motivo_anulacion: null,
    });
    expect(guardado?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ['una franja de 05:00 a 07:00 (empieza antes de las 06:00)', { hora_inicio: '05:00', hora_fin: '07:00' }],
    ['una franja de 08:00 a 08:00 (vacía)', { hora_inicio: '08:00', hora_fin: '08:00' }],
    ['una franja de 11:00 a 10:00 (al revés)', { hora_inicio: '11:00', hora_fin: '10:00' }],
    ['una franja de 20:00 a 22:00 (termina después de las 21:00)', { hora_inicio: '20:00', hora_fin: '22:00' }],
    ['una franja de 21:00 a 22:00', { hora_inicio: '21:00', hora_fin: '22:00' }],
    ['una franja de 08:30 a 10:00 (no empieza en punto)', { hora_inicio: '08:30', hora_fin: '10:00' }],
    ['una franja de 10:00 a 10:30 (no termina en punto)', { hora_inicio: '10:00', hora_fin: '10:30' }],
    ['una hora con segundos (10:00:30)', { hora_inicio: '10:00:30', hora_fin: '11:00' }],
    ['todo el día con las dos horas', { todo_el_dia: true }],
    ['todo el día con solo la hora de inicio', { todo_el_dia: true, hora_fin: null }],
    ['una franja sin horas', { hora_inicio: null, hora_fin: null }],
    ['una franja sin hora de fin', { hora_fin: null }],
    ['una franja sin hora de inicio', { hora_inicio: null }],
    ['un cierre OTRO sin detalle (nulo)', { motivo: 'OTRO', detalle: null }],
    ['un cierre OTRO con un detalle de 2 caracteres', { motivo: 'OTRO', detalle: 'ab' }],
    ['un detalle de 2 caracteres', { detalle: 'ab' }],
    ['un detalle de 201 caracteres', { detalle: 'd'.repeat(201) }],
    ['un detalle vacío', { detalle: '' }],
    ['un detalle de solo espacios', { detalle: '      ' }],
    ['una fecha del 31/12/1999', { fecha: '1999-12-31' }],
    ['una fecha del 1/1/2101', { fecha: '2101-01-01' }],
  ] as [string, Columnas][])('criterio 1: %s se rechaza con 23514', async (_nombre, sobre) => {
    await rechazada(fila(sobre), '23514');
  });

  it.each([
    ['una franja de 08:00 a 20:00', { hora_inicio: '08:00', hora_fin: '20:00' }],
    ['una franja de 08:00 a 09:00', { hora_inicio: '08:00', hora_fin: '09:00' }],
    ['una franja de 19:00 a 20:00', { hora_inicio: '19:00', hora_fin: '20:00' }],
    ['una franja de 06:00 a 07:00 (la primera hora)', { hora_inicio: '06:00', hora_fin: '07:00' }],
    ['una franja de 20:00 a 21:00 (la última hora)', { hora_inicio: '20:00', hora_fin: '21:00' }],
    ['una franja de 06:00 a 21:00 (todo el horario)', { hora_inicio: '06:00', hora_fin: '21:00' }],
    ['un cierre de todo el día', { todo_el_dia: true, hora_inicio: null, hora_fin: null }],
    ['un cierre MANTENIMIENTO sin detalle', { motivo: 'MANTENIMIENTO' }],
    ['un cierre OTRO con un detalle de 3 caracteres', { motivo: 'OTRO', detalle: 'abc' }],
    ['un cierre OTRO con un detalle de 200 caracteres', { motivo: 'OTRO', detalle: 'd'.repeat(200) }],
    ['un detalle de 3 caracteres con un solo carácter visible (a  )', { detalle: 'a  ' }],
    ['el 1/1/2000', { fecha: '2000-01-01' }],
    ['el 31/12/2100', { fecha: '2100-12-31' }],
  ] as [string, Columnas][])('criterio 1 (límite válido): %s se acepta', async (_nombre, sobre) => {
    await aceptada(fila(sobre));
  });

  it.each([
    ['ANULADO sin anulado_por', { anulado_por: null }],
    ['ANULADO sin anulado_en', { anulado_en: null }],
    ['ANULADO sin motivo de anulación', { motivo_anulacion: null }],
    ['ANULADO con un motivo de 2 caracteres', { motivo_anulacion: 'ab' }],
    ['ANULADO con un motivo de solo espacios', { motivo_anulacion: '      ' }],
    ['ANULADO con un motivo de 201 caracteres', { motivo_anulacion: 'm'.repeat(201) }],
    ['ANULADO con anulado_en anterior a registrado_en', { anulado_en: '2026-11-10T14:59:59.999Z' }],
  ] as [string, Columnas][])(
    'criterio 1: coherencia de la anulación: %s se rechaza con 23514',
    async (_nombre, sobre) => {
      await rechazada(anulada(sobre), '23514');
    },
  );

  it.each([
    ['VIGENTE con anulado_por', { anulado_por: 'ADMIN' }],
    ['VIGENTE con anulado_en', { anulado_en: DESPUES }],
    ['VIGENTE con motivo de anulación', { motivo_anulacion: 'Un motivo cualquiera' }],
  ] as [string, Columnas][])(
    'criterio 1: coherencia de la anulación: %s se rechaza con 23514',
    async (_nombre, sobre) => {
      const valores = Object.fromEntries(
        Object.entries(sobre).map(([clave, valor]) => [clave, valor === 'ADMIN' ? e.adminA.id : valor]),
      );

      await rechazada(fila(valores), '23514');
    },
  );

  it.each([
    ['ANULADO con su anulación y un motivo de 3 caracteres', { motivo_anulacion: 'abc' }],
    ['ANULADO con un motivo de 200 caracteres', { motivo_anulacion: 'm'.repeat(200) }],
    ['ANULADO con anulado_en igual a registrado_en', { anulado_en: REGISTRADO }],
  ] as [string, Columnas][])('criterio 1 (límite válido): %s se acepta', async (_nombre, sobre) => {
    await aceptada(anulada(sobre));
  });

  it('criterio 1: dos cierres con la misma clave de idempotencia en la academia responden 23505 por cierres_academia_id_clave_idempotencia_key', async () => {
    const clave = randomUUID();
    await insertar(rol, e.A.id, fila({ clave_idempotencia: clave }));

    await rechazada(fila({ clave_idempotencia: clave }), '23505', 'cierres_academia_id_clave_idempotencia_key');
  });

  it('criterio 1: la misma clave de idempotencia en dos academias se acepta', async () => {
    const clave = randomUUID();
    await insertar(rol, e.A.id, fila({ clave_idempotencia: clave }));

    await insertar(rol, e.B.id, fila({ clave_idempotencia: clave, registrado_por: e.adminB.id }));

    expect((await leerCierres(e.B.id)).some((c) => c.clave_idempotencia === clave)).toBe(true);
  });

  it('criterio 1: un usuario (registrado_por, anulado_por) de otra academia, o inexistente, se rechaza con 23503', async () => {
    await rechazada(fila({ registrado_por: e.adminB.id }), '23503');
    await rechazada(fila({ registrado_por: randomUUID() }), '23503');
    await rechazada(anulada({ anulado_por: e.adminB.id }), '23503');
    await rechazada(anulada({ anulado_por: randomUUID() }), '23503');
  });

  it('criterio 1: la anulación de un cierre cambia estado, anulado_por, anulado_en, motivo_anulacion y actualizado_en, y una anulación incoherente se rechaza con 23514', async () => {
    const original = fila();
    await insertar(rol, e.A.id, original);
    const id = original['id'] as string;

    await expect(
      ejecutarComo(
        rol,
        `UPDATE cierres SET estado = 'ANULADO'::estado_cierre, anulado_por = $2::uuid, anulado_en = $3::timestamptz, motivo_anulacion = 'ab', actualizado_en = $3::timestamptz
          WHERE academia_id = $4::uuid AND id = $1::uuid`,
        [id, e.adminA.id, DESPUES, e.A.id],
        { academiaId: e.A.id },
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect((await leerCierres(e.A.id)).find((c) => c.id === id)?.estado).toBe('VIGENTE');

    await ejecutarComo(
      rol,
      `UPDATE cierres SET estado = 'ANULADO'::estado_cierre, anulado_por = $2::uuid, anulado_en = $3::timestamptz, motivo_anulacion = 'El feriado se canceló', actualizado_en = $3::timestamptz
        WHERE academia_id = $4::uuid AND id = $1::uuid`,
      [id, e.adminA.id, DESPUES, e.A.id],
      { academiaId: e.A.id },
    );
    expect((await leerCierres(e.A.id)).find((c) => c.id === id)).toMatchObject({
      estado: 'ANULADO',
      anulado_por: e.adminA.id,
      motivo_anulacion: 'El feriado se canceló',
    });
  });
});

describe('criterio 1: privilegios y RLS de cierres como aquagestion_app', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeCierres);

  it('criterio 1: DELETE, TRUNCATE y el UPDATE de fecha, hora_inicio, academia_id (y de las demás columnas congeladas) fallan con 42501, y la fila queda como estaba', async () => {
    const cierre = await sembrarCierre({ e }, { fecha: '2030-06-03', horaInicio: '10:00', horaFin: '11:00' });
    const antes = await leerCierres(e.A.id);

    await expect(
      ejecutarComo('app', 'DELETE FROM cierres WHERE id = $1::uuid', [cierre.id], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(ejecutarComo('app', 'TRUNCATE cierres', [], { academiaId: e.A.id })).rejects.toMatchObject({
      code: '42501',
    });
    for (const [columna, valor, tipo] of [
      ['fecha', '2030-06-04', 'date'],
      ['hora_inicio', '12:00', 'time'],
      ['hora_fin', '13:00', 'time'],
      ['todo_el_dia', true, 'boolean'],
      ['academia_id', e.B.id, 'uuid'],
      ['motivo', 'OTRO', 'motivo_cierre'],
      ['detalle', 'Otro detalle', 'text'],
      ['registrado_por', e.secretariaA.id, 'uuid'],
      ['registrado_en', '2026-11-01T00:00:00.000Z', 'timestamptz'],
      ['clave_idempotencia', randomUUID(), 'uuid'],
    ] as const) {
      await expect(
        ejecutarComo('app', `UPDATE cierres SET ${columna} = $2::${tipo} WHERE id = $1::uuid`, [cierre.id, valor], {
          academiaId: e.A.id,
        }),
        `UPDATE de ${columna}`,
      ).rejects.toMatchObject({ code: '42501' });
    }

    expect(await leerCierres(e.A.id)).toEqual(antes);
  });

  it('criterio 1: con la academia A en el contexto, ninguna fila de B se lee ni se cambia, y no se inserta una fila de B', async () => {
    const deA = await sembrarCierre({ e }, { fecha: '2030-07-01' });
    await sembrarCierre({ e }, { academia: 'B', fecha: '2030-07-01' });
    const antesB = await leerCierres(e.B.id);

    const lectura = await ejecutarComo('app', 'SELECT id FROM cierres ORDER BY id', [], { academiaId: e.A.id });
    const cambio = await ejecutarComo(
      'app',
      `UPDATE cierres SET estado = estado WHERE id = ANY($1::uuid[])`,
      [antesB.map((fila) => fila.id)],
      { academiaId: e.A.id },
    );

    const idsLeidos = (lectura.rows as { id: string }[]).map((fila) => fila.id).sort();
    const idsDeA = (await leerCierres(e.A.id)).map((fila) => fila.id).sort();
    expect(idsDeA).toContain(deA.id);
    expect(idsLeidos).toEqual(idsDeA);
    for (const filaDeB of antesB) expect(idsLeidos).not.toContain(filaDeB.id);
    expect(cambio.rowCount, 'el UPDATE de una fila de B no afecta ninguna fila').toBe(0);
    expect(await leerCierres(e.B.id)).toEqual(antesB);
    await expect(
      ejecutarComo(
        'app',
        `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
         VALUES ($1::uuid, $2::uuid, DATE '2030-08-01', true, 'FERIADO', 'VIGENTE', $3::uuid, now(), $4::uuid, now())`,
        [randomUUID(), e.B.id, e.adminB.id, randomUUID()],
        { academiaId: e.A.id },
      ),
    ).rejects.toMatchObject({ code: '42501' });
    // Sin contexto de academia, la app no ve ninguna fila.
    const sinContexto = await ejecutarComo('app', 'SELECT id FROM cierres');
    expect(sinContexto.rows).toEqual([]);
  });
});
