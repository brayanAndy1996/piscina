// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import {
  crearAlumnoDe014,
  cuerpoConsentimiento,
  exigirFuncionalidadDe014,
  type FotoSembrada,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaBorrar,
  rutaConsentimiento,
  rutaLista,
  rutaMiArchivo,
  rutaMiniatura,
  rutaMiMiniatura,
  rutaSubir,
  sembrarFoto,
  subirMultimedia,
  ejecutarLimpieza,
} from '../../utilidades/escenario-multimedia';
import { grabarSentencias, pedirCrudo } from '../../utilidades/escenario-panel';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Pruebas de la implementación (no protegidas) del criterio 26 de la 014a (prueba obligatoria, Ley 29733, criterio 43 de 002): las respuestas 200 y 201 de las rutas nuevas llevan `Cache-Control: no-store`; `HEAD` sobre
// `/api/multimedia` y lo que cuelga responde 404 sin leer las tablas del negocio (`/multimedia` está en `PREFIJOS_SIN_HEAD`, igual que `/alumnos` y `/mi-panel`); con el registro técnico en `trace`, ninguna línea de una subida, una
// lectura, un borrado o una vuelta de la tarea lleva nombres, claves, rutas del almacén, el cuerpo ni bytes de la imagen (tampoco en base64).

type Cabeceras = Headers | Record<string, string | string[] | undefined>;
const cabecera = (respuesta: { headers: Cabeceras }, nombre: string): string | string[] | null | undefined =>
  respuesta.headers instanceof Headers ? respuesta.headers.get(nombre) : respuesta.headers[nombre];

describe('cabeceras, HEAD y registro técnico de las fotos (criterio 26)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let foto: FotoSembrada;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id],
      dni: '37123488',
      nombres: 'Zoilo',
      apellidos: 'RegistradoFotosZq',
    });
    await exigirFuncionalidadDe014(ctx);
    foto = await sembrarFoto(ctx, { academiaId: esc.e.A.id, alumnoId: alumno.alumnoId, subidoPor: esc.E1.id });
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (ruta: string, metodo = 'GET', cookie: string | undefined = sesiones.e1, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });

  it('las respuestas 200 y 201 de las rutas nuevas llevan Cache-Control: no-store', async () => {
    const sinConsentimiento = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], imagen: 'ninguna' });
    const casos: [string, () => Promise<{ status: number; headers: Cabeceras }>, number][] = [
      [
        'POST …/multimedia/alumnos/{id} (201)',
        () => subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1 }),
        201,
      ],
      ['GET …/multimedia/alumnos/{id}', () => pedir(rutaLista(alumno.alumnoId)), 200],
      ['GET …/archivo', () => pedir(rutaArchivo(foto.id)), 200],
      ['GET …/miniatura', () => pedir(rutaMiniatura(foto.id)), 200],
      ['GET /api/mi-panel/multimedia', () => pedir(RUTA_MI_GALERIA, 'GET', alumno.cookie), 200],
      ['GET /api/mi-panel/multimedia/{id}/archivo', () => pedir(rutaMiArchivo(foto.id), 'GET', alumno.cookie), 200],
      ['GET /api/mi-panel/multimedia/{id}/miniatura', () => pedir(rutaMiMiniatura(foto.id), 'GET', alumno.cookie), 200],
      [
        'GET …/consentimiento-imagen',
        () => pedir(rutaConsentimiento(alumno.alumnoId), 'GET', sesiones.secretaria),
        200,
      ],
      [
        'POST …/consentimiento-imagen (201)',
        () =>
          pedir(
            rutaConsentimiento(sinConsentimiento.alumnoId),
            'POST',
            sesiones.secretaria,
            cuerpoConsentimiento(true),
          ),
        201,
      ],
      [
        'POST …/consentimiento-imagen (200, repetida)',
        () =>
          pedir(
            rutaConsentimiento(sinConsentimiento.alumnoId),
            'POST',
            sesiones.secretaria,
            cuerpoConsentimiento(true),
          ),
        200,
      ],
    ];

    for (const [nombre, enviar, estado] of casos) {
      const respuesta = await enviar();

      expect(respuesta.status, nombre).toBe(estado);
      expect(cabecera(respuesta, 'cache-control'), nombre).toBe('no-store');
    }
  });

  it('la subida repetida (200) y los errores de la subida también llevan no-store', async () => {
    const clave = randomUUID();
    const primera = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1, clave });
    const repetida = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1, clave });
    const sinClave = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1, clave: null });

    expect([primera.status, repetida.status, sinClave.status]).toEqual([201, 200, 400]);
    for (const respuesta of [primera, repetida, sinClave])
      expect(cabecera(respuesta, 'cache-control')).toBe('no-store');
  });

  it('el borrado (204) lleva no-store', async () => {
    const respuesta = await pedir(rutaBorrar(foto.id), 'DELETE');

    expect(respuesta.status).toBe(204);
    expect(cabecera(respuesta, 'cache-control')).toBe('no-store');
  });

  it('HEAD sobre /api/multimedia y lo que cuelga responde 404 sin cuerpo y sin leer las tablas del negocio, con la sesión del administrador, con la del entrenador y sin sesión', async () => {
    const TABLAS =
      /\b(alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|configuraciones|pagos|planes|clases|multimedia|consentimientos|fichas_medicas|apoderados)\b/i;
    const rutas = [
      rutaSubir(alumno.alumnoId),
      `${rutaSubir(alumno.alumnoId)}/`,
      rutaArchivo(foto.id),
      rutaMiniatura(foto.id),
      rutaBorrar(foto.id),
      '/api/MULTIMEDIA/alumnos/x',
      RUTA_MI_GALERIA,
      rutaMiArchivo(foto.id),
      rutaConsentimiento(alumno.alumnoId),
    ];

    for (const [nombre, cookie] of [
      ['administrador', sesiones.admin],
      ['entrenador', sesiones.e1],
      ['sin sesión', undefined],
    ] as const) {
      for (const ruta of rutas) {
        const { resultado, sentencias } = await grabarSentencias(() => pedir(ruta, 'HEAD', cookie));

        if (cookie === undefined) {
          const delCarnet = await pedir('/api/mi-carnet', 'HEAD', cookie);
          expect([resultado.status, resultado.texto], `${nombre} ${ruta}`).toEqual([delCarnet.status, delCarnet.texto]);
        } else {
          expect([resultado.status, resultado.texto], `${nombre} ${ruta}`).toEqual([404, '']);
        }
        expect(
          sentencias.filter((sentencia) => TABLAS.test(sentencia) && !/\b(usuarios|academias)\b/i.test(sentencia)),
          `${nombre} ${ruta}: HEAD no lee las tablas del negocio`,
        ).toEqual([]);
      }
    }
    // Un GET sigue funcionando después de los HEAD.
    expect((await pedir(rutaLista(alumno.alumnoId))).status).toBe(200);
  });

  it('la clave de idempotencia de la subida no sale en el registro técnico (la cabecera se redacta, ataque ronda 1, F-3)', async () => {
    lineas.length = 0;
    const clave = randomUUID();

    const respuesta = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1, clave });

    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(201);
    expect(lineas.length, 'hubo líneas de registro que revisar').toBeGreaterThan(0);
    expect(lineas.join('\n')).not.toContain(clave);
    expect(lineas.join('\n')).toContain('[Redactado]');
  });

  it('con el registro técnico en trace, ninguna línea de una subida, una lectura, un borrado o una vuelta de la tarea lleva nombres, claves, rutas del almacén, el cuerpo ni bytes de la imagen', async () => {
    lineas.length = 0;
    const subida = await subirMultimedia(ctx, alumno.alumnoId, { cookie: sesiones.e1 });
    const lectura = await pedir(rutaLista(alumno.alumnoId));
    const archivo = await pedir(rutaArchivo(foto.id));
    const galeria = await pedir(RUTA_MI_GALERIA, 'GET', alumno.cookie);
    const borrado = await pedir(rutaBorrar(foto.id), 'DELETE');
    await sembrarFoto(ctx, {
      academiaId: esc.e.A.id,
      alumnoId: alumno.alumnoId,
      subidoPor: esc.E1.id,
      estado: 'ELIMINADA',
    });
    await ejecutarLimpieza(ctx, new Date(Date.now() + 3_600_000));

    expect([subida.status, lectura.status, archivo.status, galeria.status, borrado.status]).toEqual([
      201, 200, 200, 200, 204,
    ]);
    expect(lineas.length, 'el registro técnico en trace debe tener líneas de estas peticiones').toBeGreaterThan(0);
    const registro = lineas.join('\n');
    const sembradas = [foto.archivoClave, foto.miniaturaClave];
    const subidaId = (subida.body as { multimedia: { id: string } }).multimedia.id;
    for (const secreto of [
      alumno.dni,
      'Zoilo',
      'RegistradoFotosZq',
      esc.E1.nombres,
      esc.E1.apellidos,
      'academias/',
      '/multimedia/foto-',
      '/multimedia/miniatura-',
      ...sembradas,
      foto.bytes.toString('base64').slice(0, 64),
      foto.bytesMiniatura.toString('base64').slice(0, 64),
      '"archivoClave"',
      '"miniaturaClave"',
      '"archivo_clave"',
    ]) {
      expect(registro, `el registro no puede llevar «${secreto}»`).not.toContain(secreto);
    }
    expect(registro, 'el registro no lleva el id de la foto subida junto a una clave').not.toContain(`${subidaId}.jpg`);
    for (const respuesta of [subida, lectura, galeria]) {
      expect(registro, 'el registro no lleva el cuerpo de la respuesta').not.toContain(respuesta.texto);
    }
  });
});
