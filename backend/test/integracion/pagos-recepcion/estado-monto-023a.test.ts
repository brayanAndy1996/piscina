// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { aplicarEnMatricula, sembrarDescuento } from '../../utilidades/escenario-descuentos';
import {
  abrirCajaDeHoy,
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  cuerpoAjuste,
  detallesDeRespuesta,
  type EscenarioPagos,
  exigirRutasDePagos,
  pagoDe,
  rutaAjuste,
  sembrarCobrable,
  solicitudPanelDe,
} from '../../utilidades/escenario-pagos';
import {
  estadoVisibleDe,
  instantaneaConArchivos,
  rutaAprobacion,
  sembrarEnVerificacion,
  sembrarRechazada,
} from '../../utilidades/escenario-pagos-007b';
import { exigirRutaDe023a, registrar } from '../../utilidades/escenario-recepcion-023';
import { conRetencion, leerMatriculas, type RespuestaApi, retenerClases } from '../../utilidades/inscripciones';
import {
  AlmacenDeFallosDePrueba,
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
} from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';
import { abrirRetenedor, conLimite, esperarEspera, observar, type Retenedor } from '../../utilidades/planes-clases';

// Criterio 7 (crítico, RN-28, D-34 P4, DR-10 de 007, DT-3): solo se registra en una solicitud registrable, con el estado visible calculado con «ahora» (en la lectura corta y otra vez en la transacción, después de los bloqueos): `CONFIRMADA` → 409
// `SOLICITUD_YA_PAGADA`; `EN_VERIFICACION` → 409 `PAGO_EN_VERIFICACION` (del enlace o de recepción); `VENCIDA` (también en el instante exacto `reserva_vence_en = ahora`, y una `PAGO_RECHAZADO` de un mes ya terminado) o `CANCELADA` → 409 `SOLICITUD_NO_COBRABLE`
// con `detalles: { estado }`. La reserva que vence durante el registro (la lectura corta ve `PENDIENTE_PAGO` y al bloquear ya venció) responde 409 `SOLICITUD_NO_COBRABLE` y el archivo se borra. Una `PAGO_RECHAZADO` de un mes que no terminó, y la del mes siguiente, sí se registran.
// Criterio 8 (crítico, D-03, RN-04, DR-6 de 007): `monto` debe ser igual al total a cobrar (comparación de `Decimal`, `42` = `42.00`); si no, 409 `MONTO_DISTINTO` con `detalles: { total }` (dos decimales) y nada cambia. Si el administrador ajustó el monto o se aplicó o quitó un código
// mientras recepción llenaba el formulario, decide el total con lo ya confirmado al bloquear.
// Lecturas estrictas elegidas: (1) la solicitud de las pruebas vale S/ 42.00 (la matrícula de 5 de 12 clases de un plan de S/ 100), con 10 % de descuento S/ 38.00 y con el ajuste del administrador a S/ 35, S/ 35.00; (2) «ahora» de la transacción se prueba moviendo el reloj
// mientras la petición espera el bloqueo de la clase (la lectura corta ya pasó con el instante anterior); (3) el estado de una `PAGO_RECHAZADO` de un mes terminado es `VENCIDA`, y con él responde `detalles: { estado: 'VENCIDA' }`; (4) el fin de mes de Lima se prueba con el reloj en
// 23:59:59.999 del 30/11 (04:59:59.999Z del 1/12) y en 00:00:00.000 del 1/12.

describe('el estado y el monto del registro del comprobante por recepción (criterios 7 y 8)', () => {
  let ctx: AppConAlmacen;
  let fallos: AlmacenDeFallosDePrueba;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppConAlmacen({
      ahora: AHORA_007,
      envolver: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    exigirAlmacen(ctx);
    ctx.reloj.fijar(AHORA_007);
    ctx.vaciarAlmacen();
    fallos.alGuardar = undefined;
    fallos.llamadas.length = 0;
    e = await crearEscenarioDePagos();
    exigirRutasDePagos(ctx.app);
    exigirRutaDe023a(ctx.app);
    cookies = cookiesDePagos(e);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const snapshot = () => instantaneaConArchivos(ctx, e);
  const secretaria = (solicitudId: string, sobre: Record<string, unknown> = {}, cookie: string = cookies.secretaria) =>
    registrar(ctx, cookie, solicitudId, sobre);

  async function rechazada(
    hacer: () => Promise<RespuestaApi>,
    esperado: [number, string],
    descripcion = '',
  ): Promise<RespuestaApi> {
    const antes = await snapshot();
    const respuesta = await hacer();
    expect(
      [respuesta.status, codigoDeRespuesta(respuesta)],
      `${descripcion}: ${respuesta.texto.slice(0, 300)}`,
    ).toEqual(esperado);
    expect(await snapshot(), `${descripcion}: un rechazo cambió la base, un archivo o la auditoría`).toBe(antes);
    return respuesta;
  }

  describe('criterio 7: el estado de la solicitud', () => {
    it('una solicitud CONFIRMADA (el Yape se aprobó) responde 409 SOLICITUD_YA_PAGADA y no escribe', async () => {
      await abrirCajaDeHoy(e);
      const cliente = await sembrarEnVerificacion(e);
      const aprobacion = await ctx.http.post(rutaAprobacion(cliente.pagoId), {}, { cookie: cookies.secretaria });
      expect(aprobacion.status, aprobacion.texto).toBe(200);
      expect(await estadoVisibleDe(ctx, cliente.token)).toBe('CONFIRMADA');

      await rechazada(() => secretaria(cliente.solicitudId), [409, 'SOLICITUD_YA_PAGADA']);
    });

    it('una solicitud EN_VERIFICACION con el comprobante del enlace público responde 409 PAGO_EN_VERIFICACION y no escribe', async () => {
      const cliente = await sembrarEnVerificacion(e);
      expect(await estadoVisibleDe(ctx, cliente.token)).toBe('EN_VERIFICACION');

      await rechazada(() => secretaria(cliente.solicitudId), [409, 'PAGO_EN_VERIFICACION']);
    });

    it('una solicitud EN_VERIFICACION con un comprobante que registró recepción también responde 409 PAGO_EN_VERIFICACION (otra clave, otro número)', async () => {
      const cliente = await sembrarCobrable(e);
      const primero = await secretaria(cliente.solicitudId);
      expect(primero.status, primero.texto).toBe(201);

      await rechazada(() => secretaria(cliente.solicitudId, {}, cookies.admin), [409, 'PAGO_EN_VERIFICACION']);
    });

    it.each([
      ['PENDIENTE_PAGO con la reserva vencida', { estado: 'PENDIENTE_PAGO_VENCIDA' }, 'VENCIDA'],
      ['la fila VENCIDA (la solicitud anterior de un cliente que volvió)', { estado: 'VENCIDA' }, 'VENCIDA'],
      ['una solicitud CANCELADA', { estado: 'CANCELADA' }, 'CANCELADA'],
    ] as const)(
      '%s responde 409 SOLICITUD_NO_COBRABLE con el estado visible en detalles y no escribe ni guarda archivo',
      async (_nombre, opciones, estado) => {
        const cliente = await sembrarCobrable(e, opciones);

        const respuesta = await rechazada(() => secretaria(cliente.solicitudId), [409, 'SOLICITUD_NO_COBRABLE']);

        expect(detallesDeRespuesta(respuesta)).toEqual({ estado });
        expect(archivosBajo(ctx.raiz)).toEqual([]);
      },
    );

    it('la reserva que vence en este mismo instante ya es VENCIDA (409); un milisegundo después todavía se registra (201)', async () => {
      const justo = await sembrarCobrable(e, { reservaVenceEn: new Date(AHORA_007.getTime()) });
      const casi = await sembrarCobrable(e, { reservaVenceEn: new Date(AHORA_007.getTime() + 1) });

      const alLimite = await rechazada(
        () => secretaria(justo.solicitudId),
        [409, 'SOLICITUD_NO_COBRABLE'],
        'en el instante exacto',
      );
      const antes = await secretaria(casi.solicitudId);

      expect(detallesDeRespuesta(alLimite)).toEqual({ estado: 'VENCIDA' });
      expect(antes.status, antes.texto).toBe(201);
    });

    it('una PAGO_RECHAZADO de un mes que ya terminó en Lima es VENCIDA: 409 SOLICITUD_NO_COBRABLE con { estado: "VENCIDA" }', async () => {
      const octubre = new Date('2026-10-15T15:00:00.000Z');
      const cliente = await sembrarRechazada(e, { mes: { anio: 2026, mes: 10 }, ahora: octubre, creadaEn: octubre });

      const respuesta = await rechazada(() => secretaria(cliente.solicitudId), [409, 'SOLICITUD_NO_COBRABLE']);

      expect(detallesDeRespuesta(respuesta)).toEqual({ estado: 'VENCIDA' });
    });

    it('el fin de mes se decide en Lima: una PAGO_RECHAZADO de noviembre se registra a las 23:59:59.999 del 30/11 y a las 00:00:00.000 del 1/12 ya es VENCIDA', async () => {
      const casi = await sembrarRechazada(e);
      const justo = await sembrarRechazada(e);
      const ultimo = new Date('2026-12-01T04:59:59.999Z');
      const medianoche = new Date('2026-12-01T05:00:00.000Z');

      ctx.reloj.fijar(ultimo);
      const antes = await registrar(ctx, cookiesDePagos(e, ultimo).secretaria, casi.solicitudId, {
        fechaOperacion: '2026-11-30',
      });
      ctx.reloj.fijar(medianoche);
      const despues = await registrar(ctx, cookiesDePagos(e, medianoche).secretaria, justo.solicitudId, {
        fechaOperacion: '2026-12-01',
      });

      expect(antes.status, antes.texto).toBe(201);
      expect([despues.status, codigoDeRespuesta(despues)], despues.texto).toEqual([409, 'SOLICITUD_NO_COBRABLE']);
      expect(detallesDeRespuesta(despues)).toEqual({ estado: 'VENCIDA' });
    });

    it('una PAGO_RECHAZADO del mes en curso se registra (201) y una del mes siguiente (010d) también', async () => {
      const delMes = await sembrarRechazada(e);
      const delSiguiente = await sembrarRechazada(e, { mes: { anio: 2026, mes: 12 } });

      const uno = await secretaria(delMes.solicitudId);
      const otro = await secretaria(delSiguiente.solicitudId);

      expect(uno.status, uno.texto).toBe(201);
      expect(otro.status, otro.texto).toBe(201);
    });

    it('un comprobante en revisión al terminar el mes se puede aprobar después, pero registrar otro sigue siendo 409 PAGO_EN_VERIFICACION', async () => {
      const enRevision = await sembrarEnVerificacion(e);
      const diciembre = new Date('2026-12-05T15:00:00.000Z');
      ctx.reloj.fijar(diciembre);

      const respuesta = await registrar(ctx, cookiesDePagos(e, diciembre).secretaria, enRevision.solicitudId, {
        fechaOperacion: '2026-12-05',
      });

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'PAGO_EN_VERIFICACION']);
    });

    it('la reserva que vence durante el registro: la lectura corta ve PENDIENTE_PAGO, pero al bloquear las clases ya venció: 409 SOLICITUD_NO_COBRABLE, el archivo se guardó y se borra, y no queda pago ni auditoría', async () => {
      const vence = new Date(AHORA_007.getTime() + 60 * 60 * 1000);
      const cliente = await sembrarCobrable(e, { reservaVenceEn: vence });
      const retenedor = await abrirRetenedor(e.A.id);
      let respuesta: RespuestaApi;
      try {
        await retenerClases([e.lunes.id], e.A.id)(retenedor);
        const registro = observar(secretaria(cliente.solicitudId));
        const espero = await esperarEspera(
          async () => (await retenedor.sesionesEsperando()) >= 1,
          [registro],
          'el registro ni respondió ni quedó esperando el bloqueo de la clase.',
        );
        expect(espero, 'el registro debía quedar esperando la clase').toBe(true);
        ctx.reloj.fijar(vence);
        await retenedor.liberar('COMMIT');
        respuesta = await conLimite(registro.resultado, 'el registro no respondió tras soltar la clase');
      } finally {
        await retenedor.liberar('ROLLBACK');
      }

      expect([respuesta.status, codigoDeRespuesta(respuesta)], respuesta.texto).toEqual([409, 'SOLICITUD_NO_COBRABLE']);
      expect(detallesDeRespuesta(respuesta)).toEqual({ estado: 'VENCIDA' });
      const guardadas = fallos.llamadas.filter((llamada) => llamada.operacion === 'guardar');
      const borradas = fallos.llamadas.filter((llamada) => llamada.operacion === 'borrar');
      expect(guardadas, 'el archivo se guarda antes de la transacción').toHaveLength(1);
      expect(borradas.map((llamada) => llamada.clave)).toEqual([guardadas[0]?.clave]);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
      expect(await leerPagos(e.A.id)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(e.A.id, 'PAGO_COMPROBANTE_REGISTRADO')).toEqual([]);
    });
  });

  describe('criterio 8: el monto exacto', () => {
    it.each(['0.50', '1', '41.99', '42.01', '43', '84', '420'])(
      'un monto de %s distinto del total de S/ 42 responde 409 MONTO_DISTINTO con detalles { total: "42.00" } y no escribe',
      async (monto) => {
        const cliente = await sembrarCobrable(e);

        const respuesta = await rechazada(() => secretaria(cliente.solicitudId, { monto }), [409, 'MONTO_DISTINTO']);

        expect(detallesDeRespuesta(respuesta)).toEqual({ total: '42.00' });
        expect(archivosBajo(ctx.raiz)).toEqual([]);
      },
    );

    it.each(['42', '42.0', '42.00'])('el monto %s es el total y se acepta: el pago queda por 42.00', async (monto) => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await secretaria(cliente.solicitudId, { monto });

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDe(respuesta).monto).toBe('42.00');
      expect((await leerPagos(e.A.id))[0]?.monto).toBe('42.00');
    });

    it('con el ajuste del administrador, el total es el ajustado: S/ 42 responde 409 con el total de S/ 35.00 y S/ 35 se acepta', async () => {
      const cliente = await sembrarCobrable(e);
      const ajuste = await ctx.http.post(rutaAjuste(cliente.solicitudId), cuerpoAjuste('35'), {
        cookie: cookies.admin,
      });
      expect(ajuste.status, ajuste.texto).toBe(200);

      const viejo = await rechazada(() => secretaria(cliente.solicitudId, { monto: '42.00' }), [409, 'MONTO_DISTINTO']);
      const nuevo = await secretaria(cliente.solicitudId, { monto: '35' });

      expect(detallesDeRespuesta(viejo)).toEqual({ total: '35.00' });
      expect(nuevo.status, nuevo.texto).toBe(201);
      expect(pagoDe(nuevo).monto).toBe('35.00');
      expect(solicitudPanelDe(nuevo).monto).toBe('35.00');
    });

    it('con un código de descuento del 10 %, el total es el redondeado hacia arriba al sol (S/ 38.00): S/ 42 responde 409 con ese total y S/ 38 se acepta', async () => {
      const codigo = await sembrarDescuento(e.A.id, e.adminA.id, { codigo: 'DIEZ10' });
      const cliente = await sembrarCobrable(e);
      await aplicarEnMatricula(e.A.id, cliente.matriculaId, codigo);

      const sinDescuento = await rechazada(
        () => secretaria(cliente.solicitudId, { monto: '42.00' }),
        [409, 'MONTO_DISTINTO'],
      );
      const conDescuento = await secretaria(cliente.solicitudId, { monto: '38.00' });

      expect(detallesDeRespuesta(sinDescuento)).toEqual({ total: '38.00' });
      expect(conDescuento.status, conDescuento.texto).toBe(201);
      expect(pagoDe(conDescuento).monto).toBe('38.00');
    });

    it('el monto es el de la matrícula al bloquear: un ajuste que entra primero hace que quien llenó el formulario con S/ 42 reciba 409 MONTO_DISTINTO con el total nuevo; no queda pago ni archivo', async () => {
      const cliente = await sembrarCobrable(e);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: e.A.id,
        retener: retenerMatricula(cliente.matriculaId),
        enviar: [
          () => ctx.http.post(rutaAjuste(cliente.solicitudId), cuerpoAjuste('35'), { cookie: cookies.admin }),
          () => secretaria(cliente.solicitudId, { monto: '42.00' }),
        ],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron, 'las dos peticiones debían quedar esperando la matrícula').toBe(true);
      const [ajuste, registro] = resultados as [RespuestaApi, RespuestaApi];
      expect(ajuste.status, ajuste.texto).toBe(200);
      expect([registro.status, codigoDeRespuesta(registro)], registro.texto).toEqual([409, 'MONTO_DISTINTO']);
      expect(detallesDeRespuesta(registro)).toEqual({ total: '35.00' });
      expect(await leerPagos(e.A.id)).toEqual([]);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
    });

    it('si el registro entra primero, queda el pago por S/ 42 y el ajuste responde 409 SOLICITUD_NO_AJUSTABLE (EN_VERIFICACION): nunca un pago distinto del total de su matrícula', async () => {
      const cliente = await sembrarCobrable(e);

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: e.A.id,
        retener: retenerMatricula(cliente.matriculaId),
        enviar: [
          () => secretaria(cliente.solicitudId, { monto: '42.00' }),
          () => ctx.http.post(rutaAjuste(cliente.solicitudId), cuerpoAjuste('35'), { cookie: cookies.admin }),
        ],
        enOrden: true,
        liberar: 'COMMIT',
      });

      expect(todasEsperaron).toBe(true);
      const [registro, ajuste] = resultados as [RespuestaApi, RespuestaApi];
      expect(registro.status, registro.texto).toBe(201);
      expect([ajuste.status, codigoDeRespuesta(ajuste)], ajuste.texto).toEqual([409, 'SOLICITUD_NO_AJUSTABLE']);
      expect(detallesDeRespuesta(ajuste)).toEqual({ estado: 'EN_VERIFICACION' });
      expect((await leerPagos(e.A.id)).map((p) => p.monto)).toEqual(['42.00']);
      expect((await leerMatriculas(e.A.id))[0]).toMatchObject({ monto_ajustado: null });
    });

    it('un código que se aplica mientras recepción llenaba el formulario cambia el total: S/ 42 responde 409 con S/ 38.00; uno que se quita, también (S/ 38 responde 409 con S/ 42.00)', async () => {
      const codigo = await sembrarDescuento(e.A.id, e.adminA.id, { codigo: 'DIEZ10' });
      const sinCodigo = await sembrarCobrable(e);
      const conCodigo = await sembrarCobrable(e);
      await aplicarEnMatricula(e.A.id, conCodigo.matriculaId, codigo);

      const aplicado = await conRetencion({
        academiaId: e.A.id,
        retener: async (retenedor) => {
          await retenedor.consultar(
            `UPDATE matriculas SET descuento_id = $3::uuid, descuento_tipo = $4::tipo_descuento, descuento_valor = $5::numeric
              WHERE academia_id = $1::uuid AND id = $2::uuid`,
            [e.A.id, sinCodigo.matriculaId, codigo.id, codigo.tipo, codigo.valor],
          );
        },
        enviar: [() => secretaria(sinCodigo.solicitudId, { monto: '42.00' })],
        liberar: 'COMMIT',
      });
      const quitado = await conRetencion({
        academiaId: e.A.id,
        retener: async (retenedor) => {
          await retenedor.consultar(
            `UPDATE matriculas SET descuento_id = NULL, descuento_tipo = NULL, descuento_valor = NULL
              WHERE academia_id = $1::uuid AND id = $2::uuid`,
            [e.A.id, conCodigo.matriculaId],
          );
        },
        enviar: [() => secretaria(conCodigo.solicitudId, { monto: '38.00' })],
        liberar: 'COMMIT',
      });

      const [uno] = aplicado.resultados as [RespuestaApi];
      const [otro] = quitado.resultados as [RespuestaApi];
      expect(aplicado.todasEsperaron && quitado.todasEsperaron, 'los registros debían esperar la matrícula').toBe(true);
      expect([uno.status, codigoDeRespuesta(uno)], uno.texto).toEqual([409, 'MONTO_DISTINTO']);
      expect(detallesDeRespuesta(uno)).toEqual({ total: '38.00' });
      expect([otro.status, codigoDeRespuesta(otro)], otro.texto).toEqual([409, 'MONTO_DISTINTO']);
      expect(detallesDeRespuesta(otro)).toEqual({ total: '42.00' });
      expect(await leerPagos(e.A.id)).toEqual([]);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
    });
  });

  /** Retiene la fila de la matrícula: las peticiones llegan hasta ahí (después del actor, del DNI, del alumno y de la solicitud) y esperan. */
  function retenerMatricula(matriculaId: string) {
    return async (retenedor: Retenedor): Promise<void> => {
      await retenedor.consultar('SELECT id FROM matriculas WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
        e.A.id,
        matriculaId,
      ]);
    };
  }
});
