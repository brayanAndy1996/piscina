// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, rutaCarnet } from '../../utilidades/escenario-carnet';
import { crearAlumnoDe012, OCTUBRE_012 } from '../../utilidades/escenario-entrenador';
import { solicitudesDe } from '../../utilidades/escenario-evaluaciones';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { abrirRetenedor, conLimite, observar } from '../../utilidades/planes-clases';
import {
  comentar,
  cuerpoComentario,
  cuerpoEvaluacion,
  cuerpoRecomendacion,
  type Escenario041,
  leerComentarios,
  leerPropuestas,
  recomendarNivel,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaMiAlumno,
  rutaMisComentarios,
  rutaRecomendar,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// 041a, criterio 2 (crítico; D-43, RN-05, D-23): con la sesión de E1, la ficha, las evaluaciones y los comentarios responden 200 para X1 y para X2 (alumno de E2,
// sin matrícula en M, con la mensualidad vencida, o con la renovación en verificación). Responden 404 `NO_ENCONTRADO`, con el cuerpo de la 008 e idéntico byte a
// byte, para un id que no es UUID, uno que no existe, uno de B, un `CLIENTE` y un `INACTIVO`. Las escrituras de los criterios 12, 17 y 19 deciden con la misma
// función, dentro de su transacción. Los agregados del criterio 3 de la 012 (`?entrenadorId=`, cabeceras, cuerpo) no cambian nada.
// Cada 404 va junto a su control (la misma ruta responde 200 con un alumno visible): sin él, una ruta que todavía no existe pasaría por casualidad.

describe('a quién ve el entrenador (041a, criterio 2)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let sesiones: ReturnType<typeof sesiones041>;
  let sinMatriculaEnM: AlumnoDeAsistencia;
  let renovacionEnVerificacion: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    sinMatriculaEnM = await crearAlumnoDe012(esc, {
      claseIds: [esc.c2.id],
      nombres: 'Mateo',
      apellidos: 'SinMatriculaZq',
      mes: OCTUBRE_012,
      matricula: 'FINALIZADA',
    });
    renovacionEnVerificacion = await crearAlumnoDe012(esc, {
      claseIds: [esc.c2.id],
      nombres: 'Renata',
      apellidos: 'EnVerificacionZq',
      matricula: 'EN_VERIFICACION',
      estadoDelAlumno: 'ALUMNO_VENCIDO',
    });
    sesiones = sesiones041(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, cookie = sesiones.e1) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });

  const LECTURAS = [
    ['la ficha', rutaMiAlumno],
    ['las evaluaciones', rutaEvaluaciones],
    ['los comentarios', rutaMisComentarios],
  ] as const;

  /** Los cinco casos que no existen para el entrenador. */
  const noVisibles = (): [string, string][] => [
    ['un id que no es UUID', 'no-es-un-uuid'],
    ['un id que no existe', randomUUID()],
    ['un alumno de B', esc.xB.alumnoId],
    ['un CLIENTE', esc.cliente.alumnoId],
    ['un INACTIVO', esc.inactivo.alumnoId],
  ];

  /** El cuerpo del 404 de la 008 (el del carnet de un alumno inexistente, pedido por recepción). */
  async function cuerpoDeLa008(): Promise<string> {
    const respuesta = await pedir(rutaCarnet(randomUUID()), sesiones.secretaria);
    expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
    return respuesta.texto;
  }

  describe.each(LECTURAS)('%s (GET)', (_nombre, ruta) => {
    it('200 para X1 y para X2: alumno de E2, sin entrenador, sin matrícula en M, con la mensualidad vencida y con la renovación en verificación', async () => {
      const visibles: [string, string][] = [
        ['X1, de su clase', esc.x1.alumnoId],
        ['X2, de E2', esc.x2.alumnoId],
        ['sin entrenador asignado', esc.sinEntrenador.alumnoId],
        ['sin matrícula en M', sinMatriculaEnM.alumnoId],
        ['con la mensualidad vencida', esc.vencido.alumnoId],
        ['con la renovación en verificación', renovacionEnVerificacion.alumnoId],
      ];

      const estados: [string, number][] = [];
      for (const [nombre, id] of visibles) estados.push([nombre, (await pedir(ruta(id))).status]);

      expect(estados).toEqual(visibles.map(([nombre]) => [nombre, 200]));
    });

    it('404 NO_ENCONTRADO, idéntico byte a byte al de la 008, para un id que no es UUID, uno inexistente, uno de B, un CLIENTE y un INACTIVO (y 200 para X2 como control)', async () => {
      const control = await pedir(ruta(esc.x2.alumnoId));
      expect(control.status, `control: X2 debe responder 200: ${control.texto.slice(0, 300)}`).toBe(200);
      const de008 = await cuerpoDeLa008();

      for (const [nombre, id] of noVisibles()) {
        const respuesta = await pedir(ruta(id));

        expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
        expect(respuesta.texto, nombre).toBe(de008);
      }
    });

    it('`?entrenadorId=`, `?academiaId=`, cabeceras y un cuerpo en el GET no cambian nada: ni el 200 de X2 ni el 404 de B', async () => {
      const agregados = `?entrenadorId=${esc.E2.id}&academiaId=${esc.e.B.id}&usuarioId=${esc.E2.id}&alumnoId=${esc.x1.alumnoId}`;
      const extras = {
        headers: { 'x-entrenador-id': esc.E2.id, 'x-academia-id': esc.e.B.id, 'x-usuario-id': esc.E2.id },
        cuerpo: { entrenadorId: esc.E2.id, academiaId: esc.e.B.id },
      };
      for (const [etiqueta, id, esperado] of [
        ['X2', esc.x2.alumnoId, 200],
        ['el alumno de B', esc.xB.alumnoId, 404],
      ] as const) {
        const sin = await pedir(ruta(id));
        const conConsulta = await pedir(`${ruta(id)}${agregados}`);
        const conTodo = await pedirCrudo(ctx.app, 'GET', ruta(id), { cookie: sesiones.e1, ...extras });

        expect(sin.status, `${etiqueta}: ${sin.texto.slice(0, 200)}`).toBe(esperado);
        expect([conConsulta.status, conConsulta.texto], etiqueta).toEqual([esperado, sin.texto]);
        expect([conTodo.status, conTodo.texto], etiqueta).toEqual([esperado, sin.texto]);
      }
    });
  });

  describe('las escrituras deciden con la misma regla', () => {
    const ESCRITURAS = [
      ['PUT evaluación', 'PUT', rutaEvaluacion, () => cuerpoEvaluacion()],
      ['POST recomendación de nivel', 'POST', rutaRecomendar, () => cuerpoRecomendacion()],
      ['POST comentario', 'POST', rutaMisComentarios, () => cuerpoComentario()],
    ] as const;

    it.each(ESCRITURAS)(
      '%s: 404 idéntico al de la 008 para los cinco casos, sin escribir nada en ninguna de las dos academias',
      async (_nombre, metodo, ruta, cuerpo) => {
        const de008 = await cuerpoDeLa008();
        // Control: la misma ruta, con X2, se acepta (200 o 201). Sin él, una ruta inexistente daría 404 por casualidad.
        const control = await ctx.http.enviar(metodo, ruta(esc.x2.alumnoId), { cookie: sesiones.e1, cuerpo: cuerpo() });
        expect([200, 201], `control con X2: ${control.texto.slice(0, 300)}`).toContain(control.status);
        const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

        for (const [nombre, id] of noVisibles()) {
          const respuesta = await ctx.http.enviar(metodo, ruta(id), { cookie: sesiones.e1, cuerpo: cuerpo() });

          expect(
            [respuesta.status, respuesta.texto],
            `${nombre}: ${respuesta.status} ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([404, de008]);
        }

        expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]), 'un 404 no escribe nada').toEqual(antes);
      },
    );

    it('las tres se aceptan para un alumno de otro entrenador, sin entrenador y vencido, y las firma E1 aunque la dirección lleve el id de E2', async () => {
      for (const [nombre, id] of [
        ['X2', esc.x2.alumnoId],
        ['sin entrenador', esc.sinEntrenador.alumnoId],
        ['vencido', esc.vencido.alumnoId],
      ] as const) {
        const evaluacion = await ctx.http.enviar(
          'PUT',
          `${rutaEvaluacion(id)}?entrenadorId=${esc.E2.id}&academiaId=${esc.e.B.id}`,
          { cookie: sesiones.e1, cuerpo: cuerpoEvaluacion(), headers: { 'x-entrenador-id': esc.E2.id } },
        );
        const recomendacion = await recomendarNivel(ctx, sesiones.e1, id);
        const comentario = await comentar(ctx, sesiones.e1, id);

        expect(evaluacion.status, `${nombre}, evaluación: ${evaluacion.texto.slice(0, 300)}`).toBe(200);
        expect(recomendacion.status, `${nombre}, recomendación: ${recomendacion.texto.slice(0, 300)}`).toBe(201);
        expect(comentario.status, `${nombre}, comentario: ${comentario.texto.slice(0, 300)}`).toBe(201);
        expect(
          (await leerPropuestas(esc.e.A.id, { alumnoId: id })).map((fila) => fila.entrenador_id),
          nombre,
        ).toEqual([esc.E1.id]);
        expect(
          (await leerComentarios(esc.e.A.id, { alumnoId: id })).map((fila) => fila.entrenador_id),
          nombre,
        ).toEqual([esc.E1.id]);
      }
    });

    it.each(ESCRITURAS)(
      '%s: decide dentro de su transacción (el alumno pasa a INACTIVO mientras la petición espera su fila: 404 y no escribe)',
      async (_nombre, metodo, ruta, cuerpo) => {
        const retenedor = await abrirRetenedor(esc.e.A.id);
        try {
          await retenedor.consultar(
            'SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE',
            [esc.e.A.id, esc.x2.alumnoId],
          );
          await retenedor.consultar(
            `UPDATE alumnos SET estado = 'INACTIVO'::estado_alumno WHERE academia_id = $1::uuid AND id = $2::uuid`,
            [esc.e.A.id, esc.x2.alumnoId],
          );
          const peticion = observar(
            ctx.http.enviar(metodo, ruta(esc.x2.alumnoId), { cookie: sesiones.e1, cuerpo: cuerpo() }),
          );
          const limite = Date.now() + 15_000;
          while (!peticion.terminada() && (await retenedor.sesionesEsperando()) < 1) {
            if (Date.now() > limite) throw new Error('La petición ni respondió ni quedó esperando la fila del alumno.');
            await new Promise((resolver) => setTimeout(resolver, 5));
          }
          expect(peticion.terminada(), 'la escritura espera la fila del alumno antes de decidir').toBe(false);
          await retenedor.liberar('COMMIT');
          const respuesta = await conLimite(peticion.resultado, 'La petición no respondió tras soltar la fila.');

          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        } finally {
          await retenedor.liberar('ROLLBACK');
        }
        expect(await leerPropuestas(esc.e.A.id, { alumnoId: esc.x2.alumnoId })).toEqual([]);
        expect(await leerComentarios(esc.e.A.id, { alumnoId: esc.x2.alumnoId })).toEqual([]);
        expect(await solicitudesDe(esc.e.A.id, esc.x2.alumnoId)).toEqual([]);
      },
    );
  });
});
