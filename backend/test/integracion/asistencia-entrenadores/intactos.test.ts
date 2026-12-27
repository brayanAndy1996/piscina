// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AppCarnet, crearAppCarnet, fijarQr } from '../../utilidades/escenario-carnet';
import {
  alas,
  anular,
  asistencias,
  enLima,
  type Escenario035,
  faltas,
  leer,
  LUNES,
  manual,
  prepararEscenario,
  resultado,
  sembrarAlumno,
  tokenAleatorio,
  vuelta,
} from './utilidades';

// Criterio 12 (crítico): una marca de entrenador no cambia asistencias, faltas, mensualidades, cupo, pagos ni caja de los alumnos, y marcar a un alumno no marca a su entrenador.

/** Lo de los alumnos y del dinero. */
const TABLAS_INTACTAS = [
  'alumnos',
  'cobros',
  'matriculas',
  'matricula_horarios',
  'asistencias',
  'inasistencias',
  'pagos',
  'cajas',
  'movimientos_caja',
  'cupos_por_hora',
  'clases',
  'clases_particulares',
];

describe('una marca de entrenador no toca nada de los alumnos (criterio 12)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;
  let contenido: string;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
    alumnoId = (await sembrarAlumno(esc, [esc.c1.id])).alumnoId;
    const token = tokenAleatorio();
    await fijarQr(esc.A.id, alumnoId, { token });
    contenido = `AQ1:${token}`;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function foto(tablas: readonly string[]): Promise<string> {
    const salida: Record<string, string[]> = {};
    for (const tabla of tablas) {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT row_to_json(t)::text AS fila FROM ${tabla} t WHERE academia_id = $1::uuid ORDER BY 1`,
        [esc.A.id],
        { academiaId: esc.A.id },
      );
      salida[tabla] = (rows as { fila: string }[]).map((f) => f.fila);
    }
    return JSON.stringify(salida);
  }

  it('leer, registrar a mano y anular no cambian las tablas de los alumnos ni del dinero', async () => {
    const antes = await foto(TABLAS_INTACTAS);

    const cookies = alas(ctx, esc, '17:05');
    const marcada = resultado(await leer(ctx, cookies.secretaria, esc.qr.e1));
    expect((await anular(ctx, cookies.secretaria, marcada.asistencia.id)).status).toBe(200);
    resultado(await manual(ctx, cookies.secretaria, { entrenadorId: esc.e1.id, claseId: esc.c1.id }));

    expect(await foto(TABLAS_INTACTAS)).toBe(antes);
  });

  it('la tarea que guarda las seguidas y las faltas de los entrenadores no gasta clases de nadie', async () => {
    resultado(await leer(ctx, alas(ctx, esc, '17:05').secretaria, esc.qr.e1));
    const sinFaltasDeAlumnos = TABLAS_INTACTAS.filter((tabla) => tabla !== 'inasistencias');
    const antes = await foto(sinFaltasDeAlumnos);

    await vuelta(ctx, enLima(LUNES, '20:00'));

    expect(await asistencias(esc.A.id)).toHaveLength(3);
    expect(await foto(sinFaltasDeAlumnos)).toBe(antes);
  });

  it('marcar a un alumno de la clase no marca a su entrenador', async () => {
    const respuesta = await ctx.http.post(
      '/api/asistencias/qr',
      { contenido, claveIdempotencia: randomUUID() },
      { cookie: alas(ctx, esc, '17:05').secretaria },
    );

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect(await asistencias(esc.A.id)).toEqual([]);
    expect(await faltas(esc.A.id)).toEqual([]);
  });
});
