// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { ponerCupo, retenerHoras } from '../../utilidades/cupos-por-hora';
import { agendarApi, crearAlumnoDeAgenda, cuerpoAgendar, LUNES_14_DIC } from '../../utilidades/escenario-agenda';
import { cambiarMatricula, en } from '../../utilidades/escenario-asistencia';
import { cambiarNivelConHorario } from '../../utilidades/escenario-cambio-nivel';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { cambiarHorario, crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import {
  enviarPublico,
  type EscenarioMesSiguiente,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import { datosDeComprobante, sembrarRechazada, subirComprobante } from '../../utilidades/escenario-pagos-007b';
import { abrirCajaPara } from '../../utilidades/escenario-renovacion';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  conRetencion,
  cuerpoInscripcion,
  llenarClase,
  type RespuestaApi,
  rutaPublica,
  sembrarSolicitud,
} from '../../utilidades/inscripciones';
import {
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type ClaseDePrueba,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';
import { RUTA_CUPOS } from './ayudantes';

// Criterios 32 y 33 (críticos, RN-11 según D-43): con un lugar libre el lunes a las 07:00 de diciembre, por cada par de vías entra exactamente una y la otra recibe `SIN_CUPO`, sin 500 ni `40P01`, y la ocupación no pasa del cupo.
// Sin tiempos: la prueba toma la fila de `cupos_por_hora` de las 07:00, comprueba con la cadena de bloqueos de PostgreSQL (`pg_locks`) que las dos quedan esperando, en orden, y la suelta.
// «Ahora» es el martes 1/12/2026 a las 10:00 de Lima: diciembre es el mes en curso y todas las vías compiten por el mismo día, hora y mes. Las renovaciones y la asistencia en otro horario, que compiten en otro mes o en un instante de clase,
// se cruzan en las pruebas protegidas de mensualidades y de fuera de horario.

const AHORA = enLima('2026-12-01', '10:00');
const DIC = { anio: 2026, mes: 12 };
const LUNES_7 = [{ diaSemana: 1, horaInicio: '07:00' }];

interface Via {
  nombre: string;
  estadoSiGana: number;
  preparar: () => Promise<() => Promise<RespuestaApi>>;
}

describe('el último cupo de una hora (criterios 32 y 33)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan07: PlanDePrueba;
  let lunes07: ClaseDePrueba;

  const A = () => esc.e.A.id;
  /** Cada clase con su entrenador: nadie tiene dos en el mismo bloque. */
  const clase = async (dia: number, hora: string, nivel = 'BASICO') =>
    crearClaseDePrueba(A(), (await crearEntrenadorDePrueba(A())).id, { nivel, dia_semana: dia, hora_inicio: hora });

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    await ponerCupo(A(), '07:00', 1);
    await ponerCupo(A(), '08:00', 20);
    await ponerCupo(A(), '10:00', 20);
    plan07 = await crearPlanDePrueba(A(), {
      nombre: 'Uno por semana a las 7',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [1, 2],
      franjas_permitidas: ['07:00', '08:00'],
      niveles_aplicables: ['BASICO', 'INTERMEDIO', 'AVANZADO'],
    });
    lunes07 = await clase(1, '07:00');
    ctx.reloj.fijar(AHORA);
    cookies = en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Las matrículas y extras que ocupan el lunes a las 07:00 de diciembre (como dueño; el extra más alto de un solo día). */
  async function ocupacion(): Promise<number> {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT (SELECT count(*) FROM matricula_horarios h JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
                WHERE h.academia_id = $1::uuid AND h.dia_semana = 1 AND h.hora_inicio = '07:00' AND m.anio = 2026 AND m.mes = 12
                  AND (m.estado = 'VIGENTE' OR (m.estado = 'RESERVADA' AND (m.reserva_vence_en IS NULL OR m.reserva_vence_en > $2::timestamptz))))::int
            + (SELECT count(*) FROM recuperaciones_agendadas r JOIN clases c ON c.academia_id = r.academia_id AND c.id = r.clase_id
                WHERE r.academia_id = $1::uuid AND r.estado = 'AGENDADA' AND r.fecha = DATE '2026-12-14' AND c.hora_inicio = '07:00')::int
            + (SELECT count(*) FROM recuperaciones_cierre rc JOIN matricula_horarios h ON h.academia_id = rc.academia_id
                 JOIN matriculas m ON m.academia_id = h.academia_id AND m.id = h.matricula_id
                 JOIN clases c ON c.academia_id = rc.academia_id AND c.id = rc.clase_id AND c.dia_semana = h.dia_semana AND c.hora_inicio = h.hora_inicio AND c.nivel = h.nivel
                WHERE rc.academia_id = $1::uuid AND rc.fecha = DATE '2026-12-14' AND rc.hora_inicio = '07:00' AND m.mes = 12)::int AS n`,
      [A(), AHORA],
      { academiaId: A() },
    );
    return (rows[0] as { n: number }).n;
  }

  async function envio(sobre: Record<string, unknown> = {}) {
    return cuerpoInscripcion(esc.e, { plan: plan07, clases: [lunes07], ahora: AHORA, sobre });
  }
  const guardarCupo0700 = (cupo: number) =>
    ctx.http.enviar('PUT', RUTA_CUPOS, { cuerpo: { cupos: [{ horaInicio: '07:00', cupo }] }, cookie: cookies.admin });
  const enviarEnRecepcion = (cuerpo: unknown) =>
    ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion'), { cuerpo, cookie: cookies.secretaria });

  /** Un alumno de A con matrícula de diciembre `VIGENTE` los martes a las 08:00 (para cambiarlo al lunes a las 07:00). */
  async function alumnoDeMartes() {
    ctx.reloj.fijar(AHORA);
    const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: plan07, claseIds: [esc.martes08.id] });
    await cambiarMatricula(A(), alumno.matriculaId, {
      anio: 2026,
      mes: 12,
      fecha_inicio: '2026-12-01',
      fecha_fin: '2026-12-31',
      estado: 'VIGENTE',
    });
    return alumno;
  }
  const rechazada = () =>
    sembrarRechazada(esc.e, { planId: plan07.id, claseIds: [lunes07.id], mes: DIC, ahora: AHORA });

  const vias: Record<string, Via> = {
    publico: {
      nombre: 'la inscripción pública',
      estadoSiGana: 201,
      preparar: async () => {
        const cuerpo = await envio();
        return () => enviarPublico(ctx, cuerpo);
      },
    },
    recepcion: {
      nombre: 'la inscripción en recepción',
      estadoSiGana: 201,
      preparar: async () => {
        const cuerpo = await envio({ alumno: { nivel: 'INTERMEDIO' } });
        return () => enviarEnRecepcion(cuerpo);
      },
    },
    horario: {
      nombre: 'el cambio de horario',
      estadoSiGana: 200,
      preparar: async () => {
        const alumno = await alumnoDeMartes();
        return () => cambiarHorario(ctx, cookies.secretaria, alumno.matriculaId, [lunes07.id]);
      },
    },
    nivel: {
      nombre: 'el cambio de nivel con horario',
      estadoSiGana: 200,
      preparar: async () => {
        const alumno = await alumnoDeMartes();
        return () => cambiarNivelConHorario(ctx, cookies.secretaria, alumno.alumnoId, alumno.matriculaId, [lunes07.id]);
      },
    },
    cobro: {
      nombre: 'el cobro tras un rechazo',
      estadoSiGana: 201,
      preparar: async () => {
        const solicitud = await rechazada();
        return () =>
          ctx.http.enviar('POST', rutaCobro(solicitud.solicitudId), {
            cuerpo: cuerpoCobro('42.00'),
            cookie: cookies.secretaria,
          });
      },
    },
    comprobante: {
      nombre: 'el comprobante tras un rechazo',
      estadoSiGana: 201,
      preparar: async () => {
        const solicitud = await rechazada();
        const datos = datosDeComprobante({ claveIdempotencia: randomUUID(), fechaOperacion: '2026-12-01' });
        return () => subirComprobante(ctx, 'academia-a', { token: solicitud.token, datos });
      },
    },
    agenda: {
      nombre: 'la recuperación agendada',
      estadoSiGana: 201,
      preparar: async () => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc);
        ctx.reloj.fijar(AHORA);
        return () => agendarApi(ctx, cookies.secretaria, alumno.h.id, cuerpoAgendar(lunes07.id, LUNES_14_DIC));
      },
    },
    cierre: {
      nombre: 'la recuperación de un cierre',
      estadoSiGana: 200,
      preparar: async () => {
        const miercoles10 = esc.miercoles10;
        await sembrarSolicitud(A(), {
          planId: plan07.id,
          claseIds: [miercoles10.id],
          mes: DIC,
          reservaVenceEn: null,
          creadaEn: enLima('2026-11-05', '10:00'),
        });
        const cierre = await sembrarCierre(esc, { fecha: '2026-12-09', horaInicio: '10:00', horaFin: '11:00' });
        const cuerpo = cuerpoRecuperacion({ fecha: LUNES_14_DIC, horaInicio: '07:00' });
        return () => asignarRecuperacionApi(ctx, cookies.admin, cierre.id, miercoles10.id, cuerpo);
      },
    },
  };

  const nombres = Object.keys(vias);
  const pares = nombres.flatMap((primera, i) =>
    nombres
      .slice(i + 1)
      .map((segunda, j): [string, string] => ((i + j) % 2 === 0 ? [primera, segunda] : [segunda, primera])),
  );

  it.each(pares)(
    'criterio 32: %s y %s por el último lugar: entra la primera y la otra recibe SIN_CUPO',
    async (p, s) => {
      const primera = vias[p] as Via;
      const segunda = vias[s] as Via;
      const enviar = [await primera.preparar(), await segunda.preparar()];
      // La caja de hoy, después de preparar: algún preparativo paga con la caja de otro día.
      await abrirCajaPara(esc, AHORA);
      ctx.reloj.fijar(AHORA);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00'], A()),
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });

      const [gana, pierde] = resultados as [RespuestaApi, RespuestaApi];
      expect(
        todasEsperaron,
        `las dos esperan la fila de la hora: ${gana.texto.slice(0, 200)} / ${pierde.texto.slice(0, 200)}`,
      ).toBe(true);
      expect(gana.status, `${primera.nombre}: ${gana.texto.slice(0, 300)}`).toBe(primera.estadoSiGana);
      expect([pierde.status, pierde.body?.['codigo']], `${segunda.nombre}: ${pierde.texto.slice(0, 300)}`).toEqual([
        409,
        'SIN_CUPO',
      ]);
      expect(pierde.body?.['detalles']).toEqual({ horas: LUNES_7 });
      expect(await ocupacion()).toBe(1);
    },
  );

  describe('criterio 32, casos a) a e)', () => {
    it('b) tres días en un envío con la hora llena en uno: SIN_CUPO solo con ese día y no se escribe ninguno', async () => {
      const miercoles07 = await clase(3, '07:00');
      await llenarClase(A(), miercoles07.id, plan07.id, 1, { mes: DIC });
      const tres = await crearPlanDePrueba(A(), {
        nombre: 'Tres a las 7',
        veces_por_semana: 3,
        clases_por_mes: 12,
        precio: '120.00',
        dias_permitidos: [1, 3, 5],
        franjas_permitidas: ['07:00'],
      });
      const viernes07 = await clase(5, '07:00');
      const antes = await ocupacion();
      const cuerpo = await cuerpoInscripcion(esc.e, {
        plan: tres,
        clases: [lunes07, miercoles07, viernes07],
        ahora: AHORA,
      });

      const respuesta = await enviarPublico(ctx, cuerpo);

      expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(respuesta.body?.['detalles']).toEqual({ horas: [{ diaSemana: 3, horaInicio: '07:00' }] });
      expect(await ocupacion()).toBe(antes);
    });

    it('c) el mismo cupo a las 07:00, una el lunes y otra el martes: entran las dos', async () => {
      const martes07 = await clase(2, '07:00');
      const delLunes = await envio();
      const delMartes = await cuerpoInscripcion(esc.e, { plan: plan07, clases: [martes07], ahora: AHORA });

      const { resultados } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00'], A()),
        enviar: [() => enviarPublico(ctx, delLunes), () => enviarPublico(ctx, delMartes)],
        liberar: 'COMMIT',
      });

      expect(resultados.map((r) => r.status)).toEqual([201, 201]);
    });

    it.each(['el PUT primero', 'la inscripción primero'])(
      'd) bajar el cupo a la ocupación actual a la vez que una inscripción (%s): el orden decide',
      async (orden) => {
        await ponerCupo(A(), '07:00', 2);
        await llenarClase(A(), lunes07.id, plan07.id, 1, { mes: DIC });
        const cuerpo = await envio();
        const bajar = () => guardarCupo0700(1);
        const inscribir = () => enviarPublico(ctx, cuerpo);
        const putPrimero = orden === 'el PUT primero';

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerHoras(['07:00'], A()),
          enviar: putPrimero ? [bajar, inscribir] : [inscribir, bajar],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron).toBe(true);
        expect(resultados.map((r) => [r.status, r.body?.['codigo']])).toEqual(
          putPrimero
            ? [
                [200, undefined],
                [409, 'SIN_CUPO'],
              ]
            : [
                [201, undefined],
                [409, 'CUPO_MENOR_QUE_INSCRITOS'],
              ],
        );
      },
    );

    it.each(['el PUT primero', 'la inscripción primero'])(
      'e) abrir la hora a la vez que una inscripción (%s): 201 o SIN_CUPO, nunca 500',
      async (orden) => {
        await ponerCupo(A(), '07:00', null);
        const cuerpo = await envio();
        const abrir = () => guardarCupo0700(5);
        const inscribir = () => enviarPublico(ctx, cuerpo);
        const putPrimero = orden === 'el PUT primero';

        const { resultados } = await conRetencion({
          academiaId: A(),
          retener: retenerHoras(['07:00'], A()),
          enviar: putPrimero ? [abrir, inscribir] : [inscribir, abrir],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(resultados.map((r) => r.status)).toEqual(putPrimero ? [200, 201] : [409, 200]);
      },
    );

    it('f) un cambio de horario que libera el lugar, antes que una inscripción: la inscripción entra', async () => {
      const alumno = await alumnoDeMartes();
      await cambiarHorario(ctx, cookies.secretaria, alumno.matriculaId, [lunes07.id]);
      const cuerpo = await envio();

      const { resultados } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00', '08:00'], A()),
        enviar: [
          () => cambiarHorario(ctx, cookies.secretaria, alumno.matriculaId, [esc.martes08.id]),
          () => enviarPublico(ctx, cuerpo),
        ],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(resultados.map((r) => r.status)).toEqual([200, 201]);
      expect(await ocupacion()).toBe(1);
    });
  });

  describe('criterio 33: sin interbloqueo', () => {
    it('agendar en la clase y editarla a la vez (la agenda y el PATCH toman primero la hora y después la clase)', async () => {
      const otro = await crearEntrenadorDePrueba(A());
      const agendar = await vias['agenda']!.preparar();
      ctx.reloj.fijar(AHORA);

      const { resultados } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00'], A()),
        enviar: [
          agendar,
          () =>
            ctx.http.enviar('PATCH', `/api/clases/${lunes07.id}`, {
              cuerpo: { entrenadorId: otro.id },
              cookie: cookies.admin,
            }),
        ],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(resultados.map((r) => r.status)).toEqual([201, 200]);
      for (const r of resultados) expect(r.texto).not.toMatch(/40P01|deadlock/i);
    });
  });
});
