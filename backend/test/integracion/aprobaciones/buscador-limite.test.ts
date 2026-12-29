// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDe, pedirCrudo, type RespuestaCruda } from '../../utilidades/escenario-panel';
import {
  AHORA_012,
  type Escenario041,
  leerFicha,
  RUTA_BUSCAR,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';
import { escucharAplicacion } from '../../utilidades/carreras';
import { cookieDeUsuario, crearAppConReloj } from '../../utilidades/usuarios';

// 041a, criterio 7 (crítico; Ley 29733): más de 30 búsquedas por minuto del mismo usuario responden 429 `DEMASIADAS_SOLICITUDES`, sin afectar a otro
// entrenador. El almacén de límites es el real (las demás pruebas lo reemplazan por uno sin tope), así que cada caso levanta su propia aplicación.

const LIMITE = 30;

describe('el límite de búsquedas por usuario (041a, criterio 7)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let app: NestExpressApplication;
  let cerrar: () => Promise<void>;
  let e1: string;
  let e2: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    ({ e1, e2 } = sesiones041(ctx, esc));
    app = (await crearAppConReloj(AHORA_012)).app;
    const escuchando = await escucharAplicacion(app);
    cerrar = () => escuchando.cerrar();
  });
  afterEach(async () => {
    await cerrar?.();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const buscar = (cookie: string, texto = 'Primera'): Promise<RespuestaCruda> =>
    pedirCrudo(app, 'POST', RUTA_BUSCAR, { cookie, cuerpo: { texto } });

  it('las 30 primeras del minuto responden 200 y la 31.ª, 429 DEMASIADAS_SOLICITUDES sin ningún alumno; otro entrenador no se ve afectado', async () => {
    const estados: number[] = [];
    for (let i = 0; i < LIMITE; i++) estados.push((await buscar(e1)).status);
    expect(estados).toEqual(new Array<number>(LIMITE).fill(200));

    const siguiente = await buscar(e1);
    expect([siguiente.status, codigoDe(siguiente)], siguiente.texto.slice(0, 300)).toEqual([
      429,
      'DEMASIADAS_SOLICITUDES',
    ]);
    expect(siguiente.texto).not.toContain(esc.x1.alumnoId);

    const otro = await buscar(e2);
    expect(otro.status, otro.texto.slice(0, 300)).toBe(200);
    expect(otro.texto).toContain(esc.x1.alumnoId);
  });

  it('el límite es del usuario, no de la cookie ni del texto: con otra sesión de E1 y otro texto sigue en 429, y la ficha sigue abriendo', async () => {
    for (let i = 0; i < LIMITE; i++) await buscar(e1, i % 2 === 0 ? 'Primera' : 'Segunda');
    expect((await buscar(e1)).status).toBe(429);

    const otraSesion = cookieDeUsuario(esc.E1, new Date(AHORA_012.getTime() - 60_000));
    expect(otraSesion).not.toBe(e1);
    expect((await buscar(otraSesion, 'Vencido')).status).toBe(429);

    expect((await leerFicha(ctx, e1, esc.x1.alumnoId)).status, 'el límite es solo de las búsquedas').toBe(200);
  });

  it('con 45 búsquedas a la vez, pasan exactamente 30', async () => {
    const respuestas = await Promise.all(Array.from({ length: 45 }, () => buscar(e1)));

    const estados = respuestas.map((respuesta) => respuesta.status);
    expect(estados.filter((estado) => estado === 200)).toHaveLength(LIMITE);
    expect(estados.filter((estado) => estado === 429)).toHaveLength(45 - LIMITE);
  });
});
