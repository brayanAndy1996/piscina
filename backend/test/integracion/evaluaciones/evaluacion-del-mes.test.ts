// spec: 013-evaluaciones-nivel (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 2, 12, 13 y 16; D-43, punto 16 y P6): el `PUT` escribe en `propuestas_evaluacion` y `evaluaciones` queda intacta; los casos «dejó de ser suyo → 404» pasan a 200 (con `MES_CAMBIO` para noviembre el 1/12), y el 404 se comprueba con `INACTIVO`, `CLIENTE` y un alumno de B).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  camposDelCuerpo,
  contenidoDeLaFila,
  crearEvaluacionSembrada,
  cuerpoEvaluacion,
  detallesDe,
  evaluacionesDe,
  exigirFuncionalidadDe013,
  leerEvaluaciones,
  propuestasDe,
  rutaEvaluacion,
} from '../../utilidades/escenario-evaluaciones';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 8 (crítico, RN-18, DR-3, DR-4): solo la evaluación propia del mes en curso. Con la sesión de E1:
//   - el `PUT` nunca crea ni cambia una evaluación de otro entrenador (aunque sea del mismo alumno y del mismo mes) ni de otro mes: la fila es siempre (alumno de la dirección, M, E1), y no hay ruta con el id de una evaluación;
//   - `mes` distinto de M (M−1, M+1, otro año) responde 409 `MES_CAMBIO` con `detalles.mes` igual a M, sin escribir;
//   - un cuerpo con una clave de más (`entrenadorId`, `alumnoId`, `academiaId`, `anio`, `id`) responde 400 `SOLICITUD_INVALIDA`;
//   - desde la 041a: el `PUT` escribe una propuesta en `propuestas_evaluacion` (una `PENDIENTE` por alumno, mes y entrenador; la anterior queda `REEMPLAZADA`) y no toca `evaluaciones`; un alumno que dejó de ser de sus clases
//     (reasignación, cambio de horario, no renovó) sigue visible y se le puede enviar; `INACTIVO`, `CLIENTE` y de otra academia son 404.
// Comprobación: contenido de `evaluaciones` y de `propuestas_evaluacion` antes y después, como dueño.
// Lecturas estrictas elegidas: el mes en curso es noviembre de 2026 (el reloj está en el 15/11 a las 10:00 de Lima); el `PUT` crea la propuesta de E1 con TODOS sus campos (un campo en `null` queda nulo, no hereda el anterior); «no hay ruta con el id de una evaluación» es que `PUT`, `PATCH` y
// `DELETE` sobre `/api/mis-alumnos/{id}/evaluacion/{evaluacionId}` y `/api/evaluaciones/{id}` responden 404 como una ruta inexistente y no cambian nada; «no renovó» es el 1/12 a las 08:00 de Lima con el alumno solo con matrícula de noviembre: diciembre se envía y noviembre es `MES_CAMBIO` (041a, criterio 16); las evaluaciones sembradas son de noviembre y octubre.

const MES_ACTUAL = '2026-11';
const PRIMERO_DE_DICIEMBRE = enLima('2026-12-01', '08:00');
const MOTIVO = 'El alumno pidió otro horario';

describe('la evaluación propia del mes en curso (criterio 8)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    await exigirFuncionalidadDe013(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const guardar = (alumnoId: string, cookie: string, cuerpo: unknown) =>
    pedirCrudo(ctx.app, 'PUT', rutaEvaluacion(alumnoId), { cookie, cuerpo });
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  describe('solo la suya: la fila es siempre (alumno de la dirección, M, E1)', () => {
    it('el PUT crea la propuesta PENDIENTE de E1 y no toca las evaluaciones confirmadas (la de E2 del mismo mes y la de E1 de octubre)', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id, esc.c2.id],
        nombres: 'Ana',
        apellidos: 'DeLosDosZq',
      });
      await crearEvaluacionSembrada(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.E2.id },
        { observaciones: 'Evaluación de E2 de noviembre', nivel_crol: 'AVANZADO' },
      );
      await crearEvaluacionSembrada(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
        { mes: 10, observaciones: 'Evaluación de E1 de octubre', nivel_crol: 'BASICO' },
      );
      const antes = await leerEvaluaciones(A());
      const cuerpo = cuerpoEvaluacion({ observaciones: 'Evaluación de E1 de noviembre' });

      const respuesta = await guardar(alumno.alumnoId, sesiones.e1, cuerpo);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.body?.['evaluacion']).toMatchObject({ mes: MES_ACTUAL, estado: 'PENDIENTE' });
      expect(await leerEvaluaciones(A()), 'lo confirmado no cambia').toEqual(antes);
      const versiones = await propuestasDe(A(), alumno.alumnoId);
      expect(versiones, 'una sola versión').toHaveLength(1);
      expect(versiones[0]).toMatchObject({
        alumno_id: alumno.alumnoId,
        entrenador_id: esc.E1.id,
        anio: 2026,
        mes: 11,
        estado: 'PENDIENTE',
      });
      expect(contenidoDeLaFila(versiones[0]!)).toEqual(camposDelCuerpo(cuerpo));
    });

    it('un segundo PUT distinto deja la primera versión REEMPLAZADA y otra PENDIENTE con todos los campos nuevos (un null borra el anterior); lo confirmado sigue intacto', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id] });
      await crearEvaluacionSembrada(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.E2.id },
        { observaciones: 'De E2' },
      );
      await crearEvaluacionSembrada(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
        { mes: 10, observaciones: 'De octubre' },
      );
      const primero = cuerpoEvaluacion();
      const segundo = cuerpoEvaluacion({
        crol: null,
        espalda: 'AVANZADO',
        pecho: 'INTERMEDIO',
        resistencia: null,
        respiracion: null,
        tiempo25m: null,
        tiempo50m: 3999,
        observaciones: null,
      });
      const confirmadas = await leerEvaluaciones(A());
      expect((await guardar(alumno.alumnoId, sesiones.e1, primero)).status).toBe(200);

      const respuesta = await guardar(alumno.alumnoId, sesiones.e1, segundo);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const versiones = await propuestasDe(A(), alumno.alumnoId);
      expect(versiones.map((fila) => fila.estado).sort()).toEqual(['PENDIENTE', 'REEMPLAZADA']);
      const pendiente = versiones.find((fila) => fila.estado === 'PENDIENTE')!;
      const reemplazada = versiones.find((fila) => fila.estado === 'REEMPLAZADA')!;
      expect(contenidoDeLaFila(pendiente)).toEqual(camposDelCuerpo(segundo));
      expect(contenidoDeLaFila(reemplazada), 'la anterior no se reescribe').toEqual(camposDelCuerpo(primero));
      expect(await leerEvaluaciones(A()), 'las de E2 y la de octubre no cambian').toEqual(confirmadas);
    });

    it('E2 envía la suya sin tocar la de E1: cada propuesta es de quien la envió', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id, esc.c2.id] });
      const deE1 = cuerpoEvaluacion({ crol: 'BASICO', observaciones: 'Lo que vio E1' });
      const deE2 = cuerpoEvaluacion({ crol: 'AVANZADO', observaciones: 'Lo que vio E2' });
      expect((await guardar(alumno.alumnoId, sesiones.e1, deE1)).status).toBe(200);

      const respuesta = await guardar(alumno.alumnoId, sesiones.e2, deE2);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const filas = await propuestasDe(A(), alumno.alumnoId);
      expect(filas).toHaveLength(2);
      expect(filas.map((fila) => fila.estado)).toEqual(['PENDIENTE', 'PENDIENTE']);
      expect(await leerEvaluaciones(A()), 'nada confirmado').toEqual([]);
      expect(contenidoDeLaFila(filas.find((fila) => fila.entrenador_id === esc.E1.id)!)).toEqual(camposDelCuerpo(deE1));
      expect(contenidoDeLaFila(filas.find((fila) => fila.entrenador_id === esc.E2.id)!)).toEqual(camposDelCuerpo(deE2));
    });

    it('no hay ruta con el id de una evaluación: PUT, PATCH y DELETE sobre las direcciones con el id de una evaluación responden 404 como una ruta inexistente y no cambian nada', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
      const evaluacionId = await crearEvaluacionSembrada(A(), { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
      const antes = await instantanea();

      for (const metodo of ['PUT', 'PATCH', 'DELETE']) {
        for (const ruta of [
          `/api/mis-alumnos/${alumno.alumnoId}/evaluacion/${evaluacionId}`,
          `/api/mis-alumnos/${alumno.alumnoId}/evaluaciones/${evaluacionId}`,
          `/api/evaluaciones/${evaluacionId}`,
        ]) {
          for (const cookie of [sesiones.e1, sesiones.admin]) {
            const inexistente = await pedirCrudo(ctx.app, metodo, '/api/ruta-que-no-existe-013', {
              cookie,
              cuerpo: cuerpoEvaluacion(),
            });
            const respuesta = await pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo: cuerpoEvaluacion() });

            expect([respuesta.status, codigoDe(respuesta)], `${metodo} ${ruta}`).toEqual([404, 'NO_ENCONTRADO']);
            expect(respuesta.texto, `${metodo} ${ruta}`).toBe(inexistente.texto);
          }
        }
      }
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('solo del mes en curso: MES_CAMBIO', () => {
    it.each([
      ['el mes anterior (M−1)', '2026-10'],
      ['el mes siguiente (M+1)', '2026-12'],
      ['el mismo mes de otro año (anterior)', '2025-11'],
      ['el mismo mes de otro año (siguiente)', '2027-11'],
      ['el mes de hace un año y un mes', '2025-10'],
    ])(
      'el PUT con %s responde 409 MES_CAMBIO con detalles.mes igual al mes en curso, y no escribe',
      async (_nombre, mes) => {
        const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
        await crearEvaluacionSembrada(
          A(),
          { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
          { observaciones: 'La del mes en curso' },
        );
        await crearEvaluacionSembrada(
          A(),
          { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
          { mes: 10, observaciones: 'La del mes anterior' },
        );
        const antes = await instantanea();
        const evaluacionesAntes = await leerEvaluaciones(A());

        const respuesta = await guardar(
          alumno.alumnoId,
          sesiones.e1,
          cuerpoEvaluacion({ mes, observaciones: 'No debe guardarse' }),
        );

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([409, 'MES_CAMBIO']);
        expect(detallesDe(respuesta)?.['mes']).toBe(MES_ACTUAL);
        expect(respuesta.texto).not.toContain('No debe guardarse');
        expect(await instantanea(), 'ni una fila cambió').toEqual(antes);
        expect(await leerEvaluaciones(A())).toEqual(evaluacionesAntes);
      },
    );

    it('con el mes en curso el mismo cuerpo sí se guarda (control)', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });

      const respuesta = await guardar(alumno.alumnoId, sesiones.e1, cuerpoEvaluacion({ mes: MES_ACTUAL }));

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(await propuestasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await evaluacionesDe(A(), alumno.alumnoId), 'nada confirmado').toEqual([]);
    });
  });

  describe('un cuerpo con una clave de más es 400 SOLICITUD_INVALIDA', () => {
    it.each(['entrenadorId', 'alumnoId', 'academiaId', 'anio', 'id'])(
      'el PUT con la clave %s responde 400 y no escribe',
      async (clave) => {
        const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
        const valores: Record<string, unknown> = {
          entrenadorId: esc.E2.id,
          alumnoId: alumno.alumnoId,
          academiaId: esc.e.B.id,
          anio: 2025,
          id: alumno.alumnoId,
        };
        const antes = await instantanea();

        const respuesta = await guardar(alumno.alumnoId, sesiones.e1, cuerpoEvaluacion({ [clave]: valores[clave] }));

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(await instantanea()).toEqual(antes);
      },
    );
  });

  describe('un alumno que dejó de ser de sus clases sigue visible (041a); el que deja de ser visible responde 404 y no escribe', () => {
    it('a) el administrador reasigna c1 a E2 (004): el PUT de E1 sigue respondiendo 200, E2 envía la suya y lo confirmado no cambia', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'ReasignadaZq' });
      await crearEvaluacionSembrada(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
        { observaciones: 'La de antes de la reasignación' },
      );
      expect(
        (await guardar(alumno.alumnoId, sesiones.e1, cuerpoEvaluacion({ crol: 'AVANZADO' }))).status,
        'control',
      ).toBe(200);
      const cambio = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: sesiones.admin,
        cuerpo: { entrenadorId: esc.E2.id },
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);
      const confirmadas = await leerEvaluaciones(A());

      const comoE1 = await guardar(
        alumno.alumnoId,
        sesiones.e1,
        cuerpoEvaluacion({ crol: 'BASICO', observaciones: 'Ya no está en su clase' }),
      );
      const comoE2 = await guardar(alumno.alumnoId, sesiones.e2, cuerpoEvaluacion({ observaciones: 'Ahora es de E2' }));

      expect(comoE1.status, comoE1.texto.slice(0, 300)).toBe(200);
      expect(comoE2.status, comoE2.texto.slice(0, 300)).toBe(200);
      expect(await leerEvaluaciones(A())).toEqual(confirmadas);
      const pendientes = (await propuestasDe(A(), alumno.alumnoId)).filter((fila) => fila.estado === 'PENDIENTE');
      expect(pendientes.map((fila) => fila.entrenador_id).sort()).toEqual([esc.E1.id, esc.E2.id].sort());
    });

    it('b) la secretaria cambia su horario de c1 a c2 (010c): el PUT de E1 sigue respondiendo 200 y su versión anterior queda reemplazada', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        plan: esc.planUno,
        clasesTotales: 4,
        nombres: 'Carla',
        apellidos: 'CambiadaZq',
      });
      expect((await guardar(alumno.alumnoId, sesiones.e1, cuerpoEvaluacion())).status, 'control').toBe(200);
      const cambio = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], {
        motivo: MOTIVO,
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      const respuesta = await guardar(
        alumno.alumnoId,
        sesiones.e1,
        cuerpoEvaluacion({ crol: 'AVANZADO', observaciones: 'Ya no está en su clase' }),
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect((await propuestasDe(A(), alumno.alumnoId)).map((fila) => fila.estado).sort()).toEqual([
        'PENDIENTE',
        'REEMPLAZADA',
      ]);
      expect((await guardar(alumno.alumnoId, sesiones.e2, cuerpoEvaluacion())).status, 'E2 también').toBe(200);
    });

    it('c) no renovó: el 1/12 a las 08:00 de Lima, con solo la matrícula de noviembre, el PUT de E1 admite diciembre, con noviembre responde 409 MES_CAMBIO y lo confirmado de noviembre no cambia', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Dora', apellidos: 'NoRenovoZq' });
      await crearEvaluacionSembrada(
        A(),
        { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id },
        { observaciones: 'La de noviembre' },
      );
      const confirmadas = await leerEvaluaciones(A());
      const dia1 = sesionesDe012(ctx, esc, PRIMERO_DE_DICIEMBRE);

      const noviembre = await guardar(
        alumno.alumnoId,
        dia1.e1,
        cuerpoEvaluacion({ mes: MES_ACTUAL, observaciones: 'No debe guardarse' }),
      );
      const diciembre = await guardar(alumno.alumnoId, dia1.e1, cuerpoEvaluacion({ mes: '2026-12' }));

      expect([noviembre.status, codigoDe(noviembre)], noviembre.texto.slice(0, 300)).toEqual([409, 'MES_CAMBIO']);
      expect(detallesDe(noviembre)?.['mes']).toBe('2026-12');
      expect(diciembre.status, diciembre.texto.slice(0, 300)).toBe(200);
      expect(await leerEvaluaciones(A())).toEqual(confirmadas);
      expect(await propuestasDe(A(), alumno.alumnoId, 2026, 12)).toHaveLength(1);
      expect(await propuestasDe(A(), alumno.alumnoId, 2026, 11)).toEqual([]);
    });

    it.each([
      ['un alumno INACTIVO', { estadoDelAlumno: 'INACTIVO' }],
      ['un CLIENTE', { estadoDelAlumno: 'CLIENTE' }],
      ['un alumno de otra academia', { academia: 'B' }],
    ] as const)('d) %s no es visible: el PUT responde 404 y no escribe', async (_nombre, opciones) => {
      const esDeB = 'academia' in opciones;
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esDeB ? esc.e.lunesB.id : esc.c1.id], ...opciones });
      const antes = await instantanea();

      const respuesta = await guardar(alumno.alumnoId, sesiones.e1, cuerpoEvaluacion());

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([404, 'NO_ENCONTRADO']);
      expect(await instantanea()).toEqual(antes);
    });

    it('e) el alumno que renovó para diciembre sí es suyo el 1/12: el PUT con diciembre se guarda y con noviembre responde 409 MES_CAMBIO con 2026-12', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Eli',
        apellidos: 'RenovoZq',
        mes: { anio: 2026, mes: 12 },
      });
      const dia1 = sesionesDe012(ctx, esc, PRIMERO_DE_DICIEMBRE);

      const noviembre = await guardar(alumno.alumnoId, dia1.e1, cuerpoEvaluacion({ mes: MES_ACTUAL }));
      const diciembre = await guardar(alumno.alumnoId, dia1.e1, cuerpoEvaluacion({ mes: '2026-12' }));

      expect([noviembre.status, codigoDe(noviembre)], noviembre.texto.slice(0, 300)).toEqual([409, 'MES_CAMBIO']);
      expect(detallesDe(noviembre)?.['mes']).toBe('2026-12');
      expect(diciembre.status, diciembre.texto.slice(0, 300)).toBe(200);
      expect(await propuestasDe(A(), alumno.alumnoId, 2026, 12)).toHaveLength(1);
      expect(await propuestasDe(A(), alumno.alumnoId, 2026, 11)).toEqual([]);
      expect(await leerEvaluaciones(A()), 'nada confirmado').toEqual([]);
    });
  });
});
