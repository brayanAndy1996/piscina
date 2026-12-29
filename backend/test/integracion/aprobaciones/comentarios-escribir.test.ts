// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { resumen, sinTablas } from '../../utilidades/escenario-evaluaciones';
import { instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  AHORA_012,
  comentar,
  cuerpoComentario,
  type Escenario041,
  exigirRutasDe041,
  exigirTablasDe041,
  insertarComentario,
  leerComentarios,
  rutaMisComentarios,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// Criterio 19 (crítico, D-43): `POST /api/mis-alumnos/{id}/comentarios` con `{ texto, claveIdempotencia }` (de 3 a 1 000 caracteres, en una línea como las observaciones, D-32) crea un comentario `PENDIENTE` y responde 201 con `{ comentario }`;
// la misma clave con el mismo alumno y texto, 200 con el mismo; con otro alumno u otro texto, 409 `CLAVE_YA_USADA`. Con 10 pendientes de E1 en ese alumno, 409 `LIMITE_DE_COMENTARIOS`. No se edita: se escribe otro. No audita.
// Lecturas estrictas elegidas: del `comentario` de la respuesta se miran `id`, `texto` y `estado` (la spec no fija las demás claves); el texto se guarda recortado; la clave es única por entrenador (otro entrenador puede usar la misma); el reintento de una clave ya usada responde 200 aunque E1 ya tenga 10 pendientes.

const TEXTO = 'Comentario Unico Zq: cuida la respiración';

describe('el entrenador escribe un comentario (criterio 19)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let s: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    s = sesiones041(ctx, esc);
    await exigirTablasDe041();
    exigirRutasDe041(ctx.app);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const comentariosDe = (alumnoId: string) => leerComentarios(A(), { alumnoId });
  const comentarioDe = (respuesta: RespuestaApi, estado: number) => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(estado);
    return respuesta.body!['comentario'] as Objeto;
  };
  const cuerpo = (sobre: Objeto = {}) => cuerpoComentario({ texto: TEXTO, ...sobre });

  /** `cantidad` comentarios de `entrenadorId` sobre el alumno en el estado dado. */
  async function sembrarVarios(
    cantidad: number,
    alumnoId: string,
    entrenadorId: string,
    estado: 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA' | 'ANULADA' = 'PENDIENTE',
  ): Promise<void> {
    for (let i = 0; i < cantidad; i++) {
      await insertarComentario({ academiaId: A(), alumnoId, entrenadorId, estado, texto: `Sembrado ${estado} ${i}` });
    }
  }

  describe('queda pendiente', () => {
    it('criterio 19: responde 201 con el comentario en PENDIENTE y solo cambia comentarios_alumno (no audita)', async () => {
      const antes = await instantanea();
      const enviado = cuerpo({ texto: `   ${TEXTO}   ` });

      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, enviado);

      const comentario = comentarioDe(respuesta, 201);
      expect(Object.keys(respuesta.body!)).toEqual(['comentario']);
      expect(comentario).toMatchObject({ texto: TEXTO, estado: 'PENDIENTE' });
      const despues = await instantanea();
      expect(sinTablas(despues, ['comentarios_alumno'])).toEqual(sinTablas(antes, ['comentarios_alumno']));
      const filas = await comentariosDe(esc.x1.alumnoId);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        id: comentario['id'],
        entrenador_id: esc.E1.id,
        texto: TEXTO,
        estado: 'PENDIENTE',
        clave_idempotencia: enviado['claveIdempotencia'],
        resuelta_por: null,
        anulada_por: null,
      });
      expect(filas[0]!.creado_en.toISOString()).toBe(AHORA_012.toISOString());
    });

    it.each(['x2', 'sinEntrenador', 'vencido'] as const)(
      'criterio 19: también para %s (un alumno visible que no es de sus clases): 201',
      async (cual) => {
        const respuesta = await comentar(ctx, s.e1, esc[cual].alumnoId, cuerpo());

        comentarioDe(respuesta, 201);
        expect((await comentariosDe(esc[cual].alumnoId)).map((fila) => [fila.entrenador_id, fila.estado])).toEqual([
          [esc.E1.id, 'PENDIENTE'],
        ]);
      },
    );

    it('criterio 19: para un CLIENTE, un INACTIVO, un alumno de B, uno que no existe o un id que no es UUID responde 404 NO_ENCONTRADO sin escribir', async () => {
      const antes = await instantanea();

      for (const id of [esc.cliente.alumnoId, esc.inactivo.alumnoId, esc.xB.alumnoId, randomUUID(), 'no-es-uuid']) {
        const respuesta = await comentar(ctx, s.e1, id, cuerpo());
        expect(resumen(respuesta), id).toEqual([404, 'NO_ENCONTRADO']);
      }

      expect(await instantanea()).toEqual(antes);
    });

    it('criterio 19: no se edita: PUT, PATCH y DELETE de un comentario son 404 y no cambian nada; escribir otro crea otra fila', async () => {
      const primero = comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo()), 201);
      const antes = await instantanea();

      for (const metodo of ['PUT', 'PATCH', 'DELETE'] as const) {
        const respuesta = await pedirCrudo(
          ctx.app,
          metodo,
          `${rutaMisComentarios(esc.x1.alumnoId)}/${primero['id'] as string}`,
          { cookie: s.e1, cuerpo: { texto: 'Editado' } },
        );
        expect(respuesta.status, metodo).toBe(404);
      }
      expect(await instantanea()).toEqual(antes);

      const segundo = comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo()), 201);
      expect(segundo['id']).not.toBe(primero['id']);
      expect(await comentariosDe(esc.x1.alumnoId)).toHaveLength(2);
    });
  });

  describe('el texto', () => {
    it.each([
      ['de 2 caracteres', 'ab'],
      ['de 1 001 caracteres', 'a'.repeat(1001)],
      ['solo con espacios', '        '],
      ['con un salto de línea', 'Primera línea\nsegunda línea'],
      ['con un carácter de control', 'Hola\u0000mundo'],
      ['con un control de dirección del texto', 'Hola \u202E mundo'],
    ])('criterio 19: un texto %s es 400 SOLICITUD_INVALIDA y no escribe', async (_nombre, texto) => {
      const antes = await instantanea();

      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo({ texto }));

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toEqual(antes);
    });

    it.each([
      ['de 3 caracteres', 'Uno'],
      ['de 1 000 caracteres', 'a'.repeat(1000)],
      ['con tildes, ñ y signos', '¡Mejoró muchísimo este año, señor!'],
    ])('criterio 19: un texto %s se acepta y se guarda igual', async (_nombre, texto) => {
      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo({ texto }));

      expect(comentarioDe(respuesta, 201)['texto']).toBe(texto);
      expect((await comentariosDe(esc.x1.alumnoId))[0]?.texto).toBe(texto);
    });

    it.each([
      ['sin claveIdempotencia', { claveIdempotencia: undefined }],
      ['sin texto', { texto: undefined }],
      ['con estado de más', { estado: 'CONFIRMADA' }],
      ['con entrenadorId de más', { entrenadorId: randomUUID() }],
    ])('criterio 19: un cuerpo %s es 400 SOLICITUD_INVALIDA y no escribe', async (_nombre, sobre) => {
      const antes = await instantanea();

      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo(sobre));

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('la clave de idempotencia', () => {
    it('criterio 19: la misma clave con el mismo alumno y texto responde 200 con el mismo comentario y no crea otro (también con espacios de más)', async () => {
      const enviado = cuerpo();
      const primero = comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, enviado), 201);
      const antes = await instantanea();

      for (const otro of [enviado, { ...enviado, texto: `  ${TEXTO} ` }]) {
        const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, otro);
        expect(comentarioDe(respuesta, 200)['id']).toBe(primero['id']);
      }

      expect(await instantanea()).toEqual(antes);
    });

    it('criterio 19: el reintento de un comentario ya confirmado responde 200 con el mismo y no crea otro', async () => {
      const clave = randomUUID();
      const id = await insertarComentario({
        academiaId: A(),
        alumnoId: esc.x1.alumnoId,
        entrenadorId: esc.E1.id,
        texto: TEXTO,
        estado: 'CONFIRMADA',
        claveIdempotencia: clave,
      });
      const antes = await instantanea();

      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo({ claveIdempotencia: clave }));

      expect(comentarioDe(respuesta, 200)['id']).toBe(id);
      expect(await instantanea()).toEqual(antes);
    });

    it.each([
      ['con otro texto', (x1: string) => ({ alumnoId: x1, texto: 'Otro texto distinto' })],
      ['para otro alumno', (_x1: string, x2: string) => ({ alumnoId: x2, texto: TEXTO })],
    ])('criterio 19: la misma clave %s responde 409 CLAVE_YA_USADA y no escribe', async (_nombre, caso) => {
      const enviado = cuerpo();
      comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, enviado), 201);
      const antes = await instantanea();
      const { alumnoId, texto } = caso(esc.x1.alumnoId, esc.x2.alumnoId);

      const respuesta = await comentar(ctx, s.e1, alumnoId, { ...enviado, texto });

      expect(resumen(respuesta)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantanea()).toEqual(antes);
    });

    it('criterio 19: la clave es de cada entrenador: E2 con la misma clave crea el suyo', async () => {
      const enviado = cuerpo();
      const deE1 = comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, enviado), 201);

      const deE2 = comentarioDe(await comentar(ctx, s.e2, esc.x1.alumnoId, enviado), 201);

      expect(deE2['id']).not.toBe(deE1['id']);
      expect((await comentariosDe(esc.x1.alumnoId)).map((fila) => fila.entrenador_id).sort()).toEqual(
        [esc.E1.id, esc.E2.id].sort(),
      );
    });

    it('criterio 19: dos envíos a la vez con la misma clave (doble clic): un 201 y un 200 con el mismo comentario, una sola fila', async () => {
      const enviado = cuerpo();

      const respuestas = await Promise.all([
        comentar(ctx, s.e1, esc.x1.alumnoId, enviado),
        comentar(ctx, s.e1, esc.x1.alumnoId, enviado),
      ]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((respuesta) => respuesta.status).sort()).toEqual([200, 201]);
      const ids = respuestas.map((respuesta) => (respuesta.body!['comentario'] as Objeto)['id']);
      expect(new Set(ids).size).toBe(1);
      expect(await comentariosDe(esc.x1.alumnoId)).toHaveLength(1);
    });

    it('criterio 19: la misma clave a la vez para dos alumnos: un 201 y un 409 CLAVE_YA_USADA, sin errores del servidor y una sola fila', async () => {
      const enviado = cuerpo();

      const respuestas = await Promise.all([
        comentar(ctx, s.e1, esc.x1.alumnoId, enviado),
        comentar(ctx, s.e1, esc.x2.alumnoId, enviado),
      ]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((respuesta) => respuesta.status).sort()).toEqual([201, 409]);
      expect(resumen(respuestas.find((respuesta) => respuesta.status === 409)!)).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await leerComentarios(A(), { entrenadorId: esc.E1.id })).toHaveLength(1);
    });
  });

  describe('como mucho 10 pendientes de un entrenador por alumno', () => {
    it('criterio 19: con 10 pendientes de E1 en ese alumno, el siguiente es 409 LIMITE_DE_COMENTARIOS y no escribe', async () => {
      await sembrarVarios(10, esc.x1.alumnoId, esc.E1.id);
      const antes = await instantanea();

      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo());

      expect(resumen(respuesta)).toEqual([409, 'LIMITE_DE_COMENTARIOS']);
      expect(await instantanea()).toEqual(antes);
    });

    it('criterio 19: con 9 pendientes el décimo entra (201) y el undécimo no', async () => {
      await sembrarVarios(9, esc.x1.alumnoId, esc.E1.id);

      comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo()), 201);
      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo());

      expect(resumen(respuesta)).toEqual([409, 'LIMITE_DE_COMENTARIOS']);
      expect(await comentariosDe(esc.x1.alumnoId)).toHaveLength(10);
    });

    it('criterio 19: solo cuentan las pendientes de E1 en ese alumno: no las resueltas o anuladas, ni las de E2, ni las de otro alumno', async () => {
      await sembrarVarios(9, esc.x1.alumnoId, esc.E1.id);
      await sembrarVarios(3, esc.x1.alumnoId, esc.E1.id, 'CONFIRMADA');
      await sembrarVarios(3, esc.x1.alumnoId, esc.E1.id, 'RECHAZADA');
      await sembrarVarios(2, esc.x1.alumnoId, esc.E1.id, 'ANULADA');
      await sembrarVarios(10, esc.x1.alumnoId, esc.E2.id);
      await sembrarVarios(10, esc.x2.alumnoId, esc.E1.id);

      comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo()), 201);
    });

    it('criterio 19: con 10 pendientes, reintentar una clave ya usada responde 200 con el mismo', async () => {
      await sembrarVarios(9, esc.x1.alumnoId, esc.E1.id);
      const enviado = cuerpo();
      const decimo = comentarioDe(await comentar(ctx, s.e1, esc.x1.alumnoId, enviado), 201);

      const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, enviado);

      expect(comentarioDe(respuesta, 200)['id']).toBe(decimo['id']);
    });

    it('criterio 19: con 9 pendientes, cinco envíos a la vez con claves distintas: entra uno solo y los otros son 409', async () => {
      await sembrarVarios(9, esc.x1.alumnoId, esc.E1.id);

      const respuestas = await Promise.all(
        Array.from({ length: 5 }, () => comentar(ctx, s.e1, esc.x1.alumnoId, cuerpo())),
      );

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((respuesta) => respuesta.status).sort()).toEqual([201, 409, 409, 409, 409]);
      expect(await comentariosDe(esc.x1.alumnoId)).toHaveLength(10);
    });
  });
});
