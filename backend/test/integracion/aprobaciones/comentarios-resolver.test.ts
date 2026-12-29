// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { detallesDe, resumen } from '../../utilidades/escenario-evaluaciones';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  anularComentario,
  aprobarPropuesta,
  comentar,
  cookieDelAlumno041,
  cuerpoComentario,
  cuerpoMotivo,
  type Escenario041,
  exigirRutasDe041,
  exigirTablasDe041,
  insertarComentario,
  leerComentarios,
  leerComentariosDelPanel,
  leerComentariosDelPersonal,
  leerMisComentarios,
  rechazarPropuesta,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// Criterios 20 y 21 (críticos, P7, P-3).
//   - 20: `POST /api/aprobaciones/comentarios/{id}/aprobacion` y `/rechazo` (`{ motivo }`, de 3 a 200). Desde que se confirma, y no antes, lo ven el alumno y su apoderado, el personal y los entrenadores.
//   - 21: `POST /api/aprobaciones/comentarios/{id}/anulacion` con `{ motivo }`: deja de verse desde la siguiente petición para la familia, el personal y los demás entrenadores; su autor lo ve «Anulado», con el motivo. Uno pendiente, rechazado o ya anulado,
//     409 `SOLICITUD_YA_RESUELTA`. El entrenador no puede (403).
// Lecturas estrictas elegidas: el apoderado entra con la cuenta del alumno; «ver» es que el texto aparece en la respuesta de cada lectura (la spec no fija las claves de la lista del entrenador ni de la del personal); «Anulado» es el estado `ANULADA` en la lista del autor.

const TEXTO = 'Comentario Unico Zq: cuida la respiración';
const MOTIVO_RECHAZO = 'Motivo Unico de rechazo Zq';
const MOTIVO_ANULACION = 'Motivo Unico de anulación Zq';
const MAS_TARDE = enLima('2026-11-20', '09:00');

describe('confirmar, rechazar y anular comentarios (criterios 20 y 21)', () => {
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
  const fila = async () => (await leerComentarios(A(), { alumnoId: esc.x1.alumnoId }))[0]!;

  /** Quién ve qué: el texto de cada respuesta. */
  async function lecturas(instante?: Date) {
    const sesion = instante ? sesiones041(ctx, esc, instante) : s;
    const respuestas: Record<'alumno' | 'admin' | 'secretaria' | 'e2' | 'autor', RespuestaApi> = {
      alumno: await leerComentariosDelPanel(ctx, cookieDelAlumno041(esc.x1, instante)),
      admin: await leerComentariosDelPersonal(ctx, sesion.admin, esc.x1.alumnoId),
      secretaria: await leerComentariosDelPersonal(ctx, sesion.secretaria, esc.x1.alumnoId),
      e2: await leerMisComentarios(ctx, sesion.e2, esc.x1.alumnoId),
      autor: await leerMisComentarios(ctx, sesion.e1, esc.x1.alumnoId),
    };
    for (const [quien, respuesta] of Object.entries(respuestas)) {
      expect(respuesta.status, `${quien}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
    }
    return Object.fromEntries(Object.entries(respuestas).map(([quien, r]) => [quien, r.texto])) as Record<
      keyof typeof respuestas,
      string
    >;
  }
  const DEMAS = ['alumno', 'admin', 'secretaria', 'e2'] as const;

  async function escribir(): Promise<string> {
    const respuesta = await comentar(ctx, s.e1, esc.x1.alumnoId, cuerpoComentario({ texto: TEXTO }));
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    return (respuesta.body!['comentario'] as Objeto)['id'] as string;
  }

  describe('criterio 20: confirmar o rechazar', () => {
    it('criterio 20: pendiente, solo lo ve su autor; el alumno, el personal y los demás entrenadores no', async () => {
      await escribir();

      const vistas = await lecturas();

      expect(vistas.autor).toContain(TEXTO);
      expect(vistas.autor).toContain('PENDIENTE');
      for (const quien of DEMAS) expect(vistas[quien], quien).not.toContain(TEXTO);
    });

    it.each(['secretaria', 'admin'] as const)(
      'criterio 20: confirmado por la %s, responde { id, estado } y desde ahí lo ven todos',
      async (quien) => {
        const id = await escribir();
        const despues = sesiones041(ctx, esc, MAS_TARDE);

        const respuesta = await aprobarPropuesta(ctx, despues[quien], 'comentarios', id);

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        expect(respuesta.body).toEqual({ id, estado: 'CONFIRMADA' });
        const guardado = await fila();
        expect(guardado).toMatchObject({
          estado: 'CONFIRMADA',
          resuelta_por: quien === 'admin' ? esc.e.adminA.id : esc.e.secretariaA.id,
          texto: TEXTO,
          motivo_rechazo: null,
        });
        expect(guardado.resuelta_en?.toISOString()).toBe(MAS_TARDE.toISOString());
        const vistas = await lecturas(MAS_TARDE);
        for (const otro of [...DEMAS, 'autor'] as const) expect(vistas[otro], otro).toContain(TEXTO);
      },
    );

    it('criterio 20: rechazado, responde { id, estado } y nadie más que su autor, que lee el motivo, lo ve', async () => {
      const id = await escribir();

      const respuesta = await rechazarPropuesta(
        ctx,
        s.secretaria,
        'comentarios',
        id,
        cuerpoMotivo({ motivo: MOTIVO_RECHAZO }),
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.body).toEqual({ id, estado: 'RECHAZADA' });
      expect(await fila()).toMatchObject({
        estado: 'RECHAZADA',
        motivo_rechazo: MOTIVO_RECHAZO,
        resuelta_por: esc.e.secretariaA.id,
      });
      const vistas = await lecturas();
      expect(vistas.autor).toContain(TEXTO);
      expect(vistas.autor).toContain(MOTIVO_RECHAZO);
      for (const quien of DEMAS) {
        expect(vistas[quien], quien).not.toContain(TEXTO);
        expect(vistas[quien], quien).not.toContain(MOTIVO_RECHAZO);
      }
    });

    it.each([
      ['sin motivo', {}],
      ['con un motivo de 2 caracteres', { motivo: 'ab' }],
      ['con un motivo de 201 caracteres', { motivo: 'a'.repeat(201) }],
      ['con un motivo solo de espacios', { motivo: '       ' }],
      ['con otra clave de más', { motivo: 'No corresponde', texto: 'Otro texto' }],
    ])('criterio 20: rechazar %s es 400 SOLICITUD_INVALIDA y sigue PENDIENTE', async (_nombre, cuerpo) => {
      const id = await escribir();
      const antes = await instantanea();

      const respuesta = await rechazarPropuesta(ctx, s.secretaria, 'comentarios', id, cuerpo);

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toEqual(antes);
    });

    it.each([
      ['de 3 caracteres', 'abc'],
      ['de 200 caracteres', 'a'.repeat(200)],
    ])('criterio 20: un motivo %s se acepta', async (_nombre, motivo) => {
      const id = await escribir();

      const respuesta = await rechazarPropuesta(ctx, s.secretaria, 'comentarios', id, { motivo });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect((await fila()).motivo_rechazo).toBe(motivo);
    });
  });

  describe('criterio 21: anular uno confirmado', () => {
    const confirmado = () =>
      insertarComentario({
        academiaId: A(),
        alumnoId: esc.x1.alumnoId,
        entrenadorId: esc.E1.id,
        texto: TEXTO,
        estado: 'CONFIRMADA',
      });
    const anular = (cookie: string, id: string) =>
      anularComentario(ctx, cookie, id, cuerpoMotivo({ motivo: MOTIVO_ANULACION }));

    it.each(['secretaria', 'admin'] as const)(
      'criterio 21: anulado por la %s, deja de verse en la siguiente petición para todos menos su autor, que lo ve anulado con el motivo',
      async (quien) => {
        const id = await confirmado();
        const antes = await lecturas();
        for (const otro of [...DEMAS, 'autor'] as const) expect(antes[otro], `antes, ${otro}`).toContain(TEXTO);
        const resueltoAntes = await fila();
        const despues = sesiones041(ctx, esc, MAS_TARDE);

        const respuesta = await anular(despues[quien], id);

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        expect(respuesta.body).toEqual({ id, estado: 'ANULADA' });
        const guardado = await fila();
        expect(guardado).toMatchObject({
          estado: 'ANULADA',
          anulada_por: quien === 'admin' ? esc.e.adminA.id : esc.e.secretariaA.id,
          motivo_anulacion: MOTIVO_ANULACION,
          resuelta_por: resueltoAntes.resuelta_por,
          resuelta_en: resueltoAntes.resuelta_en,
          texto: TEXTO,
        });
        expect(guardado.anulada_en?.toISOString()).toBe(MAS_TARDE.toISOString());
        const vistas = await lecturas(MAS_TARDE);
        for (const otro of DEMAS) {
          expect(vistas[otro], otro).not.toContain(TEXTO);
          expect(vistas[otro], otro).not.toContain(MOTIVO_ANULACION);
        }
        expect(vistas.autor).toContain(TEXTO);
        expect(vistas.autor).toContain('ANULADA');
        expect(vistas.autor).toContain(MOTIVO_ANULACION);
      },
    );

    it.each(['PENDIENTE', 'RECHAZADA', 'ANULADA'] as const)(
      'criterio 21: anular uno %s responde 409 SOLICITUD_YA_RESUELTA y no escribe',
      async (estado) => {
        const id = await insertarComentario({
          academiaId: A(),
          alumnoId: esc.x1.alumnoId,
          entrenadorId: esc.E1.id,
          texto: TEXTO,
          estado,
        });
        const antes = await instantanea();

        const respuesta = await anular(s.secretaria, id);

        expect(resumen(respuesta), respuesta.texto.slice(0, 300)).toEqual([409, 'SOLICITUD_YA_RESUELTA']);
        if (estado === 'ANULADA') expect(detallesDe(respuesta)).toMatchObject({ estado });
        expect(await instantanea()).toEqual(antes);
      },
    );

    it('criterio 21: dos anulaciones a la vez: una 200 y otra 409', async () => {
      const id = await confirmado();

      const respuestas = await Promise.all([anular(s.secretaria, id), anular(s.admin, id)]);

      expect(respuestas.map((respuesta) => respuesta.status).sort()).toEqual([200, 409]);
      expect(resumen(respuestas.find((respuesta) => respuesta.status === 409)!)).toEqual([
        409,
        'SOLICITUD_YA_RESUELTA',
      ]);
    });

    it('criterio 21: ni el autor, ni otro entrenador, ni el alumno pueden anular: 403 SIN_PERMISO y sigue CONFIRMADA', async () => {
      const id = await confirmado();
      const antes = await instantanea();

      for (const [quien, cookie] of [
        ['autor', s.e1],
        ['otro entrenador', s.e2],
        ['alumno', cookieDelAlumno041(esc.x1)],
      ] as const) {
        const respuesta = await anular(cookie, id);
        expect(resumen(respuesta), quien).toEqual([403, 'SIN_PERMISO']);
      }

      expect(await instantanea()).toEqual(antes);
    });

    it.each([
      ['sin motivo', {}],
      ['con un motivo de 2 caracteres', { motivo: 'ab' }],
      ['con un motivo de 201 caracteres', { motivo: 'a'.repeat(201) }],
      ['con otra clave de más', { motivo: 'No corresponde', estado: 'CONFIRMADA' }],
    ])('criterio 21: anular %s es 400 SOLICITUD_INVALIDA y sigue CONFIRMADA', async (_nombre, cuerpo) => {
      const id = await confirmado();
      const antes = await instantanea();

      const respuesta = await anularComentario(ctx, s.secretaria, id, cuerpo);

      expect(resumen(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toEqual(antes);
    });
  });
});
