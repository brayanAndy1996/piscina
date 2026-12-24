// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { fijarFilaConfiguracion } from '../../utilidades/configuracion';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { rutasRegistradas } from '../../utilidades/usuarios';
import { type Escenario039c, irA, prepararEscenario039c } from './escenario';

// Spec 039, criterio 41 (crítico las rutas; D-43 punto 6): sin tabla `aperturas_inscripcion` ni `diasPrioridadRenovacion`; las rutas de las aperturas y de los meses no existen.

describe('039c, fuera las aperturas y los días de prioridad', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    cookies = await irA(ctx, esc, '2026-12-22');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('la tabla aperturas_inscripcion no existe', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT pg_catalog.to_regclass('public.aperturas_inscripcion') IS NULL AS sin_tabla`,
    );

    expect((rows[0] as { sin_tabla: boolean }).sin_tabla).toBe(true);
  });

  it('no hay rutas registradas de aperturas ni de los meses de inscripción', () => {
    const rutas = rutasRegistradas(ctx.app).map(([metodo, ruta]) => `${metodo} ${ruta}`);

    expect(rutas.filter((r) => /aperturas|inscripcion\/meses/.test(r))).toEqual([]);
  });

  it.each([
    ['GET', '/api/inscripciones/aperturas'],
    ['PUT', '/api/inscripciones/aperturas/2027-02'],
    ['GET', '/api/a/academia-a/inscripcion/meses'],
  ])('%s %s responde 404 con sesión del administrador', async (metodo, ruta) => {
    const respuesta =
      metodo === 'GET'
        ? await ctx.http.get(ruta, { cookie: cookies.admin })
        : await ctx.http.enviar('PUT', ruta, { cookie: cookies.admin, cuerpo: { abreEl: '2027-01-20' } });

    expect(respuesta.status, respuesta.texto).toBe(404);
  });

  it('PATCH /api/configuracion con `diasPrioridadRenovacion` responde 400 sin escribir', async () => {
    const respuesta = await ctx.http.enviar('PATCH', '/api/configuracion', {
      cookie: cookies.admin,
      cuerpo: { diasPrioridadRenovacion: 5 },
    });

    expect([respuesta.status, respuesta.body?.['codigo']], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    const { rows } = await ejecutarComo(
      'propietario',
      "SELECT count(*)::int AS n FROM configuraciones WHERE academia_id = $1::uuid AND clave = 'dias_prioridad_renovacion'",
      [esc.e.A.id],
      { academiaId: esc.e.A.id },
    );
    expect((rows[0] as { n: number }).n).toBe(0);
  });

  it('el GET de la configuración no trae los días de prioridad, ni con una fila vieja; `diasPorVencer` sigue', async () => {
    await fijarFilaConfiguracion(esc.e.A.id, 'dias_prioridad_renovacion', 9);

    const respuesta = await ctx.http.get('/api/configuracion', { cookie: cookies.admin });

    expect(respuesta.status, respuesta.texto).toBe(200);
    const configuracion = respuesta.body?.['configuracion'] as Record<string, unknown>;
    expect(Object.keys(configuracion)).not.toContain('diasPrioridadRenovacion');
    expect(configuracion['diasPorVencer']).toBe(5);
  });
});
