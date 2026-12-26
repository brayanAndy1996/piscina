// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { Controller, Get, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { CLAVE_COMUN, cargarAutenticacion, crearAppConReloj, pedir, rutasRegistradas } from '../../utilidades/usuarios';
import {
  CODIGO_BLOQUEO,
  cookieDeAlumno,
  deudor,
  DIA_15,
  DIA_16,
  exigirAbierta,
  exigirBloqueada,
  ir,
  MENSAJE_BLOQUEO,
  prepararB,
  RUTA_MI_CUENTA,
} from './utilidades-b';

// Criterio 6 (crítico, D-43 punto 20): con la cuenta bloqueada solo responden `GET /api/sesion`, `DELETE /api/sesion`, `POST /api/sesion/clave`,
// `GET /api/mi-cuenta` y `GET /api/mi-academia`. Toda otra ruta de academia (también con `HEAD`, otro método, una que no existe o una que se
// agregue mañana) es 403 `CUENTA_BLOQUEADA_POR_PAGO` sin ejecutar nada ni devolver datos. Las rutas públicas no cambian.

const PERMITIDAS = new Set([
  'GET /api/sesion',
  'DELETE /api/sesion',
  'POST /api/sesion/clave',
  `GET ${RUTA_MI_CUENTA}`,
  'GET /api/mi-academia',
]);

/** `/api/salud`, `/api/plataforma/…` y `/api/a/…` no son de academia (002). */
const DE_ACADEMIA = /^\/api(?!\/(?:salud|plataforma|a)(?:\/|$))(?:\/|$)/i;

const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;

describe('lo que puede hacer una cuenta bloqueada (criterio 6)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoDeAsistencia;
  let cookie: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    ana = await deudor(ctx, esc);
    ir(ctx, esc, DIA_16);
    cookie = cookieDeAlumno(ctx, ana);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** Las rutas de academia registradas, con los parámetros llenos con ids (los de Ana en las de alumnos, para que se noten si ejecutan algo). */
  function inventario(app: NestExpressApplication = ctx.app): { metodo: string; plantilla: string; ruta: string }[] {
    return rutasRegistradas(app)
      .filter(([, ruta]) => DE_ACADEMIA.test(ruta))
      .map(([metodo, plantilla]) => ({
        metodo,
        plantilla,
        ruta: plantilla
          .replace(/:\w+/g, /^\/api\/alumnos\//.test(plantilla) ? ana.alumnoId : randomUUID())
          .replace(/\*\w*/g, 'x'),
      }));
  }

  const enviar = (metodo: string, ruta: string, conCookie = cookie) =>
    pedirCrudo(ctx.app, metodo, ruta, {
      cookie: conCookie,
      cuerpo: metodo === 'POST' || metodo === 'PUT' || metodo === 'PATCH' ? {} : undefined,
    });

  /** Lo que no cumple «403 con el código y el mensaje del bloqueo, sin ningún otro dato y con `no-store`». */
  async function malRespondidas(casos: readonly { metodo: string; ruta: string }[]): Promise<string[]> {
    const malas: string[] = [];
    for (const { metodo, ruta } of casos) {
      const r = await enviar(metodo, ruta);
      const bien =
        r.status === 403 &&
        r.body?.['codigo'] === CODIGO_BLOQUEO &&
        r.body['mensaje'] === MENSAJE_BLOQUEO &&
        Object.keys(r.body).every((clave) => clave === 'codigo' || clave === 'mensaje') &&
        r.headers['cache-control'] === 'no-store';
      if (!bien) malas.push(`${metodo} ${ruta} -> ${r.status} ${r.texto.slice(0, 120)}`);
    }
    return malas;
  }

  it('toda ruta registrada de academia, salvo las cinco, responde 403 y no escribe nada', async () => {
    const casos = inventario().filter((c) => !PERMITIDAS.has(`${c.metodo} ${c.plantilla}`));
    // El inventario es el real: si quedara vacío o sin las rutas del alumno, la prueba no probaría nada.
    const plantillas = casos.map((c) => `${c.metodo} ${c.plantilla}`);
    expect(casos.length).toBeGreaterThan(100);
    expect(plantillas).toEqual(
      expect.arrayContaining([
        'GET /api/mi-panel',
        'GET /api/mi-panel/asistencias',
        'GET /api/mi-carnet',
        'GET /api/mi-carnet/pdf',
      ]),
    );
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    expect(await malRespondidas(casos)).toEqual([]);

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });

  it('las cinco permitidas responden: la sesión, la academia, la cuenta, el cambio de contraseña y el cierre', async () => {
    await exigirBloqueada(ctx, cookie);

    const sesion = await enviar('GET', '/api/sesion');
    const cuenta = await enviar('GET', RUTA_MI_CUENTA);
    const academia = await enviar('GET', '/api/mi-academia');
    const clave = await ctx.http.post(
      '/api/sesion/clave',
      { claveActual: CLAVE_COMUN, claveNueva: 'Otra-Clave-Nueva-2026' },
      { cookie },
    );
    const cierre = await ctx.http.enviar('DELETE', '/api/sesion', {
      cookie: clave.headers.get('set-cookie')?.split(';')[0] ?? cookie,
    });

    expect(sesion.status, sesion.texto).toBe(200);
    expect(cuenta.status, cuenta.texto).toBe(200);
    expect(cuenta.body?.['estado']).toBe('BLOQUEADA');
    expect(academia.status, academia.texto).toBe(200);
    expect(clave.status, clave.texto).toBe(200);
    expect(cierre.status, cierre.texto).toBe(204);
  });

  it('HEAD es otro método: 403 en toda ruta GET, también en las permitidas', async () => {
    const rutas = inventario().filter((c) => c.metodo === 'GET');
    const malas: string[] = [];

    for (const { ruta } of rutas) {
      const r = await pedirCrudo(ctx.app, 'HEAD', ruta, { cookie });
      if (r.status !== 403) malas.push(`HEAD ${ruta} -> ${r.status}`);
    }

    expect(rutas.length).toBeGreaterThan(50);
    expect(malas).toEqual([]);
  });

  it('un método que la ruta no tiene, también sobre las permitidas, es 403', async () => {
    const todas = inventario();
    const registrados = new Map<string, Set<string>>();
    for (const c of todas) {
      registrados.set(c.plantilla, (registrados.get(c.plantilla) ?? new Set()).add(c.metodo));
    }
    const casos: { metodo: string; ruta: string }[] = [];
    for (const [plantilla, metodos] of registrados) {
      const ruta = (todas.find((c) => c.plantilla === plantilla) as { ruta: string }).ruta;
      for (const metodo of METODOS) {
        // `DELETE /api/sesion` cierra la sesión sin exigirla: es el único método sin ruta que además está permitido.
        if (!metodos.has(metodo)) casos.push({ metodo, ruta });
      }
    }

    expect(await malRespondidas(casos)).toEqual([]);
  });

  it('las rutas que no existen, también las que cuelgan de una permitida, son 403', async () => {
    const rutas = [
      '/api/no-existe',
      `/api/alumnos/${ana.alumnoId}/no-existe`,
      '/api/mi-panel/no-existe',
      '/api/mi-cuenta/reactivacion',
      '/api/mi-cuentas',
      '/api/mi-academia/otra',
      '/api/sesion/otra',
      '/api/sesion/clave/otra',
      '/api',
      '/api/',
    ];

    expect(
      await malRespondidas(rutas.flatMap((ruta) => ['GET', 'POST', 'DELETE'].map((metodo) => ({ metodo, ruta })))),
    ).toEqual([]);
  });

  it('ni las mayúsculas ni la barra final abren nada', async () => {
    const casos = inventario()
      .filter((c) => !PERMITIDAS.has(`${c.metodo} ${c.plantilla}`) && c.metodo === 'GET')
      .flatMap((c) => [
        { metodo: 'GET', ruta: `${c.ruta}/` },
        { metodo: 'GET', ruta: c.ruta.toUpperCase() },
        { metodo: 'GET', ruta: `${c.ruta.toUpperCase()}/` },
      ]);

    expect(casos.length).toBeGreaterThan(100);
    expect(await malRespondidas(casos)).toEqual([]);
  });

  it('una ruta que se agregue mañana queda bloqueada sin que nadie la anote', async () => {
    const autenticacion = await cargarAutenticacion();
    const ejecutadas: string[] = [];

    @Controller('ruta-de-manana')
    class RutaDeManana {
      @Get()
      @autenticacion.SoloSesion()
      leer() {
        ejecutadas.push('GET');
        return { secreto: 'dato-que-no-debe-salir' };
      }

      @Post()
      @autenticacion.SoloSesion()
      escribir() {
        ejecutadas.push('POST');
        return { secreto: 'dato-que-no-debe-salir' };
      }
    }

    const { app, reloj } = await crearAppConReloj(ctx.reloj.ahora(), { controladores: [RutaDeManana] });
    try {
      // Antes del día 16 la ruta de prueba responde: está bien montada.
      ir(ctx, esc, DIA_15);
      reloj.fijar(ctx.reloj.ahora());
      const abierta = await pedir(app, 'get', '/api/ruta-de-manana', { cookie: cookieDeAlumno(ctx, ana) });
      expect(abierta.status, abierta.text).toBe(200);
      ejecutadas.length = 0;

      ir(ctx, esc, DIA_16);
      reloj.fijar(ctx.reloj.ahora());
      const cerradaDeHoy = cookieDeAlumno(ctx, ana);
      for (const metodo of ['get', 'post'] as const) {
        const r = await pedir(app, metodo, '/api/ruta-de-manana', { cookie: cerradaDeHoy });
        expect([r.status, (r.body as { codigo?: string }).codigo], `${metodo}: ${r.text}`).toEqual([
          403,
          CODIGO_BLOQUEO,
        ]);
        expect(r.text).not.toContain('dato-que-no-debe-salir');
      }
      expect(ejecutadas).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('las rutas públicas responden igual con la sesión bloqueada que sin sesión', async () => {
    const publicas = ['/api/salud', '/api/a/academia-a', '/api/a/academia-a/inscripcion', '/api/a/academia-a/logo'];
    for (const ruta of publicas) {
      const sin = await ctx.http.get(ruta);
      const con = await ctx.http.get(ruta, { cookie });
      expect([con.status, con.body?.['codigo']], `GET ${ruta}`).toEqual([sin.status, sin.body?.['codigo']]);
    }
    const ingreso = await ctx.http.post(
      '/api/a/academia-a/sesion',
      { usuario: ana.dni, clave: CLAVE_COMUN },
      { cookie },
    );
    expect(ingreso.status, ingreso.texto).toBe(200);
    await exigirBloqueada(ctx, cookie);
  });

  it('antes del día 16 la misma sesión abre sus rutas', async () => {
    ir(ctx, esc, DIA_15);
    const abierta = cookieDeAlumno(ctx, ana);
    await exigirAbierta(ctx, abierta);
    ir(ctx, esc, DIA_16);
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
  });
});
