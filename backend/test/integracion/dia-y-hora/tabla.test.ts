// spec: 038-cupo-por-hora (pruebas protegidas)
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba, type AcademiaDePrueba } from '../../utilidades/academias';
import {
  ejecutarComo,
  limpiarBase,
  urlAppPruebas,
  urlPropietarioPruebas,
  type RolPruebas,
} from '../../utilidades/base-datos';
import { filasDelHorario, ponerHorario } from '../../utilidades/dia-y-hora';
import {
  exigirTablasDeInscripcion,
  insertarFila,
  sembrarSolicitud,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';

// Criterio 1 (crítico, D-23): `matricula_horarios` rechaza con 23514 un día fuera de 1 a 6 y una hora que no es un bloque de 06:00 a 20:00; en el contexto de A no se leen, escriben ni borran
// filas de B; el trigger de la matrícula abierta toma la matrícula con `FOR SHARE` también al cambiar una fila.
// Ya cubierto en otras protegidas (no se repite): columnas, llaves, índice y políticas (`inscripciones/tablas`), privilegios (`inscripciones/privilegios`), la matrícula `FINALIZADA` o
// `CANCELADA` y el borrado entre academias (`mensualidades/horario-modelo`), el INSERT y el DELETE en la carrera (`mensualidades/horario-trigger-carrera`) y el INSERT entre academias (`inscripciones/rls-llaves`).

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

interface Datos {
  academia: AcademiaDePrueba;
  cliente: SolicitudSembrada;
}

async function sembrar(): Promise<Datos> {
  const academia = await crearAcademiaDePrueba();
  const plan = await crearPlanDePrueba(academia.id);
  const cliente = await sembrarSolicitud(academia.id, { planId: plan.id, claseIds: [] });
  return { academia, cliente };
}

describe('matricula_horarios: valores fuera de rango (criterio 1)', () => {
  let A: Datos;

  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    await limpiarBase();
    A = await sembrar();
  });

  const insertar = (rol: RolPruebas, dia: number, hora: string) =>
    insertarFila(rol, 'matricula_horarios', A.academia.id, {
      matricula_id: A.cliente.matriculaId,
      dia_semana: dia,
      hora_inicio: hora,
      nivel: 'BASICO',
    });

  describe.each(ROLES)('como %s', (rol) => {
    it.each([
      ['el día 0', 0, '08:00'],
      ['el día 7 (domingo)', 7, '08:00'],
      ['el día -1', -1, '08:00'],
      ['las 05:00, antes del primer bloque', 1, '05:00'],
      ['las 21:00, después del último bloque', 1, '21:00'],
      ['las 00:00', 1, '00:00'],
      ['las 07:30, que no es un bloque', 1, '07:30'],
      ['las 08:00:01', 1, '08:00:01'],
      ['las 20:30', 1, '20:30'],
    ])('criterio 1: %s falla con 23514 y no deja la fila', async (_nombre, dia, hora) => {
      await expect(insertar(rol, dia, hora)).rejects.toMatchObject({ code: '23514' });

      expect(await filasDelHorario(A.academia.id, A.cliente.matriculaId)).toEqual([]);
    });

    it('criterio 1 (control): el lunes a las 06:00 y el sábado a las 20:00 se aceptan', async () => {
      await insertar(rol, 1, '06:00');
      await insertar(rol, 6, '20:00');

      expect((await filasDelHorario(A.academia.id, A.cliente.matriculaId)).map((f) => [f.dia, f.hora])).toEqual([
        [1, '06:00'],
        [6, '20:00'],
      ]);
    });
  });
});

describe('matricula_horarios: aislamiento entre academias (criterio 1, D-23)', () => {
  let A: Datos;
  let B: Datos;

  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    await limpiarBase();
    A = await sembrar();
    B = await sembrar();
    for (const d of [A, B]) {
      await ponerHorario(d.academia.id, d.cliente.matriculaId, [{ dia: 1, hora: '07:00' }]);
    }
  });

  const comoApp = (sql: string, parametros: unknown[], academiaId?: string) =>
    ejecutarComo('app', sql, parametros, academiaId === undefined ? {} : { academiaId });
  const nivelesDe = async (d: Datos) =>
    (await filasDelHorario(d.academia.id, d.cliente.matriculaId)).map((fila) => fila.nivel);

  it('criterio 1: en el contexto de A no se lee la fila de B, ni pidiéndola por su matrícula', async () => {
    const porMatricula = await comoApp(
      'SELECT * FROM matricula_horarios WHERE matricula_id = $1::uuid',
      [B.cliente.matriculaId],
      A.academia.id,
    );
    const todas = await comoApp('SELECT matricula_id FROM matricula_horarios', [], A.academia.id);

    expect(porMatricula.rows).toEqual([]);
    expect(todas.rows).toEqual([{ matricula_id: A.cliente.matriculaId }]);
  });

  it('criterio 1: en el contexto de A, cambiar el nivel de la fila de B no cambia ninguna fila; sin filtro cambia solo la de A', async () => {
    const deB = await comoApp(
      "UPDATE matricula_horarios SET nivel = 'AVANZADO' WHERE matricula_id = $1::uuid",
      [B.cliente.matriculaId],
      A.academia.id,
    );
    expect(deB.rowCount).toBe(0);
    expect(await nivelesDe(B)).toEqual(['BASICO']);

    const sinFiltro = await comoApp("UPDATE matricula_horarios SET nivel = 'INTERMEDIO'", [], A.academia.id);

    expect(sinFiltro.rowCount).toBe(1);
    expect(await nivelesDe(A)).toEqual(['INTERMEDIO']);
    expect(await nivelesDe(B)).toEqual(['BASICO']);
  });

  it('criterio 1: sin academia en la sesión no se lee, cambia ni borra ninguna fila', async () => {
    expect((await comoApp('SELECT * FROM matricula_horarios', [])).rows).toEqual([]);
    expect((await comoApp("UPDATE matricula_horarios SET nivel = 'AVANZADO'", [])).rowCount).toBe(0);
    expect((await comoApp('DELETE FROM matricula_horarios', [])).rowCount).toBe(0);

    expect(await nivelesDe(A)).toEqual(['BASICO']);
    expect(await nivelesDe(B)).toEqual(['BASICO']);
  });
});

// «El trigger de 010c, con el mismo FOR SHARE»: ninguna de las tres escrituras puede cruzarse con el cierre de la matrícula.
describe('matricula_horarios: el trigger y el cierre concurrente de la matrícula (criterio 1)', () => {
  const LIMITE_MS = 15_000;
  let A: Datos;
  const abiertos: pg.Client[] = [];

  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    await limpiarBase();
    A = await sembrar();
    await ponerHorario(A.academia.id, A.cliente.matriculaId, [{ dia: 1, hora: '07:00' }]);
    await ejecutarComo(
      'propietario',
      "UPDATE matriculas SET estado = 'VIGENTE', reserva_vence_en = NULL WHERE id = $1::uuid",
      [A.cliente.matriculaId],
      { academiaId: A.academia.id },
    );
  });
  afterEach(async () => {
    for (const conexion of abiertos.splice(0)) {
      await conexion.query('ROLLBACK').catch(() => undefined);
      await conexion.end().catch(() => undefined);
    }
  });

  async function transaccion(rol: RolPruebas): Promise<{ conexion: pg.Client; pid: number }> {
    const conexion = new pg.Client({ connectionString: rol === 'app' ? urlAppPruebas() : urlPropietarioPruebas() });
    await conexion.connect();
    abiertos.push(conexion);
    await conexion.query('BEGIN');
    await conexion.query("SELECT set_config('app.academia_id', $1, true)", [A.academia.id]);
    const { rows } = await conexion.query('SELECT pg_backend_pid() AS pid');
    return { conexion, pid: Number((rows[0] as { pid: number }).pid) };
  }

  async function esperaHastaEstarBloqueada(pid: number, mensaje: string): Promise<void> {
    const inicio = Date.now();
    for (;;) {
      const { rows } = await ejecutarComo('propietario', 'SELECT cardinality(pg_blocking_pids($1::int)) AS n', [pid]);
      if (Number((rows[0] as { n: number }).n) > 0) return;
      if (Date.now() - inicio > LIMITE_MS) throw new Error(mensaje);
      await new Promise((resolver) => setTimeout(resolver, 20));
    }
  }

  const CERRAR = "UPDATE matriculas SET estado = 'FINALIZADA' WHERE id = $1::uuid";
  const CAMBIAR = "UPDATE matricula_horarios SET nivel = 'INTERMEDIO' WHERE matricula_id = $1::uuid";

  const ESCRITURAS: [string, string][] = [
    [
      'INSERT',
      `INSERT INTO matricula_horarios (academia_id, matricula_id, dia_semana, hora_inicio, nivel)
       SELECT academia_id, id, 3, '07:00', 'BASICO' FROM matriculas WHERE id = $1::uuid`,
    ],
    ['UPDATE', CAMBIAR],
    ['DELETE', 'DELETE FROM matricula_horarios WHERE matricula_id = $1::uuid'],
  ];

  describe.each(ROLES)('como %s', (rol) => {
    it('criterio 1: un UPDATE del horario espera al cierre sin confirmar y, al confirmarse, falla con 23514 sin cambiar la fila', async () => {
      const cierre = await transaccion('propietario');
      await cierre.conexion.query(CERRAR, [A.cliente.matriculaId]);
      const cambio = await transaccion(rol);
      const resultado = cambio.conexion.query(CAMBIAR, [A.cliente.matriculaId]).then(
        () => 'cambió',
        (error: { code?: string }) => error.code,
      );

      await esperaHastaEstarBloqueada(cambio.pid, 'El UPDATE debía quedar esperando el cierre de la matrícula.');
      await cierre.conexion.query('COMMIT');

      expect(await resultado).toBe('23514');
      await cambio.conexion.query('ROLLBACK');
      expect((await filasDelHorario(A.academia.id, A.cliente.matriculaId))[0]?.nivel).toBe('BASICO');
    });

    it('criterio 1 (control): si el cierre se revierte, el UPDATE que esperaba se aplica', async () => {
      const cierre = await transaccion('propietario');
      await cierre.conexion.query(CERRAR, [A.cliente.matriculaId]);
      const cambio = await transaccion(rol);
      const resultado = cambio.conexion.query(CAMBIAR, [A.cliente.matriculaId]);

      await esperaHastaEstarBloqueada(cambio.pid, 'El UPDATE debía quedar esperando el cierre de la matrícula.');
      await cierre.conexion.query('ROLLBACK');
      await resultado;
      await cambio.conexion.query('COMMIT');

      expect((await filasDelHorario(A.academia.id, A.cliente.matriculaId))[0]?.nivel).toBe('INTERMEDIO');
    });

    it.each(ESCRITURAS)(
      'criterio 1: el cierre de la matrícula espera a un %s del horario sin confirmar',
      async (_nombre, sql) => {
        const cambio = await transaccion(rol);
        await cambio.conexion.query(sql, [A.cliente.matriculaId]);
        const cierre = await transaccion('propietario');
        const resultado = cierre.conexion.query(CERRAR, [A.cliente.matriculaId]);

        await esperaHastaEstarBloqueada(cierre.pid, 'El cierre de la matrícula debía esperar al cambio del horario.');
        await cambio.conexion.query('COMMIT');

        expect((await resultado).rowCount).toBe(1);
        await cierre.conexion.query('COMMIT');
      },
    );
  });
});
