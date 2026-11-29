// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  cuerpoEvaluacion,
  cuerpoRechazo,
  cuerpoRecomendacion,
  exigirFuncionalidadDe013,
  RUTA_MI_PROGRESO,
  rutaAprobar,
  rutaEvaluacion,
  rutaRechazar,
  rutaRecomendar,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 23 (crítico, D-14): el panel sigue siendo de solo lectura. Después de 20 lecturas de `GET /api/mi-panel/progreso`, ninguna tabla cambia (la comparación de todas las tablas de 012) y no hay auditoría; `POST`, `PUT`, `PATCH` y `DELETE` sobre `/api/mi-panel/progreso` responden 404 como una ruta inexistente. Con la sesión del alumno, las cuatro escrituras nuevas (`PUT …/evaluacion`,
// `POST …/recomendacion-nivel`, `POST /api/cambios-de-nivel/{id}/aprobacion` y `…/rechazo`) responden 403 y no cambian nada (criterio 5: el inventario de la 011 no cambia).
// Lecturas estrictas elegidas: se comparan todas las tablas del negocio de A y de B (un superconjunto de las del criterio); «404 como una ruta inexistente» es el mismo estado, código y texto que el mismo método sobre una dirección que no existe, con y sin cuerpo; las cuatro escrituras se piden con la sesión del alumno X, con un cuerpo válido, y con cada id real que la dirección pide (el alumno propio, el de otro
// alumno, la recomendación pendiente del propio alumno y la de otro), y también con un id que no existe y uno que no es UUID: en todos los casos 403 `SIN_PERMISO` (el permiso va antes que el recurso: el 404 no delata nada) y la instantánea de las tablas es idéntica.

describe('el panel del alumno sigue siendo de solo lectura (criterio 23)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let x: AlumnoDeAsistencia;
  let otro: AlumnoDeAsistencia;
  let solicitudDeX = '';
  let solicitudDelOtro = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    const A = esc.e.A.id;
    x = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ximena', apellidos: 'SoloLecturaZq' });
    otro = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Otto', apellidos: 'OtroAlumnoZq' });
    await crearEvaluacionSembrada(A, { alumnoId: x.alumnoId, entrenadorId: esc.E1.id }, { observaciones: 'ObsDeXZq' });
    await crearEvaluacionSembrada(
      A,
      { alumnoId: otro.alumnoId, entrenadorId: esc.E2.id },
      { observaciones: 'ObsDelOtroZq' },
    );
    solicitudDeX = await crearRecomendacionPendiente(A, { alumnoId: x.alumnoId, entrenadorId: esc.E1.id });
    solicitudDelOtro = await crearRecomendacionPendiente(A, { alumnoId: otro.alumnoId, entrenadorId: esc.E2.id });
    await exigirFuncionalidadDe013(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const pedir = (ruta: string, metodo = 'GET', cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie: x.cookie, cuerpo });

  it('20 lecturas de GET /api/mi-panel/progreso no cambian ninguna tabla ni dejan auditoría', async () => {
    const antes = await instantanea();
    const auditoriaAntes = await leerAuditoriaDeAcademia(A());

    for (let vez = 0; vez < 20; vez += 1) {
      const respuesta = await pedir(RUTA_MI_PROGRESO);
      expect(respuesta.status, `vez ${vez + 1}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
    }

    expect(await instantanea()).toEqual(antes);
    expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
    expect(await leerAuditoriaDeAcademia(esc.e.B.id)).toEqual([]);
  });

  describe('POST, PUT, PATCH y DELETE sobre /api/mi-panel/progreso responden 404 como una ruta inexistente', () => {
    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s', async (metodo) => {
      const antes = await instantanea();
      const inexistente = await pedir('/api/ruta-que-no-existe-013', metodo);

      const sinCuerpo = await pedir(RUTA_MI_PROGRESO, metodo);
      const conCuerpo = await pedir(RUTA_MI_PROGRESO, metodo, {});
      const conDatos = await pedir(RUTA_MI_PROGRESO, metodo, cuerpoEvaluacion());

      for (const respuesta of [sinCuerpo, conCuerpo, conDatos]) {
        expect([respuesta.status, codigoDe(respuesta)], `${metodo}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
        expect(respuesta.texto, metodo).toBe(inexistente.texto);
      }
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('con la sesión del alumno, las cuatro escrituras nuevas responden 403 SIN_PERMISO y no cambian nada', () => {
    it('PUT …/evaluacion y POST …/recomendacion-nivel, con el alumno propio, con otro alumno, con uno que no existe y con uno que no es UUID', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (const id of [x.alumnoId, otro.alumnoId, randomUUID(), 'no-es-un-uuid']) {
        const evaluacion = await pedir(
          rutaEvaluacion(id),
          'PUT',
          cuerpoEvaluacion({ observaciones: 'EscrituraDelAlumnoZq' }),
        );
        const recomendacion = await pedir(
          rutaRecomendar(id),
          'POST',
          cuerpoRecomendacion({ motivo: 'EscrituraDelAlumnoZq' }),
        );

        for (const respuesta of [evaluacion, recomendacion]) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
          expect(respuesta.texto).not.toContain('OtroAlumnoZq');
        }
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
    });

    it('POST …/aprobacion y POST …/rechazo, con la recomendación pendiente propia, con la de otro alumno, con una que no existe y con un id que no es UUID', async () => {
      const antes = await instantanea();
      const auditoriaAntes = await leerAuditoriaDeAcademia(A());

      for (const id of [solicitudDeX, solicitudDelOtro, randomUUID(), 'no-es-un-uuid']) {
        const aprobacion = await pedir(rutaAprobar(id), 'POST', {});
        const rechazo = await pedir(rutaRechazar(id), 'POST', cuerpoRechazo());

        for (const respuesta of [aprobacion, rechazo]) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
        }
      }

      expect(await instantanea()).toEqual(antes);
      expect(await leerAuditoriaDeAcademia(A())).toEqual(auditoriaAntes);
    });

    it('la bandeja, el progreso de recepción y las rutas del entrenador también son 403 para el alumno (control de que el alumno solo lee lo suyo)', async () => {
      const respuestas = [
        await pedir('/api/cambios-de-nivel'),
        await pedir(`/api/alumnos/${x.alumnoId}/progreso`),
        await pedir(`/api/mis-alumnos/${x.alumnoId}/evaluaciones`),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
      }
    });
  });
});
