import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  cuerpoRechazo,
  cuerpoRecomendacion,
  leerSolicitudes,
  nivelDelAlumno,
  RUTA_BANDEJA,
  rutaAprobar,
  rutaRechazar,
  rutaRecomendar,
  solicitudesDe,
} from '../../utilidades/escenario-evaluaciones';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 15 de la 013 (prueba obligatoria, no crítica, HU-21, DR-6): el entrenador no tiene ruta para retirar, cambiar ni resolver una recomendación, ni para cambiar el nivel. Después de un rechazo puede recomendar otra vez. Si el
// alumno deja de ser suyo, su recomendación pendiente sigue en la bandeja.
// Lecturas elegidas: «no tiene ruta» es que `PUT`, `PATCH` y `DELETE` sobre `/api/mis-alumnos/{id}/recomendacion-nivel` y sobre `/api/cambios-de-nivel/{id}`, y `POST` sobre la aprobación y el rechazo con la sesión del entrenador, responden 404 (la dirección
// no existe) o 403 (el permiso) y no cambian ninguna tabla; el nivel solo cambia con la aprobación de recepción; «deja de ser suyo» es el cambio de horario de la 010c.

describe('lo que el entrenador no puede hacer con una recomendación (criterio 15)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const recomendar = (alumnoId: string, cuerpo: unknown = cuerpoRecomendacion()) =>
    pedirCrudo(ctx.app, 'POST', rutaRecomendar(alumnoId), { cookie: sesiones.e1, cuerpo });
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  it('el entrenador no retira, no cambia ni resuelve una recomendación: PUT, PATCH y DELETE sobre sus direcciones y las de recepción responden 404 o 403 y nada cambia', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const creada = await recomendar(alumno.alumnoId);
    expect(creada.status, creada.texto.slice(0, 300)).toBe(201);
    const solicitudId = (creada.body?.['recomendacion'] as { id: string }).id;
    const antes = await instantanea();

    for (const metodo of ['PUT', 'PATCH', 'DELETE']) {
      for (const ruta of [
        rutaRecomendar(alumno.alumnoId),
        `${rutaRecomendar(alumno.alumnoId)}/${solicitudId}`,
        `/api/mis-alumnos/${alumno.alumnoId}/recomendacion-nivel/${solicitudId}`,
        `/api/cambios-de-nivel/${solicitudId}`,
        `/api/solicitudes-cambio-nivel/${solicitudId}`,
      ]) {
        const respuesta = await pedirCrudo(ctx.app, metodo, ruta, {
          cookie: sesiones.e1,
          cuerpo: { estado: 'APROBADA', nivelPropuesto: 'BASICO', motivo: 'Cambio por mi cuenta' },
        });

        expect([404, 403], `${metodo} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toContain(respuesta.status);
      }
    }
    for (const ruta of [rutaAprobar(solicitudId), rutaRechazar(solicitudId)]) {
      const respuesta = await pedirCrudo(ctx.app, 'POST', ruta, { cookie: sesiones.e1, cuerpo: cuerpoRechazo() });

      expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'SIN_PERMISO']);
    }
    const bandeja = await pedirCrudo(ctx.app, 'GET', RUTA_BANDEJA, { cookie: sesiones.e1 });
    expect([bandeja.status, codigoDe(bandeja)]).toEqual([403, 'SIN_PERMISO']);

    expect(await instantanea(), 'ninguna tabla cambió').toEqual(antes);
    expect(await nivelDelAlumno(A(), alumno.alumnoId), 'el nivel no cambió').toBe('AVANZADO');
    expect((await solicitudesDe(A(), alumno.alumnoId))[0]).toMatchObject({ estado: 'PENDIENTE' });
  });

  it('después de un rechazo, el entrenador puede recomendar otra vez (otra fila PENDIENTE junto a la rechazada), también el mismo nivel', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const primera = await recomendar(alumno.alumnoId);
    const solicitudId = (primera.body?.['recomendacion'] as { id: string }).id;
    const rechazo = await pedirCrudo(ctx.app, 'POST', rutaRechazar(solicitudId), {
      cookie: sesiones.secretaria,
      cuerpo: cuerpoRechazo(),
    });
    expect(rechazo.status, rechazo.texto.slice(0, 300)).toBe(200);

    const otra = await recomendar(alumno.alumnoId, cuerpoRecomendacion({ motivo: 'Ahora sí domina la respiración' }));

    expect(otra.status, otra.texto.slice(0, 300)).toBe(201);
    const filas = await solicitudesDe(A(), alumno.alumnoId);
    expect(filas.map((fila) => fila.estado).sort()).toEqual(['PENDIENTE', 'RECHAZADA']);
    expect((otra.body?.['recomendacion'] as { id: string }).id).not.toBe(solicitudId);
  });

  it('después de una aprobación, el entrenador puede recomendar otro cambio desde el nivel nuevo, y el mismo nivel nuevo es NIVEL_IGUAL_AL_ACTUAL', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const primera = await recomendar(alumno.alumnoId);
    const aprobacion = await pedirCrudo(
      ctx.app,
      'POST',
      rutaAprobar((primera.body?.['recomendacion'] as { id: string }).id),
      {
        cookie: sesiones.secretaria,
      },
    );
    expect(aprobacion.status, aprobacion.texto.slice(0, 300)).toBe(200);

    const igual = await recomendar(alumno.alumnoId, cuerpoRecomendacion({ nivelPropuesto: 'INTERMEDIO' }));
    const otro = await recomendar(alumno.alumnoId, cuerpoRecomendacion({ nivelPropuesto: 'BASICO' }));

    expect([igual.status, codigoDe(igual)]).toEqual([409, 'NIVEL_IGUAL_AL_ACTUAL']);
    expect(otro.status, otro.texto.slice(0, 300)).toBe(201);
    expect((otro.body?.['recomendacion'] as { nivelActual: string }).nivelActual).toBe('INTERMEDIO');
  });

  it('si el alumno deja de ser de las clases de E1 (cambio de horario de la 010c), sigue visible (041a) y la recomendación pendiente sigue en la bandeja, donde recepción la resuelve', async () => {
    const alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      plan: esc.planUno,
      clasesTotales: 4,
      nombres: 'Carla',
      apellidos: 'YaNoEsSuyaZq',
    });
    const creada = await recomendar(alumno.alumnoId);
    expect(creada.status, creada.texto.slice(0, 300)).toBe(201);
    const solicitudId = (creada.body?.['recomendacion'] as { id: string }).id;
    const cambio = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], {
      motivo: 'El alumno pidió otro horario',
    });
    expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

    const dePrimero = await recomendar(alumno.alumnoId);
    const bandeja = await pedirCrudo(ctx.app, 'GET', RUTA_BANDEJA, { cookie: sesiones.secretaria });
    const aprobacion = await pedirCrudo(ctx.app, 'POST', rutaAprobar(solicitudId), { cookie: sesiones.secretaria });

    expect(dePrimero.status, 'repetirla devuelve la misma: el alumno sigue visible').toBe(200);
    expect((dePrimero.body?.['recomendacion'] as { id: string }).id).toBe(solicitudId);
    expect((bandeja.body?.['pendientes'] as { id: string }[]).map((pendiente) => pendiente.id)).toContain(solicitudId);
    expect(aprobacion.status, aprobacion.texto.slice(0, 300)).toBe(200);
    expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
  });

  it('rechazar una recomendación no toca las demás ni el nivel del alumno, y un id que no existe sigue siendo un 404', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1b.id] });
    const deAlumno = (await recomendar(alumno.alumnoId)).body?.['recomendacion'] as { id: string };
    const deOtro = (await recomendar(otro.alumnoId)).body?.['recomendacion'] as { id: string };

    const rechazo = await pedirCrudo(ctx.app, 'POST', rutaRechazar(deAlumno.id), {
      cookie: sesiones.admin,
      cuerpo: cuerpoRechazo({ motivo: 'Se dio de baja' }),
    });

    expect(rechazo.status, rechazo.texto.slice(0, 300)).toBe(200);
    const filas = await leerSolicitudes(A());
    expect(filas.find((fila) => fila.id === deAlumno.id)).toMatchObject({
      estado: 'RECHAZADA',
      motivo_rechazo: 'Se dio de baja',
    });
    expect(filas.find((fila) => fila.id === deOtro.id)?.estado).toBe('PENDIENTE');
    expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('AVANZADO');
    // Un id que no existe sigue siendo un 404 y no toca nada.
    const inexistente = await pedirCrudo(ctx.app, 'POST', rutaRechazar(randomUUID()), {
      cookie: sesiones.admin,
      cuerpo: cuerpoRechazo(),
    });
    expect([inexistente.status, codigoDe(inexistente)]).toEqual([404, 'NO_ENCONTRADO']);
  });
});
