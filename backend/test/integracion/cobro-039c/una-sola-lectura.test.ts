// spec: 039-cobro (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sembrarPagoPendiente } from '../../utilidades/cobros';
import { retenerHoras } from '../../utilidades/cupos-por-hora';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { rutaAprobacion, rutaRechazo } from '../../utilidades/escenario-pagos-007b';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { abrirRetenedor } from '../../utilidades/planes-clases';
import {
  alumnoCon,
  cuerpoDeEnvio,
  DIC,
  enviar,
  type Escenario039c,
  FEB,
  fijarCupo,
  horasSinCupo,
  irA,
  llenar,
  ocupacionDe,
  prepararEscenario039c,
  racha,
  renovar,
  sembrar,
} from './escenario';

// Spec 039, criterio 35 (crítico; 038, criterio 30 b): quien pasa de reserva a ocupación (o al revés) mientras otro pide la hora nunca queda fuera de las dos, en ningún mes de la racha. «Ahora» es el
// 28/12/2026; la racha que se pide es de enero a marzo y el mes que cambia es febrero, el del medio.

const RACHA = racha('2027-01', 3);
/** La respuesta a una racha de enero a marzo si el lugar de febrero sigue contado. */
const SIN_FEBRERO = [{ diaSemana: 1, horaInicio: '07:00', meses: ['2027-02'] }];

describe('039c, una sola lectura para todos los meses', () => {
  let ctx: AppCarnet;
  let esc: Escenario039c;
  let cookies: Awaited<ReturnType<typeof irA>>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario039c(ctx);
    // El 28/12: los pagos sembrados en verificación son de ese día.
    cookies = await irA(ctx, esc, '2026-12-28');
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;

  async function pedirEneroAMarzo(): Promise<() => Promise<RespuestaApi>> {
    const cuerpo = await cuerpoDeEnvio(ctx, esc, { mes: '2027-01', meses: 3 });
    return () => enviar(ctx, cuerpo, cookies.secretaria);
  }

  /**
   * Con `tabla` tomada en exclusiva, envía la petición, espera a que quede detenida (o responda), lanza la transición y suelta la tabla en cuanto la transición responde o queda detenida también. No
   * depende de qué lea la vía ni en qué orden: la tabla se suelta siempre.
   */
  async function conBarrera(tabla: string, pedir: () => Promise<RespuestaApi>, cambiar: () => Promise<RespuestaApi>) {
    const retenedor = await abrirRetenedor(A());
    const observar = <T>(promesa: Promise<T>) => {
      const estado = { terminada: false, promesa };
      void promesa.then(
        () => (estado.terminada = true),
        () => (estado.terminada = true),
      );
      return estado;
    };
    const esperar = async (condicion: () => Promise<boolean>) => {
      for (let i = 0; i < 500 && !(await condicion()); i += 1) await new Promise((r) => setTimeout(r, 20));
    };
    try {
      await retenedor.consultar(`LOCK TABLE ${tabla} IN ACCESS EXCLUSIVE MODE`);
      const peticion = observar(pedir());
      await esperar(async () => peticion.terminada || (await retenedor.sesionesEsperando()) >= 1);
      const cambio = observar(cambiar());
      await esperar(async () => cambio.terminada || (await retenedor.sesionesEsperando()) >= 2);
      await retenedor.liberar('COMMIT');
      return { respuesta: await peticion.promesa, cambio: await cambio.promesa };
    } finally {
      await retenedor.liberar('ROLLBACK');
    }
  }

  /**
   * T tiene diciembre pagado el lunes 07:00 y febrero en verificación en la misma hora (ocupa); F, otra persona, ocupa febrero. Cupo 2: antes y después del rechazo, febrero está lleno (antes por
   * matrícula, después como reserva de T) y enero y marzo tienen un lugar.
   */
  async function titularConFebreroEnVerificacion() {
    await fijarCupo(A(), '07:00', 2);
    const t = await alumnoCon(esc, { pagados: ['2026-12'] });
    const c = await sembrar(esc, { desde: FEB, meses: 1, conSolicitud: false, alumnoId: t.alumnoId });
    const { pagoId } = await sembrarPagoPendiente(c);
    await llenar(esc, FEB, 1);
    return {
      t,
      rechazar: () =>
        ctx.http.enviar('POST', rutaRechazo(pagoId), { cookie: cookies.admin, cuerpo: { motivo: 'No se lee' } }),
    };
  }

  describe('el pago de febrero de un titular se rechaza (ocupación a reserva) mientras otra persona pide enero a marzo', () => {
    it('sin cruzarse (ya rechazado): 409 SIN_CUPO solo por febrero', async () => {
      const { rechazar } = await titularConFebreroEnVerificacion();
      const pedir = await pedirEneroAMarzo();

      const rechazo = await rechazar();
      const respuesta = await pedir();

      expect(rechazo.status, rechazo.texto).toBe(200);
      expect(horasSinCupo(respuesta)).toEqual(SIN_FEBRERO);
    });

    it.each(['recuperaciones_agendadas', 'asistencias', 'recuperaciones_cierre'])(
      'con el rechazo en medio de su lectura (detenida en %s): 409 SIN_CUPO y nada escrito',
      async (tabla) => {
        const { rechazar } = await titularConFebreroEnVerificacion();
        const pedir = await pedirEneroAMarzo();

        const { respuesta, cambio } = await conBarrera(tabla, pedir, rechazar);

        expect(cambio.status, cambio.texto).toBe(200);
        expect(horasSinCupo(respuesta)).toEqual(SIN_FEBRERO);
        expect((await ocupacionDe(esc, RACHA, ctx.reloj.ahora()))[1]).toBe(1);
      },
    );
  });

  describe('un titular renueva la racha (reserva a ocupación) mientras otra persona pide enero a marzo', () => {
    it.each(['recuperaciones_agendadas', 'asistencias', 'recuperaciones_cierre'])(
      'con la renovación en medio de su lectura (detenida en %s): 409 SIN_CUPO en los tres meses',
      async (tabla) => {
        await fijarCupo(A(), '07:00', 1);
        const t = await alumnoCon(esc, { pagados: ['2026-12'] });
        const pedir = await pedirEneroAMarzo();
        const renueva = () => renovar(ctx, esc, cookies.secretaria, t.alumnoId, { mes: '2027-01', meses: 3 });

        const { respuesta, cambio } = await conBarrera(tabla, pedir, renueva);

        expect(cambio.status, cambio.texto).toBe(201);
        expect(horasSinCupo(respuesta)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: RACHA }]);
        expect(await ocupacionDe(esc, RACHA, ctx.reloj.ahora())).toEqual([1, 1, 1]);
      },
    );
  });

  describe('la aprobación de diciembre, que crea reservas en todos los meses, contra una inscripción lejana', () => {
    async function xEnVerificacion() {
      await fijarCupo(A(), '07:00', 1);
      const x = await alumnoCon(esc, { pagados: ['2026-11'] });
      const c = await sembrar(esc, { desde: DIC, meses: 1, conSolicitud: false, alumnoId: x.alumnoId });
      const { pagoId } = await sembrarPagoPendiente(c);
      // Un Yape entra a la caja abierta de quien lo verifica (D-39): la de la secretaria.
      return () => ctx.http.enviar('POST', rutaAprobacion(pagoId), { cookie: cookies.secretaria, cuerpo: {} });
    }

    it.each(['primero la aprobación', 'primero la inscripción'])('%s: nunca se pasa del cupo', async (orden) => {
      const aprobar = await xEnVerificacion();
      const inscribir = await pedirEneroAMarzo();
      const primeroAprueba = orden === 'primero la aprobación';

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00'], A()),
        enviar: primeroAprueba ? [aprobar, inscribir] : [inscribir, aprobar],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, resultados.map((r) => r.texto.slice(0, 200)).join(' / ')).toBe(true);
      const aprobacion = resultados[primeroAprueba ? 0 : 1] as RespuestaApi;
      const inscripcion = resultados[primeroAprueba ? 1 : 0] as RespuestaApi;
      expect(aprobacion.status, aprobacion.texto).toBe(200);
      if (primeroAprueba) {
        expect(horasSinCupo(inscripcion)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: RACHA }]);
      } else {
        expect(inscripcion.status, inscripcion.texto).toBe(201);
      }
      const ocupados = await ocupacionDe(esc, ['2026-12', ...RACHA], ctx.reloj.ahora());
      expect(
        ocupados.every((n) => n <= 1),
        String(ocupados),
      ).toBe(true);
    });
  });

  describe('liberar meses contra una inscripción', () => {
    it.each(['primero la liberación', 'primero la inscripción'])('%s: gana el orden y nunca se pasa', async (orden) => {
      await fijarCupo(A(), '07:00', 1);
      const t = await alumnoCon(esc, { pagados: RACHA });
      const liberar = () =>
        ctx.http.post(
          `/api/alumnos/${t.alumnoId}/meses-pagados/liberacion`,
          { desde: '2027-01', motivo: 'Se retira de la academia' },
          { cookie: cookies.admin },
        );
      const inscribir = await pedirEneroAMarzo();
      const primeroLibera = orden === 'primero la liberación';

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerHoras(['07:00'], A()),
        enviar: primeroLibera ? [liberar, inscribir] : [inscribir, liberar],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, resultados.map((r) => r.texto.slice(0, 200)).join(' / ')).toBe(true);
      const liberacion = resultados[primeroLibera ? 0 : 1] as RespuestaApi;
      const inscripcion = resultados[primeroLibera ? 1 : 0] as RespuestaApi;
      expect(liberacion.status, liberacion.texto).toBe(200);
      if (primeroLibera) expect(inscripcion.status, inscripcion.texto).toBe(201);
      else expect(horasSinCupo(inscripcion)).toEqual([{ diaSemana: 1, horaInicio: '07:00', meses: RACHA }]);
      expect((await ocupacionDe(esc, RACHA, ctx.reloj.ahora())).every((n) => n <= 1)).toBe(true);
    });
  });

  it('el mes de cada bloqueo es la hora: retener las 07:00 detiene a quien pide cualquier mes', async () => {
    const cuerpo = await cuerpoDeEnvio(ctx, esc, { mes: '2027-09', meses: 2 });

    const { resultados, todasEsperaron } = await conRetencion({
      academiaId: A(),
      retener: retenerHoras(['07:00'], A()),
      enviar: [() => enviar(ctx, cuerpo, cookies.secretaria)],
      liberar: 'COMMIT',
    });

    expect(todasEsperaron, resultados[0]?.texto).toBe(true);
    expect(resultados[0]?.status, resultados[0]?.texto).toBe(201);
  });
});
