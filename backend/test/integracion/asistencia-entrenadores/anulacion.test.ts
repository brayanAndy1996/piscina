// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { IP_RE, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  ACCION_ANULADA,
  alas,
  anular,
  asistencias,
  enLima,
  type Escenario035,
  faltas,
  filaDeAsistencia,
  forzarFalla,
  insertar,
  instantanea,
  leer,
  LUNES,
  manual,
  prepararEscenario,
  rechazo,
  resultado,
  resumenDeFaltas,
  resumenDeValidas,
  vuelta,
} from './utilidades';

// Criterio 19 (crítico, P-6, RN-22): S o AD anulan con motivo; no se borra; con la clase terminada la falta queda en la misma transacción y la tarea no repone la asistencia.

const LAS_TRES = [`e1 ${LUNES} 17:00`, `e1 ${LUNES} 18:00`, `e1 ${LUNES} 19:00`];

describe('anular una asistencia de entrenador (criterio 19)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const secretaria = (hora: string) => alas(ctx, esc, hora).secretaria;
  const tarea = (hora: string) => vuelta(ctx, enLima(LUNES, hora));
  const marcar = async (hora: string) => resultado(await leer(ctx, secretaria(hora), esc.qr.e1)).asistencia.id;
  const ok = (respuesta: RespuestaApi) => expect(respuesta.status, respuesta.texto).toBe(200);

  it.each(['secretaria', 'admin'] as const)(
    'la %s anula con motivo: la fila queda, con quién, cuándo y el motivo, y se audita con IP',
    async (quien) => {
      const id = await marcar('17:05');
      const [antes] = await asistencias(esc.A.id);

      const respuesta = await anular(ctx, alas(ctx, esc, '17:30')[quien], id, { motivo: 'Se fue antes' });

      ok(respuesta);
      expect(respuesta.texto).toContain(id);
      expect(respuesta.cacheControl).toContain('no-store');
      const actor = quien === 'admin' ? esc.admin.id : esc.secretaria.id;
      const [despues, ...resto] = await asistencias(esc.A.id);
      expect(resto).toEqual([]);
      expect(despues).toEqual({
        ...antes,
        anulada_en: enLima(LUNES, '17:30'),
        anulada_por: actor,
        motivo_anulacion: 'Se fue antes',
      });
      const [auditada, ...otras] = await leerAuditoriaDeAcademia(esc.A.id, ACCION_ANULADA);
      expect(otras).toEqual([]);
      expect(auditada?.actor_id).toBe(actor);
      expect(auditada?.ip).toMatch(IP_RE);
      expect(auditada?.fecha_hora.toISOString()).toBe(enLima(LUNES, '17:30').toISOString());
      expect(JSON.stringify(auditada)).toContain('Se fue antes');
    },
  );

  it('con la clase en curso no hay falta y puede marcar otra vez', async () => {
    const id = await marcar('17:05');

    ok(await anular(ctx, secretaria('17:30'), id));

    expect(await faltas(esc.A.id)).toEqual([]);
    const nueva = await marcar('17:31');
    expect(nueva).not.toBe(id);
    expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR TARDE`]);
    expect(await asistencias(esc.A.id)).toHaveLength(2);
  });

  it('con la clase terminada, la falta queda al anular, y la tarea no vuelve a poner la asistencia', async () => {
    const id = await marcar('17:05');

    ok(await anular(ctx, secretaria('18:05'), id));

    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
    await tarea('20:00');
    expect(await resumenDeValidas(esc)).toEqual([]);
    expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
  });

  it('la falta va en la misma transacción: si no se puede guardar, tampoco queda anulada', async () => {
    const id = await marcar('17:05');
    const cookie = secretaria('18:05');
    const quitar = await forzarFalla('faltas_entrenador', esc.A.id);
    let respuesta: RespuestaApi;
    try {
      respuesta = await anular(ctx, cookie, id);
    } finally {
      await quitar();
    }

    expect(respuesta.status).toBeGreaterThanOrEqual(400);
    expect((await asistencias(esc.A.id)).map((f) => f.anulada_en)).toEqual([null]);
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_ANULADA)).toEqual([]);
  });

  it('con la clase terminada y sin alumnos, anular no deja falta', async () => {
    esc = await prepararEscenario(ctx, { conAlumnos: false });
    const id = await marcar('17:05');

    ok(await anular(ctx, secretaria('18:05'), id));

    expect(await faltas(esc.A.id)).toEqual([]);
  });

  it('anular la primera del bloque antes de que terminen las demás les quita la marca', async () => {
    const id = await marcar('17:05');
    ok(await anular(ctx, secretaria('17:30'), id));

    await tarea('20:00');

    expect(await resumenDeValidas(esc)).toEqual([]);
    expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
  });

  it('lo ya guardado no cambia al anular la primera', async () => {
    const id = await marcar('17:05');
    await tarea('19:00');
    const c2 = (await asistencias(esc.A.id)).find((f) => f.clase_id === esc.c2.id);
    expect(c2).toBeDefined();

    ok(await anular(ctx, secretaria('19:05'), id));
    await tarea('19:10');

    expect((await asistencias(esc.A.id)).find((f) => f.clase_id === esc.c2.id)).toEqual(c2);
    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
  });

  it('una seguida anulada no vuelve, y la siguiente ya no sigue', async () => {
    await marcar('17:05');
    await tarea('19:00');
    const c2 = (await asistencias(esc.A.id)).find((f) => f.clase_id === esc.c2.id);

    ok(await anular(ctx, secretaria('19:05'), c2?.id as string));

    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 18:00`]);
    await tarea('20:00');
    expect(await resumenDeValidas(esc)).toEqual([`e1 ${LUNES} 17:00 TITULAR PUNTUAL`]);
    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 18:00`, `e1 ${LUNES} 19:00`]);
  });

  it('anular un reemplazo no le da falta al reemplazante', async () => {
    const marcada = resultado(
      await manual(ctx, secretaria('17:15'), {
        entrenadorId: esc.e2.id,
        claseId: esc.c1.id,
        reemplazo: true,
      }),
    );

    ok(await anular(ctx, secretaria('18:05'), marcada.asistencia.id));
    await tarea('20:00');

    expect(await resumenDeFaltas(esc)).toEqual(LAS_TRES);
  });

  it('anular dos veces responde 200 sin escribir', async () => {
    const id = await marcar('17:05');
    ok(await anular(ctx, secretaria('17:30'), id, { motivo: 'Primera vez' }));
    const antes = await instantanea(esc);

    const respuesta = await anular(ctx, alas(ctx, esc, '17:40').admin, id, { motivo: 'Segunda vez' });

    ok(respuesta);
    expect(await instantanea(esc)).toBe(antes);
  });

  it('una de B, una inventada o un id que no es UUID: el mismo 404, sin escribir', async () => {
    const deB = filaDeAsistencia(esc, esc.claseB);
    await insertar('propietario', 'asistencias_entrenador', esc.B.id, deB);
    const cookie = secretaria('17:30');
    const antes = await instantanea(esc);

    const respuestas = [];
    for (const id of [deB['id'] as string, randomUUID(), 'no-es-un-uuid', esc.e1.id]) {
      respuestas.push(await anular(ctx, cookie, id));
    }

    for (const respuesta of respuestas) {
      expect(respuesta.status, respuesta.texto).toBe(404);
      expect(respuesta.body).toEqual(respuestas[0]?.body);
    }
    expect(await instantanea(esc)).toBe(antes);
  });

  it.each([
    ['sin motivo', {}],
    ['con un motivo de 2 caracteres', { motivo: 'no' }],
    ['con la academia en el cuerpo', { motivo: 'Se fue antes', academiaId: randomUUID() }],
  ])('%s responde 400 y no anula', async (_nombre, cuerpo) => {
    const id = await marcar('17:05');
    const antes = await instantanea(esc);

    const respuesta = await anular(ctx, secretaria('17:30'), id, cuerpo);

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(await instantanea(esc)).toBe(antes);
  });

  it('tras anular, la lectura de la clase terminada ya no la da por registrada', async () => {
    esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    const id = await marcar('17:05');
    ok(await anular(ctx, secretaria('18:05'), id));

    rechazo(await leer(ctx, secretaria('18:06'), esc.qr.e1), 'SIN_CLASE_AHORA');
  });
});
