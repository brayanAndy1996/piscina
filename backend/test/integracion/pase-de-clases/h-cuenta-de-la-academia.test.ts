import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aSql, sql } from '../../../src/infraestructura/prisma/sql-seguro';
import type { TransaccionAcademia } from '../../../src/infraestructura/prisma';
import { leerClasesDelMes } from '../../../src/modulos/recuperables/lectura-extras';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { AHORA, type Escenario045 } from '../clases-extra/utilidades';
import { prepararEscenarioDe045b } from './utilidades';

// Spec 045b, criterio 31 (prueba no protegida; F5 del ataque): la cuenta de clases por programar de toda la academia después de un cierre de día completo con todas sus clases recuperadas. PostgreSQL cruzaba cada
// recuperación con todas las matrículas y evaluaba «es del alumno» millones de veces antes de mirar la clase: con 600 alumnos, de 5 a 10 s por pedido y la API sin conexiones con 12 a la vez. No mide el tiempo, que
// depende de la máquina: mira en el plan ejecutado (`EXPLAIN ANALYZE`) cuántas filas produce el mayor de sus cruces y cuántas veces lee cada tabla.

/** Como la academia del ataque: 36 clases por día (3 niveles por 12 horas), de lunes a sábado, y unos 600 alumnos. */
const NIVELES = ['BASICO', 'INTERMEDIO', 'AVANZADO'];
const CLASES_DEL_LUNES = 36;
const ALUMNOS_POR_CLASE = 16;
const ALUMNOS = CLASES_DEL_LUNES * ALUMNOS_POR_CLASE;

interface Nodo {
  'Node Type': string;
  'Relation Name'?: string;
  'Actual Loops': number;
  'Actual Rows': number;
  Plans?: Nodo[];
}

const nodosDe = (nodo: Nodo): Nodo[] => [nodo, ...(nodo.Plans ?? []).flatMap(nodosDe)];

/** Las filas que produce un nodo que cruza dos conjuntos (`Nested Loop`, `Hash Join` o `Merge Join`), en todas sus vueltas. */
const filasDelCruce = (nodo: Nodo): number =>
  /Join|Nested Loop/.test(nodo['Node Type']) ? nodo['Actual Loops'] * nodo['Actual Rows'] : 0;

describe('la cuenta de toda la academia con un cierre recuperado (criterio 31)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;
  let filas: Awaited<ReturnType<typeof leerClasesDelMes>>;
  let nodos: Nodo[];

  const A = () => esc.e.A.id;
  const enA = (texto: string, valores: unknown[] = []) =>
    ejecutarComo('propietario', texto, [A(), ...valores], { academiaId: A() });

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDe045b(ctx);

    for (const nivel of NIVELES) {
      const entrenador = await crearEntrenadorDePrueba(A());
      // Las horas que ya tienen una clase del escenario se saltan (un nivel no repite día y hora).
      await enA(
        `INSERT INTO clases (id, academia_id, nivel, dia_semana, hora_inicio, hora_fin, entrenador_id, activo, creado_en, actualizado_en)
         SELECT gen_random_uuid(), $1::uuid, $2::nivel_natacion, d, make_time(h, 0, 0), make_time(h + 1, 0, 0), $3::uuid, true, now(), now()
           FROM generate_series(1, 6) AS d, generate_series(8, 19) AS h
         ON CONFLICT DO NOTHING`,
        [nivel, entrenador.id],
      );
    }
    const clases = (
      await enA(
        `SELECT id::text AS id, nivel::text AS nivel, to_char(hora_inicio, 'HH24:MI') AS hora FROM clases
          WHERE academia_id = $1::uuid AND activo AND dia_semana = 1 ORDER BY hora_inicio, nivel`,
      )
    ).rows as { id: string; nivel: string; hora: string }[];
    expect(clases).toHaveLength(CLASES_DEL_LUNES);
    // Los alumnos de cada clase de los lunes; además vienen los miércoles y los viernes a la misma hora.
    await enA(
      `WITH a AS (
         INSERT INTO alumnos (id, academia_id, dni, nombres, apellidos, fecha_nacimiento, telefono, nivel, estado, creado_en, actualizado_en)
         SELECT gen_random_uuid(), $1::uuid, (50000000 + g)::text, 'Alumno', lpad(g::text, 4, '0'), '2000-01-01'::date, '987654321',
                ($2::text[])[1 + g % $4::int]::nivel_natacion, 'ALUMNO_ACTIVO'::estado_alumno, now(), now()
           FROM generate_series(1, $5::int) AS g
         RETURNING id
       ), c AS (
         INSERT INTO cobros (id, academia_id, alumno_id, plan_id, anio, mes, meses, precio_plan, monto_calculado, creado_en, actualizado_en)
         SELECT gen_random_uuid(), $1::uuid, a.id, $3::uuid, 2027, 3, 1, 120, 120, now(), now() FROM a
         RETURNING id, alumno_id
       )
       INSERT INTO matriculas (id, academia_id, alumno_id, plan_id, cobro_id, anio, mes, fecha_inicio, fecha_fin, clases_totales, clases_usadas, estado, reserva_vence_en,
                               creado_en, actualizado_en)
       SELECT gen_random_uuid(), $1::uuid, c.alumno_id, $3::uuid, c.id, 2027, 3, '2027-03-01'::date, '2027-03-31'::date, 12, 0, 'VIGENTE'::estado_matricula, NULL,
              '2027-02-25T15:00:00Z'::timestamptz, now()
         FROM c`,
      [clases.map((c) => c.nivel), esc.e.plan.id, CLASES_DEL_LUNES, ALUMNOS],
    );
    await enA(
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       SELECT $1::uuid, m.id, d.dia, ($2::text[])[1 + a.apellidos::int % $4::int]::time(0), ($3::text[])[1 + a.apellidos::int % $4::int]::nivel_natacion
         FROM matriculas m
         JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id AND a.dni LIKE '500%'
        CROSS JOIN (VALUES (1), (3), (5)) AS d(dia)
        WHERE m.academia_id = $1::uuid`,
      [clases.map((c) => c.hora), clases.map((c) => c.nivel), CLASES_DEL_LUNES],
    );
    // El lunes 29/03 se cierra y cada una de las 36 clases se recupera el martes 30.
    const cierre = await sembrarCierre(esc, {
      fecha: '2027-03-29',
      todoElDia: true,
      registradoEn: new Date('2027-03-10T15:00:00Z'),
      claveIdempotencia: randomUUID(),
    });
    for (const clase of clases) {
      await sembrarRecuperacion(esc, {
        cierreId: cierre.id,
        claseId: clase.id,
        fecha: '2027-03-30',
        horaInicio: '12:00',
        asignadaEn: new Date('2027-03-10T16:00:00Z'),
      });
    }
    await ejecutarComo('propietario', 'ANALYZE');

    // El SQL real de la lectura de toda la academia, ejecutado y explicado con el rol de la API.
    let consulta: { text: string; values: unknown[] } | undefined;
    const tx = {
      academiaId: A(),
      cliente: {
        $queryRaw: async (partes: TemplateStringsArray, ...valores: Parameters<typeof sql>[1][]) => {
          consulta = aSql(sql(partes, ...valores));
          const { rows } = await ejecutarComo('app', consulta!.text, consulta!.values, { academiaId: A() });
          return rows as unknown[];
        },
      },
    } as unknown as TransaccionAcademia;
    filas = await leerClasesDelMes(tx, {
      mes: { anio: 2027, mes: 3 },
      ahora: AHORA,
      hoy: '2027-03-22',
      alumnoId: null,
    });
    const { rows } = await ejecutarComo('app', `EXPLAIN (ANALYZE, FORMAT JSON) ${consulta!.text}`, consulta!.values, {
      academiaId: A(),
    });
    nodos = nodosDe((rows[0] as { 'QUERY PLAN': [{ Plan: Nodo }] })['QUERY PLAN'][0].Plan);
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('cuenta la recuperación de cada alumno en su clase: dos miércoles, el viernes 26, el martes recuperado y, si su hora aún no pasó, el lunes 22', () => {
    const cuantos = new Map<number, number>();
    for (const fila of filas) cuantos.set(fila.enSuHorario, (cuantos.get(fila.enSuHorario) ?? 0) + 1);

    // El lunes 22 a las 10:00 ya terminaron las clases de las 08:00 y las 09:00 (la que acaba a las 10:00 no cuenta): 6 de las 36.
    expect(Object.fromEntries(cuantos)).toEqual({ 4: 6 * ALUMNOS_POR_CLASE, 5: 30 * ALUMNOS_POR_CLASE });
  });

  it('ningún cruce produce más que unas pocas filas por alumno: no forma cada recuperación con cada matrícula (la versión anterior, 36 por fila de horario)', () => {
    const mayor = Math.max(...nodos.map(filasDelCruce));

    // Hoy, unas 4 por alumno (los días que le quedan por venir); con el cruce, 108 por alumno.
    expect(mayor).toBeLessThan(ALUMNOS * 20);
  });

  it('lee las matrículas y sus horarios una sola vez: no calcula la vista horarios_con_clase de toda la academia', () => {
    const lecturas = (tabla: string) => nodos.filter((nodo) => nodo['Relation Name'] === tabla).length;

    expect([lecturas('matriculas'), lecturas('matricula_horarios')]).toEqual([1, 1]);
  });
});
