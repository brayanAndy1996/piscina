// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { crearAlumnoDe012, OCTUBRE_012 } from '../../utilidades/escenario-entrenador';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { rutaProgresoDelPersonal } from '../../utilidades/escenario-evaluaciones';
import { IP_RE } from '../../utilidades/inscripciones';
import {
  AHORA_012,
  buscarAlumnos,
  type Escenario041,
  fichaDe041,
  rutaComentariosDelPersonal,
  rutaMiAlumno,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// 041a, criterio 8 (crítico; P-2): cuando E1 abre la ficha de X2 (que no es de sus clases) se escribe una entrada `FICHA_CONSULTADA` (entidad `alumno`, su id,
// actor E1 e IP, sin datos del alumno), como mucho una por entrenador, alumno y día de Lima; si la auditoría falla, la ficha no se entrega (500). La de X1, un
// 404, las búsquedas y las lecturas de recepción no escriben nada.

const ACCION = 'FICHA_CONSULTADA';

interface Entrada {
  accion: string;
  entidad: string;
  entidad_id: string | null;
  actor_tipo: string;
  actor_id: string | null;
  ip: string | null;
  texto: string;
}

describe('el registro de quién abre la ficha de un alumno que no es de sus clases (041a, criterio 8)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
  });
  afterEach(async () => {
    await ejecutarComo('propietario', 'DROP TRIGGER IF EXISTS prueba_041_falla_consulta ON auditoria');
    await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.prueba_041_falla_consulta()');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function consultas(): Promise<Entrada[]> {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT a.accion, a.entidad, a.entidad_id, a.actor_tipo::text AS actor_tipo, a.actor_id::text AS actor_id, host(a.ip) AS ip,
              to_jsonb(a)::text AS texto
         FROM auditoria a WHERE a.academia_id = $1::uuid AND a.accion = $2 ORDER BY a.fecha_hora, a.id`,
      [esc.e.A.id, ACCION],
      { academiaId: esc.e.A.id },
    );
    return rows as Entrada[];
  }

  /** Abre la ficha con la sesión de ese entrenador, en ese instante de Lima (queda en el reloj). */
  async function abrir(alumnoId: string, quien: 'e1' | 'e2' | 'e3' = 'e1', instante: Date = AHORA_012) {
    const sesiones = sesiones041(ctx, esc, instante);
    return pedirCrudo(ctx.app, 'GET', rutaMiAlumno(alumnoId), { cookie: sesiones[quien] });
  }

  async function abrirCon200(alumnoId: string, quien: 'e1' | 'e2' | 'e3' = 'e1', instante: Date = AHORA_012) {
    const respuesta = await abrir(alumnoId, quien, instante);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta;
  }

  const pares = (entradas: Entrada[]): string[] => entradas.map((fila) => `${fila.actor_id} ${fila.entidad_id}`).sort();

  it('abrir la ficha de X2 escribe una entrada con la entidad `alumno`, su id, E1 como actor y la IP, sin datos del alumno', async () => {
    await abrirCon200(esc.x2.alumnoId);

    const entradas = await consultas();
    expect(entradas).toHaveLength(1);
    expect(entradas[0]).toMatchObject({
      accion: ACCION,
      entidad: 'alumno',
      entidad_id: esc.x2.alumnoId,
      actor_tipo: 'USUARIO',
      actor_id: esc.E1.id,
    });
    expect(entradas[0]?.ip).toMatch(IP_RE);
    for (const dato of ['Xavier', 'Segunda Zq', esc.x2.dni, ...Object.values(fichaDe041('X2')), '2014-03-10']) {
      expect(entradas[0]?.texto, dato).not.toContain(dato);
    }
  });

  it('cuenta como «no es de sus clases» el que solo lo fue el mes pasado, el que no tiene entrenador asignado y el vencido', async () => {
    const delMesPasado = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      nombres: 'Olga',
      apellidos: 'DeOctubreZq',
      mes: OCTUBRE_012,
      matricula: 'FINALIZADA',
      estadoDelAlumno: 'ALUMNO_VENCIDO',
    });

    for (const id of [delMesPasado.alumnoId, esc.sinEntrenador.alumnoId, esc.vencido.alumnoId]) await abrirCon200(id);

    expect(pares(await consultas())).toEqual(
      [delMesPasado.alumnoId, esc.sinEntrenador.alumnoId, esc.vencido.alumnoId]
        .map((id) => `${esc.E1.id} ${id}`)
        .sort(),
    );
  });

  it('como mucho una por entrenador, alumno y día de Lima: abrirla varias veces, aunque cambie el día en UTC, escribe una sola', async () => {
    for (const hora of ['08:00:00.000', '18:59:59.999', '19:00:00.000', '23:59:59.999']) {
      await abrirCon200(esc.x2.alumnoId, 'e1', enLima('2026-11-16', hora));
    }

    expect(await consultas()).toHaveLength(1);
  });

  it('el día cambia a las 00:00 de Lima: a las 23:59:59.999 y a las 00:00:00.000 son dos entradas', async () => {
    await abrirCon200(esc.x2.alumnoId, 'e1', enLima('2026-11-16', '23:59:59.999'));
    await abrirCon200(esc.x2.alumnoId, 'e1', enLima('2026-11-17', '00:00:00.000'));
    await abrirCon200(esc.x2.alumnoId, 'e1', enLima('2026-11-17', '00:00:00.001'));

    expect(await consultas()).toHaveLength(2);
  });

  it('cada entrenador y cada alumno cuentan por separado; el que lo tiene en su clase no escribe', async () => {
    await abrirCon200(esc.x2.alumnoId, 'e1');
    await abrirCon200(esc.x2.alumnoId, 'e3');
    await abrirCon200(esc.x2.alumnoId, 'e2');
    await abrirCon200(esc.sinEntrenador.alumnoId, 'e1');
    await abrirCon200(esc.x2.alumnoId, 'e3');

    expect(pares(await consultas())).toEqual(
      [
        `${esc.E1.id} ${esc.x2.alumnoId}`,
        `${esc.E3.id} ${esc.x2.alumnoId}`,
        `${esc.E1.id} ${esc.sinEntrenador.alumnoId}`,
      ].sort(),
    );
  });

  it('abrirla ocho veces a la vez: todas responden 200 y queda una sola entrada', async () => {
    const sesiones = sesiones041(ctx, esc);

    const respuestas = await Promise.all(
      Array.from({ length: 8 }, () =>
        pedirCrudo(ctx.app, 'GET', rutaMiAlumno(esc.x2.alumnoId), { cookie: sesiones.e1 }),
      ),
    );

    expect(respuestas.map((respuesta) => respuesta.status)).toEqual(new Array<number>(8).fill(200));
    expect(await consultas()).toHaveLength(1);
  });

  it('la ficha de X1, un 404, las búsquedas y las lecturas de recepción no escriben nada', async () => {
    await abrirCon200(esc.x1.alumnoId);
    for (const id of [esc.cliente.alumnoId, esc.inactivo.alumnoId, esc.xB.alumnoId, randomUUID(), 'no-es-uuid']) {
      expect((await abrir(id)).status, id).toBe(404);
    }
    const sesiones = sesiones041(ctx, esc);
    const busqueda = await buscarAlumnos(ctx, sesiones.e1, 'Segunda');
    expect(busqueda.status, busqueda.texto.slice(0, 300)).toBe(200);
    for (const cookie of [sesiones.admin, sesiones.secretaria]) {
      for (const ruta of [
        `/api/alumnos/${esc.x2.alumnoId}/ficha`,
        rutaProgresoDelPersonal(esc.x2.alumnoId),
        rutaComentariosDelPersonal(esc.x2.alumnoId),
      ]) {
        const respuesta = await pedirCrudo(ctx.app, 'GET', ruta, { cookie });
        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      }
    }
    expect(await consultas()).toEqual([]);

    // Control: la prueba sí ve las entradas cuando las hay.
    await abrirCon200(esc.x2.alumnoId);
    expect(await consultas()).toHaveLength(1);
  });

  it('si la auditoría falla, la ficha no se entrega (500) y el intento no cuenta como registrado; la de X1 no depende de ella', async () => {
    await ejecutarComo(
      'propietario',
      `CREATE OR REPLACE FUNCTION public.prueba_041_falla_consulta() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'falla de auditoría provocada por la prueba'; END $$`,
    );
    await ejecutarComo('propietario', 'REVOKE EXECUTE ON FUNCTION public.prueba_041_falla_consulta() FROM PUBLIC');
    await ejecutarComo(
      'propietario',
      `CREATE TRIGGER prueba_041_falla_consulta BEFORE INSERT ON auditoria
         FOR EACH ROW WHEN (NEW.accion = '${ACCION}') EXECUTE FUNCTION public.prueba_041_falla_consulta()`,
    );

    const respuesta = await abrir(esc.x2.alumnoId);

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
    for (const dato of ['Xavier', 'Segunda Zq', ...Object.values(fichaDe041('X2')), 'provocada por la prueba']) {
      expect(respuesta.texto, dato).not.toContain(dato);
    }
    expect(await consultas()).toEqual([]);
    await abrirCon200(esc.x1.alumnoId);

    await ejecutarComo('propietario', 'DROP TRIGGER prueba_041_falla_consulta ON auditoria');
    await abrirCon200(esc.x2.alumnoId);
    expect(await consultas()).toHaveLength(1);
  });
});
