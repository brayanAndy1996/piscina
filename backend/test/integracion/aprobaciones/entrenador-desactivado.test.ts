import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { codigoDe } from '../../utilidades/escenario-panel';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  aprobarPropuesta,
  comentar,
  enviarEvaluacion,
  type Escenario041,
  insertarComentario,
  insertarPropuestaEvaluacion,
  leerBandeja,
  leerComentarios,
  leerComentariosDelPersonal,
  leerFicha,
  leerPropuestas,
  rechazarPropuesta,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// Criterio 31 de la 041a (prueba obligatoria, 002): con pendientes de E1, el administrador lo desactiva: E1 recibe 401; sus propuestas siguen en la bandeja con su nombre y se aprueban o rechazan igual; lo confirmado
// sigue visible. Una propuesta suya que se envía a la vez que la desactivación, o se guarda antes o es 401.

describe('un entrenador desactivado (criterio 31 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let s: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    s = sesiones041(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const deE1 = () => ({ academiaId: A(), alumnoId: esc.x1.alumnoId, entrenadorId: esc.E1.id });
  const desactivar = () => ctx.http.post(`/api/usuarios/${esc.E1.id}/desactivar`, undefined, { cookie: s.admin });

  it('recibe 401 y lo suyo sigue en la bandeja con su nombre, se resuelve igual y lo confirmado sigue visible', async () => {
    const evaluacion = await insertarPropuestaEvaluacion(deE1());
    const comentario = await insertarComentario(deE1());
    await insertarComentario({ ...deE1(), estado: 'CONFIRMADA', texto: 'ConfirmadoAntesZq' });
    expect((await desactivar()).status).toBe(200);

    const ficha = await leerFicha(ctx, s.e1, esc.x1.alumnoId);
    const envio = await comentar(ctx, s.e1, esc.x1.alumnoId);
    expect([ficha.status, envio.status]).toEqual([401, 401]);

    const bandeja = await leerBandeja(ctx, s.secretaria);
    expect(bandeja.status, bandeja.texto.slice(0, 300)).toBe(200);
    const pendientes = bandeja.body!['pendientes'] as { id: string; entrenador: { apellidos: string } }[];
    expect(pendientes.map((una) => una.id).sort()).toEqual([evaluacion, comentario].sort());
    for (const una of pendientes) expect(una.entrenador.apellidos).toBe(esc.E1.apellidos);

    expect((await aprobarPropuesta(ctx, s.secretaria, 'evaluaciones', evaluacion)).status).toBe(200);
    expect((await rechazarPropuesta(ctx, s.secretaria, 'comentarios', comentario)).status).toBe(200);
    const delPersonal = await leerComentariosDelPersonal(ctx, s.secretaria, esc.x1.alumnoId);
    expect(delPersonal.texto).toContain('ConfirmadoAntesZq');
  });

  it.each([
    ['la evaluación', () => enviarEvaluacion(ctx, s.e1, esc.x1.alumnoId)],
    ['un comentario', () => comentar(ctx, s.e1, esc.x1.alumnoId)],
  ])('%s que se envía mientras se le desactiva es 401 y no escribe', async (_nombre, enviar) => {
    const { resultados, todasEsperaron } = await conRetencion<RespuestaApi>({
      academiaId: A(),
      retener: async (retenedor) => {
        await retenedor.consultar(
          `UPDATE usuarios SET estado = 'INACTIVO'::estado_usuario WHERE academia_id = $1::uuid AND id = $2::uuid`,
          [A(), esc.E1.id],
        );
      },
      enviar: [enviar],
      liberar: 'COMMIT',
    });

    expect(todasEsperaron, 'la petición debía esperar la fila del entrenador').toBe(true);
    const [respuesta] = resultados as [RespuestaApi];
    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([401, 'NO_AUTENTICADO']);
    expect(await leerPropuestas(A())).toEqual([]);
    expect(await leerComentarios(A())).toEqual([]);
  });
});
