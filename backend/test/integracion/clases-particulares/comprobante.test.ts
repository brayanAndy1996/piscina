// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cerrarCajaDePrueba, enLima, leerMovimientos } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_CAJA_INGRESO,
  ACCION_PAGO_COMPROBANTE_REGISTRADO,
  ACCION_PAGO_REGISTRADO,
  AHORA_016,
  CLAVES_DE_LA_CLASE,
  CLAVES_DEL_PAGO,
  claseDe,
  codigoDe,
  cobrarEnEfectivoApi,
  comprobarInvariantesDeClases,
  cuerpoCobroDeClase,
  datosDeComprobanteDeClase,
  detallesDe,
  type Escenario016,
  HOY_016,
  instantaneaCompleta,
  leerClasePorId,
  leerPagosDeClases,
  leerPersona,
  type OpcionesDelComprobanteDeClase,
  pagoDeRespuesta,
  prepararEscenarioDe016,
  sembrarClase,
  sembrarPagoDeClase,
  sembrarPersona,
  sesionesEn,
  subirComprobanteDeClase,
} from '../../utilidades/escenario-clases-particulares';
import { normalizadoDeReferencia, sembrarEnVerificacion } from '../../utilidades/escenario-pagos-007b';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { archivosBajo, FIRMA_JPEG, jpeg, leerArchivoDeClave, metadatosDe } from '../../utilidades/inscripciones-005b';

// Criterio 21 (crítico, HU-24, HU-08, RN-04, D-04, DR-8): `PUT /api/clases-particulares/{id}/comprobante`, con la imagen como cuerpo binario y los datos en `X-Pago-Datos` (`datosComprobanteSchema` de la 007b: `{ claveIdempotencia, metodo, numeroOperacion, monto, fechaOperacion }`), crea el pago `PENDIENTE_VERIFICACION` con `registrado_por` el actor, el número escrito y el normalizado, la fecha y la clave del
// comprobante. No toca la caja (D-04) ni el estado de la clase. Responde 201 con `{ pago, claseParticular }`; la misma clave con los mismos datos, 200 (el archivo nuevo se borra). Reglas del criterio 7 de 010 (orden antes de leer el cuerpo —en `comprobante-orden.test.ts`—, tipo y tamaño, cabecera, imagen recodificada sin metadatos con la clave `academias/{academiaId}/pagos/{pagoId}/comprobante-{uuid}.jpg` y
// guardada antes de la transacción, borrado si la transacción rechaza y relectura con `FOR SHARE` si la confirmación es incierta —en `comprobante-incierta.test.ts`—). Errores en el orden del criterio 20 hasta `PAGO_EN_VERIFICACION`, y después: `monto` distinto del precio, 409 `MONTO_DISTINTO` con `detalles.total`; `fechaOperacion` posterior a hoy en Lima o anterior al día de Lima en que se creó la clase, 409
// `FECHA_OPERACION_NO_VALIDA`; número de operación de un pago abierto de la academia con el mismo método (normalizado, también de una solicitud o una renovación), 409 `NUMERO_OPERACION_YA_USADO`. Audita `PAGO_COMPROBANTE_REGISTRADO`. Ningún rechazo escribe, audita ni deja archivo.
// Lecturas estrictas elegidas: (1) «el número escrito» es el de la persona recortado y «el normalizado» el de la definición de la 007 (`normalizadoDeReferencia`); (2) «abierto» es `PENDIENTE_VERIFICACION` o `CONFIRMADO` (un `RECHAZADO` se puede volver a usar, y otro método u otra academia no cuentan); (3) el orden de los tres últimos 409 es el de la spec: el monto, la fecha y el número; (4) la clase de la prueba se creó el 10/11 a las 10:00 de Lima, así que
// la fecha de la operación puede ser el 10/11 o el 11/11 (hoy); (5) el 200 de la repetición lleva el mismo `{ pago, claseParticular }` que el 201; (6) «el día de Lima en que se creó» se prueba con una clase creada el 10/11 a las 22:00 de Lima (el 11/11 en UTC): el 10/11 vale y el 9/11 no.

describe('Yape o transferencia en recepción para una clase particular (criterio 21)', () => {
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
  const autorizada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'AUTORIZADA', ...sobre });
  const subir = (
    claseId: string,
    datos: Objeto | string | readonly string[] | null | undefined = undefined,
    extra: Omit<OpcionesDelComprobanteDeClase, 'cookie' | 'datos'> = {},
    cookie: string | undefined = esc.cookies.secretaria,
  ) =>
    subirComprobanteDeClase(ctx, claseId, {
      cookie,
      datos: datos === undefined ? datosDeComprobanteDeClase() : datos,
      plazoMs: 25_000,
      ...extra,
    });
  const archivos = () => archivosBajo(ctx.raiz);

  async function rechazado(hacer: () => Promise<RespuestaApi>, esperado: [number, string]): Promise<RespuestaApi> {
    const antes = await instantaneaCompleta(ctx, esc);
    const respuesta = await hacer();
    expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual(esperado);
    expect(await instantaneaCompleta(ctx, esc), 'un rechazo cambió la base, un archivo o la auditoría').toBe(antes);
    return respuesta;
  }

  describe('el registro correcto', () => {
    it.each([
      ['YAPE', 'la secretaria', 'secretaria', 'secretariaA'],
      ['TRANSFERENCIA', 'el administrador', 'admin', 'adminA'],
      ['YAPE', 'la otra secretaria', 'secretaria2', 'secretariaA2'],
    ] as const)(
      '%s por %s: 201 con { pago, claseParticular }; el pago queda PENDIENTE_VERIFICACION y la clase sigue AUTORIZADA',
      async (metodo, _quien, cookie, usuario) => {
        const clase = await autorizada();
        const datos = datosDeComprobanteDeClase({
          metodo,
          numeroOperacion: '  ab-0012 ',
          fechaOperacion: '2026-11-10',
        });

        const respuesta = await subir(clase.id, datos, {}, esc.cookies[cookie]);

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(['claseParticular', 'pago']);
        const pago = pagoDeRespuesta(respuesta);
        expect(Object.keys(pago).sort()).toEqual(CLAVES_DEL_PAGO);
        expect(pago).toMatchObject({
          estado: 'PENDIENTE_VERIFICACION',
          metodo,
          concepto: 'CLASE_PARTICULAR',
          monto: '50.00',
          numeroOperacion: 'ab-0012',
          fechaOperacion: '2026-11-10',
          verificadoEn: null,
          motivoRechazo: null,
          numeroTicket: null,
        });
        const resultado = claseDe(respuesta);
        expect(Object.keys(resultado).sort()).toEqual(CLAVES_DE_LA_CLASE);
        expect(resultado).toMatchObject({
          id: clase.id,
          estado: 'AUTORIZADA',
          ultimoPago: {
            id: pago.id,
            estado: 'PENDIENTE_VERIFICACION',
            metodo,
            monto: '50.00',
            numeroTicket: null,
            motivoRechazo: null,
          },
        });
        expect(respuesta.texto, 'la respuesta no lleva la clave del archivo').not.toContain('comprobante-');
        const fila = (await leerPagosDeClases(A())).find((p) => p.id === pago.id);
        expect(fila).toMatchObject({
          alumno_id: clase.alumnoId,
          matricula_id: null,
          clase_particular_id: clase.id,
          concepto: 'CLASE_PARTICULAR',
          metodo,
          estado: 'PENDIENTE_VERIFICACION',
          monto: '50.00',
          numero_operacion: 'ab-0012',
          numero_operacion_normalizado: normalizadoDeReferencia('  ab-0012 '),
          fecha_operacion: '2026-11-10',
          registrado_por: esc.e[usuario].id,
          verificado_por: null,
          verificado_en: null,
          numero_ticket: null,
          clave_idempotencia: datos['claveIdempotencia'],
        });
        expect(fila?.registrado_en.getTime()).toBe(AHORA_016.getTime());
        expect(fila?.comprobante_clave).toMatch(
          new RegExp(`^academias/${A()}/pagos/${pago.id}/comprobante-[0-9a-f-]{36}\\.jpg$`),
        );
        expect(archivos()).toEqual([fila?.comprobante_clave]);
        await comprobarInvariantesDeClases(A());
      },
    );

    it('no toca la caja (D-04), el estado de la clase, la persona ni la cuenta: sin movimiento, sin ticket, sin PAGO_REGISTRADO ni CAJA_INGRESO_REGISTRADO, sin correo', async () => {
      const persona = await sembrarPersona(A(), { estado: 'CLIENTE' });
      const clase = await autorizada({ alumnoId: persona.id });
      const claseAntes = await leerClasePorId(A(), clase.id);

      const respuesta = await subir(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await leerMovimientos(A())).toEqual([]);
      expect(await leerClasePorId(A(), clase.id)).toEqual(claseAntes);
      expect(await leerPersona(A(), persona.id)).toMatchObject({ estado: 'CLIENTE', usuario_id: null, qr_token: null });
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_REGISTRADO)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_CAJA_INGRESO)).toEqual([]);
      expect(await leerAuditoriaDeAcademia(A(), 'USUARIO_CREADO')).toEqual([]);
      expect(ctx.correo.mensajes).toEqual([]);
    });

    it('audita PAGO_COMPROBANTE_REGISTRADO una vez (entidad pago, el actor), sin el DNI de la persona ni la clave del archivo', async () => {
      const persona = await sembrarPersona(A());
      const clase = await autorizada({ alumnoId: persona.id });

      const respuesta = await subir(clase.id);

      const filas = await leerAuditoriaDeAcademia(A(), ACCION_PAGO_COMPROBANTE_REGISTRADO);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'pago',
        entidad_id: pagoDeRespuesta(respuesta).id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
      });
      expect(JSON.stringify(filas[0])).not.toContain(persona.dni);
      expect(JSON.stringify(filas[0])).not.toContain('comprobante-');
    });

    it('se registra con la caja cerrada (el Yape no necesita caja hasta que se verifica)', async () => {
      const clase = await autorizada();
      await cerrarCajaDePrueba(A(), esc.cajaA, esc.e.secretariaA.id);

      const respuesta = await subir(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('se registra aunque la clase ya haya pasado o su entrenador esté inactivo (DR-8)', async () => {
      const pasada = await autorizada({ fecha: '2026-11-05', horaInicio: '09:00' });

      const respuesta = await subir(pasada.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('un comprobante después de uno rechazado se acepta (el rechazado no es abierto): la clase queda con los dos pagos y el último es el pendiente', async () => {
      const clase = await autorizada();
      await sembrarPagoDeClase(esc, clase, { estado: 'RECHAZADO', registradoEn: enLima(HOY_016, '08:00') });

      const respuesta = await subir(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(claseDe(respuesta).ultimoPago).toMatchObject({
        id: pagoDeRespuesta(respuesta).id,
        estado: 'PENDIENTE_VERIFICACION',
      });
      expect((await leerPagosDeClases(A())).map((p) => p.estado).sort()).toEqual([
        'PENDIENTE_VERIFICACION',
        'RECHAZADO',
      ]);
    });

    it('el archivo guardado es un JPEG de hasta 2000 píxeles sin EXIF, GPS ni comentarios (una foto de 3000 × 1500 con GPS y un texto marcado)', async () => {
      const clase = await autorizada();
      const original = await jpeg(3000, 1500, { gps: true, orientacion: 1, comentario: 'SECRETO-016A' });
      expect(original.includes('SECRETO-016A')).toBe(true);

      const respuesta = await subir(clase.id, undefined, { cuerpo: original, tipo: 'image/jpeg' });

      expect(respuesta.status, respuesta.texto).toBe(201);
      const clave = (await leerPagosDeClases(A()))[0]?.comprobante_clave as string;
      const guardado = leerArchivoDeClave(ctx.raiz, clave);
      const metadatos = await metadatosDe(guardado);
      expect(metadatos.format).toBe('jpeg');
      expect(Math.max(metadatos.width ?? 0, metadatos.height ?? 0)).toBe(2000);
      expect(metadatos.exif, 'sin EXIF').toBeUndefined();
      expect(guardado.includes('SECRETO-016A'), 'sin el comentario').toBe(false);
      expect(guardado.subarray(0, 3).equals(FIRMA_JPEG)).toBe(true);
    });

    it('un PNG se guarda recodificado como JPEG con la extensión .jpg', async () => {
      const clase = await autorizada();

      const respuesta = await subir(clase.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      const clave = (await leerPagosDeClases(A()))[0]?.comprobante_clave as string;
      expect(clave.endsWith('.jpg')).toBe(true);
      expect((await metadatosDe(leerArchivoDeClave(ctx.raiz, clave))).format).toBe('jpeg');
    });

    it('un archivo que dice ser imagen y no lo es responde 400 IMAGEN_NO_VALIDA, sin escribir ni guardar nada', async () => {
      const clase = await autorizada();

      await rechazado(
        () =>
          subir(clase.id, undefined, {
            cuerpo: Buffer.concat([FIRMA_JPEG, Buffer.from('basura')]),
            tipo: 'image/jpeg',
          }),
        [400, 'IMAGEN_NO_VALIDA'],
      );
    });
  });

  describe('la clave de idempotencia', () => {
    it('la misma clave con los mismos datos responde 200 con el mismo { pago, claseParticular }, sin otro pago ni otro archivo (el nuevo se borra)', async () => {
      const clase = await autorizada();
      const datos = datosDeComprobanteDeClase();
      const primero = await subir(clase.id, datos);
      const antes = await instantaneaCompleta(ctx, esc);

      const repetido = await subir(clase.id, datos, {}, esc.cookies.admin);

      expect(primero.status, primero.texto).toBe(201);
      expect(repetido.status, repetido.texto).toBe(200);
      expect(repetido.body).toEqual(primero.body);
      expect(await leerPagosDeClases(A())).toHaveLength(1);
      expect(archivos()).toHaveLength(1);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
      expect(await leerAuditoriaDeAcademia(A(), ACCION_PAGO_COMPROBANTE_REGISTRADO)).toHaveLength(1);
    });

    it('la misma clave con otros datos (otro número, otro monto o otra clase) responde 409 CLAVE_YA_USADA y no deja archivo nuevo', async () => {
      const una = await autorizada({ horaInicio: '08:00' });
      const otra = await autorizada({ horaInicio: '12:00' });
      const datos = datosDeComprobanteDeClase();
      await subir(una.id, datos);
      const antes = await instantaneaCompleta(ctx, esc);

      const otroNumero = await subir(una.id, { ...datos, numeroOperacion: '9998887' });
      const otraClase = await subir(otra.id, datos);

      for (const respuesta of [otroNumero, otraClase])
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'CLAVE_YA_USADA']);
      expect(await instantaneaCompleta(ctx, esc)).toBe(antes);
    });

    it('la clave del cobro en efectivo de otra clase tampoco sirve para un comprobante: 409 CLAVE_YA_USADA', async () => {
      const una = await autorizada({ horaInicio: '08:00' });
      const otra = await autorizada({ horaInicio: '12:00' });
      const clave = randomUUID();
      await cobrarEnEfectivoApi(
        ctx,
        esc.cookies.secretaria,
        una.id,
        cuerpoCobroDeClase('50', { claveIdempotencia: clave }),
      );

      await rechazado(
        () => subir(otra.id, datosDeComprobanteDeClase({ claveIdempotencia: clave })),
        [409, 'CLAVE_YA_USADA'],
      );
    });
  });

  describe('los errores, en el orden del cobro', () => {
    it('404 antes que la clave y que el estado: un id que no existe responde 404 NO_ENCONTRADO sin dejar archivo', async () => {
      await rechazado(() => subir(randomUUID()), [404, 'NO_ENCONTRADO']);
    });

    it('la clave antes que el estado: la clave de otro pago responde CLAVE_YA_USADA aunque la clase esté PAGADA, CREADA o CANCELADA', async () => {
      const otra = await autorizada({ horaInicio: '08:00' });
      const datos = datosDeComprobanteDeClase();
      await subir(otra.id, datos);
      const pagada = await sembrarClase(esc, { estado: 'PAGADA', horaInicio: '09:00' });
      const creada = await sembrarClase(esc, { estado: 'CREADA', horaInicio: '12:00' });
      const cancelada = await sembrarClase(esc, { estado: 'CANCELADA', horaInicio: '14:00' });

      for (const clase of [pagada, creada, cancelada])
        await rechazado(() => subir(clase.id, datos), [409, 'CLAVE_YA_USADA']);
    });

    it.each(['PAGADA', 'REALIZADA'] as const)(
      'una clase %s responde 409 CLASE_PARTICULAR_YA_PAGADA, antes que el monto, la fecha y el número',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });

        const respuesta = await rechazado(
          () => subir(clase.id, datosDeComprobanteDeClase({ monto: '1.00', fechaOperacion: '2026-11-01' })),
          [409, 'CLASE_PARTICULAR_YA_PAGADA'],
        );

        expect(detallesDe(respuesta)['estado']).toBe(estado);
      },
    );

    it.each(['CREADA', 'CANCELADA'] as const)(
      'una clase %s responde 409 CLASE_PARTICULAR_NO_COBRABLE con detalles.estado (RN-13: solo se cobra lo autorizado)',
      async (estado) => {
        const clase = await sembrarClase(esc, { estado });

        const respuesta = await rechazado(
          () => subir(clase.id, datosDeComprobanteDeClase({ monto: '1.00' })),
          [409, 'CLASE_PARTICULAR_NO_COBRABLE'],
        );

        expect(detallesDe(respuesta)['estado']).toBe(estado);
      },
    );

    it('un pago pendiente responde 409 PAGO_EN_VERIFICACION, antes que el monto, la fecha y el número', async () => {
      const clase = await autorizada();
      await sembrarPagoDeClase(esc, clase);

      await rechazado(
        () => subir(clase.id, datosDeComprobanteDeClase({ monto: '1.00', fechaOperacion: '2026-11-01' })),
        [409, 'PAGO_EN_VERIFICACION'],
      );
    });

    it.each(['0.50', '1', '49.99', '50.01', '51', '500'])(
      'un monto de %s distinto del precio de S/ 50 responde 409 MONTO_DISTINTO con detalles.total "50.00"',
      async (monto) => {
        const clase = await autorizada();

        const respuesta = await rechazado(
          () => subir(clase.id, datosDeComprobanteDeClase({ monto })),
          [409, 'MONTO_DISTINTO'],
        );

        expect(detallesDe(respuesta)['total']).toBe('50.00');
      },
    );

    it.each(['50', '50.0', '50.00'])('el monto %s es el precio y se acepta', async (monto) => {
      const clase = await autorizada();

      const respuesta = await subir(clase.id, datosDeComprobanteDeClase({ monto }));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(pagoDeRespuesta(respuesta).monto).toBe('50.00');
    });

    it('el monto antes que la fecha y el número: con un monto malo, una fecha mala y un número usado responde MONTO_DISTINTO', async () => {
      const otra = await autorizada({ horaInicio: '08:00' });
      await sembrarPagoDeClase(esc, otra, { numeroOperacion: '7771234' });
      const clase = await autorizada({ horaInicio: '12:00' });

      await rechazado(
        () =>
          subir(
            clase.id,
            datosDeComprobanteDeClase({ monto: '10.00', fechaOperacion: '2026-11-20', numeroOperacion: '7771234' }),
          ),
        [409, 'MONTO_DISTINTO'],
      );
    });

    it('la fecha antes que el número: con una fecha mala y un número usado responde FECHA_OPERACION_NO_VALIDA', async () => {
      const otra = await autorizada({ horaInicio: '08:00' });
      await sembrarPagoDeClase(esc, otra, { numeroOperacion: '7771234' });
      const clase = await autorizada({ horaInicio: '12:00' });

      await rechazado(
        () => subir(clase.id, datosDeComprobanteDeClase({ fechaOperacion: '2026-11-12', numeroOperacion: '7771234' })),
        [409, 'FECHA_OPERACION_NO_VALIDA'],
      );
    });
  });

  describe('la fecha de la operación', () => {
    it('hoy y el día en que se creó la clase se aceptan; el día anterior a su creación y mañana responden 409 FECHA_OPERACION_NO_VALIDA', async () => {
      const clase = await autorizada();
      const buenas = [HOY_016, '2026-11-10'];
      const malas = ['2026-11-09', '2026-11-12', '2026-12-31', '2026-01-01'];

      for (const fechaOperacion of malas) {
        await rechazado(
          () => subir(clase.id, datosDeComprobanteDeClase({ fechaOperacion })),
          [409, 'FECHA_OPERACION_NO_VALIDA'],
        );
      }
      for (const fechaOperacion of buenas) {
        const otra = await autorizada({ horaInicio: fechaOperacion === HOY_016 ? '12:00' : '14:00' });
        const respuesta = await subir(otra.id, datosDeComprobanteDeClase({ fechaOperacion }));
        expect(respuesta.status, `${fechaOperacion}: ${respuesta.texto}`).toBe(201);
      }
    });

    it('«el día de Lima en que se creó» no es el día en UTC: una clase creada el 10/11 a las 22:00 de Lima (el 11/11 en UTC) admite el 10/11 y no el 9/11', async () => {
      const clase = await autorizada({ creadaEn: enLima('2026-11-10', '22:00') });
      const otra = await autorizada({ creadaEn: enLima('2026-11-10', '22:00'), horaInicio: '12:00' });

      const mala = await rechazado(
        () => subir(clase.id, datosDeComprobanteDeClase({ fechaOperacion: '2026-11-09' })),
        [409, 'FECHA_OPERACION_NO_VALIDA'],
      );
      const buena = await subir(otra.id, datosDeComprobanteDeClase({ fechaOperacion: '2026-11-10' }));

      expect(mala.status).toBe(409);
      expect(buena.status, buena.texto).toBe(201);
    });

    it('«hoy» es el día de Lima: a las 23:59:59.999 del 11/11 en Lima el 12/11 es mañana, y a las 00:00 del 12/11 es hoy', async () => {
      const una = await autorizada({ horaInicio: '08:00' });
      const otra = await autorizada({ horaInicio: '12:00' });
      const ultimo = sesionesEn(ctx, esc, new Date('2026-11-12T04:59:59.999Z'));
      const manana = await subir(
        una.id,
        datosDeComprobanteDeClase({ fechaOperacion: '2026-11-12' }),
        {},
        ultimo.secretaria,
      );
      const medianoche = sesionesEn(ctx, esc, new Date('2026-11-12T05:00:00.000Z'));

      const hoy = await subir(
        otra.id,
        datosDeComprobanteDeClase({ fechaOperacion: '2026-11-12' }),
        {},
        medianoche.secretaria,
      );

      expect([manana.status, codigoDe(manana)], manana.texto).toEqual([409, 'FECHA_OPERACION_NO_VALIDA']);
      expect(hoy.status, hoy.texto).toBe(201);
    });
  });

  describe('el número de operación', () => {
    it('el número de un pago abierto de la academia con el mismo método responde 409 NUMERO_OPERACION_YA_USADO, también con espacios, ceros, guiones y otra mayúscula', async () => {
      const otra = await autorizada({ horaInicio: '08:00' });
      await sembrarPagoDeClase(esc, otra, { numeroOperacion: 'AB12345' });
      const clase = await autorizada({ horaInicio: '12:00' });

      for (const escrito of ['AB12345', 'ab12345', ' ab-12345 ', 'AB 123 45', '0AB12345']) {
        await rechazado(
          () => subir(clase.id, datosDeComprobanteDeClase({ numeroOperacion: escrito })),
          [409, 'NUMERO_OPERACION_YA_USADO'],
        );
      }
    });

    it.each([
      ['  00012 345 ', '12345'],
      ['0001-2345', '12345'],
      ['ab-01', 'AB01'],
    ])('el número escrito «%s» y el escrito «%s» son el mismo número normalizado', async (uno, otro) => {
      const primera = await autorizada({ horaInicio: '08:00' });
      const segunda = await autorizada({ horaInicio: '12:00' });
      await subir(primera.id, datosDeComprobanteDeClase({ numeroOperacion: uno }));

      await rechazado(
        () => subir(segunda.id, datosDeComprobanteDeClase({ numeroOperacion: otro })),
        [409, 'NUMERO_OPERACION_YA_USADO'],
      );
    });

    it('el número del pago pendiente de una solicitud de inscripción (o de una renovación) también cuenta', async () => {
      await sembrarEnVerificacion(esc.e, { numeroOperacion: '9087654321' });
      const clase = await autorizada();

      await rechazado(
        () => subir(clase.id, datosDeComprobanteDeClase({ numeroOperacion: '9087654321' })),
        [409, 'NUMERO_OPERACION_YA_USADO'],
      );
    });

    it('el mismo número con el otro método, el de un pago rechazado y el de otra academia se aceptan', async () => {
      const otra = await autorizada({ horaInicio: '08:00' });
      await sembrarPagoDeClase(esc, otra, { numeroOperacion: '4445556', metodo: 'YAPE' });
      const rechazada = await autorizada({ horaInicio: '10:00' });
      await sembrarPagoDeClase(esc, rechazada, { estado: 'RECHAZADO', numeroOperacion: '1112223' });
      const clase = await autorizada({ horaInicio: '12:00' });
      const otraClase = await autorizada({ horaInicio: '14:00' });
      const deB = await sembrarClase(esc, { academia: 'B', estado: 'AUTORIZADA' });

      const otroMetodo = await subir(
        clase.id,
        datosDeComprobanteDeClase({ numeroOperacion: '4445556', metodo: 'TRANSFERENCIA' }),
      );
      const delRechazado = await subir(otraClase.id, datosDeComprobanteDeClase({ numeroOperacion: '1112223' }));
      const enB = await subir(
        deB.id,
        datosDeComprobanteDeClase({ numeroOperacion: '4445556' }),
        {},
        esc.cookies.secretariaB,
      );

      for (const respuesta of [otroMetodo, delRechazado, enB]) expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('un número de operación que no cumple el formato (con símbolos, vacío o de más de 40 caracteres) responde 400 SOLICITUD_INVALIDA', async () => {
      const clase = await autorizada();

      for (const numeroOperacion of ['12$45', '', ' ', 'x'.repeat(41)]) {
        await rechazado(
          () => subir(clase.id, datosDeComprobanteDeClase({ numeroOperacion })),
          [400, 'SOLICITUD_INVALIDA'],
        );
      }
    });
  });
});
