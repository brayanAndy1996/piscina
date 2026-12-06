// spec: 018-clases-recuperables (pruebas protegidas)
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
// A7 aprobado por Bryan el 2026-12-06 (decisión (a) de F1: registrar un cierre cancela las agendadas de su franja; anular el cierre no las revive; el marcado de una cancelada responde lo de la 009 sin ella; criterios 35 y 43).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asistenciasDe, en, enLima, marcar, rechazoDe, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreApi,
  cuerpoCierre,
  leerCierres,
  registrarCierreApi,
  retenerConsultivoDeCierres,
} from '../../utilidades/escenario-cierres';
import { cruce } from '../../utilidades/escenario-clases-particulares';
import { ejecutarFaltas, inasistenciasDe } from '../../utilidades/escenario-faltas';
import {
  AHORA_AGENDA,
  agendadaDe,
  agendarApi,
  agendadasDe,
  codigoDe,
  crearAlumnoDeAgenda,
  cuerpoAgendar,
  detalleDeHabilitacionApi,
  detallesDe,
  INSTANTES_DEL_14,
  LUNES_14_DIC,
  leerAgendadaPorId,
  prepararEscenarioDe018b,
  resumen,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 35 (crítico, RN-33, regla «Cierres» de 017): agendar sobre una ocurrencia cerrada responde `HORARIO_CERRADO`. Un cierre registrado después (017, sin cambios en su contrato) cancela la agendada (`CANCELADA`, criterio 35 cambiado por F1): ya no es sesión (el marcado responde lo de la 009 sin ella), no genera falta y su unidad vuelve a estar disponible; anular el cierre después no la revive (criterio 43). Solo se agenda en ocurrencias normales, nunca en una recuperación de cierre. Prueba determinista: una agenda y un cierre de esa franja a la vez (o la agenda 201 y el cierre 201, o el cierre 201 y la agenda `HORARIO_CERRADO`).
// Cómo se prueba: la prueba retiene el bloqueo consultivo de cierres de A (exclusivo), envía las dos operaciones en orden de llegada, comprueba (con `pg_blocking_pids`) que las dos esperan y recién entonces suelta; la agenda toma el consultivo compartido y el registro del cierre, el exclusivo: lo que cada una ve depende de quién entre primero, y la prueba comprueba el conjunto de resultados válidos, nunca una agendada sobre una ocurrencia cerrada con la agenda `201` después del cierre.
// Lecturas estrictas elegidas: (1) el «ahora» es el miércoles 9/12/2026 a las 10:00 de Lima; la agendada es la del lunes 14/12 de 19:00 a 20:00 (`lunes19`); el cierre es de esa franja y se registra por la API del administrador; (2) cada orden de llegada se prueba (la agenda primero y el cierre primero); (3) con la agenda primero, las dos respuestas válidas son (agenda 201, cierre 201) y no hay otra: la agenda ya confirmó antes de que el cierre mire; con el cierre primero, (cierre 201, agenda `HORARIO_CERRADO`); (4) «ya no aparta su unidad» se lee en `disponibles` del detalle; si después se anula el cierre, la agendada sigue `CANCELADA` y no vuelve a
// apartar; (5) el marcado en el borde del inicio contra el cierre se prueba como en la 017: o el cierre 201 (con la agendada `CANCELADA`) y el marcado un 409, o el marcado 201 y el cierre `CIERRE_NO_PERMITIDO` con motivo `PASADO`.

const AHORA = AHORA_AGENDA;
const CIERRE_DEL_14 = { fecha: LUNES_14_DIC, horaInicio: '19:00', horaFin: '20:00' };
const SABADO_12_DIC = '2026-12-12';

describe('las agendadas y los cierres (criterio 35)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    cookies = en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cerrar = (sesion: string, sobre: Objeto = {}) =>
    registrarCierreApi(ctx, sesion, cuerpoCierre({ ...CIERRE_DEL_14, ...sobre }));
  const disponiblesDe = async (habilitacionId: string, cookie = cookies.secretaria): Promise<unknown> => {
    const detalle = await detalleDeHabilitacionApi(ctx, cookie, habilitacionId);
    expect(detalle.status, detalle.texto).toBe(200);
    return ((detalle.body?.['claseRecuperable'] ?? detalle.body) as Objeto)['disponibles'];
  };

  describe('un cierre registrado después de agendar', () => {
    it('el cierre cancela la agendada (CANCELADA con su motivo): el marcado responde lo de la 009 sin ella (409 MENSUALIDAD_NO_VIGENTE), no genera falta y su unidad vuelve a estar disponible', async () => {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 2 } });
      const agendada = await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });
      const antes = await disponiblesDe(alumno.h.id);

      const cierre = await cerrar(cookies.admin);
      const alInicio = en(ctx, esc, INSTANTES_DEL_14.inicio);
      const marcado = await marcar(ctx, 'QR', alInicio.secretaria, alumno);
      // Con el reloj en el inicio de la clase (la ventana sigue abierta) y la sesión firmada para ese instante: lo que libera la unidad es el cierre, no el paso del tiempo.
      const despues = await disponiblesDe(alumno.h.id, alInicio.secretaria);
      await ejecutarFaltas(ctx, new Date('2026-12-15T01:00:00.000Z'));

      expect(cierre.status, cierre.texto).toBe(201);
      expect(await leerAgendadaPorId(A(), agendada.id)).toMatchObject({
        estado: 'CANCELADA',
        motivo_cancelacion: 'Cierre del 14/12/2026: feriado',
        asistencia_id: null,
      });
      rechazoDe(marcado, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
      expect(await inasistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      expect(antes).toBe(1);
      expect(despues, 'la unidad ya no está apartada').toBe(2);
    });

    it('si el cierre se anula después, la agendada sigue CANCELADA, disponibles no baja y el marcado no registra (criterio 43)', async () => {
      const alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 2 } });
      const agendada = await sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });
      const cierre = await cerrar(cookies.admin);
      const id = (cierre.body?.['cierre'] as Objeto | undefined)?.['id'] as string;

      const anulado = await anularCierreApi(ctx, cookies.admin, id);
      const despues = await disponiblesDe(alumno.h.id);
      const marcado = await marcar(ctx, 'QR', en(ctx, esc, INSTANTES_DEL_14.inicio).secretaria, alumno);

      expect(anulado.status, anulado.texto).toBe(200);
      expect((await leerAgendadaPorId(A(), agendada.id)).estado).toBe('CANCELADA');
      expect(despues, 'la unidad sigue disponible: la agendada no revive').toBe(2);
      rechazoDe(marcado, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
      expect(await asistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });

    it('agendar sobre esa ocurrencia cerrada responde 409 HORARIO_CERRADO con detalles.cierre', async () => {
      const { h } = await habilitacion();
      await cerrar(cookies.admin);

      const respuesta = await agendarApi(ctx, cookies.secretaria, h, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC));

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'HORARIO_CERRADO']);
      expect(detallesDe(respuesta)['cierre']).toBeTruthy();
    });
  });

  describe('solo se agenda en ocurrencias normales, nunca en una recuperación de cierre', () => {
    it('la clase del lunes de las 19:00 no se agenda en el sábado 12/12 (el día de su recuperación): 409 HORARIO_NO_PERMITIDO con motivo DIA_DE_LA_SEMANA', async () => {
      const { h } = await habilitacion();

      const respuesta = await agendarApi(ctx, cookies.secretaria, h, cuerpoAgendar(esc.lunes19.id, SABADO_12_DIC));

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'HORARIO_NO_PERMITIDO']);
      expect(detallesDe(respuesta)['motivo']).toBe('DIA_DE_LA_SEMANA');
    });
  });

  describe('una agenda y un cierre de esa franja a la vez', () => {
    it.each([
      ['la agenda llega primero', true],
      ['el cierre llega primero', false],
    ])('%s: nunca una agendada nueva sobre la ocurrencia cerrada', async (_nombre, agendaPrimero) => {
      const { a, h } = await habilitacion();
      const agendar = () => agendarApi(ctx, cookies.secretaria, h, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC));
      const registrar = () => cerrar(cookies.admin);

      const resultados = await cruce(
        A(),
        retenerConsultivoDeCierres(A(), 'EXCLUSIVO'),
        agendaPrimero ? [agendar, registrar] : [registrar, agendar],
      );

      const agenda = resultados[agendaPrimero ? 0 : 1] as RespuestaApi;
      const cierre = resultados[agendaPrimero ? 1 : 0] as RespuestaApi;
      const filas = await agendadasDe(A(), a.alumnoId);
      expect(cierre.status, cierre.texto).toBe(201);
      expect(await leerCierres(A())).toHaveLength(1);
      if (agenda.status === 201) {
        expect(agendadaDe(agenda).fecha).toBe(LUNES_14_DIC);
        expect(filas).toHaveLength(1);
      } else {
        expect([agenda.status, codigoDe(agenda)], agenda.texto).toEqual([409, 'HORARIO_CERRADO']);
        expect(filas).toEqual([]);
      }
    });

    it('con un cierre sin confirmar que retiene la prueba, la agenda espera y al confirmarse lo ve: 409 HORARIO_CERRADO y ninguna fila', async () => {
      const { a, h } = await habilitacion();
      const sesion = en(ctx, esc, AHORA).secretaria;

      const resultados = await cruce(
        A(),
        async (retenedor) => {
          await retenerConsultivoDeCierres(A(), 'EXCLUSIVO')(retenedor);
          await retenedor.consultar(
            `INSERT INTO cierres (id, academia_id, fecha, todo_el_dia, hora_inicio, hora_fin, motivo, estado, registrado_por, registrado_en, clave_idempotencia, actualizado_en)
             VALUES (gen_random_uuid(), $1::uuid, $2::date, false, '19:00'::time(0), '20:00'::time(0), 'FERIADO'::motivo_cierre, 'VIGENTE'::estado_cierre, $3::uuid, $4::timestamptz, gen_random_uuid(), $4::timestamptz)`,
            [A(), LUNES_14_DIC, esc.e.adminA.id, enLima('2026-12-08', '10:00').toISOString()],
          );
        },
        [() => agendarApi(ctx, sesion, h, cuerpoAgendar(esc.lunes19.id, LUNES_14_DIC))],
      );

      const [agenda] = resultados as [RespuestaApi];
      expect(resumen(agenda), agenda.texto).toEqual([409, 'HORARIO_CERRADO']);
      expect(await agendadasDe(A(), a.alumnoId)).toEqual([]);
    });
  });

  describe('el marcado de la agendada y un cierre en el borde del inicio', () => {
    it.each([
      ['el cierre llega primero', true],
      ['el marcado llega primero', false],
    ])(
      '%s: o el cierre 201 con la agendada CANCELADA y el marcado un 409, o el marcado 201 y el cierre PASADO; nunca una asistencia en una ocurrencia cerrada',
      async (_nombre, cierrePrimero) => {
        const alumno = await crearAlumnoDeAgenda(ctx, esc);
        const agendada = await sembrarAgendada(esc, {
          habilitacionId: alumno.h.id,
          alumnoId: alumno.alumnoId,
          claseId: esc.lunes19.id,
          fecha: LUNES_14_DIC,
        });
        const sesion = en(ctx, esc, INSTANTES_DEL_14.inicio);
        const registrar = () => cerrar(sesion.admin);
        const marcarYa = () => marcar(ctx, 'QR', sesion.secretaria, alumno);

        const resultados = await cruce(
          A(),
          retenerConsultivoDeCierres(A(), 'EXCLUSIVO'),
          cierrePrimero ? [registrar, marcarYa] : [marcarYa, registrar],
        );

        const cierre = resultados[cierrePrimero ? 0 : 1] as RespuestaApi;
        const marcado = resultados[cierrePrimero ? 1 : 0] as RespuestaApi;
        const asistencias = await asistenciasDe(A(), alumno.alumnoId);
        if (cierre.status === 201) {
          expect(marcado.status, marcado.texto.slice(0, 300)).toBe(409);
          expect((await leerAgendadaPorId(A(), agendada.id)).estado).toBe('CANCELADA');
          expect(asistencias, 'nunca una asistencia en una ocurrencia cerrada').toEqual([]);
          expect(await leerCierres(A())).toHaveLength(1);
        } else {
          expect([cierre.status, codigoDe(cierre), detallesDe(cierre)['motivo']], cierre.texto.slice(0, 300)).toEqual([
            409,
            'CIERRE_NO_PERMITIDO',
            'PASADO',
          ]);
          expect(resultadoDe(marcado, 201).asistencia.fecha).toBe(LUNES_14_DIC);
          expect(asistencias).toHaveLength(1);
          expect(await leerCierres(A())).toEqual([]);
        }
      },
    );
  });

  /** Un alumno de A con su origen de noviembre y una habilitación de 2 clases hasta el 31/12/2026. */
  async function habilitacion() {
    const a = await sembrarAlumnoDeRecuperables(esc);
    const h = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      fechaLimite: '2026-12-31',
    });
    return { a, h: h.id };
  }
});
