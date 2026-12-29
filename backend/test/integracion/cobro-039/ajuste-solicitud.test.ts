// spec: 039-cobro (pruebas protegidas)
// Actualizada por la 039b (spec 039-cobro, plan, sección 2 y DT-4): la auditoría `MATRICULA_MONTO_AJUSTADO` es de la entidad `cobro` (el ajuste es del cobro entero).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoAjuste,
  detallesDeRespuesta,
  type EscenarioPagos,
  exigirRutasDePagos,
  instantaneaDeLaAcademia,
  rutaAjuste,
  sembrarCobrable,
  solicitudPanelDe,
} from '../../utilidades/escenario-pagos';
import { sembrarEnVerificacion, sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import { leerMatriculas, type SolicitudSembrada } from '../../utilidades/inscripciones';
import { type AppConAlmacen, crearAppConAlmacen, exigirAlmacen } from '../../utilidades/inscripciones-005b';

// Criterio 9 (crítico, RN-25, RN-22): `POST /api/solicitudes/{id}/ajuste-monto` conserva las reglas de la 007 (entero de 1 a 99999, motivo de 3 a 200 caracteres, solo `PENDIENTE_PAGO` o `PAGO_RECHAZADO`, el mismo ajuste repetido no escribe),
// lo hacen el administrador y la secretaria, guarda quién y cuándo (el del último cambio), cada uno puede cambiar el del otro y la auditoría los conserva todos.

const ACCION = 'MATRICULA_MONTO_AJUSTADO';
const MOTIVO = 'Rebaja acordada con la familia';

describe('039, criterio 9: el ajuste de una solicitud', () => {
  let ctx: AppConAlmacen;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppConAlmacen({ ahora: AHORA_007 });
  });
  beforeEach(async () => {
    exigirAlmacen(ctx);
    ctx.reloj.fijar(AHORA_007);
    ctx.vaciarAlmacen();
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const ajustar = (c: SolicitudSembrada, cookie: string, monto: string, motivo = MOTIVO) =>
    ctx.http.post(rutaAjuste(c.solicitudId), cuerpoAjuste(monto, motivo), { cookie });
  const matricula = async (c: SolicitudSembrada) => (await leerMatriculas(e.A.id)).find((m) => m.id === c.matriculaId);

  it.each(['secretaria', 'admin'] as const)('la %s ajusta: queda quién, cuándo, el monto y el motivo', async (rol) => {
    const cliente = await sembrarCobrable(e);
    const quien = rol === 'admin' ? e.adminA : e.secretariaA;

    const respuesta = await ajustar(cliente, cookies[rol], '35');

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(solicitudPanelDe(respuesta)).toMatchObject({ monto: '35.00', ajuste: { motivo: MOTIVO } });
    const fila = await matricula(cliente);
    expect(fila).toMatchObject({ monto_ajustado: '35.00', motivo_ajuste: MOTIVO, ajustado_por: quien.id });
    expect(fila?.ajustado_en?.toISOString()).toBe(AHORA_007.toISOString());
    const [auditoria] = await leerAuditoriaDeAcademia(e.A.id, ACCION);
    expect(auditoria).toMatchObject({
      actor_id: quien.id,
      motivo: MOTIVO,
      entidad: 'cobro',
      entidad_id: fila?.cobro_id,
    });
  });

  it('cada uno cambia el ajuste del otro: quedan quién y cuándo del último y la auditoría conserva los tres', async () => {
    const cliente = await sembrarCobrable(e);
    const despues = new Date(AHORA_007.getTime() + 60_000);
    const masTarde = new Date(AHORA_007.getTime() + 120_000);
    await ajustar(cliente, cookies.admin, '35', 'Primero del administrador');
    ctx.reloj.fijar(despues);
    await ajustar(cliente, cookies.secretaria, '30', 'Segundo de la secretaria');
    ctx.reloj.fijar(masTarde);
    await ajustar(cliente, cookies.admin, '32', 'Tercero del administrador');

    const fila = await matricula(cliente);
    expect(fila).toMatchObject({ monto_ajustado: '32.00', ajustado_por: e.adminA.id });
    expect(fila?.ajustado_en?.toISOString()).toBe(masTarde.toISOString());
    const auditorias = await leerAuditoriaDeAcademia(e.A.id, ACCION);
    expect(auditorias.map((a) => [a.motivo, a.actor_id])).toEqual([
      ['Primero del administrador', e.adminA.id],
      ['Segundo de la secretaria', e.secretariaA.id],
      ['Tercero del administrador', e.adminA.id],
    ]);
  });

  it('el mismo ajuste repetido por otra persona responde 200 sin escribir ni auditar: se quedan quién y cuándo', async () => {
    const cliente = await sembrarCobrable(e);
    await ajustar(cliente, cookies.secretaria, '35');
    const antes = await instantaneaDeLaAcademia(e.A.id);
    ctx.reloj.fijar(new Date(AHORA_007.getTime() + 60_000));

    const repetido = await ajustar(cliente, cookies.admin, '35');

    expect(repetido.status, repetido.texto).toBe(200);
    expect(await instantaneaDeLaAcademia(e.A.id)).toBe(antes);
    expect(await matricula(cliente)).toMatchObject({ ajustado_por: e.secretariaA.id });
  });

  it.each([
    ['sin monto', { motivo: MOTIVO }],
    ['con 0', { montoAjustado: '0', motivo: MOTIVO }],
    ['con 100000', { montoAjustado: '100000', motivo: MOTIVO }],
    ['con céntimos', { montoAjustado: '35.5', motivo: MOTIVO }],
    ['sin motivo', { montoAjustado: '35' }],
    ['con un motivo de 2 caracteres', { montoAjustado: '35', motivo: 'ab' }],
    ['con un motivo de 201 caracteres', { montoAjustado: '35', motivo: 'a'.repeat(201) }],
  ])('la secretaria %s recibe 400 SOLICITUD_INVALIDA sin escribir ni auditar', async (_nombre, cuerpo) => {
    const cliente = await sembrarCobrable(e);
    const antes = await instantaneaDeLaAcademia(e.A.id);

    const respuesta = await ctx.http.post(rutaAjuste(cliente.solicitudId), cuerpo, { cookie: cookies.secretaria });

    expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await instantaneaDeLaAcademia(e.A.id)).toBe(antes);
  });

  it('en PAGO_RECHAZADO la secretaria ajusta (200)', async () => {
    const cliente = await sembrarRechazada(e);

    const respuesta = await ajustar(cliente, cookies.secretaria, '35');

    expect(respuesta.status, respuesta.texto).toBe(200);
  });

  it.each([
    ['EN_VERIFICACION', () => sembrarEnVerificacion(e)],
    ['VENCIDA', () => sembrarCobrable(e, { estado: 'PENDIENTE_PAGO_VENCIDA' })],
  ])('en una solicitud %s la secretaria recibe 409 SOLICITUD_NO_AJUSTABLE sin escribir', async (estado, sembrar) => {
    const cliente = await sembrar();
    const antes = await instantaneaDeLaAcademia(e.A.id);

    const respuesta = await ajustar(cliente, cookies.secretaria, '35');

    expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'SOLICITUD_NO_AJUSTABLE']);
    expect(detallesDeRespuesta(respuesta)).toEqual({ estado });
    expect(await instantaneaDeLaAcademia(e.A.id)).toBe(antes);
  });
});
