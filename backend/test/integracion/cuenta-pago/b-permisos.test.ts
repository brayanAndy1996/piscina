// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet, type RespuestaCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { rutasRegistradas } from '../../utilidades/usuarios';
import {
  CODIGO_BLOQUEO,
  cookieDeAlumno,
  cookieDelIngreso,
  deudor,
  DIA_16,
  DIA_PAGO,
  estadoYCodigo,
  exigirBloqueada,
  ingresar,
  ir,
  irConCaja,
  pagarEnEfectivo,
  prepararB,
  RUTA_APARTE,
  RUTA_MI_CUENTA,
  rutaCuenta,
  rutaReactivacion,
  seleccion,
  usuarioDe,
} from './utilidades-b';

// Criterio 17 (crítico, sección 2.1, D-14, D-29): `GET /api/alumnos/{id}/cuenta`, la reactivación y `GET /api/mensualidades/aparte` piden
// `REGISTRAR_INSCRIPCION_Y_COBRO` (ADMIN y SECRETARIA); ENTRENADOR y ALUMNO, 403 `SIN_PERMISO`; sin sesión o con la del Superadmin, 401.
// `GET /api/mi-cuenta` es solo del ALUMNO. Ningún rol del personal se bloquea por falta de pago. `no-store` en todas; `HEAD`, 404.

describe('permisos de las rutas de la cuenta (criterio 17)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ana: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    ana = await deudor(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  type Ruta = { metodo: 'GET' | 'POST'; ruta: string; nombre: string };
  const delPersonal = (): Ruta[] => [
    { metodo: 'GET', ruta: rutaCuenta(ana.alumnoId), nombre: 'ver la cuenta' },
    { metodo: 'POST', ruta: rutaReactivacion(ana.alumnoId), nombre: 'reactivar' },
    { metodo: 'GET', ruta: RUTA_APARTE, nombre: 'las listas aparte' },
  ];

  const pedirRuta = ({ metodo, ruta }: Ruta, cookie?: string): Promise<RespuestaCarnet> =>
    ctx.http.enviar(metodo, ruta, { cookie });

  const noStore = (r: RespuestaCarnet, texto: string) => expect(r.cacheControl, texto).toBe('no-store');

  it.each(['admin', 'secretaria'] as const)('el rol %s usa las tres, con no-store', async (rol) => {
    const cookies = ir(ctx, esc, '2026-12-12');

    for (const ruta of delPersonal()) {
      const r = await pedirRuta(ruta, cookies[rol]);
      expect(r.status, `${ruta.nombre}: ${r.texto}`).toBe(200);
      noStore(r, ruta.nombre);
    }
  });

  it('ENTRENADOR y ALUMNO reciben 403 SIN_PERMISO, sin datos y sin escribir: el alumno no se reactiva solo', async () => {
    const cookies = ir(ctx, esc, '2026-12-12');
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    for (const [rol, cookie] of [
      ['entrenador', cookies.entrenador],
      ['alumno de la ficha', cookieDeAlumno(ctx, ana)],
    ] as const) {
      for (const ruta of delPersonal()) {
        const r = await pedirRuta(ruta, cookie);
        expect(estadoYCodigo(r), `${rol}, ${ruta.nombre}: ${r.texto}`).toEqual([403, 'SIN_PERMISO']);
        expect(r.texto).not.toContain(ana.dni);
        noStore(r, `${rol}, ${ruta.nombre}`);
      }
    }

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });

  it('bloqueado, aunque ya haya pagado, el alumno tampoco se reactiva: responde el bloqueo', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    expect((await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc))).status).toBe(201);
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    for (const ruta of delPersonal()) {
      const r = await pedirRuta(ruta, cookieDeAlumno(ctx, ana));
      expect(estadoYCodigo(r), `${ruta.nombre}: ${r.texto}`).toEqual([403, CODIGO_BLOQUEO]);
      noStore(r, ruta.nombre);
    }

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });

  it('sin sesión o con la del Superadmin, 401 en las cuatro rutas', async () => {
    ir(ctx, esc, '2026-12-12');
    // La premisa: las cuatro rutas existen (sin ellas, la protección de `/api` ya responde 401 a cualquier dirección).
    expect(rutasRegistradas(ctx.app).map(([metodo, ruta]) => `${metodo} ${ruta}`)).toEqual(
      expect.arrayContaining([
        'GET /api/alumnos/:id/cuenta',
        'POST /api/alumnos/:id/cuenta/reactivacion',
        'GET /api/mensualidades/aparte',
        'GET /api/mi-cuenta',
      ]),
    );
    const rutas: Ruta[] = [...delPersonal(), { metodo: 'GET', ruta: RUTA_MI_CUENTA, nombre: 'mi-cuenta' }];

    for (const cookie of [undefined, cookieDeSesion(esc.e.superadmin, ctx.reloj.ahora())]) {
      for (const ruta of rutas) {
        const r = await pedirRuta(ruta, cookie);
        expect(estadoYCodigo(r), `${ruta.nombre}: ${r.texto}`).toEqual([401, 'NO_AUTENTICADO']);
        noStore(r, ruta.nombre);
      }
    }
  });

  it('mi-cuenta es solo del ALUMNO, con no-store', async () => {
    const cookies = ir(ctx, esc, '2026-12-12');

    const propia = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDeAlumno(ctx, ana) });
    expect(propia.status, propia.texto).toBe(200);
    noStore(propia, 'alumno');
    for (const rol of ['admin', 'secretaria', 'entrenador'] as const) {
      const r = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookies[rol] });
      expect(estadoYCodigo(r), `${rol}: ${r.texto}`).toEqual([403, 'SIN_PERMISO']);
      noStore(r, rol);
    }
  });

  it('HEAD responde 404 en las cuatro rutas', async () => {
    const cookies = ir(ctx, esc, '2026-12-12');
    const casos: [string, string][] = [
      [rutaCuenta(ana.alumnoId), cookies.secretaria],
      [rutaReactivacion(ana.alumnoId), cookies.secretaria],
      [RUTA_APARTE, cookies.secretaria],
      [RUTA_APARTE, cookies.entrenador],
      [RUTA_MI_CUENTA, cookieDeAlumno(ctx, ana)],
      [RUTA_MI_CUENTA, cookies.secretaria],
    ];
    // La premisa: las rutas GET existen (si no, el 404 de HEAD no diría nada).
    expect((await ctx.http.get(RUTA_APARTE, { cookie: cookies.secretaria })).status).toBe(200);
    expect((await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDeAlumno(ctx, ana) })).status).toBe(200);

    for (const [ruta, cookie] of casos) {
      const r = await pedirCrudo(ctx.app, 'HEAD', ruta, { cookie });
      expect(r.status, `HEAD ${ruta}`).toBe(404);
    }
  });

  it.each(['adminA', 'secretariaA', 'entrenadorA'] as const)(
    '%s no se bloquea aunque su cuenta esté unida a una ficha con deuda',
    async (quien) => {
      const personal = esc.e[quien];
      ir(ctx, esc, DIA_16);
      await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
      // Caso que la API no produce: la deuda es del alumno, pero quien la mira es el rol.
      await cambiarAlumno(ana.academiaId, ana.alumnoId, { usuario_id: personal.id });

      const ingreso = await ingresar(ctx, personal.dni, personal.clave);
      expect('cuentaBloqueada' in usuarioDe(ingreso), ingreso.texto).toBe(false);
      const academia = await ctx.http.get('/api/mi-academia', { cookie: cookieDelIngreso(ingreso) });
      expect(academia.status, academia.texto).toBe(200);
      const clases = await ctx.http.get('/api/clases', { cookie: cookieDelIngreso(ingreso) });
      expect(clases.body?.['codigo']).not.toBe(CODIGO_BLOQUEO);
    },
  );
});
