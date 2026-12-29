// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 2 y 5; D-43, punto 16): en la ficha, el alumno de otro entrenador, el de M−1 y el de M+1 pasan de 404 a 200 con `clases: []`, y sus lugares entre los siete 404 los ocupan el `CLIENTE` con matrícula vigente y dos `INACTIVO`. La asistencia no cambia).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  crearReservaDe24Horas,
  DICIEMBRE_012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  OCTUBRE_012,
  prepararEscenarioDelEntrenador,
  rutaMiAlumno,
  rutaMiAsistencia,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 5 (crítico, RN-18, D-23, DT-8): un alumno que no es suyo es un 404 igual a uno que no existe. `GET /api/mis-alumnos/{id}` y `.../asistencias` responden 404 `NO_ENCONTRADO`, con el mismo cuerpo de la 008 (`alumnoNoEncontrado`), para: un `{id}` que no es UUID, uno que no existe, uno de otra academia, un `CLIENTE`, un alumno de otro entrenador, uno que fue suyo en M−1 y ya no lo es, y uno que
// será suyo en M+1. Los siete cuerpos son idénticos byte a byte.
// Lecturas estrictas elegidas: «el mismo cuerpo de la 008» es el texto que recibe el administrador con `GET /api/alumnos/{id}/carnet` de un id que no existe (el 404 de siempre); los siete se piden a las dos rutas, también con `?mes=2026-11` y `?mes=2026-10` en la de asistencia (el alumno que fue suyo en octubre no se vuelve visible por pedir octubre); el «cliente» tiene una solicitud con la reserva de
// 24 horas en c1; el que «fue suyo en M−1» tiene una matrícula `VIGENTE` de octubre en c1 y ninguna de noviembre; el que «será suyo en M+1» tiene una `VIGENTE` de diciembre en c1.

describe('un alumno que no es suyo es un 404 igual a uno que no existe (criterio 5)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  const ids: Record<string, string> = {};
  let propio = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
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
    const invisible = async (claseId: string, estadoDelAlumno: 'CLIENTE' | 'INACTIVO', apellidos: string) =>
      (await crearAlumnoDe012(esc, { claseIds: [claseId], estadoDelAlumno, nombres: 'Gina', apellidos })).alumnoId;
    ids['CLIENTE con matrícula VIGENTE en su clase'] = await invisible(esc.c1.id, 'CLIENTE', 'ClienteVigenteZq');
    ids['INACTIVO de su clase'] = await invisible(esc.c1.id, 'INACTIVO', 'InactivoPropioZq');
    ids['INACTIVO de otro entrenador'] = await invisible(esc.c2.id, 'INACTIVO', 'InactivoAjenoZq');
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
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const SIETE = [
    'no es un UUID',
    'no existe',
    'de otra academia',
    'es un CLIENTE',
    'de otro entrenador',
    'fue suyo en M−1',
    'será suyo en M+1',
  ] as const;
  /** Los 404 de la ficha desde la 041a: inexistente, de otra academia, `CLIENTE` e `INACTIVO`. */
  const SIETE_DE_LA_FICHA = [
    'no es un UUID',
    'no existe',
    'de otra academia',
    'es un CLIENTE',
    'CLIENTE con matrícula VIGENTE en su clase',
    'INACTIVO de su clase',
    'INACTIVO de otro entrenador',
  ] as const;
  /** La primera ruta de `rutasDe` es la ficha; las demás, la asistencia (que sigue siendo de sus clases). */
  const casosDeLaRuta = (indice: number): readonly string[] => (indice === 0 ? SIETE_DE_LA_FICHA : SIETE);
  const pedir = (ruta: string, cookie: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });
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

  const rutasDe = (id: string): [string, string][] => [
    ['GET /api/mis-alumnos/{id}', rutaMiAlumno(id)],
    ['GET /api/mis-alumnos/{id}/asistencias', rutaMiAsistencia(id)],
    ['GET /api/mis-alumnos/{id}/asistencias?mes=2026-11', rutaMiAsistencia(id, '2026-11')],
    ['GET /api/mis-alumnos/{id}/asistencias?mes=2026-10', rutaMiAsistencia(id, '2026-10')],
  ];

  it('control: el alumno propio responde 200 en las cuatro direcciones', async () => {
    for (const [nombre, ruta] of rutasDe(propio)) {
      const respuesta = await pedir(ruta, sesiones.e1);

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
    }
  });

  it('los siete casos responden 404 NO_ENCONTRADO con el mismo cuerpo, byte a byte, que el 404 de la 008 de un alumno que no existe', async () => {
    const deLa008 = await pedir(`/api/alumnos/${randomUUID()}/carnet`, sesiones.admin);
    expect([deLa008.status, codigoDe(deLa008)], 'control: el 404 de la 008').toEqual([404, 'NO_ENCONTRADO']);

    for (const [indice, ruta] of rutasDe('{id}').entries()) {
      const cuerpos = new Set<string>();
      for (const caso of casosDeLaRuta(indice)) {
        const id = ids[caso] as string;
        const respuesta = await pedir(rutasDe(id)[indice]?.[1] as string, sesiones.e1);

        expect(
          [respuesta.status, codigoDe(respuesta)],
          `${ruta[0]} (${caso}): ${respuesta.texto.slice(0, 200)}`,
        ).toEqual([404, 'NO_ENCONTRADO']);
        cuerpos.add(respuesta.texto);
      }

      expect([...cuerpos], `${ruta[0]}: los siete cuerpos son idénticos`).toHaveLength(1);
      expect([...cuerpos][0], `${ruta[0]}: es el cuerpo de la 008`).toBe(deLa008.texto);
    }
  });

  it('el cuerpo no lleva el id pedido ni el apellido de nadie, y las cabeceras de los siete son las mismas', async () => {
    const cabeceras = new Set<string>();

    for (const [indice] of rutasDe('{id}').entries()) {
      for (const caso of casosDeLaRuta(indice)) {
        const [nombre, ruta] = rutasDe(ids[caso] as string)[indice] as [string, string];
        const respuesta = await pedir(ruta, sesiones.e1);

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

  it('el alumno de otro entrenador, el que fue suyo en M−1 y el que será suyo en M+1 tienen la ficha en 200 y sin clases', async () => {
    for (const caso of ['de otro entrenador', 'fue suyo en M−1', 'será suyo en M+1']) {
      const respuesta = await pedir(rutaMiAlumno(ids[caso] as string), sesiones.e1);

      expect(respuesta.status, `${caso}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      expect(fichaDelEntrenadorDe(respuesta).clases, caso).toEqual([]);
    }
  });

  it('E2 ve la asistencia de su alumno y E1 solo su ficha: el 404 de la asistencia es de quien pregunta, no del alumno', async () => {
    const deE2 = ids['de otro entrenador'] as string;

    const fichaE2 = await pedir(rutaMiAlumno(deE2), sesiones.e2);
    const asistenciaE2 = await pedir(rutaMiAsistencia(deE2), sesiones.e2);
    const fichaE1 = await pedir(rutaMiAlumno(deE2), sesiones.e1);
    const asistenciaE1 = await pedir(rutaMiAsistencia(deE2), sesiones.e1);

    expect(fichaDelEntrenadorDe(fichaE2).clases.map((clase) => clase.id)).toEqual([esc.c2.id]);
    expect(asistenciaE2.status, asistenciaE2.texto.slice(0, 200)).toBe(200);
    expect(fichaDelEntrenadorDe(fichaE1).clases).toEqual([]);
    expect([asistenciaE1.status, codigoDe(asistenciaE1)]).toEqual([404, 'NO_ENCONTRADO']);
  });
});
