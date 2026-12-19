// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): en las pruebas donde cobra el administrador (por omisión de `cobrar`), la caja abierta es la del administrador (cada persona cobra con la suya). Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  type EscenarioPagos,
  exigirRutasDePagos,
  rutaCancelar,
  rutaCobro,
  sembrarCobrable,
  solicitudPanelDe,
} from '../../utilidades/escenario-pagos';
import {
  datosDeComprobante,
  instantaneaConArchivos,
  rutaAprobacion,
  subirComprobante,
} from '../../utilidades/escenario-pagos-007b';
import { exigirRutaDe023a, registrar, sinErroresDelServidor } from '../../utilidades/escenario-recepcion-023';
import {
  conRetencion,
  leerMatriculas,
  leerSolicitudes,
  type RespuestaApi,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
} from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';
import type { Retenedor } from '../../utilidades/planes-clases';

// Criterio 14 (crítico, idempotencia de CLAUDE.md): la clave es única por academia entre todos los pagos. Con una clave ya usada: misma matrícula, método, monto, fecha y número normalizado -> 200 con el `{ pago, solicitud }`
// actuales, sin escribir ni auditar y sin conservar archivo nuevo; si no, 409 `CLAVE_YA_USADA`. Dos envíos simultáneos con la misma clave dejan un pago, un archivo referenciado y una auditoría: uno 201 y el otro 200.
// Criterio 15 (crítico, RN-28): la transacción bloquea en el orden de la regla y ninguna carrera responde 500 ni `40P01`: recepción y el enlace público a la vez (a lo sumo un pago pendiente; el otro 409 `PAGO_EN_VERIFICACION` y su
// archivo se borra); recepción y el cobro en efectivo (uno gana; el otro `PAGO_EN_VERIFICACION` o `SOLICITUD_YA_PAGADA`); recepción y la cancelación (el registro `SOLICITUD_NO_COBRABLE` o la cancelación `SOLICITUD_CON_PAGO_PENDIENTE`).
// (El ajuste de monto y el código ya los cubre `estado-monto-023a.test.ts`; la reserva que vence, también.)
// Lecturas elegidas: (1) «mismos datos» se compara con el número normalizado, no con el escrito; (2) en el doble clic determinista el segundo envío espera la matrícula retenida y, al liberar, el primero gana por orden de llegada
// a la cola del bloqueo (`enOrden`).

describe('la idempotencia y las carreras del registro del comprobante de una solicitud (criterios 14 y 15)', () => {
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
    exigirRutaDe023a(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => e.A.id;
  const snapshot = () => instantaneaConArchivos(ctx, e);
  const registro = (
    c: Pick<SolicitudSembrada, 'solicitudId'>,
    sobre: Record<string, unknown> = {},
    cookie: string = cookies.secretaria,
  ) => registrar(ctx, cookie, c.solicitudId, sobre);
  const enlace = (c: Pick<SolicitudSembrada, 'token'>, sobre: Record<string, unknown> = {}) =>
    subirComprobante(ctx, 'academia-a', { token: c.token, datos: datosDeComprobante(sobre), plazoMs: 25_000 });
  const cobrar = (c: Pick<SolicitudSembrada, 'solicitudId'>, cookie: string = cookies.admin) =>
    ctx.http.post(rutaCobro(c.solicitudId), cuerpoCobro('42.00'), { cookie });
  const cancelar = (c: Pick<SolicitudSembrada, 'solicitudId'>) =>
    ctx.http.post(
      rutaCancelar(c.solicitudId),
      { motivo: 'Pidió que la cancelen por teléfono' },
      { cookie: cookies.admin },
    );
  const estados = (respuestas: readonly RespuestaApi[]) => respuestas.map((r) => r.status).sort();

  /** Retiene la fila de la matrícula: las peticiones llegan hasta ahí (después del actor, del DNI, del alumno y de la solicitud) y esperan. */
  function retenerMatricula(matriculaId: string) {
    return async (retenedor: Retenedor): Promise<void> => {
      await retenedor.consultar('SELECT id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
        A(),
        matriculaId,
      ]);
    };
  }

  describe('criterio 14: el reintento con la misma clave', () => {
    it('criterio 14: la misma clave y los mismos datos responden 200 con el mismo { pago, solicitud }, sin otro pago, otra auditoría ni otro archivo', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante({ numeroOperacion: '00012 345' });
      const primero = await registro(cliente, datos);
      expect(primero.status, primero.texto).toBe(201);
      const antes = await snapshot();

      const repetido = await registro(cliente, datos);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(repetido.cacheControl).toBe('no-store');
      expect(repetido.body).toEqual(primero.body);
      expect(await snapshot(), 'el reintento no escribe, no audita y no deja otro archivo').toBe(antes);
      expect(await leerPagos(A())).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO')).toHaveLength(1);
    });

    it('criterio 14: el reintento llega con la clave en mayúsculas y sigue siendo el mismo (200)', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();
      expect((await registro(cliente, datos)).status).toBe(201);

      const repetido = await registro(cliente, {
        ...datos,
        claveIdempotencia: String(datos['claveIdempotencia']).toUpperCase(),
      });

      expect(repetido.status, repetido.texto).toBe(200);
      expect(await leerPagos(A())).toHaveLength(1);
    });

    it('criterio 14: otra persona de recepción con la misma clave y los mismos datos también recibe 200 (no cambia el registrado_por)', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();
      expect((await registro(cliente, datos, cookies.secretaria)).status).toBe(201);
      const antes = await snapshot();

      const repetido = await registro(cliente, datos, cookies.admin);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(await snapshot()).toBe(antes);
      expect((await leerPagos(A()))[0]?.registrado_por).toBe(e.secretariaA.id);
    });

    it('criterio 14: el número escrito distinto pero con el mismo normalizado (mismos datos) responde 200 sin escribir', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante({ numeroOperacion: '00012 345' });
      expect((await registro(cliente, datos)).status).toBe(201);
      const antes = await snapshot();

      const repetido = await registro(cliente, { ...datos, numeroOperacion: '12345' });

      expect(repetido.status, repetido.texto).toBe(200);
      expect(await snapshot()).toBe(antes);
    });

    it('criterio 14: el monto escrito como 42 o 42.0 es el mismo monto (200)', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();
      expect((await registro(cliente, datos)).status).toBe(201);

      const repetido = await registro(cliente, { ...datos, monto: '42' });

      expect(repetido.status, repetido.texto).toBe(200);
      expect(await leerPagos(A())).toHaveLength(1);
    });

    it('criterio 14: la clave se mira antes que el estado: tras aprobar el pago, repetir el registro responde 200 con el estado actual (CONFIRMADO), no 409', async () => {
      await abrirCajaDeHoy(e);
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();
      expect((await registro(cliente, datos)).status).toBe(201);
      const pago = (await leerPagos(A()))[0];
      const aprobacion = await ctx.http.post(rutaAprobacion(pago?.id ?? ''), {}, { cookie: cookies.secretaria });
      expect(aprobacion.status, aprobacion.texto).toBe(200);
      const antes = await snapshot();

      const repetido = await registro(cliente, datos);

      expect(repetido.status, repetido.texto).toBe(200);
      expect(repetido.body?.['pago']).toMatchObject({ id: pago?.id, estado: 'CONFIRMADO', numeroTicket: 1 });
      expect(solicitudPanelDe(repetido).estado).toBe('CONFIRMADA');
      expect(await snapshot()).toBe(antes);
    });

    it('criterio 14: la misma clave con otra solicitud responde 409 CLAVE_YA_USADA y no escribe', async () => {
      const uno = await sembrarCobrable(e);
      const otro = await sembrarCobrable(e);
      const datos = datosDeComprobante();
      expect((await registro(uno, datos)).status).toBe(201);
      const antes = await snapshot();

      const respuesta = await registro(otro, { ...datos, numeroOperacion: '55555555' });

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await snapshot()).toBe(antes);
    });

    it.each([
      ['otro número de operación', { numeroOperacion: '55555555' }],
      ['otra fecha de operación', { fechaOperacion: '2026-11-10' }],
      ['otro método', { metodo: 'TRANSFERENCIA' }],
    ])(
      'criterio 14: la misma clave y la misma solicitud con %s responde 409 CLAVE_YA_USADA y no escribe',
      async (_nombre, cambio) => {
        const cliente = await sembrarCobrable(e);
        const datos = datosDeComprobante({ numeroOperacion: '12345678' });
        expect((await registro(cliente, datos)).status).toBe(201);
        const antes = await snapshot();

        const respuesta = await registro(cliente, { ...datos, ...cambio });

        expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
        expect(await snapshot()).toBe(antes);
      },
    );

    it('criterio 14: la clave de un cobro en efectivo de otra solicitud tampoco se puede usar en un comprobante (409 CLAVE_YA_USADA)', async () => {
      await abrirCajaDeHoy(e);
      const cobrada = await sembrarCobrable(e);
      const clave = randomUUID();
      const cobro = await ctx.http.post(
        rutaCobro(cobrada.solicitudId),
        cuerpoCobro('42.00', { claveIdempotencia: clave }),
        { cookie: cookies.secretaria },
      );
      expect(cobro.status, cobro.texto).toBe(201);
      const otra = await sembrarCobrable(e);
      const antes = await snapshot();

      const respuesta = await registro(otra, { claveIdempotencia: clave });

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await snapshot()).toBe(antes);
    });

    it('criterio 14: la clave de un comprobante del enlace público de otra solicitud tampoco se puede usar en recepción (409 CLAVE_YA_USADA)', async () => {
      const uno = await sembrarCobrable(e);
      const otro = await sembrarCobrable(e);
      const clave = randomUUID();
      expect((await enlace(uno, { claveIdempotencia: clave })).status).toBe(201);

      const respuesta = await registro(otro, { claveIdempotencia: clave });

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
    });
  });

  describe('criterio 14: el doble clic', () => {
    it('criterio 14: dos envíos simultáneos con la misma clave dejan un pago, un archivo referenciado y una auditoría: uno 201 y el otro 200, sin 500', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();

      const respuestas = await Promise.all([registro(cliente, datos), registro(cliente, datos)]);

      sinErroresDelServidor(respuestas);
      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 201]);
      const pagos = await leerPagos(A());
      expect(pagos).toHaveLength(1);
      expect(archivosBajo(ctx.raiz), 'el archivo del que no creó el pago se borra').toEqual([
        pagos[0]?.comprobante_clave,
      ]);
      expect(await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO')).toHaveLength(1);
      const [uno, otro] = respuestas;
      expect(uno?.body?.['pago'], 'los dos reciben el mismo pago').toEqual(otro?.body?.['pago']);
    });

    it('criterio 14: cinco envíos simultáneos con la misma clave dejan un solo pago y un solo archivo (uno 201, cuatro 200)', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();

      const respuestas = await Promise.all([1, 2, 3, 4, 5].map(() => registro(cliente, datos)));

      sinErroresDelServidor(respuestas);
      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([200, 200, 200, 200, 201]);
      expect(await leerPagos(A())).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO')).toHaveLength(1);
    });

    it('criterio 14: el doble clic determinista (la matrícula retenida, el primero gana por orden de llegada): 201 y 200 en ese orden, un pago y un archivo', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: retenerMatricula(cliente.matriculaId),
        enviar: [() => registro(cliente, datos), () => registro(cliente, datos)],
        liberar: 'COMMIT',
        enOrden: true,
      });

      expect(todasEsperaron, 'los dos envíos debían esperar la matrícula').toBe(true);
      sinErroresDelServidor(resultados);
      expect(
        resultados.map((r) => r.status),
        resultados.map((r) => r.texto).join(' | '),
      ).toEqual([201, 200]);
      expect(await leerPagos(A())).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toEqual([(await leerPagos(A()))[0]?.comprobante_clave]);
    });

    it('criterio 14: dos envíos simultáneos con claves distintas para la misma solicitud dejan un pago: el otro responde 409 PAGO_EN_VERIFICACION y su archivo se borra', async () => {
      const cliente = await sembrarCobrable(e);

      const respuestas = await Promise.all([
        registro(cliente, { numeroOperacion: '8001' }),
        registro(cliente, { numeroOperacion: '8002' }),
      ]);

      sinErroresDelServidor(respuestas);
      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([201, 409]);
      const perdedor = respuestas.find((r) => r.status === 409);
      expect(codigoDeRespuesta(perdedor as RespuestaApi)).toBe('PAGO_EN_VERIFICACION');
      const pagos = await leerPagos(A());
      expect(pagos).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toEqual([pagos[0]?.comprobante_clave]);
    });
  });

  describe('criterio 15: carreras con la misma solicitud', () => {
    it('criterio 15: recepción y el enlace público a la vez (claves distintas): queda un pago pendiente, el otro responde 409 PAGO_EN_VERIFICACION y su archivo se borra', async () => {
      const cliente = await sembrarCobrable(e);

      const respuestas = await Promise.all([
        registro(cliente, { numeroOperacion: '9001' }),
        enlace(cliente, { numeroOperacion: '9002' }),
      ]);

      sinErroresDelServidor(respuestas);
      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([201, 409]);
      const perdedor = respuestas.find((r) => r.status === 409) as RespuestaApi;
      expect(codigoDeRespuesta(perdedor)).toBe('PAGO_EN_VERIFICACION');
      const pagos = await leerPagos(A());
      expect(pagos).toHaveLength(1);
      expect(pagos[0]?.estado).toBe('PENDIENTE_VERIFICACION');
      expect(archivosBajo(ctx.raiz)).toEqual([pagos[0]?.comprobante_clave]);
      expect(await leerAuditoriaDeAcademia(A(), 'PAGO_COMPROBANTE_REGISTRADO')).toHaveLength(1);
    });

    it.each([
      ['recepción llega primero', true],
      ['el enlace público llega primero', false],
    ])(
      'criterio 15: con la matrícula retenida, %s: gana el primero (201) y el segundo recibe 409 PAGO_EN_VERIFICACION, sin archivo sobrante',
      async (_nombre, recepcionPrimero) => {
        const cliente = await sembrarCobrable(e);
        const porRecepcion = () => registro(cliente, { numeroOperacion: '9101' });
        const porEnlace = () => enlace(cliente, { numeroOperacion: '9102' });

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerMatricula(cliente.matriculaId),
          enviar: recepcionPrimero ? [porRecepcion, porEnlace] : [porEnlace, porRecepcion],
          liberar: 'COMMIT',
          enOrden: true,
        });

        expect(todasEsperaron, 'los dos envíos debían esperar la matrícula').toBe(true);
        sinErroresDelServidor(resultados);
        expect(
          resultados.map((r) => r.status),
          resultados.map((r) => r.texto).join(' | '),
        ).toEqual([201, 409]);
        expect(codigoDeRespuesta(resultados[1] as RespuestaApi)).toBe('PAGO_EN_VERIFICACION');
        const pagos = await leerPagos(A());
        expect(pagos).toHaveLength(1);
        expect(archivosBajo(ctx.raiz)).toEqual([pagos[0]?.comprobante_clave]);
      },
    );

    it('criterio 15: recepción y el cobro en efectivo a la vez: uno gana y el otro responde 409 PAGO_EN_VERIFICACION o SOLICITUD_YA_PAGADA, sin 500', async () => {
      await abrirCajaDeHoy(e, {}, e.adminA);
      const cliente = await sembrarCobrable(e);

      const respuestas = await Promise.all([registro(cliente, { numeroOperacion: '9201' }), cobrar(cliente)]);

      sinErroresDelServidor(respuestas);
      const [porRegistro, porCobro] = respuestas;
      if (porRegistro.status === 201) {
        expect(porCobro.status, porCobro.texto).toBe(409);
        expect(codigoDeRespuesta(porCobro)).toBe('PAGO_EN_VERIFICACION');
        expect((await leerPagos(A())).map((p) => p.estado)).toEqual(['PENDIENTE_VERIFICACION']);
        expect(archivosBajo(ctx.raiz)).toHaveLength(1);
      } else {
        expect(porCobro.status, porCobro.texto).toBe(201);
        expect([porRegistro.status, codigoDeRespuesta(porRegistro)], porRegistro.texto).toEqual([
          409,
          'SOLICITUD_YA_PAGADA',
        ]);
        expect((await leerPagos(A())).map((p) => p.estado)).toEqual(['CONFIRMADO']);
        expect(archivosBajo(ctx.raiz), 'el archivo del registro perdedor se borra').toEqual([]);
      }
      expect(await leerPagos(A())).toHaveLength(1);
    });

    it.each([
      ['el cobro en efectivo llega primero', false, 409, 'SOLICITUD_YA_PAGADA'],
      ['el registro llega primero', true, 409, 'PAGO_EN_VERIFICACION'],
    ] as const)(
      'criterio 15: con la matrícula retenida, %s: el primero gana y el segundo recibe 409 %s',
      async (_nombre, registroPrimero, _status, codigoDelPerdedor) => {
        await abrirCajaDeHoy(e, {}, e.adminA);
        const cliente = await sembrarCobrable(e);
        const porRegistro = () => registro(cliente, { numeroOperacion: '9301' });
        const porCobro = () => cobrar(cliente);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerMatricula(cliente.matriculaId),
          enviar: registroPrimero ? [porRegistro, porCobro] : [porCobro, porRegistro],
          liberar: 'COMMIT',
          enOrden: true,
        });

        expect(todasEsperaron, 'las dos peticiones debían esperar la matrícula').toBe(true);
        sinErroresDelServidor(resultados);
        expect(resultados[0]?.status, resultados[0]?.texto).toBe(201);
        expect([resultados[1]?.status, codigoDeRespuesta(resultados[1] as RespuestaApi)], resultados[1]?.texto).toEqual(
          [409, codigoDelPerdedor],
        );
        expect(await leerPagos(A())).toHaveLength(1);
        expect(archivosBajo(ctx.raiz)).toHaveLength(registroPrimero ? 1 : 0);
      },
    );

    it('criterio 15: recepción y la cancelación a la vez: uno gana; el registro responde 409 SOLICITUD_NO_COBRABLE o la cancelación 409 SOLICITUD_CON_PAGO_PENDIENTE, sin 500', async () => {
      const cliente = await sembrarCobrable(e);

      const respuestas = await Promise.all([registro(cliente, { numeroOperacion: '9401' }), cancelar(cliente)]);

      sinErroresDelServidor(respuestas);
      const [porRegistro, porCancelacion] = respuestas;
      if (porRegistro.status === 201) {
        expect([porCancelacion.status, codigoDeRespuesta(porCancelacion)], porCancelacion.texto).toEqual([
          409,
          'SOLICITUD_CON_PAGO_PENDIENTE',
        ]);
        expect((await leerSolicitudes(A())).find((s) => s.id === cliente.solicitudId)?.estado).not.toBe('CANCELADA');
        expect(await leerPagos(A())).toHaveLength(1);
        expect(archivosBajo(ctx.raiz)).toHaveLength(1);
      } else {
        expect([porRegistro.status, codigoDeRespuesta(porRegistro)], porRegistro.texto).toEqual([
          409,
          'SOLICITUD_NO_COBRABLE',
        ]);
        expect(porCancelacion.status, porCancelacion.texto).toBe(200);
        expect(await leerPagos(A())).toEqual([]);
        expect(archivosBajo(ctx.raiz), 'el archivo del registro perdedor se borra').toEqual([]);
      }
    });

    it.each([
      ['la cancelación llega primero', false],
      ['el registro llega primero', true],
    ])(
      'criterio 15: con la matrícula retenida, %s: el primero gana y el segundo responde su 409',
      async (_nombre, registroPrimero) => {
        const cliente = await sembrarCobrable(e);
        const porRegistro = () => registro(cliente, { numeroOperacion: '9501' });
        const porCancelacion = () => cancelar(cliente);

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerMatricula(cliente.matriculaId),
          enviar: registroPrimero ? [porRegistro, porCancelacion] : [porCancelacion, porRegistro],
          liberar: 'COMMIT',
          enOrden: true,
        });

        expect(todasEsperaron, 'las dos peticiones debían esperar la matrícula').toBe(true);
        sinErroresDelServidor(resultados);
        const registroResp = resultados[registroPrimero ? 0 : 1] as RespuestaApi;
        const cancelacionResp = resultados[registroPrimero ? 1 : 0] as RespuestaApi;
        if (registroPrimero) {
          expect(registroResp.status, registroResp.texto).toBe(201);
          expect([cancelacionResp.status, codigoDeRespuesta(cancelacionResp)], cancelacionResp.texto).toEqual([
            409,
            'SOLICITUD_CON_PAGO_PENDIENTE',
          ]);
          expect(await leerPagos(A())).toHaveLength(1);
          expect(archivosBajo(ctx.raiz)).toHaveLength(1);
        } else {
          expect(cancelacionResp.status, cancelacionResp.texto).toBe(200);
          expect([registroResp.status, codigoDeRespuesta(registroResp)], registroResp.texto).toEqual([
            409,
            'SOLICITUD_NO_COBRABLE',
          ]);
          expect(await leerPagos(A())).toEqual([]);
          expect(archivosBajo(ctx.raiz)).toEqual([]);
          expect((await leerMatriculas(A())).find((m) => m.id === cliente.matriculaId)?.estado).toBe('CANCELADA');
        }
      },
    );

    it('criterio 15: cinco registros a la vez para solicitudes distintas con números distintos dejan cinco pagos y cinco archivos, sin 500 ni interbloqueos', async () => {
      const clientes = await Promise.all([1, 2, 3, 4, 5].map(() => sembrarCobrable(e)));

      const respuestas = await Promise.all(
        clientes.map((cliente, indice) => registro(cliente, { numeroOperacion: `960${indice}` })),
      );

      sinErroresDelServidor(respuestas);
      expect(estados(respuestas), respuestas.map((r) => r.texto).join(' | ')).toEqual([201, 201, 201, 201, 201]);
      expect(await leerPagos(A())).toHaveLength(5);
      expect(archivosBajo(ctx.raiz)).toHaveLength(5);
    });
  });
});
