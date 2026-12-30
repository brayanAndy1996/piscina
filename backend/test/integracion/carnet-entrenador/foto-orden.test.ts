// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { tokenAleatorio } from '../../utilidades/inscripciones';
import { FIRMA_JPEG, FIRMA_PNG, jpeg, png, subirFoto } from '../../utilidades/inscripciones-005b';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  AHORA_047,
  claveDeFoto,
  codigoDe,
  crearApp047,
  type Escenario047,
  instantanea047,
  prepararEscenario047,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaFotoEntrenador,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterio 11 (crítico, D-44.2, 008b): el orden de las comprobaciones en las dos rutas. La primera que falla decide: (a) sesión, 401; (b) academia suspendida,
// 403; (c) contraseña por cambiar, 403; (d) permiso, 403 `SIN_PERMISO` sin leer el cuerpo; (e) tipo y codificación, 400 `IMAGEN_NO_VALIDA`; (f) tamaño, 413
// (5 242 880 bytes exactos pasan); (g) actor vigente, 401; (h) 404; (i) la imagen, 400. Ningún rechazo cambia la fila, deja un archivo ni audita. Las rutas
// no cuentan en `LIMITES_PUBLICOS`.

const MB5 = 5 * 1024 * 1024;
const SIN_ESPERAR = { largoDeclarado: MB5, plazoMs: 5000 } as const;

type Cual = 'propia' | 'personal';
const CUALES: readonly Cual[] = ['propia', 'personal'];
type Opciones = Parameters<typeof subirFotoDeEntrenador>[3];
type Intento = readonly [string, () => Promise<RespuestaApi>];

describe('orden de las comprobaciones de la foto del entrenador (criterio 11)', () => {
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047();
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const valida = (cual: Cual): string => (cual === 'propia' ? RUTA_MI_FOTO_ENTRENADOR : rutaFotoEntrenador(esc.e1.id));
  /** Quien sí puede usar la ruta: el entrenador en la suya, la secretaria en la del personal. */
  const autorizado = (cual: Cual) => {
    const cookies = sesiones(ctx, esc);
    return cual === 'propia'
      ? { cookie: cookies.e1, id: esc.e1.id }
      : { cookie: cookies.secretaria, id: esc.secretaria.id };
  };
  const subir = (ruta: string, cookie: string | undefined, extra: Opciones = {}) =>
    subirFotoDeEntrenador(ctx, ruta, cookie, extra);

  async function rechazados(intentos: readonly Intento[], esperado: [number, string]): Promise<string[]> {
    const antes = await instantanea047(ctx, esc);
    const cuerpos: string[] = [];
    for (const [descripcion, hacer] of intentos) {
      const respuesta = await hacer();
      expect([respuesta.status, codigoDe(respuesta)], `${descripcion}: ${respuesta.texto.slice(0, 200)}`).toEqual(
        esperado,
      );
      cuerpos.push(respuesta.texto);
    }
    expect(await instantanea047(ctx, esc), 'un rechazo cambió la base, un archivo o la auditoría').toBe(antes);
    return cuerpos;
  }

  /** Las formas de una petición mala, para comprobar que lo de antes manda sobre ellas. */
  const malas = (nombre: string, ruta: string, cookie: string | undefined): Intento[] => [
    [`${nombre}, 5 MB declarados`, () => subir(ruta, cookie, SIN_ESPERAR)],
    [`${nombre}, tipo malo`, () => subir(ruta, cookie, { ...SIN_ESPERAR, tipo: 'image/gif' })],
    [
      `${nombre}, cuerpo real de 6 MB`,
      () => subir(ruta, cookie, { cuerpo: Buffer.concat([FIRMA_JPEG, Buffer.alloc(6 * 1024 * 1024)]) }),
    ],
  ];

  it.each(CUALES)(
    '(a) ruta %s: sin sesión, con la del Superadmin o con una cookie rota, 401 sin esperar el cuerpo',
    async (cual) => {
      const sesionesMalas = [undefined, cookieDeSesion(esc.superadmin, AHORA_047), 'aq_sesion=no-es-un-token'];
      const intentos = sesionesMalas.flatMap((cookie, i) => malas(`sesión ${i}`, valida(cual), cookie));

      await rechazados(intentos, [401, 'NO_AUTENTICADO']);
    },
  );

  it.each(CUALES)(
    '(b) ruta %s: con la academia suspendida, 403 ACADEMIA_SUSPENDIDA antes que la contraseña, el permiso, el tipo y el tamaño',
    async (cual) => {
      await fijarEstadoDeAcademia(esc.A.id, 'SUSPENDIDA');
      await actualizarUsuario(esc.A.id, esc.secretaria.id, { debe_cambiar_clave: true });
      const cookies = sesiones(ctx, esc);
      const intentos = [cookies.admin, cookies.secretaria, cookies.e1, cookies.alumno].flatMap((cookie, i) =>
        malas(`rol ${i}`, valida(cual), cookie),
      );

      await rechazados(intentos, [403, 'ACADEMIA_SUSPENDIDA']);
    },
  );

  it.each(CUALES)(
    '(c) ruta %s: con la contraseña por cambiar, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el tipo y el tamaño',
    async (cual) => {
      for (const usuario of [esc.secretaria, esc.e1, esc.alumnoUsuario]) {
        await actualizarUsuario(esc.A.id, usuario.id, { debe_cambiar_clave: true });
      }
      const cookies = sesiones(ctx, esc);
      const intentos = [cookies.secretaria, cookies.e1, cookies.alumno].flatMap((cookie, i) =>
        malas(`rol ${i}`, valida(cual), cookie),
      );

      await rechazados(intentos, [403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
    },
  );

  it.each(CUALES)(
    '(d) ruta %s: sin permiso, 403 SIN_PERMISO sin leer el cuerpo, antes que el tipo, el tamaño, el id y la imagen',
    async (cual) => {
      const cookies = sesiones(ctx, esc);
      const sinPermiso =
        cual === 'propia' ? [cookies.admin, cookies.secretaria, cookies.alumno] : [cookies.e1, cookies.alumno];
      const rutas = cual === 'propia' ? [valida(cual)] : [valida(cual), rutaFotoEntrenador(randomUUID())];
      const intentos = sinPermiso.flatMap((cookie, i) =>
        rutas.flatMap((ruta) => [
          ...malas(`rol ${i}`, ruta, cookie),
          [
            `rol ${i}, JSON roto`,
            () => subir(ruta, cookie, { tipo: 'application/json', cuerpo: Buffer.from('{ no es json'), plazoMs: 5000 }),
          ] as const,
        ]),
      );

      await rechazados(intentos, [403, 'SIN_PERMISO']);
    },
  );

  it.each(CUALES)(
    '(e) ruta %s: un tipo que no es image/jpeg ni image/png, o comprimido, 400 IMAGEN_NO_VALIDA antes que el tamaño y el 404',
    async (cual) => {
      const { cookie } = autorizado(cual);
      const rutas = cual === 'propia' ? [valida(cual)] : [valida(cual), rutaFotoEntrenador(randomUUID())];
      const casos: [string, Opciones][] = [
        ['image/gif', { tipo: 'image/gif' }],
        ['image/webp', { tipo: 'image/webp' }],
        ['application/json', { tipo: 'application/json', cuerpo: Buffer.from('{"foto":"x"}') }],
        ['multipart', { tipo: 'multipart/form-data; boundary=x' }],
        ['sin Content-Type', { tipo: null }],
        ['gzip', { codificacion: 'gzip' }],
        ['tipo malo y 6 MB declarados', { tipo: 'image/gif', largoDeclarado: 6 * 1024 * 1024, plazoMs: 8000 }],
      ];

      await rechazados(
        rutas.flatMap((ruta) =>
          casos.map(([nombre, opciones]) => [nombre, () => subir(ruta, cookie, opciones)] as const),
        ),
        [400, 'IMAGEN_NO_VALIDA'],
      );
    },
  );

  it.each(CUALES)(
    '(f) ruta %s: más de 5 MB, 413 CARGA_EXCESIVA antes que el 404, con Content-Length o sin él; 5 242 880 exactos pasan',
    async (cual) => {
      const { cookie } = autorizado(cual);
      const rutas = cual === 'propia' ? [valida(cual)] : [valida(cual), rutaFotoEntrenador(randomUUID())];
      const troceado = Buffer.concat([FIRMA_JPEG, Buffer.alloc(6 * 1024 * 1024)]);

      await rechazados(
        rutas.flatMap((ruta) => [
          [
            '6 MB declarados',
            () => subir(ruta, cookie, { cuerpo: Buffer.alloc(8), largoDeclarado: 6 * 1024 * 1024, plazoMs: 8000 }),
          ] as const,
          [
            'troceado de 6 MB',
            () => subir(ruta, cookie, { cuerpo: troceado, tipo: 'image/jpeg', troceado: true }),
          ] as const,
        ]),
        [413, 'CARGA_EXCESIVA'],
      );

      const justo = Buffer.concat([FIRMA_JPEG, Buffer.alloc(MB5 - FIRMA_JPEG.length)]);
      expect(justo.length).toBe(5_242_880);
      await rechazados(
        [['exactos, objetivo válido', () => subir(valida(cual), cookie, { cuerpo: justo, tipo: 'image/jpeg' })]],
        [400, 'IMAGEN_NO_VALIDA'],
      );
      if (cual === 'personal') {
        await rechazados(
          [
            [
              'exactos, id inexistente',
              () => subir(rutaFotoEntrenador(randomUUID()), cookie, { cuerpo: justo, tipo: 'image/jpeg' }),
            ],
          ],
          [404, 'NO_ENCONTRADO'],
        );
      }
    },
  );

  it.each(CUALES.flatMap((cual) => (['desactivar', 'solo-version'] as const).map((cambio) => [cual, cambio] as const)))(
    '(g) ruta %s: si al actor le pasa «%s» mientras la petición espera el bloqueo, 401, sin archivo, sin fila y sin auditoría',
    async (cual, cambio) => {
      const { cookie, id } = autorizado(cual);
      const antes = await instantanea047(ctx, esc);

      const { resultado, esperoElBloqueo } = await conFilaRetenida({
        academiaId: esc.A.id,
        actorId: id,
        cambio,
        liberar: 'COMMIT',
        enviar: () => subir(valida(cual), cookie),
      });

      expect(esperoElBloqueo, 'la subida debía esperar el bloqueo de la fila del actor (bloquearActorVigente)').toBe(
        true,
      );
      expect([resultado.status, codigoDe(resultado)], resultado.texto).toEqual([401, 'NO_AUTENTICADO']);
      expect(await claveDeFoto(esc.A.id, esc.e1.id)).toBeNull();
      const despues = JSON.parse(await instantanea047(ctx, esc)) as {
        archivos: string[];
        tablas: Record<string, unknown>;
      };
      const previo = JSON.parse(antes) as typeof despues;
      expect(despues.archivos).toEqual(previo.archivos);
      expect(despues.tablas['auditoria']).toEqual(previo.tablas['auditoria']);
    },
  );

  it('(h) en la ruta del personal, un id que no sirve con un cuerpo que no es una imagen responde 404, no 400', async () => {
    const { cookie } = autorizado('personal');
    await actualizarUsuario(esc.A.id, esc.e2.id, { estado: 'INACTIVO' });
    const basura = { cuerpo: Buffer.from('basura') };

    await rechazados(
      [randomUUID(), 'no-es-un-uuid', esc.e1B.id, esc.admin.id, esc.e2.id].map(
        (id) => [id, () => subir(rutaFotoEntrenador(id), cookie, basura)] as const,
      ),
      [404, 'NO_ENCONTRADO'],
    );
  });

  const RECHAZADAS: [string, () => { cuerpo: Buffer; tipo: string } | Promise<{ cuerpo: Buffer; tipo: string }>][] = [
    ['el cuerpo vacío', () => ({ cuerpo: Buffer.alloc(0), tipo: 'image/png' })],
    ['un PNG enviado como image/jpeg', () => ({ cuerpo: png(100, 100), tipo: 'image/jpeg' })],
    ['un JPEG enviado como image/png', async () => ({ cuerpo: await jpeg(200, 200), tipo: 'image/png' })],
    [
      'la firma de JPEG sin imagen',
      () => ({ cuerpo: Buffer.concat([FIRMA_JPEG, Buffer.alloc(200, 7)]), tipo: 'image/jpeg' }),
    ],
    [
      'la firma de PNG sin imagen',
      () => ({ cuerpo: Buffer.concat([FIRMA_PNG, Buffer.alloc(200, 7)]), tipo: 'image/png' }),
    ],
    ['un texto', () => ({ cuerpo: Buffer.from('hola, esto no es una foto'), tipo: 'image/png' })],
    ['un PNG cortado', () => ({ cuerpo: png(400, 300).subarray(0, 90), tipo: 'image/png' })],
    [
      'un JPEG cortado',
      async () => {
        const entero = await jpeg(400, 300);
        return { cuerpo: entero.subarray(0, Math.floor(entero.length / 2)), tipo: 'image/jpeg' };
      },
    ],
    ['un lado menor que 100 (99 × 500)', () => ({ cuerpo: png(99, 500), tipo: 'image/png' })],
    ['un lado menor que 100 (500 × 99)', () => ({ cuerpo: png(500, 99), tipo: 'image/png' })],
    ['un lado mayor que 8000', () => ({ cuerpo: png(8001, 100, { profundidad: 1 }), tipo: 'image/png' })],
    ['más de 40 megapíxeles', () => ({ cuerpo: png(7000, 5715, { profundidad: 1 }), tipo: 'image/png' })],
  ];

  it.each(CUALES)(
    '(i) ruta %s: una imagen que no sirve responde 400 IMAGEN_NO_VALIDA y la foto anterior queda intacta',
    async (cual) => {
      const { cookie } = autorizado(cual);
      const primera = await subir(valida(cual), cookie);
      expect(primera.status, primera.texto).toBe(204);
      const anterior = await claveDeFoto(esc.A.id, esc.e1.id);
      const intentos: Intento[] = [];
      for (const [nombre, armar] of RECHAZADAS) {
        const { cuerpo, tipo } = await armar();
        intentos.push([nombre, () => subir(valida(cual), cookie, { cuerpo, tipo })]);
      }

      const cuerpos = await rechazados(intentos, [400, 'IMAGEN_NO_VALIDA']);

      expect(new Set(cuerpos).size, 'todos los 400 tienen el mismo cuerpo').toBe(1);
      expect(await claveDeFoto(esc.A.id, esc.e1.id)).toBe(anterior);
    },
  );
});

describe('las rutas de la foto del entrenador no cuentan en los límites públicos (criterio 11)', () => {
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearApp047({ conLimites: true });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('15 subidas por cada ruta no reciben 429 ni gastan las 10 de la foto pública desde la misma conexión', async () => {
    const esc = await prepararEscenario047(ctx);
    const cookies = sesiones(ctx, esc);
    const estados: number[] = [];
    for (let i = 0; i < 15; i++) {
      const [propia, personal] = i % 3 === 0 ? [png(99, 99), png(99, 99)] : [png(100, 100), png(100, 100)];
      estados.push((await subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, cookies.e1, { cuerpo: propia })).status);
      estados.push(
        (await subirFotoDeEntrenador(ctx, rutaFotoEntrenador(esc.e2.id), cookies.secretaria, { cuerpo: personal }))
          .status,
      );
    }
    expect([...new Set(estados)].sort()).toEqual([204, 400]);

    const publicas: number[] = [];
    for (let i = 0; i < 11; i++) {
      publicas.push((await subirFoto(ctx, 'academia-a', { token: tokenAleatorio(), cuerpo: png(100, 100) })).status);
    }

    expect(publicas.slice(0, 10)).not.toContain(429);
    expect(publicas[10]).toBe(429);
    expect((await subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, cookies.e1)).status).toBe(204);
  });
});
