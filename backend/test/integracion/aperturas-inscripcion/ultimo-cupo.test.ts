// spec: 031-inscripcion-anticipada (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, criterio 18, aprobada por Bryan): en las respuestas de un cobro, `mes` pasa a `periodo: { desde, hasta, cantidad }`; con un mes, `desde` y `hasta` son ese mes.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conAbreEl, programarApertura, sembrarApertura, T10_DIC } from '../../utilidades/aperturas-inscripcion';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { cambiarHorario, clasesDeLaMatricula } from '../../utilidades/escenario-horario';
import {
  cuerpoParaMes,
  enviarPublico,
  type EscenarioMesSiguiente,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import {
  abrirCajaPara,
  crearAlumnoVencido,
  DICIEMBRE,
  MES_ENERO,
  matriculaDelMes,
  registrarRenovacion,
  resumen,
  sembrarTitulares,
  sinErroresDelServidor,
} from '../../utilidades/escenario-renovacion';
import {
  conRetencion,
  cuerpoInscripcion,
  llenarClase,
  ocupacionDeClase,
  type RespuestaApi,
  retenerClases,
  solicitudDe,
} from '../../utilidades/inscripciones';
import { type Periodo, periodoDe } from '../../utilidades/periodo';

// Criterio 19 (crítico, RN-11, D-06): las pruebas deterministas del criterio 7 de 010d se repiten con `RELOJ` fijo en un día con M+1 abierto solo por la apertura (por ejemplo, el 10/12/2026 con N = 5). Además, un envío para M+1 y un `PUT` que quita la apertura a la vez terminan sin `40P01` ni 500: el envío decide con la apertura que leyó (201 o `MES_CAMBIO`), y nunca se pasa del aforo.
// Cómo se prueba (como el criterio 7 de 010d): con `pg_blocking_pids` (sin esperas fijas), la prueba retiene con `SELECT … FOR UPDATE` la fila de la clase, envía las operaciones en orden, comprueba que esperan y suelta: la primera en llegar a la cola gana. Las pruebas «sin retener nada» corren varias rondas a la vez.
// Lecturas elegidas: (1) c es la clase de los sábados a las 10:00 (aforo 20) y el plan, el de una clase por semana (S/ 40.00); «el último cupo» es el 20 de enero (19 de 20 ocupados); (2) en el cruce con el `PUT` que quita la apertura no se fija quién gana: el envío responde 201 o 409 `MES_CAMBIO` (nada más), el `PUT` responde 200 y la ocupación de enero no pasa del aforo; (3) la espera «todas esperaron» no se exige en las pruebas con el `PUT`, porque el `PUT` no toma las filas
// de las clases y responde sin esperar; (4) los titulares se siembran con su matrícula de diciembre; el cambio de horario lleva una matrícula de enero de la clase de los martes a las 10:00 a c.

const INTERBLOQUEO = /40P01|deadlock|interbloqueo/i;
const ENERO = { anio: 2027, mes: 1 } as const;

describe('el último cupo de enero cuando solo la apertura lo abre (criterio 19)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    ctx.correo.mensajes.length = 0;
    cookies = en(ctx, esc, T10_DIC);
    await abrirCajaPara(esc, T10_DIC);
    await sembrarApertura(esc.e.A.id, '2027-01', '2026-12-10', esc.e.adminA.id);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const ocupacion = (claseId: string, mes: { anio: number; mes: number }) =>
    ocupacionDeClase(A(), claseId, mes, T10_DIC);
  /** El envío de un cliente nuevo para enero en c (plan de una clase por semana de S/ 40.00). */
  const enviarAC = async (): Promise<RespuestaApi> =>
    enviarPublico(ctx, await cuerpoParaMes(esc.e, '2027-01', { plan: esc.planUnDia, clases: [esc.c] }));
  const renovarC = async (alumnoId: string): Promise<RespuestaApi> =>
    (
      await registrarRenovacion(ctx, esc, 'EFECTIVO', cookies.secretaria, alumnoId, {
        total: '40.00',
        seleccion: { mes: MES_ENERO, planId: esc.planUnDia.id, claseIds: [esc.c.id] },
      })
    ).respuesta;
  const tresClases = () => [...[esc.e.lunes, esc.e.miercoles, esc.e.viernes]].sort((a, b) => (a.id < b.id ? -1 : 1));
  const envioConClases = async (clases: { id: string; dia_semana: number; hora_inicio: string }[]) =>
    enviarPublico(ctx, await cuerpoParaMes(esc.e, '2027-01', { clases }));

  describe('dos envíos públicos por el último lugar libre de c', () => {
    it.each([
      ['el primero', 0, 1],
      ['el segundo', 1, 0],
    ])(
      'criterio 19: con un lugar libre en enero (19 de 20) y %s en llegar a la cola: uno 201 y el otro 409 SIN_CUPO; enero queda en 20',
      async (_nombre, quien, otro) => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 19, { mes: ENERO });
        const cuerpos = [
          await cuerpoParaMes(esc.e, '2027-01', { plan: esc.planUnDia, clases: [esc.c] }),
          await cuerpoParaMes(esc.e, '2027-01', { plan: esc.planUnDia, clases: [esc.c] }),
        ];
        const enviar = (i: number) => () => enviarPublico(ctx, cuerpos[i]);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([esc.c.id], A()),
          enviar: [enviar(quien), enviar(otro)],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'los dos envíos debían quedar esperando el bloqueo de la clase').toBe(true);
        const [primera, segunda] = resultados as [RespuestaApi, RespuestaApi];
        expect(primera.status, primera.texto).toBe(201);
        expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(20);
        expect(await ocupacion(esc.c.id, DICIEMBRE)).toBe(0);
      },
    );

    it.each([1, 2, 3])(
      'criterio 19: cinco envíos a la vez (sin retener nada, ronda %i) por dos lugares libres dejan exactamente dos 201, el resto 409 SIN_CUPO, sin 5xx, y enero en 20',
      async () => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 18, { mes: ENERO });
        const cuerpos = [];
        for (let i = 0; i < 5; i++)
          cuerpos.push(await cuerpoParaMes(esc.e, '2027-01', { plan: esc.planUnDia, clases: [esc.c] }));

        const respuestas = await Promise.all(cuerpos.map((cuerpo) => enviarPublico(ctx, cuerpo)));

        sinErroresDelServidor(respuestas);
        expect(respuestas.filter((r) => r.status === 201)).toHaveLength(2);
        expect(respuestas.filter((r) => r.status !== 201).map((r) => resumen(r))).toEqual([
          [409, 'SIN_CUPO'],
          [409, 'SIN_CUPO'],
          [409, 'SIN_CUPO'],
        ]);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(20);
      },
    );
  });

  describe('un envío público y la renovación de un alumno sin prioridad por el último lugar libre', () => {
    it.each([
      ['el envío llega primero', true],
      ['la renovación llega primero', false],
    ])(
      'criterio 19: con un lugar libre en enero (19 de 20) y %s: uno solo ocupa (el primero 201, el otro 409 SIN_CUPO) y enero queda en 20',
      async (_nombre, envioPrimero) => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 19, { mes: ENERO });
        const vencido = await crearAlumnoVencido(ctx, esc);
        const envio = () => enviarAC();
        const renovacion = () => renovarC(vencido.alumnoId);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([esc.c.id], A()),
          enviar: envioPrimero ? [envio, renovacion] : [renovacion, envio],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'las dos operaciones debían quedar esperando el bloqueo de la clase').toBe(true);
        const [primera, segunda] = resultados as [RespuestaApi, RespuestaApi];
        expect(primera.status, primera.texto).toBe(201);
        expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(20);
      },
    );

    it.each([1, 2, 3])(
      'criterio 19: lo mismo a la vez, sin retener nada (ronda %i): un solo ganador y ningún 5xx',
      async () => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 19, { mes: ENERO });
        const vencido = await crearAlumnoVencido(ctx, esc);

        const [envio, renovacion] = await Promise.all([enviarAC(), renovarC(vencido.alumnoId)]);

        sinErroresDelServidor([envio, renovacion]);
        expect([envio.status, renovacion.status].filter((estado) => estado === 201)).toHaveLength(1);
        for (const respuesta of [envio, renovacion]) {
          expect(respuesta.status === 201 || resumen(respuesta)[1] === 'SIN_CUPO', respuesta.texto).toBe(true);
        }
        expect(await ocupacion(esc.c.id, ENERO)).toBe(20);
      },
    );
  });

  describe('un envío público y la renovación de un titular de c, con un solo lugar libre más la reserva del titular', () => {
    it.each([
      ['el envío primero', true],
      ['el titular primero', false],
    ])(
      'criterio 19: con 19 titulares apartados (20 − 19 = 1 lugar para el cliente y 20 para el titular) y %s: los dos 201 y enero queda en 2',
      async (_nombre, envioPrimero) => {
        const titulares = await sembrarTitulares(A(), esc.planUnDia.id, 19, { claseIds: [esc.c.id], mes: DICIEMBRE });
        const envio = () => enviarAC();
        const renovacion = () => renovarC(titulares[0] as string);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([esc.c.id], A()),
          enviar: envioPrimero ? [envio, renovacion] : [renovacion, envio],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron).toBe(true);
        for (const respuesta of resultados) expect(respuesta.status, respuesta.texto).toBe(201);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(2);
        expect(await ocupacion(esc.c.id, DICIEMBRE)).toBe(19);
      },
    );
  });

  describe('un envío público y un cambio de horario (010c) que lleva una matrícula de enero a c por el último lugar libre', () => {
    it.each([
      ['el envío llega primero', true],
      ['el cambio llega primero', false],
    ])(
      'criterio 19: con un lugar libre en c en enero (19 de 20) y %s: uno solo entra (el primero 200 o 201, el otro 409 SIN_CUPO) y enero queda en 20',
      async (_nombre, envioPrimero) => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 19, { mes: ENERO });
        const [alumnoId] = await sembrarTitulares(A(), esc.planUnDia.id, 1, {
          claseIds: [esc.martes10.id],
          mes: ENERO,
        });
        const matricula = await matriculaDelMes(A(), alumnoId as string, ENERO);
        const envio = () => enviarAC();
        const cambio = () => cambiarHorario(ctx, cookies.secretaria, matricula.id, [esc.c.id]);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([esc.c.id], A()),
          enviar: envioPrimero ? [envio, cambio] : [cambio, envio],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'las dos operaciones debían quedar esperando el bloqueo de la clase').toBe(true);
        const [primera, segunda] = resultados as [RespuestaApi, RespuestaApi];
        expect([200, 201], primera.texto).toContain(primera.status);
        expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(20);
        expect(await clasesDeLaMatricula(A(), matricula.id)).toEqual(envioPrimero ? [esc.martes10.id] : [esc.c.id]);
      },
    );
  });

  describe('un envío para M y otro para M+1 de la misma clase, con un lugar libre en cada mes', () => {
    it.each([
      ['el de diciembre primero', true],
      ['el de enero primero', false],
    ])(
      'criterio 19: con 19 de 20 en cada mes y %s: los dos 201 y cada mes queda en 20',
      async (_nombre, diciembrePrimero) => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 19, { mes: DICIEMBRE });
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 19, { mes: ENERO });
        const deDiciembre = async () =>
          enviarPublico(ctx, await cuerpoInscripcion(esc.e, { plan: esc.planUnDia, clases: [esc.c], ahora: T10_DIC }));
        const deEnero = () => enviarAC();

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([esc.c.id], A()),
          enviar: diciembrePrimero ? [deDiciembre, deEnero] : [deEnero, deDiciembre],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron).toBe(true);
        for (const respuesta of resultados) expect(respuesta.status, respuesta.texto).toBe(201);
        const periodos = resultados
          .map((respuesta) => solicitudDe(respuesta).cotizacion['periodo'] as Periodo)
          .sort((a, b) => a.desde.localeCompare(b.desde));
        expect(periodos).toEqual([periodoDe('2026-12'), periodoDe('2027-01')]);
        expect(await ocupacion(esc.c.id, DICIEMBRE)).toBe(20);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(20);
      },
    );
  });

  describe('dos envíos para enero con las mismas clases en orden contrario', () => {
    it.each([
      ['el ascendente llega primero', true],
      ['el descendente llega primero', false],
    ])(
      'criterio 19: [c1, c2, c3] y [c3, c2, c1] con la clase de menor id retenida y %s: los dos terminan sin 40P01 y con 201; la ocupación de cada clase en enero es 2',
      async (_nombre, ascendentePrimero) => {
        const ascendentes = tresClases();
        const descendentes = [...ascendentes].reverse();
        const ascendente = () => envioConClases(ascendentes);
        const descendente = () => envioConClases(descendentes);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([ascendentes[0]?.id as string], A()),
          enviar: ascendentePrimero ? [ascendente, descendente] : [descendente, ascendente],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron, 'los dos envíos debían quedar esperando la clase retenida').toBe(true);
        sinErroresDelServidor(resultados);
        for (const respuesta of resultados) expect(respuesta.status, respuesta.texto).toBe(201);
        for (const clase of ascendentes) expect(await ocupacion(clase.id, ENERO), clase.id).toBe(2);
      },
    );
  });

  describe('un envío para enero y un PUT que quita la apertura a la vez', () => {
    const quitar = () => programarApertura(ctx, cookies.admin, '2027-01', conAbreEl(null));

    it.each([
      ['el envío llega primero', true],
      ['el PUT llega primero', false],
    ])(
      'criterio 19: con un lugar libre (19 de 20) retenida la clase de c y %s: sin 40P01 ni 500; el envío responde 201 o 409 MES_CAMBIO, el PUT 200 y enero no pasa del aforo',
      async (_nombre, envioPrimero) => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 19, { mes: ENERO });
        const envio = () => enviarAC();

        const { resultados } = await conRetencion<RespuestaApi>({
          academiaId: A(),
          retener: retenerClases([esc.c.id], A()),
          enviar: envioPrimero ? [envio, quitar] : [quitar, envio],
          enOrden: true,
          liberar: 'COMMIT',
        });

        const delEnvio = resultados[envioPrimero ? 0 : 1] as RespuestaApi;
        const delPut = resultados[envioPrimero ? 1 : 0] as RespuestaApi;
        sinErroresDelServidor(resultados);
        for (const respuesta of resultados) expect(respuesta.texto).not.toMatch(INTERBLOQUEO);
        expect(delPut.status, delPut.texto).toBe(200);
        expect(
          delEnvio.status === 201 || resumen(delEnvio).join() === '409,MES_CAMBIO',
          `el envío debía dar 201 o MES_CAMBIO y dio HTTP ${delEnvio.status}: ${delEnvio.texto.slice(0, 300)}`,
        ).toBe(true);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(delEnvio.status === 201 ? 20 : 19);
      },
    );

    it.each([1, 2, 3, 4])(
      'criterio 19: a la vez, sin retener nada (ronda %i), con cuatro envíos y el PUT: sin 40P01 ni 500, el PUT 200, cada envío 201 o MES_CAMBIO y enero no pasa del aforo',
      async () => {
        await llenarClase(A(), esc.c.id, esc.planUnDia.id, 17, { mes: ENERO });
        const cuerpos = [];
        for (let i = 0; i < 4; i++)
          cuerpos.push(await cuerpoParaMes(esc.e, '2027-01', { plan: esc.planUnDia, clases: [esc.c] }));

        const [put, ...envios] = await Promise.all([quitar(), ...cuerpos.map((cuerpo) => enviarPublico(ctx, cuerpo))]);

        const todas = [put, ...envios] as RespuestaApi[];
        sinErroresDelServidor(todas);
        for (const respuesta of todas) expect(respuesta.texto).not.toMatch(INTERBLOQUEO);
        expect(put.status, put.texto).toBe(200);
        for (const envio of envios) {
          expect(
            envio.status === 201 || ['MES_CAMBIO', 'SIN_CUPO'].includes(resumen(envio)[1] as string),
            `HTTP ${envio.status}: ${envio.texto.slice(0, 300)}`,
          ).toBe(true);
        }
        expect(await ocupacion(esc.c.id, ENERO)).toBeLessThanOrEqual(20);
        expect(await ocupacion(esc.c.id, ENERO)).toBe(17 + envios.filter((e) => e.status === 201).length);
      },
    );

    it('criterio 19: quitada la apertura, el siguiente envío para enero responde 409 MES_CAMBIO (la apertura se lee en la transacción del envío) y la ocupación no cambia', async () => {
      await llenarClase(A(), esc.c.id, esc.planUnDia.id, 5, { mes: ENERO });
      const quitada = await quitar();

      const envio = await enviarAC();

      expect(quitada.status, quitada.texto).toBe(200);
      expect(resumen(envio), envio.texto).toEqual([409, 'MES_CAMBIO']);
      expect(await ocupacion(esc.c.id, ENERO)).toBe(5);
    });
  });
});
