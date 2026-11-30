// spec: 015-codigos-descuento (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, type RolPruebas } from '../../utilidades/base-datos';
import {
  AL_ACTUALIZAR,
  AL_BORRAR,
  AL_INSERTAR,
  ANTES,
  columnasDe,
  indicesDe,
  llavesCompuestasDe,
  llavesForaneasDe,
  politicasDe,
  POR_FILA,
  privilegiosDeColumna,
  privilegiosDeTabla,
  rlsDe,
  triggersDe,
} from '../../utilidades/catalogo-evaluaciones';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  codigoNuevo,
  exigirTablaDeDescuentos,
  leerDescuentos,
  leerMatriculaConDescuento,
  sembrarDescuento,
} from '../../utilidades/escenario-descuentos';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearPlanDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';
import { problemasDeLaPolitica } from '../../utilidades/politicas';

// Criterio 1 (crítico, RN-12, HU-10, D-23): la migración `<marca>_descuentos` crea el tipo `tipo_descuento` (`PORCENTAJE`, `MONTO_FIJO`) y la tabla `descuentos` con sus columnas, `UNIQUE (academia_id, id)`, el único
// `descuentos_academia_id_codigo_key` (`academia_id`, `codigo`) que cuenta también a los inactivos, las llaves compuestas a `academias` y a `usuarios` (`creado_por`) sin cascada, los `CHECK` (formato del código, valor por tipo,
// sin `NaN`, fechas, usos, descripción y forma de `plan_ids`), el trigger `descuentos_planes_de_la_academia` (`BEFORE INSERT OR UPDATE OF plan_ids`, por fila, `SECURITY INVOKER`, `search_path` fijo, sin `EXECUTE` para `PUBLIC`: un plan de
// otra academia o inexistente, 23503), la RLS activada y forzada con políticas de `SELECT`, `INSERT` y `UPDATE` de la forma de 001 y sin `DELETE`, y los privilegios mínimos de `aquagestion_app` (`SELECT`, `INSERT` y `UPDATE` solo de
// `descripcion`, `tipo`, `valor`, `fecha_inicio`, `fecha_fin`, `usos_maximos`, `usos_por_alumno`, `plan_ids`, `activo` y `actualizado_en`: nunca `codigo`, `academia_id` ni `creado_por`).
// Criterio 2 (crítico, HU-10, D-03, D-23): `matriculas` suma `descuento_id`, `descuento_tipo` y `descuento_valor` (nulos), la llave compuesta `(academia_id, descuento_id)` → `descuentos (academia_id, id)`, el `CHECK`
// `matriculas_descuento_completo` (las tres nulas o las tres no nulas, y el valor en los rangos del tipo) y el `UPDATE` de esas tres columnas para `aquagestion_app`; el resto de sus privilegios no cambia.
// Lecturas estrictas elegidas: (1) todo lo de catálogo se lee del catálogo y no depende de qué rol es el dueño; (2) el comportamiento se prueba como dueño y como app, y la RLS solo como app (el dueño puede ser un superusuario que no pasa por
// la RLS); (3) el trigger y los `CHECK` se prueban con filas en las que todo lo demás es válido, para que el rechazo sea de lo que se prueba; en una fila nueva el trigger corre antes que los `CHECK`, así que las formas de `plan_ids` se
// prueban con planes de la academia; (4) un `NULL` dentro de `plan_ids` lo rechaza el `CHECK` (23514) y no el trigger.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

async function etiquetasDelTipo(tipo: string): Promise<string[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT e.enumlabel AS valor FROM pg_catalog.pg_type t
       JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
       JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typname = $1 ORDER BY e.enumlabel`,
    [tipo],
  );
  return (rows as { valor: string }[]).map((fila) => fila.valor);
}

describe('criterio 1: la tabla y el tipo existen', () => {
  it('criterio 1: descuentos y las columnas descuento_* de matriculas están en public (la migración de la 015 está aplicada)', async () => {
    await exigirTablaDeDescuentos();
  });

  it('criterio 1: tipo_descuento tiene exactamente MONTO_FIJO y PORCENTAJE', async () => {
    await exigirTablaDeDescuentos();

    expect(await etiquetasDelTipo('tipo_descuento')).toEqual(['MONTO_FIJO', 'PORCENTAJE']);
  });
});

describe('criterio 1: columnas, claves, únicos y llaves foráneas', () => {
  beforeEach(exigirTablaDeDescuentos);

  it('criterio 1: descuentos tiene las columnas de la spec con su tipo y su nulabilidad, y su id nace con gen_random_uuid()', async () => {
    const columnas = await columnasDe('descuentos');
    const esperado: Record<string, { tipo: RegExp; obligatoria: boolean }> = {
      id: { tipo: /^uuid$/, obligatoria: true },
      academia_id: { tipo: /^uuid$/, obligatoria: true },
      codigo: { tipo: /^text$/, obligatoria: true },
      descripcion: { tipo: /^text$/, obligatoria: false },
      tipo: { tipo: /^tipo_descuento$/, obligatoria: true },
      valor: { tipo: /^numeric\(10,2\)$/, obligatoria: true },
      fecha_inicio: { tipo: /^date$/, obligatoria: true },
      fecha_fin: { tipo: /^date$/, obligatoria: true },
      usos_maximos: { tipo: /^integer$/, obligatoria: true },
      usos_por_alumno: { tipo: /^smallint$/, obligatoria: false },
      plan_ids: { tipo: /^uuid\[\]$/, obligatoria: false },
      activo: { tipo: /^boolean$/, obligatoria: true },
      creado_por: { tipo: /^uuid$/, obligatoria: true },
      creado_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: true },
      actualizado_en: { tipo: /^timestamp\(3\) with time zone$/, obligatoria: true },
    };

    for (const [nombre, regla] of Object.entries(esperado)) {
      const columna = columnas.get(nombre);
      expect(columna, `falta la columna ${nombre}`).toBeDefined();
      expect(columna?.tipo, `tipo de ${nombre}`).toMatch(regla.tipo);
      expect(columna?.obligatoria, `${nombre} obligatoria`).toBe(regla.obligatoria);
    }
    // Criterios 126 y 131 de la 001: el `id` nace con `gen_random_uuid()`.
    expect(columnas.get('id')?.por_defecto).toMatch(/gen_random_uuid\(\)/);
    const demas = [...columnas.values()].filter(
      (columna) => !(columna.columna in esperado) && columna.obligatoria && columna.por_defecto === null,
    );
    expect(
      demas.map((columna) => columna.columna),
      'columnas obligatorias que la spec no pide',
    ).toEqual([]);
  });

  it('criterio 1: tiene su clave primaria (id), UNIQUE (academia_id, id) y academia_id apunta a academias(id) con RESTRICT', async () => {
    const indices = await indicesDe('descuentos');
    const haciaAcademias = (await llavesForaneasDe('descuentos')).filter((llave) => llave.destino === 'academias');

    expect(indices.find((indice) => indice.primaria)?.columnas).toEqual(['id']);
    expect(
      indices.some((i) => i.unico && i.parcial === null && i.columnas.join(',') === 'academia_id,id'),
      'falta UNIQUE (academia_id, id)',
    ).toBe(true);
    expect(haciaAcademias.map((llave) => llave.columnas)).toEqual([['academia_id']]);
    expect(haciaAcademias[0]?.destinos).toEqual(['id']);
    expect(haciaAcademias[0]?.al_borrar, 'ON DELETE RESTRICT').toBe('r');
  });

  it('criterio 1: descuentos_academia_id_codigo_key es un único (no parcial) sobre (academia_id, codigo): cuenta también los inactivos', async () => {
    const indice = (await indicesDe('descuentos')).find((i) => i.nombre === 'descuentos_academia_id_codigo_key');

    expect(indice, 'falta el único descuentos_academia_id_codigo_key').toBeDefined();
    expect(indice?.unico).toBe(true);
    expect(indice?.columnas).toEqual(['academia_id', 'codigo']);
    expect(indice?.parcial, 'sin predicado: vale también para los inactivos').toBeNull();
  });

  it('criterio 1: la única llave hacia otra tabla es la compuesta a usuarios (academia_id, creado_por), sin cascada', async () => {
    expect(await llavesCompuestasDe('descuentos')).toEqual(['academia_id,creado_por->usuarios(academia_id,id)']);
    for (const llave of await llavesForaneasDe('descuentos')) {
      expect(['a', 'r'], `${llave.nombre} no borra en cascada (ON DELETE ${llave.al_borrar})`).toContain(
        llave.al_borrar,
      );
    }
  });

  it('criterio 1: la tabla tiene CHECK sobre el código, el valor, las fechas, los usos, la descripción y plan_ids', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion
         FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'public.descuentos'::regclass AND c.contype = 'c'`,
    );
    const definiciones = (rows as { definicion: string }[]).map((fila) => fila.definicion).join('\n');

    for (const columna of [
      'codigo',
      'valor',
      'fecha_inicio',
      'fecha_fin',
      'usos_maximos',
      'usos_por_alumno',
      'descripcion',
      'plan_ids',
    ]) {
      expect(definiciones, `un CHECK menciona ${columna}`).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });
});

describe('criterio 1: el trigger descuentos_planes_de_la_academia', () => {
  beforeEach(exigirTablaDeDescuentos);

  it('criterio 1: descuentos tiene el trigger, BEFORE por fila de INSERT y UPDATE, habilitado y sin DELETE', async () => {
    const trigger = (await triggersDe('descuentos')).find((t) => t.nombre === 'descuentos_planes_de_la_academia');

    expect(trigger, 'falta el trigger descuentos_planes_de_la_academia').toBeDefined();
    expect(trigger!.tipo & POR_FILA, 'por fila').toBeTruthy();
    expect(trigger!.tipo & ANTES, 'BEFORE').toBeTruthy();
    expect(trigger!.tipo & AL_INSERTAR, 'también de INSERT').toBeTruthy();
    expect(trigger!.tipo & AL_ACTUALIZAR, 'UPDATE').toBeTruthy();
    expect(trigger!.tipo & AL_BORRAR, 'no es de DELETE').toBeFalsy();
    expect(trigger!.es_restriccion, 'un trigger común, no de restricción').toBe(false);
    expect(trigger!.habilitado, 'habilitado siempre (también para el dueño)').toBe('O');
  });

  it('criterio 1: la función del trigger es SECURITY INVOKER, con search_path fijo y sin EXECUTE para PUBLIC', async () => {
    const trigger = (await triggersDe('descuentos')).find((t) => t.nombre === 'descuentos_planes_de_la_academia');

    expect(trigger, 'falta el trigger descuentos_planes_de_la_academia').toBeDefined();
    expect(trigger!.security_definer, `${trigger!.funcion} no es SECURITY DEFINER`).toBe(false);
    expect(
      (trigger!.configuracion ?? []).some((valor) => /^search_path=/.test(valor)),
      `${trigger!.funcion} fija su search_path`,
    ).toBe(true);
    expect(trigger!.ejecuta_public, `${trigger!.funcion}: REVOKE ALL … FROM PUBLIC`).toBe(false);
  });
});

describe('criterio 1: RLS activada y forzada, y políticas', () => {
  beforeEach(exigirTablaDeDescuentos);

  it('criterio 1: descuentos tiene la RLS activada y forzada', async () => {
    expect(await rlsDe('descuentos')).toEqual([{ activada: true, forzada: true }]);
  });

  it('criterio 1: tiene políticas con la forma exacta de la 001 (criterio 132): SELECT, INSERT y UPDATE, y ninguna de DELETE', async () => {
    const politicas = await politicasDe('descuentos');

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

describe('criterio 1: privilegios exactos de aquagestion_app sobre descuentos', () => {
  beforeEach(exigirTablaDeDescuentos);

  it('criterio 1: tiene SELECT e INSERT, y ni UPDATE de tabla entera, DELETE, TRUNCATE, REFERENCES ni TRIGGER', async () => {
    expect(await privilegiosDeTabla('descuentos')).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });

  it('criterio 1: la app puede cambiar exactamente descripcion, tipo, valor, fecha_inicio, fecha_fin, usos_maximos, usos_por_alumno, plan_ids, activo y actualizado_en, y no tiene REFERENCES en ninguna', async () => {
    const { columnas, actualizables, conReferences } = await privilegiosDeColumna('descuentos');

    expect(columnas).toBeGreaterThanOrEqual(15);
    expect([...actualizables].sort()).toEqual(
      [
        'activo',
        'actualizado_en',
        'descripcion',
        'fecha_fin',
        'fecha_inicio',
        'plan_ids',
        'tipo',
        'usos_maximos',
        'usos_por_alumno',
        'valor',
      ].sort(),
    );
    expect(actualizables).not.toContain('codigo');
    expect(actualizables).not.toContain('academia_id');
    expect(actualizables).not.toContain('creado_por');
    expect(conReferences).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Comportamiento, como dueño y como app
// ---------------------------------------------------------------------------------------------------------------------

const TIPO_DE_COLUMNA: Record<string, string> = {
  id: 'uuid',
  academia_id: 'uuid',
  codigo: 'text',
  descripcion: 'text',
  tipo: 'tipo_descuento',
  valor: 'numeric',
  fecha_inicio: 'date',
  fecha_fin: 'date',
  usos_maximos: 'int',
  usos_por_alumno: 'smallint',
  plan_ids: 'uuid[]',
  activo: 'boolean',
  creado_por: 'uuid',
  creado_en: 'timestamptz',
  actualizado_en: 'timestamptz',
};

type Columnas = Record<string, unknown>;

/** Un `INSERT` directo con los nombres de columna de la base; el error de PostgreSQL (con su `code`) se propaga tal cual. */
async function insertar(rol: RolPruebas, academiaId: string, columnas: Columnas): Promise<void> {
  const todas: Columnas = { academia_id: academiaId, ...columnas };
  const nombres = Object.keys(todas);
  const marcas = nombres.map((nombre, i) => `$${i + 1}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  await ejecutarComo(
    rol,
    `INSERT INTO descuentos (${nombres.join(', ')}) VALUES (${marcas.join(', ')})`,
    Object.values(todas),
    { academiaId },
  );
}

async function actualizar(rol: RolPruebas, academiaId: string, id: string, cambios: Columnas): Promise<number> {
  const nombres = Object.keys(cambios);
  const asignaciones = nombres.map((nombre, i) => `${nombre} = $${i + 3}::${TIPO_DE_COLUMNA[nombre] ?? 'text'}`);
  const resultado = await ejecutarComo(
    rol,
    `UPDATE descuentos SET ${asignaciones.join(', ')} WHERE academia_id = $1::uuid AND id = $2::uuid`,
    [academiaId, id, ...Object.values(cambios)],
    { academiaId },
  );
  return resultado.rowCount ?? 0;
}

describe.each(ROLES)('criterio 1: CHECK, únicos, trigger y llaves de descuentos, como %s', (rol) => {
  let e: EscenarioPagos;
  let planA2: PlanDePrueba;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    planA2 = await crearPlanDePrueba(e.A.id, { nombre: 'Segundo plan de A', precio: '80.00' });
  });
  beforeEach(exigirTablaDeDescuentos);

  /** Una fila válida de A: un 10 % de todo 2026, 100 usos, para todos los planes. */
  const fila = (sobre: Columnas = {}): Columnas => ({
    id: randomUUID(),
    codigo: codigoNuevo('MODELO'),
    descripcion: null,
    tipo: 'PORCENTAJE',
    valor: '10',
    fecha_inicio: '2026-01-01',
    fecha_fin: '2026-12-31',
    usos_maximos: 100,
    usos_por_alumno: null,
    plan_ids: null,
    activo: true,
    creado_por: e.adminA.id,
    creado_en: '2026-11-01T13:00:00.000Z',
    actualizado_en: '2026-11-01T13:00:00.000Z',
    ...sobre,
  });

  /** La fila se rechaza con `code` (y, si se indica, por esa restricción) y la academia no gana ninguna. */
  async function rechazada(columnas: Columnas, code: string, restriccion?: string): Promise<void> {
    const antes = (await leerDescuentos(e.A.id)).length;
    await expect(insertar(rol, e.A.id, columnas)).rejects.toMatchObject(
      restriccion ? { code, constraint: restriccion } : { code },
    );
    expect(await leerDescuentos(e.A.id)).toHaveLength(antes);
  }

  it('criterio 1: una fila válida se acepta, con el id que se da o con el que genera la base, y queda con lo escrito', async () => {
    const sinId = fila({ descripcion: 'Promoción de verano', usos_por_alumno: 2, plan_ids: [e.plan.id] });
    delete sinId['id'];

    await insertar(rol, e.A.id, sinId);

    const guardada = (await leerDescuentos(e.A.id)).find((d) => d.codigo === sinId['codigo']);
    expect(guardada).toMatchObject({
      tipo: 'PORCENTAJE',
      valor: '10.00',
      fecha_inicio: '2026-01-01',
      fecha_fin: '2026-12-31',
      usos_maximos: 100,
      usos_por_alumno: 2,
      plan_ids: [e.plan.id],
      activo: true,
    });
    expect(guardada?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each([
    ['un texto en minúsculas ("verano10")', { codigo: 'verano10' }],
    ['un texto de 3 caracteres ("VER")', { codigo: 'VER' }],
    ['un texto de 21 caracteres', { codigo: 'A'.repeat(21) }],
    ['un texto con espacio ("VERANO 10")', { codigo: 'VERANO 10' }],
    ['un texto con guion ("VERANO-10")', { codigo: 'VERANO-10' }],
    ['un texto con Ñ ("VERAÑO10")', { codigo: 'VERAÑO10' }],
    ['un porcentaje de 0', { tipo: 'PORCENTAJE', valor: '0' }],
    ['un porcentaje de 100', { tipo: 'PORCENTAJE', valor: '100' }],
    ['un porcentaje con decimales (10.50)', { tipo: 'PORCENTAJE', valor: '10.50' }],
    ['un monto fijo de 0', { tipo: 'MONTO_FIJO', valor: '0' }],
    ['un monto fijo mayor que 99999.99', { tipo: 'MONTO_FIJO', valor: '100000.00' }],
    ['un monto fijo NaN', { tipo: 'MONTO_FIJO', valor: 'NaN' }],
    ['un porcentaje NaN', { tipo: 'PORCENTAJE', valor: 'NaN' }],
    ['fecha_fin anterior a fecha_inicio', { fecha_inicio: '2026-12-01', fecha_fin: '2026-11-30' }],
    ['fecha_inicio antes del año 2000', { fecha_inicio: '1999-12-31' }],
    ['fecha_fin después del año 2100', { fecha_fin: '2101-01-01' }],
    ['usos_maximos 0', { usos_maximos: 0 }],
    ['usos_maximos 10001', { usos_maximos: 10_001 }],
    ['usos_por_alumno 0', { usos_por_alumno: 0 }],
    ['usos_por_alumno 101', { usos_por_alumno: 101 }],
    ['una descripción vacía', { descripcion: '' }],
    ['una descripción de solo espacios', { descripcion: '   ' }],
    ['una descripción de 201 caracteres', { descripcion: 'd'.repeat(201) }],
    ['plan_ids vacío', { plan_ids: [] }],
  ] as [string, Columnas][])('criterio 1: %s se rechaza con 23514', async (_nombre, sobre) => {
    await rechazada(fila(sobre), '23514');
  });

  it('criterio 1: plan_ids con un NULL, con un plan repetido, de dos dimensiones, que no empieza en 1 o con más de 50 planes se rechaza con 23514', async () => {
    await rechazada(fila({ plan_ids: [e.plan.id, null] }), '23514');
    await rechazada(fila({ plan_ids: [e.plan.id, e.plan.id] }), '23514');
    await rechazada(fila({ plan_ids: [[e.plan.id], [planA2.id]] }), '23514');
    await rechazada(fila({ plan_ids: `[0:1]={${e.plan.id},${planA2.id}}` }), '23514');
  });

  it('criterio 1: plan_ids de 50 planes se acepta y de 51 se rechaza con 23514', async () => {
    const planes: string[] = [];
    for (let i = 0; i < 51; i++) {
      planes.push((await crearPlanDePrueba(e.A.id, { nombre: `Plan de la prueba ${rol} ${i}`, precio: '50.00' })).id);
    }

    await insertar(rol, e.A.id, fila({ plan_ids: planes.slice(0, 50) }));
    await rechazada(fila({ plan_ids: planes }), '23514');
  });

  it.each([
    ['porcentaje de 1', { tipo: 'PORCENTAJE', valor: '1' }],
    ['porcentaje de 99', { tipo: 'PORCENTAJE', valor: '99' }],
    ['monto fijo de 0.01', { tipo: 'MONTO_FIJO', valor: '0.01' }],
    ['monto fijo de 99999.99', { tipo: 'MONTO_FIJO', valor: '99999.99' }],
    ['texto de 4 caracteres', { codigo: 'AB12' }],
    ['texto de 20 caracteres', { codigo: 'A1'.repeat(10) }],
    ['fecha_fin igual a fecha_inicio', { fecha_inicio: '2026-12-31', fecha_fin: '2026-12-31' }],
    ['del 1 de enero de 2000 al 31 de diciembre de 2100', { fecha_inicio: '2000-01-01', fecha_fin: '2100-12-31' }],
    ['usos_maximos 1 y usos_por_alumno 1', { usos_maximos: 1, usos_por_alumno: 1 }],
    ['usos_maximos 10000 y usos_por_alumno 100', { usos_maximos: 10_000, usos_por_alumno: 100 }],
    ['descripción de 200 caracteres', { descripcion: 'd'.repeat(200) }],
  ] as [string, Columnas][])('criterio 1 (límite válido): %s se acepta', async (_nombre, sobre) => {
    const columnas = fila(sobre);
    await insertar(rol, e.A.id, columnas);

    expect((await leerDescuentos(e.A.id)).some((d) => d.codigo === columnas['codigo'])).toBe(true);
  });

  it('criterio 1: dos filas con el mismo código en la academia, aunque una esté inactiva, responden 23505 por descuentos_academia_id_codigo_key', async () => {
    const codigo = codigoNuevo('REPETIDO');
    await insertar(rol, e.A.id, fila({ codigo, activo: false }));

    await rechazada(fila({ codigo }), '23505', 'descuentos_academia_id_codigo_key');
    await rechazada(fila({ codigo, activo: false }), '23505', 'descuentos_academia_id_codigo_key');
  });

  it('criterio 1: el mismo código en dos academias se acepta', async () => {
    const codigo = codigoNuevo('DOSACAD');
    await insertar(rol, e.A.id, fila({ codigo }));

    await insertar(rol, e.B.id, fila({ codigo, creado_por: e.adminB.id }));

    expect((await leerDescuentos(e.B.id)).some((d) => d.codigo === codigo)).toBe(true);
  });

  it('criterio 1: un plan de otra academia o inexistente en plan_ids se rechaza con 23503, al insertar y al actualizar', async () => {
    await rechazada(fila({ plan_ids: [e.planB.id] }), '23503');
    await rechazada(fila({ plan_ids: [randomUUID()] }), '23503');
    await rechazada(fila({ plan_ids: [e.plan.id, e.planB.id] }), '23503');
    const valida = fila({ plan_ids: [e.plan.id] });
    await insertar(rol, e.A.id, valida);

    await expect(actualizar(rol, e.A.id, valida['id'] as string, { plan_ids: [e.planB.id] })).rejects.toMatchObject({
      code: '23503',
    });
    await expect(actualizar(rol, e.A.id, valida['id'] as string, { plan_ids: [randomUUID()] })).rejects.toMatchObject({
      code: '23503',
    });
    expect((await leerDescuentos(e.A.id)).find((d) => d.id === valida['id'])?.plan_ids).toEqual([e.plan.id]);
    expect(await actualizar(rol, e.A.id, valida['id'] as string, { plan_ids: [e.plan.id, planA2.id] })).toBe(1);
  });

  it('criterio 1: un creado_por de otra academia se rechaza con 23503 (llave compuesta a usuarios)', async () => {
    await rechazada(fila({ creado_por: e.adminB.id }), '23503');
  });

  it('criterio 1: la edición de un código cambia lo editable, y un valor fuera de rango al actualizar se rechaza con 23514', async () => {
    const original = fila({ codigo: codigoNuevo('EDITABLE') });
    await insertar(rol, e.A.id, original);
    const id = original['id'] as string;

    expect(
      await actualizar(rol, e.A.id, id, {
        descripcion: 'Editada',
        tipo: 'MONTO_FIJO',
        valor: '25.50',
        fecha_fin: '2027-03-31',
        usos_maximos: 50,
        usos_por_alumno: 1,
        activo: false,
        actualizado_en: '2026-11-02T13:00:00.000Z',
      }),
    ).toBe(1);

    const editada = (await leerDescuentos(e.A.id)).find((d) => d.id === id);
    expect(editada).toMatchObject({
      descripcion: 'Editada',
      tipo: 'MONTO_FIJO',
      valor: '25.50',
      fecha_fin: '2027-03-31',
      usos_maximos: 50,
      usos_por_alumno: 1,
      activo: false,
    });
    await expect(actualizar(rol, e.A.id, id, { tipo: 'PORCENTAJE' })).rejects.toMatchObject({ code: '23514' });
    await expect(actualizar(rol, e.A.id, id, { usos_maximos: 0 })).rejects.toMatchObject({ code: '23514' });
    expect((await leerDescuentos(e.A.id)).find((d) => d.id === id)).toEqual(editada);
  });
});

describe('criterio 1: privilegios y RLS de descuentos como aquagestion_app', () => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeDescuentos);

  it('criterio 1: DELETE, TRUNCATE y el UPDATE de codigo, academia_id o creado_por fallan con 42501, y la fila queda como estaba', async () => {
    const codigo = await sembrarDescuento(e.A.id, e.adminA.id, { codigo: codigoNuevo('PRIVIL') });
    const antes = await leerDescuentos(e.A.id);

    await expect(
      ejecutarComo('app', 'DELETE FROM descuentos WHERE id = $1::uuid', [codigo.id], { academiaId: e.A.id }),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(ejecutarComo('app', 'TRUNCATE descuentos', [], { academiaId: e.A.id })).rejects.toMatchObject({
      code: '42501',
    });
    for (const [columna, valor, tipo] of [
      ['codigo', 'OTROTEXTO', 'text'],
      ['academia_id', e.B.id, 'uuid'],
      ['creado_por', e.secretariaA.id, 'uuid'],
    ] as const) {
      await expect(
        ejecutarComo('app', `UPDATE descuentos SET ${columna} = $2::${tipo} WHERE id = $1::uuid`, [codigo.id, valor], {
          academiaId: e.A.id,
        }),
        `UPDATE de ${columna}`,
      ).rejects.toMatchObject({ code: '42501' });
    }

    expect(await leerDescuentos(e.A.id)).toEqual(antes);
  });

  it('criterio 1: con la academia A en el contexto, ninguna fila de B se lee ni se cambia, y no se inserta una fila de B', async () => {
    const deA = await sembrarDescuento(e.A.id, e.adminA.id, { codigo: codigoNuevo('DEAAAA') });
    const deB = await sembrarDescuento(e.B.id, e.adminB.id, { codigo: codigoNuevo('DEBBBB') });
    const antesB = await leerDescuentos(e.B.id);

    const lectura = await ejecutarComo('app', 'SELECT id FROM descuentos ORDER BY codigo', [], { academiaId: e.A.id });
    const cambio = await ejecutarComo('app', 'UPDATE descuentos SET activo = false WHERE id = $1::uuid', [deB.id], {
      academiaId: e.A.id,
    });

    // La academia A se comparte en el describe (otras pruebas siembran filas suyas): se espera exactamente lo que la
    // base guarda de A, que incluye la fila de esta prueba y ninguna de B.
    const idsLeidos = (lectura.rows as { id: string }[]).map((fila) => fila.id).sort();
    const idsDeA = (await leerDescuentos(e.A.id)).map((fila) => fila.id).sort();
    expect(idsDeA).toContain(deA.id);
    expect(idsLeidos).toEqual(idsDeA);
    for (const filaDeB of await leerDescuentos(e.B.id)) expect(idsLeidos).not.toContain(filaDeB.id);
    expect(cambio.rowCount, 'el UPDATE de una fila de B no afecta ninguna fila').toBe(0);
    expect(await leerDescuentos(e.B.id)).toEqual(antesB);
    await expect(
      ejecutarComo(
        'app',
        `INSERT INTO descuentos (id, academia_id, codigo, tipo, valor, fecha_inicio, fecha_fin, usos_maximos, activo, creado_por, creado_en, actualizado_en)
         VALUES ($1::uuid, $2::uuid, 'INTRUSO10', 'PORCENTAJE', 10, DATE '2026-01-01', DATE '2026-12-31', 5, true, $3::uuid, now(), now())`,
        [randomUUID(), e.B.id, e.adminB.id],
        { academiaId: e.A.id },
      ),
    ).rejects.toMatchObject({ code: '42501' });
    // Sin contexto de academia, la app no ve ninguna fila.
    const sinContexto = await ejecutarComo('app', 'SELECT id FROM descuentos');
    expect(sinContexto.rows).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Criterio 2: el descuento aplicado en la matrícula
// ---------------------------------------------------------------------------------------------------------------------

describe('criterio 2: columnas, llave y privilegios de matriculas', () => {
  beforeEach(exigirTablaDeDescuentos);

  it('criterio 2: matriculas suma descuento_id (uuid), descuento_tipo (tipo_descuento) y descuento_valor (numeric(10,2)), las tres nulas', async () => {
    const columnas = await columnasDe('matriculas');

    expect(columnas.get('descuento_id')).toMatchObject({ tipo: 'uuid', obligatoria: false });
    expect(columnas.get('descuento_tipo')).toMatchObject({ tipo: 'tipo_descuento', obligatoria: false });
    expect(columnas.get('descuento_valor')).toMatchObject({ tipo: 'numeric(10,2)', obligatoria: false });
  });

  it('criterio 2: la llave (academia_id, descuento_id) apunta a descuentos (academia_id, id) y no borra en cascada', async () => {
    const llaves = await llavesForaneasDe('matriculas');
    const llave = llaves.find((l) => l.columnas.join(',') === 'academia_id,descuento_id');

    expect(llave, 'falta la llave compuesta a descuentos').toBeDefined();
    expect(llave?.destino).toBe('descuentos');
    expect(llave?.destinos).toEqual(['academia_id', 'id']);
    expect(['a', 'r']).toContain(llave?.al_borrar);
  });

  it('criterio 2: existe el CHECK matriculas_descuento_completo y menciona las tres columnas', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.pg_get_constraintdef(c.oid) AS definicion FROM pg_catalog.pg_constraint c
        WHERE c.conrelid = 'public.matriculas'::regclass AND c.conname = 'matriculas_descuento_completo'`,
    );

    expect(rows, 'falta el CHECK matriculas_descuento_completo').toHaveLength(1);
    const definicion = (rows[0] as { definicion: string }).definicion;
    for (const columna of ['descuento_id', 'descuento_tipo', 'descuento_valor']) {
      expect(definicion).toMatch(new RegExp(`\\b${columna}\\b`));
    }
  });

  it('criterio 2: la app puede actualizar las tres columnas nuevas y sigue sin poder cambiar el precio, los montos calculados ni la academia', async () => {
    const { actualizables } = await privilegiosDeColumna('matriculas');

    for (const columna of ['descuento_id', 'descuento_tipo', 'descuento_valor'])
      expect(actualizables).toContain(columna);
    for (const columna of ['academia_id', 'precio_plan', 'monto_calculado', 'clases_totales', 'alumno_id', 'plan_id']) {
      expect(actualizables, `${columna} sigue sin UPDATE`).not.toContain(columna);
    }
  });
});

describe.each(ROLES)('criterio 2: el descuento aplicado de una matrícula, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
  });
  beforeEach(exigirTablaDeDescuentos);

  async function matriculaNueva(): Promise<string> {
    const cliente = await sembrarSolicitud(e.A.id, { planId: e.plan.id, claseIds: [e.lunes.id] });
    return cliente.matriculaId;
  }

  async function aplicar(
    matriculaId: string,
    descuentoId: string | null,
    tipo: string | null,
    valor: string | null,
  ): Promise<void> {
    await ejecutarComo(
      rol,
      `UPDATE matriculas SET descuento_id = $2::uuid, descuento_tipo = $3::tipo_descuento, descuento_valor = $4::numeric
        WHERE academia_id = $1::uuid AND id = $5::uuid`,
      [e.A.id, descuentoId, tipo, valor, matriculaId],
      { academiaId: e.A.id },
    );
  }

  it('criterio 2: las matrículas existentes quedan sin descuento (las tres columnas nulas) y su total no cambia', async () => {
    const id = await matriculaNueva();

    expect(await leerMatriculaConDescuento(e.A.id, id)).toMatchObject({
      descuento_id: null,
      descuento_tipo: null,
      descuento_valor: null,
      monto_calculado: '120.00',
    });
  });

  it('criterio 2: se aplica un descuento de la misma academia, se reemplaza y se quita, con las tres columnas a la vez', async () => {
    const id = await matriculaNueva();
    const porcentaje = await sembrarDescuento(e.A.id, e.adminA.id, { tipo: 'PORCENTAJE', valor: '99' });
    const fijo = await sembrarDescuento(e.A.id, e.adminA.id, { tipo: 'MONTO_FIJO', valor: '0.01' });

    await aplicar(id, porcentaje.id, 'PORCENTAJE', '99');
    expect(await leerMatriculaConDescuento(e.A.id, id)).toMatchObject({
      descuento_id: porcentaje.id,
      descuento_tipo: 'PORCENTAJE',
      descuento_valor: '99.00',
    });
    await aplicar(id, fijo.id, 'MONTO_FIJO', '99999.99');
    expect(await leerMatriculaConDescuento(e.A.id, id)).toMatchObject({
      descuento_id: fijo.id,
      descuento_tipo: 'MONTO_FIJO',
      descuento_valor: '99999.99',
    });
    await aplicar(id, null, null, null);
    expect(await leerMatriculaConDescuento(e.A.id, id)).toMatchObject({
      descuento_id: null,
      descuento_tipo: null,
      descuento_valor: null,
    });
  });

  it('criterio 2: un descuento de otra academia o inexistente se rechaza con 23503', async () => {
    const id = await matriculaNueva();
    const deB = await sembrarDescuento(e.B.id, e.adminB.id, {});

    await expect(aplicar(id, deB.id, 'PORCENTAJE', '10')).rejects.toMatchObject({ code: '23503' });
    await expect(aplicar(id, randomUUID(), 'PORCENTAJE', '10')).rejects.toMatchObject({ code: '23503' });
    expect((await leerMatriculaConDescuento(e.A.id, id)).descuento_id).toBeNull();
  });

  it.each([
    ['el id sin tipo ni valor', (id: string) => [id, null, null]],
    ['el tipo y el valor sin id', () => [null, 'PORCENTAJE', '10']],
    ['el id y el tipo sin valor', (id: string) => [id, 'PORCENTAJE', null]],
    ['un porcentaje de 100', (id: string) => [id, 'PORCENTAJE', '100']],
    ['un porcentaje de 0', (id: string) => [id, 'PORCENTAJE', '0']],
    ['un porcentaje de 10.50', (id: string) => [id, 'PORCENTAJE', '10.50']],
    ['un monto fijo de 0', (id: string) => [id, 'MONTO_FIJO', '0']],
    ['un monto fijo NaN', (id: string) => [id, 'MONTO_FIJO', 'NaN']],
    ['un monto fijo de 100000', (id: string) => [id, 'MONTO_FIJO', '100000.00']],
  ] as [string, (descuentoId: string) => (string | null)[]][])(
    'criterio 2: %s se rechaza con 23514 y la matrícula queda sin descuento',
    async (_nombre, valores) => {
      const id = await matriculaNueva();
      const codigo = await sembrarDescuento(e.A.id, e.adminA.id, {});
      const [descuentoId, tipo, valor] = valores(codigo.id);

      await expect(aplicar(id, descuentoId ?? null, tipo ?? null, valor ?? null)).rejects.toMatchObject({
        code: '23514',
      });
      expect(await leerMatriculaConDescuento(e.A.id, id)).toMatchObject({
        descuento_id: null,
        descuento_tipo: null,
        descuento_valor: null,
      });
    },
  );
});
