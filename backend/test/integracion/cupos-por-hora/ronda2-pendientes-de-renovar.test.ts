// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { cuposEnFormulario, ponerCupo } from '../../utilidades/cupos-por-hora';
import { agendarApi, crearAlumnoDeAgenda, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import { cambiarMatricula, en } from '../../utilidades/escenario-asistencia';
import { cambiarNivelConHorario } from '../../utilidades/escenario-cambio-nivel';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { cambiarHorario, crearAlumnoDeHorario } from '../../utilidades/escenario-horario';
import { type EscenarioMesSiguiente, prepararEscenarioDeMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import {
  asignarRecuperacionApi,
  cuerpoCambioDeRecuperacion,
  cuerpoRecuperacion,
  leerRecuperaciones,
} from '../../utilidades/escenario-recuperaciones';
import {
  abrirCajaPara,
  cuerpoEfectivoRenovacion,
  renovacionDe,
  renovarEnEfectivo,
} from '../../utilidades/escenario-renovacion';
import { cuerpoInscripcion, type RespuestaApi, rutaPublica } from '../../utilidades/inscripciones';
import {
  type ClaseDePrueba,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  crearPlanDePrueba,
  type PlanDePrueba,
} from '../../utilidades/planes-clases';
import { horaDe, leerCuposApi } from './ayudantes';

// Criterio 30 b (crítico, D-06; rondas 1 y 2): mientras M+1 no empieza, los afectados de una recuperación cuyo cierre es de M+1 son los que ya tienen matrícula de M+1 en la clase cerrada y los titulares
// de esa clase que aún no renuevan (reservas de su día y hora cuyo nivel actual es el de la clase). Cuentan así siempre, como extras de esa fecha, para toda vía y toda lectura; un alumno cuenta una vez por
// fecha y hora. Solo la renovación de un titular en su propio (día, hora) no los cuenta.
// «Ahora» es el lunes 28/12/2026 a las 10:00 de Lima (diciembre es M). Se cierra el miércoles 06/01/2027 de 12:00 a 13:00; la recuperación va al jueves 07/01 a las 10:00.
// «Otro horario» no se prueba: solo se marca el mismo día, la recuperación es del mes del cierre (M+1) y desde el 01/01 los que no renovaron ya no cuentan.

const AHORA = enLima('2026-12-28', '10:00');
const ENERO = '2027-01';
const CERRADO = '2027-01-06';
const DESTINO = { fecha: '2027-01-07', horaInicio: '10:00' };
const JUEVES_10 = { diaSemana: 4, horaInicio: '10:00' };
const SIN_CUPO = [409, 'SIN_CUPO', { horas: [JUEVES_10] }];

describe('los titulares que aún no renuevan cuentan en la recuperación de un cierre (criterio 30 b, ronda 2)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;
  let plan: PlanDePrueba;
  let basico12: ClaseDePrueba;
  let intermedio12: ClaseDePrueba;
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
    basico12 = await clase(3, '12:00');
    intermedio12 = await clase(3, '12:00', 'INTERMEDIO');
    jueves10 = await clase(4, '10:00');
    ctx.reloj.fijar(AHORA);
    cookies = en(ctx, esc, AHORA);
    cierreId = (await sembrarCierre(esc, { fecha: CERRADO, horaInicio: '12:00', horaFin: '13:00' })).id;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Un titular: alumno con su matrícula de diciembre `VIGENTE` en esas clases y, si se pide, con otro nivel actual. */
  async function titular(clases: ClaseDePrueba[], opciones: { plan?: PlanDePrueba; nivel?: string } = {}) {
    const alumno = await crearAlumnoDeHorario(ctx, esc, {
      plan: opciones.plan ?? plan,
      claseIds: clases.map((c) => c.id),
    });
    await cambiarMatricula(A(), alumno.matriculaId, {
      anio: 2026,
      mes: 12,
      fecha_inicio: '2026-12-01',
      fecha_fin: '2026-12-31',
      estado: 'VIGENTE',
    });
    if (opciones.nivel) await cambiarAlumno(A(), alumno.alumnoId, { nivel: opciones.nivel });
    return alumno;
  }
  const dosTitulares = async (suClase: ClaseDePrueba, nivel?: string) => [
    await titular([suClase], { nivel }),
    await titular([suClase], { nivel }),
  ];

  const asignar = (claseId: string, destino: object = DESTINO) =>
    asignarRecuperacionApi(ctx, cookies.admin, cierreId, claseId, cuerpoRecuperacion({ ...destino }));
  const detalle = (r: Pick<RespuestaApi, 'status' | 'body'>) => [r.status, r.body?.['codigo'], r.body?.['detalles']];
  const asignada = async (claseId: string, destino: object = DESTINO) => {
    const respuesta = await asignar(claseId, destino);
    expect(respuesta.status, respuesta.texto).toBe(200);
  };

  async function renovar(alumnoId: string, clases: ClaseDePrueba[], total = '40.00', suPlan = plan) {
    ctx.reloj.fijar(AHORA);
    const respuesta = await renovarEnEfectivo(
      ctx,
      cookies.secretaria,
      alumnoId,
      cuerpoEfectivoRenovacion({ mes: ENERO, planId: suPlan.id, claseIds: clases.map((c) => c.id) }, total),
    );
    return { respuesta, matriculaId: () => renovacionDe(respuesta).renovacion.matriculaId };
  }

  /** Una persona nueva se inscribe en el formulario público para enero. */
  async function inscribirEnEnero(enClase: ClaseDePrueba, ahora = AHORA) {
    ctx.reloj.fijar(ahora);
    const cuerpo = await cuerpoInscripcion(esc.e, {
      plan,
      clases: [enClase],
      ahora,
      sobre: { inscripcion: { mes: ENERO, montoMostrado: '40.00' } },
    });
    return ctx.http.enviar('POST', rutaPublica('academia-a', '/inscripcion'), { cuerpo });
  }

  /** Los cupos del jueves 10:00 de enero en el formulario público. */
  async function cuposDelJueves(ahora = AHORA) {
    ctx.reloj.fijar(ahora);
    const formulario = await ctx.http.enviar('GET', rutaPublica('academia-a', `/inscripcion?mes=${ENERO}`), {});
    expect(formulario.status, formulario.texto.slice(0, 300)).toBe(200);
    return cuposEnFormulario(formulario, jueves10.id);
  }

  describe('(a) dos clases del mismo feriado a la misma fecha y hora', () => {
    it('con cupo 2 y 2 titulares en cada una, la segunda recibe 409 SIN_CUPO y no escribe', async () => {
      await ponerCupo(A(), '10:00', 2);
      await dosTitulares(basico12);
      await dosTitulares(intermedio12, 'INTERMEDIO');
      await asignada(basico12.id);

      const segunda = await asignar(intermedio12.id);

      expect(detalle(segunda), segunda.texto).toEqual(SIN_CUPO);
      expect(await leerRecuperaciones(A())).toMatchObject([{ clase_id: basico12.id }]);
    });

    it('cambiar la segunda a esa fecha y hora también cuenta los pendientes de la primera: 409', async () => {
      await ponerCupo(A(), '10:00', 2);
      await dosTitulares(basico12);
      await dosTitulares(intermedio12, 'INTERMEDIO');
      await asignada(basico12.id);
      await asignada(intermedio12.id, { fecha: '2027-01-08', horaInicio: '08:00' });
      const antes = await leerRecuperaciones(A());

      const cambio = await asignarRecuperacionApi(
        ctx,
        cookies.admin,
        cierreId,
        intermedio12.id,
        cuerpoCambioDeRecuperacion({ ...DESTINO }),
      );

      expect([cambio.status, cambio.body?.['codigo']], cambio.texto).toEqual([409, 'SIN_CUPO']);
      expect(await leerRecuperaciones(A())).toEqual(antes);
    });

    it('con cupo 4 se asignan las dos, los cuatro renuevan (201) y la hora sigue llena', async () => {
      await ponerCupo(A(), '10:00', 4);
      const basicos = await dosTitulares(basico12);
      const intermedios = await dosTitulares(intermedio12, 'INTERMEDIO');
      await asignada(basico12.id);
      await asignada(intermedio12.id);
      await abrirCajaPara(esc, AHORA);

      for (const [alumnos, suClase] of [
        [basicos, basico12],
        [intermedios, intermedio12],
      ] as const) {
        for (const alumno of alumnos) {
          const { respuesta } = await renovar(alumno.alumnoId, [suClase]);
          expect(respuesta.status, respuesta.texto).toBe(201);
        }
      }

      expect(await cuposDelJueves()).toBe(0);
    });
  });

  describe('(b) los pendientes cuentan para toda vía', () => {
    it.each([
      [2, 0],
      [3, 1],
    ])(
      'formulario público con cupo %s y 2 pendientes: quedan %s cupos y solo entran esas personas nuevas',
      async (cupo, libres) => {
        await ponerCupo(A(), '10:00', cupo);
        await dosTitulares(basico12);
        await asignada(basico12.id);

        expect(await cuposDelJueves()).toBe(libres);
        for (let i = 0; i < libres; i += 1) {
          const nueva = await inscribirEnEnero(jueves10);
          expect(nueva.status, nueva.texto).toBe(201);
        }
        const sobra = await inscribirEnEnero(jueves10);
        expect(detalle(sobra), sobra.texto).toEqual(SIN_CUPO);
      },
    );

    it.each([
      [2, 409],
      [3, 201],
    ])('agenda de una recuperación el 07/01 con cupo %s y 2 pendientes: %s', async (cupo, estado) => {
      await ponerCupo(A(), '10:00', cupo);
      await dosTitulares(basico12);
      await asignada(basico12.id);
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { fechaLimite: '2027-01-31' } });
      ctx.reloj.fijar(AHORA);

      const agenda = await agendarApi(ctx, cookies.secretaria, alumno.h.id, cuerpoAgendar(jueves10.id, DESTINO.fecha));

      expect([agenda.status, agenda.body?.['codigo']], agenda.texto).toEqual([
        estado,
        estado === 409 ? 'SIN_CUPO' : undefined,
      ]);
    });
  });

  describe('(c) un alumno cuenta una sola vez por fecha y hora', () => {
    it('un pendiente que además es titular de la hora destino ocupa un lugar, antes y después de renovar', async () => {
      await ponerCupo(A(), '10:00', 2);
      const planDos = await planDe(2);
      const alumno = await titular([basico12, jueves10], { plan: planDos });
      await asignada(basico12.id);
      expect(await cuposDelJueves()).toBe(1);
      await abrirCajaPara(esc, AHORA);

      const { respuesta } = await renovar(alumno.alumnoId, [basico12, jueves10], '80.00', planDos);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await cuposDelJueves()).toBe(1);
      const nueva = await inscribirEnEnero(jueves10);
      expect(nueva.status, nueva.texto).toBe(201);
      const sobra = await inscribirEnEnero(jueves10);
      expect(detalle(sobra), sobra.texto).toEqual(SIN_CUPO);
    });
  });

  describe('(d) quien ya renovó en otra hora y pide volver no tiene la exención', () => {
    it.each([
      ['horario', 1, 409],
      ['horario', 2, 200],
      ['nivel', 1, 409],
      ['nivel', 2, 200],
    ] as const)('por cambio de %s, con cupo %s y 1 extra del cierre: %s', async (via, cupo, estado) => {
      await ponerCupo(A(), '10:00', cupo);
      const exTitular = await titular([jueves10]);
      const delCierre = await titular([basico12]);
      await abrirCajaPara(esc, AHORA);
      const suya = await renovar(exTitular.alumnoId, [esc.martes08]);
      expect(suya.respuesta.status, suya.respuesta.texto).toBe(201);
      const otra = await renovar(delCierre.alumnoId, [basico12]);
      expect(otra.respuesta.status, otra.respuesta.texto).toBe(201);
      await asignada(basico12.id);
      ctx.reloj.fijar(AHORA);

      const cambio =
        via === 'horario'
          ? await cambiarHorario(ctx, cookies.secretaria, suya.matriculaId(), [jueves10.id])
          : await cambiarNivelConHorario(ctx, cookies.secretaria, exTitular.alumnoId, suya.matriculaId(), [
              jueves10.id,
            ]);

      if (estado === 409) expect(detalle(cambio), cambio.texto).toEqual(SIN_CUPO);
      else expect(cambio.status, cambio.texto).toBe(200);
    });
  });

  describe('(e) el pendiente cuenta en la clase de su nivel actual', () => {
    /** 2 titulares cuya fila es de la clase básica pero cuyo nivel actual es `INTERMEDIO`. */
    const cambiados = () => dosTitulares(basico12, 'INTERMEDIO');

    it('la recuperación de la clase intermedia los cuenta: no caben en un cupo de 1', async () => {
      await ponerCupo(A(), '10:00', 1);
      await cambiados();

      const respuesta = await asignar(intermedio12.id);

      expect(detalle(respuesta), respuesta.texto).toEqual(SIN_CUPO);
    });

    it('la recuperación de la clase básica no los cuenta: se asigna con cupo 1 y el lugar sigue libre', async () => {
      await ponerCupo(A(), '10:00', 1);
      await cambiados();

      await asignada(basico12.id);

      expect(await cuposDelJueves()).toBe(1);
    });

    it('asignada la de la clase intermedia, ocupan su lugar esa fecha', async () => {
      await ponerCupo(A(), '10:00', 3);
      await cambiados();

      await asignada(intermedio12.id);

      expect(await cuposDelJueves()).toBe(1);
    });
  });

  it.each([0, 1])(
    '(f) el 01/01 a las 00:00 de Lima dejan de contar los que no renovaron (de 2 titulares renovaron %s)',
    async (renovados) => {
      await ponerCupo(A(), '10:00', 2);
      const titulares = await dosTitulares(basico12);
      await asignada(basico12.id);
      await abrirCajaPara(esc, AHORA);
      for (const alumno of titulares.slice(0, renovados)) {
        const { respuesta } = await renovar(alumno.alumnoId, [basico12]);
        expect(respuesta.status, respuesta.texto).toBe(201);
      }

      const ultimo = enLima('2026-12-31', '23:59:59.999');
      expect(await cuposDelJueves(ultimo)).toBe(0);
      const antes = await inscribirEnEnero(jueves10, ultimo);
      expect(detalle(antes), antes.texto).toEqual(SIN_CUPO);

      const primero = enLima('2027-01-01', '00:00:00.000');
      expect(await cuposDelJueves(primero)).toBe(2 - renovados);
      const despues = await inscribirEnEnero(jueves10, primero);
      expect(despues.status, despues.texto).toBe(201);
    },
  );

  it('(g) con pendientes en enero, dashboard, GET /api/clases/ocupacion y R11 (todos de diciembre) dan el mismo número, y «inscritos» los cuenta', async () => {
    await ponerCupo(A(), '10:00', 5);
    await titular([jueves10]);
    await dosTitulares(basico12);
    await asignada(basico12.id);
    ctx.reloj.fijar(AHORA);
    const leer = async (ruta: string) => {
      const respuesta = await ctx.http.enviar('GET', ruta, { cookie: cookies.admin });
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      return respuesta.body as Record<string, unknown>;
    };
    const laHora = (horas: unknown) =>
      (horas as { diaSemana: number; horaInicio: string }[]).find((h) => h.diaSemana === 4 && h.horaInicio === '10:00');

    const dashboard = await leer('/api/dashboard');
    const ocupacion = await leer('/api/clases/ocupacion');
    const r11 = await leer('/api/reportes/ocupacion-aforo?diaSemana=4&horaInicio=10:00');

    // Los pendientes son extras de una fecha de enero: no suman en las lecturas del mes en curso.
    const esperado = { cupo: 5, ocupados: 1, libres: 4 };
    expect(laHora((dashboard['ocupacion'] as { horas: unknown }).horas), 'dashboard').toMatchObject(esperado);
    expect(laHora(ocupacion['horas']), 'clases/ocupacion').toMatchObject(esperado);
    expect(laHora(r11['horas']), 'R11').toMatchObject({ ...esperado, extras: 0 });
    // «Inscritos» mira desde diciembre: el 07/01 van los 2 pendientes.
    expect(horaDe(await leerCuposApi(ctx, cookies.admin), '10:00').inscritos).toBe(2);
  });

  it('(h) dos asignaciones a la vez a la misma fecha y hora, donde solo cabe una: una 200 y otra 409', async () => {
    await ponerCupo(A(), '10:00', 2);
    await dosTitulares(basico12);
    await dosTitulares(intermedio12, 'INTERMEDIO');

    const respuestas = await Promise.all([asignar(basico12.id), asignar(intermedio12.id)]);

    expect(
      respuestas.map((r) => [r.status, r.body?.['codigo']]).sort((a, b) => Number(a[0]) - Number(b[0])),
      respuestas.map((r) => r.texto).join('\n'),
    ).toEqual([
      [200, undefined],
      [409, 'SIN_CUPO'],
    ]);
    expect(await leerRecuperaciones(A())).toHaveLength(1);
  });
});
