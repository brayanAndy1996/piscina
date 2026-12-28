import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aSql, sql } from '../../../src/infraestructura/prisma/sql-seguro';
import type { TransaccionAcademia } from '../../../src/infraestructura/prisma';
import { type FiltrosDeLectura, leerPagina, leerRegistro } from '../../../src/modulos/consulta-auditoria/lectura';
import { conClienteComo, ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { crearEscenario, type Escenario } from '../../utilidades/usuarios';

// Spec 036, criterio 20 (prueba no protegida): el plan de cada consulta de la lista usa un índice de `auditoria` y nunca recorre la tabla entera. Con una sola academia
// (su id no sirve para descartar filas), sin estadísticas, con ellas y también cuando el planificador no conoce los valores (plan genérico). No mide tiempos, que dependen de la
// máquina: se miden aparte y se anotan en `plan.md`.

const FILAS = 120_000;

interface Nodo {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Index Cond'?: string;
  'Recheck Cond'?: string;
  Plans?: Nodo[];
}
const nodosDe = (nodo: Nodo): Nodo[] => [nodo, ...(nodo.Plans ?? []).flatMap(nodosDe)];

interface Consulta {
  text: string;
  values: unknown[];
}

let e: Escenario;
let actorId = '';
const entidades = Array.from({ length: 40 }, () => randomUUID());

/** El SQL real que arma la lectura, sin ejecutarlo. */
async function consultaDe(leer: (tx: TransaccionAcademia) => Promise<unknown>): Promise<Consulta> {
  let consulta: Consulta | undefined;
  const tx = {
    academiaId: e.A.id,
    cliente: {
      $queryRaw: (partes: TemplateStringsArray, ...valores: Parameters<typeof sql>[1][]) => {
        consulta = aSql(sql(partes, ...valores));
        return Promise.resolve([]);
      },
    },
  } as unknown as TransaccionAcademia;
  await leer(tx);
  return consulta!;
}

/** El plan con el rol de la API: con los valores, o el genérico (sin conocerlos). */
async function planDe(consulta: Consulta, generico: boolean): Promise<Nodo[]> {
  const opciones = generico ? '(GENERIC_PLAN, FORMAT JSON)' : '(FORMAT JSON)';
  const texto = `EXPLAIN ${opciones} ${consulta.text}`;
  const { rows } = generico
    ? await ejecutarComo('app', texto, [], { academiaId: e.A.id })
    : await ejecutarComo('app', texto, consulta.values, { academiaId: e.A.id });
  return nodosDe((rows[0] as { 'QUERY PLAN': [{ Plan: Nodo }] })['QUERY PLAN'][0].Plan);
}

const ANIO = {
  inicio: new Date('2026-04-02T05:00:00.000Z'),
  finExclusivo: new Date('2027-04-02T05:00:00.000Z'),
};

beforeAll(async () => {
  await limpiarBase();
  e = await crearEscenario();
  actorId = e.adminA.id;
  await conClienteComo('propietario', (cliente) =>
    cliente.query('ALTER TABLE auditoria SET (autovacuum_enabled = false)'),
  );
  await ejecutarComo(
    'propietario',
    `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, actor_id, accion, entidad, entidad_id)
     SELECT gen_random_uuid(), $1::uuid, TIMESTAMPTZ '2027-03-08 10:00-05' - (g * interval '7 minutes'),
            CASE WHEN g % 20 = 0 THEN 'PUBLICO' ELSE 'USUARIO' END::tipo_actor,
            CASE WHEN g % 20 = 0 THEN NULL WHEN g % 3 = 0 THEN $2::uuid ELSE $3::uuid END,
            (ARRAY['CAJA_ABIERTA', 'PAGO_REGISTRADO', 'MATRICULA_HORARIO_CAMBIADO', 'USUARIO_CREADO', 'OPERACION_VIEJA'])[1 + g % 5],
            'matricula', ($4::text[])[1 + g % 40]
       FROM generate_series(1, $5::int) AS g`,
    [e.A.id, actorId, e.secretariaA.id, entidades, FILAS],
    { academiaId: e.A.id },
  );
});
afterAll(async () => {
  await conClienteComo('propietario', (cliente) => cliente.query('ALTER TABLE auditoria RESET (autovacuum_enabled)'));
});

const objetos = entidades.slice(0, 30).map((id) => ({ entidad: 'matricula', id }));
const POSICION = { fechaHora: new Date('2026-12-01T00:00:00.000Z'), id: randomUUID() };

const POR_FECHA = 'auditoria_academia_id_fecha_hora_id_idx';
const POR_QUIEN = 'auditoria_academia_id_actor_id_fecha_hora_id_idx';
const POR_ACCION = 'auditoria_academia_id_accion_fecha_hora_id_idx';
const POR_ENTIDAD = 'auditoria_academia_id_entidad_entidad_id_fecha_hora_id_idx';

const CASOS: [string, () => Partial<FiltrosDeLectura>, string][] = [
  ['sin filtros', () => ({}), POR_FECHA],
  ['una página lejana', () => ({ despuesDe: POSICION }), POR_FECHA],
  ['por persona', () => ({ quien: actorId }), POR_QUIEN],
  ['por la web', () => ({ quien: 'WEB' }), POR_FECHA],
  ['por tipo', () => ({ tipo: 'CAJA' }), POR_ACCION],
  ['«Otras»', () => ({ tipo: 'OTRAS' }), POR_FECHA],
  ['por alumno', () => ({ objetos }), POR_ENTIDAD],
  [
    'por alumno, persona y tipo, en una página lejana',
    () => ({ objetos, quien: actorId, tipo: 'CAJA', despuesDe: POSICION }),
    POR_ENTIDAD,
  ],
  ['por persona y tipo', () => ({ quien: actorId, tipo: 'CAJA' }), POR_QUIEN],
  ['por tipo y la web', () => ({ quien: 'WEB', tipo: 'PAGOS' }), POR_ACCION],
  ['sin resultados', () => ({ quien: randomUUID(), tipo: 'CONFIGURACION' }), POR_QUIEN],
];

type Modo = 'sin estadísticas' | 'plan genérico' | 'con estadísticas';

describe.each<Modo>(['sin estadísticas', 'plan genérico', 'con estadísticas'])(
  'criterio 20: el plan de la lista, %s',
  (modo) => {
    beforeAll(async () => {
      if (modo === 'con estadísticas')
        await conClienteComo('propietario', (cliente) => cliente.query('ANALYZE auditoria'));
    });

    it.each(CASOS)('%s: entra por un índice y no recorre la tabla', async (_caso, filtros, indice) => {
      const consulta = await consultaDe((tx) => leerPagina(tx, { ...ANIO, ...filtros() }));
      const nodos = await planDe(consulta, modo === 'plan genérico');
      const deAuditoria = nodos.filter((nodo) => nodo['Relation Name'] === 'auditoria');
      expect(deAuditoria.length).toBeGreaterThan(0);
      expect(deAuditoria.map((nodo) => nodo['Node Type'])).not.toContain('Seq Scan');
      // Sin estadísticas y con los valores (como corre la API, con sentencias sin nombre), cada tramo entra por el índice de su filtro. Los tramos de un alumno,
      // en todos los casos: son cientos y con otro índice cada uno recorrería el año entero.
      if (modo === 'sin estadísticas' || indice === POR_ENTIDAD) {
        expect(nodos.map((nodo) => nodo['Index Name'])).toContain(indice);
      }
    });

    it('el detalle entra por el id', async () => {
      const nodos = await planDe(await consultaDe((tx) => leerRegistro(tx, randomUUID())), modo === 'plan genérico');
      expect(nodos.map((nodo) => nodo['Node Type'])).not.toContain('Seq Scan');
    });
  },
);
