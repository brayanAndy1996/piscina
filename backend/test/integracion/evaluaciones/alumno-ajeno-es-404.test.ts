// spec: 013-evaluaciones-nivel (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 2, 12, 17 y 27; D-43, punto 16): el alumno de otro entrenador, el de M−1 y el de M+1 pasan de 404 a 200 (201 al recomendar), y sus lugares entre los siete 404 los ocupan el `CLIENTE` con matrícula vigente y dos `INACTIVO`; el `PUT` escribe en `propuestas_evaluacion`).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  crearReservaDe24Horas,
  DICIEMBRE_012,
  type EscenarioDelEntrenador,
  OCTUBRE_012,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  camposDelCuerpo,
  contenidoDeLaFila,
  cuerpoEvaluacion,
  cuerpoRecomendacion,
  evaluacionesDe,
  exigirFuncionalidadDe013,
  leerEvaluaciones,
  leerSolicitudes,
  propuestasDe,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaRecomendar,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { leerPropuestas } from '../../utilidades/propuestas-041';

// Criterio 4 (crítico, RN-18, D-23; cambiado por la 041a): el entrenador sale de la sesión y ve a los alumnos visibles de su academia. En las tres rutas del entrenador (`GET …/evaluaciones`, `PUT …/evaluacion` y `POST …/recomendacion-nivel`), un `{id}` que no es UUID, que no existe, de otra academia, de un `CLIENTE`, de un
// alumno de otro entrenador, de uno que fue suyo en M−1 y ya no lo es o de uno que será suyo en M+1 responde 404 `NO_ENCONTRADO` con el cuerpo de la 008 (`alumnoNoEncontrado`), idéntico byte a byte en los siete casos, y no escribe nada. Agregar `?entrenadorId=`, `?usuarioId=`, `?academiaId=`, `?mes=` o las
// cabeceras `X-Usuario-Id`, `X-Entrenador-Id` y `X-Academia-Id` con datos de otro entrenador o de otra academia no cambia la respuesta ni lo que se escribe. Un alumno con clases de E1 y de E2 es de los dos.
// Lecturas estrictas elegidas: «el mismo cuerpo de la 008» es el texto que recibe el administrador con `GET /api/alumnos/{id}/carnet` de un id que no existe; el `PUT` y el `POST` llevan un cuerpo válido (el cuerpo se valida antes que el alumno: criterio 3) con el mes en curso; el «cliente» tiene una solicitud con la
// reserva de 24 horas en c1; el que «fue suyo en M−1» tiene una matrícula `VIGENTE` de octubre en c1 y ninguna de noviembre; el que «será suyo en M+1» tiene una `VIGENTE` de diciembre en c1; «no escribe nada» es la instantánea de todas las tablas de A y de B; los agregados no cambian lo escrito: tras un `PUT` y un
// `POST` con agregados, la base tiene exactamente la fila de E1 (con el contenido pedido) y ninguna de E2, y repetir el mismo cuerpo con agregados devuelve el mismo texto (el mismo contenido no se escribe de nuevo).

describe('un alumno que no es visible es un 404 igual a uno que no existe (criterio 4; 041a, criterio 2)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  const ids: Record<string, string> = {};
  let propio = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    propio = (await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'PropiaZq' })).alumnoId;
    ids['no es un UUID'] = 'no-es-un-uuid';
    ids['no existe'] = randomUUID();
    ids['de otra academia'] = (
      await crearAlumnoDe012(esc, { claseIds: [esc.e.lunesB.id], academia: 'B', nombres: 'Beto', apellidos: 'DeBZq' })
    ).alumnoId;
    ids['es un CLIENTE'] = (
      await crearReservaDe24Horas(esc, { claseIds: [esc.c1.id], nombres: 'Cora', apellidos: 'ClienteZq' })
    ).alumnoId;
    ids['de otro entrenador'] = (
      await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Dario', apellidos: 'DeE2Zq' })
    ).alumnoId;
    ids['fue suyo en M−1'] = (
      await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], mes: OCTUBRE_012, nombres: 'Eva', apellidos: 'DeOctubreZq' })
    ).alumnoId;
    ids['será suyo en M+1'] = (
      await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        mes: DICIEMBRE_012,
        nombres: 'Fito',
        apellidos: 'DeDiciembreZq',
      })
    ).alumnoId;
    const invisible = async (claseId: string, estadoDelAlumno: 'CLIENTE' | 'INACTIVO', apellidos: string) =>
      (await crearAlumnoDe012(esc, { claseIds: [claseId], estadoDelAlumno, nombres: 'Gina', apellidos })).alumnoId;
    ids['CLIENTE con matrícula VIGENTE en su clase'] = await invisible(esc.c1.id, 'CLIENTE', 'ClienteVigenteZq');
    ids['INACTIVO de su clase'] = await invisible(esc.c1.id, 'INACTIVO', 'InactivoPropioZq');
    ids['INACTIVO de otro entrenador'] = await invisible(esc.c2.id, 'INACTIVO', 'InactivoAjenoZq');
    await exigirFuncionalidadDe013(ctx);
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const SIETE = [
    'no es un UUID',
    'no existe',
    'de otra academia',
    'es un CLIENTE',
    'CLIENTE con matrícula VIGENTE en su clase',
    'INACTIVO de su clase',
    'INACTIVO de otro entrenador',
  ] as const;
  const APELLIDOS = [
    'DeBZq',
    'ClienteZq',
    'DeE2Zq',
    'DeOctubreZq',
    'DeDiciembreZq',
    'ClienteVigenteZq',
    'InactivoPropioZq',
    'InactivoAjenoZq',
  ];
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  /** Las tres rutas del entrenador con el id de un alumno: método, ruta y cuerpo (válido). */
  const rutasDe = (id: string): [string, string, string, unknown?][] => [
    ['GET …/evaluaciones', 'GET', rutaEvaluaciones(id)],
    ['PUT …/evaluacion', 'PUT', rutaEvaluacion(id), cuerpoEvaluacion()],
    ['POST …/recomendacion-nivel', 'POST', rutaRecomendar(id), cuerpoRecomendacion()],
  ];
  const pedir = (metodo: string, ruta: string, cookie: string, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });

  it('control: el alumno propio responde 200 al GET y al PUT, y 201 al POST', async () => {
    const estados: number[] = [];
    for (const [nombre, metodo, ruta, cuerpo] of rutasDe(propio)) {
      const respuesta = await pedir(metodo, ruta, sesiones.e1, cuerpo);
      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBeLessThan(300);
      estados.push(respuesta.status);
    }

    expect(estados).toEqual([200, 200, 201]);
  });

  it('los siete casos responden 404 NO_ENCONTRADO con el mismo cuerpo, byte a byte, que el 404 de la 008 de un alumno que no existe, y no escriben nada', async () => {
    const deLa008 = await pedir('GET', `/api/alumnos/${randomUUID()}/carnet`, sesiones.admin);
    expect([deLa008.status, codigoDe(deLa008)], 'control: el 404 de la 008').toEqual([404, 'NO_ENCONTRADO']);
    const antes = await instantanea();

    for (const [indice, [nombre]] of rutasDe('{id}').entries()) {
      const cuerpos = new Set<string>();
      for (const caso of SIETE) {
        const [, metodo, ruta, cuerpo] = rutasDe(ids[caso] as string)[indice] as [string, string, string, unknown?];
        const respuesta = await pedir(metodo, ruta, sesiones.e1, cuerpo);

        expect(
          [respuesta.status, codigoDe(respuesta)],
          `${nombre} (${caso}): ${respuesta.texto.slice(0, 200)}`,
        ).toEqual([404, 'NO_ENCONTRADO']);
        cuerpos.add(respuesta.texto);
      }

      expect([...cuerpos], `${nombre}: los siete cuerpos son idénticos`).toHaveLength(1);
      expect([...cuerpos][0], `${nombre}: es el cuerpo de la 008`).toBe(deLa008.texto);
    }

    expect(await instantanea(), 'ni una fila cambió').toEqual(antes);
  });

  it('el cuerpo no lleva el id pedido ni el apellido de nadie, y las cabeceras de los siete son las mismas', async () => {
    const cabeceras = new Set<string>();

    for (const caso of SIETE) {
      for (const [nombre, metodo, ruta, cuerpo] of rutasDe(ids[caso] as string)) {
        const respuesta = await pedir(metodo, ruta, sesiones.e1, cuerpo);

        expect(respuesta.texto, `${nombre} (${caso})`).not.toContain(ids[caso] as string);
        for (const apellido of APELLIDOS) expect(respuesta.texto, `${nombre} (${caso})`).not.toContain(apellido);
        cabeceras.add(
          JSON.stringify([
            respuesta.headers['content-type'],
            respuesta.headers['cache-control'],
            respuesta.headers['content-length'],
          ]),
        );
      }
    }

    expect([...cabeceras], 'las cabeceras que describen el cuerpo no distinguen los casos').toHaveLength(1);
  });

  it('el alumno de otro entrenador, el que fue suyo en M−1 y el que será suyo en M+1 son visibles: GET y PUT 200, POST 201, y lo enviado queda pendiente a nombre de E1', async () => {
    for (const caso of ['de otro entrenador', 'fue suyo en M−1', 'será suyo en M+1']) {
      const id = ids[caso] as string;
      const estados: number[] = [];
      for (const [, metodo, ruta, cuerpo] of rutasDe(id)) {
        estados.push((await pedir(metodo, ruta, sesiones.e1, cuerpo)).status);
      }

      expect(estados, caso).toEqual([200, 200, 201]);
      expect((await propuestasDe(esc.e.A.id, id)).map((fila) => [fila.entrenador_id, fila.estado])).toEqual([
        [esc.E1.id, 'PENDIENTE'],
      ]);
    }
    expect(await leerEvaluaciones(esc.e.A.id), 'nada confirmado').toEqual([]);
  });

  describe('lo que manda quien pide no cambia la respuesta ni lo que se escribe', () => {
    const agregados = () => ({
      consulta: `entrenadorId=${esc.E2.id}&usuarioId=${esc.E2.id}&academiaId=${esc.e.B.id}&mes=2026-10&alumnoId=${ids['de otro entrenador']}`,
      cabeceras: {
        'x-usuario-id': esc.E2.id,
        'x-entrenador-id': esc.E2.id,
        'x-academia-id': esc.e.B.id,
      },
    });
    const conAgregados = (ruta: string): string => `${ruta}${ruta.includes('?') ? '&' : '?'}${agregados().consulta}`;

    it('GET …/evaluaciones: la respuesta es la misma con y sin ?entrenadorId, ?usuarioId, ?academiaId, ?mes y las cabeceras de otro entrenador y de otra academia', async () => {
      const sin = await pedir('GET', rutaEvaluaciones(propio), sesiones.e1);
      const conConsulta = await pedir('GET', conAgregados(rutaEvaluaciones(propio)), sesiones.e1);
      const conCabeceras = await pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(propio), {
        cookie: sesiones.e1,
        headers: agregados().cabeceras,
      });

      expect(sin.status, sin.texto.slice(0, 200)).toBe(200);
      expect([conConsulta.status, conConsulta.texto]).toEqual([200, sin.texto]);
      expect([conCabeceras.status, conCabeceras.texto]).toEqual([200, sin.texto]);
    });

    it('PUT …/evaluacion: con los agregados se guarda la evaluación de E1 para el alumno de la dirección en el mes en curso, y repetirla da el mismo texto sin crear otra versión', async () => {
      const cuerpo = cuerpoEvaluacion();

      const primera = await pedirCrudo(ctx.app, 'PUT', conAgregados(rutaEvaluacion(propio)), {
        cookie: sesiones.e1,
        headers: agregados().cabeceras,
        cuerpo,
      });
      const repetida = await pedir('PUT', rutaEvaluacion(propio), sesiones.e1, cuerpo);

      expect(primera.status, primera.texto.slice(0, 300)).toBe(200);
      expect([repetida.status, repetida.texto]).toEqual([200, primera.texto]);
      const filas = await leerPropuestas(esc.e.A.id);
      expect(filas, 'una sola propuesta en toda la academia').toHaveLength(1);
      expect(filas[0]).toMatchObject({
        alumno_id: propio,
        entrenador_id: esc.E1.id,
        anio: 2026,
        mes: 11,
        estado: 'PENDIENTE',
      });
      expect(contenidoDeLaFila(filas[0]!)).toEqual(camposDelCuerpo(cuerpo));
      expect(await leerEvaluaciones(esc.e.A.id), 'nada confirmado').toEqual([]);
      expect(await leerPropuestas(esc.e.B.id), 'B no recibe nada').toEqual([]);
    });

    it('POST …/recomendacion-nivel: con los agregados se crea la recomendación de E1 para el alumno de la dirección, y repetirla devuelve la misma sin crear otra fila', async () => {
      const cuerpo = cuerpoRecomendacion();

      const primera = await pedirCrudo(ctx.app, 'POST', conAgregados(rutaRecomendar(propio)), {
        cookie: sesiones.e1,
        headers: agregados().cabeceras,
        cuerpo,
      });
      const repetida = await pedir('POST', rutaRecomendar(propio), sesiones.e1, cuerpo);

      expect(primera.status, primera.texto.slice(0, 300)).toBe(201);
      expect(repetida.status, repetida.texto.slice(0, 300)).toBe(200);
      expect(repetida.body?.['recomendacion']).toEqual(primera.body?.['recomendacion']);
      const filas = await leerSolicitudes(esc.e.A.id);
      expect(filas, 'una sola fila en toda la academia').toHaveLength(1);
      expect(filas[0]).toMatchObject({ alumno_id: propio, entrenador_id: esc.E1.id, estado: 'PENDIENTE' });
      expect(await leerSolicitudes(esc.e.B.id), 'B no recibe nada').toEqual([]);
    });
  });

  describe('un alumno con clases de E1 y de E2 es de los dos', () => {
    it('los dos lo ven, los dos guardan su evaluación del mes y cada fila es de quien la guardó', async () => {
      const deLosDos = (
        await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id], nombres: 'Gala', apellidos: 'DeLosDosZq' })
      ).alumnoId;
      const deE1 = cuerpoEvaluacion({ crol: 'BASICO', observaciones: 'Lo que vio E1' });
      const deE2 = cuerpoEvaluacion({ crol: 'AVANZADO', observaciones: 'Lo que vio E2' });

      for (const cookie of [sesiones.e1, sesiones.e2]) {
        const respuesta = await pedir('GET', rutaEvaluaciones(deLosDos), cookie);
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      }
      const guardaE1 = await pedir('PUT', rutaEvaluacion(deLosDos), sesiones.e1, deE1);
      const guardaE2 = await pedir('PUT', rutaEvaluacion(deLosDos), sesiones.e2, deE2);

      expect(guardaE1.status, guardaE1.texto.slice(0, 200)).toBe(200);
      expect(guardaE2.status, guardaE2.texto.slice(0, 200)).toBe(200);
      const filas = await propuestasDe(esc.e.A.id, deLosDos);
      expect(await evaluacionesDe(esc.e.A.id, deLosDos), 'nada confirmado').toEqual([]);
      expect(filas.map((fila) => fila.entrenador_id).sort()).toEqual([esc.E1.id, esc.E2.id].sort());
      expect(contenidoDeLaFila(filas.find((f) => f.entrenador_id === esc.E1.id)!)).toEqual(camposDelCuerpo(deE1));
      expect(contenidoDeLaFila(filas.find((f) => f.entrenador_id === esc.E2.id)!)).toEqual(camposDelCuerpo(deE2));
    });
  });
});
