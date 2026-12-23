// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 030 (spec 030-caja-por-turnos, criterio 15 y «Pruebas protegidas existentes que cambian»; D-39 punto 3): en el cobro correcto, quien no es la secretaria de la caja de la escena abre la suya (cada persona cobra con la suya). Lo demás no cambia.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cajaDe, cerrarCajaDePrueba, crearCajaDePrueba, leerCajas, leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CAJA_INGRESO,
  ACCION_PAGO_REGISTRADO,
  AHORA_016,
  AYER_016,
  CLAVES_DE_LA_CLASE,
  CLAVES_DEL_PAGO,
  claseDe,
  cobrarEnEfectivoApi,
  codigoDe,
  comprobarInvariantesDeClases,
  cuerpoCobroDeClase,
  dejarSoloLaCajaDe,
  detallesDe,
  type Escenario016,
  fijarEstadoDeUsuario,
  instantaneaCompleta,
  leerClasePorId,
  leerIngresosDeClases,
  leerPagosDeClases,
  leerPersona,
  pagoDeRespuesta,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarPagoDeClase,
  sembrarPersona,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import { leerUsuarios } from '../../utilidades/usuarios';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import type { Objeto } from '../../utilidades/inscripciones';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { rutaPdf } from '../../utilidades/caja-historial';

// Criterio 18 (crítico, D-03, DR-3, DR-7 de 015): el monto del pago, el de su movimiento de caja, el `montoMostrado` que compara el cobro (`MONTO_CAMBIO`), el `monto` que compara el comprobante (`MONTO_DISTINTO`), la bandeja, el ticket y la auditoría son el `precio` guardado de la clase, como `Decimal` (nunca `number`). Ejemplo: precio S/ 50, cobro en efectivo: pago
// `"50.00"`, movimiento `"50.00"` y el efectivo esperado del cierre sube S/ 50. No se aplica cobro proporcional, ajuste ni código de descuento (un `codigoDescuento` en el cuerpo es un campo de más, 400).
// Criterio 19 (crítico, HU-24, HU-07, RN-04, RN-17): `POST /api/clases-particulares/{id}/pago-efectivo` con `cobrarEnEfectivoSchema` (`{ claveIdempotencia, montoMostrado }`) responde 201 con `{ pago, claseParticular }`: el pago `EFECTIVO` `CONFIRMADO` de concepto `CLASE_PARTICULAR`, con `clase_particular_id` y sin matrícula, su ingreso en la caja abierta de hoy
// (`confirmarPagoEnTransaccion`), su número de ticket y la clase `PAGADA`, todo en una transacción. Audita `PAGO_REGISTRADO` (con `claseParticularId` en lugar de `matriculaId`) y `CAJA_INGRESO_REGISTRADO`. No envía correo.
// Criterio 20 (crítico, RN-13, RN-17): orden de los errores del cobro; la primera que falla decide, y ninguna escribe ni audita: 401 (actor) → 404 → la clave (la misma clave ya usada para esta clase con el mismo monto: 200 con el mismo pago y la clase, aunque la caja ya esté cerrada; usada por cualquier otro pago de la academia: 409 `CLAVE_YA_USADA`) → `PAGADA` o `REALIZADA`: 409 `CLASE_PARTICULAR_YA_PAGADA` →
// `CREADA` o `CANCELADA`: 409 `CLASE_PARTICULAR_NO_COBRABLE` con `detalles.estado` (una creada sin autorizar no se cobra, RN-13) → pago pendiente: 409 `PAGO_EN_VERIFICACION` → 409 `MONTO_CAMBIO` con `detalles.total` → la caja: 409 `SIN_CAJA_ABIERTA` o `CAJA_DE_OTRO_DIA`.
// Criterio 23 (crítico, DR-2, RN-01, RN-05; parte del efectivo): confirmar el pago de una clase particular no crea un usuario, no cambia `alumnos.estado`, no genera el token del QR y no toca matrículas ni solicitudes; no responde `DNI_DEL_PERSONAL` (un cliente cuyo DNI coincide con el de un usuario del personal se cobra con 201).
// Criterio 24 (crítico, RN-17, HU-26, D-04; parte del efectivo): el ingreso entra con `registrarIngresoEnCaja`: concepto `CLASE_PARTICULAR`, el método real, el precio y la persona. El efectivo suma al esperado del cierre. Sin caja abierta, o con la de otro día, el cobro responde 409 y no queda pago, movimiento, ticket, clase `PAGADA` ni auditoría. El detalle de la caja, su lista y el PDF del cierre muestran «Clase particular».
// Lecturas estrictas elegidas: (1) la respuesta del reintento (200) es la misma `{ pago, claseParticular }` que la del 201; (2) «el mismo monto» se compara como número (`"50"` y `"50.00"` son lo mismo); (3) la auditoría `PAGO_REGISTRADO` es `{ claseParticularId, metodo, monto, concepto, numeroTicket }`, sin DNI; (4) el efectivo esperado del cierre sube S/ 50 sobre los S/ 100 iniciales de la caja de la prueba; (5) la clave no se gasta con un
// rechazo: se puede reintentar con la misma clave y el monto correcto; (6) con un reloj en el borde de la medianoche de Lima, la caja de hoy se vuelve de otro día; (7) el «pasado» de una clase no impide cobrarla (DR-8); (8) «sin correo» es que el enviador de prueba no recibe ningún mensaje.

describe('cobro en efectivo de una clase particular (criterios 18, 19, 20, 23 y 24)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cobrar = (
    id: string,
    cuerpo: Objeto = cuerpoCobroDeClase('50'),
    cookie: string | undefined = esc.cookies.secretaria,
  ) => cobrarEnEfectivoApi(ctx, cookie, id, cuerpo);
  const autorizada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'AUTORIZADA', ...sobre });

  describe('criterio 19: el cobro correcto', () => {
    it.each([
      ['la secretaria', 'secretaria', 'secretariaA'],
      ['el administrador', 'admin', 'adminA'],
      ['la otra secretaria', 'secretaria2', 'secretariaA2'],
      ['el otro administrador', 'admin2', 'adminA2'],
    ] as const)(
      '%s cobra: 201 con { pago, claseParticular } con el pago CONFIRMADO en efectivo y la clase PAGADA',
      async (_nombre, cookie, usuario) => {
        // Cada persona cobra con su propia caja (030): quien no es la secretaria de la caja de la escena abre la suya.
        if (usuario !== 'secretariaA') await crearCajaDePrueba(A(), esc.e[usuario].id, { monto_inicial: '100.00' });
        const clase = await autorizada();

        const respuesta = await cobrar(clase.id, cuerpoCobroDeClase('50'), esc.cookies[cookie]);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['claseParticular', 'pago']);
        const pago = pagoDeRespuesta(respuesta);
        expect(Object.keys(pago).sort()).toEqual(CLAVES_DEL_PAGO);
        expect(pago).toMatchObject({
          estado: 'CONFIRMADO',
          metodo: 'EFECTIVO',
          concepto: 'CLASE_PARTICULAR',
          monto: '50.00',
          numeroOperacion: null,
          fechaOperacion: null,
          motivoRechazo: null,
          numeroTicket: 1,
          registradoEn: AHORA_016.toISOString(),
          verificadoEn: AHORA_016.toISOString(),
        });
        const resultado = claseDe(respuesta);
        expect(Object.keys(resultado).sort()).toEqual(CLAVES_DE_LA_CLASE);
        expect(resultado).toMatchObject({
          id: clase.id,
          estado: 'PAGADA',
          precio: '50.00',
          ultimoPago: {
            id: pago.id,
            estado: 'CONFIRMADO',
            metodo: 'EFECTIVO',
            monto: '50.00',
            numeroTicket: 1,
            motivoRechazo: null,
          },
        });
        const filas = await leerPagosDeClases(A());
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          id: pago.id,
          alumno_id: clase.alumnoId,
          matricula_id: null,
          clase_particular_id: clase.id,
          concepto: 'CLASE_PARTICULAR',
          metodo: 'EFECTIVO',
          estado: 'CONFIRMADO',
          monto: '50.00',
          registrado_por: esc.e[usuario].id,
          verificado_por: esc.e[usuario].id,
          numero_ticket: 1,
          numero_operacion: null,
          comprobante_clave: null,
          fecha_operacion: null,
        });
        expect(filas[0]?.registrado_en.getTime()).toBe(AHORA_016.getTime());
        expect(filas[0]?.verificado_en?.getTime()).toBe(AHORA_016.getTime());
        expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
        await comprobarInvariantesDeClases(A());
      },
    );

    it('el ingreso entra a la caja abierta de hoy: INGRESO de concepto CLASE_PARTICULAR, en efectivo, por el precio, con la persona y el pago', async () => {
      const clase = await autorizada();

      const respuesta = await cobrar(clase.id);

      const pago = pagoDeRespuesta(respuesta);
      const movimientos = await leerMovimientos(A());
      expect(movimientos).toHaveLength(1);
      expect(movimientos[0]).toMatchObject({
        caja_id: esc.cajaA,
        numero: 1,
        tipo: 'INGRESO',
        concepto: 'CLASE_PARTICULAR',
        metodo: 'EFECTIVO',
        monto: '50.00',
        alumno_id: clase.alumnoId,
        pago_id: pago.id,
        registrado_por: esc.e.secretariaA.id,
      });
    });

    it('audita PAGO_REGISTRADO (entidad pago, el actor, con la clase en lugar de la matrícula, el método, el monto, el concepto y el ticket, sin DNI) y CAJA_INGRESO_REGISTRADO; no crea ninguna cuenta', async () => {
      const persona = await sembrarPersona(A(), { nombres: 'Rocío', apellidos: 'Vega Díaz' });
      const clase = await autorizada({ alumnoId: persona.id });

      const respuesta = await cobrar(clase.id);

      const pago = pagoDeRespuesta(respuesta);
      const registrados = await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO);
      expect(registrados).toHaveLength(1);
      expect(registrados[0]).toMatchObject({
        entidad: 'pago',
        entidad_id: pago.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
      });
      expect(registrados[0]?.datos_despues).toEqual({
        claseParticularId: clase.id,
        metodo: 'EFECTIVO',
        monto: '50.00',
        concepto: 'CLASE_PARTICULAR',
        numeroTicket: 1,
      });
      expect(JSON.stringify(registrados[0])).not.toContain(persona.dni);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), 'USUARIO_CREADO')).toEqual([]);
    });

    it('no envía ningún correo', async () => {
      const clase = await autorizada();

      await cobrar(clase.id);

      expect(ctx.correo.mensajes).toEqual([]);
    });

    it('el ticket es el siguiente de la academia, compartido con los demás cobros: una clase pagada antes (1) y esta (2)', async () => {
      await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '08:00' });
      const clase = await autorizada();

      const respuesta = await cobrar(clase.id);

      expect(pagoDeRespuesta(respuesta).numeroTicket).toBe(2);
    });

    it('se cobra una clase cuya fecha ya pasó (DR-8) y una cuyo entrenador se desactivó', async () => {
      const pasada = await autorizada({ fecha: '2026-11-05', horaInicio: '09:00' });
      const sinEntrenador = await autorizada({ horaInicio: '12:00', entrenadorId: esc.entrenadorA2.id });
      await fijarEstadoDeUsuario(A(), esc.entrenadorA2.id, 'INACTIVO');

      const a = await cobrar(pasada.id);
      const b = await cobrar(sinEntrenador.id);

      expect(a.status, a.texto).toBe(201);
      expect(b.status, b.texto).toBe(201);
    });

    it('el cuerpo es estricto: un campo de más (el monto, el método, la academia, un código de descuento) o una clave que no es UUID responde 400 y no cobra', async () => {
      const clase = await autorizada();
      const antes = await instantaneaCompleta(ctx, esc);

      for (const cuerpo of [
        cuerpoCobroDeClase('50', { monto: '1.00' }),
        cuerpoCobroDeClase('50', { metodo: 'YAPE' }),
        cuerpoCobroDeClase('50', { numeroOperacion: '123' }),
        cuerpoCobroDeClase('50', { academiaId: esc.e.B.id }),
        cuerpoCobroDeClase('50', { codigoDescuento: 'VERANO10' }),
        cuerpoCobroDeClase('50', { claveIdempotencia: 'abc' }),
        cuerpoCobroDeClase('50', { claveIdempotencia: undefined }),
        cuerpoCobroDeClase('50', { montoMostrado: undefined }),
        cuerpoCobroDeClase('cincuenta'),
      ]) {
        const respuesta = await cobrar(clase.id, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], `${JSON.stringify(cuerpo)}: ${respuesta.texto}`).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
      }
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });
  });

  describe('criterio 18: el total es el precio autorizado', () => {
    it('el precio S/ 50: pago "50.00", movimiento "50.00" y el efectivo esperado del cierre sube S/ 50', async () => {
      const clase = await autorizada();
      const antes = cajaDe(await ctx.http.get('/api/cajas/actual', { cookie: esc.cookies.secretaria })).resumen;

      const respuesta = await cobrar(clase.id);

      expect(pagoDeRespuesta(respuesta).monto).toBe('50.00');
      expect((await leerMovimientos(A()))[0]?.monto).toBe('50.00');
      const despues = cajaDe(await ctx.http.get('/api/cajas/actual', { cookie: esc.cookies.secretaria })).resumen;
      expect(despues.ingresos.efectivo).toBe('50.00');
      expect(despues.esperado.efectivo).toBe('150.00');
      expect(antes.esperado.efectivo).toBe('100.00');
    });

    it.each([
      ['S/ 1', '1', '1.00'],
      ['S/ 33', '33', '33.00'],
      ['S/ 99999', '99999', '99999.00'],
    ])(
      'con el precio %s, el pago, el movimiento y la clase llevan %s sin perder nada por la coma flotante',
      async (_nombre, precio, esperado) => {
        const clase = await autorizada({ precio });

        const respuesta = await cobrar(clase.id, cuerpoCobroDeClase(precio));

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(pagoDeRespuesta(respuesta).monto).toBe(esperado);
        expect((await leerPagosDeClases(A()))[0]?.monto).toBe(esperado);
        expect((await leerMovimientos(A()))[0]?.monto).toBe(esperado);
        expect(claseDe(respuesta).precio).toBe(esperado);
      },
    );

    it.each(['50', '50.00', '50.0'])(
      'el monto mostrado %s es el precio de S/ 50 y se acepta',
      async (montoMostrado) => {
        const clase = await autorizada();

        const respuesta = await cobrar(clase.id, cuerpoCobroDeClase(montoMostrado));

        expect(respuesta.status, `${montoMostrado}: ${respuesta.texto}`).toBe(201);
      },
    );

    // `montoCotizadoSchema` rechaza "0" con 400 (un monto debe ser mayor que 0), así que el menor monto válido que se prueba es 0.01.
    it.each(['0.01', '1', '49', '49.99', '50.01', '51', '500', '5000'])(
      'el monto mostrado %s no es el precio: 409 MONTO_CAMBIO con detalles.total "50.00", sin cobrar',
      async (montoMostrado) => {
        const clase = await autorizada();
        const antes = await instantaneaCompleta(ctx, esc);

        const respuesta = await cobrar(clase.id, cuerpoCobroDeClase(montoMostrado));

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'MONTO_CAMBIO']);
        expect(detallesDe(respuesta)['total']).toBe('50.00');
        expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      },
    );

    it('un precio de S/ 70 cambiado por una reprogramación no cambia el total: se cobra el precio autorizado', async () => {
      const clase = await autorizada({ precio: '70' });
      await ctx.http.post(
        `/api/clases-particulares/${clase.id}/reprogramacion`,
        {
          fecha: '2026-12-17',
          horaInicio: '16:00',
          duracionMinutos: 60,
          entrenadorId: esc.e.entrenadorA.id,
          motivo: 'La persona pidió otro horario',
        },
        { cookie: esc.cookies.admin },
      );

      const caro = await cobrar(clase.id, cuerpoCobroDeClase('50'));
      const justo = await cobrar(clase.id, cuerpoCobroDeClase('70'));

      expect([caro.status, codigoDe(caro)]).toEqual([409, 'MONTO_CAMBIO']);
      expect(detallesDe(caro)['total']).toBe('70.00');
      expect(justo.status, justo.texto).toBe(201);
      expect(pagoDeRespuesta(justo).monto).toBe('70.00');
    });

    it('no se aplica un código de descuento, un ajuste ni el cobro proporcional: nada del cuerpo cambia el monto', async () => {
      const clase = await autorizada();

      const conCodigo = await cobrar(clase.id, cuerpoCobroDeClase('45', { codigoDescuento: 'VERANO10' }));
      const ajustado = await cobrar(clase.id, cuerpoCobroDeClase('45', { montoAjustado: '45' }));

      expect([conCodigo.status, codigoDe(conCodigo)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([ajustado.status, codigoDe(ajustado)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await leerPagosDeClases(A())).toEqual([]);
    });
  });

  describe('criterio 20: el orden de los errores del cobro', () => {
    /** Un rechazo no escribe ni audita: la instantánea de todas las tablas y los archivos queda igual. */
    async function rechazado(
      respuesta: () => ReturnType<typeof cobrar>,
      esperado: [number, string],
    ): Promise<Awaited<ReturnType<typeof cobrar>>> {
      const antes = await instantaneaCompleta(ctx, esc);
      const resultado = await respuesta();
      expect([resultado.status, codigoDe(resultado)], resultado.texto).toEqual(esperado);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      return resultado;
    }

    it('401 antes que 404: sin sesión y con un id que no existe responde 401', async () => {
      // Sin cookie de verdad: `cobrar` con `undefined` activa el valor por omisión (la cookie de la secretaria).
      await rechazado(
        () => cobrarEnEfectivoApi(ctx, undefined, randomUUID(), cuerpoCobroDeClase('50')),
        [401, 'NO_AUTENTICADO'],
      );
    });

    it('404 antes que la clave: con un id que no existe y una clave ya usada por otro pago responde 404', async () => {
      const otra = await autorizada();
      const clave = randomUUID();
      await cobrar(otra.id, cuerpoCobroDeClase('50', { claveIdempotencia: clave }));

      await rechazado(
        () => cobrar(randomUUID(), cuerpoCobroDeClase('50', { claveIdempotencia: clave })),
        [404, 'NO_ENCONTRADO'],
      );
    });

    it('la clave antes que el estado: una clave de otro pago de la academia responde CLAVE_YA_USADA aunque la clase esté PAGADA, CREADA o CANCELADA', async () => {
      const otra = await autorizada({ horaInicio: '08:00' });
      const clave = randomUUID();
      await cobrar(otra.id, cuerpoCobroDeClase('50', { claveIdempotencia: clave }));
      const pagada = await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '09:00' });
      const creada = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '12:00' });
      const cancelada = await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '14:00' });

      for (const clase of [pagada, creada, cancelada]) {
        await rechazado(
          () => cobrar(clase.id, cuerpoCobroDeClase('50', { claveIdempotencia: clave })),
          [409, 'CLAVE_YA_USADA'],
        );
      }
    });

    it.each(['PAGADA', 'REALIZADA'] as const)(
      'una clase %s responde CLASE_PARTICULAR_YA_PAGADA, antes que el monto y que la caja (con el monto malo y la caja cerrada)',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });
        await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);

        const respuesta = await rechazado(
          () => cobrar(clase.id, cuerpoCobroDeClase('1')),
          [409, 'CLASE_PARTICULAR_YA_PAGADA'],
        );

        expect(detallesDe(respuesta)['estado']).toBe(estado);
      },
    );

    it.each(['CREADA', 'CANCELADA'] as const)(
      'una clase %s responde CLASE_PARTICULAR_NO_COBRABLE con detalles.estado, antes que el monto y que la caja (RN-13: solo se cobra lo autorizado)',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });
        await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);

        const respuesta = await rechazado(
          () => cobrar(clase.id, cuerpoCobroDeClase('1')),
          [409, 'CLASE_PARTICULAR_NO_COBRABLE'],
        );

        expect(detallesDe(respuesta)['estado']).toBe(estado);
      },
    );

    it('un pago pendiente de verificación responde PAGO_EN_VERIFICACION, antes que el monto y que la caja', async () => {
      const clase = await autorizada();
      await sembrarPagoDeClase(esc, clase);
      await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);

      await rechazado(() => cobrar(clase.id, cuerpoCobroDeClase('1')), [409, 'PAGO_EN_VERIFICACION']);
    });

    it('un pago rechazado no impide cobrar: la clase vuelve a «por cobrar» y se cobra en efectivo', async () => {
      const clase = await autorizada();
      await sembrarPagoDeClase(esc, clase, { estado: 'RECHAZADO' });

      const respuesta = await cobrar(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerPagosDeClases(A())).map((p) => p.estado).sort()).toEqual(['CONFIRMADO', 'RECHAZADO']);
      await comprobarInvariantesDeClases(A());
    });

    it('el monto antes que la caja: con el monto malo y la caja cerrada responde MONTO_CAMBIO', async () => {
      const clase = await autorizada();
      await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);

      await rechazado(() => cobrar(clase.id, cuerpoCobroDeClase('49')), [409, 'MONTO_CAMBIO']);
    });

    it('la caja al final: sin caja abierta, SIN_CAJA_ABIERTA; con la caja abierta de ayer, CAJA_DE_OTRO_DIA; y no queda pago, movimiento, ticket, clase PAGADA ni auditoría', async () => {
      const clase = await autorizada();
      await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);
      await rechazado(() => cobrar(clase.id), [409, 'SIN_CAJA_ABIERTA']);

      await dejarSoloLaCajaDe(esc, AYER_016);
      await rechazado(() => cobrar(clase.id), [409, 'CAJA_DE_OTRO_DIA']);

      expect((await leerClasePorId(A(), clase.id)).estado).toBe('AUTORIZADA');
      expect(await leerPagosDeClases(A())).toEqual([]);
      expect(await leerIngresosDeClases(A())).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toEqual([]);
    });

    it('un rechazo no gasta la clave: con la misma clave y el monto correcto después del 409 se cobra (201)', async () => {
      const clase = await autorizada();
      const clave = randomUUID();
      const mal = await cobrar(clase.id, { claveIdempotencia: clave, montoMostrado: '41' });

      const bien = await cobrar(clase.id, { claveIdempotencia: clave, montoMostrado: '50' });

      expect(codigoDe(mal)).toBe('MONTO_CAMBIO');
      expect(bien.status, bien.texto).toBe(201);
    });
  });

  describe('criterio 20: la clave', () => {
    it('la misma clave para la misma clase y el mismo monto responde 200 con el mismo { pago, claseParticular }, sin otro pago, movimiento ni auditoría', async () => {
      const clase = await autorizada();
      const cuerpo = cuerpoCobroDeClase('50');
      const primero = await cobrar(clase.id, cuerpo);
      const antes = await instantaneaCompleta(ctx, esc);

      const repetido = await cobrar(clase.id, { ...cuerpo, montoMostrado: '50.00' }, esc.cookies.admin);

      expect(primero.status, primero.texto).toBe(201);
      expect(repetido.status, repetido.texto).toBe(200);
      expect(repetido.body).toEqual(primero.body);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerPagosDeClases(A())).toHaveLength(1);
      expect(await leerMovimientos(A())).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toHaveLength(1);
    });

    it('aunque la caja ya esté cerrada, o sea de otro día, el reintento responde 200 (la clave se mira antes que el estado y que la caja)', async () => {
      const clase = await autorizada();
      const cuerpo = cuerpoCobroDeClase('50');
      const primero = await cobrar(clase.id, cuerpo);
      await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);
      const cerrada = await cobrar(clase.id, cuerpo);
      const manana = new Date('2026-11-12T15:00:00.000Z');
      const cookiesManana = sesionesEn(ctx, esc, manana);
      const otroDia = await cobrar(clase.id, cuerpo, cookiesManana.secretaria);

      expect(cerrada.status, cerrada.texto).toBe(200);
      expect(cerrada.body).toEqual(primero.body);
      expect(otroDia.status, otroDia.texto).toBe(200);
      expect(await leerPagosDeClases(A())).toHaveLength(1);
    });

    it('la misma clave con otro monto mostrado, con otra clase, o de un pago que no es en efectivo (un Yape pendiente) responde 409 CLAVE_YA_USADA, sin escribir', async () => {
      const una = await autorizada({ horaInicio: '08:00' });
      const otra = await autorizada({ horaInicio: '12:00' });
      const yape = await autorizada({ horaInicio: '14:00' });
      const claveDelYape = randomUUID();
      await sembrarPagoDeClase(esc, yape, { claveIdempotencia: claveDelYape });
      const cuerpo = cuerpoCobroDeClase('50');
      await cobrar(una.id, cuerpo);
      const antes = await instantaneaCompleta(ctx, esc);

      const otroMonto = await cobrar(una.id, { ...cuerpo, montoMostrado: '51' });
      const otraClase = await cobrar(otra.id, cuerpo);
      const delYape = await cobrar(otra.id, cuerpoCobroDeClase('50', { claveIdempotencia: claveDelYape }));

      for (const respuesta of [otroMonto, otraClase, delYape])
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('la misma clave en dos academias no choca: el mismo UUID cobra en A y en B', async () => {
      const deA = await autorizada();
      const deB = await sembrarClase(esc, { academia: 'B', estado: 'AUTORIZADA' });
      const cuerpo = cuerpoCobroDeClase('50');

      const a = await cobrar(deA.id, cuerpo);
      const b = await cobrar(deB.id, cuerpo, esc.cookies.secretariaB);

      expect(a.status, a.texto).toBe(201);
      expect(b.status, b.texto).toBe(201);
    });
  });

  describe('criterio 23: el cliente sigue siendo cliente', () => {
    it('cobrar a un CLIENTE no crea un usuario, no lo pasa a alumno, no genera su QR y no toca matrículas ni solicitudes', async () => {
      const cliente = await sembrarPersona(A(), { estado: 'CLIENTE' });
      const clase = await autorizada({ alumnoId: cliente.id });
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
      const usuariosAntes = (await leerUsuarios(A())).length;

      const respuesta = await cobrar(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerPersona(A(), cliente.id)).toMatchObject({ estado: 'CLIENTE', usuario_id: null, qr_token: null });
      expect((await leerUsuarios(A())).length).toBe(usuariosAntes);
      const despues = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
      for (const tabla of [
        'usuarios',
        'alumnos',
        'matriculas',
        'matricula_horarios',
        'solicitudes_inscripcion',
        'fichas_medicas',
        'consentimientos',
      ]) {
        expect(despues[tabla], `${tabla} no cambia`).toEqual(antes[tabla]);
      }
      expect(await leerAuditoriaDeAcademia(A(), 'USUARIO_CREADO')).toEqual([]);
    });

    it('un cliente cuyo DNI coincide con el de un usuario del personal se cobra con 201 (no hay cuenta que crear: no responde DNI_DEL_PERSONAL)', async () => {
      const cliente = await sembrarPersona(A(), { estado: 'CLIENTE', dni: esc.e.entrenadorA.dni });
      const clase = await autorizada({ alumnoId: cliente.id });

      const respuesta = await cobrar(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerPersona(A(), cliente.id)).toMatchObject({ estado: 'CLIENTE', usuario_id: null });
    });

    it.each(['ALUMNO_ACTIVO', 'ALUMNO_VENCIDO'] as const)(
      'cobrar a un %s no cambia su estado, su cuenta ni su QR',
      async (estado) => {
        const persona = await sembrarPersona(A(), { estado });
        const clase = await autorizada({ alumnoId: persona.id });
        const antes = await leerPersona(A(), persona.id);

        const respuesta = await cobrar(clase.id);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(await leerPersona(A(), persona.id)).toEqual(antes);
      },
    );
  });

  describe('criterio 24: la caja', () => {
    it('el detalle de la caja y su lista muestran el movimiento de concepto CLASE_PARTICULAR con la persona, el método y el monto', async () => {
      const persona = await sembrarPersona(A(), { nombres: 'Rocío', apellidos: 'Vega Díaz' });
      const clase = await autorizada({ alumnoId: persona.id });
      await cobrar(clase.id);

      const detalle = cajaDe(await ctx.http.get(`/api/cajas/${esc.cajaA}`, { cookie: esc.cookies.secretaria }));
      const actual = cajaDe(await ctx.http.get('/api/cajas/actual', { cookie: esc.cookies.secretaria }));

      for (const caja of [detalle, actual]) {
        expect(caja.movimientos).toHaveLength(1);
        expect(caja.movimientos[0]).toMatchObject({
          tipo: 'INGRESO',
          concepto: 'CLASE_PARTICULAR',
          metodo: 'EFECTIVO',
          monto: '50.00',
          alumno: { id: persona.id, nombres: 'Rocío', apellidos: 'Vega Díaz' },
        });
        expect(JSON.stringify(caja)).not.toContain(persona.dni);
      }
      const historial = await ctx.http.get('/api/cajas', { cookie: esc.cookies.admin });
      expect(historial.status, historial.texto).toBe(200);
      expect((await leerCajas(A())).map((c) => c.id)).toContain(esc.cajaA);
    });

    it('el PDF del cierre muestra «Clase particular» y no muestra el DNI de la persona', async () => {
      const persona = await sembrarPersona(A(), { nombres: 'Rocío', apellidos: 'Vega Díaz' });
      const clase = await autorizada({ alumnoId: persona.id });
      await cobrar(clase.id);
      const cierre = await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);

      const pdf = await ctx.http.get(rutaPdf(esc.cajaA, cierre.numero), { cookie: esc.cookies.admin });

      expect(pdf.status).toBe(200);
      const texto = extraerTextoPdf(pdf.cuerpo).texto;
      expect(texto).toContain('Clase particular');
      expect(texto).not.toContain(persona.dni);
    });

    it('el efectivo suma al esperado del cierre: dos cobros de S/ 50 y S/ 70 dejan el esperado en 100 + 50 + 70', async () => {
      const una = await autorizada({ horaInicio: '08:00' });
      const otra = await autorizada({ horaInicio: '12:00', precio: '70' });

      await cobrar(una.id);
      await cobrar(otra.id, cuerpoCobroDeClase('70'));

      const caja = cajaDe(await ctx.http.get('/api/cajas/actual', { cookie: esc.cookies.secretaria }));
      expect(caja.resumen.ingresos.efectivo).toBe('120.00');
      expect(caja.resumen.esperado.efectivo).toBe('220.00');
    });

    it('el cobro en el último milisegundo del día en Lima (23:59:59.999 del 11/11) entra a la caja de hoy; a la medianoche (00:00 del 12/11) responde CAJA_DE_OTRO_DIA', async () => {
      const antes = await autorizada({ horaInicio: '08:00' });
      const despues = await autorizada({ horaInicio: '12:00' });
      const ultimo = sesionesEn(ctx, esc, new Date('2026-11-12T04:59:59.999Z'));
      const aceptado = await cobrar(antes.id, cuerpoCobroDeClase('50'), ultimo.secretaria);
      const medianoche = sesionesEn(ctx, esc, new Date('2026-11-12T05:00:00.000Z'));

      const rechazado = await cobrar(despues.id, cuerpoCobroDeClase('50'), medianoche.secretaria);

      expect(aceptado.status, aceptado.texto).toBe(201);
      expect([rechazado.status, codigoDe(rechazado)], rechazado.texto).toEqual([409, 'CAJA_DE_OTRO_DIA']);
      expect((await leerClasePorId(A(), despues.id)).estado).toBe('AUTORIZADA');
    });
  });
});
