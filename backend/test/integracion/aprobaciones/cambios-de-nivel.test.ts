// spec: 041-entrenador-aprobaciones (pruebas protegidas)
// Actualizada por la 041b (criterio 46): `totales` suma `FOTO`. Nada más cambia.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { cambiarNivel } from '../../utilidades/escenario-cambio-nivel';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearRecomendacionPendiente,
  cuerpoRechazo,
  nivelDelAlumno,
  rutaAprobar,
  rutaRechazar,
  solicitudPorId,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { RUTA_APROBACIONES } from '../../utilidades/propuestas-041';
import { bandejaDe, cumpleElContrato, permisoDeLaRuta } from '../../utilidades/propuestas-041-d';

// Criterio 18 de la 041a (crítico, D-41, 029 criterio 2.8): aprobar y rechazar un cambio de nivel conservan contrato, errores y auditoría y pasan a pedir `APROBAR_PROPUESTAS`; si
// recepción ya cambió el nivel directamente, aunque sea al propuesto, la bandeja muestra el nivel de ahora, aprobar da 409 `NIVEL_DESACTUALIZADO` y solo queda rechazar.

describe('aprobar y rechazar un cambio de nivel desde la bandeja (criterio 18 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let solicitudId = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Nina', apellidos: 'NivelBandejaZq' });
    solicitudId = await crearRecomendacionPendiente(esc.e.A.id, { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const bandeja = async () =>
    bandejaDe(await pedirCrudo(ctx.app, 'GET', RUTA_APROBACIONES, { cookie: sesiones.secretaria }));
  const aprobar = (cookie: string = sesiones.secretaria) =>
    pedirCrudo(ctx.app, 'POST', rutaAprobar(solicitudId), { cookie, cuerpo: {} });
  const rechazar = () =>
    pedirCrudo(ctx.app, 'POST', rutaRechazar(solicitudId), { cookie: sesiones.secretaria, cuerpo: cuerpoRechazo() });

  it.each([
    ['POST', '/api/cambios-de-nivel/:p/aprobacion'],
    ['POST', '/api/cambios-de-nivel/:p/rechazo'],
  ] as const)('%s %s pide APROBAR_PROPUESTAS', (metodo, ruta) => {
    expect(permisoDeLaRuta(ctx.app, metodo, ruta)).toBe('APROBAR_PROPUESTAS');
  });

  it('aprobar conserva su respuesta y su auditoría NIVEL_CAMBIADO, y la recomendación sale de la bandeja y de sus totales', async () => {
    const antes = await bandeja();
    expect(antes.pendientes.map((una) => [una.id, una.tipo])).toEqual([[solicitudId, 'NIVEL']]);
    expect(antes.totales).toEqual({ NIVEL: 1, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 });

    const respuesta = await aprobar();

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    cumpleElContrato('respuestaAprobacionSchema', respuesta.body);
    expect(respuesta.body?.['alumno']).toEqual({ id: alumno.alumnoId, nivel: 'INTERMEDIO' });
    expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
    expect((await solicitudPorId(A(), solicitudId))?.estado).toBe('APROBADA');
    const auditoria = await leerAuditoriaDeAcademia(A(), 'NIVEL_CAMBIADO');
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({
      actor_id: esc.e.secretariaA.id,
      entidad: 'alumno',
      entidad_id: alumno.alumnoId,
      datos_antes: { nivel: 'AVANZADO' },
      datos_despues: { nivel: 'INTERMEDIO', solicitudId },
    });
    const despues = await bandeja();
    expect(despues.pendientes).toEqual([]);
    expect(despues.totales).toEqual({ NIVEL: 0, EVALUACION: 0, COMENTARIO: 0, FOTO: 0 });
  });

  it('rechazar conserva su respuesta y su auditoría CAMBIO_NIVEL_RECHAZADO, no cambia el nivel y la recomendación sale de la bandeja', async () => {
    expect((await bandeja()).pendientes).toHaveLength(1);

    const respuesta = await rechazar();

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    cumpleElContrato('respuestaRecomendacionSchema', respuesta.body);
    expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('AVANZADO');
    expect(await leerAuditoriaDeAcademia(A(), 'CAMBIO_NIVEL_RECHAZADO')).toHaveLength(1);
    expect((await bandeja()).pendientes).toEqual([]);
  });

  it.each(['INTERMEDIO', 'BASICO'] as const)(
    'con el nivel ya cambiado por recepción a %s, la bandeja muestra el nivel de ahora, aprobar es 409 NIVEL_DESACTUALIZADO sin escribir y rechazar es 200',
    async (nivelNuevo) => {
      const cambio = await cambiarNivel(ctx, sesiones.secretaria, alumno.alumnoId, {
        nivelActual: 'AVANZADO',
        nivel: nivelNuevo,
      });
      expect(cambio.status, `control: el cambio directo (029): ${cambio.texto.slice(0, 300)}`).toBe(200);
      expect((await solicitudPorId(A(), solicitudId))?.estado, 'la recomendación sigue pendiente').toBe('PENDIENTE');

      const [pendiente] = (await bandeja()).pendientes;
      expect(pendiente).toMatchObject({
        id: solicitudId,
        tipo: 'NIVEL',
        nivelActual: 'AVANZADO',
        nivelPropuesto: 'INTERMEDIO',
        alumno: { id: alumno.alumnoId, nivel: nivelNuevo },
      });
      const instantanea = await instantaneaDeTodasLasTablas([esc.e.A]);

      const aprobacion = await aprobar(sesiones.admin);

      expect([aprobacion.status, codigoDe(aprobacion)], aprobacion.texto.slice(0, 300)).toEqual([
        409,
        'NIVEL_DESACTUALIZADO',
      ]);
      expect(await instantaneaDeTodasLasTablas([esc.e.A])).toEqual(instantanea);

      const rechazo = await rechazar();
      expect(rechazo.status, rechazo.texto.slice(0, 300)).toBe(200);
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe(nivelNuevo);
      expect((await bandeja()).pendientes).toEqual([]);
    },
  );
});
