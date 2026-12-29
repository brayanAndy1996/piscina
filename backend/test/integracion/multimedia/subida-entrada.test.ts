// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterio 39): el alumno de otro entrenador ya es visible (400 por la imagen); el 404 queda para uno inexistente, de B o INACTIVO.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { rutaFotoAlumno, subirFotoPanel } from '../../utilidades/escenario-foto-panel';
import {
  archivosDelAlmacen,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  FOTO_TAMANO_MAXIMO,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  rutaSubir,
  sembrarFotosDelMes,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { jpeg, png } from '../../utilidades/inscripciones-005b';

// Criterio 10 (crítico, HU-22, criterio 34 de 005): la subida usa el lector binario de la 005b y la 008b, con estas reglas y este orden:
//   a) sin el permiso `SUBIR_MULTIMEDIA` (secretaria, alumno), el cuerpo no se lee y la conexión se cierra: 403 del guard;
//   b) tipo y codificación: solo `image/jpeg` o `image/png` y `Content-Encoding` ausente o `identity`; si no, 400 `IMAGEN_NO_VALIDA` sin leer el cuerpo (por ejemplo `image/gif`, `image/heic`, `video/mp4`, `application/json`, `multipart/form-data`, `gzip`);
//   c) tamaño: más de 5 242 880 bytes responde 413 `CARGA_EXCESIVA` sin leer más;
//   d) celda, `X-Clave-Idempotencia` ausente, enviada dos veces o que no es UUID (400 `SOLICITUD_INVALIDA` con el campo `X-Clave-Idempotencia`), alumno (404), clave repetida, alumno inactivo (409 `ALUMNO_INACTIVO`, solo para el administrador; para el entrenador es el 404 de 012), consentimiento y límite;
//   e) imagen: 400 `IMAGEN_NO_VALIDA` con el mismo cuerpo de la 005b si el cuerpo está vacío, si su firma no es la del tipo declarado, si `sharp` no la decodifica o si sus lados o píxeles salen de los límites de 100 a 8 000 y 40 megapíxeles.
// Ningún rechazo escribe filas, deja archivos en el almacén ni audita. `PUT`, `PATCH` y `DELETE` sobre esa dirección responden como una ruta inexistente.
// Lecturas estrictas elegidas: el orden se prueba con una petición que cumple todo lo anterior y falla en una sola cosa, y con dos fallas a la vez (gana la primera de la lista); «sin leer el cuerpo» es que la respuesta llega aunque el cuerpo declarado sea de 6 MB y nunca se envíe; «se cierra la conexión» es la cabecera `Connection: close` de
// la respuesta del 403 de la subida; «el mismo cuerpo de la 005b» es el texto exacto del 400 de `PUT /api/alumnos/{id}/foto` (008b) con una imagen inválida; el 400 de una imagen inválida no lleva `detalles` (solo `codigo` y `mensaje`); los límites aceptados 100 × 100 y 8 000 × 100 pasan; `GET` es la lista del criterio 17 y no se incluye entre los métodos que
// responden como una ruta inexistente (la spec lo nombra en la frase, pero la dirección es la misma de la lista); una ruta inexistente se compara con la misma petición sobre `…/alumnos/{id}/no-existe`.

const MB5 = FOTO_TAMANO_MAXIMO;

describe('la entrada de archivos de la subida: orden y reglas (criterio 10)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'EntradaZq' });
    await exigirFuncionalidadDe014(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const instantanea = async () => ({
    tablas: await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]),
    archivos: archivosDelAlmacen(ctx.raiz),
  });
  const subir = (cookie: string, opciones: Parameters<typeof subirMultimedia>[2] = {}, id: string = alumno.alumnoId) =>
    subirMultimedia(ctx, id, { cookie, plazoMs: 8000, ...opciones });

  /** La petición se rechaza con `estado` y `codigo`, y no cambia nada (ni filas, ni archivos, ni auditoría). */
  async function rechazada(
    hacer: () => ReturnType<typeof subirMultimedia>,
    estado: number,
    codigo: string,
    nombre: string,
  ): Promise<Awaited<ReturnType<typeof subirMultimedia>>> {
    const antes = await instantanea();
    const respuesta = await hacer();
    expect([respuesta.status, codigoDe(respuesta)], `${nombre}: ${respuesta.texto.slice(0, 200)}`).toEqual([
      estado,
      codigo,
    ]);
    expect(await instantanea(), `${nombre}: nada cambia`).toEqual(antes);
    return respuesta;
  }

  describe('a) sin el permiso SUBIR_MULTIMEDIA no se lee el cuerpo', () => {
    it.each([
      ['la secretaria', () => sesiones.secretaria],
      ['el alumno', () => alumno.cookie],
    ])(
      '%s recibe 403 SIN_PERMISO con la conexión cerrada, aunque el cuerpo sea JSON roto, no sea una imagen o se declaren 6 MB que nunca llegan',
      async (_nombre, cookie) => {
        for (const opciones of [
          { tipo: 'application/json', cuerpo: Buffer.from('{ no es json') },
          { tipo: 'image/gif' },
          { codificacion: 'gzip' },
          { largoDeclarado: 6 * 1024 * 1024 },
          { clave: null },
        ] as const) {
          const respuesta = await rechazada(
            () => subir(cookie(), { ...opciones, plazoMs: 5000 }),
            403,
            'SIN_PERMISO',
            JSON.stringify(opciones),
          );

          expect(respuesta.headers.get('connection')?.toLowerCase(), 'la conexión se cierra').toContain('close');
        }
      },
    );
  });

  describe('b) tipo y codificación', () => {
    it.each([
      ['image/gif', undefined],
      ['image/heic', undefined],
      ['image/webp', undefined],
      ['video/mp4', undefined],
      ['application/json', undefined],
      ['application/octet-stream', undefined],
      ['multipart/form-data; boundary=x', undefined],
      ['text/plain', undefined],
      ['image/png', 'gzip'],
      ['image/jpeg', 'br'],
      ['image/png', 'deflate'],
    ] as const)(
      'un cuerpo %s con codificación %s responde 400 IMAGEN_NO_VALIDA sin leerlo (aunque declare 6 MB, que no son 413)',
      async (tipo, codificacion) => {
        await rechazada(
          () =>
            subir(sesiones.e1, {
              tipo,
              codificacion,
              largoDeclarado: 6 * 1024 * 1024,
              cuerpo: Buffer.alloc(8),
              plazoMs: 5000,
            }),
          400,
          'IMAGEN_NO_VALIDA',
          `${tipo} ${codificacion ?? ''}`,
        );
      },
    );

    it('sin Content-Type responde 400 IMAGEN_NO_VALIDA', async () => {
      await rechazada(() => subir(sesiones.e1, { tipo: null }), 400, 'IMAGEN_NO_VALIDA', 'sin Content-Type');
    });

    it('el tipo se decide antes que la celda, la clave y el alumno: E1 con image/gif, sin clave y con un alumno que no existe recibe 400 IMAGEN_NO_VALIDA', async () => {
      await rechazada(
        () => subir(sesiones.e1, { tipo: 'image/gif', clave: null }, randomUUID()),
        400,
        'IMAGEN_NO_VALIDA',
        'tipo antes que clave y alumno',
      );
    });

    it.each([
      ['image/jpeg', undefined],
      ['image/png', undefined],
      ['IMAGE/PNG', undefined],
      ['image/png; charset=binary', undefined],
      ['image/png', 'identity'],
      ['image/png', ' Identity '],
    ] as const)(
      'un cuerpo %s con codificación %s pasa la comprobación de tipo y codificación',
      async (tipo, codificacion) => {
        const cuerpo = tipo.toLowerCase().startsWith('image/jpeg') ? await jpeg(400, 300) : png(400, 300);

        const respuesta = await subir(sesiones.e1, { tipo, codificacion, cuerpo });

        expect(respuesta.status, `${tipo} ${codificacion ?? ''}: ${respuesta.texto.slice(0, 200)}`).toBe(201);
      },
    );
  });

  describe('c) tamaño', () => {
    it('un Content-Length de 5 242 881 bytes responde 413 CARGA_EXCESIVA sin que el cuerpo llegue, para E1 y para el administrador', async () => {
      for (const cookie of [sesiones.e1, sesiones.admin]) {
        await rechazada(
          () => subir(cookie, { cuerpo: Buffer.alloc(8), largoDeclarado: MB5 + 1, plazoMs: 5000 }),
          413,
          'CARGA_EXCESIVA',
          'Content-Length de 5 MB + 1',
        );
      }
    });

    it('un cuerpo sin Content-Length (troceado) que pasa de 5 MB deja de leerse y responde 413', async () => {
      await rechazada(
        () => subir(sesiones.e1, { cuerpo: Buffer.alloc(MB5 + 64 * 1024), tipo: 'image/jpeg', troceado: true }),
        413,
        'CARGA_EXCESIVA',
        'troceado de más de 5 MB',
      );
    });

    it('el tamaño se decide antes que la celda, la clave y el alumno: 413 con una clave que falta y con un alumno que no existe', async () => {
      await rechazada(
        () =>
          subir(
            sesiones.e1,
            { cuerpo: Buffer.alloc(8), largoDeclarado: MB5 + 1, clave: null, plazoMs: 5000 },
            randomUUID(),
          ),
        413,
        'CARGA_EXCESIVA',
        '413 antes que 400 y 404',
      );
    });

    it('un cuerpo de 5 242 880 bytes exactos no se rechaza por tamaño: sigue a las demás comprobaciones (400 IMAGEN_NO_VALIDA, no 413)', async () => {
      const cuerpo = Buffer.alloc(MB5);
      expect(cuerpo.length).toBe(5_242_880);

      await rechazada(
        () => subir(sesiones.e1, { cuerpo, tipo: 'image/jpeg' }),
        400,
        'IMAGEN_NO_VALIDA',
        '5 242 880 bytes',
      );
    });

    it('el tipo se decide antes que el tamaño: un cuerpo de más de 5 MB con un tipo malo responde 400, no 413', async () => {
      await rechazada(
        () =>
          subir(sesiones.e1, { cuerpo: Buffer.alloc(8), largoDeclarado: MB5 + 1, tipo: 'image/gif', plazoMs: 5000 }),
        400,
        'IMAGEN_NO_VALIDA',
        'tipo antes que tamaño',
      );
    });
  });

  describe('d) la celda, la clave, el alumno, el consentimiento y el límite, en ese orden', () => {
    it.each([
      ['sin la cabecera', null],
      ['con una que no es UUID', 'no-es-un-uuid'],
      ['con una vacía', ''],
      ['enviada dos veces', [randomUUID(), randomUUID()]],
    ] as const)(
      'X-Clave-Idempotencia %s responde 400 SOLICITUD_INVALIDA con el campo X-Clave-Idempotencia',
      async (_nombre, clave) => {
        const respuesta = await rechazada(
          () => subir(sesiones.e1, { clave }),
          400,
          'SOLICITUD_INVALIDA',
          `clave ${JSON.stringify(clave)}`,
        );

        const campos = (respuesta.body?.['detalles'] as { errores?: { campo: string }[] } | undefined)?.errores ?? [];
        expect(campos.map((error) => error.campo)).toContain('X-Clave-Idempotencia');
      },
    );

    it('la clave se comprueba antes que el alumno: sin clave y con un alumno que no existe es 400, no 404; con la clave bien y el alumno que no existe es 404', async () => {
      await rechazada(() => subir(sesiones.e1, { clave: null }, randomUUID()), 400, 'SOLICITUD_INVALIDA', 'sin clave');
      await rechazada(() => subir(sesiones.e1, {}, randomUUID()), 404, 'NO_ENCONTRADO', 'alumno que no existe');
    });

    it('el alumno se comprueba antes que la imagen: con un alumno que no existe, de otra academia o INACTIVO, una imagen inválida es 404, no 400; con el de otro entrenador, 400 (041b)', async () => {
      const deOtro = await crearAlumnoDe014(esc, { claseIds: [esc.c2.id] });
      const deB = await crearAlumnoDe014(esc, { claseIds: [esc.e.lunesB.id], academia: 'B' });
      const inactivo = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });
      for (const id of [randomUUID(), deB.alumnoId, inactivo.alumnoId, 'no-es-un-uuid']) {
        await rechazada(
          () => subir(sesiones.e1, { cuerpo: Buffer.from('basura'), tipo: 'image/png' }, id),
          404,
          'NO_ENCONTRADO',
          `alumno ${id}`,
        );
      }
      await rechazada(
        () => subir(sesiones.e1, { cuerpo: Buffer.from('basura'), tipo: 'image/png' }, deOtro.alumnoId),
        400,
        'IMAGEN_NO_VALIDA',
        'el alumno de otro entrenador es visible',
      );
    });

    it('un alumno INACTIVO: el administrador recibe 409 ALUMNO_INACTIVO (antes que la imagen) y E1, que ya no lo tiene, el 404 de 012', async () => {
      const inactivo = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });

      const delAdmin = await rechazada(
        () => subir(sesiones.admin, { cuerpo: Buffer.from('basura'), tipo: 'image/png' }, inactivo.alumnoId),
        409,
        'ALUMNO_INACTIVO',
        'administrador con un INACTIVO',
      );
      await rechazada(() => subir(sesiones.e1, {}, inactivo.alumnoId), 404, 'NO_ENCONTRADO', 'E1 con un INACTIVO');
      expect(delAdmin.body?.['codigo']).toBe('ALUMNO_INACTIVO');
    });

    it('el consentimiento se comprueba antes que la imagen: sin consentimiento, una imagen inválida es 409 SIN_CONSENTIMIENTO_DE_IMAGEN, no 400', async () => {
      const sin = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], imagen: 'ninguna' });

      for (const cookie of [sesiones.e1, sesiones.admin]) {
        await rechazada(
          () => subir(cookie, { cuerpo: Buffer.from('basura'), tipo: 'image/png' }, sin.alumnoId),
          409,
          'SIN_CONSENTIMIENTO_DE_IMAGEN',
          'sin consentimiento',
        );
      }
    });

    it('el límite del mes se comprueba antes que la imagen: con 20 fotos del mes, una imagen inválida es 409 LIMITE_DE_MULTIMEDIA, no 400', async () => {
      await exigirFuncionalidadDe014(ctx);
      await sembrarFotosDelMes(ctx, { academiaId: A(), alumnoId: alumno.alumnoId, subidoPor: esc.E2.id }, 20);

      await rechazada(
        () => subir(sesiones.e1, { cuerpo: Buffer.from('basura'), tipo: 'image/png' }),
        409,
        'LIMITE_DE_MULTIMEDIA',
        'límite del mes',
      );
    });
  });

  describe('e) la imagen', () => {
    const RECHAZADAS: [string, () => Promise<{ cuerpo: Buffer; tipo: string }> | { cuerpo: Buffer; tipo: string }][] = [
      ['un cuerpo vacío', () => ({ cuerpo: Buffer.alloc(0), tipo: 'image/png' })],
      ['un PNG declarado como image/jpeg', () => ({ cuerpo: png(400, 300), tipo: 'image/jpeg' })],
      ['un JPEG declarado como image/png', async () => ({ cuerpo: await jpeg(400, 300), tipo: 'image/png' })],
      [
        'un texto declarado como image/png',
        () => ({ cuerpo: Buffer.from('hola, esto no es una foto'), tipo: 'image/png' }),
      ],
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
      [
        'un lado mayor que 8000 (8001 × 100)',
        () => ({ cuerpo: png(8001, 100, { profundidad: 1 }), tipo: 'image/png' }),
      ],
      [
        'un lado mayor que 8000 (100 × 8001)',
        () => ({ cuerpo: png(100, 8001, { profundidad: 1 }), tipo: 'image/png' }),
      ],
      [
        'más de 40 megapíxeles (8000 × 5001)',
        () => ({ cuerpo: png(8000, 5001, { profundidad: 1 }), tipo: 'image/png' }),
      ],
      [
        'más de 40 megapíxeles con los dos lados permitidos (7000 × 5715)',
        () => ({ cuerpo: png(7000, 5715, { profundidad: 1 }), tipo: 'image/png' }),
      ],
    ];

    it.each(RECHAZADAS)(
      '%s responde 400 IMAGEN_NO_VALIDA (para E1 y para el administrador) y no cambia nada',
      async (nombre, armar) => {
        const { cuerpo, tipo } = await armar();

        for (const cookie of [sesiones.e1, sesiones.admin]) {
          await rechazada(() => subir(cookie, { cuerpo, tipo }), 400, 'IMAGEN_NO_VALIDA', nombre);
        }
      },
    );

    it('todos los 400 IMAGEN_NO_VALIDA tienen el mismo cuerpo ({ codigo, mensaje }, sin detalles) y es el mismo de la 005b (el de PUT /api/alumnos/{id}/foto)', async () => {
      const referencia = await subirFotoPanel(ctx, rutaFotoAlumno(alumno.alumnoId), {
        cookie: sesiones.secretaria,
        tipo: 'image/gif',
        cuerpo: png(100, 100),
      });
      expect([referencia.status, codigoDe(referencia)], 'control: la 005b').toEqual([400, 'IMAGEN_NO_VALIDA']);
      const textos = new Set<string>();

      for (const [nombre, armar] of RECHAZADAS.slice(0, 9)) {
        const { cuerpo, tipo } = await armar();
        const respuesta = await subir(sesiones.e1, { cuerpo, tipo });
        expect(respuesta.status, nombre).toBe(400);
        expect(Object.keys(respuesta.body ?? {}).sort(), nombre).toEqual(['codigo', 'mensaje']);
        textos.add(respuesta.texto);
      }
      for (const [tipo, codificacion] of [
        ['image/gif', undefined],
        ['image/png', 'gzip'],
      ] as const) {
        const respuesta = await subir(sesiones.e1, { cuerpo: png(100, 100), tipo, codificacion });
        expect(respuesta.status).toBe(400);
        textos.add(respuesta.texto);
      }

      expect([...textos], 'hay más de un cuerpo distinto entre los 400').toEqual([referencia.texto]);
    });

    it.each([
      ['100 × 100 (el borde inferior)', () => ({ cuerpo: png(100, 100), tipo: 'image/png' })],
      ['8000 × 100', () => ({ cuerpo: png(8000, 100, { profundidad: 1 }), tipo: 'image/png' })],
      ['100 × 8000', () => ({ cuerpo: png(100, 8000, { profundidad: 1 }), tipo: 'image/png' })],
      [
        'un JPEG de 200 × 100 con orientación 6',
        async () => ({ cuerpo: await jpeg(200, 100, { orientacion: 6 }), tipo: 'image/jpeg' }),
      ],
    ])('%s se acepta (201)', async (nombre, armar) => {
      const { cuerpo, tipo } = await armar();

      const respuesta = await subir(sesiones.e1, { cuerpo, tipo });

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 200)}`).toBe(201);
    });
  });

  describe('los rechazos no escriben nada, también juntos', () => {
    it('una tanda de rechazos de cada comprobación deja las tablas, la auditoría y el almacén exactamente como estaban', async () => {
      const antes = await instantanea();
      const rechazos = [
        subir(sesiones.secretaria),
        subir(sesiones.e1, { tipo: 'image/gif' }),
        subir(sesiones.e1, { cuerpo: Buffer.alloc(8), largoDeclarado: MB5 + 1, plazoMs: 5000 }),
        subir(sesiones.e1, { clave: null }),
        subir(sesiones.e1, {}, randomUUID()),
        subir(sesiones.e1, { cuerpo: Buffer.from('basura'), tipo: 'image/png' }),
      ];

      const estados = (await Promise.all(rechazos)).map((respuesta) => respuesta.status);

      expect(estados).toEqual([403, 400, 413, 400, 404, 400]);
      expect(await instantanea()).toEqual(antes);
      expect(await multimediaDe(A(), alumno.alumnoId)).toEqual([]);
    });
  });

  describe('otros métodos', () => {
    it('PUT, PATCH y DELETE sobre la dirección de la subida responden como una ruta inexistente (con y sin cuerpo)', async () => {
      const inexistente = `${rutaSubir(alumno.alumnoId)}/no-existe`;
      for (const conCuerpo of [true, false]) {
        for (const metodo of ['PUT', 'PATCH', 'DELETE']) {
          const opciones = { cookie: sesiones.e1, cuerpo: conCuerpo ? { x: 1 } : undefined };
          const real = await pedirCrudo(ctx.app, metodo, rutaSubir(alumno.alumnoId), opciones);
          const control = await pedirCrudo(ctx.app, metodo, inexistente, opciones);

          expect([real.status, real.body?.['codigo']], `${metodo} ${conCuerpo ? 'con' : 'sin'} cuerpo`).toEqual([
            control.status,
            control.body?.['codigo'],
          ]);
          expect(real.texto, `${metodo} ${conCuerpo ? 'con' : 'sin'} cuerpo`).toBe(control.texto);
        }
      }
      expect(await multimediaDe(A(), alumno.alumnoId)).toEqual([]);
    });
  });
});
