// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_016,
  type ClaseSembrada,
  codigoDe,
  datosDeComprobanteDeClase,
  type Escenario016,
  instantaneaCompleta,
  type OpcionesDelComprobanteDeClase,
  prepararEscenarioDe016,
  sembrarClase,
  subirComprobanteDeClase,
} from '../../utilidades/escenario-clases-particulares';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { FIRMA_JPEG } from '../../utilidades/inscripciones-005b';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterios 4 y 21 (crítico, criterio 24 de 008, criterio 7 de 010): el orden de las comprobaciones de `PUT /api/clases-particulares/{id}/comprobante` antes de leer el cuerpo: (a) sesión, 401 `NO_AUTENTICADO`; (b) academia suspendida, 403 `ACADEMIA_SUSPENDIDA`; (c) cambio de contraseña pendiente, 403
// `CAMBIO_DE_CLAVE_OBLIGATORIO`; (d) permiso, 403 `SIN_PERMISO` (`ENTRENADOR`, `ALUMNO`); (e) tipo y codificación, 400 `IMAGEN_NO_VALIDA`; (f) tamaño, 413 `CARGA_EXCESIVA`. Con (a) a (d) la API responde sin leer el cuerpo: una petición que declara 5 MB y no los envía recibe su 401 o su 403 sin esperar.
// Después, la cabecera `X-Pago-Datos` (que falta, repetida, de más de 1024 bytes, con bytes fuera de ASCII o que no cumple `datosComprobanteSchema`, 400 `SOLICITUD_INVALIDA`) y, solo entonces, el id (404). Ningún rechazo escribe, audita ni deja un archivo.
// Lecturas estrictas elegidas: (1) «sin esperar» es una petición con `Content-Length` de exactamente 5 MiB y un cuerpo de unos cientos de bytes, con un plazo de 5 s; (2) el tipo (e) se decide antes que el tamaño (f); (3) (a) a (d) van antes que la cabecera, y la cabecera, antes que el id; (4) el exacto límite de
// 1024 bytes de la cabecera se prueba con espacios dentro del JSON.

const MB5 = 5 * 1024 * 1024;
const SIN_ESPERAR = { largoDeclarado: MB5, plazoMs: 5000 } as const;

describe('el orden de las comprobaciones del comprobante de una clase particular (criterios 4 y 21)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016;
  let clase: ClaseSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016(ctx);
    clase = await sembrarClase(esc, { estado: 'AUTORIZADA' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (
    cookie: string | undefined,
    extra: Omit<OpcionesDelComprobanteDeClase, 'cookie'> = {},
    claseId = clase.id,
  ) => subirComprobanteDeClase(ctx, claseId, { cookie, datos: datosDeComprobanteDeClase(), ...extra });

  async function rechazados(
    intentos: readonly (readonly [string, () => Promise<RespuestaApi>])[],
    esperado: [number, string],
  ): Promise<string[]> {
    const antes = await instantaneaCompleta(ctx, esc);
    const cuerpos: string[] = [];
    for (const [descripcion, hacer] of intentos) {
      const respuesta = await hacer();
      expect([respuesta.status, codigoDe(respuesta)], `${descripcion}: ${respuesta.texto.slice(0, 200)}`).toEqual(
        esperado,
      );
      cuerpos.push(respuesta.texto);
    }
    expect(await instantaneaCompleta(ctx, esc), 'un rechazo cambió la base, un archivo o la auditoría').toBe(antes);
    return cuerpos;
  }

  it('(a) sin sesión, con la sesión del Superadmin o con una cookie rota: 401 NO_AUTENTICADO sin esperar el cuerpo, antes que la cabecera, el tipo, el tamaño y el id', async () => {
    const sesiones: [string, string | undefined][] = [
      ['sin sesión', undefined],
      ['Superadmin', cookieDeSesion(esc.e.superadmin, AHORA_016)],
      ['cookie rota', 'aq_sesion=no-es-un-token'],
    ];
    const intentos = sesiones.flatMap(([nombre, cookie]) => [
      [`${nombre}, 5 MB declarados`, () => subir(cookie, SIN_ESPERAR)] as const,
      [`${nombre}, sin cabecera`, () => subir(cookie, { ...SIN_ESPERAR, datos: null })] as const,
      [`${nombre}, tipo malo`, () => subir(cookie, { ...SIN_ESPERAR, tipo: 'image/gif' })] as const,
      [
        `${nombre}, un id que no existe`,
        () => subir(cookie, SIN_ESPERAR, '00000000-0000-4000-8000-000000000000'),
      ] as const,
    ]);

    await rechazados(intentos, [401, 'NO_AUTENTICADO']);
  });

  it('(b) con la academia suspendida: 403 ACADEMIA_SUSPENDIDA sin esperar el cuerpo, para todos los roles y antes que el cambio de contraseña, el permiso, la cabecera, el tipo y el tamaño', async () => {
    await fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');
    await actualizarUsuario(esc.e.A.id, esc.e.secretariaA.id, { debe_cambiar_clave: true });
    const roles = [esc.cookies.admin, esc.cookies.secretaria, esc.cookies.entrenador, esc.cookies.alumno];
    const intentos = roles.flatMap((cookie, i) => [
      [`rol ${i}, 5 MB declarados`, () => subir(cookie, SIN_ESPERAR)] as const,
      [`rol ${i}, sin cabecera`, () => subir(cookie, { ...SIN_ESPERAR, datos: null })] as const,
      [`rol ${i}, tipo malo`, () => subir(cookie, { ...SIN_ESPERAR, tipo: 'image/gif' })] as const,
    ]);

    await rechazados(intentos, [403, 'ACADEMIA_SUSPENDIDA']);
  });

  it('(c) con el cambio de contraseña pendiente: 403 CAMBIO_DE_CLAVE_OBLIGATORIO sin esperar el cuerpo, antes que el permiso, la cabecera, el tipo y el tamaño', async () => {
    await actualizarUsuario(esc.e.A.id, esc.e.secretariaA.id, { debe_cambiar_clave: true });
    await actualizarUsuario(esc.e.A.id, esc.e.entrenadorA.id, { debe_cambiar_clave: true });
    const intentos = [esc.cookies.secretaria, esc.cookies.entrenador].flatMap((cookie, i) => [
      [`rol ${i}, 5 MB declarados`, () => subir(cookie, SIN_ESPERAR)] as const,
      [`rol ${i}, sin cabecera`, () => subir(cookie, { ...SIN_ESPERAR, datos: null })] as const,
      [`rol ${i}, tipo malo`, () => subir(cookie, { ...SIN_ESPERAR, tipo: 'image/gif' })] as const,
    ]);

    await rechazados(intentos, [403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
  });

  it('(d) el entrenador y el alumno: 403 SIN_PERMISO sin leer el cuerpo, antes que la cabecera, el tipo, el tamaño y el id; también con un cuerpo real de 6 MB', async () => {
    const enorme = Buffer.concat([FIRMA_JPEG, Buffer.alloc(6 * 1024 * 1024)]);
    const intentos = [esc.cookies.entrenador, esc.cookies.alumno].flatMap((cookie, i) => [
      [`rol ${i}, 5 MB declarados`, () => subir(cookie, SIN_ESPERAR)] as const,
      [`rol ${i}, sin cabecera`, () => subir(cookie, { ...SIN_ESPERAR, datos: null })] as const,
      [`rol ${i}, tipo malo`, () => subir(cookie, { ...SIN_ESPERAR, tipo: 'image/gif' })] as const,
      [`rol ${i}, sin tipo`, () => subir(cookie, { ...SIN_ESPERAR, tipo: null })] as const,
      [`rol ${i}, cuerpo real de 6 MB`, () => subir(cookie, { cuerpo: enorme, tipo: 'image/jpeg' })] as const,
      [`rol ${i}, un texto como imagen`, () => subir(cookie, { cuerpo: Buffer.from('basura') })] as const,
      [
        `rol ${i}, un id que no existe`,
        () => subir(cookie, SIN_ESPERAR, '00000000-0000-4000-8000-000000000000'),
      ] as const,
    ]);

    await rechazados(intentos, [403, 'SIN_PERMISO']);
  });

  it('(e) el tipo se decide antes que el tamaño: un tipo malo con 5 MB declarados o con un cuerpo de 6 MB responde 400 IMAGEN_NO_VALIDA, no 413', async () => {
    const enorme = Buffer.concat([FIRMA_JPEG, Buffer.alloc(6 * 1024 * 1024)]);

    await rechazados(
      [
        [
          'tipo malo, 5 MB + 1 declarados',
          () => subir(esc.cookies.secretaria, { largoDeclarado: MB5 + 1, plazoMs: 5000, tipo: 'image/gif' }),
        ],
        ['tipo malo, cuerpo de 6 MB', () => subir(esc.cookies.secretaria, { cuerpo: enorme, tipo: 'image/gif' })],
        ['sin tipo, cuerpo de 6 MB', () => subir(esc.cookies.secretaria, { cuerpo: enorme, tipo: null })],
      ],
      [400, 'IMAGEN_NO_VALIDA'],
    );
  });

  it('(f) el tamaño: más de 5 MiB declarados con un tipo bueno responde 413 CARGA_EXCESIVA sin esperar el cuerpo', async () => {
    await rechazados(
      [
        [
          '5 MiB + 1 declarados',
          () => subir(esc.cookies.secretaria, { largoDeclarado: MB5 + 1, plazoMs: 5000, tipo: 'image/jpeg' }),
        ],
        [
          '10 MiB declarados',
          () => subir(esc.cookies.secretaria, { largoDeclarado: 2 * MB5, plazoMs: 5000, tipo: 'image/png' }),
        ],
      ],
      [413, 'CARGA_EXCESIVA'],
    );
  });

  /** Un JSON válido de los datos con espacios después de la `{` hasta tener exactamente `bytes` bytes. */
  const conBytes = (bytes: number): string => {
    const base = JSON.stringify(datosDeComprobanteDeClase());
    return base.replace('{', `{${' '.repeat(bytes - Buffer.byteLength(base))}`);
  };

  it('la cabecera X-Pago-Datos que falta, repetida, que no es JSON, que no cumple el esquema, con un campo de más, con bytes fuera de ASCII o de más de 1024 bytes responde 400 SOLICITUD_INVALIDA, antes que el id (404)', async () => {
    const valida = datosDeComprobanteDeClase();
    const intentos: [string, string | readonly string[] | null][] = [
      ['sin cabecera', null],
      ['repetida', [JSON.stringify(valida), JSON.stringify(valida)]],
      ['no es JSON', 'no-es-json'],
      ['un objeto vacío', '{}'],
      ['un campo de más (la academia)', JSON.stringify({ ...valida, academiaId: esc.e.B.id })],
      ['un campo de más (el estado)', JSON.stringify({ ...valida, estado: 'CONFIRMADO' })],
      ['un método que no lleva comprobante (EFECTIVO)', JSON.stringify({ ...valida, metodo: 'EFECTIVO' })],
      ['un monto con coma', JSON.stringify({ ...valida, monto: '50,00' })],
      ['una fecha que no existe', JSON.stringify({ ...valida, fechaOperacion: '2026-02-30' })],
      ['una clave que no es UUID', JSON.stringify({ ...valida, claveIdempotencia: 'abc' })],
      ['bytes fuera de ASCII (la ñ sin escapar)', JSON.stringify({ ...valida, numeroOperacion: 'ñ123' })],
      ['más de 1024 bytes (1025)', conBytes(1025)],
    ];
    const sinClase = '00000000-0000-4000-8000-000000000000';

    await rechazados(
      [
        ...intentos.map(
          ([nombre, datos]) =>
            [`${nombre}, con una clase que sí existe`, () => subir(esc.cookies.secretaria, { datos })] as const,
        ),
        ...intentos.map(
          ([nombre, datos]) =>
            [`${nombre}, con un id que no existe`, () => subir(esc.cookies.secretaria, { datos }, sinClase)] as const,
        ),
      ],
      [400, 'SOLICITUD_INVALIDA'],
    );
  });

  it('una cabecera de exactamente 1024 bytes se acepta: 201 y el pago pendiente de la clase', async () => {
    const respuesta = await subir(esc.cookies.secretaria, { datos: conBytes(1024) });

    expect(respuesta.status, respuesta.texto).toBe(201);
  });

  it('con una cabecera válida y un id que no existe, 404 NO_ENCONTRADO sin dejar archivos', async () => {
    await rechazados(
      [['clase inexistente', () => subir(esc.cookies.secretaria, {}, '00000000-0000-4000-8000-000000000000')]],
      [404, 'NO_ENCONTRADO'],
    );
  });
});
