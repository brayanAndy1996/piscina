// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): las dos pruebas deterministas en las que cobra el administrador abren la caja del administrador (cada persona cobra con la suya). Lo demás no cambia.
// Actualizada por la 039a (spec 039-cobro, criterio 7; D-43 punto 11): sin códigos de descuento se retiran las pruebas del uso del código tras un rechazo; las del cupo no cambian.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 19, 23 y 26; D-43 punto 9, aprobada por Bryan el 22/12/2026): el cupo que se vuelve a pedir es el de la hora y `SIN_CUPO` informa `detalles.horas`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { horarioDeClases, ponerCupo } from '../../utilidades/cupos-por-hora';
import {
  abrirCajaDeHoy,
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoCobro,
  detallesDeRespuesta,
  type EscenarioPagos,
  exigirRutasDePagos,
  rutaCobro,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import { estadoVisibleDe, instantaneaConArchivos, sembrarRechazada } from '../../utilidades/escenario-pagos-007b';
import { exigirRutaDe023a, registrar, sinErroresDelServidor } from '../../utilidades/escenario-recepcion-023';
import {
  conRetencion,
  cuerpoInscripcion,
  llenarClase,
  ocupacionDeClase,
  type RespuestaApi,
  retenerClases,
  rutaPublica,
  type SolicitudSembrada,
} from '../../utilidades/inscripciones';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
} from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';

// Criterio 11 (crítico, RN-11, RN-28; «Cupo de una clase» de 004): con la solicitud `PAGO_RECHAZADO` (su matrícula está `CANCELADA` y su cupo se liberó), el registro vuelve a pedir el cupo de todas sus clases con `exigirCupoDeLaMatricula` (409 `SIN_CUPO` con `detalles.horas`) y, si tiene un
// código, su uso con `exigirUsoAlVolverAPagar` (409 `DESCUENTO_NO_APLICABLE`), igual que el comprobante público y el cobro en efectivo. Con la reserva vigente (`PENDIENTE_PAGO`) el cupo ya es suyo y no se cuenta. Nunca hay más inscritos que el aforo, aunque recepción registre para una rechazada a la vez
// que otra persona toma el último cupo (inscripción pública, otro registro, cobro en efectivo): uno responde 201 y el otro su 409.
// Lecturas estrictas elegidas: (1) la clase del lunes tiene aforo 20; «última cupo» es 19 matrículas ocupando cupo más la rechazada; (2) el orden, como en el cobro: `SIN_CUPO` antes que `DESCUENTO_NO_APLICABLE`; el uso del código se pide antes que nada se escriba (sin pago, sin archivo, sin auditoría);
// (3) la vigencia, el estado `activo` y los planes del código no se vuelven a mirar (el descuento quedó fijo); (4) los órdenes de llegada se fijan reteniendo la clase (`conRetencion` con `enOrden`): el primero que llega a la cola del bloqueo gana el último cupo.

describe('el cupo al registrar el comprobante de una solicitud rechazada (criterio 11)', () => {
  let ctx: AppConAlmacen;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  const mes = { anio: 2026, mes: 11 };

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
  const cobrar = (c: Pick<SolicitudSembrada, 'solicitudId'>, monto = '42.00', cookie = cookies.secretaria) =>
    ctx.http.post(rutaCobro(c.solicitudId), cuerpoCobro(monto), { cookie });
  const enviarInscripcion = (cuerpo: unknown) => ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo);
  const ocupacion = (claseId: string) => ocupacionDeClase(A(), claseId, mes, AHORA_007);

  describe('el cupo', () => {
    it('con la clase llena (20 de 20), una solicitud PAGO_RECHAZADO responde 409 SIN_CUPO con las clases sin cupo; no queda pago, archivo ni auditoría y la solicitud sigue PAGO_RECHAZADO', async () => {
      const cliente = await sembrarRechazada(e);
      await llenarClase(A(), e.lunes.id, e.plan.id, 20);
      const antes = await snapshot();

      const respuesta = await registro(cliente);

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDeRespuesta(respuesta)['horas']).toEqual(horarioDeClases([e.lunes.id]));
      expect(await snapshot()).toBe(antes);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
      expect(await estadoVisibleDe(ctx, cliente.token)).toBe('PAGO_RECHAZADO');
    });

    it('con tres días y dos llenos, detalles.horas trae los dos y no la que tiene lugar', async () => {
      const cliente = await sembrarRechazada(e, {
        claseIds: [e.lunes.id, e.miercoles.id, e.viernes.id],
        clasesTotales: 12,
        clasesPorMesPlan: 12,
        precioPlan: '120.00',
        monto: '120.00',
      });
      await llenarClase(A(), e.lunes.id, e.plan.id, 20);
      await llenarClase(A(), e.viernes.id, e.plan.id, 20);
      const pagosAntes = await leerPagos(A());

      const respuesta = await registro(cliente, { monto: '120.00' });

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'SIN_CUPO']);
      expect(detallesDeRespuesta(respuesta)['horas']).toEqual(horarioDeClases([e.lunes.id, e.viernes.id]));
      expect(await leerPagos(A()), 'solo queda el pago rechazado de la siembra').toEqual(pagosAntes);
    });

    it('con 19 de 20 ocupadas, la solicitud rechazada toma el último cupo al registrarse (201): la ocupación llega a 20, no a 21', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const cliente = await sembrarRechazada(e);

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await ocupacion(e.lunes.id)).toBe(20);
    });

    it('con la reserva vigente (PENDIENTE_PAGO) el cupo ya es suyo y no se cuenta: con 19 más la solicitud (20 de 20) el registro se acepta y quien llega por ese cupo recibe SIN_CUPO', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const cliente = await sembrarCobrable(e);
      expect(await ocupacion(e.lunes.id), 'la reserva ocupa el cupo número 20').toBe(20);

      const registrada = await registro(cliente);
      const envio = await enviarInscripcion(await cuerpoInscripcion(e));

      expect(registrada.status, registrada.texto).toBe(201);
      expect([envio.status, codigoDeRespuesta(envio)]).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(e.lunes.id)).toBe(20);
    });

    it('con la reserva vigente y el cupo de la hora bajado por debajo de la ocupación (24 de 20), el registro se acepta y la ocupación sigue en 24 (nadie pierde su lugar)', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 23);
      const cliente = await sembrarCobrable(e);
      await ponerCupo(A(), '18:00', 20);
      expect(await ocupacion(e.lunes.id)).toBe(24);

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await ocupacion(e.lunes.id)).toBe(24);
    });

    it('tras el registro de una rechazada, la matrícula vuelve a ocupar cupo: la ocupación sube de 19 a 20', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const cliente = await sembrarRechazada(e);
      expect(await ocupacion(e.lunes.id), 'rechazada: sin cupo').toBe(19);

      const respuesta = await registro(cliente);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await ocupacion(e.lunes.id)).toBe(20);
    });

    it('dos registros simultáneos de solicitudes rechazadas distintas por el último cupo dejan exactamente uno (201); el otro responde 409 SIN_CUPO, sin archivo; la ocupación queda en 20', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const uno = await sembrarRechazada(e);
      const otro = await sembrarRechazada(e);

      const respuestas = await Promise.all([registro(uno), registro(otro, {}, cookies.admin)]);

      sinErroresDelServidor(respuestas);
      expect(respuestas.map((r) => r.status).sort(), respuestas.map((r) => r.texto).join(' | ')).toEqual([201, 409]);
      expect(codigoDeRespuesta(respuestas.find((r) => r.status === 409) as RespuestaApi)).toBe('SIN_CUPO');
      expect(await ocupacion(e.lunes.id)).toBe(20);
      expect((await leerPagos(A())).filter((p) => p.estado === 'PENDIENTE_VERIFICACION')).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toHaveLength(1);
    });

    it.each([[true], [false]])(
      'determinista: si el registro de una de las dos rechazadas llega antes a la clase (la primera: %s), gana ella y el otro responde 409 SIN_CUPO',
      async (primeraEsLaUno) => {
        await llenarClase(A(), e.lunes.id, e.plan.id, 19);
        const uno = await sembrarRechazada(e);
        const otro = await sembrarRechazada(e);
        const [primera, segunda] = primeraEsLaUno ? [uno, otro] : [otro, uno];

        const { resultados, todasEsperaron } = await conRetencion({
          academiaId: A(),
          retener: retenerClases([e.lunes.id], A()),
          enviar: [() => registro(primera), () => registro(segunda, {}, cookies.admin)],
          enOrden: true,
          liberar: 'COMMIT',
        });

        expect(todasEsperaron).toBe(true);
        const [ganadora, perdedora] = resultados as [RespuestaApi, RespuestaApi];
        expect(ganadora.status, ganadora.texto).toBe(201);
        expect([perdedora.status, codigoDeRespuesta(perdedora)], perdedora.texto).toEqual([409, 'SIN_CUPO']);
        expect(await estadoVisibleDe(ctx, segunda.token)).toBe('PAGO_RECHAZADO');
        expect(await ocupacion(e.lunes.id)).toBe(20);
        expect(archivosBajo(ctx.raiz)).toHaveLength(1);
      },
    );

    it('determinista: el registro de una rechazada y una inscripción pública nueva por el último cupo dejan exactamente uno, en los dos órdenes', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const rechazada = await sembrarRechazada(e);
      const cuerpo = await cuerpoInscripcion(e);

      const registroPrimero = await conRetencion({
        academiaId: A(),
        retener: retenerClases([e.lunes.id], A()),
        enviar: [() => registro(rechazada), () => enviarInscripcion(cuerpo)],
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(registroPrimero.todasEsperaron).toBe(true);
      const [registrada, envio] = registroPrimero.resultados as [RespuestaApi, RespuestaApi];
      expect(registrada.status, registrada.texto).toBe(201);
      expect([envio.status, codigoDeRespuesta(envio)], envio.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(e.lunes.id)).toBe(20);
    });

    it('determinista: la inscripción pública llega primero y toma el último cupo; el registro de la rechazada responde 409 SIN_CUPO y no deja archivo', async () => {
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const rechazada = await sembrarRechazada(e);
      const cuerpo = await cuerpoInscripcion(e);

      const envioPrimero = await conRetencion({
        academiaId: A(),
        retener: retenerClases([e.lunes.id], A()),
        enviar: [() => enviarInscripcion(cuerpo), () => registro(rechazada)],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(envioPrimero.todasEsperaron).toBe(true);
      const [envio, registrada] = envioPrimero.resultados as [RespuestaApi, RespuestaApi];
      expect(envio.status, envio.texto).toBe(201);
      expect([registrada.status, codigoDeRespuesta(registrada)], registrada.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(e.lunes.id)).toBe(20);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
      expect(await estadoVisibleDe(ctx, rechazada.token)).toBe('PAGO_RECHAZADO');
    });

    it('determinista: el cobro en efectivo de otra rechazada llega primero; el registro responde 409 SIN_CUPO (y al revés: el registro gana y el cobro responde 409 SIN_CUPO)', async () => {
      await abrirCajaDeHoy(e, {}, e.adminA);
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const quienCobra = await sembrarRechazada(e);
      const quienRegistra = await sembrarRechazada(e);

      const cobroPrimero = await conRetencion({
        academiaId: A(),
        retener: retenerClases([e.lunes.id], A()),
        enviar: [() => cobrar(quienCobra, '42.00', cookies.admin), () => registro(quienRegistra)],
        enOrden: true,
        liberar: 'COMMIT',
      });
      expect(cobroPrimero.todasEsperaron).toBe(true);
      const [cobro, registrada] = cobroPrimero.resultados as [RespuestaApi, RespuestaApi];
      expect(cobro.status, cobro.texto).toBe(201);
      expect([registrada.status, codigoDeRespuesta(registrada)], registrada.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(e.lunes.id)).toBe(20);
    });

    it('determinista: el registro llega primero y el cobro en efectivo de otra rechazada responde 409 SIN_CUPO', async () => {
      await abrirCajaDeHoy(e, {}, e.adminA);
      await llenarClase(A(), e.lunes.id, e.plan.id, 19);
      const quienRegistra = await sembrarRechazada(e);
      const quienCobra = await sembrarRechazada(e);

      const registroPrimero = await conRetencion({
        academiaId: A(),
        retener: retenerClases([e.lunes.id], A()),
        enviar: [() => registro(quienRegistra), () => cobrar(quienCobra, '42.00', cookies.admin)],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(registroPrimero.todasEsperaron).toBe(true);
      const [registrada, cobro] = registroPrimero.resultados as [RespuestaApi, RespuestaApi];
      expect(registrada.status, registrada.texto).toBe(201);
      expect([cobro.status, codigoDeRespuesta(cobro)], cobro.texto).toEqual([409, 'SIN_CUPO']);
      expect(await ocupacion(e.lunes.id)).toBe(20);
    });
  });
});
