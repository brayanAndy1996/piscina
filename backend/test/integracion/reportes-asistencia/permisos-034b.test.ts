// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 8; D-43, aprobada por Bryan el 23/12/2026): restaurar la matriz no se corta si falta un permiso (antes arrastraba los casos siguientes).
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 37; D-43 punto 9, aprobada por Bryan el 22/12/2026): R11 filtra por `diaSemana` y `horaInicio`; los filtros de clase, nivel y entrenador son 400.
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import {
  type AppReportes,
  camposDelError,
  codigoDe,
  crearAppReportes,
  exigirGeneradoresInyectables,
  GeneradorQueAnota,
} from '../../utilidades/reportes';
import { AHORA_034 } from '../../utilidades/reportes-034';
import {
  consultaDe034b,
  exigirRutasDe034b,
  PERMISO_DEL_DATO_034B,
  R10,
  R11,
  R13,
  R15,
  REPORTES_034B,
  type ReporteDe034b,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
} from '../../utilidades/reportes-034b';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
} from '../../utilidades/usuarios';

// Criterios 1, 2, 3 y 4 (críticos; 2.1, D-42 punto 2, D-29, D-14, D-23; P1) para R10 `clases-particulares`, R11 `ocupacion-aforo`, R13 `excepciones` y R15 `cierres-recuperaciones`, con sus `/xlsx` y `/pdf`:
//   1. AD recibe 200 en los cuatro (JSON, /xlsx y /pdf); S, E y AL reciben 403 SIN_PERMISO (la matriz le da `TODO` a la secretaria en «Ver reportes de asistencia», pero los cuatro muestran datos de pantallas solo del administrador:
//      P1). Sin sesión o solo con la cookie del Superadmin, 401 NO_AUTENTICADO; academia suspendida, 403 ACADEMIA_SUSPENDIDA; cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO.
//   2. Orden: sesión → academia activa → cambio obligatorio → permiso → alcance → permiso del dato → parámetros → lectura. Un 403 va antes que un 400 y ninguna respuesta de error lee. `HEAD` responde 404 y POST, PUT, PATCH y
//      DELETE, 404. Todas las respuestas, también las de error y las de archivo, llevan `Cache-Control: no-store`. Ningún reporte escribe, audita ni toma bloqueos.
//   3. El alcance sale de la matriz (`VER_REPORTES_ASISTENCIA`) y de `puede(rol, permiso del dato)`, no del nombre del rol: `PROPIO`, una celda vacía o la falta del permiso del dato responden 403 SIN_PERMISO.
//   4. Cada ruta acepta solo los parámetros de su contrato, uno por nombre: `academiaId`, uno inventado, uno repetido o uno con forma inválida responden 400 SOLICITUD_INVALIDA con el campo, sin leer nada.
// Lecturas elegidas: (1) «leer» se mide con las transacciones `REPEATABLE READ` que abre la API (cada reporte JSON abre exactamente una); (2) «no escribe ni audita» se mide con el estado de todas las tablas de las dos academias antes y
// después (clases particulares, pagos, recuperables, agendadas, cierres, auditoría, asistencias…); (3) los generadores del Excel y del PDF se reemplazan por unos falsos: aquí solo importan las cabeceras; (4) el criterio 3 se prueba
// cambiando las celdas de la matriz en memoria y se restauran siempre; (5) los parámetros de cada ruta son los de la sección «Contrato»: R10 (`desde`, `hasta`, `entrenadorId`, `estado`), R11 (`claseId`, `nivel`, `horaInicio`,
// `entrenadorId`; nada de periodo: siempre es el mes de hoy), R13 (`desde`, `hasta`, `tipo`) y R15 (`desde`, `hasta`); `hasta` puede ser futuro en R10 y R15 (hoy + 12 meses − 1 día como mucho) y no en R13.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
type Galletas = ReturnType<typeof cookiesDePagos>;

const SIN_CIFRAS = /"porEntrenador"|"excepciones"|"cierres"|"totales"|"ocupados"|"montoCobrado"|"clases"/;
const sinCifras = (texto: string) => expect(texto).not.toMatch(SIN_CIFRAS);

describe('R10, R11, R13 y R15: permisos, orden de las comprobaciones y parámetros (criterios 1 a 4)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: Galletas;
  let cookieE2: string;

  const rutaJson = (reporte: ReporteDe034b) => rutaDe034b(reporte, undefined, consultaDe034b(reporte));
  const rutasDeArchivo = (reporte: ReporteDe034b) =>
    (['xlsx', 'pdf'] as const).map((formato) => rutaDe034b(reporte, formato, consultaDe034b(reporte)));
  const rutasDe = (reporte: ReporteDe034b) => [rutaJson(reporte), ...rutasDeArchivo(reporte)];
  const TODAS = (): string[] => REPORTES_034B.flatMap(rutasDe);
  const base = (ruta: string): string => ruta.split('?')[0] as string;
  const foto = () => instantaneaDeTodasLasTablas([e.A, e.B]);

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034, excel, pdf });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
    cookieE2 = cookieDeUsuario(s.base.entrenador2, AHORA_034);
  });
  beforeEach(async () => {
    exigirRutasDe034b(ctx.app);
    await exigirGeneradoresInyectables();
    ctx.reloj.fijar(AHORA_034);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  describe('quién lee (criterio 1)', () => {
    it.each(['admin', 'admin2'] as const)(
      'criterio 1: %s recibe 200 en los cuatro reportes (JSON, /xlsx y /pdf), con no-store, y leer no escribe ni audita',
      async (quien) => {
        const antes = await foto();

        for (const ruta of TODAS()) {
          const respuesta = await ctx.http.get(ruta, cookies[quien]);

          expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
          expect(respuesta.cacheControl, ruta).toBe('no-store');
        }
        expect(await foto()).toEqual(antes);
      },
    );

    it('criterio 1: el administrador de B lee los cuatro reportes de su academia', async () => {
      for (const reporte of REPORTES_034B) {
        const respuesta = await ctx.http.get(rutaJson(reporte), cookies.adminB);
        expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      }
    });

    it('criterio 1: AD recibe alcance TODO y cada reporte JSON abre una sola transacción de lectura REPEATABLE READ', async () => {
      for (const reporte of REPORTES_034B) {
        ctx.reiniciarContadores();

        const respuesta = await ctx.http.get(rutaJson(reporte), cookies.admin);

        expect(respuesta.status, reporte).toBe(200);
        expect(respuesta.body?.['alcance'], reporte).toBe('TODO');
        expect(ctx.lecturasAbiertas(), `${reporte}: una sola lectura`).toBe(1);
      }
    });

    describe.each([
      ['la secretaria', () => cookies.secretaria],
      ['la segunda secretaria', () => cookies.secretaria2],
      ['el entrenador', () => cookies.entrenador],
      ['el segundo entrenador', () => cookieE2],
      ['el alumno', () => cookies.alumno],
    ] as const)('%s', (_nombre, cookieDe) => {
      it('criterio 1: recibe 403 SIN_PERMISO en los cuatro reportes (JSON, /xlsx y /pdf), también con parámetros (el 403 va antes que el 400), sin cifras, sin leer y sin escribir ni auditar', async () => {
        const antes = await foto();

        for (const ruta of TODAS()) {
          for (const consulta of [
            '',
            `?academiaId=${e.B.id}`,
            '?x=1&x=2',
            '?desde=basura',
            '?mes=basura',
            '?tipo=BITCOIN',
            '?claseId=no-es-uuid',
          ]) {
            const respuesta = await ctx.http.get(`${base(ruta)}${consulta}`, cookieDe());

            expect(respuesta.status, `${base(ruta)}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(403);
            expect(codigoDe(respuesta), `${base(ruta)}${consulta}`).toBe('SIN_PERMISO');
            expect(respuesta.cacheControl, `${base(ruta)}${consulta}`).toBe('no-store');
            expect(respuesta.headers.get('content-disposition')).toBeNull();
            sinCifras(respuesta.texto);
          }
        }
        expect(ctx.lecturasAbiertas(), 'ninguna respuesta de error lee').toBe(0);
        expect(await foto()).toEqual(antes);
      });
    });

    it('criterio 1: sin sesión, con un token falso o con una cookie vacía responde 401 NO_AUTENTICADO en las doce rutas, también con parámetros', async () => {
      const antes = await foto();

      for (const cookie of [undefined, 'aq_sesion=no-es-un-token', 'aq_sesion=']) {
        for (const ruta of TODAS()) {
          for (const consulta of ['', `?academiaId=${e.B.id}`, '?x=1']) {
            const respuesta = await ctx.http.get(`${base(ruta)}${consulta}`, cookie);

            expect(respuesta.status, `${cookie} ${base(ruta)}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(401);
            expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
            expect(respuesta.cacheControl).toBe('no-store');
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await foto()).toEqual(antes);
    });

    it('criterio 1: solo con la cookie del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO en las doce rutas: el Superadmin no ve los datos de una academia (D-29)', async () => {
      const antes = await foto();
      const cookieDelSuperadmin = cookieDeSesion(e.superadmin, AHORA_034);

      for (const ruta of TODAS()) {
        for (const consulta of ['', `?academiaId=${e.A.id}`]) {
          const respuesta = await ctx.http.get(`${base(ruta)}${consulta}`, cookieDelSuperadmin);

          expect(respuesta.status, `${base(ruta)}${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(401);
          expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
          sinCifras(respuesta.texto);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(await foto()).toEqual(antes);
    });
  });

  describe('academia suspendida y cambio de contraseña pendiente (criterios 1 y 2)', () => {
    afterEach(async () => {
      await fijarEstadoDeAcademia(e.A.id, 'ACTIVA');
      for (const usuario of [e.secretariaA, e.entrenadorA, e.adminA]) {
        await actualizarUsuario(e.A.id, usuario.id, { debe_cambiar_clave: false });
      }
    });

    it('criterio 1: con el cambio de contraseña pendiente responde 403 CAMBIO_DE_CLAVE_OBLIGATORIO, antes que el permiso y que los parámetros, en las doce rutas', async () => {
      const adminPendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(e.A.id, e.entrenadorA.id, { debe_cambiar_clave: true });

      for (const cookie of [cookieDeUsuario(adminPendiente, AHORA_034), cookies.secretaria, cookies.entrenador]) {
        for (const ruta of TODAS()) {
          for (const consulta of ['', `?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.get(`${base(ruta)}${consulta}`, cookie);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${base(ruta)}${consulta}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 1: con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA a todos los roles de A en las doce rutas (antes que el cambio obligatorio y el permiso) y B sigue leyendo', async () => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

      for (const rol of ['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[]) {
        for (const ruta of TODAS()) {
          for (const consulta of ['', `?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.get(`${base(ruta)}${consulta}`, cookies[rol]);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${base(ruta)}${consulta}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
            sinCifras(respuesta.texto);
          }
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
      for (const reporte of REPORTES_034B) {
        const deB = await ctx.http.get(rutaJson(reporte), cookies.adminB);
        expect(deB.status, `${reporte}: ${deB.texto.slice(0, 200)}`).toBe(200);
      }
    });
  });

  describe('HEAD y los demás métodos (criterio 2)', () => {
    it.each(['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[])(
      'criterio 2: HEAD con la sesión de %s responde 404 con el JSON de error de siempre y sin cuerpo en las doce rutas, con barra final y con parámetros, sin escribir ni auditar',
      async (rol) => {
        const antes = await foto();

        for (const ruta of TODAS()) {
          for (const direccion of [base(ruta), `${base(ruta)}/`, `${base(ruta)}?academiaId=${e.B.id}`]) {
            const respuesta = await ctx.http.enviar('HEAD', direccion, cookies[rol]);

            expect(respuesta.status, `HEAD ${direccion}`).toBe(404);
            expect(respuesta.headers.get('content-type'), `HEAD ${direccion}`).toContain('application/json');
            expect(respuesta.cacheControl, `HEAD ${direccion}`).toBe('no-store');
            expect(respuesta.cuerpo.length, `HEAD ${direccion}`).toBe(0);
          }
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
        expect(await foto()).toEqual(antes);
      },
    );

    it('criterio 2: HEAD responde lo mismo que PATCH sobre la misma dirección: 401 sin sesión y 404 con sesión', async () => {
      for (const ruta of TODAS()) {
        for (const [cookie, esperado] of [
          [undefined, 401],
          [cookies.admin, 404],
        ] as const) {
          const delHead = await ctx.http.enviar('HEAD', base(ruta), cookie);
          const delPatch = await ctx.http.enviar('PATCH', base(ruta), cookie, {});

          expect(delPatch.status, base(ruta)).toBe(esperado);
          expect(delHead.status, base(ruta)).toBe(delPatch.status);
          expect(delHead.headers.get('content-type'), base(ruta)).toBe(delPatch.headers.get('content-type'));
        }
      }
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 2: %s en las rutas de R10, R11, R13 y R15 no existe (404 NO_ENCONTRADO) para el administrador, con o sin cuerpo, sin escribir ni auditar, y sin sesión responde 401 NO_AUTENTICADO',
      async (metodo) => {
        const antes = await foto();

        for (const ruta of TODAS()) {
          for (const cuerpo of [undefined, {}, { academiaId: e.B.id }]) {
            const respuesta = await ctx.http.enviar(metodo, base(ruta), cookies.admin, cuerpo);

            expect(respuesta.status, `${metodo} ${base(ruta)}: ${respuesta.texto.slice(0, 200)}`).toBe(404);
            expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
          }
          const sinSesion = await ctx.http.enviar(metodo, base(ruta), undefined, {});
          expect(sinSesion.status, `${metodo} ${base(ruta)} sin sesión`).toBe(401);
          expect(codigoDe(sinSesion)).toBe('NO_AUTENTICADO');
        }
        expect(ctx.lecturasAbiertas()).toBe(0);
        expect(await foto()).toEqual(antes);
      },
    );
  });

  describe('el alcance sale de la matriz (criterio 3)', () => {
    const matriz = MATRIZ_PERMISOS as unknown as Record<string, Record<string, unknown>>;
    const nombresDeLaMatriz = ['VER_REPORTES_ASISTENCIA', ...Object.values(PERMISO_DEL_DATO_034B)];
    let originales: Record<string, Record<string, unknown>> | undefined;

    beforeEach(() => {
      originales = Object.fromEntries(nombresDeLaMatriz.map((nombre) => [nombre, { ...matriz[nombre] }]));
    });
    afterEach(() => {
      if (originales === undefined) return;
      for (const nombre of nombresDeLaMatriz) {
        const fila = matriz[nombre];
        // Un permiso que la matriz no tiene no se puede restaurar, y no debe dejar sin restaurar los que siguen.
        if (fila === undefined) continue;
        for (const clave of Object.keys(fila)) delete fila[clave];
        Object.assign(fila, originales[nombre]);
      }
    });

    const celdaDeVer = () => matriz['VER_REPORTES_ASISTENCIA'] as Record<string, unknown>;
    const datoDe = (reporte: ReporteDe034b) => matriz[PERMISO_DEL_DATO_034B[reporte]] as Record<string, unknown>;

    it('criterio 3: con la celda de ADMIN de «Ver reportes de asistencia» vacía o ausente responde 403 SIN_PERMISO en las doce rutas (falla cerrada), sin leer', async () => {
      const respuestas = [];
      celdaDeVer()['ADMIN'] = '';
      for (const ruta of TODAS()) respuestas.push(await ctx.http.get(ruta, cookies.admin));
      delete celdaDeVer()['ADMIN'];
      for (const ruta of TODAS())
        respuestas.push(await ctx.http.get(`${base(ruta)}?academiaId=${e.B.id}`, cookies.admin));

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
        sinCifras(respuesta.texto);
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it.each(REPORTES_034B)(
      'criterio 3: sin el permiso del dato de «%s» el administrador recibe 403 SIN_PERMISO en ese reporte (JSON y archivos) y sigue leyendo los otros tres',
      async (reporte) => {
        delete datoDe(reporte)['ADMIN'];

        const denegadas = [];
        for (const ruta of rutasDe(reporte)) denegadas.push(await ctx.http.get(ruta, cookies.admin));
        const otras = [];
        for (const otro of REPORTES_034B.filter((r) => r !== reporte))
          otras.push(await ctx.http.get(rutaJson(otro), cookies.admin));

        for (const respuesta of denegadas)
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
        for (const respuesta of otras) expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      },
    );

    it.each(REPORTES_034B)(
      'criterio 3: con el permiso del dato de «%s» dado a la secretaria, ella lee ese reporte con alcance TODO (decide la matriz, no el nombre del rol) y sigue sin leer los otros tres',
      async (reporte) => {
        datoDe(reporte)['SECRETARIA'] = 'TODO';

        const propia = await ctx.http.get(rutaJson(reporte), cookies.secretaria);
        const archivos = [];
        for (const ruta of rutasDeArchivo(reporte)) archivos.push(await ctx.http.get(ruta, cookies.secretaria));
        const otras = [];
        for (const otro of REPORTES_034B.filter((r) => r !== reporte))
          otras.push(await ctx.http.get(rutaJson(otro), cookies.secretaria));

        expect(propia.status, propia.texto.slice(0, 200)).toBe(200);
        expect(propia.body?.['alcance']).toBe('TODO');
        for (const archivo of archivos) expect(archivo.status, archivo.texto.slice(0, 200)).toBe(200);
        for (const respuesta of otras)
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
      },
    );

    it('criterio 3: con la celda del ENTRENADOR en TODO o la del ALUMNO en TODO (sin el permiso del dato) siguen respondiendo 403 SIN_PERMISO en los cuatro reportes', async () => {
      celdaDeVer()['ENTRENADOR'] = 'TODO';
      celdaDeVer()['ALUMNO'] = 'TODO';

      for (const cookie of [cookies.entrenador, cookies.alumno]) {
        for (const reporte of REPORTES_034B) {
          const respuesta = await ctx.http.get(rutaJson(reporte), cookie);
          expect([respuesta.status, codigoDe(respuesta)], `${reporte}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 3: con la celda del ENTRENADOR en SUS_CLASES (o PROPIO o vacía) y la de la SECRETARIA en SUS_CLASES, ninguno de los dos lee R10, R11, R13 ni R15 (aquí el alcance solo vale TODO), aunque tengan el permiso del dato', async () => {
      for (const reporte of REPORTES_034B) {
        datoDe(reporte)['SECRETARIA'] = 'TODO';
        datoDe(reporte)['ENTRENADOR'] = 'TODO';
      }
      celdaDeVer()['SECRETARIA'] = 'SUS_CLASES';
      for (const celda of ['SUS_CLASES', 'PROPIO', '']) {
        celdaDeVer()['ENTRENADOR'] = celda;
        for (const reporte of REPORTES_034B) {
          const delEntrenador = await ctx.http.get(rutaJson(reporte), cookies.entrenador);
          const delaSecretaria = await ctx.http.get(rutaJson(reporte), cookies.secretaria);

          for (const respuesta of [delEntrenador, delaSecretaria])
            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${celda} ${reporte}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'SIN_PERMISO']);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 3: la matriz queda como estaba al terminar', () => {
      expect(MATRIZ_PERMISOS.VER_REPORTES_ASISTENCIA).toEqual({
        ADMIN: 'TODO',
        SECRETARIA: 'TODO',
        ENTRENADOR: 'SUS_CLASES',
        ALUMNO: 'PROPIO',
      });
      for (const nombre of Object.values(PERMISO_DEL_DATO_034B))
        expect(matriz[nombre], nombre).toEqual({ ADMIN: 'TODO' });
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
    const DE_DIAS_CON_FUTURO = [
      'desde=2026-11-01&desde=2026-11-02',
      'hasta=2026-11-30&hasta=2026-11-29',
      'desde=basura',
      'desde=2026-02-30',
      'desde=2026-11',
      'desde=2026-1-1',
      'hasta=basura',
      'desde=2026-11-11&hasta=2026-11-01',
      'desde=1999-12-31',
      'desde=2025-11-01&hasta=2026-11-01',
      'hasta=2027-11-11',
    ];
    const DE_DIAS_HASTA_HOY = [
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
    const DE_R10 = [
      'entrenadorId=no-es-uuid',
      'entrenadorId=__A_ENTRENADOR__&entrenadorId=__A_ENTRENADOR__',
      'entrenadorId=',
      'estado=BITCOIN',
      'estado=pagada',
      'estado=',
      'estado=CREADA&estado=PAGADA',
      'claseId=__A_CLASE__',
      'nivel=BASICO',
      'tipo=RECUPERABLE',
      'mes=2026-11',
      'alumnoId=__AL1__',
      ...DE_DIAS_CON_FUTURO,
    ];
    const DE_R11 = [
      'mes=2026-11',
      'mes=2026-12',
      'mes=basura',
      'desde=2026-11-01',
      'hasta=2026-11-11',
      'desde=2026-11-01&hasta=2026-11-11',
      'claseId=no-es-uuid',
      'claseId=__A_CLASE__&claseId=__A_CLASE__',
      'claseId=',
      'nivel=EXPERTO',
      'nivel=basico',
      'horaInicio=25:00',
      'horaInicio=18',
      'horaInicio=18:00:00',
      'horaInicio=18:00&horaInicio=19:00',
      'diaSemana=0',
      'diaSemana=7',
      'diaSemana=lunes',
      'diaSemana=1&diaSemana=2',
      'claseId=__A_CLASE__',
      'nivel=BASICO',
      'entrenadorId=__A_ENTRENADOR__',
      'entrenadorId=no-es-uuid',
      'entrenadorId=__A_ENTRENADOR__&entrenadorId=__A_ENTRENADOR__',
      'estado=AL_DIA',
      'tipo=RECUPERABLE',
      'alumnoId=__AL1__',
    ];
    const DE_R13 = [
      'tipo=BITCOIN',
      'tipo=recuperable',
      'tipo=',
      'tipo=RECUPERABLE&tipo=RECUPERACION',
      'estado=CREADA',
      'claseId=__A_CLASE__',
      'entrenadorId=__A_ENTRENADOR__',
      'nivel=BASICO',
      'mes=2026-11',
      ...DE_DIAS_HASTA_HOY,
    ];
    const DE_R15 = [
      'tipo=RECUPERABLE',
      'estado=VIGENTE',
      'claseId=__A_CLASE__',
      'entrenadorId=__A_ENTRENADOR__',
      'nivel=BASICO',
      'mes=2026-11',
      ...DE_DIAS_CON_FUTURO,
    ];
    const PROPIOS: Record<ReporteDe034b, string[]> = { [R10]: DE_R10, [R11]: DE_R11, [R13]: DE_R13, [R15]: DE_R15 };

    const sustituir = (consulta: string) =>
      consulta
        .replaceAll('__B__', e.B.id)
        .replaceAll('__A_CLASE__', s.base.A.clases['c1']!.id)
        .replaceAll('__A_ENTRENADOR__', e.entrenadorA.id)
        .replaceAll('__AL1__', s.base.A.alumnos['AL1']!.id);

    it.each(REPORTES_034B)(
      'criterio 4: «%s» (JSON, /xlsx y /pdf) con un parámetro de más, repetido o con forma inválida responde 400 SOLICITUD_INVALIDA al administrador, sin leer, sin escribir y sin archivo',
      async (reporte) => {
        const antes = await foto();

        for (const consulta of [...COMUNES, ...PROPIOS[reporte]]) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            const direccion = rutaDe034b(reporte, formato, sustituir(consulta));
            const respuesta = await ctx.http.get(direccion, cookies.admin);

            expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
            expect(codigoDe(respuesta), direccion).toBe('SOLICITUD_INVALIDA');
            expect(respuesta.cacheControl, direccion).toBe('no-store');
            expect(respuesta.headers.get('content-disposition'), direccion).toBeNull();
            sinCifras(respuesta.texto);
          }
        }
        expect(ctx.lecturasAbiertas(), 'un 400 no lee nada').toBe(0);
        expect(await foto()).toEqual(antes);
      },
    );

    it('criterio 4: el 400 de un valor inválido nombra su campo (desde, hasta, claseId, nivel, horaInicio, entrenadorId, estado, tipo)', async () => {
      const casosDeCampo: [ReporteDe034b, string, string][] = [
        [R10, 'desde=basura', 'desde'],
        [R10, 'hasta=2027-11-11', 'hasta'],
        [R10, 'estado=BITCOIN', 'estado'],
        [R10, 'entrenadorId=no-es-uuid', 'entrenadorId'],
        [R11, 'diaSemana=7', 'diaSemana'],
        [R11, 'horaInicio=25:00', 'horaInicio'],
        [R11, 'mes=2026-11', 'mes'],
        [R13, 'desde=basura', 'desde'],
        [R13, 'hasta=2026-11-12', 'hasta'],
        [R13, 'tipo=BITCOIN', 'tipo'],
        [R15, 'desde=basura', 'desde'],
        [R15, 'hasta=2027-11-11', 'hasta'],
      ];

      for (const [reporte, consulta, campo] of casosDeCampo) {
        const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consulta), cookies.admin);

        expect(respuesta.status, `${reporte} ${consulta}: ${respuesta.texto.slice(0, 200)}`).toBe(400);
        expect(camposDelError(respuesta), `${reporte} ${consulta}`).toContain(campo);
      }
    });

    it('criterio 4: los parámetros válidos de cada ruta, y un «?» vacío, responden 200 (R10 y R15 aceptan un `hasta` futuro de hasta hoy + 12 meses − 1 día; R11 no lleva periodo)', async () => {
      const validas: Record<ReporteDe034b, string[]> = {
        [R10]: [
          '',
          '?',
          '?desde=2026-11-01&hasta=2026-12-31',
          '?desde=2026-11-01',
          '?hasta=2026-12-31',
          '?hasta=2027-11-10',
          '?estado=AUTORIZADA',
          '?estado=CANCELADA',
          '?entrenadorId=__A_ENTRENADOR__',
          '?desde=2026-11-01&hasta=2026-12-31&entrenadorId=__A_ENTRENADOR__&estado=PAGADA',
        ],
        [R11]: ['', '?', '?diaSemana=1', '?horaInicio=18:00', '?diaSemana=1&horaInicio=18:00'],
        [R13]: [
          '',
          '?',
          '?desde=2026-10-01&hasta=2026-11-11',
          '?desde=2026-11-01',
          '?hasta=2026-11-11',
          '?tipo=RECUPERABLE',
          '?tipo=RECUPERACION',
          '?tipo=FUERA_HORARIO',
          '?tipo=AJUSTE_MONTO',
          '?desde=2025-11-12&hasta=2026-11-11&tipo=AJUSTE_MONTO',
        ],
        [R15]: [
          '',
          '?',
          '?desde=2026-11-01&hasta=2026-11-30',
          '?desde=2026-11-01',
          '?hasta=2026-11-30',
          '?hasta=2027-11-10',
        ],
      };

      for (const reporte of REPORTES_034B) {
        for (const consulta of validas[reporte]) {
          for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
            const direccion = `${rutaDe034b(reporte, formato)}${sustituir(consulta)}`;
            const respuesta = await ctx.http.get(direccion, cookies.admin);

            expect(respuesta.status, `${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          }
        }
      }
    });

    it('criterio 2: un 403 va antes que un 400: la secretaria, el entrenador y el alumno con un parámetro inválido reciben 403 y el administrador con el mismo parámetro, 400', async () => {
      for (const reporte of REPORTES_034B) {
        const consulta = reporte === R11 ? 'nivel=EXPERTO' : reporte === R13 ? 'tipo=BITCOIN' : 'desde=basura';
        const delAdmin = await ctx.http.get(rutaDe034b(reporte, undefined, consulta), cookies.admin);
        expect([delAdmin.status, codigoDe(delAdmin)], reporte).toEqual([400, 'SOLICITUD_INVALIDA']);

        for (const cookie of [cookies.secretaria, cookies.entrenador, cookies.alumno]) {
          const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consulta), cookie);
          expect([respuesta.status, codigoDe(respuesta)], reporte).toEqual([403, 'SIN_PERMISO']);
        }
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });
  });
});
