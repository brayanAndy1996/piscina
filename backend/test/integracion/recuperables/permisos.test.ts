// spec: 018-clases-recuperables (pruebas protegidas)
// Actualizada por la 045b (spec 045-clases-extra, criterio 25 y «Pruebas protegidas existentes que cambian»; D-43 punto 15, aprobada por Bryan el 26/12/2026): `HABILITAR_CLASES_RECUPERABLES` es de `ADMIN` y `SECRETARIA`, que también habilita y anula; los rechazos de «sin permiso» se prueban con el entrenador y el alumno. Lo demás no cambia.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaCompleta, instantaneaSinActor, sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  AHORA_018,
  anularHabilitacionApi,
  codigoDe,
  contarAuditoriaDeRecuperables,
  cuerpoAnulacionDeRecuperables,
  cuerpoHabilitacion,
  fichaDeRecuperablesApi,
  habilitarApi,
  leerHabilitaciones,
  prepararEscenarioDe018a,
  rutaAnulacionDeRecuperables,
  rutaRecuperablesDe,
  sembrarAlumnoDeRecuperables,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { type EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia, type RolUsuario } from '../../utilidades/usuarios';

// Criterio 2 (crítico, sección 2.1, D-29): `POST /api/alumnos/{id}/clases-recuperables` y `POST /api/clases-recuperables/{id}/anulacion` llevan `@Permiso('HABILITAR_CLASES_RECUPERABLES')`: `ADMIN` y `SECRETARIA` (045b); `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`. `GET /api/alumnos/{id}/clases-recuperables` lleva `@Permiso('AGENDAR_RECUPERACION')`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403. Orden de las respuestas: sesión → academia → cambio obligatorio → permiso → cuerpo y
// parámetros → recurso (el de la 002); sin sesión, o con la del Superadmin, 401 `NO_AUTENTICADO` (D-29). Un 401 o un 403 no escribe ni audita. `/clases-recuperables` va en `PREFIJOS_SIN_HEAD` (HEAD, 404). Criterio 4 (crítico, DT-5 de 002): un `{id}` que no es UUID, que no existe, de otra academia o de un `CLIENTE` responde el mismo 404 `NO_ENCONTRADO`, sin escribir; un actor desactivado o con la versión de token cambiada responde 401 antes que cualquier 404 o 409, sin escribir. El criterio 3 pide que un `academiaId` en el cuerpo
// responda 400 (campo de más).
// Lecturas estrictas elegidas: (1) el rol se lee de la base en cada petición; (2) el permiso va antes que el cuerpo y que el recurso (quien no tiene permiso, con un cuerpo inválido y un id que no existe, recibe 403, no 400 ni 404) y el cuerpo va antes que el recurso (quien sí tiene permiso, con un cuerpo inválido y un id que no existe, recibe 400, no 404); (3) todo corre con el reloj fijo en el miércoles 9/12/2026 a las 10:00 de Lima (M−1 es noviembre) y las sesiones firmadas para ese instante; (4) «la academia suspendida» se
// compara con `GET /api/mi-panel`: las dos responden 403 `ACADEMIA_SUSPENDIDA`; (5) la ficha (GET) no tiene cuerpo ni parámetros que validar, así que su variante inválida es la misma petición; (6) con un `{id}` que no es UUID, la respuesta de quien tiene permiso es 404 `NO_ENCONTRADO` (no 400): el id no es parte del cuerpo; (7) HEAD solo se prueba sobre `/api/clases-recuperables/{id}/anulacion`, que cuelga del prefijo `/clases-recuperables` de `PREFIJOS_SIN_HEAD`.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const ROL_DE_USUARIO: Record<Rol, RolUsuario> = {
  admin: 'ADMIN',
  secretaria: 'SECRETARIA',
  entrenador: 'ENTRENADOR',
  alumno: 'ALUMNO',
};

interface Ids {
  /** Un alumno de A con su matrícula de origen y sin habilitación. */
  alumnoId: string;
  /** Un alumno de A con una habilitación `VIGENTE` sin usos. */
  alumnoConHabilitacionId: string;
  habilitacionId: string;
}

interface CasoDeRuta {
  nombre: string;
  /** Los roles que pasan el permiso. */
  permitidos: readonly Rol[];
  ruta: (id: string) => string;
  /** El id real que va en la dirección. */
  idReal: (ids: Ids) => string;
  enviar: (ctx: AppCarnet, cookie: string | undefined, ruta: string, invalido: boolean) => Promise<RespuestaApi>;
  exito: number;
  /** Si «a otro alumno o habilitación» se refiere a un alumno (si no, a una habilitación). */
  recurso: 'alumno' | 'habilitacion';
}

const CASOS: readonly CasoDeRuta[] = [
  {
    nombre: 'GET /api/alumnos/{id}/clases-recuperables',
    permitidos: ['admin', 'secretaria'],
    ruta: rutaRecuperablesDe,
    idReal: (ids) => ids.alumnoConHabilitacionId,
    enviar: (ctx, cookie, ruta) => ctx.http.get(ruta, { cookie }),
    exito: 200,
    recurso: 'alumno',
  },
  {
    nombre: 'POST /api/alumnos/{id}/clases-recuperables',
    permitidos: ['admin', 'secretaria'],
    ruta: rutaRecuperablesDe,
    idReal: (ids) => ids.alumnoId,
    enviar: (ctx, cookie, ruta, invalido) =>
      ctx.http.post(ruta, invalido ? { cantidad: 0, fechaLimite: 'ayer', motivo: 'no' } : cuerpoHabilitacion(), {
        cookie,
      }),
    exito: 201,
    recurso: 'alumno',
  },
  {
    nombre: 'POST /api/clases-recuperables/{id}/anulacion',
    permitidos: ['admin', 'secretaria'],
    ruta: rutaAnulacionDeRecuperables,
    idReal: (ids) => ids.habilitacionId,
    enviar: (ctx, cookie, ruta, invalido) =>
      ctx.http.post(ruta, invalido ? { motivo: 'no' } : cuerpoAnulacionDeRecuperables(), { cookie }),
    exito: 200,
    recurso: 'habilitacion',
  },
];

describe('permisos y orden de las respuestas de acceso de las rutas de clases recuperables (criterios 2 y 4)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let ids: Ids;
  let cookies: ReturnType<typeof sesionesEn>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018a(ctx);
    cookies = sesionesEn(ctx, esc, AHORA_018);
    const sinHabilitacion = await sembrarAlumnoDeRecuperables(esc);
    const conHabilitacion = await sembrarAlumnoDeRecuperables(esc);
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: conHabilitacion.alumnoId,
      matriculaOrigenId: conHabilitacion.matriculaId,
    });
    ids = {
      alumnoId: sinHabilitacion.alumnoId,
      alumnoConHabilitacionId: conHabilitacion.alumnoId,
      habilitacionId: habilitacion.id,
    };
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieDe = (rol: Rol): string => cookies[rol];
  const usuarioDe = (rol: Rol): string =>
    ({ admin: esc.e.adminA, secretaria: esc.e.secretariaA, entrenador: esc.e.entrenadorA, alumno: esc.e.alumnoA })[rol]
      .id;
  const instantanea = () => instantaneaCompleta(ctx, esc);

  describe.each(CASOS)('$nombre', (caso) => {
    const rutaDelCaso = (): string => caso.ruta(caso.idReal(ids));
    const pedir = (cookie: string | undefined, ruta: string, invalido = false) =>
      caso.enviar(ctx, cookie, ruta, invalido);
    const pedirComo = (rol: Rol, ruta: string, invalido = false) => pedir(cookieDe(rol), ruta, invalido);
    const noPermitidos = (): Rol[] => ROLES.filter((rol) => !caso.permitidos.includes(rol));
    const caminos = (): string[] => [
      rutaDelCaso(),
      caso.ruta(randomUUID()),
      caso.ruta('no-es-un-uuid'),
      `${rutaDelCaso()}?academiaId=${esc.e.B.id}&usuarioId=${esc.e.adminA.id}`,
    ];

    it.each(caso.permitidos)('el rol %s pasa el permiso: responde con el estado de éxito', async (rol) => {
      const respuesta = await pedirComo(rol, rutaDelCaso());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(caso.exito);
    });

    it('los roles sin permiso reciben 403 SIN_PERMISO (con el recurso real, con uno que no existe, con ids en la consulta y con un cuerpo inválido), sin escribir ni auditar', async () => {
      const antes = await instantanea();

      for (const rol of noPermitidos()) {
        for (const camino of caminos()) {
          for (const invalido of [false, true]) {
            const respuesta = await pedirComo(rol, camino, invalido);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${camino}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'SIN_PERMISO']);
          }
        }
      }

      expect(await instantanea()).toBe(antes);
    });

    it('sin sesión, 401 NO_AUTENTICADO; el Superadmin y una cookie rota también reciben 401, y nada se escribe', async () => {
      const antes = await instantanea();
      const respuestas = [
        await pedir(undefined, rutaDelCaso()),
        await pedir(cookieDeSesion(esc.e.superadmin, AHORA_018), rutaDelCaso()),
        await pedir('aq_sesion=no-es-un-token', rutaDelCaso()),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con el cambio de contraseña pendiente (primer ingreso), 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el recurso, para todos los roles, y nada se escribe', async () => {
      for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol), { debe_cambiar_clave: true });
      const antes = await instantanea();

      for (const rol of ROLES) {
        for (const camino of caminos()) {
          const respuesta = await pedirComo(rol, camino, true);

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}`).toEqual([
            403,
            'CAMBIO_DE_CLAVE_OBLIGATORIO',
          ]);
        }
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA, igual que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });

      for (const rol of ROLES) {
        const delPanel = await ctx.http.get('/api/mi-panel', { cookie: cookieDe(rol) });
        const respuesta = await pedirComo(rol, rutaDelCaso());

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('subir la versión del token en la base deja sin valor la sesión anterior (401), y una sesión con la versión nueva vuelve a entrar', async () => {
      await actualizarUsuario(A(), usuarioDe('admin'), { version_token: 3 });

      const antigua = await pedirComo('admin', rutaDelCaso());
      const vigente = await pedir(
        cookieDeUsuario({ id: usuarioDe('admin'), academiaId: A(), rol: ROL_DE_USUARIO.admin }, AHORA_018, {}, 3),
        rutaDelCaso(),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(caso.exito);
    });

    it('un administrador desactivado recibe 401 NO_AUTENTICADO, también con un recurso que no existe o un cuerpo que no vale (antes que cualquier 400, 404 o 409), y nada se escribe', async () => {
      await actualizarUsuario(A(), usuarioDe('admin'), { estado: 'INACTIVO' });
      const antes = await instantaneaSinActor(ctx, esc, usuarioDe('admin'));

      for (const camino of caminos()) {
        for (const invalido of [false, true]) {
          const respuesta = await pedirComo('admin', camino, invalido);

          expect([respuesta.status, codigoDe(respuesta)], `${camino}`).toEqual([401, 'NO_AUTENTICADO']);
        }
      }

      expect(await instantaneaSinActor(ctx, esc, usuarioDe('admin'))).toBe(antes);
    });

    it('quien tiene permiso y pide un id que no es UUID, que no existe, que es de otra academia o (en el caso del alumno) de un CLIENTE recibe el mismo 404 NO_ENCONTRADO, y nada se escribe', async () => {
      const deBAlumno = await sembrarAlumnoDeRecuperables(esc, { academia: 'B' });
      const deBHabilitacion = await sembrarHabilitacion(esc, {
        academia: 'B',
        alumnoId: deBAlumno.alumnoId,
        matriculaOrigenId: deBAlumno.matriculaId,
      });
      const cliente = await sembrarAlumnoDeRecuperables(esc, { estado: 'CLIENTE', sinMatricula: true });
      const antes = await instantanea();

      const otros =
        caso.recurso === 'alumno'
          ? [caso.ruta(deBAlumno.alumnoId), caso.ruta(cliente.alumnoId)]
          : [caso.ruta(deBHabilitacion.id)];
      const respuestas = [
        await pedirComo('admin', caso.ruta('no-es-un-uuid')),
        await pedirComo('admin', caso.ruta(randomUUID())),
        ...(await Promise.all(otros.map((ruta) => pedirComo('admin', ruta)))),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
      }
      expect(new Set(respuestas.map((r) => r.texto)).size, 'el mismo cuerpo de error en todos los casos').toBe(1);
      expect(await instantanea()).toBe(antes);
    });

    if (caso.nombre.startsWith('POST')) {
      it('quien tiene permiso y manda un cuerpo inválido a un recurso que no existe recibe 400 SOLICITUD_INVALIDA, no 404 (el cuerpo va antes que el recurso), y nada se escribe', async () => {
        const antes = await instantanea();

        const respuesta = await pedirComo('admin', caso.ruta(randomUUID()), true);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(await instantanea()).toBe(antes);
      });
    }
  });

  describe('HEAD, campos de más y lo que no cambia', () => {
    it('HEAD sobre /api/clases-recuperables/{id}/anulacion responde 404 con la sesión del administrador (/clases-recuperables está en PREFIJOS_SIN_HEAD) y 401 sin sesión', async () => {
      const ruta = rutaAnulacionDeRecuperables(ids.habilitacionId);

      for (const [cookie, esperado] of [
        [cookies.admin, 404],
        [undefined, 401],
      ] as const) {
        const respuesta = await ctx.http.enviar('HEAD', ruta, { cookie });

        expect(respuesta.status, `HEAD ${ruta}`).toBe(esperado);
      }
    });

    it('un cuerpo con la academia o el actor (academiaId, usuarioId, autorizadoPor) se rechaza con 400 SOLICITUD_INVALIDA (campo de más) y no escribe ni audita', async () => {
      const antes = await instantanea();
      const cuerpos: Objeto[] = [
        cuerpoHabilitacion({ academiaId: esc.e.B.id }),
        cuerpoHabilitacion({ usuarioId: esc.e.adminA.id }),
        cuerpoHabilitacion({ autorizadoPor: esc.e.secretariaA.id }),
        cuerpoHabilitacion({ alumnoId: ids.alumnoConHabilitacionId }),
      ];

      for (const cuerpo of cuerpos) {
        const respuesta = await habilitarApi(ctx, cookies.admin, ids.alumnoId, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      const anulacion = await anularHabilitacionApi(
        ctx,
        cookies.admin,
        ids.habilitacionId,
        cuerpoAnulacionDeRecuperables({ academiaId: esc.e.B.id }),
      );
      expect([anulacion.status, codigoDe(anulacion)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toBe(antes);
    });

    it('un 401, un 403 y un 400 no auditan ni escriben habilitaciones', async () => {
      const antesFilas = (await leerHabilitaciones(esc.e.A.id)).length;
      const antesAuditoria = await contarAuditoriaDeRecuperables(esc.e.A.id);

      await habilitarApi(ctx, undefined, ids.alumnoId);
      await habilitarApi(ctx, cookies.entrenador, ids.alumnoId);
      await habilitarApi(ctx, cookies.admin, ids.alumnoId, cuerpoHabilitacion({ cantidad: 0 }));
      await anularHabilitacionApi(ctx, cookies.alumno, ids.habilitacionId);
      await fichaDeRecuperablesApi(ctx, cookies.entrenador, ids.alumnoConHabilitacionId);

      expect((await leerHabilitaciones(esc.e.A.id)).length).toBe(antesFilas);
      expect(await contarAuditoriaDeRecuperables(esc.e.A.id)).toBe(antesAuditoria);
    });
  });
});
