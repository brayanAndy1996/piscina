// spec: 038-cupo-por-hora (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima } from '../../utilidades/caja';
import { ponerCupo, retenerHoras } from '../../utilidades/cupos-por-hora';
import { agendarApi, crearAlumnoDeAgenda, cuerpoAgendar, LUNES_14_DIC } from '../../utilidades/escenario-agenda';
import { cambiarMatricula, crearAlumnoDeAsistencia, en, marcar } from '../../utilidades/escenario-asistencia';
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
import {
  abrirCajaPara,
  cotizarRenovacion,
  crearAlumnoVencido,
  cuerpoCotizacionRenovacion,
  diaDeLima,
  registrarRenovacion,
  seleccionDeDiciembre,
} from '../../utilidades/escenario-renovacion';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  conRetencion,
  cuerpoInscripcion,
  llenarClase,
  type RespuestaApi,
  retenerClases,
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
// «Ahora» es el martes 1/12/2026 a las 10:00 de Lima: diciembre es el mes en curso y todas las vías compiten por el mismo día, hora y mes (las renovaciones, de un alumno vencido que renueva diciembre). La asistencia en otro horario solo existe
// mientras dura la clase: sus pares corren el lunes 14/12 a las 07:30, donde sigue compitiendo por las matrículas de diciembre.
// Las once vías del criterio 32: las ocho primeras y las dos renovaciones, todas con todas; la asistencia en otro horario, con las que se pueden hacer a las 07:30 de ese lunes.

const AHORA = enLima('2026-12-01', '10:00');
/** El lunes 14/12 con la clase de las 07:00 en curso. */
const EN_CLASE = enLima('2026-12-14', '07:30');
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
  /** El «ahora» de la prueba en curso: `AHORA`, o `EN_CLASE` en las que marcan asistencia. */
  let ahora: Date;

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
    situarEn(AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  function situarEn(instante: Date): void {
    ahora = instante;
    cookies = en(ctx, esc, instante);
    ctx.reloj.fijar(instante);
  }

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
                WHERE rc.academia_id = $1::uuid AND rc.fecha = DATE '2026-12-14' AND rc.hora_inicio = '07:00' AND m.mes = 12)::int
            + (SELECT count(*) FROM asistencias s WHERE s.academia_id = $1::uuid AND s.tipo = 'FUERA_HORARIO' AND s.fecha = DATE '2026-12-14' AND s.hora_inicio = '07:00')::int AS n`,
      [A(), ahora],
      { academiaId: A() },
    );
    return (rows[0] as { n: number }).n;
  }

  async function envio(sobre: Record<string, unknown> = {}) {
    return cuerpoInscripcion(esc.e, { plan: plan07, clases: [lunes07], ahora, sobre });
  }
  const guardarCupo0700 = (cupo: number) =>
    ctx.http.enviar('PUT', RUTA_CUPOS, { cuerpo: { cupos: [{ horaInicio: '07:00', cupo }] }, cookie: cookies.admin });
  const enviarEnRecepcion = (cuerpo: unknown) =>
    ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion'), { cuerpo, cookie: cookies.secretaria });

  /** Un alumno de A con matrícula de diciembre `VIGENTE` los martes a las 08:00 (para cambiarlo al lunes a las 07:00). */
  async function alumnoDeMartes() {
    ctx.reloj.fijar(ahora);
    const alumno = await crearAlumnoDeHorario(ctx, esc, { plan: plan07, claseIds: [esc.martes08.id] });
    await cambiarMatricula(A(), alumno.matriculaId, {
      anio: 2026,
      mes: 12,
      fecha_inicio: '2026-12-01',
      fecha_fin: '2026-12-31',
      estado: 'VIGENTE',
    });
    ctx.reloj.fijar(ahora);
    return alumno;
  }
  const rechazada = () => sembrarRechazada(esc.e, { planId: plan07.id, claseIds: [lunes07.id], mes: DIC, ahora });

  /** Un alumno vencido que renueva diciembre el lunes a las 07:00, con el total ya cotizado. */
  async function renovacion(via: 'EFECTIVO' | 'YAPE'): Promise<() => Promise<RespuestaApi>> {
    const alumno = await crearAlumnoVencido(ctx, esc);
    ctx.reloj.fijar(ahora);
    const seleccion = { planId: plan07.id, claseIds: [lunes07.id] };
    const cotizacion = await cotizarRenovacion(
      ctx,
      cookies.secretaria,
      alumno.alumnoId,
      cuerpoCotizacionRenovacion(seleccionDeDiciembre(esc, seleccion)),
    );
    // La hora todavía está libre: cotizar no reserva.
    expect(cotizacion.status, cotizacion.texto.slice(0, 300)).toBe(200);
    const total = (cotizacion.body as { cotizacion: { monto: string } }).cotizacion.monto;
    return async () =>
      (
        await registrarRenovacion(ctx, esc, via, cookies.secretaria, alumno.alumnoId, {
          seleccion,
          total,
          fechaOperacion: diaDeLima(ahora),
        })
      ).respuesta;
  }

  const vias: Record<string, Via> = {
    renovacionEfectivo: {
      nombre: 'la renovación en efectivo',
      estadoSiGana: 201,
      preparar: () => renovacion('EFECTIVO'),
    },
    renovacionComprobante: {
      nombre: 'la renovación con comprobante',
      estadoSiGana: 201,
      preparar: () => renovacion('YAPE'),
    },
    otroHorario: {
      nombre: 'la asistencia en otro horario',
      estadoSiGana: 201,
      preparar: async () => {
        const alumno = await alumnoDeMartes();
        const cuerpo = {
          alumnoId: alumno.alumnoId,
          claseId: lunes07.id,
          motivo: 'Llegó a otra hora y pidió entrar a esta clase',
          claveIdempotencia: randomUUID(),
        };
        return () =>
          ctx.http.enviar('POST', '/api/asistencias/fuera-de-horario', { cuerpo, cookie: cookies.secretaria });
      },
    },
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
        const datos = datosDeComprobante({ claveIdempotencia: randomUUID(), fechaOperacion: diaDeLima(ahora) });
        return () => subirComprobante(ctx, 'academia-a', { token: solicitud.token, datos });
      },
    },
    agenda: {
      nombre: 'la recuperación agendada',
      estadoSiGana: 201,
      preparar: async () => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc);
        ctx.reloj.fijar(ahora);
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

  const DE_SIEMPRE = ['publico', 'recepcion', 'horario', 'nivel', 'cobro', 'comprobante', 'agenda', 'cierre'];
  const RENOVACIONES = ['renovacionEfectivo', 'renovacionComprobante'];
  const CON_OTRO_HORARIO = ['publico', 'recepcion', 'horario', 'cobro', 'renovacionEfectivo'];
  const nombres = [...DE_SIEMPRE, ...RENOVACIONES];
  // Cada par una vez, alternando cuál llega primero.
  const pares = [
    ...nombres.flatMap((primera, i) =>
      nombres
        .slice(i + 1)
        .map((segunda, j): [string, string] => ((i + j) % 2 === 0 ? [primera, segunda] : [segunda, primera])),
    ),
    ...CON_OTRO_HORARIO.map((otra, i): [string, string] =>
      i % 2 === 0 ? ['otroHorario', otra] : [otra, 'otroHorario'],
    ),
  ];

  it.each(pares)(
    'criterio 32: %s y %s por el último lugar: entra la primera y la otra recibe SIN_CUPO',
    async (p, s) => {
      const primera = vias[p] as Via;
      const segunda = vias[s] as Via;
      if (p === 'otroHorario' || s === 'otroHorario') situarEn(EN_CLASE);
      const enviar = [await primera.preparar(), await segunda.preparar()];
      // La caja de hoy, después de preparar: algún preparativo paga con la caja de otro día.
      await abrirCajaPara(esc, ahora);
      ctx.reloj.fijar(ahora);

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

  describe('criterio 33: las cuatro combinaciones del orden de bloqueos, sin interbloqueo', () => {
    const sinInterbloqueo = (respuestas: readonly RespuestaApi[]) => {
      for (const r of respuestas) {
        expect(r.status, r.texto.slice(0, 300)).toBeLessThan(500);
        expect(r.texto).not.toMatch(/40P01|deadlock/i);
      }
    };

    /** Retiene lo que las dos van a pedir, las encola en el orden dado, suelta y devuelve las respuestas en ese orden. */
    async function aLaVez(
      enviar: readonly (() => Promise<RespuestaApi>)[],
      retener: Parameters<typeof conRetencion>[0]['retener'],
    ): Promise<RespuestaApi[]> {
      ctx.reloj.fijar(ahora);
      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener,
        enviar,
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(todasEsperaron, resultados.map((r) => r.texto.slice(0, 200)).join(' / ')).toBe(true);
      const respuestas = resultados;
      sinInterbloqueo(respuestas);
      return respuestas;
    }
    const ordenados = <T>(primeroLaPrimera: boolean, a: T, b: T): T[] => (primeroLaPrimera ? [a, b] : [b, a]);

    it.each([
      ['la agenda primero', true],
      ['el PATCH primero', false],
    ])('agendar en la clase y editarla a la vez (%s): 201 y 200', async (_nombre, agendaPrimero) => {
      const otro = await crearEntrenadorDePrueba(A());
      const agendar = await (vias['agenda'] as Via).preparar();
      const editar = () =>
        ctx.http.enviar('PATCH', `/api/clases/${lunes07.id}`, {
          cuerpo: { entrenadorId: otro.id },
          cookie: cookies.admin,
        });

      const respuestas = await aLaVez(ordenados(agendaPrimero, agendar, editar), retenerHoras(['07:00'], A()));

      expect(respuestas.map((r) => r.status)).toEqual(ordenados(agendaPrimero, 201, 200));
    });

    it.each([
      ['la autorización primero', true],
      ['la renovación primero', false],
    ])('autorizar otro horario y renovar a la vez (%s): 201 los dos', async (_nombre, autorizaPrimero) => {
      situarEn(EN_CLASE);
      await ponerCupo(A(), '07:00', 20);
      const autorizar = await (vias['otroHorario'] as Via).preparar();
      const renovar = await (vias['renovacionEfectivo'] as Via).preparar();
      await abrirCajaPara(esc, ahora);

      const respuestas = await aLaVez(ordenados(autorizaPrimero, autorizar, renovar), retenerHoras(['07:00'], A()));

      expect(respuestas.map((r) => r.status)).toEqual([201, 201]);
    });

    it.each([
      ['la recuperación primero', true],
      ['la inscripción primero', false],
    ])('asignar la recuperación de un cierre e inscribir a la vez (%s): 200 y 201', async (_nombre, cierrePrimero) => {
      await ponerCupo(A(), '07:00', 20);
      const asignar = await (vias['cierre'] as Via).preparar();
      const inscribir = await (vias['publico'] as Via).preparar();

      const respuestas = await aLaVez(ordenados(cierrePrimero, asignar, inscribir), retenerHoras(['07:00'], A()));

      expect(respuestas.map((r) => r.status)).toEqual(ordenados(cierrePrimero, 200, 201));
    });

    it.each([
      ['el marcado primero', true],
      ['el cobro primero', false],
    ])('marcar asistencia y cobrar a la vez (%s): 201 los dos', async (_nombre, marcadoPrimero) => {
      situarEn(EN_CLASE);
      await ponerCupo(A(), '07:00', 20);
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [lunes07.id] });
      await cambiarMatricula(A(), alumno.matriculaId, {
        anio: 2026,
        mes: 12,
        fecha_inicio: '2026-12-01',
        fecha_fin: '2026-12-31',
        estado: 'VIGENTE',
      });
      const cobrar = await (vias['cobro'] as Via).preparar();
      await abrirCajaPara(esc, ahora);
      const marcarAsistencia = () => marcar(ctx, 'MANUAL', cookies.secretaria, alumno);

      // La fila de la clase (la toma el marcado) y la de la hora (la toma el cobro).
      const respuestas = await aLaVez(
        ordenados(marcadoPrimero, marcarAsistencia, cobrar),
        retenerClases([lunes07.id], A()),
      );

      expect(respuestas.map((r) => r.status)).toEqual([201, 201]);
    });
  });
});
