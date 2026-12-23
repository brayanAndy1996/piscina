// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  rutaProgresoDelPersonal,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  cuerpoEvaluacion,
  enviarEvaluacion,
  insertarComentario,
  insertarPropuestaEvaluacion,
  rutaComentariosDelPersonal,
  rutaRechazoDe,
  leerPropuestas,
} from '../../utilidades/propuestas-041';
import { exigirRutas, permisoDeLaRuta } from '../../utilidades/propuestas-041-d';
import { crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 28 de la 041a (crítico, P7): `GET /api/alumnos/{id}/progreso` no cambia (lo confirmado y todas las recomendaciones). `GET /api/alumnos/{id}/comentarios` (`VER_FICHA_ALUMNO` en `TODO`) trae los
// confirmados con su `id`, para anularlos; `ENTRENADOR` y `ALUMNO`, 403. Lo pendiente está en la bandeja.
// Lectura elegida: `{ comentarios: [{ id, texto, … }] }`.

describe('lo que ve recepción (criterio 28 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Renata', apellidos: 'RecepcionZq' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const deE1 = () => ({ academiaId: A(), alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
  const pedir = (ruta: string, cookie: string | undefined = sesiones.secretaria) =>
    pedirCrudo(ctx.app, 'GET', ruta, { cookie });
  const exigir = () => exigirRutas(ctx.app, [['GET', '/api/alumnos/:p/comentarios']]);
  const comentariosDe = (respuesta: Awaited<ReturnType<typeof pedir>>) => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return (respuesta.body as unknown as { comentarios: { id: string; texto: string }[] }).comentarios;
  };

  it('el progreso no cambia ni un byte al enviar, reemplazar o rechazar evaluaciones y comentarios', async () => {
    await crearEvaluacionSembrada(A(), deE1(), { nivel_crol: 'BASICO', observaciones: 'ConfirmadaZq' });
    await crearRecomendacionPendiente(A(), deE1(), { motivo: 'MotivoVisibleDeRecepcionZq' });
    const antes = (await pedir(rutaProgresoDelPersonal(alumno.alumnoId))).texto;
    expect(antes).toContain('ConfirmadaZq');
    expect(antes).toContain('MotivoVisibleDeRecepcionZq');
    const sinCambios = async (paso: string) =>
      expect((await pedir(rutaProgresoDelPersonal(alumno.alumnoId))).texto, paso).toBe(antes);

    for (const observaciones of ['PendienteNuevaZq', 'PendienteOtraZq']) {
      const respuesta = await enviarEvaluacion(
        ctx,
        sesiones.e1,
        alumno.alumnoId,
        cuerpoEvaluacion({ crol: 'AVANZADO', observaciones }),
      );
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      await sinCambios(`enviar ${observaciones}`);
    }
    await insertarComentario(deE1());
    await sinCambios('un comentario pendiente');
    const pendiente = (await leerPropuestas(A(), { alumnoId: alumno.alumnoId })).find((p) => p.estado === 'PENDIENTE');
    const rechazo = await pedirCrudo(ctx.app, 'POST', rutaRechazoDe('evaluaciones', pendiente!.id), {
      cookie: sesiones.secretaria,
      cuerpo: { motivo: 'Revisar la medición' },
    });
    expect(rechazo.status, rechazo.texto.slice(0, 300)).toBe(200);
    await sinCambios('rechazar la evaluación');
  });

  it('el progreso muestra lo confirmado y todas las recomendaciones, sin las propuestas sin confirmar', async () => {
    await insertarPropuestaEvaluacion({
      ...deE1(),
      estado: 'RECHAZADA',
      campos: { observaciones: 'NoRechazadaZq' },
      motivoRechazo: 'NoMotivoZq',
    });
    await insertarPropuestaEvaluacion({ ...deE1(), campos: { observaciones: 'NoConfirmadaZq' } });
    await crearRecomendacionPendiente(A(), deE1(), { motivo: 'SiRecomendacionZq' });

    const respuesta = await pedir(rutaProgresoDelPersonal(alumno.alumnoId), sesiones.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.texto).toContain('SiRecomendacionZq');
    expect(respuesta.body?.['evaluaciones']).toEqual([]);
    expect(respuesta.body?.['estilos']).toEqual({ crol: null, espalda: null, pecho: null, mariposa: null });
    sinNinguno(respuesta.texto, ['NoConfirmadaZq', 'NoRechazadaZq', 'NoMotivoZq'], 'progreso de recepción');
  });

  it.each([
    ['la secretaria', () => sesiones.secretaria],
    ['el administrador', () => sesiones.admin],
  ])('%s ve los comentarios confirmados con su id, de cualquier entrenador, y nada más', async (_quien, cookie) => {
    exigir();
    const deE2 = { academiaId: A(), alumnoId: alumno.alumnoId, entrenadorId: esc.E2.id };
    const uno = await insertarComentario({ ...deE1(), estado: 'CONFIRMADA', texto: 'ConfirmadoDeE1Zq' });
    const dos = await insertarComentario({ ...deE2, estado: 'CONFIRMADA', texto: 'ConfirmadoDeE2Zq' });
    for (const estado of ['PENDIENTE', 'RECHAZADA', 'ANULADA'] as const) {
      await insertarComentario({ ...deE1(), estado, texto: `Oculto${estado}Zq` });
    }
    const otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1b.id] });
    await insertarComentario({ ...deE1(), alumnoId: otro.alumnoId, estado: 'CONFIRMADA', texto: 'DeOtroAlumnoZq' });

    const respuesta = await pedir(rutaComentariosDelPersonal(alumno.alumnoId), cookie());

    const lista = comentariosDe(respuesta);
    expect(lista.map((c) => [c.id, c.texto]).sort()).toEqual(
      [
        [uno, 'ConfirmadoDeE1Zq'],
        [dos, 'ConfirmadoDeE2Zq'],
      ].sort(),
    );
    sinNinguno(respuesta.texto, ['OcultoPENDIENTE', 'OcultoRECHAZADA', 'OcultoANULADA', 'DeOtroAlumnoZq'], 'recepción');
  });

  it('un alumno que no existe, de otra academia o que no es un UUID es 404, sin datos', async () => {
    exigir();
    const entrenadorB = await crearUsuarioDePrueba({ academiaId: esc.e.B.id, rol: 'ENTRENADOR' });
    const deB = await crearAlumnoDe012(esc, { claseIds: [esc.e.lunesB.id], academia: 'B' });
    await insertarComentario({
      academiaId: esc.e.B.id,
      alumnoId: deB.alumnoId,
      entrenadorId: entrenadorB.id,
      estado: 'CONFIRMADA',
      texto: 'DeLaAcademiaBZq',
    });

    for (const id of [randomUUID(), 'no-es-un-uuid', deB.alumnoId]) {
      const respuesta = await pedir(rutaComentariosDelPersonal(id));

      expect([respuesta.status, codigoDe(respuesta)], id).toEqual([404, 'NO_ENCONTRADO']);
      expect(respuesta.texto).not.toContain('DeLaAcademiaBZq');
    }
  });

  it('es VER_FICHA_ALUMNO: el entrenador y el alumno reciben 403 SIN_PERMISO, también con un alumno suyo y sus comentarios', async () => {
    exigir();
    await insertarComentario({ ...deE1(), estado: 'CONFIRMADA', texto: 'NoParaElEntrenadorZq' });

    expect(permisoDeLaRuta(ctx.app, 'GET', '/api/alumnos/:p/comentarios')).toBe('VER_FICHA_ALUMNO');
    for (const cookie of [sesiones.e1, sesiones.e2, alumno.cookie]) {
      const respuesta = await pedir(rutaComentariosDelPersonal(alumno.alumnoId), cookie);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
      expect(respuesta.texto).not.toContain('NoParaElEntrenadorZq');
    }
    const sinSesion = await pedirCrudo(ctx.app, 'GET', rutaComentariosDelPersonal(alumno.alumnoId));
    expect([sinSesion.status, codigoDe(sinSesion)]).toEqual([401, 'NO_AUTENTICADO']);
  });
});
