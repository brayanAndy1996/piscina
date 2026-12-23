// spec: 042-edicion-datos-alumno (pruebas protegidas)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AlumnoDeAsistencia,
  type EscenarioDeAsistencia,
  marcarManual,
  marcarPorQr,
  ponerPagoEnVerificacion,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ampliarEscenarioDeHorario, cambiarHorario, type EscenarioDeHorario } from '../../utilidades/escenario-horario';
import { cuerpoCobro, rutaCobro, sembrarCobrable } from '../../utilidades/escenario-pagos';
import { rutaAprobacion, rutaRechazo } from '../../utilidades/escenario-pagos-007b';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  registrarRenovacion,
  retenerAlumno,
} from '../../utilidades/escenario-renovacion';
import { enLima } from '../../utilidades/caja';
import {
  detalles,
  exigirDnisCoherentes,
  cambiarDni,
  prepararCambioDeDni,
  type Resp,
  resumen,
  retenerDni,
} from '../../utilidades/datos-alumno-042-dni';
import { conRetencion, leerAlumnos, type RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeUsuario, dniInventado, leerUsuarios } from '../../utilidades/usuarios';

// Criterio 19: aprobar o rechazar un pago, renovar, cambiar el horario o marcar asistencia de X mientras se cambia su DNI termina bien en
// los dos órdenes, y confirmar el pago de un CLIENTE crea su cuenta con su DNI. Criterio 12: el carnet impreso sigue marcando asistencia.

let ctx: AppCarnet;

beforeAll(async () => {
  ctx = await crearAppCarnet();
});
afterAll(async () => {
  await ctx?.cerrarTodo();
});

const resp = (r: RespuestaApi): Resp => ({ status: r.status, body: r.body ?? {}, texto: r.texto });
const secretaria2 = (esc: EscenarioDeAsistencia, ahora?: Date) =>
  ahora ? cookieDeUsuario(esc.e.secretariaA2, ahora) : esc.cookies.secretaria2;

const ORDENES = [
  ['el cambio de DNI llega primero', true],
  ['la operación llega primero', false],
] as const;

/**
 * Retiene la fila del alumno (que las dos necesitan), envía las dos operaciones en el orden pedido y suelta. Las dos terminan bien: el
 * cambio en 200 y la operación con `esperado`; el alumno y su cuenta quedan con N.
 */
async function cruzarConElCambio(
  esc: EscenarioDeAsistencia,
  alumno: AlumnoDeAsistencia,
  cambioPrimero: boolean,
  operacion: () => Promise<RespuestaApi>,
  esperado: number,
  ahora?: Date,
): Promise<void> {
  const n = dniInventado();
  const cambio = await prepararCambioDeDni(ctx.app, alumno.alumnoId, secretaria2(esc, ahora), n);
  const otra = async () => resp(await operacion());

  const { resultados, todasEsperaron } = await conRetencion<Resp>({
    academiaId: esc.e.A.id,
    retener: retenerAlumno(esc.e.A.id, alumno.alumnoId),
    enviar: cambioPrimero ? [cambio, otra] : [otra, cambio],
    enOrden: true,
    liberar: 'COMMIT',
  });

  expect(todasEsperaron, 'las dos operaciones debían cruzarse').toBe(true);
  const [delCambio, deLaOperacion] = cambioPrimero
    ? [resultados[0]!, resultados[1]!]
    : [resultados[1]!, resultados[0]!];
  expect(delCambio.status, `cambio: ${delCambio.texto}`).toBe(200);
  expect(deLaOperacion.status, `operación: ${deLaOperacion.texto}`).toBe(esperado);
  expect((await leerAlumnos(esc.e.A.id)).find((a) => a.id === alumno.alumnoId)?.dni).toBe(n);
  await exigirDnisCoherentes(esc.e.A.id);
}

describe('criterio 19: pagos en marcha mientras cambia el DNI', () => {
  it.each(ORDENES)('criterio 19: aprobar su pago por Yape, %s', async (_orden, cambioPrimero) => {
    const esc = await prepararEscenarioDeAsistencia(ctx);
    const x = await crearAlumnoDeNoviembre(ctx, esc);
    const { pagoId } = await ponerPagoEnVerificacion(esc, x);

    await cruzarConElCambio(
      esc,
      x,
      cambioPrimero,
      () => ctx.http.post(rutaAprobacion(pagoId), {}, { cookie: esc.cookies.secretaria }),
      200,
    );
  });

  it.each(ORDENES)('criterio 19: rechazar su pago por Yape, %s', async (_orden, cambioPrimero) => {
    const esc = await prepararEscenarioDeAsistencia(ctx);
    const x = await crearAlumnoDeNoviembre(ctx, esc);
    const { pagoId } = await ponerPagoEnVerificacion(esc, x);

    await cruzarConElCambio(
      esc,
      x,
      cambioPrimero,
      () => ctx.http.post(rutaRechazo(pagoId), { motivo: 'La imagen no se lee' }, { cookie: esc.cookies.secretaria }),
      200,
    );
  });

  it.each(ORDENES)('criterio 19: renovar en efectivo, %s', async (_orden, cambioPrimero) => {
    const esc = await prepararEscenarioDeAsistencia(ctx);
    const x = await crearAlumnoDeNoviembre(ctx, esc);
    ctx.reloj.fijar(INSTANTES.jueves26);
    await abrirCajaPara(esc, INSTANTES.jueves26);
    const cookie = cookieDeUsuario(esc.e.secretariaA, INSTANTES.jueves26);

    await cruzarConElCambio(
      esc,
      x,
      cambioPrimero,
      async () => (await registrarRenovacion(ctx, esc, 'EFECTIVO', cookie, x.alumnoId)).respuesta,
      201,
      INSTANTES.jueves26,
    );
  });

  it.each(ORDENES)('criterio 19: cambiar su horario, %s', async (_orden, cambioPrimero) => {
    const esc: EscenarioDeHorario = await ampliarEscenarioDeHorario(ctx, await prepararEscenarioDeAsistencia(ctx));
    const x = await crearAlumnoDeNoviembre(ctx, esc);
    const clases = [esc.e.lunes17.id, esc.e.miercoles.id, esc.e.viernes.id];

    await cruzarConElCambio(
      esc,
      x,
      cambioPrimero,
      () => cambiarHorario(ctx, esc.cookies.secretaria, x.matriculaId, clases),
      200,
    );
  });

  describe.each(['QR', 'a mano'] as const)('criterio 19: marcar su asistencia %s', (via) => {
    it.each(ORDENES)('criterio 19: %s', async (_orden, cambioPrimero) => {
      const esc = await prepararEscenarioDeAsistencia(ctx);
      const x = await crearAlumnoDeNoviembre(ctx, esc);
      ctx.reloj.fijar(enLima('2026-11-11', '18:05'));

      await cruzarConElCambio(
        esc,
        x,
        cambioPrimero,
        () =>
          via === 'QR'
            ? marcarPorQr(ctx, esc.cookies.secretaria, x.contenido)
            : marcarManual(ctx, esc.cookies.secretaria, x.alumnoId),
        201,
      );
    });
  });
});

describe('criterio 19: el pago de un CLIENTE', () => {
  it('criterio 19: confirmar su pago crea la cuenta con el DNI del alumno, también después de editar a otro', async () => {
    const esc = await prepararEscenarioDeAsistencia(ctx);
    const x = await crearAlumnoDeNoviembre(ctx, esc);
    await cambiarDni(ctx.app, x.alumnoId, esc.cookies.secretaria2, dniInventado());
    const cliente = await sembrarCobrable(esc.e);

    const cobro = await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('42.00'), {
      cookie: esc.cookies.secretaria,
    });

    expect(cobro.status, cobro.texto).toBe(201);
    expect((await leerUsuarios(esc.e.A.id)).filter((u) => u.dni === cliente.dni)).toHaveLength(1);
    await exigirDnisCoherentes(esc.e.A.id);
  });

  it.each(ORDENES)(
    'criterio 19: X pasa al DNI de un CLIENTE mientras se confirma su pago, %s: se crea la cuenta y X recibe DNI_EN_USO',
    async (_orden, cambioPrimero) => {
      const esc = await prepararEscenarioDeAsistencia(ctx);
      const x = await crearAlumnoDeNoviembre(ctx, esc);
      const cliente = await sembrarCobrable(esc.e);
      const cambio = await prepararCambioDeDni(ctx.app, x.alumnoId, esc.cookies.secretaria2, cliente.dni);
      const cobro = async () =>
        resp(
          await ctx.http.post(rutaCobro(cliente.solicitudId), cuerpoCobro('42.00'), { cookie: esc.cookies.secretaria }),
        );

      const { resultados, todasEsperaron } = await conRetencion<Resp>({
        academiaId: esc.e.A.id,
        retener: retenerDni(esc.e.A.id, cliente.dni),
        enviar: cambioPrimero ? [cambio, cobro] : [cobro, cambio],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron).toBe(true);
      const [delCambio, delCobro] = cambioPrimero ? [resultados[0]!, resultados[1]!] : [resultados[1]!, resultados[0]!];
      expect(delCobro.status, delCobro.texto).toBe(201);
      expect(resumen(delCambio), delCambio.texto).toEqual([409, 'DNI_EN_USO']);
      expect(detalles(delCambio)).toEqual({ en: cambioPrimero ? 'INSCRIPCION' : 'ALUMNO' });
      expect((await leerUsuarios(esc.e.A.id)).filter((u) => u.dni === cliente.dni)).toHaveLength(1);
      await exigirDnisCoherentes(esc.e.A.id);
    },
  );
});

describe('criterio 12: el carnet impreso', () => {
  it('criterio 12: después de cambiar el DNI, el mismo QR sigue marcando asistencia', async () => {
    const esc = await prepararEscenarioDeAsistencia(ctx);
    const x = await crearAlumnoDeNoviembre(ctx, esc);
    await cambiarDni(ctx.app, x.alumnoId, esc.cookies.secretaria2, dniInventado());
    ctx.reloj.fijar(enLima('2026-11-11', '18:05'));

    const marcado = await marcarPorQr(ctx, esc.cookies.secretaria, x.contenido);

    expect(marcado.status, marcado.texto).toBe(201);
  });
});
