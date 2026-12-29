// spec: 029-ajustes-pruebas (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 23 y 28; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cupo es de la hora y de todos los niveles: cambiar solo de nivel en el mismo día y hora no ocupa nada; `SIN_CUPO` informa `detalles.horas`.
// Actualizada por la 039c (spec 039-cobro, criterio 30; D-43 punto 7, aprobada por Bryan el 23/12/2026): el envío de noviembre se hace desde recepción. No cambia lo que comprueba.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases } from '../../utilidades/cupos-por-hora';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cambiarNivelConHorario,
  delIntermedio,
  type EscenarioDeNivel,
  instantaneaDeNivel,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import { nivelDelAlumno } from '../../utilidades/escenario-evaluaciones';
import {
  cambiarHorario,
  clasesDeLaMatricula,
  horasSinCupo,
  crearAlumnoDeHorario,
  resumen,
} from '../../utilidades/escenario-horario';
import {
  crearAlumnoVencido,
  DICIEMBRE,
  exigirRutasDe010a,
  INSTANTES,
  matriculaDelMes,
  NOVIEMBRE,
  registrarRenovacion,
  sembrarMatriculaDelMes,
  sembrarTitulares,
  sinErroresDelServidor,
} from '../../utilidades/escenario-renovacion';
import {
  conRetencion,
  crearPlanYClaseSabado,
  cuerpoInscripcion,
  llenarClase,
  ocupacionDeClase,
  type RespuestaApi,
  retenerClases,
  rutaPublica,
} from '../../utilidades/inscripciones';
import type { ClaseDePrueba, PlanDePrueba } from '../../utilidades/planes-clases';

// Criterio 2.6 (crítico, RN-11): los días y horas que entran necesitan cupo libre en el mes de la matrícula (038b: el cupo es de la hora, de todos los niveles) (criterio 36 de 010, con las reservas de prioridad si es de M+1); las que se quedan no se vuelven a comprobar. Pruebas deterministas: este cambio y una inscripción pública (005), una renovación (010a) o un cambio de horario (010c) de otro alumno por el último cupo de la misma clase: entra uno solo y el otro recibe `SIN_CUPO`; la ocupación nunca pasa del aforo.
// Cómo se prueba (como en el criterio 36 de la 010c): la prueba retiene con `SELECT … FOR UPDATE` la fila de la clase (la que toma `bloquearClasesParaCupo`), envía las peticiones en orden, comprueba con `pg_locks` que todas esperan y recién entonces suelta: la primera en llegar a la cola gana; se prueba en los dos órdenes de llegada, y a la vez sin retener nada.
// Lecturas estrictas elegidas: (1) «ahora» es el viernes 27/11/2026 a las 10:00 de Lima (dentro de la ventana de renovación de diciembre): la matrícula de M es la de noviembre y la de M+1, la de diciembre; (2) el último cupo se disputa en una clase BASICO (el sábado de las 18:00), porque la inscripción pública y la renovación del escenario pasan a alumnos BASICO: el alumno de este cambio es INTERMEDIO y pasa a BASICO;
// (3) el alumno de M+1 es «titular» de una clase c si tiene una matrícula de M `VIGENTE` con c, sin contar la matrícula que se cambia; (4) `detalles.horas` trae solo las clases que entran y no tienen cupo; (5) un rechazo `SIN_CUPO` no cambia ni el nivel ni las clases.

const AFORO = 20;

describe('el aforo en el cambio de nivel directo (criterio 2.6)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;
  let planSabados: PlanDePrueba;
  let sabado18: ClaseDePrueba;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
    ({ plan: planSabados, clase: sabado18 } = await crearPlanYClaseSabado(esc.e));
    cookies = en(ctx, esc, INSTANTES.viernes27);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const ocupacion = (claseId: string, mes: { anio: number; mes: number }) =>
    ocupacionDeClase(A(), claseId, mes, INSTANTES.viernes27);
  /** Un alumno INTERMEDIO de noviembre con su matrícula del sábado de las 17:00 (plan de una clase por semana), que puede pasar a BASICO con el sábado de las 18:00. */
  const alumnoIntermedioDelSabado = (opciones: { mes?: { anio: number; mes: number } } = {}) =>
    crearAlumnoDeHorario(ctx, esc, {
      nivel: 'INTERMEDIO',
      plan: esc.planUnDia,
      claseIds: [esc.interSabado17.id],
      ...opciones,
    });
  const aBasicoDelSabado18 = (cookie: string, alumno: { alumnoId: string; matriculaId: string }) =>
    cambiarNivelConHorario(ctx, cookie, alumno.alumnoId, alumno.matriculaId, [sabado18.id], {
      nivelActual: 'INTERMEDIO',
      nivel: 'BASICO',
    });

  describe('en el mes en curso (noviembre)', () => {
    it('con un cupo libre (19 de 20) el primero entra (200) y el segundo recibe 409 SIN_CUPO con detalles.horas; la ocupación queda en 20 y el rechazado no cambia ni de nivel ni de clases', async () => {
      await llenarClase(A(), sabado18.id, planSabados.id, AFORO - 1, { mes: NOVIEMBRE });
      const [primero, segundo] = [await alumnoIntermedioDelSabado(), await alumnoIntermedioDelSabado()];

      const entra = await aBasicoDelSabado18(cookies.secretaria, primero);
      const antes = await instantaneaDeNivel(esc);
      const sinCupo = await aBasicoDelSabado18(cookies.secretaria, segundo);

      expect(entra.status, entra.texto).toBe(200);
      expect(resumen(sinCupo), sinCupo.texto).toEqual([409, 'SIN_CUPO']);
      expect(horasSinCupo(sinCupo)).toEqual(horarioDeClases([sabado18.id]));
      expect(await instantaneaDeNivel(esc), 'el rechazo no escribe ni audita').toBe(antes);
      expect(await nivelDelAlumno(A(), primero.alumnoId)).toBe('BASICO');
      expect(await clasesDeLaMatricula(A(), primero.matriculaId)).toEqual([sabado18.id]);
      expect(await nivelDelAlumno(A(), segundo.alumnoId)).toBe('INTERMEDIO');
      expect(await clasesDeLaMatricula(A(), segundo.matriculaId)).toEqual([esc.interSabado17.id]);
      expect(await ocupacion(sabado18.id, NOVIEMBRE)).toBe(AFORO);
    });

    it('con la clase llena (20 de 20) recibe 409 SIN_CUPO y no escribe ni audita', async () => {
      await llenarClase(A(), sabado18.id, planSabados.id, AFORO, { mes: NOVIEMBRE });
      const alumno = await alumnoIntermedioDelSabado();
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await aBasicoDelSabado18(cookies.secretaria, alumno);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(horasSinCupo(respuesta)).toEqual(horarioDeClases([sabado18.id]));
      expect(await instantaneaDeNivel(esc)).toBe(antes);
    });

    it.each([
      [
        'una reserva de 24 horas sin vencer',
        'RESERVADA',
        new Date(INSTANTES.viernes27.getTime() + 3 * 60 * 60 * 1000),
        409,
      ],
      ['una matrícula en verificación (RESERVADA sin vencimiento)', 'RESERVADA', null, 409],
      [
        'una reserva de 24 horas ya vencida',
        'RESERVADA',
        new Date(INSTANTES.viernes27.getTime() - 60 * 60 * 1000),
        200,
      ],
    ] as const)(
      'con 20 matrículas que son %s en la clase, el cambio responde %i',
      async (_nombre, estado, reservaVenceEn, esperado) => {
        await llenarClase(A(), sabado18.id, planSabados.id, AFORO, { mes: NOVIEMBRE, estado, reservaVenceEn });
        const alumno = await alumnoIntermedioDelSabado();

        const respuesta = await aBasicoDelSabado18(cookies.secretaria, alumno);

        expect(respuesta.status, respuesta.texto).toBe(esperado);
        if (esperado === 409) expect(resumen(respuesta)).toEqual([409, 'SIN_CUPO']);
      },
    );

    it('las clases que se quedan no se vuelven a comprobar: con el miércoles INTERMEDIO pasado de su aforo (21 de 20), el cambio del lunes de las 18:00 por el de las 17:00 entra', async () => {
      // Un alumno BASICO cuya matrícula ya está en clases INTERMEDIO: se quedan el miércoles y el viernes, entra el lunes de las 17:00.
      const alumno = await crearAlumnoDeHorario(ctx, esc, { claseIds: delIntermedio(esc) });
      await llenarClase(A(), esc.interMiercoles.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      expect(await ocupacion(esc.interMiercoles.id, NOVIEMBRE), 'el miércoles ya tiene 21 de 20, con el alumno').toBe(
        AFORO + 1,
      );

      const respuesta = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [
        esc.interLunes17.id,
        esc.interMiercoles.id,
        esc.interViernes.id,
      ]);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await ocupacion(esc.interMiercoles.id, NOVIEMBRE), 'la clase que se queda sigue como estaba').toBe(
        AFORO + 1,
      );
      expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe('INTERMEDIO');
    });

    it('con un día que entra con cupo y otro lleno, detalles.horas trae solo el lleno y no se escribe ninguno (ni el que sí tenía cupo)', async () => {
      const alumno = await crearAlumnoDeHorario(ctx, esc);
      await llenarClase(A(), esc.miercoles19.id, esc.e.plan.id, AFORO, { mes: NOVIEMBRE });
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [
        esc.interLunes17.id,
        esc.miercoles19.id,
        esc.interViernes.id,
      ]);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(horasSinCupo(respuesta)).toEqual(horarioDeClases([esc.miercoles19.id]));
      expect(await instantaneaDeNivel(esc)).toBe(antes);
    });
  });

  describe('en el mes siguiente (diciembre) con las reservas de prioridad (D-06)', () => {
    /** Un alumno con la matrícula de diciembre en las clases BASICO de sus tres días y, si se pide, titular de una clase INTERMEDIO en noviembre. */
    async function alumnoDeDiciembre(opciones: { noviembreEn?: readonly string[] } = {}) {
      const alumno = await crearAlumnoDeHorario(ctx, esc, {
        claseIds: opciones.noviembreEn ?? [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id],
      });
      await sembrarMatriculaDelMes(
        A(),
        esc.e.plan.id,
        [alumno.alumnoId],
        [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id],
        DICIEMBRE,
      );
      const diciembre = await matriculaDelMes(A(), alumno.alumnoId, DICIEMBRE);
      return { ...alumno, matriculaDeDiciembreId: diciembre.id };
    }
    const aIntermedioDeDiciembre = (alumno: { alumnoId: string; matriculaDeDiciembreId: string }) =>
      cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaDeDiciembreId, [
        esc.interLunes17.id,
        esc.interMiercoles.id,
        esc.interViernes.id,
      ]);

    it('con 20 titulares de la clase apartados, quien no es titular recibe 409 SIN_CUPO aunque diciembre esté vacío, sin escribir', async () => {
      await sembrarTitulares(A(), esc.e.plan.id, AFORO, { claseIds: [esc.interLunes17.id] });
      const alumno = await alumnoDeDiciembre();
      const antes = await instantaneaDeNivel(esc);

      const respuesta = await aIntermedioDeDiciembre(alumno);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(horasSinCupo(respuesta)).toEqual(horarioDeClases([esc.interLunes17.id]));
      expect(await instantaneaDeNivel(esc)).toBe(antes);
      expect(await ocupacion(esc.interLunes17.id, DICIEMBRE)).toBe(0);
    });

    it('un titular de la clase (con noviembre en ella) la toma con aforo − ocupación de diciembre, sin restarle las reservas: con 19 de diciembre entra (200) y la ocupación queda en 20', async () => {
      await sembrarTitulares(A(), esc.e.plan.id, AFORO - 1, { claseIds: [esc.interLunes17.id] });
      await llenarClase(A(), esc.interLunes17.id, esc.e.plan.id, AFORO - 1, { mes: DICIEMBRE });
      const titular = await alumnoDeDiciembre({
        noviembreEn: [esc.interLunes17.id, esc.e.miercoles.id, esc.e.viernes.id],
      });

      const respuesta = await aIntermedioDeDiciembre(titular);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await ocupacion(esc.interLunes17.id, DICIEMBRE)).toBe(AFORO);
    });

    it('con el mismo estado (19 de diciembre y 19 titulares apartados), quien no es titular recibe SIN_CUPO y la ocupación sigue en 19', async () => {
      await sembrarTitulares(A(), esc.e.plan.id, AFORO - 1, { claseIds: [esc.interLunes17.id] });
      await llenarClase(A(), esc.interLunes17.id, esc.e.plan.id, AFORO - 1, { mes: DICIEMBRE });
      const noTitular = await alumnoDeDiciembre();

      const respuesta = await aIntermedioDeDiciembre(noTitular);

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(esc.interLunes17.id, DICIEMBRE)).toBe(AFORO - 1);
    });
  });

  describe('carreras por el último cupo (deterministas)', () => {
    /** Diciembre con 19 matrículas en la clase y un alumno INTERMEDIO con su matrícula de diciembre en el sábado de las 17:00. */
    async function conUnCupoEnDiciembre() {
      exigirRutasDe010a(ctx.app);
      await llenarClase(A(), sabado18.id, planSabados.id, AFORO - 1, { mes: DICIEMBRE });
      const alumno = await alumnoIntermedioDelSabado({ mes: DICIEMBRE });
      const vencido = await crearAlumnoVencido(ctx, esc);
      return { alumno, vencido };
    }
    const renovarSabado = (alumnoId: string) =>
      registrarRenovacion(ctx, esc, 'YAPE', cookies.secretaria, alumnoId, {
        total: '40.00',
        seleccion: { planId: planSabados.id, claseIds: [sabado18.id] },
      }).then((registro) => registro.respuesta);

    describe('un cambio de nivel y una renovación (010a) por el último cupo de diciembre', () => {
      it.each([
        ['el cambio llega primero', true],
        ['la renovación llega primero', false],
      ])(
        '%s: el primero entra (200 o 201) y el otro recibe 409 SIN_CUPO; la ocupación de diciembre queda en 20',
        async (_nombre, cambioPrimero) => {
          const { alumno, vencido } = await conUnCupoEnDiciembre();
          const cambio = () => aBasicoDelSabado18(cookies.secretaria, alumno);
          const renovacion = () => renovarSabado(vencido.alumnoId);

          const { resultados, todasEsperaron } = await conRetencion({
            academiaId: A(),
            retener: retenerClases([sabado18.id], A()),
            enviar: cambioPrimero ? [cambio, renovacion] : [renovacion, cambio],
            enOrden: true,
            liberar: 'COMMIT',
          });

          expect(todasEsperaron, 'las dos operaciones debían quedar esperando el bloqueo de la clase').toBe(true);
          sinErroresDelServidor(resultados);
          const [primera, segunda] = resultados as [RespuestaApi, RespuestaApi];
          expect(primera.status, primera.texto).toBe(cambioPrimero ? 200 : 201);
          expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
          expect(await ocupacion(sabado18.id, DICIEMBRE)).toBe(AFORO);
          expect(await nivelDelAlumno(A(), alumno.alumnoId)).toBe(cambioPrimero ? 'BASICO' : 'INTERMEDIO');
        },
      );

      it.each([1, 2, 3])(
        'lo mismo a la vez, sin retener nada (ronda %i): un solo ganador y ningún 5xx; la ocupación queda en 20',
        async () => {
          const { alumno, vencido } = await conUnCupoEnDiciembre();

          const respuestas = await Promise.all([
            aBasicoDelSabado18(cookies.secretaria, alumno),
            renovarSabado(vencido.alumnoId),
          ]);

          sinErroresDelServidor(respuestas);
          expect(respuestas.filter((r) => r.status === 200 || r.status === 201)).toHaveLength(1);
          expect(respuestas.filter((r) => r.status === 409).map((r) => resumen(r))).toEqual([[409, 'SIN_CUPO']]);
          expect(await ocupacion(sabado18.id, DICIEMBRE)).toBe(AFORO);
        },
      );
    });

    describe('un cambio de nivel y un envío de la inscripción (005, desde recepción) por el último cupo de noviembre', () => {
      const enviarInscripcion = async () => {
        const cuerpo = await cuerpoInscripcion(esc.e, {
          plan: planSabados,
          clases: [sabado18],
          ahora: INSTANTES.viernes27,
        });
        // El 27/11 el mes en curso solo se inscribe en recepción (039, criterio 30): con la sesión del administrador, otra persona que la del cambio.
        return ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo, { cookie: cookies.admin });
      };

      it.each([
        ['el cambio llega primero', true],
        ['el envío llega primero', false],
      ])(
        'con un cupo libre en noviembre (19 de 20) y %s, uno solo ocupa: el primero 200 o 201 y el otro 409 SIN_CUPO; la ocupación de noviembre queda en 20',
        async (_nombre, cambioPrimero) => {
          await llenarClase(A(), sabado18.id, planSabados.id, AFORO - 1, { mes: NOVIEMBRE });
          const alumno = await alumnoIntermedioDelSabado();
          const cambio = () => aBasicoDelSabado18(cookies.secretaria, alumno);

          const { resultados, todasEsperaron } = await conRetencion({
            academiaId: A(),
            retener: retenerClases([sabado18.id], A()),
            enviar: cambioPrimero ? [cambio, enviarInscripcion] : [enviarInscripcion, cambio],
            enOrden: true,
            liberar: 'COMMIT',
          });

          expect(todasEsperaron, 'las dos operaciones debían quedar esperando el bloqueo de la clase').toBe(true);
          const [primera, segunda] = resultados as [RespuestaApi, RespuestaApi];
          expect(primera.status, primera.texto).toBe(cambioPrimero ? 200 : 201);
          expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
          expect(await ocupacion(sabado18.id, NOVIEMBRE)).toBe(AFORO);
        },
      );

      it.each([1, 2, 3])('lo mismo a la vez, sin retener nada (ronda %i): un solo ganador y ningún 5xx', async () => {
        await llenarClase(A(), sabado18.id, planSabados.id, AFORO - 1, { mes: NOVIEMBRE });
        const alumno = await alumnoIntermedioDelSabado();

        const [cambio, inscripcion] = await Promise.all([
          aBasicoDelSabado18(cookies.secretaria, alumno),
          enviarInscripcion(),
        ]);

        sinErroresDelServidor([cambio, inscripcion]);
        expect([cambio.status === 200, inscripcion.status === 201].filter(Boolean)).toHaveLength(1);
        const perdedora = cambio.status === 200 ? inscripcion : cambio;
        expect(resumen(perdedora), perdedora.texto).toEqual([409, 'SIN_CUPO']);
        expect(await ocupacion(sabado18.id, NOVIEMBRE)).toBe(AFORO);
      });
    });

    describe('un cambio de nivel y un cambio de horario (010c) de otro alumno por el último cupo', () => {
      it.each([
        ['el cambio de nivel llega primero', true],
        ['el cambio de horario llega primero', false],
      ])('%s: el primero es 200 y el otro 409 SIN_CUPO; la ocupación queda en 20', async (_nombre, nivelPrimero) => {
        await llenarClase(A(), sabado18.id, planSabados.id, AFORO - 1, { mes: NOVIEMBRE });
        const deNivel = await alumnoIntermedioDelSabado();
        const deHorario = await crearAlumnoDeHorario(ctx, esc, { plan: esc.planUnDia, claseIds: [esc.sabado17.id] });
        const cambioDeNivel = () => aBasicoDelSabado18(cookies.secretaria, deNivel);
        const cambioDeHorario = () => cambiarHorario(ctx, cookies.secretaria, deHorario.matriculaId, [sabado18.id]);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([sabado18.id], A()),
          enviar: nivelPrimero ? [cambioDeNivel, cambioDeHorario] : [cambioDeHorario, cambioDeNivel],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron).toBe(true);
        sinErroresDelServidor(resultados);
        const [primera, segunda] = resultados as [RespuestaApi, RespuestaApi];
        expect(primera.status, primera.texto).toBe(200);
        expect(resumen(segunda), segunda.texto).toEqual([409, 'SIN_CUPO']);
        expect(await ocupacion(sabado18.id, NOVIEMBRE)).toBe(AFORO);
        expect(await nivelDelAlumno(A(), deNivel.alumnoId)).toBe(nivelPrimero ? 'BASICO' : 'INTERMEDIO');
      });
    });

    describe('dos cambios de nivel por el último cupo', () => {
      it.each([
        ['el primer alumno', 0],
        ['el segundo alumno', 1],
      ])(
        'con un cupo libre (19 de 20) y llegando primero %s, entra solo ese: el otro recibe 409 SIN_CUPO y conserva su nivel y sus clases; la ocupación queda en 20',
        async (_nombre, primero) => {
          await llenarClase(A(), sabado18.id, planSabados.id, AFORO - 1, { mes: NOVIEMBRE });
          const alumnos = [await alumnoIntermedioDelSabado(), await alumnoIntermedioDelSabado()] as const;
          const pedir = (indice: 0 | 1) => () => aBasicoDelSabado18(cookies.secretaria, alumnos[indice]);
          const segundo = (1 - primero) as 0 | 1;

          const { resultados, todasEsperaron } = await conRetencion({
            academiaId: A(),
            retener: retenerClases([sabado18.id], A()),
            enviar: [pedir(primero as 0 | 1), pedir(segundo)],
            enOrden: true,
            liberar: 'COMMIT',
          });

          expect(todasEsperaron).toBe(true);
          sinErroresDelServidor(resultados);
          const [ganadora, perdedora] = resultados as [RespuestaApi, RespuestaApi];
          expect(ganadora.status, ganadora.texto).toBe(200);
          expect(resumen(perdedora), perdedora.texto).toEqual([409, 'SIN_CUPO']);
          expect(await nivelDelAlumno(A(), alumnos[primero as 0 | 1].alumnoId)).toBe('BASICO');
          expect(await clasesDeLaMatricula(A(), alumnos[primero as 0 | 1].matriculaId)).toEqual([sabado18.id]);
          expect(await nivelDelAlumno(A(), alumnos[segundo].alumnoId)).toBe('INTERMEDIO');
          expect(await clasesDeLaMatricula(A(), alumnos[segundo].matriculaId)).toEqual([esc.interSabado17.id]);
          expect(await ocupacion(sabado18.id, NOVIEMBRE)).toBe(AFORO);
        },
      );
    });
  });
});
