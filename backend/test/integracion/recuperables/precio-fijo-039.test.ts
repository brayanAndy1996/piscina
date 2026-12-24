// Actualizada por la 039c (spec 039-cobro, criterios 28 a 30; D-43 puntos 6 y 7, aprobada por Bryan el 23/12/2026): el envío del 29/12 va desde recepción. No cambia lo que comprueba.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/caja';
import { abrirCajaDelDia, en, type EscenarioDeAsistencia, marcarManual } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarCierre } from '../../utilidades/escenario-cierre';
import { cuerpoCobro, rutaCobro } from '../../utilidades/escenario-pagos';
import {
  cuerpoHabilitacion,
  habilitarApi,
  prepararEscenarioDe018a,
  resumen,
} from '../../utilidades/escenario-recuperables';
import { cuerpoInscripcion, leerAlumnos, leerMatriculas, rutaPublica } from '../../utilidades/inscripciones';
import { crearPlanDePrueba, type PlanDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Spec 039, criterio 3 (prueba obligatoria, no protegida; P11, HU-35): quien se inscribe a fin de mes paga el precio entero y nace con todas las clases del plan; lo que no usa se
// recupera como hoy (018a). Con el plan de 12 clases y 1 usada, tras el cierre de diciembre se le pueden habilitar hasta 11, desde el día 1 del mes siguiente.

describe('039, criterio 3: lo no usado del mes se recupera como hoy', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let plan100: PlanDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    plan100 = await crearPlanDePrueba(esc.e.A.id, {
      nombre: 'Plan de S/ 100 tres veces por semana',
      veces_por_semana: 3,
      clases_por_mes: 12,
      precio: '100.00',
      dias_permitidos: [1, 3, 5],
      franjas_permitidas: ['18:00'],
      niveles_aplicables: ['BASICO'],
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('inscrito el 29/12 y con 1 clase usada, tras el cierre se habilitan 11 (no 12) de sus 12', async () => {
    en(ctx, esc, enLima('2026-12-29', '10:00'));
    await abrirCajaDelDia(esc, '2026-12-29');
    const envio = await ctx.http.post(
      rutaPublica('academia-a', '/inscripcion'),
      await cuerpoInscripcion(esc.e, { plan: plan100, ahora: ctx.reloj.ahora() }),
      // El 29/12 el mes en curso solo se inscribe en recepción (039, criterio 30).
      { cookie: cookieDeUsuario(esc.e.adminA, ctx.reloj.ahora()) },
    );
    expect(envio.status, envio.texto).toBe(201);
    const [alumno] = (await leerAlumnos(esc.e.A.id)).filter((a) => a.nombres === 'Camila');
    const matriculaDelAlumno = async () => (await leerMatriculas(esc.e.A.id)).find((m) => m.alumno_id === alumno?.id);
    const cobro = await ctx.http.post(
      rutaCobro((await matriculaDelAlumno())?.solicitud_id as string),
      cuerpoCobro('100.00'),
      { cookie: en(ctx, esc, enLima('2026-12-29', '10:05')).secretaria },
    );
    expect(cobro.status, cobro.texto).toBe(201);
    const marcado = await marcarManual(
      ctx,
      en(ctx, esc, enLima('2026-12-30', '18:00')).secretaria,
      alumno?.id as string,
    );
    expect(marcado.status, marcado.texto).toBe(201);
    await ejecutarCierre(ctx, enLima('2027-01-01', '00:00'));
    expect(await matriculaDelAlumno()).toMatchObject({ estado: 'FINALIZADA', clases_totales: 12, clases_usadas: 1 });

    const cookie = en(ctx, esc, enLima('2027-01-02', '10:00')).admin;
    const habilitar = (cantidad: number) =>
      habilitarApi(ctx, cookie, alumno?.id as string, cuerpoHabilitacion({ cantidad, fechaLimite: '2027-01-31' }));
    const deMas = await habilitar(12);
    const todas = await habilitar(11);

    expect(deMas.status, deMas.texto).toBe(409);
    expect(todas.status, `${resumen(todas).join(' ')}: ${todas.texto}`).toBe(201);
  });
});
