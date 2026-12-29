// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { instantaneaTotal } from '../../utilidades/escenario-agenda';
import { asistenciasDe, marcar } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { llenarClase, type RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion, crearSuperadminDePrueba } from '../../utilidades/superadmins';
import {
  alumnoDeMarzo,
  cambiarExtras,
  codigoDe,
  cookieDelAlumno,
  enLima,
  type Escenario045,
  extrasApi,
  extrasDe,
  JUE25,
  LUN22,
  MAR23,
  MARZO,
  MIE24,
  pedir,
  prepararEscenarioDe045,
  resumen,
  rutaClasesExtra,
  rutaOfertaExtra,
  SAB27,
  sembrarExtra,
  sesiones,
  usadasDe,
  verExtras,
  verOferta,
} from './utilidades';

// Criterio 19 (crítico, sección 2.1, D-29): las tres rutas piden `AGENDAR_RECUPERACION`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`; sin sesión o con la del Superadmin, 401. `no-store`; `HEAD`, 404; un campo
// de más, 400. Criterio 20 (crítico, D-23, D-14): un alumno, una clase o una extra de B son el mismo 404 que lo que no existe; una extra en A no deja marcar en B a la misma persona ni ocupa cupo allá; la oferta, la ficha y los
// paneles no traen nada de B ni de otro alumno; `?academiaId=` no cambia nada.

const AHORA = enLima(LUN22, '10:00');

describe('permisos y aislamiento de las clases extra (criterios 19 y 20)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookies = () => sesiones(ctx, esc, AHORA);
  const alumno = () => alumnoDeMarzo(esc, { usadas: 4 });
  const cuerpoValido = () => ({ asignar: [pedir(esc.jueves18.id, JUE25)], quitar: [] });
  const pedirTres = async (cookie: string | undefined, alumnoId: string): Promise<RespuestaApi[]> => [
    await verExtras(ctx, cookie, alumnoId),
    await verOferta(ctx, cookie, alumnoId),
    await cambiarExtras(ctx, cookie, alumnoId, cuerpoValido()),
  ];

  describe('permisos (criterio 19)', () => {
    it.each(['admin', 'secretaria'] as const)('%s usa las tres rutas: 200, 200 y 201, sin caché', async (rol) => {
      const a = await alumno();
      const cookie = cookies()[rol];

      const ficha = await ctx.http.get(rutaClasesExtra(a.alumnoId), { cookie });
      const oferta = await ctx.http.get(rutaOfertaExtra(a.alumnoId), { cookie });
      const asignada = await ctx.http.enviar('POST', rutaClasesExtra(a.alumnoId), { cookie, cuerpo: cuerpoValido() });

      expect([ficha.status, oferta.status, asignada.status], asignada.texto).toEqual([200, 200, 201]);
      for (const respuesta of [ficha, oferta, asignada]) expect(respuesta.cacheControl).toContain('no-store');
    });

    it.each(['entrenador', 'alumno'] as const)('%s recibe 403 SIN_PERMISO en las tres y no escribe', async (rol) => {
      const a = await alumno();
      const cookie = rol === 'alumno' ? cookieDelAlumno(a, AHORA) : cookies().entrenador;
      const antes = await instantaneaTotal(esc);

      const respuestas = await pedirTres(cookie, a.alumnoId);

      expect(respuestas.map(resumen)).toEqual(Array.from({ length: 3 }, () => [403, 'SIN_PERMISO']));
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('sin sesión y con la sesión del Superadmin, 401 en las tres', async () => {
      const a = await alumno();
      const superadmin = await crearSuperadminDePrueba();
      const antes = await instantaneaTotal(esc);

      for (const cookie of [undefined, cookieDeSesion(superadmin, AHORA)]) {
        const respuestas = await pedirTres(cookie, a.alumnoId);
        expect(respuestas.map((r) => r.status)).toEqual([401, 401, 401]);
      }
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('HEAD de las dos lecturas responde 404', async () => {
      const a = await alumno();

      for (const ruta of [rutaClasesExtra(a.alumnoId), rutaOfertaExtra(a.alumnoId)]) {
        const respuesta = await ctx.http.enviar('HEAD', ruta, { cookie: cookies().secretaria });
        expect(respuesta.status, ruta).toBe(404);
      }
    });

    it.each([
      ['un campo de más en el cuerpo', () => ({ ...cuerpoValido(), academiaId: esc.e.B.id })],
      [
        'un campo de más en una clase pedida',
        () => ({ asignar: [{ ...pedir(esc.jueves18.id, JUE25), alumnoId: randomUUID() }], quitar: [] }),
      ],
      ['sin clave de idempotencia', () => ({ asignar: [{ claseId: esc.jueves18.id, fecha: JUE25 }], quitar: [] })],
      ['sin nada que asignar ni quitar', () => ({ asignar: [], quitar: [] })],
      [
        'más de 50 entre asignar y quitar',
        () => ({
          asignar: Array.from({ length: 50 }, () => pedir(esc.jueves18.id, JUE25)),
          quitar: [randomUUID()],
        }),
      ],
    ])('400: %s; no escribe', async (_nombre, cuerpo) => {
      const a = await alumno();
      const antes = await instantaneaTotal(esc);

      const respuesta = await ctx.http.enviar('POST', rutaClasesExtra(a.alumnoId), {
        cookie: cookies().secretaria,
        cuerpo: cuerpo(),
      });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });
  });

  describe('aislamiento (criterio 20)', () => {
    it('un alumno de B es el mismo 404 que uno que no existe en las tres rutas', async () => {
      const deB = await alumnoDeMarzo(esc, { academia: 'B' });
      const antes = await instantaneaTotal(esc);

      const ajeno = await pedirTres(cookies().secretaria, deB.alumnoId);
      const inexistente = await pedirTres(cookies().secretaria, randomUUID());

      expect(ajeno.map(resumen)).toEqual(Array.from({ length: 3 }, () => [404, 'NO_ENCONTRADO']));
      expect(ajeno.map((r) => r.body)).toEqual(inexistente.map((r) => r.body));
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('una clase de B y una extra de B (o de otro alumno) son el mismo 404 que lo que no existe; no escriben', async () => {
      const a = await alumno();
      const otro = await alumno();
      const deB = await alumnoDeMarzo(esc, { academia: 'B' });
      const extraB = await sembrarExtra(esc, deB, esc.jueves18B.id, JUE25);
      const extraDeOtro = await sembrarExtra(esc, otro, esc.c.id, SAB27);
      const antes = await instantaneaTotal(esc);
      const cookie = cookies().secretaria;

      const claseB = await cambiarExtras(ctx, cookie, a.alumnoId, { asignar: [pedir(esc.jueves18B.id, JUE25)] });
      const inexistente = await cambiarExtras(ctx, cookie, a.alumnoId, { asignar: [pedir(randomUUID(), JUE25)] });
      const quitarB = await cambiarExtras(ctx, cookie, a.alumnoId, { quitar: [extraB] });
      const quitarDeOtro = await cambiarExtras(ctx, cookie, a.alumnoId, { quitar: [extraDeOtro] });
      const quitarNada = await cambiarExtras(ctx, cookie, a.alumnoId, { quitar: [randomUUID()] });

      expect([claseB.status, claseB.body]).toEqual([404, inexistente.body]);
      expect([quitarB.status, quitarB.body]).toEqual([404, quitarNada.body]);
      expect([quitarDeOtro.status, quitarDeOtro.body]).toEqual([404, quitarNada.body]);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('una extra en A no deja marcar en B a la misma persona (mismo DNI), ni su QR de A vale en B', async () => {
      const a = await alumnoDeMarzo(esc);
      const mismaPersonaB = await alumnoDeMarzo(esc, { academia: 'B', dni: a.dni });
      await sembrarExtra(esc, a, esc.miercoles19.id, MIE24);
      const enB = sesiones(ctx, esc, enLima(MIE24, '19:05')).secretariaB;

      const deB = await marcar(ctx, 'QR', enB, mismaPersonaB);
      const qrDeA = await marcar(ctx, 'QR', enB, a);

      expect(deB.status, deB.texto).toBe(409);
      expect(codigoDe(deB)).toBe('FUERA_DE_HORARIO');
      expect(qrDeA.status, qrDeA.texto).toBe(404);
      expect(await asistenciasDe(esc.e.B.id, mismaPersonaB.alumnoId)).toEqual([]);
      expect(await usadasDe(a)).toBe(0);
    });

    it('una extra en A no ocupa cupo en B: con 19 en la hora de B, la de B entra', async () => {
      await llenarClase(esc.e.B.id, esc.jueves18B.id, esc.e.planB.id, 19, { mes: MARZO, ahora: AHORA });
      const a = await alumno();
      await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
      const deB = await alumnoDeMarzo(esc, { academia: 'B', usadas: 4 });

      const respuesta = await cambiarExtras(ctx, cookies().secretariaB, deB.alumnoId, {
        asignar: [pedir(esc.jueves18B.id, JUE25)],
      });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('la ficha, la oferta y el panel del alumno no traen nada de B ni de otro alumno', async () => {
      const a = await alumno();
      const otro = await alumno();
      const deB = await alumnoDeMarzo(esc, { academia: 'B' });
      const propia = await sembrarExtra(esc, a, esc.c.id, SAB27);
      const ajena = await sembrarExtra(esc, otro, esc.e.martes.id, MAR23);
      const extraB = await sembrarExtra(esc, deB, esc.jueves18B.id, JUE25);

      const ficha = await verExtras(ctx, cookies().secretaria, a.alumnoId);
      const oferta = await verOferta(ctx, cookies().secretaria, a.alumnoId);
      const panel = await ctx.http.get('/api/mi-panel/recuperaciones-agendadas', {
        cookie: cookieDelAlumno(a, AHORA),
      });

      expect(extrasApi(ficha).clasesExtra.map((x) => x.id)).toEqual([propia]);
      for (const dato of [ajena, extraB, otro.alumnoId, deB.alumnoId]) expect(ficha.texto).not.toContain(dato);
      expect(oferta.status, oferta.texto).toBe(200);
      for (const dato of [esc.jueves18B.id, esc.lunes19B.id, esc.e.lunesB.id, deB.alumnoId, otro.alumnoId]) {
        expect(oferta.texto).not.toContain(dato);
      }
      expect(panel.status, panel.texto).toBe(200);
      expect((panel.body?.['recuperaciones'] as { fecha: string }[]).map((r) => r.fecha)).toEqual([SAB27]);
    });

    it('?academiaId= de B no cambia nada: la misma ficha, y lo que se asigna queda en A', async () => {
      const a = await alumno();
      const consulta = `?academiaId=${esc.e.B.id}`;

      const normal = await verExtras(ctx, cookies().secretaria, a.alumnoId);
      const conConsulta = await verExtras(ctx, cookies().secretaria, a.alumnoId, consulta);
      const asignada = await cambiarExtras(ctx, cookies().secretaria, a.alumnoId, cuerpoValido(), consulta);

      expect([conConsulta.status, conConsulta.body]).toEqual([200, normal.body]);
      expect(asignada.status, asignada.texto).toBe(201);
      expect(await extrasDe(a)).toHaveLength(1);
      expect(await extrasDe({ academiaId: esc.e.B.id, alumnoId: a.alumnoId })).toEqual([]);
      expect(a.academiaId).toBe(A());
    });
  });
});
