// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 7, 12 y 13; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): R9 es `ajustes-de-monto` y su filtro es `ajustadoPorId` (antes el código).
// Actualizada por la 044 (spec 044-reporte-inscripciones-en-linea, criterio 4; D-43 punto 21, aprobada por Bryan el 26/12/2026): `opciones` suma `INSCRIPCIONES_EN_LINEA` al final para el administrador (de seis a siete reportes); la secretaria no lo recibe.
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
  GeneradorQueAnota,
  nombreDeOpcion,
  rutaDe,
} from '../../utilidades/reportes';
import {
  consultaDe033b,
  exigirRutasDe033b,
  RANGO_DE_DIAS_033B,
  RANGO_DE_MESES_033B,
  REPORTES_033B,
  type ReporteDe033b,
} from '../../utilidades/reportes-033b';

// Criterios 1, 2, 3, 4 y 40 (críticos; 2.1, D-42 punto 2, D-29, D-23) para R8 `pagos-yape-transferencia`, R9 `ajustes-de-monto` y R14 `pagos-entrenadores`, con sus `/xlsx` y `/pdf`:
//   1. AD recibe 200 en los tres; S recibe 200 en R8 (criterio 8) y 403 SIN_PERMISO en R9 y R14 (P2); E y AL, 403 en los tres. Sin sesión o solo con la cookie del Superadmin, 401 NO_AUTENTICADO; academia suspendida, 403
//      ACADEMIA_SUSPENDIDA; cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO.
//   2. Orden: sesión → academia activa → cambio obligatorio → permiso → alcance (R9 y R14 exigen TODO) → parámetros → lectura. Un 403 va antes que un 400 y ninguna respuesta de error lee. `HEAD` responde 404 y POST, PUT,
//      PATCH y DELETE, 404. Todas las respuestas, también las de error y las de archivo, llevan `Cache-Control: no-store`. Ningún reporte escribe ni audita.
//   3. El alcance sale de la matriz (`alcanceDeCajas(rol)`): R9 y R14 exigen `TODO`; una celda distinta de TODO y SU_CAJA responde 403 SIN_PERMISO.
//   4. Cada ruta acepta solo los parámetros de su contrato, uno por nombre: `academiaId`, uno inventado, uno repetido o uno con forma inválida responden 400 SOLICITUD_INVALIDA, sin leer nada.
//  40. `opciones` trae en `reportes` los que puede ver quien lee, en el orden de la tabla del criterio 1 (AD, los siete; S, R1, R2, R3 y R8).
// Lecturas elegidas: (1) «leer» se mide con las transacciones `REPEATABLE READ` que abre la API (cada reporte abre exactamente una); (2) «no escribe ni audita» se mide con el estado de la base antes y después; (3) los
// generadores del Excel y del PDF se reemplazan por unos falsos: aquí solo importan las cabeceras; (4) el criterio 3 se prueba cambiando la celda de la matriz en memoria y se restaura siempre; (5) los parámetros de R14
// son meses `AAAA-MM`, así que un día `AAAA-MM-DD` es un 400 en R14 y un mes es un 400 en R8 y R9.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
type Galletas = ReturnType<typeof cookiesDePagos>;

const RUTAS_JSON = REPORTES_033B.map((reporte) => rutaDe(reporte));
const RUTAS_DE_ARCHIVO = REPORTES_033B.flatMap((reporte) =>
  (['xlsx', 'pdf'] as const).map((formato) => rutaDe(reporte, formato)),
);
const TODAS = [...RUTAS_JSON, ...RUTAS_DE_ARCHIVO];
const SOLO_DE_ADMIN = TODAS.filter((ruta) => !ruta.includes('/pagos-yape-transferencia'));
const DE_R8 = TODAS.filter((ruta) => ruta.includes('/pagos-yape-transferencia'));
const RUTA_OPCIONES = rutaDe('opciones');

const CONTENT_TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('R8, R9 y R14: permisos, orden de las comprobaciones y parámetros (criterios 1 a 4)', () => {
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
    exigirRutasDe033b(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_033);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const estado = async () => ({ a: await instantaneaDeLaAcademia(e.A.id), b: await instantaneaDeLaAcademia(e.B.id) });
  const sinCifras = (texto: string) => expect(texto).not.toMatch(/"pagos"|"usos"|"codigos"|"porEntrenador"|"totales"/);

  describe('quién lee (criterio 1)', () => {
    it.each(['admin', 'admin2', 'adminB'] as const)(
      'criterio 1: %s recibe 200 en los tres reportes JSON y en las seis rutas de archivo, con no-store, y leer no escribe ni audita',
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

    it('criterio 1: el administrador recibe alcance TODO en los tres reportes y cada uno abre una sola transacción de lectura REPEATABLE READ', async () => {
      for (const ruta of RUTAS_JSON) {
        ctx.reiniciarContadores();

        const respuesta = await ctx.http.get(ruta, cookies.admin);

        expect(respuesta.status, ruta).toBe(200);
        expect(respuesta.body?.['alcance'], ruta).toBe('TODO');
        expect(ctx.lecturasAbiertas(), `${ruta}: una sola lectura`).toBe(1);
      }
    });

    it('criterio 1: la secretaria recibe 200 con alcance SU_CAJA en R8 (JSON, /xlsx y /pdf) y leer no escribe ni audita', async () => {
      const antes = await estado();

      for (const ruta of DE_R8) {
        const respuesta = await ctx.http.get(ruta, cookies.secretaria);

        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(respuesta.cacheControl, ruta).toBe('no-store');
        if (RUTAS_JSON.includes(ruta)) expect(respuesta.body?.['alcance'], ruta).toBe('SU_CAJA');
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 1: la secretaria recibe 403 SIN_PERMISO en R9 y R14 (JSON, /xlsx y /pdf), también con parámetros (el 403 va antes que el 400), sin cifras, sin leer y sin escribir ni auditar', async () => {
      const antes = await estado();

      for (const ruta of SOLO_DE_ADMIN) {
        for (const consulta of [
          '',
          `?${RANGO_DE_DIAS_033B}`,
          `?${RANGO_DE_MESES_033B}`,
          `?academiaId=${e.B.id}`,
          '?x=1&x=2',
          '?desde=basura',
          '?ajustadoPorId=ab',
          '?entrenadorId=no-es-uuid',
        ]) {
          const respuesta = await ctx.http.get(`${ruta}${consulta}`, cookies.secretaria);

          expect(respuesta.status, `${ruta}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(403);
          expect(codigoDe(respuesta), `${ruta}${consulta}`).toBe('SIN_PERMISO');
          expect(respuesta.cacheControl, `${ruta}${consulta}`).toBe('no-store');
          expect(respuesta.headers.get('content-disposition')).toBeNull();
          sinCifras(respuesta.texto);
        }
      }
      expect(ctx.lecturasAbiertas(), 'ninguna respuesta de error lee').toBe(0);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 1: la segunda secretaria tampoco ve R9 ni R14, y la del otro academia tampoco', async () => {
      for (const cookie of [cookies.secretaria2, cookies.secretariaB]) {
        for (const ruta of SOLO_DE_ADMIN) {
          const respuesta = await ctx.http.get(ruta, cookie);

          expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'SIN_PERMISO']);
        }
      }
    });

    it.each(['entrenador', 'alumno'] as Rol[])(
      'criterio 1: el rol %s recibe 403 SIN_PERMISO en las nueve rutas, sin cifras, sin leer y sin escribir ni auditar, también con parámetros (el 403 va antes que el 400)',
      async (rol) => {
        const antes = await estado();

        for (const ruta of TODAS) {
          for (const consulta of [
            '',
            `?academiaId=${e.B.id}`,
            '?x=1&x=2',
            '?desde=basura',
            `?${RANGO_DE_DIAS_033B}&estado=BITCOIN`,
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

    it('criterio 1: sin sesión, con un token falso o con una cookie vacía responde 401 NO_AUTENTICADO en las nueve rutas, también con parámetros', async () => {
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

    it('criterio 1: solo con la cookie del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO en las nueve rutas: el Superadmin no ve los datos de una academia (D-29)', async () => {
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

    it('criterio 32: las descargas llevan el nombre «{nombreCorto}-{reporte}-{desde}-al-{hasta}.{extensión}» en ASCII, con los días en R8 y R9 y con los meses en R14, y el tipo de contenido de su formato', async () => {
      const casos: [ReporteDe033b, string][] = [
        ['pagos-yape-transferencia', '2026-11-01-al-2026-11-11'],
        ['ajustes-de-monto', '2026-11-01-al-2026-11-11'],
        ['pagos-entrenadores', '2026-09-al-2026-11'],
      ];

      for (const [reporte, rango] of casos) {
        for (const [formato, tipo] of [
          ['xlsx', CONTENT_TYPE_XLSX],
          ['pdf', 'application/pdf'],
        ] as const) {
          const respuesta = await ctx.http.get(rutaDe(reporte, formato, consultaDe033b(reporte)), cookies.admin);

          expect(respuesta.status, `${reporte}.${formato}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          expect(respuesta.headers.get('content-type'), `${reporte}.${formato}`).toBe(tipo);
          expect(respuesta.headers.get('content-disposition'), `${reporte}.${formato}`).toMatch(
            new RegExp(`^attachment; filename="[\\x20-\\x7e]*${reporte}-${rango}\\.${formato}"$`),
          );
          expect(respuesta.headers.get('content-length'), `${reporte}.${formato}`).not.toBeNull();
          expect(respuesta.cacheControl).toBe('no-store');
        }
      }
    });
  });

  describe('academia suspendida y cambio de contraseña pendiente (criterios 1 y 2)', () => {
    afterEach(async () => {
      await fijarEstadoDeAcademia(e.A.id, 'ACTIVA');
      for (const usuario of [e.secretariaA, e.entrenadorA, e.adminA]) {
        await actualizarUsuario(e.A.id, usuario.id, { debe_cambiar_clave: false });
      }
    });

    it('criterio 1: con el cambio de contraseña pendiente responde 403 CAMBIO_DE_CLAVE_OBLIGATORIO, antes que el permiso y que los parámetros, en las nueve rutas', async () => {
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

    it('criterio 1: con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA a todos los roles de A en las nueve rutas (antes que el cambio obligatorio y el permiso) y B sigue leyendo', async () => {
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
      'criterio 2: HEAD con la sesión de %s responde 404 con el JSON de error de siempre y sin cuerpo en las nueve rutas, con barra final y con parámetros, sin escribir ni auditar',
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
      'criterio 2: %s en las rutas de R8, R9 y R14 no existe (404 NO_ENCONTRADO) para el administrador, con o sin cuerpo, sin escribir ni auditar, y sin sesión responde 401 NO_AUTENTICADO',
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

    it('criterio 3: con la celda de ADMIN vacía o ausente responde 403 SIN_PERMISO en las nueve rutas (falla cerrada), sin leer', async () => {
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

    it('criterio 3: con la celda de ADMIN en SU_CAJA, el administrador deja de ver R9 y R14 (exigen TODO: 403 SIN_PERMISO en JSON y archivos) y lee R8 con alcance SU_CAJA (decide la celda, no el nombre del rol)', async () => {
      fila['ADMIN'] = 'SU_CAJA';

      const r8 = await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, RANGO_DE_DIAS_033B), cookies.admin);
      const denegadas = [];
      for (const ruta of SOLO_DE_ADMIN) denegadas.push(await ctx.http.get(ruta, cookies.admin));

      expect(r8.status, r8.texto.slice(0, 200)).toBe(200);
      expect(r8.body?.['alcance']).toBe('SU_CAJA');
      for (const respuesta of denegadas)
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
    });

    it('criterio 3: con la celda de SECRETARIA en TODO, la secretaria lee R9 y R14 con alcance TODO (decide la celda, no el nombre del rol)', async () => {
      fila['SECRETARIA'] = 'TODO';

      const r9 = await ctx.http.get(rutaDe('ajustes-de-monto', undefined, RANGO_DE_DIAS_033B), cookies.secretaria);
      const r14 = await ctx.http.get(rutaDe('pagos-entrenadores', undefined, RANGO_DE_MESES_033B), cookies.secretaria);
      const archivo = await ctx.http.get(rutaDe('ajustes-de-monto', 'xlsx', RANGO_DE_DIAS_033B), cookies.secretaria);

      expect(r9.status, r9.texto.slice(0, 200)).toBe(200);
      expect(r9.body?.['alcance']).toBe('TODO');
      expect(r14.status, r14.texto.slice(0, 200)).toBe(200);
      expect(r14.body?.['alcance']).toBe('TODO');
      expect(archivo.status).toBe(200);
      expect(MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS.SECRETARIA).toBe('TODO');
    });

    it('criterio 3: la matriz queda como estaba al terminar', () => {
      expect(MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS).toEqual({ ADMIN: 'TODO', SECRETARIA: 'SU_CAJA' });
    });
  });

  describe('qué recibe cada ruta (criterio 4)', () => {
    const COMUNES = [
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
      'personaId=__B_PERSONA__',
      'metodo=YAPE',
      'concepto=MENSUALIDAD',
      'planId=__PLAN__',
    ];
    const DE_DIAS = [
      'desde=2026-11-01&desde=2026-11-02',
      'hasta=2026-11-11&hasta=2026-11-10',
      'desde=basura',
      'desde=2026-02-30',
      'desde=2026-11',
      'desde=2026-1-1',
      'hasta=basura',
      'hasta=2026-11-12',
      'desde=2026-11-11&hasta=2026-11-01',
      'desde=1999-12-31',
      'desde=2025-11-01&hasta=2026-11-01',
    ];
    const DE_MESES = [
      'desde=2026-11&desde=2026-10',
      'hasta=2026-11&hasta=2026-10',
      'desde=basura',
      'desde=2026-1',
      'desde=2026-13',
      'desde=2026-11-01',
      'hasta=2026-11-11',
      'desde=2026-11-01&hasta=2026-11-11',
      'hasta=2026-12',
      'desde=2026-11&hasta=2026-10',
      'desde=1999-12',
      'desde=2025-11&hasta=2026-11',
    ];
    const PROPIOS: Record<ReporteDe033b, string[]> = {
      'pagos-yape-transferencia': [
        'estado=CONFIRMADO',
        'estado=BITCOIN',
        'estado=',
        'estado=PENDIENTE_VERIFICACION&estado=RECHAZADO',
        'estado=rechazado',
        'codigo=VERANO26',
        'entrenadorId=__B_PERSONA__',
        ...DE_DIAS,
      ],
      'ajustes-de-monto': [
        'codigo=VERANO26',
        'ajustadoPorId=no-es-uuid',
        'ajustadoPorId=__B_PERSONA__&ajustadoPorId=__B_PERSONA__',
        'ajustadoPorId=',
        'estado=RECHAZADO',
        'entrenadorId=__B_PERSONA__',
        ...DE_DIAS,
      ],
      'pagos-entrenadores': [
        'entrenadorId=no-es-uuid',
        'entrenadorId=__B_PERSONA__&entrenadorId=__B_PERSONA__',
        'entrenadorId=',
        'estado=CANCELADO',
        'codigo=VERANO26',
        ...DE_MESES,
      ],
    };

    const sustituir = (consulta: string) =>
      consulta.replaceAll('__B__', e.B.id).replaceAll('__B_PERSONA__', e.adminB.id).replaceAll('__PLAN__', e.plan.id);

    const casos = (reporte: ReporteDe033b): string[] => [...COMUNES, ...PROPIOS[reporte]];

    it.each(REPORTES_033B)(
      'criterio 4: «%s» (JSON, /xlsx y /pdf) con un parámetro de más, repetido o con forma inválida responde 400 SOLICITUD_INVALIDA al administrador, sin leer, sin escribir y sin archivo',
      async (reporte) => {
        const antes = await estado();

        for (const consulta of casos(reporte)) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            const direccion = rutaDe(reporte, formato, sustituir(consulta));
            const respuesta = await ctx.http.get(direccion, cookies.admin);

            expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
            expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
            expect(respuesta.cacheControl, direccion).toBe('no-store');
            expect(respuesta.headers.get('content-disposition'), direccion).toBeNull();
            sinCifras(respuesta.texto);
          }
        }
        expect(ctx.lecturasAbiertas(), 'un 400 no lee nada').toBe(0);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 4: R8 responde 400 SOLICITUD_INVALIDA también a la secretaria con un parámetro de más, repetido o con forma inválida, sin leer ni escribir', async () => {
      const antes = await estado();

      for (const consulta of casos('pagos-yape-transferencia')) {
        for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
          const direccion = rutaDe('pagos-yape-transferencia', formato, sustituir(consulta));
          const respuesta = await ctx.http.get(direccion, cookies.secretaria);

          expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
          expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 4: el 400 de un valor inválido nombra su campo (desde, hasta, estado, ajustadoPorId, entrenadorId)', async () => {
      const casosDeCampo: [ReporteDe033b, string, string][] = [
        ['pagos-yape-transferencia', 'desde=basura', 'desde'],
        ['pagos-yape-transferencia', 'desde=2026-11-11&hasta=2026-11-01', 'desde'],
        ['pagos-yape-transferencia', 'hasta=2026-11-12', 'hasta'],
        ['pagos-yape-transferencia', 'estado=CONFIRMADO', 'estado'],
        ['ajustes-de-monto', 'desde=2026-02-30', 'desde'],
        ['ajustes-de-monto', 'hasta=basura', 'hasta'],
        ['ajustes-de-monto', 'ajustadoPorId=no-es-uuid', 'ajustadoPorId'],
        ['pagos-entrenadores', 'desde=2026-11-01', 'desde'],
        ['pagos-entrenadores', 'hasta=2026-12', 'hasta'],
        ['pagos-entrenadores', 'desde=2025-11&hasta=2026-11', 'desde'],
        ['pagos-entrenadores', 'entrenadorId=no-es-uuid', 'entrenadorId'],
      ];

      for (const [reporte, consulta, campo] of casosDeCampo) {
        const respuesta = await ctx.http.get(rutaDe(reporte, undefined, consulta), cookies.admin);

        expect(respuesta.status, `${reporte} ${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
        expect(camposDelError(respuesta), `${reporte} ${consulta}`).toContain(campo);
      }
    });

    it('criterio 4: los parámetros válidos de cada ruta, y un «?» vacío, responden 200', async () => {
      const validas: Record<ReporteDe033b, string[]> = {
        'pagos-yape-transferencia': [
          '',
          '?',
          `?${RANGO_DE_DIAS_033B}`,
          '?desde=2026-11-01',
          '?hasta=2026-11-11',
          `?${RANGO_DE_DIAS_033B}&estado=RECHAZADO`,
          `?${RANGO_DE_DIAS_033B}&estado=PENDIENTE_VERIFICACION`,
          '?desde=2025-11-12&hasta=2026-11-11',
        ],
        'ajustes-de-monto': [
          '',
          '?',
          `?${RANGO_DE_DIAS_033B}`,
          `?${RANGO_DE_DIAS_033B}&ajustadoPorId=__ENTRENADOR__`,
          '?desde=2026-11-01',
          '?hasta=2026-11-10',
        ],
        'pagos-entrenadores': [
          '',
          '?',
          `?${RANGO_DE_MESES_033B}`,
          '?desde=2026-11',
          '?hasta=2026-11',
          '?desde=2026-01&hasta=2026-11',
          '?desde=2025-12&hasta=2026-11',
          '?entrenadorId=__ENTRENADOR__',
          `?${RANGO_DE_MESES_033B}&entrenadorId=__ENTRENADOR__`,
        ],
      };

      for (const reporte of REPORTES_033B) {
        for (const consulta of validas[reporte]) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            const direccion = `${rutaDe(reporte, formato)}${consulta.replaceAll('__ENTRENADOR__', e.entrenadorA.id)}`;
            const respuesta = await ctx.http.get(direccion, cookies.admin);

            expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          }
        }
      }
    });

    it('criterio 2: un 403 va antes que un 400 también en R8: la secretaria con un parámetro inválido recibe 400 y con R9 o R14 y el mismo parámetro, 403', async () => {
      const deR8 = await ctx.http.get(rutaDe('pagos-yape-transferencia', undefined, 'estado=XYZ'), cookies.secretaria);
      const deR9 = await ctx.http.get(rutaDe('ajustes-de-monto', undefined, 'ajustadoPorId=ab'), cookies.secretaria);
      const deR14 = await ctx.http.get(rutaDe('pagos-entrenadores', undefined, 'desde=basura'), cookies.secretaria);

      expect([deR8.status, codigoDe(deR8)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([deR9.status, codigoDe(deR9)]).toEqual([403, 'SIN_PERMISO']);
      expect([deR14.status, codigoDe(deR14)]).toEqual([403, 'SIN_PERMISO']);
      expect(ctx.lecturasAbiertas()).toBe(0);
    });
  });

  describe('opciones: los reportes que puede ver cada alcance (criterio 40, parte de R8, R9 y R14)', () => {
    const reportesDe = async (cookie: string): Promise<string[]> => {
      const respuesta = await ctx.http.get(RUTA_OPCIONES, cookie);
      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      return (respuesta.body as { reportes: unknown[] }).reportes.map(nombreDeOpcion);
    };

    it('criterio 40: al administrador le salen los siete reportes, en el orden de la tabla del criterio 1 y con el de la 044 al final', async () => {
      expect(await reportesDe(cookies.admin)).toEqual([
        'INGRESOS',
        'INGRESOS_DIARIOS',
        'CIERRES_CAJA',
        'PAGOS_YAPE_TRANSFERENCIA',
        'AJUSTES_DE_MONTO',
        'PAGOS_ENTRENADORES',
        'INSCRIPCIONES_EN_LINEA',
      ]);
    });

    it('criterio 40: a la secretaria le salen R1, R2, R3 y R8, en ese orden, y nunca R9 ni R14', async () => {
      expect(await reportesDe(cookies.secretaria)).toEqual([
        'INGRESOS',
        'INGRESOS_DIARIOS',
        'CIERRES_CAJA',
        'PAGOS_YAPE_TRANSFERENCIA',
      ]);
    });
  });
});
