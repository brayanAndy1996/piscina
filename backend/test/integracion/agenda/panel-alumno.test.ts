// spec: 018-clases-recuperables (pruebas protegidas)
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_AGENDA,
  type AlumnoDeAgenda,
  CLAVES_DE_MIS_RECUPERACIONES,
  CLAVES_DE_UNA_DE_MIS_RECUPERACIONES,
  CLAVES_DEL_ENTRENADOR_DE_LA_OFERTA,
  crearAlumnoDeAgenda,
  hora,
  instantaneaTotal,
  LUNES_14_DIC,
  LUNES_7_DIC,
  misRecuperacionesApi,
  prepararEscenarioDe018b,
  RUTA_MIS_RECUPERACIONES,
  sembrarAgendada,
  sembrarAgendadaAsistida,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { FORMATO_UUID, pedirCrudo, RUTA_MI_PANEL, CLAVES_DEL_PANEL } from '../../utilidades/escenario-panel';
import { RUTA_MIS_RECUPERABLES } from '../../utilidades/escenario-recuperables';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';

// Criterio 36 (crítico, D-14): `GET /api/mi-panel/recuperaciones-agendadas`, con las reglas del criterio 13 (`@Permiso('VER_CARNET')`, alcance `PROPIO`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`, 403; solo lectura; `Cache-Control: no-store`), responde `{ hoy, recuperaciones }`: las agendadas del alumno de la sesión con fecha desde el primer día del mes anterior,
// con `fecha`, `horaInicio`, `horaFin`, `nivel`, `entrenador { nombres, apellidos }` y `estadoVisible`, por fecha y hora. Sin ids ni el motivo de la cancelación. Un hermano no ve las del otro. También (criterio 24): `disponibles` del panel de clases recuperables resta las agendadas que apartan.
// Lecturas estrictas elegidas: (1) el reloj va en el miércoles 9/12/2026 a las 10:00 de Lima, así que «desde el primer día del mes anterior» es desde el 1/11/2026 (una del 31/10 no sale, una del 30/11 sí); (2) «por fecha y hora» es ascendente, y se prueba sembrando fuera de orden; (3) «sin ids» es que el texto no trae ningún UUID, y tampoco el id, el DNI o el token del alumno, ni el motivo de la cancelación;
// (4) las agendadas canceladas SÍ salen (con `estadoVisible: CANCELADA`), porque el contrato lista las del alumno por fecha sin filtrar por estado; (5) los hermanos son dos alumnos de A con su cuenta cada uno; (6) los métodos de escritura sobre la ruta no responden 2xx ni 5xx y no cambian nada; (7) `GET /api/mi-panel` conserva exactamente sus claves.

const AHORA = AHORA_AGENDA;
const SABADO_12_DIC = '2026-12-12';
const LUNES_30_NOV = '2026-11-30';
const SABADO_31_OCT = '2026-10-31';
const MOTIVO_DE_CANCELACION = 'Motivo secreto de la cancelación';

describe('las recuperaciones agendadas que ve el alumno (criterio 36)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let alumno: AlumnoDeAgenda;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    ctx.reloj.fijar(AHORA);
    alumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 4 } });
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (quien: Pick<AlumnoDeAgenda, 'usuarioId' | 'academiaId'> = alumno, consulta = '') => {
    ctx.reloj.fijar(AHORA);
    return pedirCrudo(ctx.app, 'GET', `${RUTA_MIS_RECUPERACIONES}${consulta}`, {
      cookie: cookieDelAlumnoEn(quien, AHORA),
    });
  };
  interface ItemApi {
    fecha: string;
    horaInicio: string;
    horaFin: string;
    nivel: string;
    entrenador: { nombres: string; apellidos: string };
    estadoVisible: string;
  }
  const itemsDe = (respuesta: { status: number; texto: string; body: Record<string, unknown> | null }): ItemApi[] => {
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body?.['recuperaciones'] as ItemApi[];
  };
  const agendar = (a: AlumnoDeAgenda, claseId: string, fecha: string, sobre: Record<string, unknown> = {}) =>
    sembrarAgendada(esc, { habilitacionId: a.h.id, alumnoId: a.alumnoId, claseId, fecha, ...sobre });

  it('responde { hoy, recuperaciones } con las claves exactas de cada una, sin ids ni el motivo de la cancelación, y Cache-Control no-store', async () => {
    await agendar(alumno, esc.sabado17.id, SABADO_12_DIC, {
      estado: 'CANCELADA',
      motivoCancelacion: MOTIVO_DE_CANCELACION,
    });
    await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);

    const respuesta = await pedir();

    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_MIS_RECUPERACIONES);
    expect(respuesta.body?.['hoy']).toBe('2026-12-09');
    const items = itemsDe(respuesta);
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(CLAVES_DE_UNA_DE_MIS_RECUPERACIONES);
      expect(Object.keys(item.entrenador).sort()).toEqual(CLAVES_DEL_ENTRENADOR_DE_LA_OFERTA);
    }
    expect(items[1]).toEqual({
      fecha: LUNES_14_DIC,
      horaInicio: expect.stringMatching(hora('19:00')) as string,
      horaFin: expect.stringMatching(hora('20:00')) as string,
      nivel: esc.lunes19.nivel,
      entrenador: { nombres: esc.e.entrenadorA.nombres, apellidos: esc.e.entrenadorA.apellidos },
      estadoVisible: 'PENDIENTE',
    });
    expect(respuesta.texto).not.toMatch(FORMATO_UUID);
    for (const privado of [
      alumno.alumnoId,
      alumno.dni,
      alumno.token,
      esc.e.entrenadorA.id,
      MOTIVO_DE_CANCELACION,
      esc.e.secretariaA.nombres,
      esc.e.adminA.nombres,
    ]) {
      expect(respuesta.texto).not.toContain(privado);
    }
    expect(String(respuesta.headers['cache-control'])).toContain('no-store');
  });

  it('un alumno sin agendadas recibe una lista vacía', async () => {
    const respuesta = await pedir();

    expect(respuesta.body).toEqual({ hoy: '2026-12-09', recuperaciones: [] });
  });

  describe('qué agendadas aparecen y en qué orden', () => {
    it('salen la asistida, la que quedó en falta, la cancelada y la pendiente, por fecha y hora aunque se hayan sembrado en otro orden', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await agendar(alumno, esc.sabado17.id, SABADO_12_DIC, { estado: 'CANCELADA' });
      await agendar(alumno, esc.lunes19.id, LUNES_7_DIC);
      await sembrarAgendadaAsistida(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_30_NOV,
        matriculaOrigenId: alumno.origenId,
        llegadaEn: enLima(LUNES_30_NOV, '19:05'),
      });

      const items = itemsDe(await pedir());

      expect(items.map((item) => [item.fecha, item.estadoVisible])).toEqual([
        [LUNES_30_NOV, 'ASISTIDA'],
        [LUNES_7_DIC, 'FALTA'],
        [SABADO_12_DIC, 'CANCELADA'],
        [LUNES_14_DIC, 'PENDIENTE'],
      ]);
      expect(items.map((item) => item.horaInicio)).toEqual([
        expect.stringMatching(hora('19:00')) as string,
        expect.stringMatching(hora('19:00')) as string,
        expect.stringMatching(hora('17:00')) as string,
        expect.stringMatching(hora('19:00')) as string,
      ]);
    });

    it('una agendada del 31/10 (antes del primer día del mes anterior) no sale y una del 30/11 sí', async () => {
      await agendar(alumno, esc.sabado17.id, SABADO_31_OCT, { estado: 'CANCELADA' });
      await agendar(alumno, esc.lunes19.id, LUNES_30_NOV);

      const items = itemsDe(await pedir());

      expect(items.map((item) => item.fecha)).toEqual([LUNES_30_NOV]);
    });
  });

  describe('solo el alumno de la sesión', () => {
    it('?alumnoId= de otro alumno no cambia nada, y un hermano no ve las del otro', async () => {
      const hermano = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: { cantidad: 4 } });
      ctx.reloj.fijar(AHORA);
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await agendar(hermano, esc.sabado17.id, SABADO_12_DIC);

      const sinParametro = await pedir();
      const conParametro = await pedir(alumno, `?alumnoId=${hermano.alumnoId}&academiaId=${esc.e.B.id}`);
      const delHermano = await pedir(hermano, `?alumnoId=${alumno.alumnoId}`);

      expect(conParametro.texto).toBe(sinParametro.texto);
      expect(itemsDe(sinParametro).map((item) => item.fecha)).toEqual([LUNES_14_DIC]);
      expect(itemsDe(delHermano).map((item) => item.fecha)).toEqual([SABADO_12_DIC]);
    });

    it('un alumno de B ve solo lo de B, y uno de A no ve lo de B', async () => {
      const deB = await crearAlumnoDeAgenda(ctx, esc, { academia: 'B', habilitacion: { cantidad: 4, academia: 'B' } });
      ctx.reloj.fijar(AHORA);
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await sembrarAgendada(esc, {
        academia: 'B',
        habilitacionId: deB.h.id,
        alumnoId: deB.alumnoId,
        claseId: esc.lunes19B.id,
        fecha: LUNES_7_DIC,
      });

      const delDeB = await pedir(deB);
      const delDeA = await pedir();

      expect(itemsDe(delDeB).map((item) => item.fecha)).toEqual([LUNES_7_DIC]);
      expect(itemsDe(delDeA).map((item) => item.fecha)).toEqual([LUNES_14_DIC]);
    });

    it('GET /api/mi-panel conserva exactamente sus claves de hoy con agendadas (miPanelSchema no cambia)', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      ctx.reloj.fijar(AHORA);

      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MI_PANEL, { cookie: cookieDelAlumnoEn(alumno, AHORA) });

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual([...CLAVES_DEL_PANEL].sort());
      expect(respuesta.texto).not.toContain('recuperacion');
    });
  });

  describe('lo que descuenta de los disponibles del panel de clases recuperables', () => {
    it('disponibles resta la agendada pendiente, pero no la cancelada ni la que quedó en falta', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      await agendar(alumno, esc.sabado17.id, SABADO_12_DIC, { estado: 'CANCELADA' });
      await agendar(alumno, esc.lunes19.id, LUNES_7_DIC);

      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_RECUPERABLES, {
        cookie: cookieDelAlumnoEn(alumno, AHORA),
      });

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      const [item, ...resto] = respuesta.body?.['claseRecuperables'] as { cantidad: number; disponibles: number }[];
      expect(resto).toEqual([]);
      expect(item).toMatchObject({ cantidad: 4, disponibles: 3 });
    });
  });

  describe('permisos y solo lectura', () => {
    it('sin sesión responde 401', async () => {
      const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MIS_RECUPERACIONES);

      expect(respuesta.status).toBe(401);
    });

    it.each(['admin', 'secretaria', 'entrenador'] as const)(
      'la sesión del rol %s responde 403 y no ve ninguna agendada',
      async (quien) => {
        await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
        const cookie = en(ctx, esc, AHORA)[quien];

        const respuesta = await misRecuperacionesApi(ctx, cookie);

        expect(respuesta.status).toBe(403);
        expect(respuesta.texto).not.toContain(LUNES_14_DIC);
      },
    );

    it('la secretaria de otra academia tampoco entra: 403', async () => {
      const respuesta = await misRecuperacionesApi(ctx, en(ctx, esc, AHORA).secretariaB);

      expect(respuesta.status).toBe(403);
    });

    it('los métodos de escritura no responden 2xx ni 5xx, y la consulta no cambia nada', async () => {
      await agendar(alumno, esc.lunes19.id, LUNES_14_DIC);
      const antes = await instantaneaTotal(esc);

      const respuestas = [];
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        respuestas.push(
          await pedirCrudo(ctx.app, metodo, RUTA_MIS_RECUPERACIONES, {
            cookie: cookieDelAlumnoEn(alumno, AHORA),
            cuerpo: { claseId: esc.lunes19.id, fecha: LUNES_14_DIC },
          }),
        );
      }
      await pedir();
      await pedir();

      for (const respuesta of respuestas) {
        expect(respuesta.status, `${respuesta.status} ${respuesta.texto.slice(0, 100)}`).toBeGreaterThanOrEqual(400);
        expect(respuesta.status).toBeLessThan(500);
      }
      expect(await instantaneaTotal(esc)).toBe(antes);
    });
  });
});
