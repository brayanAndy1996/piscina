// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 035b (spec 035-asistencia-entrenadores, criterio 23; D-42 punto 2, aprobada por Bryan el 27/12/2026): el catálogo suma R6 «Asistencia de entrenadores» al final: el administrador ve ocho reportes y la secretaria, cuatro. El entrenador ve el mismo de antes.
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  type AppReportes,
  AHORA_033,
  camposDelError,
  codigoDe,
  crearAppReportes,
  exigirGeneradoresInyectables,
  GeneradorQueAnota,
  nombreDeOpcion,
} from '../../utilidades/reportes';
import {
  AHORA_034,
  consultaDe034,
  exigirRutasDe034a,
  instantanea034,
  OPCIONES_034,
  R4,
  R5,
  R7,
  REPORTES_034A,
  type ReporteDe034a,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';

// Criterios 1, 2, 3, 4 y 34 (parte de los reportes) (críticos; 2.1, D-42 punto 2, D-29, D-14, D-23) para R4 `asistencia-general`, R5 `asistencia-alumno`, R7 `mensualidades` y `opciones-asistencia`, con sus `/xlsx` y `/pdf`:
//   1. AD y S reciben 200 en R4, R5 y R7; E recibe 200 solo en R4 (sus clases) y en las opciones, y 403 en R5 y R7; AL, 403 en todo. Sin sesión o solo con la cookie del Superadmin, 401 NO_AUTENTICADO; academia suspendida, 403
//      ACADEMIA_SUSPENDIDA; cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO.
//   2. Orden: sesión → academia activa → cambio obligatorio → permiso → alcance → permiso del dato → parámetros → lectura. Un 403 va antes que un 400 y ninguna respuesta de error lee. `HEAD` responde 404 y POST, PUT, PATCH y
//      DELETE, 404. Todas las respuestas, también las de error y las de archivo, llevan `Cache-Control: no-store`. Ningún reporte escribe, audita ni toma bloqueos.
//   3. El alcance sale de la matriz (`VER_REPORTES_ASISTENCIA`) y de `puede(rol, permiso del dato)`, no del nombre del rol: `PROPIO`, una celda vacía o la falta del permiso del dato responden 403 SIN_PERMISO.
//   4. Cada ruta acepta solo los parámetros de su contrato, uno por nombre: `academiaId`, uno inventado, uno repetido o uno con forma inválida responden 400 SOLICITUD_INVALIDA con el campo, sin leer nada.
//  34. (parte) `opciones-asistencia` no acepta parámetros, y la lista `reportes` de cada alcance sale en el orden de la tabla del criterio 1.
// Lecturas elegidas: (1) «leer» se mide con las transacciones `REPEATABLE READ` que abre la API (cada reporte JSON abre exactamente una); (2) «no escribe ni audita» se mide con el estado de la base antes y después (también
// asistencias y faltas); (3) los generadores del Excel y del PDF se reemplazan por unos falsos: aquí solo importan las cabeceras; (4) el criterio 3 se prueba cambiando la celda de la matriz en memoria y se restaura siempre;
// (5) un `alumnoId` de R5 que no es un UUID es un 404 (criterio 8), no un 400: los 400 de R5 son los de un `alumnoId` ausente o repetido y los de los demás parámetros.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
type Galletas = ReturnType<typeof cookiesDePagos>;

const CONTENT_TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('R4, R5, R7 y opciones: permisos, orden de las comprobaciones y parámetros (criterios 1 a 4 y 34)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: Galletas;
  let al1: string;

  const rutaJson = (reporte: ReporteDe034a) => rutaDe034(reporte, undefined, consultaDe034(reporte, al1));
  const rutasDeArchivo = (reporte: ReporteDe034a) =>
    (['xlsx', 'pdf'] as const).map((formato) => rutaDe034(reporte, formato, consultaDe034(reporte, al1)));
  const rutasDe = (reporte: ReporteDe034a) => [rutaJson(reporte), ...rutasDeArchivo(reporte)];
  const TODAS = (): string[] => [...REPORTES_034A.flatMap(rutasDe), rutaDe034(OPCIONES_034)];
  const SOLO_DE_ADMIN_Y_SECRETARIA = (): string[] => [R5, R7].flatMap((reporte) => rutasDe(reporte as ReporteDe034a));
  const sinCifras = (texto: string) => expect(texto).not.toMatch(/"sesiones"|"porClase"|"meses"|"alumnos"|"totales"/);

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034, excel, pdf });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
    al1 = s.A.alumnos['AL1']!.id;
  });
  beforeEach(async () => {
    exigirRutasDe034a(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_034);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  describe('quién lee (criterio 1)', () => {
    it.each(['admin', 'admin2', 'secretaria', 'secretaria2'] as const)(
      'criterio 1: %s recibe 200 en R4, R5 y R7 (JSON, /xlsx y /pdf) y en las opciones, con no-store, y leer no escribe ni audita',
      async (quien) => {
        const antes = await instantanea034(e);

        for (const ruta of TODAS()) {
          const respuesta = await ctx.http.get(ruta, cookies[quien]);

          expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
          expect(respuesta.cacheControl, ruta).toBe('no-store');
        }
        expect(await instantanea034(e)).toEqual(antes);
      },
    );

    it('criterio 1: el administrador de B lee los tres reportes y las opciones de su academia', async () => {
      for (const ruta of [rutaJson(R4), rutaJson(R7), rutaDe034(OPCIONES_034)]) {
        const respuesta = await ctx.http.get(ruta, cookies.adminB);
        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      }
    });

    it('criterio 1: AD y S reciben alcance TODO, y cada reporte JSON abre una sola transacción de lectura REPEATABLE READ', async () => {
      for (const cookie of [cookies.admin, cookies.secretaria]) {
        for (const reporte of REPORTES_034A) {
          ctx.reiniciarContadores();

          const respuesta = await ctx.http.get(rutaJson(reporte), cookie);

          expect(respuesta.status, reporte).toBe(200);
          expect(respuesta.body?.['alcance'], reporte).toBe('TODO');
          expect(ctx.lecturasAbiertas(), `${reporte}: una sola lectura`).toBe(1);
        }
      }
    });

    it('criterio 1: el entrenador recibe 200 en R4 (JSON, /xlsx y /pdf) con alcance SUS_CLASES y una sola lectura, y en las opciones', async () => {
      const antes = await instantanea034(e);

      for (const ruta of [...rutasDe(R4), rutaDe034(OPCIONES_034)]) {
        ctx.reiniciarContadores();

        const respuesta = await ctx.http.get(ruta, cookies.entrenador);

        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(respuesta.cacheControl, ruta).toBe('no-store');
        if (ruta === rutaJson(R4)) {
          expect(respuesta.body?.['alcance']).toBe('SUS_CLASES');
          expect(ctx.lecturasAbiertas()).toBe(1);
        }
      }
      expect(await instantanea034(e)).toEqual(antes);
    });

    it('criterio 1: el entrenador recibe 403 SIN_PERMISO en R5 y R7 (JSON, /xlsx y /pdf), también con parámetros (el 403 va antes que el 400), sin cifras, sin leer y sin escribir ni auditar', async () => {
      const antes = await instantanea034(e);

      for (const ruta of SOLO_DE_ADMIN_Y_SECRETARIA()) {
        for (const consulta of [
          '',
          `?academiaId=${e.B.id}`,
          '?x=1&x=2',
          '?desde=basura',
          '?mes=basura',
          '?alumnoId=no-es-uuid',
        ]) {
          const base = ruta.split('?')[0] as string;
          const respuesta = await ctx.http.get(`${base}${consulta}`, cookies.entrenador);

          expect(respuesta.status, `${base}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(403);
          expect(codigoDe(respuesta), `${base}${consulta}`).toBe('SIN_PERMISO');
          expect(respuesta.cacheControl, `${base}${consulta}`).toBe('no-store');
          expect(respuesta.headers.get('content-disposition')).toBeNull();
          sinCifras(respuesta.texto);
        }
      }
      expect(ctx.lecturasAbiertas(), 'ninguna respuesta de error lee').toBe(0);
      expect(await instantanea034(e)).toEqual(antes);
    });

    it('criterio 1: el segundo entrenador de A tampoco ve R5 ni R7', async () => {
      const cookie = cookieDeUsuario(s.entrenador2, AHORA_034);

      for (const ruta of SOLO_DE_ADMIN_Y_SECRETARIA()) {
        const respuesta = await ctx.http.get(ruta, cookie);
        expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([403, 'SIN_PERMISO']);
      }
    });

    it('criterio 1: el alumno recibe 403 SIN_PERMISO en las diez rutas, sin cifras, sin leer y sin escribir ni auditar, también con parámetros', async () => {
      const antes = await instantanea034(e);

      for (const ruta of TODAS()) {
        const base = ruta.split('?')[0] as string;
        for (const consulta of ['', `?academiaId=${e.B.id}`, '?x=1&x=2', '?desde=basura']) {
          const respuesta = await ctx.http.get(`${base}${consulta}`, cookies.alumno);

          expect(respuesta.status, `${base}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(403);
          expect(codigoDe(respuesta), `${base}${consulta}`).toBe('SIN_PERMISO');
          expect(respuesta.cacheControl, `${base}${consulta}`).toBe('no-store');
          expect(respuesta.headers.get('content-disposition')).toBeNull();
          sinCifras(respuesta.texto);
        }
      }
      expect(ctx.lecturasAbiertas(), 'ninguna respuesta de error lee').toBe(0);
      expect(await instantanea034(e)).toEqual(antes);
    });

    it('criterio 1: sin sesión, con un token falso o con una cookie vacía responde 401 NO_AUTENTICADO en las diez rutas, también con parámetros', async () => {
      const antes = await instantanea034(e);

      for (const cookie of [undefined, 'aq_sesion=no-es-un-token', 'aq_sesion=']) {
        for (const ruta of TODAS()) {
          const base = ruta.split('?')[0] as string;
          for (const consulta of ['', `?academiaId=${e.B.id}`, '?x=1']) {
            const respuesta = await ctx.http.get(`${base}${consulta}`, cookie);

            expect(respuesta.status, `${cookie} ${base}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(401);
            expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
            expect(respuesta.cacheControl).toBe('no-store');
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await instantanea034(e)).toEqual(antes);
    });

    it('criterio 1: solo con la cookie del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO en las diez rutas: el Superadmin no ve los datos de una academia (D-29)', async () => {
      const antes = await instantanea034(e);
      const cookieDelSuperadmin = cookieDeSesion(e.superadmin, AHORA_033);

      for (const ruta of TODAS()) {
        const base = ruta.split('?')[0] as string;
        for (const consulta of ['', `?academiaId=${e.A.id}`]) {
          const respuesta = await ctx.http.get(`${base}${consulta}`, cookieDelSuperadmin);

          expect(respuesta.status, `${base}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(401);
          expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
          sinCifras(respuesta.texto);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await instantanea034(e)).toEqual(antes);
    });

    it('criterio 31 (nombre y tipo de contenido): las descargas llevan «{nombreCorto}-{ruta}-{desde}-al-{hasta}.{ext}» en ASCII (R5 con meses; R7 «mensualidades-{mes}»), nunca el nombre ni el id de un alumno, y el tipo de contenido de su formato', async () => {
      const casos: [ReporteDe034a, string][] = [
        [R4, 'asistencia-general-2026-10-01-al-2026-11-11'],
        [R5, 'asistencia-alumno-2026-10-al-2026-11'],
        [R7, 'mensualidades-2026-11'],
      ];

      for (const [reporte, nombre] of casos) {
        for (const [formato, tipo] of [
          ['xlsx', CONTENT_TYPE_XLSX],
          ['pdf', 'application/pdf'],
        ] as const) {
          const respuesta = await ctx.http.get(rutaDe034(reporte, formato, consultaDe034(reporte, al1)), cookies.admin);

          expect(respuesta.status, `${reporte}.${formato}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          expect(respuesta.headers.get('content-type'), `${reporte}.${formato}`).toBe(tipo);
          const disposicion = respuesta.headers.get('content-disposition') ?? '';
          expect(disposicion, `${reporte}.${formato}`).toMatch(
            new RegExp(`^attachment; filename="academia-a-${nombre}\\.${formato}"$`),
          );
          expect(disposicion, 'sin el nombre ni el id del alumno').not.toMatch(
            /zapata|ana|lucia|[0-9a-f]{8}-[0-9a-f]{4}/i,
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

    it('criterio 1: con el cambio de contraseña pendiente responde 403 CAMBIO_DE_CLAVE_OBLIGATORIO, antes que el permiso y que los parámetros, en las diez rutas', async () => {
      const adminPendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(e.A.id, e.entrenadorA.id, { debe_cambiar_clave: true });

      for (const cookie of [cookieDeUsuario(adminPendiente, AHORA_034), cookies.secretaria, cookies.entrenador]) {
        for (const ruta of TODAS()) {
          const base = ruta.split('?')[0] as string;
          for (const consulta of ['', `?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.get(`${base}${consulta}`, cookie);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${base}${consulta}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 1: con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA a todos los roles de A en las diez rutas (antes que el cambio obligatorio y el permiso) y B sigue leyendo', async () => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

      for (const rol of ['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[]) {
        for (const ruta of TODAS()) {
          const base = ruta.split('?')[0] as string;
          for (const consulta of ['', `?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.get(`${base}${consulta}`, cookies[rol]);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${base}${consulta}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      for (const ruta of [rutaJson(R4), rutaJson(R7), rutaDe034(OPCIONES_034)]) {
        const deB = await ctx.http.get(ruta, cookies.adminB);
        expect(deB.status, `${ruta}: ${deB.texto.slice(0, 200)}`).toBe(200);
      }
    });
  });

  describe('HEAD y los demás métodos (criterio 2)', () => {
    it.each(['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[])(
      'criterio 2: HEAD con la sesión de %s responde 404 con el JSON de error de siempre y sin cuerpo en las diez rutas, con barra final y con parámetros, sin escribir ni auditar',
      async (rol) => {
        const antes = await instantanea034(e);

        for (const ruta of TODAS()) {
          const base = ruta.split('?')[0] as string;
          for (const direccion of [base, `${base}/`, `${base}?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.enviar('HEAD', direccion, cookies[rol]);

            expect(respuesta.status, `HEAD ${direccion}`).toBe(404);
            expect(respuesta.headers.get('content-type'), `HEAD ${direccion}`).toContain('application/json');
            expect(respuesta.cacheControl, `HEAD ${direccion}`).toBe('no-store');
            expect(respuesta.cuerpo.length, `HEAD ${direccion}`).toBe(0);
          }
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
        expect(await instantanea034(e)).toEqual(antes);
      },
    );

    it('criterio 2: HEAD responde lo mismo que PATCH sobre la misma dirección: 401 sin sesión y 404 con sesión', async () => {
      for (const ruta of TODAS()) {
        const base = ruta.split('?')[0] as string;
        for (const [cookie, esperado] of [
          [undefined, 401],
          [cookies.admin, 404],
        ] as const) {
          const delHead = await ctx.http.enviar('HEAD', base, cookie);
          const delPatch = await ctx.http.enviar('PATCH', base, cookie, {});

          expect(delPatch.status, base).toBe(esperado);
          expect(delHead.status, base).toBe(delPatch.status);
          expect(delHead.headers.get('content-type'), base).toBe(delPatch.headers.get('content-type'));
        }
      }
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 2: %s en las rutas de R4, R5, R7 y las opciones no existe (404 NO_ENCONTRADO) para el administrador, con o sin cuerpo, sin escribir ni auditar, y sin sesión responde 401 NO_AUTENTICADO',
      async (metodo) => {
        const antes = await instantanea034(e);

        for (const ruta of TODAS()) {
          const base = ruta.split('?')[0] as string;
          for (const cuerpo of [undefined, {}, { academiaId: e.B.id }]) {
            const respuesta = await ctx.http.enviar(metodo, base, cookies.admin, cuerpo);

            expect(respuesta.status, `${metodo} ${base}: ${respuesta.texto.slice(0, 200)}`).toBe(404);
            expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
          }
          const sinSesion = await ctx.http.enviar(metodo, base, undefined, {});
          expect(sinSesion.status, `${metodo} ${base} sin sesión`).toBe(401);
          expect(codigoDe(sinSesion)).toBe('NO_AUTENTICADO');
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
        expect(await instantanea034(e)).toEqual(antes);
      },
    );
  });

  describe('el alcance sale de la matriz (criterio 3)', () => {
    const fila = MATRIZ_PERMISOS.VER_REPORTES_ASISTENCIA as unknown as Record<string, unknown>;
    const datoDeR7 = MATRIZ_PERMISOS.REGISTRAR_INSCRIPCION_Y_COBRO as unknown as Record<string, unknown>;
    let original: Record<string, unknown>;
    let originalDelDato: Record<string, unknown>;

    beforeEach(() => {
      original = { ...fila };
      originalDelDato = { ...datoDeR7 };
    });
    afterEach(() => {
      for (const clave of Object.keys(fila)) delete fila[clave];
      Object.assign(fila, original);
      for (const clave of Object.keys(datoDeR7)) delete datoDeR7[clave];
      Object.assign(datoDeR7, originalDelDato);
    });

    it('criterio 3: con la celda de ADMIN vacía o ausente responde 403 SIN_PERMISO en las diez rutas (falla cerrada), sin leer', async () => {
      const respuestas = [];
      fila['ADMIN'] = '';
      for (const ruta of TODAS()) respuestas.push(await ctx.http.get(ruta, cookies.admin));
      delete fila['ADMIN'];
      for (const ruta of TODAS())
        respuestas.push(await ctx.http.get(`${ruta.split('?')[0]}?academiaId=${e.B.id}`, cookies.admin));

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
        sinCifras(respuesta.texto);
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 3: con la celda del ENTRENADOR en PROPIO (o vacía) responde 403 SIN_PERMISO también en R4 y en las opciones: aquí solo valen TODO y SUS_CLASES', async () => {
      for (const celda of ['PROPIO', '']) {
        fila['ENTRENADOR'] = celda;
        for (const ruta of [...rutasDe(R4), rutaDe034(OPCIONES_034)]) {
          const respuesta = await ctx.http.get(ruta, cookies.entrenador);
          expect([respuesta.status, codigoDe(respuesta)], `${celda} ${ruta}`).toEqual([403, 'SIN_PERMISO']);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 3: con la celda del ALUMNO en TODO, el alumno lee R4 y R5 con alcance TODO (decide la celda, no el nombre del rol) pero no R7 (le falta el permiso del dato)', async () => {
      fila['ALUMNO'] = 'TODO';

      const r4 = await ctx.http.get(rutaJson(R4), cookies.alumno);
      const r5 = await ctx.http.get(rutaJson(R5), cookies.alumno);
      const r7 = await ctx.http.get(rutaJson(R7), cookies.alumno);

      expect(r4.status, r4.texto.slice(0, 200)).toBe(200);
      expect(r4.body?.['alcance']).toBe('TODO');
      expect(r5.status, r5.texto.slice(0, 200)).toBe(200);
      expect(r5.body?.['alcance']).toBe('TODO');
      expect([r7.status, codigoDe(r7)]).toEqual([403, 'SIN_PERMISO']);
    });

    it('criterio 3: con la celda de la SECRETARIA en SUS_CLASES, la secretaria lee R4 con alcance SUS_CLASES (solo sus clases: ninguna) y recibe 403 SIN_PERMISO en R5 y R7, que exigen TODO', async () => {
      fila['SECRETARIA'] = 'SUS_CLASES';

      const r4 = await ctx.http.get(rutaJson(R4), cookies.secretaria);
      const denegadas = [];
      for (const ruta of SOLO_DE_ADMIN_Y_SECRETARIA()) denegadas.push(await ctx.http.get(ruta, cookies.secretaria));

      expect(r4.status, r4.texto.slice(0, 200)).toBe(200);
      expect(r4.body?.['alcance']).toBe('SUS_CLASES');
      expect(r4.body?.['sesiones']).toEqual([]);
      for (const respuesta of denegadas)
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
    });

    it('criterio 3: con la celda del ENTRENADOR en TODO, el entrenador lee R4 con alcance TODO (todas las clases) y R5, pero no R7: el permiso del dato (REGISTRAR_INSCRIPCION_Y_COBRO) lo decide `puede`', async () => {
      fila['ENTRENADOR'] = 'TODO';

      const r4 = await ctx.http.get(rutaJson(R4), cookies.entrenador);
      const r5 = await ctx.http.get(rutaJson(R5), cookies.entrenador);
      const r7 = await ctx.http.get(rutaJson(R7), cookies.entrenador);

      expect(r4.status, r4.texto.slice(0, 200)).toBe(200);
      expect(r4.body?.['alcance']).toBe('TODO');
      const delAdmin = await ctx.http.get(rutaJson(R4), cookies.admin);
      expect((r4.body?.['sesiones'] as unknown[]).length, 'con TODO ve las sesiones de todas las clases').toBe(
        (delAdmin.body?.['sesiones'] as unknown[]).length,
      );
      expect(r5.status, r5.texto.slice(0, 200)).toBe(200);
      expect([r7.status, codigoDe(r7)]).toEqual([403, 'SIN_PERMISO']);
    });

    it('criterio 3: sin el permiso del dato de R7 (REGISTRAR_INSCRIPCION_Y_COBRO) la secretaria recibe 403 SIN_PERMISO en R7 (JSON y archivos) y sigue leyendo R4 y R5', async () => {
      delete datoDeR7['SECRETARIA'];

      const denegadas = [];
      for (const ruta of rutasDe(R7)) denegadas.push(await ctx.http.get(ruta, cookies.secretaria));
      const r4 = await ctx.http.get(rutaJson(R4), cookies.secretaria);
      const r5 = await ctx.http.get(rutaJson(R5), cookies.secretaria);
      const delAdmin = await ctx.http.get(rutaJson(R7), cookies.admin);

      for (const respuesta of denegadas)
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
      expect(r4.status).toBe(200);
      expect(r5.status).toBe(200);
      expect(delAdmin.status, 'el administrador sigue leyendo R7').toBe(200);
    });

    it('criterio 3: la matriz queda como estaba al terminar', () => {
      expect(MATRIZ_PERMISOS.VER_REPORTES_ASISTENCIA).toEqual({
        ADMIN: 'TODO',
        SECRETARIA: 'TODO',
        ENTRENADOR: 'SUS_CLASES',
        ALUMNO: 'PROPIO',
      });
      expect(MATRIZ_PERMISOS.REGISTRAR_INSCRIPCION_Y_COBRO).toEqual({ ADMIN: 'TODO', SECRETARIA: 'TODO' });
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
      'metodo=YAPE',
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
      'hasta=2026-12',
      'desde=2026-11&hasta=2026-10',
      'desde=1999-12',
      'desde=2025-11&hasta=2026-11',
    ];
    const DE_R4 = [
      'claseId=no-es-uuid',
      'claseId=__A_CLASE__&claseId=__A_CLASE__',
      'claseId=',
      'nivel=EXPERTO',
      'nivel=basico',
      'horaInicio=25:00',
      'horaInicio=18',
      'horaInicio=18:00:00',
      'horaInicio=18:00&horaInicio=19:00',
      'entrenadorId=no-es-uuid',
      'entrenadorId=__A_ENTRENADOR__&entrenadorId=__A_ENTRENADOR__',
      'estado=AL_DIA',
      'alumnoId=__AL1__',
      'mes=2026-11',
      ...DE_DIAS,
    ];
    const DE_R5 = [
      'alumnoId=__AL1__&alumnoId=__AL1__',
      'alumnoId=__AL1__&claseId=__A_CLASE__',
      'alumnoId=__AL1__&nivel=BASICO',
      'alumnoId=__AL1__&mes=2026-11',
      ...DE_MESES,
    ];
    const DE_R7 = [
      'mes=basura',
      'mes=2026-13',
      'mes=2026-12',
      'mes=1999-12',
      'mes=2026-11-01',
      'mes=2026-11&mes=2026-10',
      'estado=BITCOIN',
      'estado=al_dia',
      'estado=',
      'estado=AL_DIA&estado=VENCIDO',
      'planId=no-es-uuid',
      'planId=__A_PLAN__&planId=__A_PLAN__',
      'nivel=EXPERTO',
      'claseId=no-es-uuid',
      'claseId=__A_CLASE__&claseId=__A_CLASE__',
      'desde=2026-11-01',
      'hasta=2026-11-11',
      'alumnoId=__AL1__',
      'entrenadorId=__A_ENTRENADOR__',
    ];
    const PROPIOS: Record<ReporteDe034a, string[]> = { [R4]: DE_R4, [R5]: DE_R5, [R7]: DE_R7 };

    const sustituir = (consulta: string) =>
      consulta
        .replaceAll('__B__', e.B.id)
        .replaceAll('__A_CLASE__', s.A.clases['c1']!.id)
        .replaceAll('__A_ENTRENADOR__', e.entrenadorA.id)
        .replaceAll('__A_PLAN__', e.plan.id)
        .replaceAll('__AL1__', al1);

    it.each(REPORTES_034A)(
      'criterio 4: «%s» (JSON, /xlsx y /pdf) con un parámetro de más, repetido o con forma inválida responde 400 SOLICITUD_INVALIDA al administrador, sin leer, sin escribir y sin archivo',
      async (reporte) => {
        const antes = await instantanea034(e);
        const casos = [...COMUNES, ...PROPIOS[reporte]];

        for (const consulta of casos) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            // R5 necesita un alumno válido para llegar a los demás parámetros: el que trae la consulta propia o el de AL1.
            const base = reporte === R5 && !consulta.includes('alumnoId=') ? `alumnoId=${al1}&` : '';
            const direccion = rutaDe034(reporte, formato, `${base}${sustituir(consulta)}`);
            const respuesta = await ctx.http.get(direccion, cookies.admin);

            expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
            expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
            expect(respuesta.cacheControl, direccion).toBe('no-store');
            expect(respuesta.headers.get('content-disposition'), direccion).toBeNull();
            sinCifras(respuesta.texto);
          }
        }
        expect(ctx.lecturasAbiertas(), 'un 400 no lee nada').toBe(0);
        expect(await instantanea034(e)).toEqual(antes);
      },
    );

    it.each(REPORTES_034A)(
      'criterio 4: «%s» responde 400 SOLICITUD_INVALIDA también a la secretaria con un parámetro de más, repetido o con forma inválida, sin leer ni escribir',
      async (reporte) => {
        const antes = await instantanea034(e);

        for (const consulta of [...COMUNES, ...PROPIOS[reporte]]) {
          const base = reporte === R5 && !consulta.includes('alumnoId=') ? `alumnoId=${al1}&` : '';
          const direccion = rutaDe034(reporte, undefined, `${base}${sustituir(consulta)}`);
          const respuesta = await ctx.http.get(direccion, cookies.secretaria);

          expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
          expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
        expect(await instantanea034(e)).toEqual(antes);
      },
    );

    it('criterio 4: R4 con un parámetro inválido o de más responde 400 SOLICITUD_INVALIDA también al entrenador, sin leer', async () => {
      for (const consulta of [...COMUNES, ...DE_R4]) {
        const direccion = rutaDe034(R4, undefined, sustituir(consulta));
        const respuesta = await ctx.http.get(direccion, cookies.entrenador);

        expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
        expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 4: las opciones no aceptan ningún parámetro (400 SOLICITUD_INVALIDA) para el administrador, la secretaria y el entrenador, sin leer', async () => {
      for (const cookie of [cookies.admin, cookies.secretaria, cookies.entrenador]) {
        for (const consulta of [...COMUNES, 'desde=2026-11-01', 'mes=2026-11', 'claseId=__A_CLASE__']) {
          const direccion = rutaDe034(OPCIONES_034, undefined, sustituir(consulta));
          const respuesta = await ctx.http.get(direccion, cookie);

          expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
          expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 4: el 400 de un valor inválido nombra su campo (desde, hasta, mes, claseId, nivel, horaInicio, entrenadorId, estado, planId, alumnoId)', async () => {
      const casosDeCampo: [ReporteDe034a, string, string][] = [
        [R4, 'desde=basura', 'desde'],
        [R4, 'desde=2026-11-11&hasta=2026-11-01', 'desde'],
        [R4, 'hasta=2026-11-12', 'hasta'],
        [R4, 'claseId=no-es-uuid', 'claseId'],
        [R4, 'nivel=EXPERTO', 'nivel'],
        [R4, 'horaInicio=25:00', 'horaInicio'],
        [R4, 'entrenadorId=no-es-uuid', 'entrenadorId'],
        [R5, `alumnoId=${al1}&desde=2026-11-01`, 'desde'],
        [R5, `alumnoId=${al1}&hasta=2026-12`, 'hasta'],
        [R5, `alumnoId=${al1}&desde=2025-11&hasta=2026-11`, 'desde'],
        [R5, `desde=2026-10&hasta=2026-11`, 'alumnoId'],
        [R7, 'mes=basura', 'mes'],
        [R7, 'mes=2026-12', 'mes'],
        [R7, 'estado=BITCOIN', 'estado'],
        [R7, 'planId=no-es-uuid', 'planId'],
        [R7, 'nivel=EXPERTO', 'nivel'],
        [R7, 'claseId=no-es-uuid', 'claseId'],
      ];

      for (const [reporte, consulta, campo] of casosDeCampo) {
        const respuesta = await ctx.http.get(rutaDe034(reporte, undefined, consulta), cookies.admin);

        expect(respuesta.status, `${reporte} ${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
        expect(camposDelError(respuesta), `${reporte} ${consulta}`).toContain(campo);
      }
    });

    it('criterio 4: los parámetros válidos de cada ruta, y un «?» vacío en R4, R7 y las opciones, responden 200', async () => {
      const validas: Record<ReporteDe034a, string[]> = {
        [R4]: [
          '',
          '?',
          `?${'desde=2026-10-01&hasta=2026-11-11'}`,
          '?desde=2026-11-01',
          '?hasta=2026-11-11',
          '?desde=2025-11-12&hasta=2026-11-11',
          '?hasta=2026-11-11&desde=2026-11-11',
          '?nivel=BASICO',
          '?horaInicio=18:00',
          '?horaInicio=19:00&nivel=INTERMEDIO',
          '?claseId=__A_CLASE__',
          '?entrenadorId=__A_ENTRENADOR__',
          `?${'desde=2026-10-01&hasta=2026-11-11'}&claseId=__A_CLASE__&nivel=BASICO&horaInicio=18:00&entrenadorId=__A_ENTRENADOR__`,
        ],
        [R5]: [
          '?alumnoId=__AL1__',
          '?alumnoId=__AL1__&desde=2026-11',
          '?alumnoId=__AL1__&hasta=2026-11',
          '?alumnoId=__AL1__&desde=2026-10&hasta=2026-11',
          '?alumnoId=__AL1__&desde=2025-12&hasta=2026-11',
          '?alumnoId=__AL1__&desde=2026-11&hasta=2026-11',
        ],
        [R7]: [
          '',
          '?',
          '?mes=2026-11',
          '?mes=2026-10',
          '?mes=2000-01',
          '?estado=AL_DIA',
          '?planId=__A_PLAN__',
          '?nivel=BASICO',
          '?claseId=__A_CLASE__',
          '?mes=2026-11&estado=VENCIDO&planId=__A_PLAN__&nivel=BASICO&claseId=__A_CLASE__',
        ],
      };

      for (const reporte of REPORTES_034A) {
        for (const consulta of validas[reporte]) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            const direccion = `${rutaDe034(reporte, formato)}${sustituir(consulta)}`;
            const respuesta = await ctx.http.get(direccion, cookies.admin);

            expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          }
        }
      }
      for (const consulta of ['', '?']) {
        const respuesta = await ctx.http.get(`${rutaDe034(OPCIONES_034)}${consulta}`, cookies.admin);
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      }
    });

    it('criterio 2: un 403 va antes que un 400 en R4: el entrenador con un parámetro inválido de R4 recibe 400 y con R5 o R7 y el mismo parámetro, 403', async () => {
      const deR4 = await ctx.http.get(rutaDe034(R4, undefined, 'nivel=EXPERTO'), cookies.entrenador);
      const deR5 = await ctx.http.get(rutaDe034(R5, undefined, 'desde=basura'), cookies.entrenador);
      const deR7 = await ctx.http.get(rutaDe034(R7, undefined, 'mes=basura'), cookies.entrenador);

      expect([deR4.status, codigoDe(deR4)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([deR5.status, codigoDe(deR5)]).toEqual([403, 'SIN_PERMISO']);
      expect([deR7.status, codigoDe(deR7)]).toEqual([403, 'SIN_PERMISO']);
      expect(ctx.lecturasAbiertas()).toBe(0);
    });
  });

  describe('opciones: los reportes que puede ver cada alcance (criterio 34)', () => {
    const reportesDe = async (cookie: string): Promise<string[]> => {
      const respuesta = await ctx.http.get(rutaDe034(OPCIONES_034), cookie);
      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      return (respuesta.body as { reportes: unknown[] }).reportes.map(nombreDeOpcion);
    };

    it('criterio 34 (y 035, criterio 23): al administrador le salen los ocho reportes, en el orden de la tabla del criterio 1, con el de entrenadores al final', async () => {
      expect(await reportesDe(cookies.admin)).toEqual([
        'ASISTENCIA_GENERAL',
        'ASISTENCIA_ALUMNO',
        'MENSUALIDADES',
        'CLASES_PARTICULARES',
        'OCUPACION_AFORO',
        'EXCEPCIONES',
        'CIERRES_RECUPERACIONES',
        'ASISTENCIA_ENTRENADORES',
      ]);
    });

    it('criterio 34 (y 035, criterio 23): a la secretaria le salen R4, R5, R7 y el de entrenadores, en ese orden, y nunca los de solo administrador', async () => {
      expect(await reportesDe(cookies.secretaria)).toEqual([
        'ASISTENCIA_GENERAL',
        'ASISTENCIA_ALUMNO',
        'MENSUALIDADES',
        'ASISTENCIA_ENTRENADORES',
      ]);
    });

    it('criterio 34: al entrenador le sale solo R4', async () => {
      expect(await reportesDe(cookies.entrenador)).toEqual(['ASISTENCIA_GENERAL']);
    });
  });
});
