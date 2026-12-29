import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  alas,
  anular,
  crearClase,
  enLima,
  type Escenario035,
  leer,
  LUNES,
  manual,
  MARTES,
  MIERCOLES,
  prepararEscenario,
  resultado,
  resumenDeFaltas,
  resumenDeValidas,
  validas,
  vuelta,
} from './utilidades';

// Ronda 1 de la 035a, lo que no está en las pruebas protegidas: M-4 y M-5 (registro a mano atrasado o de un reemplazo), los bordes de «un cambio vale desde que se hace» (criterio 18) con la anulación y la
// desactivación, y la hora agregada después de empezar (18, e).

describe('035a: registrar a mano guarda en el acto las seguidas ya terminadas (criterio 13, M-4 y M-5)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const registrar = (esc: Escenario035, hora: string, fecha: string, datos: Parameters<typeof manual>[2]) =>
    manual(ctx, alas(ctx, esc, hora, fecha).secretaria, datos);

  it('de ayer: sin correr la tarea, quedan las tres clases del bloque', async () => {
    const esc = await prepararEscenario(ctx);

    const hecho = resultado(
      await registrar(esc, '09:00', MARTES, { entrenadorId: esc.e1.id, claseId: esc.c1.id, horaLlegada: '17:05' }),
    );

    expect(hecho.continuaHasta).toBe('20:00');
    expect(await resumenDeValidas(esc)).toEqual([
      `e1 ${LUNES} 17:00 TITULAR PUNTUAL`,
      `e1 ${LUNES} 18:00 TITULAR PUNTUAL`,
      `e1 ${LUNES} 19:00 TITULAR PUNTUAL`,
    ]);
  });

  it.each<[string, string, string]>([
    ['de anteayer', '09:00', MIERCOLES],
    ['de hoy, con las clases ya terminadas', '19:30', LUNES],
  ])('un reemplazo %s: queda además la clase propia que sigue', async (_nombre, hora, fecha) => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    await crearClase(esc.A.id, esc.e2.id, '18:00', { nivel: 'INTERMEDIO' });

    resultado(
      await registrar(esc, hora, fecha, {
        entrenadorId: esc.e2.id,
        claseId: esc.c1.id,
        reemplazo: true,
        horaLlegada: '17:00',
      }),
    );

    expect(await resumenDeValidas(esc)).toEqual([`e2 ${LUNES} 17:00 REEMPLAZO -`, `e2 ${LUNES} 18:00 TITULAR PUNTUAL`]);
  });

  it('de hoy, con la clase que sigue sin terminar: todavía no se guarda', async () => {
    const esc = await prepararEscenario(ctx);

    resultado(await registrar(esc, '17:10', LUNES, { entrenadorId: esc.e1.id, claseId: esc.c1.id }));

    expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR PUNTUAL`]);
  });
});

describe('035a: un cambio vale desde que se hace, con la anulación y la desactivación (criterio 18)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function reasignarC1(esc: Escenario035, hora: string): Promise<void> {
    const respuesta = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
      cookie: alas(ctx, esc, hora).admin,
      cuerpo: { entrenadorId: esc.e2.id },
    });
    expect(respuesta.status, respuesta.texto).toBe(200);
  }

  async function anularA(esc: Escenario035, hora: string, id: string): Promise<void> {
    const respuesta = await anular(ctx, alas(ctx, esc, hora).secretaria, id);
    expect(respuesta.status, respuesta.texto).toBe(200);
  }

  it('anular la marca de quien recibió la clase ya empezada no le pone falta, ni la tarea después', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    await reasignarC1(esc, '17:30');
    const marcada = resultado(await leer(ctx, alas(ctx, esc, '17:40').secretaria, esc.qr.e2));

    await anularA(esc, '18:30', marcada.asistencia.id);
    await vuelta(ctx, enLima(LUNES, '18:35'));
    await vuelta(ctx, enLima(MARTES, '09:05'));

    expect(await resumenDeFaltas(esc)).toEqual([]);
    expect(await validas(esc.A.id)).toEqual([]);
  });

  it('anular la marca hecha antes del cambio sí deja la falta de quien era el titular', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    const marcada = resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
    await reasignarC1(esc, '17:30');

    await anularA(esc, '18:30', marcada.asistencia.id);

    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
  });

  it('desactivar al titular mientras otro lo cubre guarda su falta en ese momento', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    resultado(
      await manual(ctx, alas(ctx, esc, '17:15').secretaria, {
        entrenadorId: esc.e2.id,
        claseId: esc.c1.id,
        reemplazo: true,
      }),
    );

    const respuesta = await ctx.http.post(
      `/api/usuarios/${esc.e1.id}/desactivar`,
      {},
      { cookie: alas(ctx, esc, '17:30').admin },
    );
    expect(respuesta.status, respuesta.texto).toBe(200);

    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    await vuelta(ctx, enLima(LUNES, '18:05'));
    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
  });

  it.each<[string, string, string[]]>([
    ['después de empezar', '17:30', []],
    ['antes de empezar', '16:30', [`e1 ${LUNES} 17:00`]],
  ])('18, e: una hora agregada al horario del alumno %s', async (_nombre, hora, esperadas) => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    await ejecutarComo(
      'propietario',
      'UPDATE matricula_horarios SET agregada_en = $2::timestamptz WHERE academia_id = $1::uuid',
      [esc.A.id, enLima(LUNES, hora)],
      { academiaId: esc.A.id },
    );

    await vuelta(ctx, enLima(LUNES, '18:05'));

    expect(await resumenDeFaltas(esc)).toEqual(esperadas);
  });
});
