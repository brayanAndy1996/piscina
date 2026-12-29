// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 13; D-43, aprobada por Bryan el 23/12/2026): R1 pierde el filtro `codigo`: pasa a ser un parámetro de más (400).
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  instantaneaDeLaAcademia,
} from '../../utilidades/escenario-pagos';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';
import {
  type AppReportes,
  AHORA_033,
  camposDelError,
  codigoDe,
  crearAppReportes,
  exigirGeneradoresInyectables,
  exigirRutasDeReportes,
  GeneradorQueAnota,
  RANGO_DE_NOVIEMBRE,
  REPORTES_033A,
  rutaDe,
} from '../../utilidades/reportes';

// Criterios 1, 2, 3 y 4 (críticos; 2.1, D-42 punto 2, D-29, D-23): quién ve `ingresos`, `ingresos-diarios`, `cierres-caja` y `opciones`, con sus `/xlsx` y `/pdf`.
//   1. AD y S reciben 200; E y AL, 403 SIN_PERMISO; sin sesión o solo con la cookie del Superadmin (aq_plataforma), 401 NO_AUTENTICADO; academia suspendida, 403 ACADEMIA_SUSPENDIDA; cambio de contraseña pendiente,
//      403 CAMBIO_DE_CLAVE_OBLIGATORIO.
//   2. Orden: sesión → academia activa → cambio obligatorio → permiso → alcance → parámetros → persona propia → lectura. Un 403 va antes que un 400 y ninguna respuesta de error lee. `HEAD` responde 404 y POST, PUT,
//      PATCH y DELETE, 404. Todas las respuestas, también las de error y las de archivo, llevan `Cache-Control: no-store`. Ningún reporte escribe ni audita.
//   3. El alcance sale de la matriz (`alcanceDeCajas(rol)`), no del nombre del rol: una celda distinta de TODO y SU_CAJA responde 403 SIN_PERMISO; si la secretaria tuviera TODO, vería lo mismo que el administrador.
//   4. Cada ruta acepta solo los parámetros de su contrato, uno por nombre: `academiaId`, uno inventado, uno repetido o uno con forma inválida responden 400 SOLICITUD_INVALIDA, sin leer nada.
// Lecturas elegidas: (1) «leer» se mide con las transacciones `REPEATABLE READ` que abre la API (`lecturasAbiertas`: cada reporte abre exactamente una); (2) «no escribe ni audita» se mide con el estado de la base antes
// y después; (3) los generadores del Excel y del PDF se reemplazan por unos falsos (criterio 37): aquí solo importan las cabeceras; (4) el criterio 3 se prueba cambiando la celda de la matriz en memoria (la API y la
// prueba comparten el proceso) y se restaura siempre. R8, R9 y R14 son de la 033b.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
type Galletas = ReturnType<typeof cookiesDePagos>;

const RUTAS_JSON = REPORTES_033A.map((reporte) => rutaDe(reporte));
const RUTAS_DE_ARCHIVO = REPORTES_033A.flatMap((reporte) => (['xlsx', 'pdf'] as const).map((f) => rutaDe(reporte, f)));
const RUTA_OPCIONES = rutaDe('opciones');
const TODAS = [...RUTAS_JSON, ...RUTAS_DE_ARCHIVO, RUTA_OPCIONES];

const CONTENT_TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('los reportes de dinero: permisos, orden de las comprobaciones y parámetros (criterios 1 a 4)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: Galletas;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033, excel, pdf });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(async () => {
    exigirRutasDeReportes(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_033);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const estado = async () => ({ a: await instantaneaDeLaAcademia(e.A.id), b: await instantaneaDeLaAcademia(e.B.id) });
  const sinCifras = (texto: string) => expect(texto).not.toMatch(/"porDia"|"cobros"|"porSemana"|"neto"|"totales"/);

  describe('quién lee (criterio 1)', () => {
    it.each(['admin', 'admin2', 'adminB'] as const)(
      'criterio 1: %s recibe 200 en las cuatro rutas JSON y en las seis de archivo, con no-store, y leer no escribe ni audita',
      async (quien) => {
        const antes = await estado();

        for (const ruta of TODAS) {
          const respuesta = await ctx.http.get(ruta, cookies[quien]);

          expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
          expect(respuesta.cacheControl, ruta).toBe('no-store');
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 1: la secretaria de A recibe 200 en las mismas diez rutas, con su alcance SU_CAJA', async () => {
      const antes = await estado();

      for (const ruta of TODAS) {
        const respuesta = await ctx.http.get(ruta, cookies.secretaria);

        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(respuesta.cacheControl, ruta).toBe('no-store');
        if (RUTAS_JSON.includes(ruta)) expect(respuesta.body?.['alcance'], ruta).toBe('SU_CAJA');
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 1: el administrador recibe alcance TODO en los tres reportes JSON y cada reporte abre una sola transacción de lectura REPEATABLE READ', async () => {
      for (const ruta of RUTAS_JSON) {
        ctx.reiniciarContadores();

        const respuesta = await ctx.http.get(ruta, cookies.admin);

        expect(respuesta.status, ruta).toBe(200);
        expect(respuesta.body?.['alcance'], ruta).toBe('TODO');
        expect(ctx.lecturasAbiertas(), `${ruta}: una sola lectura`).toBe(1);
      }
    });

    it('criterio 1: las rutas de archivo responden el tipo de contenido de su formato, como adjunto, con no-store y sin pasar por el JSON', async () => {
      for (const reporte of REPORTES_033A) {
        const excelResp = await ctx.http.get(rutaDe(reporte, 'xlsx'), cookies.admin);
        const pdfResp = await ctx.http.get(rutaDe(reporte, 'pdf'), cookies.admin);

        expect(excelResp.headers.get('content-type'), reporte).toBe(CONTENT_TYPE_XLSX);
        expect(pdfResp.headers.get('content-type'), reporte).toBe('application/pdf');
        for (const [respuesta, extension] of [
          [excelResp, 'xlsx'],
          [pdfResp, 'pdf'],
        ] as const) {
          expect(respuesta.headers.get('content-disposition'), `${reporte}.${extension}`).toMatch(
            new RegExp(`^attachment; filename="[\\x20-\\x7e]+\\.${extension}"$`),
          );
          expect(respuesta.cacheControl).toBe('no-store');
          expect(respuesta.body, 'una descarga no es un JSON').toBeNull();
        }
      }
    });

    it.each(['entrenador', 'alumno'] as Rol[])(
      'criterio 1: el rol %s recibe 403 SIN_PERMISO en todas las rutas, sin cifras, sin leer y sin escribir ni auditar, también con parámetros (el 403 va antes que el 400)',
      async (rol) => {
        const antes = await estado();

        for (const ruta of TODAS) {
          for (const consulta of [
            '',
            `?academiaId=${e.B.id}`,
            '?x=1&x=2',
            '?desde=basura',
            `?${RANGO_DE_NOVIEMBRE}&metodo=BITCOIN`,
          ]) {
            const respuesta = await ctx.http.get(`${ruta}${consulta}`, cookies[rol]);

            expect(respuesta.status, `${ruta}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(403);
            expect(codigoDe(respuesta), `${ruta}${consulta}`).toBe('SIN_PERMISO');
            expect(respuesta.cacheControl, `${ruta}${consulta}`).toBe('no-store');
            expect(respuesta.headers.get('content-disposition')).toBeNull();
            sinCifras(respuesta.texto);
          }
        }
        expect(ctx.lecturasAbiertas(), 'ninguna respuesta de error lee').toBe(0);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 1: sin sesión, con un token falso o con una cookie vacía responde 401 NO_AUTENTICADO en todas las rutas, también con parámetros', async () => {
      const antes = await estado();

      for (const cookie of [undefined, 'aq_sesion=no-es-un-token', 'aq_sesion=']) {
        for (const ruta of TODAS) {
          for (const consulta of ['', `?academiaId=${e.B.id}`, '?x=1']) {
            const respuesta = await ctx.http.get(`${ruta}${consulta}`, cookie);

            expect(respuesta.status, `${cookie} ${ruta}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(401);
            expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
            expect(respuesta.cacheControl).toBe('no-store');
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 1: solo con la cookie del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO en todas las rutas: el Superadmin no ve los datos de una academia (D-29)', async () => {
      const antes = await estado();
      const cookieDelSuperadmin = cookieDeSesion(e.superadmin, AHORA_033);

      for (const ruta of TODAS) {
        for (const consulta of ['', `?academiaId=${e.A.id}`]) {
          const respuesta = await ctx.http.get(`${ruta}${consulta}`, cookieDelSuperadmin);

          expect(respuesta.status, `${ruta}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(401);
          expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
          sinCifras(respuesta.texto);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await estado()).toEqual(antes);
    });
  });

  describe('academia suspendida y cambio de contraseña pendiente (criterios 1 y 2)', () => {
    afterEach(async () => {
      await fijarEstadoDeAcademia(e.A.id, 'ACTIVA');
      for (const usuario of [e.secretariaA, e.entrenadorA, e.adminA]) {
        await actualizarUsuario(e.A.id, usuario.id, { debe_cambiar_clave: false });
      }
    });

    it('criterio 1: con el cambio de contraseña pendiente responde 403 CAMBIO_DE_CLAVE_OBLIGATORIO, antes que el permiso y que los parámetros, en todas las rutas', async () => {
      const adminPendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(e.A.id, e.entrenadorA.id, { debe_cambiar_clave: true });

      for (const cookie of [cookieDeUsuario(adminPendiente, AHORA_033), cookies.secretaria, cookies.entrenador]) {
        for (const ruta of TODAS) {
          for (const consulta of ['', `?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.get(`${ruta}${consulta}`, cookie);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${ruta}${consulta}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 1: con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA a todos los roles de A en todas las rutas (antes que el cambio obligatorio y el permiso) y B sigue leyendo', async () => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

      for (const rol of ['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[]) {
        for (const ruta of TODAS) {
          for (const consulta of ['', `?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.get(`${ruta}${consulta}`, cookies[rol]);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${ruta}${consulta}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      for (const ruta of TODAS) {
        const deB = await ctx.http.get(ruta, cookies.adminB);
        expect(deB.status, `${ruta}: ${deB.texto.slice(0, 200)}`).toBe(200);
      }
    });
  });

  describe('HEAD y los demás métodos (criterio 2)', () => {
    it.each(['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[])(
      'criterio 2: HEAD con la sesión de %s responde 404 con el JSON de error de siempre y sin cuerpo en todas las rutas, con barra final y con parámetros, sin escribir ni auditar',
      async (rol) => {
        const antes = await estado();

        for (const ruta of TODAS) {
          for (const direccion of [ruta, `${ruta}/`, `${ruta}?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.enviar('HEAD', direccion, cookies[rol]);

            expect(respuesta.status, `HEAD ${direccion}`).toBe(404);
            expect(respuesta.headers.get('content-type'), `HEAD ${direccion}`).toContain('application/json');
            expect(respuesta.cacheControl, `HEAD ${direccion}`).toBe('no-store');
            expect(respuesta.cuerpo.length, `HEAD ${direccion}`).toBe(0);
          }
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 2: HEAD responde lo mismo que PATCH sobre la misma dirección: 401 sin sesión y 404 con sesión', async () => {
      for (const ruta of TODAS) {
        for (const [cookie, esperado] of [
          [undefined, 401],
          [cookies.admin, 404],
        ] as const) {
          const delHead = await ctx.http.enviar('HEAD', ruta, cookie);
          const delPatch = await ctx.http.enviar('PATCH', ruta, cookie, {});

          expect(delPatch.status, ruta).toBe(esperado);
          expect(delHead.status, ruta).toBe(delPatch.status);
          expect(delHead.headers.get('content-type'), ruta).toBe(delPatch.headers.get('content-type'));
        }
      }
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 2: %s en las rutas de los reportes no existe (404 NO_ENCONTRADO) para el administrador, con o sin cuerpo, sin escribir ni auditar, y sin sesión responde 401 NO_AUTENTICADO',
      async (metodo) => {
        const antes = await estado();

        for (const ruta of TODAS) {
          for (const cuerpo of [undefined, {}, { academiaId: e.B.id }]) {
            const respuesta = await ctx.http.enviar(metodo, ruta, cookies.admin, cuerpo);

            expect(respuesta.status, `${metodo} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toBe(404);
            expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
          }
          const sinSesion = await ctx.http.enviar(metodo, ruta, undefined, {});
          expect(sinSesion.status, `${metodo} ${ruta} sin sesión`).toBe(401);
          expect(codigoDe(sinSesion)).toBe('NO_AUTENTICADO');
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
        expect(await estado()).toEqual(antes);
      },
    );
  });

  describe('el alcance sale de la matriz (criterio 3)', () => {
    const fila = MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS as unknown as Record<string, unknown>;
    let original: Record<string, unknown>;

    beforeEach(() => {
      original = { ...fila };
    });
    afterEach(() => {
      for (const clave of Object.keys(fila)) delete fila[clave];
      Object.assign(fila, original);
    });

    it('criterio 3: con la celda de ADMIN vacía o ausente responde 403 SIN_PERMISO en todas las rutas (falla cerrada), sin leer', async () => {
      const respuestas = [];
      fila['ADMIN'] = '';
      for (const ruta of TODAS) respuestas.push(await ctx.http.get(ruta, cookies.admin));
      delete fila['ADMIN'];
      for (const ruta of TODAS) respuestas.push(await ctx.http.get(`${ruta}?academiaId=${e.B.id}`, cookies.admin));

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
        sinCifras(respuesta.texto);
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 3: con la celda de ADMIN en SU_CAJA, el administrador lee los tres reportes con alcance SU_CAJA (decide la celda, no el nombre del rol) y con la de SECRETARIA en TODO lee con alcance TODO', async () => {
      fila['ADMIN'] = 'SU_CAJA';
      const comoSuCaja = await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookies.admin);
      fila['ADMIN'] = 'TODO';
      fila['SECRETARIA'] = 'TODO';
      const secretariaConTodo = await ctx.http.get(
        rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE),
        cookies.secretaria,
      );
      const archivo = await ctx.http.get(rutaDe('cierres-caja', 'xlsx', RANGO_DE_NOVIEMBRE), cookies.secretaria);

      expect(comoSuCaja.status, comoSuCaja.texto.slice(0, 200)).toBe(200);
      expect(comoSuCaja.body?.['alcance']).toBe('SU_CAJA');
      expect(secretariaConTodo.status, secretariaConTodo.texto.slice(0, 200)).toBe(200);
      expect(secretariaConTodo.body?.['alcance']).toBe('TODO');
      expect(archivo.status).toBe(200);
    });

    it('criterio 3: con la secretaria en TODO, un personaId de otra persona de A ya no es 403; y la matriz queda como estaba', async () => {
      fila['SECRETARIA'] = 'TODO';

      const deAdmin = await ctx.http.get(
        rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${e.adminA.id}`),
        cookies.secretaria,
      );
      for (const clave of Object.keys(fila)) delete fila[clave];
      Object.assign(fila, original);
      const normal = await ctx.http.get(
        rutaDe('ingresos', undefined, `${RANGO_DE_NOVIEMBRE}&personaId=${e.adminA.id}`),
        cookies.secretaria,
      );

      expect(deAdmin.status, deAdmin.texto.slice(0, 200)).toBe(200);
      expect([normal.status, codigoDe(normal)]).toEqual([403, 'SIN_PERMISO']);
      expect(MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS).toEqual({ ADMIN: 'TODO', SECRETARIA: 'SU_CAJA' });
    });
  });

  describe('qué recibe cada ruta (criterio 4)', () => {
    const DEL_RANGO = [
      'academiaId=__B__',
      'academia_id=__B__',
      'academia=academia-b',
      'x=1',
      'x',
      'x=',
      'x=1&x=2',
      'academiaId[]=a',
      'academiaId[a]=1',
      'limit=5',
      'desde=2026-11-01&desde=2026-11-02',
      'hasta=2026-11-11&hasta=2026-11-10',
      'personaId=__B_PERSONA__&personaId=__B_PERSONA__',
      'desde=basura',
      'desde=2026-02-30',
      'desde=2026-1-1',
      'hasta=basura',
      'hasta=2026-11-12',
      'desde=2026-11-11&hasta=2026-11-01',
      'desde=1999-12-31',
      'desde=2025-11-01&hasta=2026-11-01',
      'personaId=no-es-uuid',
    ];
    const SOLO_DE_R1 = [
      'metodo=BITCOIN',
      'concepto=XYZ',
      'planId=no-es-uuid',
      'codigo=ab',
      'codigo=ABC%24%25',
      'codigo=VERANO26',
      'metodo=YAPE&metodo=EFECTIVO',
    ];
    // R2 y R3 no aceptan los filtros de R1 (cada ruta acepta solo los parámetros de su contrato).
    const DE_OTRO_REPORTE = [
      'metodo=YAPE',
      'concepto=MENSUALIDAD',
      'planId=__PLAN__',
      'codigo=VERANO26',
      'estado=PENDIENTE_VERIFICACION',
    ];

    const sustituir = (consulta: string) =>
      consulta.replaceAll('__B__', e.B.id).replaceAll('__B_PERSONA__', e.adminB.id).replaceAll('__PLAN__', e.plan.id);

    const casos = (reporte: string): string[] => [
      ...DEL_RANGO,
      ...(reporte === 'ingresos' ? SOLO_DE_R1 : DE_OTRO_REPORTE),
    ];

    it.each(REPORTES_033A)(
      'criterio 4: «%s» (JSON, /xlsx y /pdf) con un parámetro de más, repetido o con forma inválida responde 400 SOLICITUD_INVALIDA al administrador y a la secretaria, sin leer, sin escribir y sin archivo',
      async (reporte) => {
        const antes = await estado();

        for (const consulta of casos(reporte)) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            for (const cookie of [cookies.admin, cookies.secretaria]) {
              const direccion = rutaDe(reporte, formato, sustituir(consulta));
              const respuesta = await ctx.http.get(direccion, cookie);

              expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
              expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
              expect(respuesta.cacheControl, direccion).toBe('no-store');
              expect(respuesta.headers.get('content-disposition'), direccion).toBeNull();
              sinCifras(respuesta.texto);
            }
          }
        }
        expect(ctx.lecturasAbiertas(), 'un 400 no lee nada').toBe(0);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 4: el 400 de un valor inválido nombra su campo (desde, hasta, personaId, metodo, concepto, planId)', async () => {
      const casosDeCampo: [string, string][] = [
        ['desde=basura', 'desde'],
        ['desde=2026-02-30', 'desde'],
        ['hasta=basura', 'hasta'],
        ['hasta=2026-11-12', 'hasta'],
        ['desde=2026-11-11&hasta=2026-11-01', 'desde'],
        ['personaId=no-es-uuid', 'personaId'],
        ['metodo=BITCOIN', 'metodo'],
        ['concepto=XYZ', 'concepto'],
        ['planId=no-es-uuid', 'planId'],
        ['desde=2026-11-01&desde=2026-11-02', 'desde'],
      ];

      for (const [consulta, campo] of casosDeCampo) {
        const respuesta = await ctx.http.get(rutaDe('ingresos', undefined, consulta), cookies.admin);

        expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
        expect(camposDelError(respuesta), consulta).toContain(campo);
      }
    });

    it('criterio 4: opciones no recibe ningún parámetro: cualquiera, también repetido o vacío, responde 400 SOLICITUD_INVALIDA', async () => {
      const antes = await estado();

      for (const consulta of [
        'academiaId=__B__',
        'x=1',
        'x',
        'x=1&x=2',
        'desde=2026-11-01',
        'personaId=__B_PERSONA__',
        'limit=5',
      ]) {
        for (const cookie of [cookies.admin, cookies.secretaria]) {
          const respuesta = await ctx.http.get(`${RUTA_OPCIONES}?${sustituir(consulta)}`, cookie);

          expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
          expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
          expect(respuesta.cacheControl).toBe('no-store');
        }
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 4: los parámetros válidos de cada ruta, y un «?» vacío, responden 200', async () => {
      const validas: Record<string, string[]> = {
        ingresos: [
          '',
          '?',
          `?${RANGO_DE_NOVIEMBRE}`,
          '?desde=2026-11-01',
          '?hasta=2026-11-11',
          `?${RANGO_DE_NOVIEMBRE}&metodo=YAPE&concepto=MENSUALIDAD&planId=${'__PLAN__'}`,
          '?desde=2025-11-01&hasta=2026-10-31',
        ],
        'ingresos-diarios': [
          '',
          '?',
          `?${RANGO_DE_NOVIEMBRE}`,
          '?hasta=2026-11-10',
          `?${RANGO_DE_NOVIEMBRE}&personaId=__ADMIN__`,
        ],
        'cierres-caja': [
          '',
          '?',
          `?${RANGO_DE_NOVIEMBRE}`,
          '?desde=2026-11-01',
          `?${RANGO_DE_NOVIEMBRE}&personaId=__ADMIN__`,
        ],
      };

      for (const [reporte, consultas] of Object.entries(validas)) {
        for (const consulta of consultas) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            const direccion = `${rutaDe(reporte, formato)}${consulta.replaceAll('__PLAN__', e.plan.id).replaceAll('__ADMIN__', e.adminA.id)}`;
            const respuesta = await ctx.http.get(direccion, cookies.admin);

            expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          }
        }
      }
    });

    it('criterio 2: un 403 va antes que un 400, y un 400 antes que la comprobación de la persona propia: la secretaria con un personaId mal formado recibe 400, y con uno bien formado de otra persona, 403', async () => {
      const malFormado = await ctx.http.get(rutaDe('ingresos', undefined, 'personaId=no-es-uuid'), cookies.secretaria);
      const deOtra = await ctx.http.get(rutaDe('ingresos', undefined, `personaId=${e.adminA.id}`), cookies.secretaria);
      const deOtraConFecha = await ctx.http.get(
        rutaDe('ingresos', undefined, `personaId=${e.adminA.id}&desde=basura`),
        cookies.secretaria,
      );

      expect([malFormado.status, codigoDe(malFormado)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([deOtra.status, codigoDe(deOtra)]).toEqual([403, 'SIN_PERMISO']);
      expect(
        [deOtraConFecha.status, codigoDe(deOtraConFecha)],
        'los parámetros se validan antes que la persona propia',
      ).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(ctx.lecturasAbiertas()).toBe(0);
    });
  });

  describe('opciones según el alcance (criterio 40, parte de acceso)', () => {
    it('criterio 40: opciones responde 200 al administrador y a la secretaria y 403 al entrenador y al alumno', async () => {
      const respuestas = {
        admin: await ctx.http.get(RUTA_OPCIONES, cookies.admin),
        secretaria: await ctx.http.get(RUTA_OPCIONES, cookies.secretaria),
        entrenador: await ctx.http.get(RUTA_OPCIONES, cookies.entrenador),
        alumno: await ctx.http.get(RUTA_OPCIONES, cookies.alumno),
      };

      expect(respuestas.admin.status).toBe(200);
      expect(respuestas.secretaria.status).toBe(200);
      expect([respuestas.entrenador.status, codigoDe(respuestas.entrenador)]).toEqual([403, 'SIN_PERMISO']);
      expect([respuestas.alumno.status, codigoDe(respuestas.alumno)]).toEqual([403, 'SIN_PERMISO']);
    });
  });
});
