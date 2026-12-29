// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  detallesDe,
  type EstadoFoto,
  exigirModeloDe041b,
  multimediaDe,
  MULTIMEDIA_MAXIMO_POR_MES,
  sembrarFotosDelMes,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe } from '../../utilidades/escenario-panel';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { type Escenario041b, escenario041b } from '../../utilidades/fotos-041b';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 40 de la 041b (crítico, 014 DR-2): `PENDIENTE` cuenta en las 20 por alumno y mes, sumando a todos los autores; `RECHAZADA`, no. Con 19, dos entrenadores a la vez: una 201 y la otra 409.
// Cómo se prueba la carrera: la prueba retiene la fila del alumno (`SELECT … FOR UPDATE`, lo primero que bloquea toda escritura, DT-8 de la 014), comprueba que las dos subidas quedan esperando y recién entonces suelta.

describe('el límite del mes con pendientes (criterio 40 de la 041b)', () => {
  let ctx: AppCarnet;
  let e: Escenario041b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    e = await escenario041b(ctx);
    await exigirModeloDe041b();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.esc.e.A.id;
  const sembrar = (cantidad: number, estado: EstadoFoto, subidoPor: string = e.esc.E1.id) =>
    sembrarFotosDelMes(ctx, { academiaId: A(), alumnoId: e.x.alumnoId, subidoPor }, cantidad, { estado });
  const subir = (cookie: string): Promise<RespuestaApi> =>
    subirMultimedia(ctx, e.x.alumnoId, { cookie, plazoMs: 25_000 });
  const ocupadas = async () =>
    (await multimediaDe(A(), e.x.alumnoId)).filter((f) => ['SUBIENDO', 'PENDIENTE', 'VISIBLE'].includes(f.estado));

  async function limiteAlcanzado(cookie: string): Promise<void> {
    const respuesta = await subir(cookie);
    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
      409,
      'LIMITE_DE_MULTIMEDIA',
    ]);
    expect(detallesDe(respuesta)?.['maximo']).toBe(MULTIMEDIA_MAXIMO_POR_MES);
  }

  it('20 pendientes de dos entrenadores llenan el mes: ni un tercer entrenador ni el administrador suben más', async () => {
    await sembrar(12, 'PENDIENTE', e.esc.E1.id);
    await sembrar(8, 'PENDIENTE', e.esc.E2.id);

    await limiteAlcanzado(e.sesiones.e3);
    await limiteAlcanzado(e.sesiones.admin);

    expect(await ocupadas()).toHaveLength(20);
  });

  it('las aprobadas y las pendientes suman: 10 y 10 llenan el mes', async () => {
    await sembrar(10, 'VISIBLE');
    await sembrar(10, 'PENDIENTE', e.esc.E2.id);

    await limiteAlcanzado(e.sesiones.e1);
  });

  it('las rechazadas, eliminadas y descartadas no cuentan: con 19 ocupadas y muchas de esas se sube una más, y ya no otra', async () => {
    await sembrar(19, 'PENDIENTE');
    await sembrar(5, 'RECHAZADA');
    await sembrar(2, 'ELIMINADA');
    await sembrar(2, 'DESCARTADA');

    const respuesta = await subir(e.sesiones.e2);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    expect(await ocupadas()).toHaveLength(20);
    await limiteAlcanzado(e.sesiones.e1);
  });

  it('pendientes de otro mes no cuentan', async () => {
    await sembrarFotosDelMes(ctx, { academiaId: A(), alumnoId: e.x.alumnoId, subidoPor: e.esc.E1.id }, 20, {
      estado: 'PENDIENTE',
      mes: 10,
    });

    expect((await subir(e.sesiones.e1)).status).toBe(201);
  });

  it.each([
    ['dos entrenadores', () => [e.sesiones.e1, e.sesiones.e2]],
    ['un entrenador y el administrador', () => [e.sesiones.e3, e.sesiones.admin]],
  ] as const)('con 19 pendientes y %s a la vez: una 201 y la otra 409, y quedan 20', async (_nombre, cookies) => {
    await sembrar(19, 'PENDIENTE');

    const { resultados, todasEsperaron } = await conRetencion<RespuestaApi>({
      academiaId: A(),
      retener: retenerAlumno(A(), e.x.alumnoId),
      enviar: cookies().map((cookie) => () => subir(cookie)),
      liberar: 'COMMIT',
    });

    expect(todasEsperaron, 'las dos subidas debían quedar esperando la fila retenida').toBe(true);
    sinErroresDelServidor(resultados);
    expect(resultados.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(codigoDe(resultados.find((r) => r.status === 409)!)).toBe('LIMITE_DE_MULTIMEDIA');
    expect(await ocupadas()).toHaveLength(20);
  });
});
