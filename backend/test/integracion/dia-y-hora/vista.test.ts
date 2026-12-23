// spec: 038-cupo-por-hora (pruebas protegidas)
import { beforeAll, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import { conTransaccionRevertida, ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ponerHorario, vistaDe } from '../../utilidades/dia-y-hora';
import { exigirTablasDeInscripcion, sembrarSolicitud } from '../../utilidades/inscripciones';
import { crearClaseDePrueba, crearEntrenadorDePrueba, crearPlanDePrueba } from '../../utilidades/planes-clases';
import {
  type ClaseParaLaRegla,
  cargarReglaDeVigencia,
  type MesDePrueba,
  ponerVigencia,
  type ReglaDeVigencia,
} from '../../utilidades/vigencia-clases';

// Criterio 2 (crítico, P4, D-23, D-40): `horarios_con_clase` (con `security_invoker = true`) devuelve una fila por cada fila del horario, con `clase_id` y `entrenador_id` de la clase activa del mismo nivel, día y
// hora vigente en el mes de la matrícula, o nulos. La tabla de casos es la de `claseVigenteEnMes` (031a, criterio 2): la vista y la función pura dan lo mismo. Un horario de A nunca se une a una clase de B.
// Lecturas elegidas: (1) «el mes» es el de la matrícula (anio y mes), no «hoy»; (2) las columnas se comprueban como mínimo las que usa la especificación y el plan.

type Caso = [nombre: string, clase: ClaseParaLaRegla, mes: MesDePrueba, vigente: boolean];

const m = (anio: number, mes: number): MesDePrueba => ({ anio, mes });
const clase = (vigenciaInicio: string | null, vigenciaFin: string | null, activo = true): ClaseParaLaRegla => ({
  activo,
  vigenciaInicio,
  vigenciaFin,
});

const CASOS: Caso[] = [
  ['sin vigencia, en 2020-01', clase(null, null), m(2020, 1), true],
  ['sin vigencia, en 2026-12', clase(null, null), m(2026, 12), true],
  ['sin vigencia, en 2030-05', clase(null, null), m(2030, 5), true],
  ['solo inicio 2027-01: el mes anterior (2026-12)', clase('2027-01-01', null), m(2026, 12), false],
  ['solo inicio 2027-01: el mismo mes', clase('2027-01-01', null), m(2027, 1), true],
  ['solo inicio 2027-01: un mes después', clase('2027-01-01', null), m(2027, 2), true],
  ['solo inicio 2027-01: dos años después', clase('2027-01-01', null), m(2029, 1), true],
  ['solo fin 2026-12: un mes antes', clase(null, '2026-12-31'), m(2026, 11), true],
  ['solo fin 2026-12: el mismo mes', clase(null, '2026-12-31'), m(2026, 12), true],
  ['solo fin 2026-12: el mes siguiente (cambio de año)', clase(null, '2026-12-31'), m(2027, 1), false],
  ['solo fin 2026-12: mucho después', clase(null, '2026-12-31'), m(2028, 6), false],
  ['inicio y fin en el mismo mes (2027-02): el mes anterior', clase('2027-02-01', '2027-02-28'), m(2027, 1), false],
  ['inicio y fin en el mismo mes (2027-02): ese mes', clase('2027-02-01', '2027-02-28'), m(2027, 2), true],
  ['inicio y fin en el mismo mes (2027-02): el mes siguiente', clase('2027-02-01', '2027-02-28'), m(2027, 3), false],
  ['de 2027-01 a 2027-03: justo antes del inicio', clase('2027-01-01', '2027-03-31'), m(2026, 12), false],
  ['de 2027-01 a 2027-03: el primer mes', clase('2027-01-01', '2027-03-31'), m(2027, 1), true],
  ['de 2027-01 a 2027-03: un mes del medio', clase('2027-01-01', '2027-03-31'), m(2027, 2), true],
  ['de 2027-01 a 2027-03: el último mes', clase('2027-01-01', '2027-03-31'), m(2027, 3), true],
  ['de 2027-01 a 2027-03: justo después del fin', clase('2027-01-01', '2027-03-31'), m(2027, 4), false],
  ['de 2026-12 a 2027-01 (cambio de año): diciembre', clase('2026-12-01', '2027-01-31'), m(2026, 12), true],
  ['de 2026-12 a 2027-01 (cambio de año): enero', clase('2026-12-01', '2027-01-31'), m(2027, 1), true],
  ['de 2026-12 a 2027-01 (cambio de año): febrero', clase('2026-12-01', '2027-01-31'), m(2027, 2), false],
  ['de 2026-12 a 2027-01 (cambio de año): noviembre', clase('2026-12-01', '2027-01-31'), m(2026, 11), false],
  ['un fin del 29 de febrero de un año bisiesto: febrero de 2028', clase(null, '2028-02-29'), m(2028, 2), true],
  ['un fin del 29 de febrero de un año bisiesto: marzo de 2028', clase(null, '2028-02-29'), m(2028, 3), false],
  ['inactiva sin vigencia', clase(null, null, false), m(2026, 12), false],
  ['inactiva con la vigencia que cubre el mes', clase('2026-12-01', '2026-12-31', false), m(2026, 12), false],
  ['inactiva con inicio que cubre el mes', clase('2027-01-01', null, false), m(2027, 3), false],
];

/** El bloque propio de cada caso (día de lunes a sábado y hora desde las 06:00): así ninguna clase de un caso se une al horario de otro. */
const bloqueDe = (indice: number) => ({
  dia: 1 + (indice % 6),
  hora: `${String(6 + Math.floor(indice / 6)).padStart(2, '0')}:00`,
});

describe('horarios_con_clase: la clase unida según el mes de la matrícula (criterio 2)', () => {
  let regla: ReglaDeVigencia;
  let A: AcademiaDePrueba;
  let entrenadorId: string;
  const claseDe: string[] = [];
  const matriculaDe = new Map<string, string>();
  const claveDeMes = (mes: MesDePrueba) => `${mes.anio}-${mes.mes}`;

  beforeAll(async () => {
    await exigirTablasDeInscripcion();
    await limpiarBase();
    regla = await cargarReglaDeVigencia();
    A = await crearAcademiaDePrueba();
    entrenadorId = (await crearEntrenadorDePrueba(A.id)).id;
    const plan = await crearPlanDePrueba(A.id);
    for (const [indice, [, c, mes]] of CASOS.entries()) {
      const { dia, hora } = bloqueDe(indice);
      const creada = await crearClaseDePrueba(A.id, entrenadorId, {
        dia_semana: dia,
        hora_inicio: hora,
        activo: c.activo,
      });
      await ponerVigencia(A.id, creada.id, { inicio: c.vigenciaInicio, fin: c.vigenciaFin });
      claseDe.push(creada.id);
      if (!matriculaDe.has(claveDeMes(mes))) {
        const cliente = await sembrarSolicitud(A.id, { planId: plan.id, claseIds: [], mes, reservaVenceEn: null });
        matriculaDe.set(claveDeMes(mes), cliente.matriculaId);
      }
    }
    for (const [clave, matriculaId] of matriculaDe) {
      const filas = CASOS.flatMap(([, , mes], indice) => (claveDeMes(mes) === clave ? [bloqueDe(indice)] : []));
      await ponerHorario(A.id, matriculaId, filas);
    }
  });

  const filaDelCaso = async (indice: number) => {
    const [, , mes] = CASOS[indice] as Caso;
    const { dia, hora } = bloqueDe(indice);
    const filas = await vistaDe(A.id, matriculaDe.get(claveDeMes(mes)) as string);
    const encontradas = filas.filter((fila) => fila.dia === dia && fila.hora === hora);
    expect(encontradas, 'una fila de la vista por cada fila del horario').toHaveLength(1);
    return encontradas[0] as (typeof encontradas)[number];
  };

  it.each(CASOS.map((caso, indice) => [indice, ...caso] as const))(
    'criterio 2, caso %i: %s',
    async (indice, _nombre, c, mes, vigente) => {
      expect(regla.claseVigenteEnMes(c, mes), 'la función pura').toBe(vigente);

      const fila = await filaDelCaso(indice);

      expect([fila.clase_id, fila.entrenador_id], 'la vista').toEqual(
        vigente ? [claseDe[indice], entrenadorId] : [null, null],
      );
    },
  );
});

describe('horarios_con_clase: la vista (criterio 2)', () => {
  interface Datos {
    academia: AcademiaDePrueba;
    entrenadorId: string;
    matriculaId: string;
    planId: string;
  }
  let A: Datos;
  let B: Datos;

  async function sembrar(): Promise<Datos> {
    const academia = await crearAcademiaDePrueba();
    const entrenador = await crearEntrenadorDePrueba(academia.id);
    const plan = await crearPlanDePrueba(academia.id);
    const cliente = await sembrarSolicitud(academia.id, { planId: plan.id, claseIds: [] });
    await ponerHorario(academia.id, cliente.matriculaId, [{ dia: 1, hora: '07:00' }]);
    return { academia, entrenadorId: entrenador.id, matriculaId: cliente.matriculaId, planId: plan.id };
  }

  const claseEn = (d: Datos, columnas: { nivel?: string; dia?: number; hora?: string } = {}) =>
    crearClaseDePrueba(d.academia.id, d.entrenadorId, {
      nivel: columnas.nivel ?? 'BASICO',
      dia_semana: columnas.dia ?? 1,
      hora_inicio: columnas.hora ?? '07:00',
    });

  beforeAll(exigirTablasDeInscripcion);
  const preparar = async () => {
    await limpiarBase();
    A = await sembrar();
    B = await sembrar();
  };

  it('criterio 2: es una vista con security_invoker y trae la hora de fin (una hora después), el nivel y los ids de clase y entrenador', async () => {
    await preparar();
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT c.relkind::text AS tipo, c.reloptions AS opciones,
              ARRAY(SELECT a.attname::text FROM pg_catalog.pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0) AS columnas
         FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'horarios_con_clase'`,
    );
    const vista = rows[0] as { tipo: string; opciones: string[] | null; columnas: string[] } | undefined;

    expect(vista?.tipo).toBe('v');
    expect(
      (vista?.opciones ?? []).some((o) => /^security_invoker=(true|on|1)$/.test(o)),
      'security_invoker',
    ).toBe(true);
    expect(vista?.columnas).toEqual(
      expect.arrayContaining([
        'academia_id',
        'matricula_id',
        'dia_semana',
        'hora_inicio',
        'hora_fin',
        'nivel',
        'agregada_en',
        'clase_id',
        'entrenador_id',
      ]),
    );
    expect(await vistaDe(A.academia.id, A.matriculaId)).toEqual([
      {
        matricula_id: A.matriculaId,
        dia: 1,
        hora: '07:00',
        hora_fin: '08:00',
        nivel: 'BASICO',
        clase_id: null,
        entrenador_id: null,
      },
    ]);
  });

  it('criterio 2: devuelve una fila por cada fila del horario, con clase y sin ella, también de 20:00 a 21:00', async () => {
    await preparar();
    const lunes = await claseEn(A);
    await ponerHorario(A.academia.id, A.matriculaId, [
      { dia: 1, hora: '07:00' },
      { dia: 6, hora: '20:00' },
    ]);

    const filas = await vistaDe(A.academia.id, A.matriculaId);

    expect(filas.map((f) => [f.dia, f.hora, f.hora_fin, f.clase_id])).toEqual([
      [1, '07:00', '08:00', lunes.id],
      [6, '20:00', '21:00', null],
    ]);
  });

  it.each([
    ['otro nivel', { nivel: 'INTERMEDIO' }],
    ['otro día', { dia: 2 }],
    ['otra hora', { hora: '08:00' }],
  ])('criterio 2: una clase de %s no se une', async (_nombre, columnas) => {
    await preparar();
    await claseEn(A, columnas);

    expect((await vistaDe(A.academia.id, A.matriculaId))[0]?.clase_id).toBeNull();
  });

  it('criterio 2: con la misma clase en A y en B, cada horario se une a la de su academia; con la clase solo en B, el de A queda sin clase, también leído por el dueño', async () => {
    await preparar();
    const deB = await claseEn(B);

    expect((await vistaDe(A.academia.id, A.matriculaId))[0]?.clase_id).toBeNull();
    expect((await vistaDe(B.academia.id, B.matriculaId))[0]?.clase_id).toBe(deB.id);

    // Sin contexto y filtrando a mano: si el dueño está exento de la RLS ve las dos academias y ninguna fila cruza.
    const sinContexto = await ejecutarComo(
      'propietario',
      `SELECT v.academia_id, v.clase_id FROM horarios_con_clase v
        WHERE v.clase_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM clases c WHERE c.id = v.clase_id AND c.academia_id = v.academia_id)`,
    );
    expect(sinContexto.rows).toEqual([]);

    const deA = await claseEn(A);
    expect((await vistaDe(A.academia.id, A.matriculaId))[0]?.clase_id).toBe(deA.id);
    expect((await vistaDe(B.academia.id, B.matriculaId))[0]?.clase_id).toBe(deB.id);
  });

  it('criterio 2: como app, la RLS de las tablas vale a través de la vista: en el contexto de A solo salen filas de A; sin contexto o como plataforma, ninguna', async () => {
    await preparar();
    await claseEn(A);
    await claseEn(B);
    const leer = async (contexto: { academiaId?: string; plataforma?: boolean }) =>
      conTransaccionRevertida('app', contexto, async (cliente) => {
        const { rows } = await cliente.query('SELECT academia_id FROM horarios_con_clase');
        return (rows as { academia_id: string }[]).map((fila) => fila.academia_id);
      });

    expect(await leer({ academiaId: A.academia.id })).toEqual([A.academia.id]);
    expect(await leer({ academiaId: B.academia.id })).toEqual([B.academia.id]);
    expect(await leer({})).toEqual([]);
    expect(await leer({ plataforma: true })).toEqual([]);
  });
});
