// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { ponerCupo } from '../../utilidades/cupos-por-hora';
import { crearAlumnoDeAgenda, sembrarAgendada } from '../../utilidades/escenario-agenda';
import { cambiarMatricula, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import {
  asignarRecuperacionApi,
  cuerpoCambioDeRecuperacion,
  cuerpoRecuperacion,
  leerRecuperaciones,
} from '../../utilidades/escenario-recuperaciones';
import {
  abrirCajaPara,
  cotizarRenovacion,
  cuerpoCotizacionRenovacion,
  pedirOferta,
  registrarRenovacion,
  type Via,
} from '../../utilidades/escenario-renovacion';
import { cuerpoInscripcion, rutaPublica } from '../../utilidades/inscripciones';
import {
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';

// Criterio 30 b (crítico, D-06; ronda 1, F2): si el día cerrado es de M+1, los afectados que deben caber en la hora destino suman a los titulares de la clase cerrada que aún no renuevan
// (quien ya renovó o es titular también de la hora destino no se cuenta dos veces). Y un titular que renueva su propio (día, hora) nunca recibe `SIN_CUPO` por la recuperación de un cierre:
// para él la ocupación no cuenta esos extras (sí los demás). Para quien no es titular, la recuperación sigue contando.
// «Ahora» es el lunes 28/12/2026 a las 10:00 de Lima: diciembre es M, enero es M+1 y está abierta la renovación. Se cierra el miércoles 06/01/2027 de 12:00 a 13:00 y la clase se recupera el
// jueves 07/01 a las 10:00. Los titulares son alumnos (`ALUMNO_ACTIVO`) con su matrícula de diciembre `VIGENTE`.

const AHORA = enLima('2026-12-28', '10:00');
const DICIEMBRE = { anio: 2026, mes: 12 };
const ENERO = '2027-01';
const CERRADO = '2027-01-06';
const DESTINO = { fecha: '2027-01-07', horaInicio: '10:00' };
const JUEVES_10 = { diaSemana: 4, horaInicio: '10:00' };
const SIN_CUPO = [409, 'SIN_CUPO', { horas: [JUEVES_10] }];

describe('recuperación de un cierre y titulares (criterio 30 b)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan: PlanDePrueba;
  let miercoles12: ClaseDePrueba;
  let jueves10: ClaseDePrueba;
  let cierreId: string;

  const A = () => esc.e.A.id;
  /** Cada clase con su entrenador: nadie tiene dos en el mismo bloque. */
  const clase = async (dia: number, hora: string, nivel = 'BASICO') =>
    crearClaseDePrueba(A(), (await crearEntrenadorDePrueba(A())).id, { nivel, dia_semana: dia, hora_inicio: hora });
  const planDe = (veces: number) =>
    crearPlanDePrueba(A(), {
      nombre: `${veces} por semana a cualquier hora`,
      veces_por_semana: veces,
      clases_por_mes: veces * 4,
      precio: `${veces * 40}.00`,
      dias_permitidos: [1, 2, 3, 4, 5, 6],
      franjas_permitidas: ['08:00', '10:00', '12:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    plan = await planDe(1);
    await ponerCupo(A(), '08:00', 20);
    await ponerCupo(A(), '12:00', 20);
    miercoles12 = await clase(3, '12:00');
    jueves10 = await clase(4, '10:00');
    ctx.reloj.fijar(AHORA);
    cookies = en(ctx, esc, AHORA);
    cierreId = (await sembrarCierre(esc, { fecha: CERRADO, horaInicio: '12:00', horaFin: '13:00' })).id;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Un titular: alumno con su matrícula de diciembre `VIGENTE` en esas clases. */
  async function titular(clases: ClaseDePrueba[], suPlan: PlanDePrueba = plan) {
    const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: suPlan, claseIds: clases.map((c) => c.id) });
    await cambiarMatricula(A(), alumno.matriculaId, {
      ...DICIEMBRE,
      fecha_inicio: '2026-12-01',
      fecha_fin: '2026-12-31',
      estado: 'VIGENTE',
    });
    return alumno;
  }

  async function renovar(via: Via, alumnoId: string, clases: ClaseDePrueba[], total = '40.00', suPlan = plan) {
    ctx.reloj.fijar(AHORA);
    const { respuesta } = await registrarRenovacion(ctx, esc, via, cookies.secretaria, alumnoId, {
      seleccion: { mes: ENERO, planId: suPlan.id, claseIds: clases.map((c) => c.id) },
      total,
      fechaOperacion: '2026-12-28',
    });
    return respuesta;
  }

  /** Una persona nueva se inscribe en el formulario público para enero. */
  async function inscribirEnEnero(enClase: ClaseDePrueba) {
    const cuerpo = await cuerpoInscripcion(esc.e, {
      plan,
      clases: [enClase],
      ahora: AHORA,
      sobre: { inscripcion: { mes: ENERO, montoMostrado: '40.00' } },
    });
    return ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion'), { cuerpo });
  }

  const asignar = (destino: object = DESTINO) =>
    asignarRecuperacionApi(ctx, cookies.admin, cierreId, miercoles12.id, cuerpoRecuperacion({ ...destino }));
  const detalle = (r: Awaited<ReturnType<typeof asignar>>) => [r.status, r.body?.['codigo'], r.body?.['detalles']];

  describe('asignar cuenta a los titulares de la clase cerrada que no renovaron', () => {
    it('(a) cupo 2 a las 10:00, 2 titulares del jueves 10:00 y 2 del miércoles cerrado: 409 SIN_CUPO y no escribe', async () => {
      await ponerCupo(A(), '10:00', 2);
      await titular([jueves10]);
      await titular([jueves10]);
      await titular([miercoles12]);
      await titular([miercoles12]);

      const respuesta = await asignar();

      expect(detalle(respuesta), respuesta.texto).toEqual(SIN_CUPO);
      expect(await leerRecuperaciones(A())).toEqual([]);
    });

    it('(a) sin titulares en la hora destino, 2 titulares de la clase cerrada no caben en un cupo de 1', async () => {
      await ponerCupo(A(), '10:00', 1);
      await titular([miercoles12]);
      await titular([miercoles12]);

      const respuesta = await asignar();

      expect(detalle(respuesta), respuesta.texto).toEqual(SIN_CUPO);
      expect(await leerRecuperaciones(A())).toEqual([]);
    });

    it('(a) cambiar la recuperación a una hora donde no caben esos titulares: 409 y queda la de antes', async () => {
      await ponerCupo(A(), '10:00', 1);
      await titular([miercoles12]);
      await titular([miercoles12]);
      const primera = await asignar({ fecha: '2027-01-08', horaInicio: '08:00' });
      expect(primera.status, primera.texto).toBeLessThan(300);
      const antes = await leerRecuperaciones(A());

      const respuesta = await asignarRecuperacionApi(
        ctx,
        cookies.admin,
        cierreId,
        miercoles12.id,
        cuerpoCambioDeRecuperacion({ ...DESTINO }),
      );

      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(await leerRecuperaciones(A())).toEqual(antes);
    });
  });

  describe('nadie se cuenta dos veces y, si todos caben, se asigna', () => {
    it('(b) los titulares que ya renovaron cuentan una sola vez: 2 en un cupo de 2, 200', async () => {
      await ponerCupo(A(), '10:00', 2);
      const uno = await titular([miercoles12]);
      const dos = await titular([miercoles12]);
      await abrirCajaPara(esc, AHORA);
      for (const alumno of [uno, dos]) {
        const renovacion = await renovar('EFECTIVO', alumno.alumnoId, [miercoles12]);
        expect(renovacion.status, renovacion.texto).toBe(201);
      }

      const respuesta = await asignar();

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerRecuperaciones(A())).toHaveLength(1);
    });

    it.each([
      [2, 200],
      [1, 409],
    ])('(a)(b) uno renovó y otro no: son dos afectados; con cupo %s responde %s', async (cupo, estado) => {
      await ponerCupo(A(), '10:00', cupo);
      const renovado = await titular([miercoles12]);
      await titular([miercoles12]);
      await abrirCajaPara(esc, AHORA);
      const renovacion = await renovar('EFECTIVO', renovado.alumnoId, [miercoles12]);
      expect(renovacion.status, renovacion.texto).toBe(201);

      const respuesta = await asignar();

      expect(respuesta.status, respuesta.texto).toBe(estado);
      expect(await leerRecuperaciones(A())).toHaveLength(estado === 200 ? 1 : 0);
    });

    it.each([
      [3, 200],
      [2, 409],
    ])(
      '(c) quien es titular de la hora destino y de la clase cerrada cuenta una vez: son 3 personas; con cupo %s responde %s',
      async (cupo, estado) => {
        await ponerCupo(A(), '10:00', cupo);
        await titular([miercoles12, jueves10], await planDe(2));
        await titular([miercoles12]);
        await titular([jueves10]);

        const respuesta = await asignar();

        expect(respuesta.status, respuesta.texto).toBe(estado);
        expect(await leerRecuperaciones(A())).toHaveLength(estado === 200 ? 1 : 0);
      },
    );

    it('(c) solo cuentan los titulares de la clase cerrada, no los de otra clase a la misma hora: cupo 1, 200', async () => {
      await ponerCupo(A(), '10:00', 1);
      await titular([miercoles12]);
      const intermedio = await titular([await clase(3, '12:00', 'INTERMEDIO')]);
      // Ronda 2: la clase de un titular sin renovar es la de su nivel actual (`alumnos.nivel`).
      await cambiarAlumno(A(), intermedio.alumnoId, { nivel: 'INTERMEDIO' });

      const respuesta = await asignar();

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('(d) con sitio para los 2 del jueves y los 2 del miércoles cerrado: 200 y queda asignada', async () => {
      await ponerCupo(A(), '10:00', 4);
      await titular([jueves10]);
      await titular([jueves10]);
      await titular([miercoles12]);
      await titular([miercoles12]);

      const respuesta = await asignar();

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await leerRecuperaciones(A())).toMatchObject([
        { clase_id: miercoles12.id, fecha: DESTINO.fecha, hora_inicio: DESTINO.horaInicio },
      ]);
    });
  });

  describe('(e) quien entra a la clase cerrada después de asignar no le quita el lugar a los titulares de la hora destino', () => {
    /** Cupo 2, 2 titulares del jueves 10:00; se asigna con la clase cerrada vacía y después entran 2 personas nuevas a ella. */
    async function preparar() {
      await ponerCupo(A(), '10:00', 2);
      const titulares = [await titular([jueves10]), await titular([jueves10])];
      const asignada = await asignar();
      expect(asignada.status, asignada.texto).toBe(200);
      for (let i = 0; i < 2; i += 1) {
        const nueva = await inscribirEnEnero(miercoles12);
        expect(nueva.status, nueva.texto).toBe(201);
      }
      await abrirCajaPara(esc, AHORA);
      ctx.reloj.fijar(AHORA);
      return titulares;
    }

    it('la oferta de renovación no les dice que no hay cupo en su hora', async () => {
      const titulares = await preparar();

      for (const alumno of titulares) {
        const oferta = await pedirOferta(ctx, cookies.secretaria, alumno.alumnoId, ENERO);

        expect(oferta.status, oferta.texto).toBe(200);
        const horas = oferta.body?.['horas'] as { diaSemana: number; horaInicio: string }[];
        expect(horas.find((h) => h.diaSemana === 4 && h.horaInicio === '10:00')).toMatchObject({
          cuposRestantes: 2,
          conPrioridad: true,
        });
      }
    });

    it('la cotización de su renovación responde 200', async () => {
      const [uno] = await preparar();

      const cotizacion = await cotizarRenovacion(
        ctx,
        cookies.secretaria,
        uno!.alumnoId,
        cuerpoCotizacionRenovacion({ mes: ENERO, planId: plan.id, claseIds: [jueves10.id] }),
      );

      expect(cotizacion.status, cotizacion.texto).toBe(200);
    });

    it.each(['EFECTIVO', 'YAPE'] as const)('los dos renuevan su jueves 10:00 (%s): 201', async (via) => {
      const titulares = await preparar();

      for (const alumno of titulares) {
        const renovacion = await renovar(via, alumno.alumnoId, [jueves10]);

        expect(renovacion.status, renovacion.texto).toBe(201);
      }
    });
  });

  describe('(f) para el titular, los demás extras siguen contando', () => {
    /** Una recuperación agendada de enero en la clase del jueves a las 10:00 (no es de un cierre). */
    async function agendar(fecha: string) {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { fechaLimite: '2027-01-31' } });
      await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: jueves10.id,
        fecha,
      });
    }

    it.each(['2027-01-07', '2027-01-14'])(
      'una agendada el %s ocupa el único lugar: el titular recibe 409 SIN_CUPO, haya o no recuperación de cierre',
      async (fecha) => {
        await ponerCupo(A(), '10:00', 1);
        const alumno = await titular([jueves10]);
        const asignada = await asignar();
        expect(asignada.status, asignada.texto).toBe(200);
        const nueva = await inscribirEnEnero(miercoles12);
        expect(nueva.status, nueva.texto).toBe(201);
        await agendar(fecha);
        await abrirCajaPara(esc, AHORA);

        const renovacion = await renovar('EFECTIVO', alumno.alumnoId, [jueves10]);

        expect(detalle(renovacion), renovacion.texto).toEqual(SIN_CUPO);
      },
    );

    it('con cupo 2, una agendada y 2 de la recuperación de cierre el mismo día: el titular renueva, 201', async () => {
      await ponerCupo(A(), '10:00', 2);
      const alumno = await titular([jueves10]);
      const asignada = await asignar();
      expect(asignada.status, asignada.texto).toBe(200);
      for (let i = 0; i < 2; i += 1) {
        const nueva = await inscribirEnEnero(miercoles12);
        expect(nueva.status, nueva.texto).toBe(201);
      }
      await agendar(DESTINO.fecha);
      await abrirCajaPara(esc, AHORA);

      const renovacion = await renovar('EFECTIVO', alumno.alumnoId, [jueves10]);

      expect(renovacion.status, renovacion.texto).toBe(201);
    });
  });

  describe('(g) para quien no es titular, la recuperación de cierre sigue contando', () => {
    /** Cupo 2, se asigna con la clase cerrada vacía y después entran 2 personas nuevas a ella: el jueves 07/01 queda lleno. */
    async function llenarConLaRecuperacion() {
      await ponerCupo(A(), '10:00', 2);
      const asignada = await asignar();
      expect(asignada.status, asignada.texto).toBe(200);
      for (let i = 0; i < 2; i += 1) {
        const nueva = await inscribirEnEnero(miercoles12);
        expect(nueva.status, nueva.texto).toBe(201);
      }
    }

    it('una inscripción nueva del jueves 10:00 recibe 409 SIN_CUPO', async () => {
      await llenarConLaRecuperacion();

      const respuesta = await inscribirEnEnero(jueves10);

      expect(detalle(respuesta), respuesta.texto).toEqual(SIN_CUPO);
    });

    it('un titular de otra hora que renueva pidiendo el jueves 10:00 recibe 409 SIN_CUPO', async () => {
      const viernes8 = await clase(5, '08:00');
      const alumno = await titular([viernes8]);
      await llenarConLaRecuperacion();
      await abrirCajaPara(esc, AHORA);

      const renovacion = await renovar('EFECTIVO', alumno.alumnoId, [jueves10]);

      expect(detalle(renovacion), renovacion.texto).toEqual(SIN_CUPO);
    });
  });
});
