// Spec 035a, criterios 18 f y 19 (DT-27 de plan.md): al anular después de reactivar, la falta depende de cuándo se hizo la marca. No es una prueba protegida.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  alas,
  anular,
  enLima,
  type Escenario035,
  leer,
  LUNES,
  prepararEscenario,
  resultado,
  resumenDeFaltas,
  vuelta,
} from './utilidades';

describe('035a: anular una asistencia de un entrenador que se desactivó y se reactivó', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function cambiarEstado(esc: Escenario035, accion: 'desactivar' | 'reactivar', hora: string): Promise<void> {
    const cookie = alas(ctx, esc, hora).admin;
    const respuesta = await ctx.http.post(`/api/usuarios/${esc.e1.id}/${accion}`, {}, { cookie });
    expect(respuesta.status, respuesta.texto).toBe(200);
  }

  async function anularYCorrer(esc: Escenario035, asistenciaId: string, hora: string): Promise<void> {
    const respuesta = await anular(ctx, alas(ctx, esc, hora).secretaria, asistenciaId);
    expect(respuesta.status, respuesta.texto).toBe(200);
    await vuelta(ctx, enLima(LUNES, '20:05'));
  }

  it('la marca hecha antes de la baja: queda la falta', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    const marcada = resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
    await cambiarEstado(esc, 'desactivar', '18:05');
    await cambiarEstado(esc, 'reactivar', '18:30');

    await anularYCorrer(esc, marcada.asistencia.id, '18:40');

    expect(await resumenDeFaltas(esc)).toEqual([`e1 ${LUNES} 17:00`]);
  });

  it('la marca hecha después de reactivarlo, en una clase ya empezada: sin falta', async () => {
    const esc = await prepararEscenario(ctx, { horas: ['17:00'] });
    await cambiarEstado(esc, 'desactivar', '10:00');
    await cambiarEstado(esc, 'reactivar', '17:20');
    const marcada = resultado(await leer(ctx, alas(ctx, esc, '17:30').secretaria, esc.qr.e1));

    await anularYCorrer(esc, marcada.asistencia.id, '18:10');

    expect(await resumenDeFaltas(esc)).toEqual([]);
  });
});
