// spec: 032-dashboard (pruebas protegidas)
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  type AppDashboard,
  AHORA_032,
  codigoDe,
  crearAppDashboard,
  exigirRutaDelDashboard,
  RUTA_DASHBOARD,
  sembrarDashboard,
} from '../../utilidades/dashboard';

// Criterios 1, 2 y 3 (críticos; D-42 punto 2, D-29, sección 2.1, D-23): `GET /api/dashboard`.
//   1. Solo el administrador: 200 a AD; 403 SIN_PERMISO a S, E y AL (el 403 va antes que el 400, aunque la dirección traiga parámetros); sin sesión o solo con la cookie del Superadmin (aq_plataforma), 401
//      NO_AUTENTICADO; academia suspendida, 403 ACADEMIA_SUSPENDIDA; cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO; orden: sesión → academia activa → cambio obligatorio → permiso → alcance →
//      parámetros. `HEAD` responde 404 y POST, PUT, PATCH y DELETE, 404 (NO_ENCONTRADO). Ninguna respuesta escribe ni audita.
//   2. El alcance sale de la matriz (`alcanceDeCajas(rol) === 'TODO'`), no del nombre del rol: SU_CAJA o una celda vacía responden 403 SIN_PERMISO (falla cerrada).
//   3. La academia sale de la sesión: cualquier parámetro de consulta (`academiaId`, `fecha`, `mes`, `alumnoId`, uno inventado o repetido) responde 400 SOLICITUD_INVALIDA a AD.
// Lecturas elegidas: (1) «sin leer cajas, pagos, matrículas ni clases» se comprueba con el estado de la base antes y después (nada cambia) y con que el cuerpo de un 403 no trae ninguna cifra; (2) el 404 de `HEAD` es el de
// siempre en la API (JSON, `no-store`, sin cuerpo); (3) el criterio 2 se prueba cambiando temporalmente la celda de la matriz en memoria (la API y la prueba comparten el proceso), y se restaura siempre.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
type Galletas = ReturnType<typeof cookiesDePagos>;

describe('el dashboard: permisos, orden de las comprobaciones y parámetros (criterios 1 a 3)', () => {
  let ctx: AppDashboard;
  let e: EscenarioPagos;
  let cookies: Galletas;

  beforeAll(async () => {
    ctx = await crearAppDashboard(AHORA_032);
  });
  beforeEach(async () => {
    exigirRutaDelDashboard(ctx.app);
    ctx.reloj.fijar(AHORA_032);
    e = await crearEscenarioDePagos();
    await sembrarDashboard(e);
    cookies = cookiesDePagos(e, AHORA_032);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const estado = async () => ({ a: await instantaneaDeLaAcademia(e.A.id), b: await instantaneaDeLaAcademia(e.B.id) });
  const sinCifras = (texto: string) =>
    expect(texto).not.toMatch(/"ingresos"|"alumnos"|"pagosPorVerificar"|"ocupacion"/);

  describe('quién lee (criterios 1 y 2)', () => {
    it('criterio 1: el administrador de A recibe 200 y no-store, y leer no escribe ni audita', async () => {
      const antes = await estado();

      const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(respuesta.body).toHaveProperty('ingresos');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 1: otro administrador de A y el de B también leen (la ruta es del rol, no de una persona)', async () => {
      for (const cookie of [cookies.admin2, cookies.adminB]) {
        const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookie);

        expect(respuesta.status, respuesta.texto).toBe(200);
      }
    });

    it.each(['secretaria', 'entrenador', 'alumno'] as Rol[])(
      'criterio 1: el rol %s recibe 403 SIN_PERMISO, sin cifras y sin escribir ni auditar, también con parámetros (el 403 va antes que el 400)',
      async (rol) => {
        const antes = await estado();

        for (const direccion of [
          RUTA_DASHBOARD,
          `${RUTA_DASHBOARD}?academiaId=${e.B.id}`,
          `${RUTA_DASHBOARD}?mes=2026-11&fecha=2026-11-27`,
          `${RUTA_DASHBOARD}?x=1&x=2`,
          `${RUTA_DASHBOARD}?alumnoId=no-es-un-uuid`,
        ]) {
          const respuesta = await ctx.http.get(direccion, cookies[rol]);

          expect(respuesta.status, `${direccion}: ${respuesta.texto}`).toBe(403);
          expect(codigoDe(respuesta), direccion).toBe('SIN_PERMISO');
          expect(respuesta.cacheControl, direccion).toBe('no-store');
          sinCifras(respuesta.texto);
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 1: sin sesión, con un token falso o con una cookie vacía responde 401 NO_AUTENTICADO, también con parámetros', async () => {
      const antes = await estado();

      for (const cookie of [undefined, 'aq_sesion=no-es-un-token', 'aq_sesion=']) {
        for (const direccion of [RUTA_DASHBOARD, `${RUTA_DASHBOARD}?academiaId=${e.B.id}`, `${RUTA_DASHBOARD}?x=1`]) {
          const respuesta = await ctx.http.get(direccion, cookie);

          expect(respuesta.status, `${cookie} ${direccion}: ${respuesta.texto}`).toBe(401);
          expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
          sinCifras(respuesta.texto);
        }
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 1: solo con la cookie del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO: el Superadmin no ve los datos de una academia (D-29)', async () => {
      const antes = await estado();

      const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookieDeSesion(e.superadmin, AHORA_032));
      const conParametro = await ctx.http.get(
        `${RUTA_DASHBOARD}?academiaId=${e.A.id}`,
        cookieDeSesion(e.superadmin, AHORA_032),
      );

      expect(respuesta.status, respuesta.texto).toBe(401);
      expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      expect(conParametro.status, conParametro.texto).toBe(401);
      sinCifras(respuesta.texto);
      sinCifras(conParametro.texto);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 1: con el cambio de contraseña pendiente responde 403 CAMBIO_DE_CLAVE_OBLIGATORIO, antes que el permiso y que los parámetros', async () => {
      const adminPendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(e.A.id, e.entrenadorA.id, { debe_cambiar_clave: true });

      for (const cookie of [cookieDeUsuario(adminPendiente, AHORA_032), cookies.secretaria, cookies.entrenador]) {
        for (const direccion of [RUTA_DASHBOARD, `${RUTA_DASHBOARD}?academiaId=${e.B.id}`]) {
          const respuesta = await ctx.http.get(direccion, cookie);

          expect([respuesta.status, codigoDe(respuesta)], `${direccion}: ${respuesta.texto}`).toEqual([
            403,
            'CAMBIO_DE_CLAVE_OBLIGATORIO',
          ]);
          sinCifras(respuesta.texto);
        }
      }
    });

    it('criterio 1: con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA a todos los roles de A (antes que el cambio obligatorio y el permiso) y B sigue leyendo', async () => {
      await actualizarUsuario(e.A.id, e.secretariaA.id, { debe_cambiar_clave: true });
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

      for (const rol of ['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[]) {
        for (const direccion of [RUTA_DASHBOARD, `${RUTA_DASHBOARD}?academiaId=${e.B.id}`]) {
          const respuesta = await ctx.http.get(direccion, cookies[rol]);

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${direccion}: ${respuesta.texto}`).toEqual([
            403,
            'ACADEMIA_SUSPENDIDA',
          ]);
          sinCifras(respuesta.texto);
        }
      }
      const deB = await ctx.http.get(RUTA_DASHBOARD, cookies.adminB);
      expect(deB.status, deB.texto).toBe(200);
    });

    it('criterio 2: el alcance sale de la matriz y no del nombre del rol: con la celda de ADMIN en SU_CAJA, vacía o ausente responde 403 SIN_PERMISO, y con la de SECRETARIA en TODO, 200', async () => {
      const fila = MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS as unknown as Record<string, unknown>;
      const original = { ...fila };
      try {
        fila['ADMIN'] = 'SU_CAJA';
        const conSuCaja = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
        fila['ADMIN'] = '';
        const conCeldaVacia = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
        delete fila['ADMIN'];
        const sinCelda = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
        const conParametro = await ctx.http.get(`${RUTA_DASHBOARD}?academiaId=${e.B.id}`, cookies.admin);
        fila['ADMIN'] = 'TODO';
        fila['SECRETARIA'] = 'TODO';
        const secretariaConTodo = await ctx.http.get(RUTA_DASHBOARD, cookies.secretaria);

        for (const respuesta of [conSuCaja, conCeldaVacia, sinCelda, conParametro]) {
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'SIN_PERMISO']);
          sinCifras(respuesta.texto);
        }
        expect(secretariaConTodo.status, secretariaConTodo.texto).toBe(200);
      } finally {
        for (const clave of Object.keys(fila)) delete fila[clave];
        Object.assign(fila, original);
      }

      expect(MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS).toEqual({ ADMIN: 'TODO', SECRETARIA: 'SU_CAJA' });
      const despues = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
      expect(despues.status, despues.texto).toBe(200);
    });
  });

  describe('qué recibe la ruta (criterio 3)', () => {
    it.each([
      `academiaId=__B__`,
      `academia_id=__B__`,
      'fecha=2026-11-27',
      'mes=2026-11',
      'alumnoId=__B__',
      'desde=2026-11-01&hasta=2026-11-27',
      'inventado=1',
      'x',
      'x=',
      'x=1&x=2',
      'fecha=2026-11-27&fecha=2026-11-26',
      'academiaId[]=a',
      'academiaId[a]=1',
      'limit=5',
    ])(
      'criterio 3: el administrador con «?%s» recibe 400 SOLICITUD_INVALIDA, sin cifras y sin escribir',
      async (consulta) => {
        const antes = await estado();

        const respuesta = await ctx.http.get(
          `${RUTA_DASHBOARD}?${consulta.replaceAll('__B__', e.B.id)}`,
          cookies.admin,
        );

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
        sinCifras(respuesta.texto);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 3: sin parámetros, o con un «?» vacío, el administrador recibe 200', async () => {
      for (const direccion of [RUTA_DASHBOARD, `${RUTA_DASHBOARD}?`]) {
        const respuesta = await ctx.http.get(direccion, cookies.admin);

        expect(respuesta.status, `${direccion}: ${respuesta.texto}`).toBe(200);
      }
    });
  });

  describe('HEAD y los demás métodos (criterio 1)', () => {
    it.each(['admin', 'secretaria', 'entrenador', 'alumno'] as Rol[])(
      'criterio 1: HEAD con la sesión de %s responde 404 con el JSON de error de siempre y sin cuerpo, con barra final, con mayúsculas y con parámetros, sin escribir ni auditar',
      async (rol) => {
        const antes = await estado();

        for (const direccion of [
          RUTA_DASHBOARD,
          `${RUTA_DASHBOARD}/`,
          '/api/Dashboard',
          '/api/DASHBOARD',
          `${RUTA_DASHBOARD}?academiaId=${e.B.id}`,
        ]) {
          const respuesta = await ctx.http.enviar('HEAD', direccion, cookies[rol]);

          expect(respuesta.status, `HEAD ${direccion}`).toBe(404);
          expect(respuesta.headers.get('content-type'), `HEAD ${direccion}`).toContain('application/json');
          expect(respuesta.cacheControl, `HEAD ${direccion}`).toBe('no-store');
          expect(respuesta.cuerpo.length, `HEAD ${direccion}`).toBe(0);
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 1: HEAD responde lo mismo que PATCH sobre la misma dirección: 401 sin sesión y 404 con sesión', async () => {
      for (const [cookie, esperado] of [
        [undefined, 401],
        [cookies.admin, 404],
      ] as const) {
        const delHead = await ctx.http.enviar('HEAD', RUTA_DASHBOARD, cookie);
        const delPatch = await ctx.http.enviar('PATCH', RUTA_DASHBOARD, cookie, {});

        expect(delPatch.status).toBe(esperado);
        expect(delHead.status).toBe(delPatch.status);
        expect(delHead.headers.get('content-type')).toBe(delPatch.headers.get('content-type'));
      }
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 1: %s sobre el dashboard no existe (404 NO_ENCONTRADO) para el administrador, con o sin cuerpo, sin escribir ni auditar',
      async (metodo) => {
        const antes = await estado();

        for (const cuerpo of [undefined, {}, { academiaId: e.B.id }]) {
          const respuesta = await ctx.http.enviar(metodo, RUTA_DASHBOARD, cookies.admin, cuerpo);

          expect(respuesta.status, `${metodo}: ${respuesta.texto}`).toBe(404);
          expect(codigoDe(respuesta)).toBe('NO_ENCONTRADO');
        }
        expect(await estado()).toEqual(antes);
      },
    );

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 1: %s sin sesión responde 401 NO_AUTENTICADO, como en cualquier ruta de la API',
      async (metodo) => {
        const respuesta = await ctx.http.enviar(metodo, RUTA_DASHBOARD, undefined, {});

        expect(respuesta.status, respuesta.texto).toBe(401);
        expect(codigoDe(respuesta)).toBe('NO_AUTENTICADO');
      },
    );
  });

  describe('lectura sin efectos (criterio 1)', () => {
    it('criterio 1: repetido por los dos administradores de A, el dashboard deja pagos, inscripciones, caja, usuarios y auditoría exactamente como estaban, en A y en B', async () => {
      const antes = await estado();

      for (const cookie of [cookies.admin, cookies.admin2, cookies.admin, cookies.adminB]) {
        const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookie);

        expect(respuesta.status, respuesta.texto).toBe(200);
      }

      expect(await estado()).toEqual(antes);
    });
  });
});
