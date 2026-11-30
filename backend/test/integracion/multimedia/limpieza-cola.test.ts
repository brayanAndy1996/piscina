import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { EscenarioDelEntrenador } from '../../utilidades/escenario-entrenador';
import {
  crearAlumnoDe014,
  ejecutarLimpieza,
  exigirFuncionalidadDe014,
  leerMultimedia,
  prepararEscenarioDeMultimedia,
  sembrarFoto,
} from '../../utilidades/escenario-multimedia';
import { AlmacenDeFallosDePrueba } from '../../utilidades/inscripciones-005b';

// Pruebas de la implementación (no protegidas) de la cola de la tarea de limpieza (M-3 de la revisión de la 014a): las filas cuyo borrado falla siempre no tapan a las demás. Con 200 filas `ELIMINADA` cuyo
// borrado falla siempre (el tope de una vuelta) y una más que sí se puede borrar, la vuelta siguiente llega a la que sí se puede, y cuando el almacén vuelve a funcionar todas se anotan. Filtra por la academia A.

const TOPE_DE_LA_VUELTA = 200;

describe('la cola de la tarea de limpieza avanza aunque unas filas fallen siempre (M-3)', () => {
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let esc: EscenarioDelEntrenador;
  let alumnoId = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    alumnoId = (await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], apellidos: 'ColaZq' })).alumnoId;
    await exigirFuncionalidadDe014(ctx);
    fallos.alBorrar = undefined;
    fallos.fallarBorrar = false;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('200 filas que siempre fallan no tapan a la fila 201: la segunda vuelta la anota, y con el almacén sano todas quedan anotadas', async () => {
    const A = esc.e.A.id;
    const sembradas = [];
    for (let i = 0; i < TOPE_DE_LA_VUELTA + 1; i += 1) {
      sembradas.push(
        await sembrarFoto(ctx, {
          academiaId: A,
          alumnoId,
          subidoPor: esc.E1.id,
          estado: 'ELIMINADA',
          conArchivos: false,
        }),
      );
    }
    // La vuelta toma las filas por `id`: las 200 primeras fallan siempre y la última (la de mayor `id`) se puede borrar.
    const porId = [...sembradas].sort((a, b) => (a.id < b.id ? -1 : 1));
    const quePuede = porId[TOPE_DE_LA_VUELTA]!;
    const fallan = new Set(
      porId.slice(0, TOPE_DE_LA_VUELTA).flatMap((foto) => [foto.archivoClave, foto.miniaturaClave]),
    );
    fallos.alBorrar = (_academia, clave) =>
      fallan.has(clave) ? Promise.reject(new Error('el almacén no borra esta clave')) : Promise.resolve();
    const anotadas = async () => (await leerMultimedia(A)).filter((fila) => fila.archivos_borrados_en !== null);
    const ahora = new Date('2026-11-16T15:00:00.000Z');

    await ejecutarLimpieza(ctx, ahora);
    expect(await anotadas(), 'la primera vuelta llena su página con las que fallan y no anota ninguna').toEqual([]);

    await ejecutarLimpieza(ctx, ahora);
    expect(
      (await anotadas()).map((fila) => fila.id),
      'la segunda vuelta llega a la que sí se puede borrar',
    ).toEqual([quePuede.id]);

    fallos.alBorrar = undefined;
    await ejecutarLimpieza(ctx, ahora);
    await ejecutarLimpieza(ctx, ahora);
    expect(await anotadas(), 'con el almacén sano, todas quedan anotadas').toHaveLength(TOPE_DE_LA_VUELTA + 1);
  }, 120_000);
});
