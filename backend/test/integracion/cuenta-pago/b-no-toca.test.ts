// spec: 043-pagos-pendientes (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlumnoDeAsistencia,
  asistenciasDe,
  cambiarMatricula,
  type EscenarioDeAsistencia,
  marcarManual,
  marcarPorQr,
  rechazoDe,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { sembrarAgendada } from '../../utilidades/escenario-agenda';
import { type AppCarnet, crearAppCarnet, cuerpoBuscar, RUTA_BUSCAR } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import {
  cookieDeAlumno,
  deudor,
  DIA_15,
  DIA_16,
  DIA_PAGO,
  exigirAbierta,
  exigirBloqueada,
  exigirReactivada,
  ir,
  irConCaja,
  LUNES_21,
  pagarEnEfectivo,
  prepararB,
  reactivar,
  seleccion,
} from './utilidades-b';

// Criterio 15 (crítico, RN-15): el bloqueo solo afecta a la cuenta. Con el mes pagado y sin reactivar, el alumno marca asistencia (QR impreso o
// búsqueda) y descuenta; sin pagar, el escáner responde `MENSUALIDAD_NO_VIGENTE` como hoy y una recuperación agendada se marca. Recepción y el
// entrenador lo ven igual; no cambian su nivel, sus fotos, su QR ni los lugares apartados.

/** `hoy` es la fecha de la respuesta y no un dato del alumno. */
function sinHoy(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(sinHoy);
  if (valor === null || typeof valor !== 'object') return valor;
  return Object.fromEntries(
    Object.entries(valor)
      .filter(([clave]) => clave !== 'hoy')
      .map(([clave, v]) => [clave, sinHoy(v)]),
  );
}

describe('lo que el bloqueo no toca (criterio 15)', () => {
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

  /** El 20/12 paga diciembre en efectivo y nadie la reactiva. */
  async function pagarSinReactivar(alumno: AlumnoDeAsistencia = ana): Promise<void> {
    const cookies = await irConCaja(ctx, esc, DIA_PAGO);
    const pago = await pagarEnEfectivo(ctx, cookies.secretaria, alumno.alumnoId, seleccion(esc));
    expect(pago.status, pago.texto).toBe(201);
  }

  it.each(['QR', 'MANUAL'] as const)('con el mes pagado y sin reactivar, marca por %s y descuenta', async (via) => {
    await pagarSinReactivar();
    const cookies = ir(ctx, esc, LUNES_21, '18:05');
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));

    const respuesta =
      via === 'QR'
        ? await marcarPorQr(ctx, cookies.secretaria, ana.contenido)
        : await marcarManual(ctx, cookies.secretaria, ana.alumnoId);

    const resultado = resultadoDe(respuesta);
    expect([resultado.asistencia.fecha, resultado.clases.usadas]).toEqual([LUNES_21, 1]);
    expect(await asistenciasDe(ana.academiaId, ana.alumnoId)).toHaveLength(1);
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
  });

  it.each(['QR', 'MANUAL'] as const)(
    'sin pagar, el escáner responde MENSUALIDAD_NO_VIGENTE como hoy (%s)',
    async (via) => {
      const cookies = ir(ctx, esc, LUNES_21, '18:05');

      const respuesta =
        via === 'QR'
          ? await marcarPorQr(ctx, cookies.secretaria, ana.contenido)
          : await marcarManual(ctx, cookies.secretaria, ana.alumnoId);

      rechazoDe(respuesta, 'MENSUALIDAD_NO_VIGENTE', 'ROJA');
      expect(await asistenciasDe(ana.academiaId, ana.alumnoId)).toEqual([]);
      await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));
    },
  );

  it('sin pagar, una recuperación agendada se marca', async () => {
    await cambiarMatricula(ana.academiaId, ana.matriculaId, { estado: 'FINALIZADA' });
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: ana.alumnoId,
      matriculaOrigenId: ana.matriculaId,
    });
    await sembrarAgendada(esc, {
      habilitacionId: habilitacion.id,
      alumnoId: ana.alumnoId,
      claseId: esc.e.lunes.id,
      fecha: LUNES_21,
    });
    const cookies = ir(ctx, esc, LUNES_21, '18:05');
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));

    const respuesta = await marcarPorQr(ctx, cookies.secretaria, ana.contenido);

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await asistenciasDe(ana.academiaId, ana.alumnoId)).map((a) => a.tipo)).toEqual(['RECUPERACION']);
  });

  it('recepción y el entrenador lo ven igual con la cuenta bloqueada que reactivada', async () => {
    await pagarSinReactivar();
    const cookies = ir(ctx, esc, LUNES_21, '17:00');
    await exigirBloqueada(ctx, cookieDeAlumno(ctx, ana));

    const vistas = async () => {
      const respuestas = {
        ficha: await ctx.http.get(`/api/alumnos/${ana.alumnoId}/ficha`, { cookie: cookies.secretaria }),
        carnet: await ctx.http.get(`/api/alumnos/${ana.alumnoId}/carnet`, { cookie: cookies.secretaria }),
        datos: await ctx.http.get(`/api/alumnos/${ana.alumnoId}/datos`, { cookie: cookies.secretaria }),
        buscar: await ctx.http.post(RUTA_BUSCAR, cuerpoBuscar(ana.dni), { cookie: cookies.secretaria }),
        entrenador: await ctx.http.get(`/api/mis-alumnos/${ana.alumnoId}`, { cookie: cookies.entrenador }),
        horario: await ctx.http.get('/api/mi-horario/asistencia-de-hoy', { cookie: cookies.entrenador }),
      };
      for (const [nombre, r] of Object.entries(respuestas)) expect(r.status, `${nombre}: ${r.texto}`).toBe(200);
      return Object.fromEntries(Object.entries(respuestas).map(([nombre, r]) => [nombre, sinHoy(r.body)]));
    };
    const bloqueada = await vistas();

    exigirReactivada(await reactivar(ctx, cookies.secretaria, ana.alumnoId), true);

    expect(await vistas()).toEqual(bloqueada);
    await exigirAbierta(ctx, cookieDeAlumno(ctx, ana));
  });

  it('el bloqueo no cambia nada guardado: ni su nivel, ni su QR, ni las fotos, ni las matrículas y sus lugares', async () => {
    ir(ctx, esc, DIA_15, '23:59:59.999');
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    ir(ctx, esc, DIA_16, '00:00:00.000');
    const cookie = cookieDeAlumno(ctx, ana);
    await exigirBloqueada(ctx, cookie);
    for (const ruta of ['/api/mi-carnet', '/api/mi-panel/asistencias', '/api/mi-cuenta', '/api/sesion']) {
      await ctx.http.get(ruta, { cookie });
    }

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });
});
