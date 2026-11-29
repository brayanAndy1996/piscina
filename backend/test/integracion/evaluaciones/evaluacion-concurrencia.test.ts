// spec: 013-evaluaciones-nivel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asistenciasDe, enLima, marcarManual } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ejecutarCierre,
  estadoDeLaMatricula,
  NOVIEMBRE,
  quitarArtefactosDeCierre,
} from '../../utilidades/escenario-cierre';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  agregarMatriculaDeDiciembre,
  camposDelCuerpo,
  contenidoDeLaFila,
  cuerpoEvaluacion,
  evaluacionesDe,
  exigirFuncionalidadDe013,
  rutaEvaluacion,
} from '../../utilidades/escenario-evaluaciones';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Criterio 10 (crítico, RN-18, «Escrituras de usuarios de la academia» de 002): el `PUT` de la evaluación sigue el orden de DT-6 del plan (`bloquearActorVigente` → la fila del alumno con `FOR SHARE` → «ahora» y M → `leerAlumnoDelEntrenador` → escritura). Pruebas deterministas, sin `40P01` ni 500:
//   - dos `PUT` del mismo entrenador para el mismo alumno a la vez: queda una sola fila, con el contenido de uno de los dos;
//   - un `PUT` a la vez que un cambio de horario (010c) que saca al alumno de la única clase de E1: si el cambio se confirma primero, el `PUT` responde 404 y no escribe; si no, el `PUT` se guarda y el cambio sigue;
//   - un `PUT` a la vez que el marcado de asistencia del mismo alumno (009) y que el cierre de mes (010b): los dos terminan.
// Cómo se prueba (como el criterio 39 de la 010c): la prueba retiene la fila del alumno (`SELECT … FOR UPDATE`), envía las dos operaciones en los dos órdenes de llegada (cada una cuando la anterior ya quedó esperando), comprueba con `pg_locks` que las dos esperan y recién entonces suelta. Una implementación que bloquee en otro orden
// (por ejemplo, las matrículas o las clases antes que el alumno, o el alumno con `FOR UPDATE` en el `PUT`) forma un ciclo con la otra operación en alguno de los dos órdenes y termina en `40P01` (500), o hace que el `PUT` guarde después de que el cambio de horario ya lo sacó de las clases de E1.
// Lecturas estrictas elegidas: (1) «sin `40P01`» es: ninguna respuesta 5xx, ningún texto con `40P01`, `deadlock` o `interbloqueo` (ni en las respuestas ni en el registro técnico) y ninguna línea de error en el registro; (2) en los dos `PUT` a la vez, ambos responden 200 y la fila final es el contenido completo de uno de los dos (no una mezcla); (3) el marcado
// se hace el lunes 16/11/2026 a las 18:05 de Lima (la clase de 18:00 de E1): 201 en los dos órdenes, y el `PUT` de noviembre 200; (4) el cierre corre el 1/12 a las 08:00 de Lima con `RELOJ` en ese instante: el alumno tiene noviembre y diciembre `VIGENTE` en c1, el `PUT` es de diciembre (200) y el cierre finaliza la matrícula de noviembre, en los dos órdenes.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
const LUNES_16_A_LAS_18_05 = enLima('2026-11-16', '18:05');
const DIA_1_A_LAS_8 = enLima('2026-12-01', '08:00');
const MOTIVO = 'El alumno pidió otro horario';

type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;
type Orden = 'el PUT llega primero' | 'la otra operación llega primero';
const ORDENES: readonly Orden[] = ['el PUT llega primero', 'la otra operación llega primero'];

describe('el PUT de la evaluación y las demás operaciones del alumno no se interbloquean (criterio 10)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    await quitarArtefactosDeCierre();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    await exigirFuncionalidadDe013(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const errores = () =>
    lineasJson(lineas).filter((registro) => typeof registro['level'] === 'number' && registro['level'] >= 50);

  const guardar = (alumnoId: string, cookie: string, cuerpo: unknown) => (): Promise<Respuesta> =>
    ctx.http.enviar('PUT', rutaEvaluacion(alumnoId), { cookie, cuerpo });

  /**
   * Retiene la fila del alumno, envía las dos operaciones en el orden pedido (el `PUT` primero o después), comprueba que las dos esperan y suelta. Comprueba que no hubo 5xx ni interbloqueo, ni en las
   * respuestas ni en el registro técnico. Devuelve las respuestas por nombre.
   */
  async function cruce(
    alumnoId: string,
    orden: Orden,
    put: () => Promise<Respuesta>,
    otra: () => Promise<Respuesta>,
  ): Promise<{ put: Respuesta; otra: Respuesta }> {
    const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
      academiaId: A(),
      retener: retenerAlumno(A(), alumnoId),
      enviar: orden === 'el PUT llega primero' ? [put, otra] : [otra, put],
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las dos operaciones debían quedar esperando lo que retuvo la prueba').toBe(true);
    sinErroresDelServidor(resultados);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    expect(errores(), 'ninguna operación registró un error').toEqual([]);
    const [primera, segunda] = resultados as [Respuesta, Respuesta];
    return orden === 'el PUT llega primero' ? { put: primera, otra: segunda } : { put: segunda, otra: primera };
  }

  describe.each(ORDENES)('%s', (orden) => {
    it('dos PUT del mismo entrenador para el mismo alumno a la vez: los dos responden 200 y queda una sola fila, con el contenido completo de uno de los dos', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'DosPutZq' });
      const uno = cuerpoEvaluacion({
        crol: 'BASICO',
        pecho: null,
        tiempo25m: 2000,
        observaciones: 'Lo que escribió la primera pestaña',
      });
      const dos = cuerpoEvaluacion({
        crol: 'AVANZADO',
        pecho: 'INTERMEDIO',
        tiempo25m: null,
        observaciones: 'Lo que escribió la segunda pestaña',
      });

      const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
        academiaId: A(),
        retener: retenerAlumno(A(), alumno.alumnoId),
        enviar:
          orden === 'el PUT llega primero'
            ? [guardar(alumno.alumnoId, sesiones.e1, uno), guardar(alumno.alumnoId, sesiones.e1, dos)]
            : [guardar(alumno.alumnoId, sesiones.e1, dos), guardar(alumno.alumnoId, sesiones.e1, uno)],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'los dos PUT debían quedar esperando lo que retuvo la prueba').toBe(true);
      sinErroresDelServidor(resultados);
      for (const respuesta of resultados) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(lineas.join('\n')).not.toMatch(INTERBLOQUEO);
      expect(errores()).toEqual([]);
      const filas = await evaluacionesDe(A(), alumno.alumnoId);
      expect(filas, 'una sola fila').toHaveLength(1);
      expect([camposDelCuerpo(uno), camposDelCuerpo(dos)], 'el contenido de uno de los dos, completo').toContainEqual(
        contenidoDeLaFila(filas[0]!),
      );
    });

    it('el PUT y el cambio de horario (010c) que saca al alumno de la única clase de E1: si el cambio se confirma primero el PUT responde 404 y no escribe; si no, el PUT se guarda y el cambio sigue (200)', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        plan: esc.planUno,
        clasesTotales: 4,
        nombres: 'Carla',
        apellidos: 'CambiaYGuardaZq',
      });

      const { put, otra: cambio } = await cruce(
        alumno.alumnoId,
        orden,
        guardar(alumno.alumnoId, sesiones.e1, cuerpoEvaluacion()),
        () => cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], { motivo: MOTIVO }),
      );

      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);
      const filas = await evaluacionesDe(A(), alumno.alumnoId);
      if (orden === 'el PUT llega primero') {
        expect(put.status, put.texto.slice(0, 300)).toBe(200);
        expect(filas.map((fila) => fila.entrenador_id)).toEqual([esc.E1.id]);
      } else {
        expect([put.status, put.body?.['codigo']], put.texto.slice(0, 300)).toEqual([404, 'NO_ENCONTRADO']);
        expect(filas, 'el PUT no escribió: el alumno ya no era de E1').toEqual([]);
      }
    });

    it('el PUT y el marcado de asistencia (009) del mismo alumno terminan sin 40P01: el PUT responde 200 y el marcado 201', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Dario',
        apellidos: 'MarcaYGuardaZq',
      });
      const cookies = sesionesDe012(ctx, esc, LUNES_16_A_LAS_18_05);

      const { put, otra: marcado } = await cruce(
        alumno.alumnoId,
        orden,
        guardar(alumno.alumnoId, cookies.e1, cuerpoEvaluacion()),
        () => marcarManual(ctx, cookies.secretaria, alumno.alumnoId),
      );

      expect(put.status, put.texto.slice(0, 300)).toBe(200);
      expect(marcado.status, marcado.texto.slice(0, 300)).toBe(201);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
      expect(await evaluacionesDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('el PUT de diciembre y el cierre de mes (010b) a la vez terminan sin 40P01: el PUT responde 200 y el cierre finaliza la matrícula de noviembre', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Eli',
        apellidos: 'CierraYGuardaZq',
      });
      await agregarMatriculaDeDiciembre(esc, alumno, [esc.c1.id]);
      const cookies = sesionesDe012(ctx, esc, DIA_1_A_LAS_8);

      const { put } = await cruce(
        alumno.alumnoId,
        orden,
        guardar(alumno.alumnoId, cookies.e1, cuerpoEvaluacion({ mes: '2026-12' })),
        async () => {
          await ejecutarCierre(ctx, DIA_1_A_LAS_8);
          return { status: 200, texto: '', body: null };
        },
      );

      expect(put.status, put.texto.slice(0, 300)).toBe(200);
      expect(await estadoDeLaMatricula(A(), alumno.alumnoId, NOVIEMBRE)).toBe('FINALIZADA');
      expect(await evaluacionesDe(A(), alumno.alumnoId, 2026, 12)).toHaveLength(1);
    });
  });
});
