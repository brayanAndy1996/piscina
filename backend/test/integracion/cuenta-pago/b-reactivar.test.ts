// spec: 043-pagos-pendientes (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import type { AlumnoDeAsistencia, EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import {
  aprobar,
  bloqueos,
  cookieDeAlumno,
  deudor,
  dia,
  DIA_16,
  DIA_PAGO,
  estadoYCodigo,
  exigirAbierta,
  exigirBloqueada,
  exigirReactivada,
  exigirSinPago,
  ir,
  irConCaja,
  pagarEnEfectivo,
  pagoIdDe,
  prepararB,
  reactivar,
  rechazar,
  registrarYape,
  rutaReactivacion,
  seleccion,
} from './utilidades-b';

// Criterio 12 (crítico, D-43 punto 20, RN-22): `POST /api/alumnos/{id}/cuenta/reactivacion` cierra el bloqueo guardado. Exige un pago confirmado
// después del bloqueo (L posterior al de entonces, y que hoy no le toque estar bloqueada); si no, 409 `REACTIVACION_SIN_PAGO` con su motivo, sin
// escribir. Sin bloqueo que cerrar, 200 `{ reactivada: false }`, sin escribir ni auditar. Audita `CUENTA_REACTIVADA`.

describe('reactivar la cuenta (criterio 12)', () => {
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

  const filas = () => bloqueos(ana.academiaId, ana.alumnoId);
  const auditorias = () => leerAuditoriaDeAcademia(ana.academiaId, 'CUENTA_REACTIVADA');
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  /** El 20/12, bloqueada desde el 16, paga diciembre en efectivo. */
  async function pagarBloqueada(mes = '2026-12') {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    const respuesta = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes }));
    expect(respuesta.status, respuesta.texto).toBe(201);
    return cookies;
  }

  it('cierra el bloqueo con quién y cuándo, abre la cuenta y audita desde cuándo y hasta cuándo está pagada', async () => {
    const cookies = await pagarBloqueada();

    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

    const [fila, ...resto] = await filas();
    expect(resto).toEqual([]);
    expect(fila?.reactivada_por).toBe(esc.e.secretariaA.id);
    expect(fila?.reactivada_en?.getTime()).toBe(ctx.reloj.ahora().getTime());
    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));

    const registros = await auditorias();
    expect(registros).toHaveLength(1);
    expect(registros[0]?.actor_id).toBe(esc.e.secretariaA.id);
    expect(registros[0]?.fecha_hora.getTime()).toBe(ctx.reloj.ahora().getTime());
    const contenido = JSON.stringify([registros[0]?.datos_antes, registros[0]?.datos_despues, registros[0]?.motivo]);
    expect(contenido, 'desde cuándo estuvo bloqueada').toContain(DIA_16);
    expect(contenido, 'hasta cuándo está pagada').toContain('2026-12-31');
  });

  it('el administrador también reactiva', async () => {
    const cookies = await pagarBloqueada();

    exigirReactivada(await reactivar(ctx, cookies.admin, ana.alumnoId), true);

    expect((await filas())[0]?.reactivada_por).toBe(esc.e.adminA.id);
  });

  it('pagar solo un mes futuro vale', async () => {
    const cookies = await pagarBloqueada('2027-01');

    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
  });

  it('sin un pago después del bloqueo es 409 SIN_PAGO y no escribe nada', async () => {
    const cookies = ir(ctx, esc, DIA_PAGO);
    const antes = await instantanea();

    exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'SIN_PAGO');

    expect(await instantanea()).toEqual(antes);
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
  });

  it('con el pago en revisión es 409 PAGO_EN_REVISION; rechazado, SIN_PAGO; aprobado, reactiva', async () => {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    const primero = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
    expect(primero.status, primero.texto).toBe(201);
    let antes = await instantanea();

    exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'PAGO_EN_REVISION');
    expect(await instantanea()).toEqual(antes);

    expect((await rechazar(ctx, cookies.secretaria, pagoIdDe(primero))).status).toBe(200);
    antes = await instantanea();
    exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'SIN_PAGO');
    expect(await instantanea()).toEqual(antes);

    const segundo = await registrarYape(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc));
    expect(segundo.status, segundo.texto).toBe(201);
    expect((await aprobar(ctx, cookies.secretaria, pagoIdDe(segundo))).status).toBe(200);
    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);
  });

  it('repetirla es 200 { reactivada: false } sin escribir ni auditar', async () => {
    const cookies = await pagarBloqueada();
    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);
    const antes = await instantanea();

    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), false);
    exigirReactivada(await reactivar(ctx, cookies.admin, ana.alumnoId), false);

    expect(await instantanea()).toEqual(antes);
    expect(await auditorias()).toHaveLength(1);
  });

  it('pedirla para una cuenta que nunca estuvo bloqueada es 200 { reactivada: false } sin escribir', async () => {
    const cookies = ir(ctx, esc, '2026-12-12');
    const antes = await instantanea();

    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), false);

    expect(await instantanea()).toEqual(antes);
  });

  it('solo escribe el bloqueo y la auditoría: matrículas, alumno, usuario, pagos y caja no cambian', async () => {
    const cookies = await pagarBloqueada();
    const antes = await instantanea();

    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

    const despues = await instantanea();
    const cambiadas = Object.keys(despues).filter(
      (tabla) => JSON.stringify(despues[tabla]) !== JSON.stringify(antes[tabla]),
    );
    expect(cambiadas.sort()).toEqual(['auditoria', 'bloqueos_cuenta']);
  });

  it('pagada y sin reactivar, al volver a deber hace falta otro pago; y el siguiente bloqueo es una fila nueva', async () => {
    await pagarBloqueada();

    // 16/01/2027: diciembre está pagado, así que L es el 31/12 y vuelve a ser el día 16.
    let cookies = await irConCaja(ctx, esc, '2027-01-16');
    exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'SIN_PAGO');
    expect(await filas()).toHaveLength(1);

    const enero = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: '2027-01' }));
    expect(enero.status, enero.texto).toBe(201);
    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);
    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
    const [primera] = await filas();

    // 16/02/2027: se vuelve a bloquear; pagar estando bloqueada guarda otra fila y la cerrada queda igual.
    cookies = await irConCaja(ctx, esc, '2027-02-16');
    const febrero = await pagarEnEfectivo(ctx, cookies.secretaria, ana.alumnoId, seleccion(esc, { mes: '2027-02' }));
    expect(febrero.status, febrero.texto).toBe(201);

    const todas = await filas();
    expect(todas).toHaveLength(2);
    expect(todas[0]).toEqual(primera);
    expect(dia(todas[1]?.bloqueada_desde ?? null)).toBe('2027-02-16');
    expect(todas[1]?.reactivada_en).toBeNull();
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
  });

  it('un alumno que no existe es 404 NO_ENCONTRADO', async () => {
    const cookies = ir(ctx, esc, DIA_PAGO);

    const respuesta = await ctx.http.post(rutaReactivacion(randomUUID()), undefined, { cookie: cookies.secretaria });

    expect(estadoYCodigo(respuesta)).toEqual([404, 'NO_ENCONTRADO']);
    // La ruta existe (no es el 404 de una dirección cualquiera): para Ana, que sí existe, responde 409.
    exigirSinPago(await reactivar(ctx, cookies.secretaria, ana.alumnoId), 'SIN_PAGO');
  });
});
