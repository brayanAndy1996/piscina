// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): las particulares van de 06:00 a 21:00 (antes de 08:00 a 20:00) y no hay en domingo. No se quitó ninguna otra comprobación.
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
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  exigirTablaDeClasesParticulares,
  leerClases,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { etiquetasDelTipo } from '../../utilidades/inscripciones';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 1 (crítico, HU-23, RN-09, D-23): la migración `<marca>_clases_particulares` crea el tipo `estado_clase_particular` (`CREADA`, `AUTORIZADA`, `PAGADA`, `REALIZADA`, `CANCELADA`) y la tabla `clases_particulares` (`id`, `academia_id`, `alumno_id`,
// `entrenador_id`, `fecha date`, `hora_inicio time(0)`, `duracion_minutos smallint`, `precio numeric(10,2)`, `estado`, `creado_por`, `creado_en`, `autorizada_por` y `autorizada_en` nulas, `cancelada_por`, `cancelada_en` y `motivo_cancelacion` nulas,
// `clave_idempotencia uuid`, `actualizado_en`) con: únicos `(academia_id, id)`, `(academia_id, id, alumno_id)` y `clases_particulares_academia_id_clave_idempotencia_key`; llaves compuestas a `academias`, `alumnos` y `usuarios` (`entrenador_id`,
// `creado_por`, `autorizada_por`, `cancelada_por`) sin cascada; índices `(academia_id, fecha, hora_inicio)` y `(academia_id, entrenador_id, fecha)`; `CHECK` del precio (entero de 1 a 99999, sin `NaN`), de la duración (30 a 120, múltiplo de 15), del horario
// (segundos 0, minutos múltiplo de 15, desde 06:00 y con `hora_inicio + duración ≤ 21:00`), de la fecha (2000 a 2100), de la coherencia del estado y de los instantes; RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001 y sin
// `DELETE`; y `aquagestion_app` con `SELECT`, `INSERT` y `UPDATE` solo de `alumno_id`, `entrenador_id`, `fecha`, `hora_inicio`, `duracion_minutos`, `precio`, `estado`, `autorizada_por`, `autorizada_en`, `cancelada_por`, `cancelada_en`, `motivo_cancelacion` y
// `actualizado_en` (nunca `academia_id`, `creado_por`, `creado_en` ni `clave_idempotencia`). Se prueba como app y como dueño: cada `CHECK` con su borde, un alumno, un entrenador o un usuario de otra academia (23503); como app, `DELETE` y `UPDATE` de `academia_id` o
// `creado_por` (42501); y, como app con la academia A, ninguna fila de B se lee ni se cambia.
// Lecturas estrictas elegidas: (1) todo lo de catálogo se lee del catálogo y no depende de qué rol es el dueño; (2) el comportamiento se prueba como dueño y como app, y la RLS solo como app (el dueño puede ser un superusuario que no pasa por la RLS); (3) los `CHECK`
// se prueban con filas en las que todo lo demás es válido y solo se exige el código 23514 (el spec no nombra los `CHECK`); (4) «sin NaN» es `precio = 'NaN'`; (5) una hora con segundos (`10:00:30`) se rechaza porque `hora_inicio` no admite segundos distintos de 0.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

describe('criterio 1: el tipo y la tabla existen', () => {
  it('criterio 1: clases_particulares y pagos.clase_particular_id están en public (la migración de la 016a está aplicada)', async () => {
    await exigirTablaDeClasesParticulares();
  });

  it('criterio 1: estado_clase_particular tiene exactamente AUTORIZADA, CANCELADA, CREADA, PAGADA y REALIZADA', async () => {
    await exigirTablaDeClasesParticulares();

    expect([...(await etiquetasDelTipo('estado_clase_particular'))].sort()).toEqual([
      'AUTORIZADA',
      'CANCELADA',
      'CREADA',
      'PAGADA',
      'REALIZADA',
    ]);
  });
});

describe('criterio 1: columnas, claves, únicos, llaves e índices', () => {
  beforeEach(exigirTablaDeClasesParticulares);

  it('criterio 1: tiene las columnas de la spec con su tipo y su nulabilidad, y su id nace con gen_random_uuid()', async () => {
    const columnas = await columnasDe('clases_particulares');
    const marca = /^timestamp(\(3\))? with time zone$/;
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      alumno_id: { tipo: /^uuid$/, obligatoria: true },
      entrenador_id: { tipo: /^uuid$/, obligatoria: true },
      fecha: { tipo: /^date$/, obligatoria: true },
      hora_inicio: { tipo: /^time(\(0\))? without time zone$/, obligatoria: true },
      duracion_minutos: { tipo: /^smallint$/, obligatoria: true },
      precio: { tipo: /^numeric\(10,2\)$/, obligatoria: true },
      estado: { tipo: /^estado_clase_particular$/, obligatoria: true },
      creado_por: { tipo: /^uuid$/, obligatoria: true },
      creado_en: { tipo: marca, obligatoria: true },
      autorizada_por: { tipo: /^uuid$/, obligatoria: false },
      autorizada_en: { tipo: marca, obligatoria: false },
      cancelada_por: { tipo: /^uuid$/, obligatoria: false },
      cancelada_en: { tipo: marca, obligatoria: false },
      motivo_cancelacion: { tipo: /^text$/, obligatoria: false },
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
    const indices = await indicesDe('clases_particulares');
    const haciaAcademias = (await llavesForaneasDe('clases_particulares')).filter(
      (llave) => llave.destino === 'academias',
    );

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 1: tiene UNIQUE (academia_id, id), UNIQUE (academia_id, id, alumno_id) y clases_particulares_academia_id_clave_idempotencia_key sobre (academia_id, clave_idempotencia), ninguno parcial ni global', async () => {
    const indices = await indicesDe('clases_particulares');
    const unicos = indices.filter((i) => i.unico && !i.primaria);

    for (const columnas of ['academia_id,id', 'academia_id,id,alumno_id']) {
      expect(
        unicos.some((i) => i.parcial === null && i.columnas.join(',') === columnas),
        `falta UNIQUE (${columnas})`,
      ).toBe(true);
    }
    const clave = indices.find((i) => i.nombre === 'clases_particulares_academia_id_clave_idempotencia_key');
    expect(clave, 'falta el único de la clave de idempotencia').toBeDefined();
    expect(clave?.unico).toBe(true);
    expect(clave?.columnas).toEqual(['academia_id', 'clave_idempotencia']);
    expect(clave?.parcial).toBeNull();
    for (const global of ['clave_idempotencia', 'id']) {
      expect(
        unicos.some((i) => i.columnas.join(',') === global),
        `${global} no puede ser único global`,
      ).toBe(false);
    }
  });

  it('criterio 1: todas las llaves hacia otras tablas son compuestas con academia_id (alumnos y usuarios: entrenador_id, creado_por, autorizada_por y cancelada_por) y ninguna borra en cascada', async () => {
    expect(await llavesCompuestasDe('clases_particulares')).toEqual(
      [
        'academia_id,alumno_id->alumnos(academia_id,id)',
        'academia_id,entrenador_id->usuarios(academia_id,id)',
        'academia_id,creado_por->usuarios(academia_id,id)',
        'academia_id,autorizada_por->usuarios(academia_id,id)',
        'academia_id,cancelada_por->usuarios(academia_id,id)',
      ].sort(),
    );
    for (const llave of await llavesForaneasDe('clases_particulares')) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 1: tiene los índices (academia_id, fecha, hora_inicio) y (academia_id, entrenador_id, fecha)', async () => {
    const columnas = (await indicesDe('clases_particulares')).map((indice) => indice.columnas.join(','));

    expect(columnas).toContain('academia_id,fecha,hora_inicio');
    expect(columnas).toContain('academia_id,entrenador_id,fecha');
  });

  it('criterio 1: tiene CHECK sobre el precio, la duración, la hora, la fecha, el estado y el motivo de la cancelación', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.clases_particulares'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of [
      'precio',
      'duracion_minutos',
      'hora_inicio',
      'fecha',
      'estado',
      'autorizada_por',
      'cancelada_por',
      'motivo_cancelacion',
    ]) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 1: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablaDeClasesParticulares);

  it('criterio 1: clases_particulares tiene la RLS activada y forzada', async () => {
    expect(await rlsDe('clases_particulares')).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe('clases_particulares');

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

describe('criterio 1: privilegios exactos de aquagestion_app sobre clases_particulares', () => {
  beforeEach(exigirTablaDeClasesParticulares);

  it('criterio 1: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla('clases_particulares')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 1: la app puede cambiar exactamente alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, autorizada_por, autorizada_en, cancelada_por, cancelada_en, motivo_cancelacion y actualizado_en', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna('clases_particulares');

    expect(columnas).toBeGreaterThanOrEqual(18);
    expect([...actualizables].sort()).toEqual(
      [
        'actualizado_en',
        'alumno_id',
        'autorizada_en',
        'autorizada_por',
        'cancelada_en',
        'cancelada_por',
        'duracion_minutos',
        'entrenador_id',
        'estado',
        'fecha',
        'hora_inicio',
        'motivo_cancelacion',
        'precio',
      ].sort(),
    );
    for (const nunca of ['academia_id', 'creado_por', 'creado_en', 'clave_idempotencia', 'id']) {
      expect(actualizables, `${nunca} no se actualiza`).not.toContain(nunca);
    }
    expect(conReferences).toEqual([]);
  });

  it('criterio 1: la tabla no tiene triggers de DELETE y el de transiciones es de UPDATE', async () => {
    const triggers = await triggersDe('clases_particulares');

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
  alumno_id: 'uuid',
  entrenador_id: 'uuid',
  fecha: 'date',
  hora_inicio: 'time(0)',
  duracion_minutos: 'smallint',
  precio: 'numeric',
  estado: 'estado_clase_particular',
  creado_por: 'uuid',
  creado_en: 'timestamptz',
  autorizada_por: 'uuid',
  autorizada_en: 'timestamptz',
  cancelada_por: 'uuid',
  cancelada_en: 'timestamptz',
  motivo_cancelacion: 'text',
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
    `INSERT INTO clases_particulares (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    Object.values(todas),
    { academiaId },
  );
}

const CREADA_EN = '2026-11-10T15:00:00.000Z';
const DESPUES = '2026-11-10T16:00:00.000Z';

describe.each(ROLES)('criterio 1: CHECK, únicos y llaves de clases_particulares, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeClasesParticulares);

  /** Una fila `CREADA` válida de A para una persona nueva: el martes 15/12/2026 a las 10:00, 60 minutos, S/ 50. */
  async function fila(sobre: Columnas = {}): Promise<Columnas> {
    const persona = await sembrarPersona(e.A.id);
    return {
      id: randomUUID(),
      alumno_id: persona.id,
      entrenador_id: e.entrenadorA.id,
      fecha: '2026-12-15',
      hora_inicio: '10:00',
      duracion_minutos: 60,
      precio: '50',
      estado: 'CREADA',
      creado_por: e.adminA.id,
      creado_en: CREADA_EN,
      autorizada_por: null,
      autorizada_en: null,
      cancelada_por: null,
      cancelada_en: null,
      motivo_cancelacion: null,
      clave_idempotencia: randomUUID(),
      actualizado_en: CREADA_EN,
      ...sobre,
    };
  }

  const autorizada = (sobre: Columnas = {}) => ({
    estado: 'AUTORIZADA',
    autorizada_por: e.adminA.id,
    autorizada_en: DESPUES,
    ...sobre,
  });
  const cancelada = (sobre: Columnas = {}) => ({
    estado: 'CANCELADA',
    cancelada_por: e.adminA.id,
    cancelada_en: DESPUES,
    motivo_cancelacion: 'La persona no puede asistir',
    ...sobre,
  });

  /** La fila se rechaza con `code` (y, si se indica, por esa restricción) y la academia no gana ninguna. */
  async function rechazada(columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerClases(e.A.id)).length;
    await expect(insertar(rol, e.A.id, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerClases(e.A.id)).toHaveLength(antes);
  }

  it('criterio 1: una fila válida se acepta, con el id que se da o con el que genera la base, y queda con lo escrito', async () => {
    const sinId = await fila();
    delete sinId['id'];

    await insertar(rol, e.A.id, sinId);

    const guardada = (await leerClases(e.A.id)).find((c) => c.clave_idempotencia === sinId['clave_idempotencia']);
    expect(guardada).toMatchObject({
      alumno_id: sinId['alumno_id'],
      entrenador_id: e.entrenadorA.id,
      fecha: '2026-12-15',
      hora_inicio: '10:00',
      duracion_minutos: 60,
      precio: '50.00',
      estado: 'CREADA',
      creado_por: e.adminA.id,
      autorizada_por: null,
      cancelada_por: null,
      motivo_cancelacion: null,
    });
    expect(guardada?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ['un precio de 0', { precio: '0' }],
    ['un precio de 100000', { precio: '100000' }],
    ['un precio con céntimos (50.50)', { precio: '50.50' }],
    ['un precio negativo', { precio: '-1' }],
    ['un precio NaN', { precio: 'NaN' }],
    ['una duración de 0', { duracion_minutos: 0 }],
    ['una duración de 15', { duracion_minutos: 15 }],
    ['una duración de 135', { duracion_minutos: 135 }],
    ['una duración de 50 (no es múltiplo de 15)', { duracion_minutos: 50 }],
    ['una hora de 05:45', { hora_inicio: '05:45' }],
    ['una hora de 00:00', { hora_inicio: '00:00', duracion_minutos: 30 }],
    ['una hora de 10:10 (no es múltiplo de 15)', { hora_inicio: '10:10' }],
    ['una hora con segundos (10:00:30)', { hora_inicio: '10:00:30' }],
    ['las 20:15 con 60 minutos (termina a las 21:15)', { hora_inicio: '20:15', duracion_minutos: 60 }],
    ['las 20:30 con 60 minutos (termina a las 21:30)', { hora_inicio: '20:30', duracion_minutos: 60 }],
    ['las 20:45 con 30 minutos (termina a las 21:15)', { hora_inicio: '20:45', duracion_minutos: 30 }],
    ['las 19:15 con 120 minutos (termina a las 21:15)', { hora_inicio: '19:15', duracion_minutos: 120 }],
    ['las 21:00 con 30 minutos', { hora_inicio: '21:00', duracion_minutos: 30 }],
    ['una fecha en domingo (13/12/2026)', { fecha: '2026-12-13' }],
    ['las 23:45 con 30 minutos (da la vuelta a medianoche)', { hora_inicio: '23:45', duracion_minutos: 30 }],
    ['una fecha del 31/12/1999', { fecha: '1999-12-31' }],
    ['una fecha del 1/1/2101', { fecha: '2101-01-01' }],
  ] as [string, Columnas][])('criterio 1: %s se rechaza con 23514', async (_nombre, sobre) => {
    await rechazada(await fila(sobre), '23514');
  });

  it.each([
    ['un precio de 1', { precio: '1' }],
    ['un precio de 99999', { precio: '99999' }],
    ['un precio escrito con .00 (50.00)', { precio: '50.00' }],
    ['una duración de 30', { duracion_minutos: 30 }],
    ['una duración de 45', { duracion_minutos: 45 }],
    ['una duración de 120', { duracion_minutos: 120 }],
    ['las 06:00', { hora_inicio: '06:00' }],
    ['las 08:00', { hora_inicio: '08:00' }],
    ['las 20:00 con 60 minutos (termina a las 21:00)', { hora_inicio: '20:00', duracion_minutos: 60 }],
    ['las 20:30 con 30 minutos (termina a las 21:00)', { hora_inicio: '20:30', duracion_minutos: 30 }],
    ['las 08:15', { hora_inicio: '08:15' }],
    ['las 19:00 con 60 minutos (termina a las 20:00)', { hora_inicio: '19:00', duracion_minutos: 60 }],
    ['las 19:30 con 30 minutos (termina a las 20:00)', { hora_inicio: '19:30', duracion_minutos: 30 }],
    ['las 18:00 con 120 minutos (termina a las 20:00)', { hora_inicio: '18:00', duracion_minutos: 120 }],
    ['el 1/1/2000', { fecha: '2000-01-01' }],
    ['el 31/12/2100', { fecha: '2100-12-31' }],
  ] as [string, Columnas][])('criterio 1 (límite válido): %s se acepta', async (_nombre, sobre) => {
    const columnas = await fila(sobre);

    await insertar(rol, e.A.id, columnas);

    expect((await leerClases(e.A.id)).some((c) => c.id === columnas['id'])).toBe(true);
  });

  it.each([
    ['CREADA con autorizada_por', { autorizada_por: 'ADMIN' }],
    ['CREADA con autorizada_en', { autorizada_en: DESPUES }],
    ['CREADA con cancelada_por', { cancelada_por: 'ADMIN' }],
    ['CREADA con cancelada_en', { cancelada_en: DESPUES }],
    ['CREADA con motivo de cancelación', { motivo_cancelacion: 'Un motivo cualquiera' }],
  ] as [string, Columnas][])('criterio 1: coherencia del estado: %s se rechaza con 23514', async (_nombre, sobre) => {
    const valores = Object.fromEntries(
      Object.entries(sobre).map(([clave, valor]) => [clave, valor === 'ADMIN' ? e.adminA.id : valor]),
    );

    await rechazada(await fila(valores), '23514');
  });

  it.each([
    ['AUTORIZADA sin autorizada_por', autorizadaCon({ autorizada_por: null })],
    ['AUTORIZADA sin autorizada_en', autorizadaCon({ autorizada_en: null })],
    ['AUTORIZADA con cancelada_por', autorizadaCon({ cancelada_por: 'ADMIN' })],
    ['AUTORIZADA con cancelada_en', autorizadaCon({ cancelada_en: DESPUES })],
    ['AUTORIZADA con motivo de cancelación', autorizadaCon({ motivo_cancelacion: 'Un motivo cualquiera' })],
    ['CANCELADA sin cancelada_por', canceladaCon({ cancelada_por: null })],
    ['CANCELADA sin cancelada_en', canceladaCon({ cancelada_en: null })],
    ['CANCELADA sin motivo', canceladaCon({ motivo_cancelacion: null })],
    ['CANCELADA con un motivo de 2 caracteres', canceladaCon({ motivo_cancelacion: 'ab' })],
    ['CANCELADA con un motivo de solo espacios', canceladaCon({ motivo_cancelacion: '      ' })],
    ['CANCELADA con un motivo de 201 caracteres', canceladaCon({ motivo_cancelacion: 'm'.repeat(201) })],
    ['AUTORIZADA con autorizada_en anterior a creado_en', autorizadaCon({ autorizada_en: '2026-11-10T14:59:59.999Z' })],
    ['CANCELADA con cancelada_en anterior a creado_en', canceladaCon({ cancelada_en: '2026-11-10T14:59:59.999Z' })],
  ] as [string, (e: EscenarioPagos) => Columnas][])(
    'criterio 1: coherencia del estado: %s se rechaza con 23514',
    async (_nombre, armar) => {
      await rechazada(await fila(armar(e)), '23514');
    },
  );

  it.each([
    ['AUTORIZADA con su autorización', autorizadaCon({})],
    ['CANCELADA con su cancelación y un motivo de 3 caracteres', canceladaCon({ motivo_cancelacion: 'abc' })],
    ['CANCELADA con un motivo de 200 caracteres', canceladaCon({ motivo_cancelacion: 'm'.repeat(200) })],
    ['AUTORIZADA con autorizada_en igual a creado_en', autorizadaCon({ autorizada_en: CREADA_EN })],
    ['CANCELADA con cancelada_en igual a creado_en', canceladaCon({ cancelada_en: CREADA_EN })],
  ] as [string, (e: EscenarioPagos) => Columnas][])(
    'criterio 1 (límite válido): %s se acepta',
    async (_nombre, armar) => {
      const columnas = await fila(armar(e));

      await insertar(rol, e.A.id, columnas);

      expect((await leerClases(e.A.id)).some((c) => c.id === columnas['id'])).toBe(true);
    },
  );

  it('criterio 1: dos clases con la misma clave de idempotencia en la academia responden 23505 por clases_particulares_academia_id_clave_idempotencia_key', async () => {
    const clave = randomUUID();
    await insertar(rol, e.A.id, await fila({ clave_idempotencia: clave }));

    await rechazada(
      await fila({ clave_idempotencia: clave }),
      '23505',
      'clases_particulares_academia_id_clave_idempotencia_key',
    );
  });

  it('criterio 1: la misma clave de idempotencia en dos academias se acepta', async () => {
    const clave = randomUUID();
    await insertar(rol, e.A.id, await fila({ clave_idempotencia: clave }));
    const personaB = await sembrarPersona(e.B.id);
    const entrenadorB = e.lunesB.entrenador_id;

    await insertar(rol, e.B.id, {
      ...(await fila({ clave_idempotencia: clave })),
      alumno_id: personaB.id,
      entrenador_id: entrenadorB,
      creado_por: e.adminB.id,
    });

    expect((await leerClases(e.B.id)).some((c) => c.clave_idempotencia === clave)).toBe(true);
  });

  it('criterio 1: un alumno, un entrenador o un usuario (creado_por, autorizada_por, cancelada_por) de otra academia, o inexistente, se rechaza con 23503', async () => {
    const personaB = await sembrarPersona(e.B.id);

    await rechazada(await fila({ alumno_id: personaB.id }), '23503');
    await rechazada(await fila({ alumno_id: randomUUID() }), '23503');
    await rechazada(await fila({ entrenador_id: e.adminB.id }), '23503');
    await rechazada(await fila({ entrenador_id: e.lunesB.entrenador_id }), '23503');
    await rechazada(await fila({ entrenador_id: randomUUID() }), '23503');
    await rechazada(await fila({ creado_por: e.adminB.id }), '23503');
    await rechazada(await fila(autorizada({ autorizada_por: e.adminB.id })), '23503');
    await rechazada(await fila(cancelada({ cancelada_por: e.adminB.id })), '23503');
  });

  it('criterio 1: la edición de una clase cambia lo editable y un valor fuera de rango al actualizar se rechaza con 23514', async () => {
    const original = await fila();
    await insertar(rol, e.A.id, original);
    const id = original['id'] as string;

    await ejecutarComo(
      rol,
      `UPDATE clases_particulares SET fecha = DATE '2026-12-16', hora_inicio = TIME '11:15', duracion_minutos = 90, precio = 80, entrenador_id = $2::uuid,
              actualizado_en = TIMESTAMPTZ '2026-11-10 12:00:00-05' WHERE academia_id = $3::uuid AND id = $1::uuid`,
      [id, e.entrenadorA.id, e.A.id],
      { academiaId: e.A.id },
    );

    const editada = (await leerClases(e.A.id)).find((c) => c.id === id);
    expect(editada).toMatchObject({ fecha: '2026-12-16', hora_inicio: '11:15', duracion_minutos: 90, precio: '80.00' });
    for (const [columna, valor] of [
      ['precio', '0'],
      ['precio', '50.50'],
      ['duracion_minutos', '50'],
      ['hora_inicio', "'19:30'"],
    ] as const) {
      await expect(
        ejecutarComo(
          rol,
          `UPDATE clases_particulares SET ${columna} = ${valor} WHERE academia_id = $2::uuid AND id = $1::uuid`,
          [id, e.A.id],
          { academiaId: e.A.id },
        ),
        `${columna} = ${valor}`,
      ).rejects.toMatchObject({ code: '23514' });
    }
    expect((await leerClases(e.A.id)).find((c) => c.id === id)).toEqual(editada);
  });
});

/** Una fila `AUTORIZADA` (con su autorización) con cambios; recibe el escenario para usar el administrador de A. */
function autorizadaCon(sobre: Columnas): (e: EscenarioPagos) => Columnas {
  return (e) => ({
    estado: 'AUTORIZADA',
    autorizada_por: e.adminA.id,
    autorizada_en: DESPUES,
    ...Object.fromEntries(
      Object.entries(sobre).map(([clave, valor]) => [clave, valor === 'ADMIN' ? e.adminA.id : valor]),
    ),
  });
}

/** Una fila `CANCELADA` (con su cancelación y un motivo) con cambios. */
function canceladaCon(sobre: Columnas): (e: EscenarioPagos) => Columnas {
  return (e) => ({
    estado: 'CANCELADA',
    cancelada_por: e.adminA.id,
    cancelada_en: DESPUES,
    motivo_cancelacion: 'La persona no puede asistir',
    ...Object.fromEntries(
      Object.entries(sobre).map(([clave, valor]) => [clave, valor === 'ADMIN' ? e.adminA.id : valor]),
    ),
  });
}

describe('criterio 1: privilegios y RLS de clases_particulares como aquagestion_app', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeClasesParticulares);

  it('criterio 1: DELETE, TRUNCATE y el UPDATE de academia_id, creado_por, creado_en o clave_idempotencia fallan con 42501, y la fila queda como estaba', async () => {
    const clase = await sembrarClase({ e }, { estado: 'CREADA' });
    const antes = await leerClases(e.A.id);

    await expect(
      ejecutarComo('app', 'DELETE FROM clases_particulares WHERE id = $1::uuid', [clase.id], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(ejecutarComo('app', 'TRUNCATE clases_particulares', [], { academiaId: e.A.id })).rejects.toMatchObject(
      {
        code: '42501',
      },
    );
    for (const [columna, valor, tipo] of [
      ['academia_id', e.B.id, 'uuid'],
      ['creado_por', e.secretariaA.id, 'uuid'],
      ['creado_en', '2026-11-01T00:00:00.000Z', 'timestamptz'],
      ['clave_idempotencia', randomUUID(), 'uuid'],
    ] as const) {
      await expect(
        ejecutarComo(
          'app',
          `UPDATE clases_particulares SET ${columna} = $2::${tipo} WHERE id = $1::uuid`,
          [clase.id, valor],
          { academiaId: e.A.id },
        ),
        `UPDATE de ${columna}`,
      ).rejects.toMatchObject({ code: '42501' });
    }

    expect(await leerClases(e.A.id)).toEqual(antes);
  });

  it('criterio 1: con la academia A en el contexto, ninguna fila de B se lee ni se cambia, y no se inserta una fila de B', async () => {
    const deA = await sembrarClase({ e }, { estado: 'CREADA' });
    const deB = await sembrarClase({ e }, { academia: 'B', estado: 'CREADA' });
    const antesB = await leerClases(e.B.id);

    const lectura = await ejecutarComo('app', 'SELECT id FROM clases_particulares ORDER BY id', [], {
      academiaId: e.A.id,
    });
    const cambio = await ejecutarComo(
      'app',
      `UPDATE clases_particulares SET precio = 99 WHERE id = $1::uuid`,
      [deB.id],
      { academiaId: e.A.id },
    );

    const idsLeidos = (lectura.rows as { id: string }[]).map((fila) => fila.id).sort();
    const idsDeA = (await leerClases(e.A.id)).map((fila) => fila.id).sort();
    expect(idsDeA).toContain(deA.id);
    expect(idsLeidos).toEqual(idsDeA);
    for (const filaDeB of await leerClases(e.B.id)) expect(idsLeidos).not.toContain(filaDeB.id);
    expect(cambio.rowCount, 'el UPDATE de una fila de B no afecta ninguna fila').toBe(0);
    expect(await leerClases(e.B.id)).toEqual(antesB);
    const personaB = await sembrarPersona(e.B.id);
    await expect(
      ejecutarComo(
        'app',
        `INSERT INTO clases_particulares (id, academia_id, alumno_id, entrenador_id, fecha, hora_inicio, duracion_minutos, precio, estado, creado_por, creado_en, clave_idempotencia, actualizado_en)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, DATE '2026-12-15', TIME '10:00', 60, 50, 'CREADA', $5::uuid, now(), $6::uuid, now())`,
        [randomUUID(), e.B.id, personaB.id, e.lunesB.entrenador_id, e.adminB.id, randomUUID()],
        { academiaId: e.A.id },
      ),
    ).rejects.toMatchObject({ code: '42501' });
    // Sin contexto de academia, la app no ve ninguna fila.
    const sinContexto = await ejecutarComo('app', 'SELECT id FROM clases_particulares');
    expect(sinContexto.rows).toEqual([]);
  });
});
