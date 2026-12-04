// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_017,
  type CierreSembrado,
  codigoDe,
  cuerpoAnulacion,
  cuerpoCierre,
  type Escenario017,
  LUNES_30,
  prepararEscenarioDe017,
  RUTA_CIERRES,
  rutaAnulacionDeCierre,
  rutaCierre,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaCompleta, instantaneaSinActor } from '../../utilidades/escenario-clases-particulares';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia, type RolUsuario } from '../../utilidades/usuarios';

// Criterio 4 (crítico, sección 2.1, D-29): `GET /api/cierres`, `POST /api/cierres`, `GET /api/cierres/{id}` y `POST /api/cierres/{id}/anulacion` llevan `@Permiso('REGISTRAR_DIAS_CIERRE')`, solo `ADMIN`; `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`. Orden de las respuestas: sesión → academia → cambio
// obligatorio → permiso → cuerpo y parámetros → recurso (el de la 002); sin sesión, o con la del Superadmin, 401 `NO_AUTENTICADO`. Un 401 o un 403 no escribe ni audita. `/cierres` va en `PREFIJOS_SIN_HEAD` (HEAD, 404). Criterio 6 (crítico, DT-5 de 002): un `{id}` que no es UUID, que no existe o de otra academia
// responde el mismo 404 `NO_ENCONTRADO`, sin escribir; un actor desactivado o con la versión de token cambiada responde 401 antes que cualquier 404 o 409, sin escribir.
// Lecturas estrictas elegidas: (1) el rol se lee de la base en cada petición; (2) el permiso va antes que el cuerpo y que el recurso (quien no tiene permiso, con un cuerpo inválido y un id que no existe, recibe 403, no 400 ni 404) y el cuerpo va antes que el recurso (quien sí tiene permiso, con un cuerpo
// inválido y un id que no existe, recibe 400, no 404); (3) el éxito de cada ruta se prueba con un cierre `VIGENTE` futuro; (4) «la academia suspendida» se compara con `GET /api/mi-panel`: las dos responden 403 `ACADEMIA_SUSPENDIDA`; (5) un `GET` no lleva cuerpo: su variante inválida manda un parámetro mal
// escrito (`desde` que no es una fecha); `GET /api/cierres/{id}` no tiene cuerpo ni parámetros que validar, así que su caso inválido es el mismo; (6) con un `{id}` que no es UUID, la respuesta de quien tiene permiso es 404 `NO_ENCONTRADO` (no 400): el id no es parte del cuerpo.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const ROL_DE_USUARIO: Record<Rol, RolUsuario> = {
  admin: 'ADMIN',
  secretaria: 'SECRETARIA',
  entrenador: 'ENTRENADOR',
  alumno: 'ALUMNO',
};

interface CasoDeRuta {
  nombre: string;
  /** Si la dirección lleva el id de un cierre. */
  conId: boolean;
  ruta: (id: string) => string;
  enviar: (ctx: AppCarnet, cookie: string | undefined, ruta: string, invalido: boolean) => Promise<RespuestaApi>;
  exito: number;
}

const CASOS: readonly CasoDeRuta[] = [
  {
    nombre: 'GET /api/cierres',
    conId: false,
    ruta: () => RUTA_CIERRES,
    enviar: (ctx, cookie, ruta, invalido) =>
      ctx.http.get(invalido ? `${ruta}?desde=no-es-una-fecha` : ruta, { cookie }),
    exito: 200,
  },
  {
    nombre: 'POST /api/cierres',
    conId: false,
    ruta: () => RUTA_CIERRES,
    enviar: (ctx, cookie, ruta, invalido) =>
      ctx.http.post(ruta, invalido ? { fecha: 'ayer', motivo: 'no' } : cuerpoCierre(), { cookie }),
    exito: 201,
  },
  {
    nombre: 'GET /api/cierres/{id}',
    conId: true,
    ruta: rutaCierre,
    enviar: (ctx, cookie, ruta) => ctx.http.get(ruta, { cookie }),
    exito: 200,
  },
  {
    nombre: 'POST /api/cierres/{id}/anulacion',
    conId: true,
    ruta: rutaAnulacionDeCierre,
    enviar: (ctx, cookie, ruta, invalido) =>
      ctx.http.post(ruta, invalido ? { motivo: 'no' } : cuerpoAnulacion(), { cookie }),
    exito: 200,
  },
];

describe('permisos y orden de las respuestas de acceso de las rutas de los cierres (criterios 4 y 6)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let cierre: CierreSembrado;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017(ctx);
    cierre = await sembrarCierre(esc, { fecha: LUNES_30, horaInicio: '18:00', horaFin: '19:00' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieDe = (rol: Rol): string => esc.cookies[rol];
  const usuarioDe = (rol: Rol): string =>
    ({ admin: esc.e.adminA, secretaria: esc.e.secretariaA, entrenador: esc.e.entrenadorA, alumno: esc.e.alumnoA })[rol]
      .id;
  const instantanea = () => instantaneaCompleta(ctx, esc);

  describe.each(CASOS)('$nombre', (caso) => {
    const rutaDelCaso = (): string => caso.ruta(caso.conId ? cierre.id : '');
    const pedir = (cookie: string | undefined, ruta: string, invalido = false) =>
      caso.enviar(ctx, cookie, ruta, invalido);
    const pedirComo = (rol: Rol, ruta: string, invalido = false) => pedir(cookieDe(rol), ruta, invalido);
    const caminos = (): string[] =>
      caso.conId
        ? [
            caso.ruta(cierre.id),
            caso.ruta(randomUUID()),
            caso.ruta('no-es-un-uuid'),
            `${caso.ruta(cierre.id)}?academiaId=${esc.e.B.id}&usuarioId=${esc.e.adminA.id}`,
          ]
        : [caso.ruta(''), `${caso.ruta('')}?academiaId=${esc.e.B.id}&usuarioId=${esc.e.adminA.id}`];

    it('el administrador pasa el permiso: responde con el estado de éxito', async () => {
      const respuesta = await pedirComo('admin', rutaDelCaso());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(caso.exito);
    });

    it('la secretaria, el entrenador y el alumno reciben 403 SIN_PERMISO (con el recurso real, con uno que no existe, con ids en la consulta y con un cuerpo inválido), sin escribir ni auditar', async () => {
      const antes = await instantanea();

      for (const rol of ['secretaria', 'entrenador', 'alumno'] as const) {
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
        await pedir(undefined, caminos()[0] as string),
        await pedir(cookieDeSesion(esc.e.superadmin, AHORA_017), caminos()[0] as string),
        await pedir('aq_sesion=no-es-un-token', caminos()[0] as string),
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
        cookieDeUsuario({ id: usuarioDe('admin'), academiaId: A(), rol: ROL_DE_USUARIO.admin }, AHORA_017, {}, 3),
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

    if (caso.conId) {
      it('quien tiene permiso y pide un id que no es UUID, que no existe o que es de otra academia recibe el mismo 404 NO_ENCONTRADO, y nada se escribe', async () => {
        const deB = await sembrarCierre(esc, { academia: 'B', fecha: LUNES_30 });
        const antes = await instantanea();

        const respuestas = [
          await pedirComo('admin', caso.ruta('no-es-un-uuid')),
          await pedirComo('admin', caso.ruta(randomUUID())),
          await pedirComo('admin', caso.ruta(deB.id)),
        ];

        for (const respuesta of respuestas) {
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
        expect(new Set(respuestas.map((r) => r.texto)).size, 'el mismo cuerpo de error en los tres casos').toBe(1);
        expect(await instantanea()).toBe(antes);
      });
    }

    if (caso.nombre === 'POST /api/cierres/{id}/anulacion') {
      it('quien tiene permiso y manda un cuerpo inválido a un cierre que no existe recibe 400 SOLICITUD_INVALIDA, no 404 (el cuerpo va antes que el recurso), y nada se escribe', async () => {
        const antes = await instantanea();

        const respuesta = await pedirComo('admin', caso.ruta(randomUUID()), true);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(await instantanea()).toBe(antes);
      });
    }

    if (caso.nombre === 'GET /api/cierres' || caso.nombre === 'POST /api/cierres') {
      it('quien tiene permiso y manda un cuerpo o un parámetro inválido recibe 400 SOLICITUD_INVALIDA, y nada se escribe', async () => {
        const antes = await instantanea();

        const respuesta = await pedirComo('admin', rutaDelCaso(), true);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(await instantanea()).toBe(antes);
      });
    }
  });

  describe('HEAD y lo que no cambia', () => {
    it('HEAD sobre /api/cierres y lo que cuelga de él responde 404 con la sesión del administrador (/cierres está en PREFIJOS_SIN_HEAD) y 401 sin sesión', async () => {
      const rutas = [RUTA_CIERRES, rutaCierre(cierre.id), rutaAnulacionDeCierre(cierre.id)];

      for (const [cookie, esperado] of [
        [esc.cookies.admin, 404],
        [undefined, 401],
      ] as const) {
        for (const ruta of rutas) {
          const respuesta = await ctx.http.enviar('HEAD', ruta, { cookie });

          expect(respuesta.status, `HEAD ${ruta}`).toBe(esperado);
        }
      }
    });

    it('un cuerpo con la academia o el actor (academiaId, usuarioId) se rechaza con 400 SOLICITUD_INVALIDA (campo de más) y no escribe', async () => {
      const antes = await instantanea();
      const cuerpos: Objeto[] = [
        cuerpoCierre({ academiaId: esc.e.B.id }),
        cuerpoCierre({ usuarioId: esc.e.adminA.id }),
        cuerpoCierre({ registradoPor: esc.e.secretariaA.id }),
      ];

      for (const cuerpo of cuerpos) {
        const respuesta = await ctx.http.post(RUTA_CIERRES, cuerpo, { cookie: esc.cookies.admin });

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      expect(await instantanea()).toBe(antes);
    });
  });
});
