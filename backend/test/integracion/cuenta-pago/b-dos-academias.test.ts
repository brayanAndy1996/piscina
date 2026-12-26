// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearCajaDePrueba } from '../../utilidades/caja';
import { sembrarCobro } from '../../utilidades/cobros';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { dniInventado, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  aprobar,
  bloqueos,
  CODIGO_BLOQUEO,
  cookieDeAlumno,
  cookieDelIngreso,
  deudor,
  DIA_16,
  DIA_PAGO,
  estadoYCodigo,
  exigirAbierta,
  exigirBloqueada,
  exigirReactivada,
  ingresar,
  ir,
  irConCaja,
  pagarEnEfectivo,
  pagoIdDe,
  prepararB,
  reactivar,
  registrarYape,
  RUTA_APARTE,
  RUTA_MI_CUENTA,
  rutaCuenta,
  rutaReactivacion,
  seleccion,
  seleccionDeB,
  usuarioDe,
} from './utilidades-b';

// Criterio 16 (crítico, D-23): la misma persona en A y en B con el mismo DNI debe en A y está al día en B: solo su sesión de A está bloqueada.
// Reactivar con la sesión de A un alumno de B es el mismo 404 que uno que no existe; las listas y `mi-cuenta` no traen nada de B; ids en la
// dirección o en el cuerpo no cambian nada; suspender B no cambia A.

describe('dos academias (criterio 16)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let dni: string;
  let enA: AlumnoDeAsistencia;
  let enB: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararB(ctx);
    dni = dniInventado();
    enA = await deudor(ctx, esc, { dni, nombres: 'Quilla', apellidos: 'Enlaacademiaa' });
    enB = await deudor(ctx, esc, { academia: 'B', dni, nombres: 'Quilla', apellidos: 'Enlaacademiab' });
    // En B además tiene pagado diciembre.
    await sembrarCobro({
      academiaId: esc.e.B.id,
      planId: esc.e.planB.id,
      claseIds: [esc.e.lunesB.id],
      desde: { anio: 2026, mes: 12 },
      meses: 1,
      alumnoId: enB.alumnoId,
      conSolicitud: false,
      estado: 'VIGENTE',
    });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('solo la sesión de A está bloqueada', async () => {
    ir(ctx, esc, DIA_16);

    const deA = await ingresar(ctx, dni, undefined, 'academia-a');
    const deB = await ingresar(ctx, dni, undefined, 'academia-b');

    expect(usuarioDe(deA)['cuentaBloqueada'], deA.texto).toBe(true);
    expect('cuentaBloqueada' in usuarioDe(deB), deB.texto).toBe(false);
    await exigirBloqueada(ctx, cookieDelIngreso(deA));
    await exigirAbierta(ctx, cookieDelIngreso(deB));
    const cuentaB = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDelIngreso(deB) });
    expect([cuentaB.body?.['estado'], cuentaB.body?.['pagadoHasta']], cuentaB.texto).toEqual([
      'SIN_AVISO',
      '2026-12-31',
    ]);
  });

  it('mi-cuenta de A no trae nada de B, y los ids en la dirección no cambian nada', async () => {
    ir(ctx, esc, DIA_16);
    const cookie = cookieDeAlumno(ctx, enA);

    const sin = await ctx.http.get(RUTA_MI_CUENTA, { cookie });
    const con = await ctx.http.get(`${RUTA_MI_CUENTA}?academiaId=${esc.e.B.id}&alumnoId=${enB.alumnoId}`, { cookie });

    expect([sin.body?.['estado'], sin.body?.['pagadoHasta']], sin.texto).toEqual(['BLOQUEADA', '2026-11-30']);
    expect([con.status, con.body]).toEqual([sin.status, sin.body]);
    const panel = await ctx.http.get(`/api/mi-panel?academiaId=${esc.e.B.id}&alumnoId=${enB.alumnoId}`, { cookie });
    expect(estadoYCodigo(panel)).toEqual([403, CODIGO_BLOQUEO]);
  });

  it('reactivar o ver la cuenta de un alumno de B con la sesión de A es el mismo 404 que uno que no existe, sin escribir', async () => {
    // El de B también está bloqueado y ya pagó: si A pudiera, lo abriría.
    const debeB = await deudor(ctx, esc, { academia: 'B', nombres: 'Bruno', apellidos: 'Bloqueadoenb' });
    const cookies = ir(ctx, esc, DIA_PAGO);
    const registro = await registrarYape(ctx, cookies.secretariaB, debeB.alumnoId, seleccionDeB(esc));
    expect(registro.status, registro.texto).toBe(201);
    await crearCajaDePrueba(esc.e.B.id, esc.e.adminB.id, { fecha: DIA_PAGO, monto_inicial: '100.00' });
    expect((await aprobar(ctx, cookies.adminB, pagoIdDe(registro))).status).toBe(200);
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
    const inexistente = await ctx.http.post(rutaReactivacion(randomUUID()), undefined, { cookie: cookies.secretaria });

    for (const cookie of [cookies.secretaria, cookies.admin]) {
      const ajeno = await reactivar(ctx, cookie, debeB.alumnoId);
      expect([ajeno.status, ajeno.body]).toEqual([404, inexistente.body]);
      const cuenta = await ctx.http.get(rutaCuenta(debeB.alumnoId), { cookie });
      expect([cuenta.status, cuenta.body]).toEqual([404, inexistente.body]);
    }

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
    // La premisa: la sesión de B sí puede.
    exigirReactivada(await reactivar(ctx, cookies.secretariaB, debeB.alumnoId), true);
  });

  it('las listas de A no traen nada de B', async () => {
    // En B, un alumno que empieza en enero y otro bloqueado que ya pagó.
    const porEmpezarB = await deudor(ctx, esc, { academia: 'B', nombres: 'Berta', apellidos: 'Empiezaenb' });
    const porReactivarB = await deudor(ctx, esc, { academia: 'B', nombres: 'Bruno', apellidos: 'Reactivarenb' });
    let cookies = ir(ctx, esc, DIA_PAGO);
    for (const [alumno, mes] of [
      [porEmpezarB, '2027-01'],
      [porReactivarB, '2026-12'],
    ] as const) {
      const registro = await registrarYape(ctx, cookies.secretariaB, alumno.alumnoId, seleccionDeB(esc, { mes }));
      expect(registro.status, registro.texto).toBe(201);
      await crearCajaDePrueba(esc.e.B.id, esc.e.adminB.id, { fecha: DIA_PAGO, monto_inicial: '100.00' }).catch(
        () => undefined,
      );
      expect((await aprobar(ctx, cookies.adminB, pagoIdDe(registro))).status).toBe(200);
    }
    cookies = ir(ctx, esc, DIA_PAGO, '11:00');

    const deA = await ctx.http.get(`${RUTA_APARTE}?academiaId=${esc.e.B.id}`, { cookie: cookies.secretaria });
    const deB = await ctx.http.get(RUTA_APARTE, { cookie: cookies.secretariaB });

    expect(deA.status, deA.texto).toBe(200);
    for (const apellido of ['Empiezaenb', 'Reactivarenb', 'Enlaacademiab']) expect(deA.texto).not.toContain(apellido);
    for (const id of [porEmpezarB.alumnoId, porReactivarB.alumnoId, enB.alumnoId]) expect(deA.texto).not.toContain(id);
    // La premisa: en B sí salen.
    expect(deB.texto).toContain('Empiezaenb');
    expect(deB.texto).toContain('Reactivarenb');
  });

  it('un cuerpo con ids en la reactivación no alcanza a otro alumno ni a otra academia', async () => {
    const otroDeA = await deudor(ctx, esc, { nombres: 'Otro', apellidos: 'Deudor' });
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    for (const alumno of [enA, otroDeA]) {
      expect((await pagarEnEfectivo(ctx, cookies.secretaria, alumno.alumnoId, seleccion(esc))).status).toBe(201);
    }

    const respuesta = await ctx.http.post(
      rutaReactivacion(enA.alumnoId),
      { academiaId: esc.e.B.id, alumnoId: otroDeA.alumnoId },
      { cookie: cookies.secretaria },
    );

    // Se puede rechazar el cuerpo (400) o ignorarlo (200): en ningún caso toca a otro.
    expect([200, 400], respuesta.texto).toContain(respuesta.status);
    expect((await bloqueos(esc.e.A.id, otroDeA.alumnoId)).map((f) => f.reactivada_en)).toEqual([null]);
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, otroDeA));
    if (respuesta.status === 200) {
      expect(respuesta.body).toEqual({ reactivada: true });
      await exigirAbierta(ctx, cookieDeAlumno(ctx, enA));
    }
    expect(await bloqueos(esc.e.B.id)).toEqual([]);
  });

  it('suspender B no cambia A', async () => {
    ir(ctx, esc, DIA_16);
    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');

    await exigirBloqueada(ctx, cookieDeAlumno(ctx, enA));
    const deA = await ingresar(ctx, dni, undefined, 'academia-a');
    expect(usuarioDe(deA)['cuentaBloqueada'], deA.texto).toBe(true);
    const deB = await ctx.http.get(RUTA_MI_CUENTA, { cookie: cookieDeAlumno(ctx, enB) });
    expect(estadoYCodigo(deB)).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
  });
});
