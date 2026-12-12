// spec: 023-yape-recepcion-datos-pago (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AHORA_007,
  codigoDeRespuesta,
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  exigirRutasDePagos,
  sembrarCobrable,
} from '../../utilidades/escenario-pagos';
import {
  datosDeComprobante,
  instantaneaConArchivos,
  jsonAscii,
  sembrarEnVerificacion,
  sembrarRechazada,
} from '../../utilidades/escenario-pagos-007b';
import { exigirRutaDe023a, MB5, registrar } from '../../utilidades/escenario-recepcion-023';
import { camposConError, llenarClase, type RespuestaApi } from '../../utilidades/inscripciones';
import {
  type AppConAlmacen,
  archivosBajo,
  crearAppConAlmacen,
  exigirAlmacen,
  FIRMA_JPEG,
  jpeg,
  png,
} from '../../utilidades/inscripciones-005b';
import { leerPagos } from '../../utilidades/pagos';

// Criterio 4 (crítico, D-21; criterio 34 de 005): el lector binario de la ruta, en orden y antes de buscar la solicitud: un tipo distinto de `image/jpeg` o `image/png`, o un `Content-Encoding` que no sea `identity`, responde 400 `IMAGEN_NO_VALIDA` sin
// leer; un `Content-Length` mayor que 5 242 880 bytes, o un cuerpo sin largo que pasa ese límite, responde 413 `CARGA_EXCESIVA`. Exactamente 5 242 880 bytes sigue adelante.
// Criterio 5 (crítico, criterios 36 a 38 de 007): `X-Pago-Datos` es un JSON ASCII de hasta 1024 bytes que cumple `datosComprobanteSchema` (estricto). Sin la cabecera, repetida, con bytes fuera de ASCII, demasiado larga o que no es JSON: 400
// `SOLICITUD_INVALIDA`; un valor que no cumple el esquema (también `EFECTIVO`, un campo de más como `academiaId`, `registradoPor` o `estado`, o un número de operación que no se puede normalizar): 400 con `detalles.errores[].campo`. Se decide antes del 404 del `{id}`.
// Criterio 6 (crítico): el orden de las decisiones, después del middleware, el guard, el lector binario y `X-Pago-Datos`: (1) lectura corta: `bloquearActorVigente` (401), la solicitud (404), la clave de idempotencia (200 o 409), la fecha de la operación
// (400) y el estado (409); (2) la imagen (400 `IMAGEN_NO_VALIDA`) y el archivo guardado; (3) la transacción: el estado otra vez, el monto, el número de operación, tras un rechazo el cupo y el descuento. La primera que falla decide. Ninguna decisión de la lectura corta
// guarda un archivo; ningún rechazo escribe, audita ni deja un archivo.
// Lecturas estrictas elegidas: (1) «sin leer el cuerpo» es una petición que declara 5 MiB y envía unos cientos de bytes, con un plazo de 5 s; (2) el tipo (400) se decide antes que el tamaño (413) y los dos antes que `X-Pago-Datos` y que el id; (3) el orden
// entre la fecha y el estado es el de la spec (la fecha, 400, va antes que el estado, 409); (4) el exacto límite de 5 242 880 bytes se prueba con un cuerpo que empieza con la firma de JPEG y no es una imagen: no se rechaza por tamaño, sino después por no ser una
// imagen (400 `IMAGEN_NO_VALIDA`); (5) el exacto límite de 1024 bytes de la cabecera se prueba con espacios dentro del JSON.

const SIN_ESPERAR = { largoDeclarado: MB5, plazoMs: 5000 } as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

describe('el lector binario, X-Pago-Datos y el orden de las decisiones del registro por recepción (criterios 4 a 6)', () => {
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

  const snapshot = () => instantaneaConArchivos(ctx, e);
  const secretaria = (
    solicitudId: string,
    sobre: Record<string, unknown> = {},
    extra: Parameters<typeof registrar>[4] = {},
    cookie: string = cookies.secretaria,
  ) => registrar(ctx, cookie, solicitudId, sobre, extra);

  /** Una petición que debe rechazarse con ese estado y ese código, sin cambiar nada (ni pagos, ni auditoría, ni archivos). */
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

  describe('criterio 4: el lector binario', () => {
    it.each([
      ['image/gif', { tipo: 'image/gif' }],
      ['image/webp', { tipo: 'image/webp' }],
      ['image/jpg', { tipo: 'image/jpg' }],
      ['text/plain', { tipo: 'text/plain' }],
      ['application/octet-stream', { tipo: 'application/octet-stream' }],
      ['sin Content-Type', { tipo: null }],
      ['una codificación gzip', { codificacion: 'gzip' }],
      ['una codificación br', { codificacion: 'br' }],
      ['una codificación deflate', { codificacion: 'deflate' }],
    ] as const)(
      '%s responde 400 IMAGEN_NO_VALIDA sin leer el cuerpo (5 MiB declarados), antes que X-Pago-Datos y que el id',
      async (_nombre, opcion) => {
        const cliente = await sembrarCobrable(e);

        await rechazada(
          () => secretaria(cliente.solicitudId, {}, { ...SIN_ESPERAR, ...opcion }),
          [400, 'IMAGEN_NO_VALIDA'],
          'con una solicitud real',
        );
        await rechazada(
          () => secretaria(INEXISTENTE, {}, { ...SIN_ESPERAR, ...opcion, datos: null }),
          [400, 'IMAGEN_NO_VALIDA'],
          'sin cabecera de datos y con un id que no existe',
        );
      },
    );

    it('el tipo se decide antes que el tamaño: un tipo malo con 5 MiB + 1 declarados o con un cuerpo de 6 MiB responde 400, no 413', async () => {
      const cliente = await sembrarCobrable(e);
      const enorme = Buffer.concat([FIRMA_JPEG, Buffer.alloc(6 * 1024 * 1024)]);

      await rechazada(
        () => secretaria(cliente.solicitudId, {}, { largoDeclarado: MB5 + 1, plazoMs: 5000, tipo: 'image/gif' }),
        [400, 'IMAGEN_NO_VALIDA'],
        '5 MiB + 1 declarados',
      );
      await rechazada(
        () => secretaria(cliente.solicitudId, {}, { cuerpo: enorme, tipo: 'image/gif' }),
        [400, 'IMAGEN_NO_VALIDA'],
        'cuerpo de 6 MiB',
      );
    });

    it.each([
      ['identity', { codificacion: 'identity' }],
      ['IMAGE/PNG en mayúsculas', { tipo: 'IMAGE/PNG' }],
      ['image/png con parámetros', { tipo: 'image/png; charset=binary' }],
    ] as const)('un tipo o codificación aceptable (%s) pasa el lector: 201', async (_nombre, opcion) => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await secretaria(cliente.solicitudId, {}, opcion);

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('un JPEG real con image/jpeg pasa el lector: 201', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await secretaria(cliente.solicitudId, {}, { cuerpo: await jpeg(300, 200), tipo: 'image/jpeg' });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it.each([
      ['5 MiB + 1 declarados con image/jpeg', { largoDeclarado: MB5 + 1, plazoMs: 5000, tipo: 'image/jpeg' }],
      ['5 MiB + 1 declarados con image/png', { largoDeclarado: MB5 + 1, plazoMs: 5000, tipo: 'image/png' }],
      ['10 MiB declarados', { largoDeclarado: 2 * MB5, plazoMs: 5000, tipo: 'image/png' }],
    ] as const)(
      '%s responde 413 CARGA_EXCESIVA sin leer el cuerpo, antes que X-Pago-Datos y que el id',
      async (_nombre, opcion) => {
        const cliente = await sembrarCobrable(e);

        await rechazada(
          () => secretaria(cliente.solicitudId, {}, opcion),
          [413, 'CARGA_EXCESIVA'],
          'con una solicitud real',
        );
        await rechazada(
          () => secretaria(INEXISTENTE, {}, { ...opcion, datos: '{' }),
          [413, 'CARGA_EXCESIVA'],
          'con datos inválidos y un id que no existe',
        );
      },
    );

    it('un cuerpo real de 5 242 881 bytes responde 413 CARGA_EXCESIVA y no cambia nada', async () => {
      const cliente = await sembrarCobrable(e);
      const cuerpo = Buffer.concat([FIRMA_JPEG, Buffer.alloc(MB5 + 1 - FIRMA_JPEG.length)]);

      await rechazada(
        () => secretaria(cliente.solicitudId, {}, { cuerpo, tipo: 'image/jpeg' }),
        [413, 'CARGA_EXCESIVA'],
      );
    });

    it('sin Content-Length (cuerpo troceado) que pasa de 5 MiB, la lectura se corta y responde 413', async () => {
      const cliente = await sembrarCobrable(e);
      const cuerpo = Buffer.concat([FIRMA_JPEG, Buffer.alloc(6 * 1024 * 1024)]);

      await rechazada(
        () => secretaria(cliente.solicitudId, {}, { cuerpo, tipo: 'image/jpeg', troceado: true }),
        [413, 'CARGA_EXCESIVA'],
      );
    });

    it('un cuerpo de exactamente 5 242 880 bytes no se rechaza por tamaño: pasa a las demás comprobaciones (400 IMAGEN_NO_VALIDA por no ser una imagen, no 413)', async () => {
      const cliente = await sembrarCobrable(e);
      const cuerpo = Buffer.concat([FIRMA_JPEG, Buffer.alloc(MB5 - FIRMA_JPEG.length)]);
      expect(cuerpo.length).toBe(5_242_880);

      await rechazada(
        () => secretaria(cliente.solicitudId, {}, { cuerpo, tipo: 'image/jpeg' }),
        [400, 'IMAGEN_NO_VALIDA'],
      );
      await rechazada(
        () => secretaria(cliente.solicitudId, {}, { cuerpo, tipo: 'image/jpeg', troceado: true }),
        [400, 'IMAGEN_NO_VALIDA'],
        'troceado',
      );
    });

    it('las dos rutas con permiso (ADMIN y SECRETARIA) pasan por el mismo lector: el 413 y el 400 son los mismos', async () => {
      const cliente = await sembrarCobrable(e);

      for (const cookie of [cookies.admin, cookies.secretaria]) {
        await rechazada(
          () => secretaria(cliente.solicitudId, {}, { largoDeclarado: MB5 + 1, plazoMs: 5000 }, cookie),
          [413, 'CARGA_EXCESIVA'],
        );
        await rechazada(
          () => secretaria(cliente.solicitudId, {}, { ...SIN_ESPERAR, tipo: 'image/gif' }, cookie),
          [400, 'IMAGEN_NO_VALIDA'],
        );
      }
    });
  });

  describe('criterio 5: X-Pago-Datos', () => {
    const valida = () => datosDeComprobante();
    /** Un JSON válido de los datos con espacios después de la `{` hasta tener exactamente `bytes` bytes. */
    const conBytes = (bytes: number): string => {
      const base = jsonAscii(valida());
      return `{${' '.repeat(bytes - base.length)}${base.slice(1)}`;
    };
    const SIN_CAMPO_ESPECIFICO: [string, () => string | readonly string[] | null][] = [
      ['sin la cabecera', () => null],
      ['la cabecera repetida', () => [JSON.stringify(valida()), JSON.stringify(valida())]],
      ['que no es JSON', () => 'no-es-json'],
      ['un JSON roto', () => '{'],
      ['un arreglo', () => '[]'],
      ['null', () => 'null'],
      ['un objeto vacío', () => '{}'],
      ['bytes fuera de ASCII (la ñ sin escapar)', () => JSON.stringify({ ...valida(), numeroOperacion: 'ñ123' })],
      ['más de 1024 bytes (1025)', () => conBytes(1025)],
      ['un campo de más (academiaId)', () => JSON.stringify({ ...valida(), academiaId: randomUUID() })],
      ['un campo de más (registradoPor)', () => JSON.stringify({ ...valida(), registradoPor: randomUUID() })],
      ['un campo de más (estado)', () => JSON.stringify({ ...valida(), estado: 'CONFIRMADO' })],
    ];

    it.each(SIN_CAMPO_ESPECIFICO)(
      '%s responde 400 SOLICITUD_INVALIDA, con una solicitud real y también con un id que no existe (el 400 va antes que el 404)',
      async (_nombre, datos) => {
        const cliente = await sembrarCobrable(e);

        await rechazada(
          () => secretaria(cliente.solicitudId, {}, { datos: datos() }),
          [400, 'SOLICITUD_INVALIDA'],
          'con una solicitud real',
        );
        await rechazada(
          () => secretaria(INEXISTENTE, {}, { datos: datos() }),
          [400, 'SOLICITUD_INVALIDA'],
          'con un id que no existe',
        );
      },
    );

    it.each([
      ['el método EFECTIVO (no lleva comprobante)', { metodo: 'EFECTIVO' }, 'metodo'],
      ['un método que no existe', { metodo: 'PLIN' }, 'metodo'],
      ['un monto con coma', { monto: '42,00' }, 'monto'],
      ['un monto que no es número', { monto: 'abc' }, 'monto'],
      ['un monto negativo', { monto: '-42.00' }, 'monto'],
      ['una fecha que no existe', { fechaOperacion: '2026-02-30' }, 'fechaOperacion'],
      ['una fecha con otro formato', { fechaOperacion: '11/11/2026' }, 'fechaOperacion'],
      ['una clave que no es UUID', { claveIdempotencia: 'abc' }, 'claveIdempotencia'],
      ['un número de operación con símbolos', { numeroOperacion: '12$45' }, 'numeroOperacion'],
      ['un número de operación vacío', { numeroOperacion: '' }, 'numeroOperacion'],
      ['un número de operación solo de espacios', { numeroOperacion: '   ' }, 'numeroOperacion'],
      ['un número de operación de más de 40 caracteres', { numeroOperacion: 'x'.repeat(41) }, 'numeroOperacion'],
      [
        'un número de operación de más de 30 caracteres ya normalizado',
        { numeroOperacion: `1${'2'.repeat(34)}` },
        'numeroOperacion',
      ],
      ['sin el número de operación', { numeroOperacion: undefined }, 'numeroOperacion'],
      ['sin el monto', { monto: undefined }, 'monto'],
      ['sin la fecha de la operación', { fechaOperacion: undefined }, 'fechaOperacion'],
      ['sin la clave de idempotencia', { claveIdempotencia: undefined }, 'claveIdempotencia'],
      ['sin el método', { metodo: undefined }, 'metodo'],
    ])(
      '%s responde 400 con el campo %s en detalles.errores, también antes del 404 del id',
      async (_nombre, sobre, campo) => {
        const cliente = await sembrarCobrable(e);

        const respuesta = await rechazada(() => secretaria(cliente.solicitudId, sobre), [400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(respuesta)).toContain(campo);
        await rechazada(() => secretaria(INEXISTENTE, sobre), [400, 'SOLICITUD_INVALIDA'], 'con un id que no existe');
      },
    );

    it('una cabecera de exactamente 1024 bytes se acepta: 201', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await secretaria(cliente.solicitudId, {}, { datos: conBytes(1024) });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });

    it('los datos válidos con Yape o con transferencia se aceptan; el número se recorta y no se pide que sea solo de dígitos (letras y separadores sí)', async () => {
      const uno = await sembrarCobrable(e);
      const dos = await sembrarCobrable(e);

      const yape = await secretaria(uno.solicitudId, { numeroOperacion: '  ab-0012 ' });
      const transferencia = await secretaria(dos.solicitudId, {
        metodo: 'TRANSFERENCIA',
        numeroOperacion: 'TRF 0009 88',
      });

      expect(yape.status, yape.texto).toBe(201);
      expect(transferencia.status, transferencia.texto).toBe(201);
    });
  });

  describe('criterio 6: el orden de las decisiones', () => {
    it('el 404 va antes que la clave: la clave de otra solicitud con un id que no existe responde 404 NO_ENCONTRADO', async () => {
      const cliente = await sembrarCobrable(e);
      const datos = datosDeComprobante();
      expect((await secretaria(cliente.solicitudId, datos)).status).toBe(201);

      await rechazada(() => secretaria(INEXISTENTE, datos), [404, 'NO_ENCONTRADO']);
    });

    it('la clave va antes que la fecha, el estado y la imagen: una clave usada con una solicitud cancelada, una fecha mala y una imagen que no sirve responde 409 CLAVE_YA_USADA', async () => {
      const uno = await sembrarCobrable(e);
      const cancelada = await sembrarCobrable(e, { estado: 'CANCELADA' });
      const enRevision = await sembrarEnVerificacion(e);
      const datos = datosDeComprobante();
      expect((await secretaria(uno.solicitudId, datos)).status).toBe(201);

      for (const solicitud of [cancelada, enRevision]) {
        await rechazada(
          () =>
            secretaria(
              solicitud.solicitudId,
              { ...datos, numeroOperacion: '777', fechaOperacion: '2026-12-31', monto: '1.00' },
              { cuerpo: Buffer.from('basura') },
            ),
          [409, 'CLAVE_YA_USADA'],
        );
      }
    });

    it('la fecha (400) va antes que el estado (409): una solicitud EN_VERIFICACION, cancelada o vencida con una fecha de mañana responde 400 SOLICITUD_INVALIDA con el campo fechaOperacion', async () => {
      const enRevision = await sembrarEnVerificacion(e);
      const cancelada = await sembrarCobrable(e, { estado: 'CANCELADA' });
      const vencida = await sembrarCobrable(e, { estado: 'PENDIENTE_PAGO_VENCIDA' });

      for (const solicitud of [enRevision, cancelada, vencida]) {
        const respuesta = await rechazada(
          () => secretaria(solicitud.solicitudId, { fechaOperacion: '2026-11-12' }),
          [400, 'SOLICITUD_INVALIDA'],
        );
        expect(camposConError(respuesta)).toContain('fechaOperacion');
      }
    });

    it('el estado (409) va antes que la imagen: una solicitud cancelada, vencida o en revisión con un cuerpo que no es una imagen responde el 409 del estado, no 400, y sin archivo', async () => {
      const cancelada = await sembrarCobrable(e, { estado: 'CANCELADA' });
      const vencida = await sembrarCobrable(e, { estado: 'PENDIENTE_PAGO_VENCIDA' });
      const enRevision = await sembrarEnVerificacion(e);

      await rechazada(
        () => secretaria(cancelada.solicitudId, {}, { cuerpo: Buffer.from('basura') }),
        [409, 'SOLICITUD_NO_COBRABLE'],
        'cancelada',
      );
      await rechazada(
        () => secretaria(vencida.solicitudId, {}, { cuerpo: Buffer.from('basura') }),
        [409, 'SOLICITUD_NO_COBRABLE'],
        'vencida',
      );
      await rechazada(
        () => secretaria(enRevision.solicitudId, {}, { cuerpo: Buffer.from('basura') }),
        [409, 'PAGO_EN_VERIFICACION'],
        'en revisión',
      );
    });

    it('el estado va antes que el monto y el número: una solicitud en revisión con un monto malo y un número usado responde PAGO_EN_VERIFICACION', async () => {
      await sembrarEnVerificacion(e, { numeroOperacion: '555123' });
      const enRevision = await sembrarEnVerificacion(e);

      await rechazada(
        () => secretaria(enRevision.solicitudId, { monto: '1.00', numeroOperacion: '555123' }),
        [409, 'PAGO_EN_VERIFICACION'],
      );
    });

    it('la imagen (400) va antes que el monto y el número: una imagen que no sirve con un monto distinto y un número usado responde 400 IMAGEN_NO_VALIDA, sin archivo', async () => {
      await sembrarEnVerificacion(e, { numeroOperacion: '555123' });
      const cliente = await sembrarCobrable(e);

      await rechazada(
        () =>
          secretaria(
            cliente.solicitudId,
            { monto: '1.00', numeroOperacion: '555123' },
            { cuerpo: Buffer.from('basura') },
          ),
        [400, 'IMAGEN_NO_VALIDA'],
      );
      await rechazada(
        () =>
          secretaria(
            cliente.solicitudId,
            {},
            { cuerpo: Buffer.concat([FIRMA_JPEG, Buffer.alloc(200, 7)]), tipo: 'image/jpeg' },
          ),
        [400, 'IMAGEN_NO_VALIDA'],
        'bytes con la firma de JPEG',
      );
      expect(archivosBajo(ctx.raiz)).toEqual([]);
    });

    it('el monto va antes que el número: un monto distinto con un número ya usado responde 409 MONTO_DISTINTO', async () => {
      await sembrarEnVerificacion(e, { numeroOperacion: '555123' });
      const cliente = await sembrarCobrable(e);

      await rechazada(
        () => secretaria(cliente.solicitudId, { monto: '10.00', numeroOperacion: '555123' }),
        [409, 'MONTO_DISTINTO'],
      );
    });

    it('el número va antes que el cupo: una solicitud rechazada con la clase llena y un número ya usado responde 409 NUMERO_OPERACION_YA_USADO', async () => {
      await sembrarEnVerificacion(e, { numeroOperacion: '555123' });
      const rechazadaConClaseLlena = await sembrarRechazada(e);
      await llenarClase(e.A.id, e.lunes.id, e.plan.id, 20);

      await rechazada(
        () => secretaria(rechazadaConClaseLlena.solicitudId, { numeroOperacion: '555123' }),
        [409, 'NUMERO_OPERACION_YA_USADO'],
      );
    });

    it('un rechazo de la lectura corta no guarda ningún archivo y un registro correcto guarda uno solo; tras todos los rechazos no hay pagos', async () => {
      const cancelada = await sembrarCobrable(e, { estado: 'CANCELADA' });
      const cliente = await sembrarCobrable(e);

      await rechazada(() => secretaria(cancelada.solicitudId), [409, 'SOLICITUD_NO_COBRABLE']);
      await rechazada(
        () => secretaria(cliente.solicitudId, { fechaOperacion: '2026-11-12' }),
        [400, 'SOLICITUD_INVALIDA'],
      );
      expect(archivosBajo(ctx.raiz)).toEqual([]);
      expect(await leerPagos(e.A.id)).toEqual([]);
      const bien = await secretaria(cliente.solicitudId);
      expect(bien.status, bien.texto).toBe(201);
      expect(archivosBajo(ctx.raiz)).toHaveLength(1);
    });

    it('un PNG de 100 × 100 se acepta como comprobante válido (la imagen de las demás pruebas)', async () => {
      const cliente = await sembrarCobrable(e);

      const respuesta = await secretaria(cliente.solicitudId, {}, { cuerpo: png(100, 100), tipo: 'image/png' });

      expect(respuesta.status, respuesta.texto).toBe(201);
    });
  });
});
