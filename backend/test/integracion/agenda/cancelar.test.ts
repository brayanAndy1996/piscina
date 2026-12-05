// spec: 018-clases-recuperables (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_AGENDA,
  agendadaDe,
  agendarApi,
  agendadasDe,
  cancelarAgendadaApi,
  cuerpoAgendar,
  cuerpoCancelacionDeAgendada,
  detalleDeHabilitacionApi,
  instantaneaTotal,
  LUNES_14_DIC,
  LUNES_21_DIC,
  LUNES_7_DIC,
  leerAgendadaPorId,
  MIERCOLES_9_DIC,
  ocupacionDelDia,
  prepararEscenarioDe018b,
  resumen,
  sembrarAgendada,
  sembrarAgendadaAsistida,
  codigoDe,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import {
  anularHabilitacionApi,
  cuerpoAnulacionDeRecuperables,
  habilitacionesDe,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import type { Objeto } from '../../utilidades/inscripciones';

// Criterio 26 (crítico, DR-11): `POST /api/recuperaciones-agendadas/{id}/cancelacion` con `{ motivo }` (3 a 200 visibles), con `AGENDAR_RECUPERACION` (administrador y secretaria), pasa una `AGENDADA` a `CANCELADA` y responde 200 con `{ recuperacionAgendada }`. Ya `CANCELADA`: 200 sin escribir ni auditar. Asistida: 409 `RECUPERACION_ASISTIDA`. Su ventana ya empezó: 409 `RECUPERACION_YA_EMPEZO`. La unidad vuelve a estar disponible y el lugar en la clase se libera. Cambiar una agendada es cancelarla y
// agendar otra. Criterio 8 (parte de la 018b): anular una habilitación con una agendada que aparta responde 409 `RECUPERABLES_CON_USO`, igual que con `usadas` mayor que 0.
// Lecturas estrictas elegidas: (1) el «ahora» es el miércoles 9/12/2026 a las 10:00 de Lima; la agendada a cancelar es la del lunes 14/12 de 19:00 a 20:00 (`lunes19`); (2) el orden de las decisiones es el de la spec: ya `CANCELADA` (200) antes que `RECUPERACION_ASISTIDA` antes que `RECUPERACION_YA_EMPEZO`; (3) la asistida se siembra con su asistencia `RECUPERACION` del lunes 7/12 (que ya empezó también), así que el rechazo es el de la asistida; (4) la agendada que ya empezó es la de hoy del miércoles de las 10:00; (5) «la unidad vuelve a estar disponible» se lee en `disponibles` del detalle de la habilitación
// y «el lugar se libera» en la ocupación del día; (6) un rechazo o un 200 repetido no escribe ni audita; (7) la agendada de un día pasado sin asistencia (ya no aparta) no impide anular la habilitación.

const AHORA = AHORA_AGENDA;

describe('cancelar una recuperación agendada (criterio 26)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let cookies: ReturnType<typeof en>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    cookies = en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  async function conAgendada(
    sobre: { cantidad?: number; estado?: 'AGENDADA' | 'CANCELADA'; claseId?: string; fecha?: string } = {},
  ) {
    const a = await sembrarAlumnoDeRecuperables(esc);
    const h = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: a.matriculaId,
      fechaLimite: '2026-12-31',
      ...(sobre.cantidad === undefined ? {} : { cantidad: sobre.cantidad }),
    });
    const agendada = await sembrarAgendada(esc, {
      habilitacionId: h.id,
      alumnoId: a.alumnoId,
      claseId: sobre.claseId ?? esc.lunes19.id,
      fecha: sobre.fecha ?? LUNES_14_DIC,
      estado: sobre.estado ?? 'AGENDADA',
    });
    return { a, h, agendada };
  }
  const cancelar = (id: string, sobre: Objeto = {}, cookie = cookies.secretaria) =>
    cancelarAgendadaApi(ctx, cookie, id, cuerpoCancelacionDeAgendada(sobre));

  it('200 con { recuperacionAgendada } CANCELADA: guarda quién, cuándo y el motivo, y no toca nada más', async () => {
    const { a, agendada } = await conAgendada();

    const respuesta = await cancelar(agendada.id, { motivo: 'La familia viaja ese día' });

    const resultado = agendadaDe(respuesta, 200);
    expect(resultado).toMatchObject({ id: agendada.id, fecha: LUNES_14_DIC, estadoVisible: 'CANCELADA' });
    const fila = await leerAgendadaPorId(A(), agendada.id);
    expect(fila).toMatchObject({
      estado: 'CANCELADA',
      cancelada_por: esc.e.secretariaA.id,
      motivo_cancelacion: 'La familia viaja ese día',
      asistencia_id: null,
    });
    expect(fila.cancelada_en?.toISOString()).toBe(AHORA.toISOString());
    expect(await agendadasDe(A(), a.alumnoId)).toHaveLength(1);
  });

  it('el administrador también cancela (200)', async () => {
    const { agendada } = await conAgendada();

    const respuesta = await cancelar(agendada.id, {}, cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect((await leerAgendadaPorId(A(), agendada.id)).cancelada_por).toBe(esc.e.adminA.id);
  });

  it('la unidad vuelve a estar disponible y el lugar en la clase se libera', async () => {
    const { h, agendada } = await conAgendada({ cantidad: 1 });
    const antes = await detalleDeHabilitacionApi(ctx, cookies.secretaria, h.id);
    const ocupadoAntes = await ocupacionDelDia(A(), esc.lunes19.id, LUNES_14_DIC, AHORA);

    await cancelar(agendada.id);

    const despues = await detalleDeHabilitacionApi(ctx, cookies.secretaria, h.id);
    const habilitacion = (cuerpo: Objeto | null | undefined) => (cuerpo?.['claseRecuperable'] ?? cuerpo) as Objeto;
    expect(habilitacion(antes.body)['disponibles']).toBe(0);
    expect(habilitacion(despues.body)['disponibles']).toBe(1);
    expect(await ocupacionDelDia(A(), esc.lunes19.id, LUNES_14_DIC, AHORA)).toBe(ocupadoAntes - 1);
  });

  it('cambiar una agendada es cancelarla y agendar otra: con una habilitación de 1 clase, la nueva entra (201) y antes de cancelar no', async () => {
    const { h, agendada } = await conAgendada({ cantidad: 1 });
    const antes = await agendarApi(ctx, cookies.secretaria, h.id, cuerpoAgendar(esc.lunes19.id, LUNES_21_DIC));

    await cancelar(agendada.id);
    const despues = await agendarApi(ctx, cookies.secretaria, h.id, cuerpoAgendar(esc.lunes19.id, LUNES_21_DIC));

    expect(resumen(antes)).toEqual([409, 'RECUPERABLE_NO_DISPONIBLE']);
    expect(agendadaDe(despues).fecha).toBe(LUNES_21_DIC);
  });

  it('ya CANCELADA: 200 con la misma agendada, sin escribir ni auditar, aunque ya haya empezado y con otro motivo', async () => {
    const { agendada } = await conAgendada({
      estado: 'CANCELADA',
      claseId: esc.miercoles10.id,
      fecha: MIERCOLES_9_DIC,
    });
    const antes = await instantaneaTotal(esc);

    const respuesta = await cancelar(agendada.id, { motivo: 'Otro motivo distinto' });

    expect(agendadaDe(respuesta, 200).estadoVisible).toBe('CANCELADA');
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('asistida: 409 RECUPERACION_ASISTIDA, sin escribir ni auditar (también antes que RECUPERACION_YA_EMPEZO)', async () => {
    const a = await sembrarAlumnoDeRecuperables(esc);
    const h = await sembrarHabilitacion(esc, { alumnoId: a.alumnoId, matriculaOrigenId: a.matriculaId });
    const { agendada } = await sembrarAgendadaAsistida(esc, {
      habilitacionId: h.id,
      alumnoId: a.alumnoId,
      claseId: esc.lunes19.id,
      fecha: LUNES_7_DIC,
      matriculaOrigenId: a.matriculaId,
      llegadaEn: enLima(LUNES_7_DIC, '19:05'),
    });
    const antes = await instantaneaTotal(esc);

    const respuesta = await cancelar(agendada.id);

    expect(resumen(respuesta), respuesta.texto).toEqual([409, 'RECUPERACION_ASISTIDA']);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('su ventana ya empezó: 409 RECUPERACION_YA_EMPEZO, sin escribir ni auditar', async () => {
    const { agendada } = await conAgendada({ claseId: esc.miercoles10.id, fecha: MIERCOLES_9_DIC });
    const antes = await instantaneaTotal(esc);

    const respuesta = await cancelar(agendada.id);

    expect(resumen(respuesta), respuesta.texto).toEqual([409, 'RECUPERACION_YA_EMPEZO']);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it.each([
    ['sin motivo', undefined],
    ['con un motivo de 2 caracteres', 'ab'],
    ['con un motivo de solo espacios', '     '],
    ['con un motivo de 201 caracteres', 'a'.repeat(201)],
  ])('el cuerpo %s responde 400 SOLICITUD_INVALIDA y no escribe', async (_nombre, motivo) => {
    const { agendada } = await conAgendada();
    const antes = await instantaneaTotal(esc);

    const respuesta = await cancelarAgendadaApi(ctx, cookies.secretaria, agendada.id, { motivo });

    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await instantaneaTotal(esc)).toBe(antes);
  });

  it('un motivo de 3 y uno de 200 caracteres son válidos', async () => {
    const uno = await conAgendada();
    const otro = await conAgendada();

    const corto = await cancelar(uno.agendada.id, { motivo: 'abc' });
    const largo = await cancelar(otro.agendada.id, { motivo: 'a'.repeat(200) });

    expect([corto.status, largo.status]).toEqual([200, 200]);
  });

  it.each([
    ['un campo de más (academiaId)', { academiaId: randomUUID() }],
    ['un campo de más (estado)', { estado: 'CANCELADA' }],
  ])('%s responde 400 SOLICITUD_INVALIDA', async (_nombre, sobre) => {
    const { agendada } = await conAgendada();

    const respuesta = await cancelar(agendada.id, sobre);

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([400, 'SOLICITUD_INVALIDA']);
  });

  it('dos cancelaciones simultáneas de la misma agendada responden 200 las dos y dejan una sola cancelación en la fila', async () => {
    const { agendada } = await conAgendada();

    const respuestas = await Promise.all([
      cancelar(agendada.id, { motivo: 'Primero' }),
      cancelar(agendada.id, { motivo: 'Segundo' }, cookies.admin),
    ]);

    expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
    const fila = await leerAgendadaPorId(A(), agendada.id);
    expect(fila.estado).toBe('CANCELADA');
    expect(['Primero', 'Segundo']).toContain(fila.motivo_cancelacion);
  });

  describe('anular la habilitación con agendadas (criterio 8, parte de la 018b)', () => {
    it('con una agendada que aparta: 409 RECUPERABLES_CON_USO y no escribe', async () => {
      const { h } = await conAgendada();
      const antes = await instantaneaTotal(esc);

      const respuesta = await anularHabilitacionApi(ctx, cookies.admin, h.id, cuerpoAnulacionDeRecuperables());

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'RECUPERABLES_CON_USO']);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it('con la agendada cancelada se anula (200)', async () => {
      const { a, h } = await conAgendada({ estado: 'CANCELADA' });

      const respuesta = await anularHabilitacionApi(ctx, cookies.admin, h.id, cuerpoAnulacionDeRecuperables());

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect((await habilitacionesDe(A(), a.alumnoId))[0]?.estado).toBe('ANULADA');
    });

    it('con una agendada de un día pasado sin asistencia (ya no aparta) se anula (200)', async () => {
      const { h } = await conAgendada({ claseId: esc.miercoles10.id, fecha: '2026-12-02' });

      const respuesta = await anularHabilitacionApi(ctx, cookies.admin, h.id, cuerpoAnulacionDeRecuperables());

      expect(respuesta.status, respuesta.texto).toBe(200);
    });

    it('cancelar la agendada y después anular: 200 y 200', async () => {
      const { h, agendada } = await conAgendada();

      const cancelada = await cancelar(agendada.id);
      const anulada = await anularHabilitacionApi(ctx, cookies.admin, h.id, cuerpoAnulacionDeRecuperables());

      expect([cancelada.status, anulada.status]).toEqual([200, 200]);
    });

    it('anular una habilitación ya anulada sigue respondiendo 200 sin escribir', async () => {
      const { h, agendada } = await conAgendada();
      await cancelar(agendada.id);
      await anularHabilitacionApi(ctx, cookies.admin, h.id, cuerpoAnulacionDeRecuperables());
      const antes = await instantaneaTotal(esc);

      const otra = await anularHabilitacionApi(
        ctx,
        cookies.admin,
        h.id,
        cuerpoAnulacionDeRecuperables({ motivo: 'Otro' }),
      );

      expect(otra.status, otra.texto).toBe(200);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });
  });
});
