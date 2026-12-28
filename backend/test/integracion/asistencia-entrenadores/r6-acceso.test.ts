// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { type AppReportes, codigoDe, crearAppReportes } from '../../utilidades/reportes';
import { cookieDeSesion, crearSuperadminDePrueba } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import { en, enLima, type Escenario035, LUNES, prepararEscenario } from './utilidades';
import { exigirRutas035b, RUTA_R6, RUTAS_R6, sembrarDictada, sembrarFaltaDe } from './utilidades-consultar';

// Criterio 23 (crítico, sección 2.1, D-42 punto 2): `GET /api/reportes/asistencia-entrenadores` y sus `/xlsx` y `/pdf` piden `VER_REPORTES_ASISTENCIA` con alcance `TODO` (`ADMIN` y `SECRETARIA`); `ENTRENADOR` y `ALUMNO`, 403;
// Superadmin, 401. Las comprobaciones van en el orden de la 034: sesión → academia → cambio de clave → permiso → alcance → parámetros → lectura. Los filtros son los de R4 (`desde`, `hasta` hasta hoy y 12 meses; `entrenadorId`).
// La lista de reportes de cada rol está en `reportes-asistencia/permisos.test.ts`; la sesión al tocarle el turno a una descarga, en `r6-turno.test.ts`.

/** Jueves 18/03/2027 a las 10:00 de Lima: los lunes 8 y 15 ya pasaron. */
const AHORA = enLima('2027-03-18', '10:00');
const CONSULTA_VALIDA = 'desde=2027-03-01&hasta=2027-03-18';

describe('R6: quién lo ve y qué recibe cada ruta (criterio 23)', () => {
  let ctx: AppReportes;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA });
  });
  beforeEach(async () => {
    exigirRutas035b(ctx.app);
    esc = await prepararEscenario(ctx);
    await sembrarDictada(esc, esc.c1, LUNES);
    await sembrarFaltaDe(esc.c2, LUNES);
    ctx.reloj.fijar(AHORA);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cookies = () => en(ctx, esc, AHORA);
  const todas = () => [...RUTAS_R6];
  const foto = () => instantaneaDeTodasLasTablas([esc.A, esc.B]);

  it.each(['admin', 'secretaria', 'adminB', 'secretariaB'] as const)(
    '%s recibe 200 en JSON, /xlsx y /pdf, con no-store, y leer no escribe ni audita',
    async (quien) => {
      const antes = await foto();

      for (const ruta of todas()) {
        const respuesta = await ctx.http.get(ruta, cookies()[quien]);

        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(respuesta.cacheControl, ruta).toBe('no-store');
        if (ruta !== RUTA_R6) expect(respuesta.headers.get('content-disposition'), ruta).toContain('attachment');
      }
      expect(await foto()).toEqual(antes);
    },
  );

  it('el JSON dice el reporte, el alcance TODO, el periodo del mes hasta hoy por omisión y el «ahora», y se lee en una sola transacción', async () => {
    const respuesta = await ctx.http.get(RUTA_R6, cookies().secretaria);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.body).toMatchObject({
      reporte: 'ASISTENCIA_ENTRENADORES',
      alcance: 'TODO',
      desde: '2027-03-01',
      hasta: '2027-03-18',
      generadoEn: AHORA.toISOString(),
      filtros: null,
    });
    expect(ctx.lecturasAbiertas()).toBe(1);
  });

  it.each(['e1', 'e2', 'alumno', 'e1B'] as const)(
    '%s recibe 403 SIN_PERMISO en las tres rutas, también con parámetros mal escritos (el 403 va antes que el 400), sin cifras, sin leer y sin escribir',
    async (quien) => {
      const antes = await foto();

      for (const ruta of todas()) {
        for (const consulta of [
          '',
          `?${CONSULTA_VALIDA}`,
          `?entrenadorId=${esc.e1.id}`,
          `?academiaId=${esc.B.id}`,
          '?x=1&x=2',
          '?desde=basura',
        ]) {
          const respuesta = await ctx.http.get(`${ruta}${consulta}`, cookies()[quien]);

          expect(respuesta.status, `${ruta}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(403);
          expect(codigoDe(respuesta), `${ruta}${consulta}`).toBe('SIN_PERMISO');
          expect(respuesta.cacheControl).toBe('no-store');
          expect(respuesta.headers.get('content-disposition')).toBeNull();
          expect(respuesta.texto).not.toMatch(/registros|porEntrenador|Quispe/);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await foto()).toEqual(antes);
    },
  );

  it('sin sesión y con la del Superadmin, 401 NO_AUTENTICADO en las tres rutas', async () => {
    const superadmin = cookieDeSesion(await crearSuperadminDePrueba(), AHORA);

    for (const ruta of todas()) {
      for (const cookie of [undefined, superadmin, 'aqua_sesion=falso']) {
        const respuesta = await ctx.http.get(ruta, cookie);
        expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([401, 'NO_AUTENTICADO']);
        expect(respuesta.cacheControl, ruta).toBe('no-store');
      }
    }
    expect(ctx.lecturasAbiertas()).toBe(0);
  });

  it('con la academia suspendida, 403 ACADEMIA_SUSPENDIDA; con el cambio de clave pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO', async () => {
    await actualizarUsuario(esc.A.id, esc.secretaria.id, { debe_cambiar_clave: true });
    for (const ruta of todas()) {
      const respuesta = await ctx.http.get(`${ruta}?x=1`, cookies().secretaria);
      expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
    }
    await fijarEstadoDeAcademia(esc.A.id, 'SUSPENDIDA');
    for (const ruta of todas()) {
      const respuesta = await ctx.http.get(ruta, cookies().admin);
      expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
    }
    expect(ctx.lecturasAbiertas()).toBe(0);
  });

  it('el rol que vale es el de ahora: la secretaria que pasó a entrenadora recibe 403 con su cookie de antes', async () => {
    const cookie = cookieDeUsuario(esc.secretaria, AHORA);
    await actualizarUsuario(esc.A.id, esc.secretaria.id, { rol: 'ENTRENADOR' });

    for (const ruta of todas()) {
      const respuesta = await ctx.http.get(ruta, cookie);
      expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'SIN_PERMISO']);
    }
  });

  describe('el alcance sale de la matriz', () => {
    const fila = MATRIZ_PERMISOS.VER_REPORTES_ASISTENCIA as unknown as Record<string, unknown>;
    let original: Record<string, unknown>;

    beforeEach(() => {
      original = { ...fila };
    });
    afterEach(() => {
      for (const clave of Object.keys(fila)) delete fila[clave];
      Object.assign(fila, original);
    });

    it.each(['SUS_CLASES', 'PROPIO', ''])(
      'con la celda de la SECRETARIA en «%s», 403 SIN_PERMISO en las tres rutas, sin leer',
      async (celda) => {
        fila['SECRETARIA'] = celda;

        for (const ruta of todas()) {
          const respuesta = await ctx.http.get(ruta, cookies().secretaria);
          expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'SIN_PERMISO']);
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
      },
    );
  });

  describe('qué recibe cada ruta', () => {
    const MALAS = [
      'academiaId=__B__',
      'academia_id=__B__',
      'x=1',
      'x=1&x=2',
      'nivel=BASICO',
      'entrenadorId=no-es-uuid',
      'entrenadorId=',
      'entrenadorId=__E1__&entrenadorId=__E2__',
      'desde=2027-03-01&desde=2027-03-02',
      'desde=basura',
      'desde=2027-02-30',
      'hasta=2027-03',
      // Hasta, como en R4: nunca después de hoy (18/03).
      'hasta=2027-03-19',
      'desde=2027-03-10&hasta=2027-03-09',
      // Más de 12 meses.
      'desde=2026-03-01&hasta=2027-03-18',
    ];

    it('un parámetro de más (también academiaId), repetido o con forma inválida y un rango imposible son 400 SOLICITUD_INVALIDA, sin leer, en las tres rutas', async () => {
      for (const mala of MALAS) {
        const consulta = mala.replace('__B__', esc.B.id).replace('__E1__', esc.e1.id).replace('__E2__', esc.e2.id);
        for (const ruta of todas()) {
          const respuesta = await ctx.http.get(`${ruta}?${consulta}`, cookies().admin);

          expect([respuesta.status, codigoDe(respuesta)], `${ruta}?${consulta}`).toEqual([400, 'SOLICITUD_INVALIDA']);
          expect(respuesta.cacheControl, `${ruta}?${consulta}`).toBe('no-store');
          expect(respuesta.headers.get('content-disposition')).toBeNull();
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('hoy como «hasta» y un rango de un solo día valen', async () => {
      for (const consulta of ['hasta=2027-03-18', 'desde=2027-03-08&hasta=2027-03-08', CONSULTA_VALIDA]) {
        const respuesta = await ctx.http.get(`${RUTA_R6}?${consulta}`, cookies().secretaria);
        expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      }
    });
  });

  it('HEAD responde 404 sin cuerpo y POST, PUT, PATCH y DELETE, 404, en las tres rutas, sin leer ni escribir', async () => {
    const antes = await foto();

    for (const ruta of todas()) {
      const head = await ctx.http.enviar('HEAD', ruta, cookies().admin);
      expect(head.status, `HEAD ${ruta}`).toBe(404);
      expect(head.cacheControl, `HEAD ${ruta}`).toBe('no-store');
      expect(head.cuerpo.length).toBe(0);
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const respuesta = await ctx.http.enviar(metodo, ruta, cookies().admin, {});
        expect([respuesta.status, codigoDe(respuesta)], `${metodo} ${ruta}`).toEqual([404, 'NO_ENCONTRADO']);
      }
    }
    expect(ctx.lecturasAbiertas()).toBe(0);
    expect(await foto()).toEqual(antes);
  });
});
