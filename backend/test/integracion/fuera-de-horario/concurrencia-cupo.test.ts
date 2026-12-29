// spec: 020-asistencia-otro-horario (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 19, 29 y 32; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cupo del otro horario es el de la hora (`detalles.horas`) y el `PATCH` del aforo pasa a ser el `PUT` del cupo.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diaYHoraDeClase, horarioDeClases, ponerCupo } from '../../utilidades/cupos-por-hora';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { detallesDe, resumen, sinErroresDelServidor } from '../../utilidades/escenario-clases-particulares';
import { conRetencion, type RespuestaApi, retenerClases } from '../../utilidades/inscripciones';
import { lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import {
  AHORA_020,
  autorizadasDe,
  autorizar,
  crearAlumno020,
  type Escenario020,
  INTERBLOQUEO,
  LUNES_14,
  ocupacionDe020,
  ocuparClase,
  operacionesDeCupo,
  prepararEscenarioDe020,
  usadasDe,
} from './ayudantes';

// Criterio 12 (crítico, RN-11, regla «Cupo de una clase»): pruebas deterministas, con la espera comprobada en `pg_locks` (con `pg_blocking_pids`), sin `40P01` ni 500 y con un solo lugar libre en C hoy: dos autorizaciones de alumnos distintos (201 y `SIN_CUPO`); una autorización y el envío de una inscripción pública que incluye C; una autorización y una renovación en efectivo del mes en curso
// que incluye C; una autorización y un cambio de horario que agrega C; una autorización y el cobro tras un rechazo de una matrícula del mes que incluye C; una autorización y un `PATCH` que baja el aforo de C sin confirmar. En cada caso uno gana y el otro responde su código de cupo; la ocupación de C hoy nunca pasa del aforo.
// Cómo se prueba (como en la 018): la prueba retiene con `SELECT … FOR UPDATE` la fila de la clase (la que toma `bloquearClasesParaCupo`), envía las dos operaciones en orden de llegada, comprueba que las dos esperan y recién entonces suelta; gana la primera en llegar a la cola. Cada pareja se prueba en los dos órdenes de llegada. Una implementación que decida el cupo antes de bloquear la clase deja pasar a las dos.
// Lecturas estrictas elegidas: (1) el «aforo 3» de la spec se arma con aforo 20 y 19 matrículas de diciembre en C (un solo lugar libre), el lunes 14/12/2026 a las 19:30 de Lima; (2) la renovación es la tardía de diciembre de un alumno vencido (la del mes en curso), el cambio de horario es el de un alumno de diciembre con el plan de una clase por semana y el cobro es el de una solicitud con el pago rechazado; (3) el `PATCH` se prueba
// con aforo 21 y 20 matrículas (un solo lugar libre): si la autorización entra primero, bajar el aforo a 20 sin confirmar responde 409 `AFORO_MENOR_QUE_INSCRITOS` con `detalles.inscritos` 21 y no escribe; si el `PATCH` entra primero (200, aforo 20), la autorización responde `SIN_CUPO`; (4) «sin `40P01` ni 500» se comprueba también en el registro técnico (ninguna línea con `40P01`, `deadlock` ni
// `interbloqueo` y ninguna de nivel de error); (5) el cambio de horario y el cobro responden su código de cupo de hoy (`SIN_CUPO`); (6) además de las parejas se prueban varias operaciones a la vez por los últimos lugares, sin retener.

type Orden = readonly [string, boolean];
const ORDENES: readonly Orden[] = [
  ['la autorización llega primero', true],
  ['la otra operación llega primero', false],
];

describe('el último cupo de C hoy: la autorización frente a las demás operaciones de cupo (criterio 12)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: Escenario020;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe020(ctx);
    cookies = en(ctx, esc, AHORA_020);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const C = () => esc.lunes19.id;
  const sinInterbloqueo = (respuestas: readonly Pick<RespuestaApi, 'status' | 'texto'>[]) => {
    sinErroresDelServidor(respuestas);
    expect(lineas.join('\n'), 'el registro técnico no menciona un interbloqueo').not.toMatch(INTERBLOQUEO);
    const errores = lineasJson(lineas).filter(
      (registro) => typeof registro['level'] === 'number' && registro['level'] >= 50,
    );
    expect(errores, 'ninguna línea de nivel de error').toEqual([]);
  };
  const ocupacion = () => ocupacionDe020(A(), C(), LUNES_14, AHORA_020);

  /** Envía las operaciones en el orden dado con la clase retenida y comprueba que todas esperaron. */
  async function cruzar(enviar: readonly (() => Promise<RespuestaApi>)[]): Promise<RespuestaApi[]> {
    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: A(),
      retener: retenerClases([C()], A()),
      enviar,
      enOrden: true,
      liberar: 'COMMIT',
    });
    expect(todasEsperaron, 'las operaciones debían quedar esperando el bloqueo de la clase').toBe(true);
    return resultados;
  }

  describe.each(ORDENES)('%s', (_nombre, autorizacionPrimero) => {
    const orden = <T>(autorizacion: T, otra: T): readonly [T, T] =>
      autorizacionPrimero ? [autorizacion, otra] : [otra, autorizacion];

    it('dos autorizaciones de alumnos distintos con un lugar libre: la primera en llegar 201 y la otra 409 SIN_CUPO con el día y la hora en detalles.horas; una sola fila nueva y la ocupación en 20', async () => {
      await ocuparClase(esc, C(), 19);
      const uno = await crearAlumno020(ctx, esc);
      const otro = await crearAlumno020(ctx, esc);

      const [primera, segunda] = await cruzar([
        () => autorizar(ctx, cookies.secretaria, uno, C()),
        () => autorizar(ctx, cookies.secretaria, otro, C()),
      ]);

      expect(primera?.status, primera?.texto.slice(0, 300)).toBe(201);
      expect(resumen(segunda as RespuestaApi), segunda?.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
      expect(detallesDe(segunda as RespuestaApi)).toEqual({ horas: horarioDeClases([C()]) });
      expect(await autorizadasDe(A(), uno.alumnoId)).toHaveLength(1);
      expect(await autorizadasDe(A(), otro.alumnoId)).toEqual([]);
      expect(await usadasDe(A(), otro.matriculaId), 'la perdedora no descuenta').toBe(0);
      expect(await ocupacion()).toBe(20);
      sinInterbloqueo([primera as RespuestaApi, segunda as RespuestaApi]);
    });

    it.each([0, 1, 2, 3])(
      'la autorización y la operación %i de cupo (inscripción pública, renovación en efectivo, cambio de horario, cobro tras un rechazo): gana la primera en llegar y la otra responde 409 SIN_CUPO; la ocupación queda en 20',
      async (indice) => {
        await ocuparClase(esc, C(), 19);
        const alumno = await crearAlumno020(ctx, esc);
        const operacion = operacionesDeCupo(ctx, esc, cookies)[indice];
        const enviarOtra = await operacion!.preparar();
        const autorizacion = () => autorizar(ctx, cookies.secretaria, alumno, C());

        const [primera, segunda] = (await cruzar(orden(autorizacion, enviarOtra))) as [RespuestaApi, RespuestaApi];

        const [deLaAutorizacion, deLaOtra] = autorizacionPrimero ? [primera, segunda] : [segunda, primera];
        if (autorizacionPrimero) {
          expect(deLaAutorizacion.status, `${operacion!.nombre}: ${deLaAutorizacion.texto.slice(0, 300)}`).toBe(201);
          expect(resumen(deLaOtra), `${operacion!.nombre}: ${deLaOtra.texto.slice(0, 300)}`).toEqual([409, 'SIN_CUPO']);
          expect(await autorizadasDe(A(), alumno.alumnoId)).toHaveLength(1);
        } else {
          expect(deLaOtra.status, `${operacion!.nombre}: ${deLaOtra.texto.slice(0, 300)}`).toBe(
            operacion!.estadoSiGana,
          );
          expect(resumen(deLaAutorizacion), deLaAutorizacion.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
          expect(detallesDe(deLaAutorizacion)).toEqual({ horas: horarioDeClases([C()]) });
          expect(await autorizadasDe(A(), alumno.alumnoId), 'la autorización perdida no escribe').toEqual([]);
          expect(await usadasDe(A(), alumno.matriculaId)).toBe(0);
        }
        expect(await ocupacion(), 'la ocupación de C hoy no pasa del aforo').toBe(20);
        sinInterbloqueo([primera, segunda]);
      },
    );

    it('la autorización y un PUT que baja el cupo sin confirmar (cupo 21, 20 matrículas): si la autorización entra primero, el PUT responde 409 CUPO_MENOR_QUE_INSCRITOS con inscritos 21 y no escribe; si el PUT entra primero (200), la autorización responde 409 SIN_CUPO', async () => {
      const { horaInicio } = diaYHoraDeClase(C());
      await ponerCupo(A(), horaInicio, 21);
      await ocuparClase(esc, C(), 20);
      const alumno = await crearAlumno020(ctx, esc);
      const bajar = () =>
        ctx.http.enviar('PUT', '/api/configuracion/cupos-por-hora', {
          cookie: cookies.admin,
          cuerpo: { cupos: [{ horaInicio, cupo: 20 }] },
        });
      const autorizacion = () => autorizar(ctx, cookies.secretaria, alumno, C());

      const [primera, segunda] = (await cruzar(orden(autorizacion, bajar))) as [RespuestaApi, RespuestaApi];

      if (autorizacionPrimero) {
        expect(primera.status, primera.texto.slice(0, 300)).toBe(201);
        expect(resumen(segunda), segunda.texto.slice(0, 300)).toEqual([409, 'CUPO_MENOR_QUE_INSCRITOS']);
        expect(detallesDe(segunda)['horas']).toEqual([{ horaInicio, inscritos: 21 }]);
        expect(await leerAuditoriaDeAcademia(A(), 'CUPOS_POR_HORA_ACTUALIZADOS')).toHaveLength(0);
      } else {
        expect(primera.status, primera.texto.slice(0, 300)).toBe(200);
        expect(resumen(segunda), segunda.texto.slice(0, 300)).toEqual([409, 'SIN_CUPO']);
        expect(await leerAuditoriaDeAcademia(A(), 'CUPOS_POR_HORA_ACTUALIZADOS')).toHaveLength(1);
        expect(await autorizadasDe(A(), alumno.alumnoId)).toEqual([]);
      }
      const cupo = autorizacionPrimero ? 21 : 20;
      expect(await ocupacion(), 'la ocupación no pasa del cupo vigente').toBeLessThanOrEqual(cupo);
      sinInterbloqueo([primera, segunda]);
    });
  });

  describe('sin retener nada: varias operaciones a la vez por los últimos lugares', () => {
    it('cinco autorizaciones de alumnos distintos por tres lugares libres: exactamente tres 201 y dos 409 SIN_CUPO, sin 5xx, y la ocupación en 20', async () => {
      await ocuparClase(esc, C(), 17);
      const alumnos = [];
      for (let i = 0; i < 5; i++) alumnos.push(await crearAlumno020(ctx, esc));

      const respuestas = await Promise.all(alumnos.map((alumno) => autorizar(ctx, cookies.secretaria, alumno, C())));

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(3);
      expect(respuestas.filter((r) => r.status !== 201).map((r) => resumen(r))).toEqual([
        [409, 'SIN_CUPO'],
        [409, 'SIN_CUPO'],
      ]);
      expect(await ocupacion()).toBe(20);
      sinInterbloqueo(respuestas);
    });

    it('tres autorizaciones y dos envíos de la inscripción pública por tres lugares libres: tres ganan y dos reciben SIN_CUPO, sin 5xx, y la ocupación en 20', async () => {
      await ocuparClase(esc, C(), 17);
      const alumnos = [];
      for (let i = 0; i < 3; i++) alumnos.push(await crearAlumno020(ctx, esc));
      const operacion = operacionesDeCupo(ctx, esc, cookies)[0]!;
      const envios = [await operacion.preparar(), await operacion.preparar()];

      const respuestas = await Promise.all([
        autorizar(ctx, cookies.secretaria, alumnos[0]!, C()),
        envios[0]!(),
        autorizar(ctx, cookies.secretaria, alumnos[1]!, C()),
        envios[1]!(),
        autorizar(ctx, cookies.secretaria, alumnos[2]!, C()),
      ]);

      const ganaron = respuestas.filter((r) => r.status === 201);
      expect(ganaron).toHaveLength(3);
      expect(respuestas.filter((r) => r.status !== 201).map((r) => resumen(r))).toEqual([
        [409, 'SIN_CUPO'],
        [409, 'SIN_CUPO'],
      ]);
      expect(await ocupacion()).toBe(20);
      sinInterbloqueo(respuestas);
    });

    it('con la clase llena (20 de 20) cinco autorizaciones a la vez responden todas 409 SIN_CUPO, sin escribir y sin 5xx', async () => {
      await ocuparClase(esc, C(), 20);
      const alumnos = [];
      for (let i = 0; i < 5; i++) alumnos.push(await crearAlumno020(ctx, esc));

      const respuestas = await Promise.all(alumnos.map((alumno) => autorizar(ctx, cookies.secretaria, alumno, C())));

      expect(respuestas.map((r) => resumen(r))).toEqual(Array.from({ length: 5 }, () => [409, 'SIN_CUPO']));
      expect(await ocupacion()).toBe(20);
      sinInterbloqueo(respuestas);
    });
  });
});
