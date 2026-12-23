// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asistenciasDe, enLima, marcarManual } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ejecutarCierre,
  estadoDeLaMatricula,
  NOVIEMBRE,
  quitarArtefactosDeCierre,
} from '../../utilidades/escenario-cierre';
import { crearAlumnoDe012 } from '../../utilidades/escenario-entrenador';
import {
  agregarMatriculaDeDiciembre,
  camposDelCuerpo,
  contenidoDeLaFila,
} from '../../utilidades/escenario-evaluaciones';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { retenerAlumno, sinErroresDelServidor } from '../../utilidades/escenario-renovacion';
import { conRetencion, type Objeto, type RespuestaApi } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import {
  cuerpoEvaluacion,
  enviarEvaluacion,
  type Escenario041,
  exigirTablasDe041,
  type FilaPropuesta,
  leerPropuestas,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';

// Criterio 13 (crítico), concurrencia: dos `PUT` a la vez dejan una sola `PENDIENTE`, con el contenido completo de uno de los dos; ni 500 ni `40P01`, tampoco junto al marcado de asistencia, el cambio de horario o el cierre de mes.
// Cómo se prueba (como la 013): la prueba retiene la fila del alumno (`SELECT … FOR UPDATE`), envía las dos operaciones en los dos órdenes de llegada (cada una cuando la anterior ya quedó esperando), comprueba que las dos esperan y suelta. El `PUT` de la 041a toma la fila del alumno con `FOR UPDATE` (plan, «Evaluación»).
// Lecturas estrictas elegidas: «sin `40P01`» es: ninguna respuesta 5xx, ningún texto con `40P01`, `deadlock` o `interbloqueo` (ni en las respuestas ni en el registro) y ninguna línea de error en el registro; con la 041a el alumno que sale de las clases de E1 sigue visible, así que el `PUT` responde 200 en los dos órdenes;
// con dos contenidos distintos quedan exactamente una `PENDIENTE` y las demás `REEMPLAZADA`; con dos iguales (doble clic), una sola fila.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
const LUNES_16_A_LAS_18_05 = enLima('2026-11-16', '18:05');
const DIA_1_A_LAS_8 = enLima('2026-12-01', '08:00');

type Respuesta = Pick<RespuestaApi, 'status' | 'texto' | 'body'>;
type Orden = 'el PUT llega primero' | 'la otra operación llega primero';
const ORDENES: readonly Orden[] = ['el PUT llega primero', 'la otra operación llega primero'];

const UNO = () =>
  cuerpoEvaluacion({ crol: 'BASICO', tiempo25m: 2000, observaciones: 'Lo que escribió la primera pestaña' });
const DOS = () =>
  cuerpoEvaluacion({
    crol: 'AVANZADO',
    pecho: 'INTERMEDIO',
    tiempo25m: null,
    observaciones: 'Lo que escribió la segunda pestaña',
  });

describe('el PUT de la evaluación pendiente y las demás operaciones del alumno (criterio 13)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: Escenario041;
  let s: ReturnType<typeof sesiones041>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    await quitarArtefactosDeCierre();
    esc = await sembrarEscenario041(ctx);
    s = sesiones041(ctx, esc);
    await exigirTablasDe041();
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const errores = () =>
    lineasJson(lineas).filter((registro) => typeof registro['level'] === 'number' && registro['level'] >= 50);
  const propuestasDe = (alumnoId: string) => leerPropuestas(A(), { alumnoId });
  const contenidoDe = (fila: FilaPropuesta) => contenidoDeLaFila(fila);
  const guardar = (alumnoId: string, cookie: string, cuerpo: Objeto) => (): Promise<Respuesta> =>
    enviarEvaluacion(ctx, cookie, alumnoId, cuerpo);

  function sinInterbloqueos(respuestas: readonly Respuesta[]): void {
    sinErroresDelServidor(respuestas);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    expect(errores(), 'ninguna operación registró un error').toEqual([]);
  }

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
    sinInterbloqueos(resultados);
    const [primera, segunda] = resultados as [Respuesta, Respuesta];
    return orden === 'el PUT llega primero' ? { put: primera, otra: segunda } : { put: segunda, otra: primera };
  }

  /** Exactamente una `PENDIENTE` con el contenido completo de uno de los cuerpos; las demás, `REEMPLAZADA`. */
  async function unaSolaPendiente(alumnoId: string, cuerpos: readonly Objeto[], filasEsperadas: number): Promise<void> {
    const filas = await propuestasDe(alumnoId);
    expect(filas).toHaveLength(filasEsperadas);
    const pendientes = filas.filter((fila) => fila.estado === 'PENDIENTE');
    expect(pendientes, 'una sola PENDIENTE').toHaveLength(1);
    expect(filas.filter((fila) => fila.estado === 'REEMPLAZADA')).toHaveLength(filasEsperadas - 1);
    expect(cuerpos.map(camposDelCuerpo), 'el contenido completo de uno de ellos, sin mezclar').toContainEqual(
      contenidoDe(pendientes[0]!),
    );
  }

  describe.each(['sin pendiente previa', 'con una pendiente previa'])('dos PUT distintos a la vez, %s', (caso) => {
    it.each([['el primero llega antes'], ['el segundo llega antes']])(
      'criterio 13: %s: los dos responden 200 y queda una sola PENDIENTE, sin mezclar contenidos',
      async (llegada) => {
        const alumnoId = esc.x2.alumnoId;
        const conPrevia = caso === 'con una pendiente previa';
        if (conPrevia) {
          await enviarEvaluacion(ctx, s.e1, alumnoId, cuerpoEvaluacion({ observaciones: 'La versión anterior' }));
          expect(await propuestasDe(alumnoId), 'la previa existe').toHaveLength(1);
        }
        const envios = [guardar(alumnoId, s.e1, UNO()), guardar(alumnoId, s.e1, DOS())];

        const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
          academiaId: A(),
          retener: retenerAlumno(A(), alumnoId),
          enviar: llegada === 'el primero llega antes' ? envios : [...envios].reverse(),
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'los dos PUT debían quedar esperando').toBe(true);
        sinInterbloqueos(resultados);
        for (const respuesta of resultados) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
        await unaSolaPendiente(alumnoId, [UNO(), DOS()], conPrevia ? 3 : 2);
      },
    );
  });

  it('criterio 13: dos PUT idénticos a la vez (doble clic) responden 200 y dejan una sola fila', async () => {
    const alumnoId = esc.x1.alumnoId;

    const { resultados, todasEsperaron } = await conRetencion<Respuesta>({
      academiaId: A(),
      retener: retenerAlumno(A(), alumnoId),
      enviar: [guardar(alumnoId, s.e1, UNO()), guardar(alumnoId, s.e1, UNO())],
      enOrden: true,
      liberar: 'COMMIT',
    });

    expect(todasEsperaron).toBe(true);
    sinInterbloqueos(resultados);
    for (const respuesta of resultados) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    await unaSolaPendiente(alumnoId, [UNO()], 1);
  });

  it('criterio 13: seis PUT distintos a la vez, sin retener nada: todos 200, una PENDIENTE y cinco REEMPLAZADA', async () => {
    const alumnoId = esc.x2.alumnoId;
    const cuerpos = Array.from({ length: 6 }, (_, i) =>
      cuerpoEvaluacion({ tiempo25m: 2000 + i, observaciones: `Envío número ${i}` }),
    );

    const resultados = await Promise.all(cuerpos.map((cuerpo) => guardar(alumnoId, s.e1, cuerpo)()));

    sinInterbloqueos(resultados);
    for (const respuesta of resultados) expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    await unaSolaPendiente(alumnoId, cuerpos, 6);
  });

  describe.each(ORDENES)('%s', (orden) => {
    it('criterio 13: el PUT y el cambio de horario que saca al alumno de la clase de E1 terminan bien: 200 los dos y queda la PENDIENTE (el alumno sigue visible)', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        plan: esc.planUno,
        clasesTotales: 4,
        nombres: 'Carla',
        apellidos: 'CambiaYGuardaZq',
      });

      const { put, otra: cambio } = await cruce(alumno.alumnoId, orden, guardar(alumno.alumnoId, s.e1, UNO()), () =>
        cambiarHorario(ctx, s.secretaria, alumno.matriculaId, [esc.c2.id], { motivo: 'El alumno lo pidió' }),
      );

      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);
      expect(put.status, put.texto.slice(0, 300)).toBe(200);
      await unaSolaPendiente(alumno.alumnoId, [UNO()], 1);
    });

    it('criterio 13: el PUT y el marcado de asistencia del mismo alumno terminan bien: 200 y 201', async () => {
      const cookies = sesiones041(ctx, esc, LUNES_16_A_LAS_18_05);

      const { put, otra: marcado } = await cruce(
        esc.x1.alumnoId,
        orden,
        guardar(esc.x1.alumnoId, cookies.e1, UNO()),
        () => marcarManual(ctx, cookies.secretaria, esc.x1.alumnoId),
      );

      expect(put.status, put.texto.slice(0, 300)).toBe(200);
      expect(marcado.status, marcado.texto.slice(0, 300)).toBe(201);
      expect(await asistenciasDe(A(), esc.x1.alumnoId)).toHaveLength(1);
      await unaSolaPendiente(esc.x1.alumnoId, [UNO()], 1);
    });

    it('criterio 13: el PUT de diciembre y el cierre de mes a la vez terminan bien: 200 y el cierre finaliza noviembre', async () => {
      await agregarMatriculaDeDiciembre(esc, esc.x1, [esc.c1.id]);
      const cookies = sesiones041(ctx, esc, DIA_1_A_LAS_8);
      const cuerpo = cuerpoEvaluacion({ mes: '2026-12' });

      const { put } = await cruce(esc.x1.alumnoId, orden, guardar(esc.x1.alumnoId, cookies.e1, cuerpo), async () => {
        await ejecutarCierre(ctx, DIA_1_A_LAS_8);
        return { status: 200, texto: '', body: null };
      });

      expect(put.status, put.texto.slice(0, 300)).toBe(200);
      expect(await estadoDeLaMatricula(A(), esc.x1.alumnoId, NOVIEMBRE)).toBe('FINALIZADA');
      const filas = await propuestasDe(esc.x1.alumnoId);
      expect(filas.map((fila) => [fila.anio, fila.mes, fila.estado])).toEqual([[2026, 12, 'PENDIENTE']]);
    });
  });
});
