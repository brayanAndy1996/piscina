// spec: 018-clases-recuperables (pruebas protegidas)
// A4 aprobado por Bryan el 06/12/2026 (solo montaje: lo que se esperaba no cambia).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaCompleta, instantaneaSinActor, sesionesEn } from '../../utilidades/escenario-clases-particulares';
import {
  AHORA_AGENDA,
  agendarApi,
  cancelarAgendadaApi,
  codigoDe,
  cuerpoAgendar,
  cuerpoCancelacionDeAgendada,
  LUNES_14_DIC,
  prepararEscenarioDe018b,
  RUTA_MIS_RECUPERACIONES,
  RUTA_RECUPERACIONES_DEL_ENTRENADOR,
  rutaAgendar,
  rutaCancelacionDeAgendada,
  rutaDetalleDeHabilitacion,
  rutaOfertaDeRecuperacion,
  sembrarAgendada,
  crearAlumnoDeAgenda,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { cookieDelAlumnoEn } from '../../utilidades/panel-alumno-lima';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia, type RolUsuario } from '../../utilidades/usuarios';

// Criterio 2 (extensión de la 018b, crítico, sección 2.1, D-29) y criterio 4 (crítico, DT-5 de 002): las rutas de la agenda (`GET /api/clases-recuperables/{id}/oferta`, `GET /api/clases-recuperables/{id}`, `POST /api/clases-recuperables/{id}/recuperaciones` y `POST /api/recuperaciones-agendadas/{id}/cancelacion`) llevan `@Permiso('AGENDAR_RECUPERACION')`: administrador y secretaria; entrenador y alumno, 403 `SIN_PERMISO`.
// `GET /api/mi-panel/recuperaciones-agendadas` es solo del alumno (`VER_CARNET`, alcance `PROPIO`: administrador, secretaria y entrenador, 403) y `GET /api/mi-horario/recuperaciones` solo del entrenador (`VER_FICHA_ALUMNO`, alcance `SUS_ALUMNOS`: administrador, secretaria y alumno, 403). Orden de las respuestas: sesión → academia → cambio obligatorio → permiso → cuerpo y parámetros → recurso; sin sesión, o con la del Superadmin, 401 `NO_AUTENTICADO`. Un 401 o un 403 no escribe ni audita. `/recuperaciones-agendadas` va en `PREFIJOS_SIN_HEAD` (HEAD, 404).
// Un `{id}` que no es UUID, que no existe o de otra academia responde el mismo 404 `NO_ENCONTRADO`, sin escribir; un actor desactivado o con la versión de token cambiada responde 401 antes que cualquier 404 o 409.
// Lecturas estrictas elegidas: (1) el rol se lee de la base en cada petición; (2) el permiso va antes que el cuerpo y que el recurso (quien no tiene permiso, con un cuerpo inválido y un id que no existe, recibe 403) y el cuerpo va antes que el recurso (quien sí tiene permiso, con un cuerpo inválido y un id que no existe, recibe 400); (3) todo corre con el reloj fijo en el miércoles 9/12/2026 a las 10:00 de Lima y las sesiones firmadas para ese instante;
// (4) «la academia suspendida» se compara con `GET /api/mi-panel`; (5) con un `{id}` que no es UUID, la respuesta de quien tiene permiso es 404 `NO_ENCONTRADO` (no 400); (6) HEAD solo se prueba sobre `/api/recuperaciones-agendadas/{id}/cancelacion`; (7) en las rutas de los paneles no hay id: solo aplican el permiso, la sesión y el estado de la cuenta.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const ROL_DE_USUARIO: Record<Rol, RolUsuario> = {
  admin: 'ADMIN',
  secretaria: 'SECRETARIA',
  entrenador: 'ENTRENADOR',
  alumno: 'ALUMNO',
};

interface Ids {
  habilitacionId: string;
  agendadaId: string;
  claseId: string;
}

interface CasoDeRuta {
  nombre: string;
  permitidos: readonly Rol[];
  ruta: (id: string) => string;
  idReal: (ids: Ids) => string;
  enviar: (
    ctx: AppCarnet,
    cookie: string | undefined,
    ruta: string,
    invalido: boolean,
    ids: Ids,
  ) => Promise<RespuestaApi>;
  exito: number;
  /** El tipo de recurso del `{id}` (`ninguno`: la ruta no lleva id). */
  recurso: 'habilitacion' | 'agendada' | 'ninguno';
}

const CASOS: readonly CasoDeRuta[] = [
  {
    nombre: 'GET /api/clases-recuperables/{id}/oferta',
    permitidos: ['admin', 'secretaria'],
    ruta: (id) => rutaOfertaDeRecuperacion(id, LUNES_14_DIC),
    idReal: (ids) => ids.habilitacionId,
    enviar: (ctx, cookie, ruta, invalido) =>
      ctx.http.get(invalido ? ruta.replace(LUNES_14_DIC, 'ayer') : ruta, { cookie }),
    exito: 200,
    recurso: 'habilitacion',
  },
  {
    nombre: 'GET /api/clases-recuperables/{id}',
    permitidos: ['admin', 'secretaria'],
    ruta: rutaDetalleDeHabilitacion,
    idReal: (ids) => ids.habilitacionId,
    enviar: (ctx, cookie, ruta) => ctx.http.get(ruta, { cookie }),
    exito: 200,
    recurso: 'habilitacion',
  },
  {
    nombre: 'POST /api/clases-recuperables/{id}/recuperaciones',
    permitidos: ['admin', 'secretaria'],
    ruta: rutaAgendar,
    idReal: (ids) => ids.habilitacionId,
    enviar: (ctx, cookie, ruta, invalido, ids) =>
      ctx.http.post(ruta, invalido ? { claseId: 'no', fecha: 'ayer' } : cuerpoAgendar(ids.claseId, '2026-12-21'), {
        cookie,
      }),
    exito: 201,
    recurso: 'habilitacion',
  },
  {
    nombre: 'POST /api/recuperaciones-agendadas/{id}/cancelacion',
    permitidos: ['admin', 'secretaria'],
    ruta: rutaCancelacionDeAgendada,
    idReal: (ids) => ids.agendadaId,
    enviar: (ctx, cookie, ruta, invalido) =>
      ctx.http.post(ruta, invalido ? { motivo: 'no' } : cuerpoCancelacionDeAgendada(), { cookie }),
    exito: 200,
    recurso: 'agendada',
  },
  {
    nombre: 'GET /api/mi-panel/recuperaciones-agendadas',
    permitidos: ['alumno'],
    ruta: () => RUTA_MIS_RECUPERACIONES,
    idReal: () => '',
    enviar: (ctx, cookie, ruta) => ctx.http.get(ruta, { cookie }),
    exito: 200,
    recurso: 'ninguno',
  },
  {
    nombre: 'GET /api/mi-horario/recuperaciones',
    permitidos: ['entrenador'],
    ruta: () => RUTA_RECUPERACIONES_DEL_ENTRENADOR,
    idReal: () => '',
    enviar: (ctx, cookie, ruta) => ctx.http.get(ruta, { cookie }),
    exito: 200,
    recurso: 'ninguno',
  },
];

describe('permisos y orden de las respuestas de acceso de las rutas de la agenda de recuperación (criterios 2 y 4)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let ids: Ids;
  let cookies: ReturnType<typeof sesionesEn>;
  let usuarioDelAlumno: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    // `esc.e.alumnoA` es una cuenta ALUMNO sin fila en `alumnos`: por la convención de la 011 el panel del alumno le responde 404. El rol `alumno` es un alumno de verdad.
    const delAlumno = await crearAlumnoDeAgenda(ctx, esc, { habilitacion: false });
    usuarioDelAlumno = delAlumno.usuarioId;
    cookies = { ...sesionesEn(ctx, esc, AHORA_AGENDA), alumno: cookieDelAlumnoEn(delAlumno, AHORA_AGENDA) };
    const alumno = await sembrarAlumnoDeRecuperables(esc);
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: alumno.alumnoId,
      matriculaOrigenId: alumno.matriculaId,
      fechaLimite: '2026-12-31',
    });
    const agendada = await sembrarAgendada(esc, {
      habilitacionId: habilitacion.id,
      alumnoId: alumno.alumnoId,
      claseId: esc.lunes19.id,
      fecha: LUNES_14_DIC,
    });
    ids = { habilitacionId: habilitacion.id, agendadaId: agendada.id, claseId: esc.lunes19.id };
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieDe = (rol: Rol): string => cookies[rol];
  const usuarioDe = (rol: Rol): string =>
    ({
      admin: esc.e.adminA.id,
      secretaria: esc.e.secretariaA.id,
      entrenador: esc.e.entrenadorA.id,
      alumno: usuarioDelAlumno,
    })[rol];
  const instantanea = () => instantaneaCompleta(ctx, esc);

  describe.each(CASOS)('$nombre', (caso) => {
    const rutaDelCaso = (): string => caso.ruta(caso.idReal(ids));
    const pedir = (cookie: string | undefined, ruta: string, invalido = false) =>
      caso.enviar(ctx, cookie, ruta, invalido, ids);
    const pedirComo = (rol: Rol, ruta: string, invalido = false) => pedir(cookieDe(rol), ruta, invalido);
    const noPermitidos = (): Rol[] => ROLES.filter((rol) => !caso.permitidos.includes(rol));
    const caminos = (): string[] =>
      caso.recurso === 'ninguno'
        ? [rutaDelCaso(), `${rutaDelCaso()}?academiaId=${esc.e.B.id}&alumnoId=${randomUUID()}`]
        : [
            rutaDelCaso(),
            caso.ruta(randomUUID()),
            caso.ruta('no-es-un-uuid'),
            `${rutaDelCaso()}${rutaDelCaso().includes('?') ? '&' : '?'}academiaId=${esc.e.B.id}`,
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
        await pedir(cookieDeSesion(esc.e.superadmin, AHORA_AGENDA), rutaDelCaso()),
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
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { version_token: 3 });

      const antigua = await pedirComo(rol, rutaDelCaso());
      const vigente = await pedir(
        cookieDeUsuario({ id: usuarioDe(rol), academiaId: A(), rol: ROL_DE_USUARIO[rol] }, AHORA_AGENDA, {}, 3),
        rutaDelCaso(),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(caso.exito);
    });

    it('un usuario desactivado recibe 401 NO_AUTENTICADO, también con un recurso que no existe o un cuerpo que no vale (antes que cualquier 400, 404 o 409), y nada se escribe', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { estado: 'INACTIVO' });
      const antes = await instantaneaSinActor(ctx, esc, usuarioDe(rol));

      for (const camino of caminos()) {
        for (const invalido of [false, true]) {
          const respuesta = await pedirComo(rol, camino, invalido);

          expect([respuesta.status, codigoDe(respuesta)], `${camino}`).toEqual([401, 'NO_AUTENTICADO']);
        }
      }

      expect(await instantaneaSinActor(ctx, esc, usuarioDe(rol))).toBe(antes);
    });

    if (caso.recurso !== 'ninguno') {
      it('quien tiene permiso y pide un id que no es UUID, que no existe o que es de otra academia recibe el mismo 404 NO_ENCONTRADO, y nada se escribe', async () => {
        const deB = await sembrarAlumnoDeRecuperables(esc, { academia: 'B' });
        const habilitacionDeB = await sembrarHabilitacion(esc, {
          academia: 'B',
          alumnoId: deB.alumnoId,
          matriculaOrigenId: deB.matriculaId,
          fechaLimite: '2026-12-31',
        });
        const agendadaDeB = await sembrarAgendada(esc, {
          academia: 'B',
          habilitacionId: habilitacionDeB.id,
          alumnoId: deB.alumnoId,
          claseId: esc.lunes19B.id,
          fecha: LUNES_14_DIC,
        });
        const antes = await instantanea();

        const ajeno = caso.recurso === 'agendada' ? agendadaDeB.id : habilitacionDeB.id;
        const respuestas = [
          await pedirComo('admin', caso.ruta('no-es-un-uuid')),
          await pedirComo('admin', caso.ruta(randomUUID())),
          await pedirComo('admin', caso.ruta(ajeno)),
        ];

        for (const respuesta of respuestas) {
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
        expect(new Set(respuestas.map((r) => r.texto)).size, 'el mismo cuerpo de error en todos los casos').toBe(1);
        expect(await instantanea()).toBe(antes);
      });
    }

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

  describe('HEAD, el rol que se lee de la base y lo que no cambia', () => {
    it('HEAD sobre /api/recuperaciones-agendadas/{id}/cancelacion responde 404 con la sesión del administrador (/recuperaciones-agendadas está en PREFIJOS_SIN_HEAD) y 401 sin sesión', async () => {
      const ruta = rutaCancelacionDeAgendada(ids.agendadaId);

      for (const [cookie, esperado] of [
        [cookies.admin, 404],
        [undefined, 401],
      ] as const) {
        const respuesta = await ctx.http.enviar('HEAD', ruta, { cookie });

        expect(respuesta.status, `HEAD ${ruta}`).toBe(esperado);
      }
    });

    it('el rol se lee de la base en cada petición: una secretaria que pasa a ENTRENADOR pierde el permiso de agendar al instante', async () => {
      const antes = await agendarApi(
        ctx,
        cookies.secretaria,
        ids.habilitacionId,
        cuerpoAgendar(ids.claseId, '2026-12-21'),
      );
      await actualizarUsuario(A(), esc.e.secretariaA.id, { rol: 'ENTRENADOR' });

      const despues = await cancelarAgendadaApi(ctx, cookies.secretaria, ids.agendadaId);

      expect(antes.status, antes.texto).toBe(201);
      expect([despues.status, codigoDe(despues)]).toEqual([403, 'SIN_PERMISO']);
    });

    it('un cuerpo con la academia o el actor se rechaza con 400 SOLICITUD_INVALIDA (campo de más) y no escribe ni audita', async () => {
      const antes = await instantanea();
      const cuerpos = [
        cuerpoAgendar(ids.claseId, '2026-12-21', { academiaId: esc.e.B.id }),
        cuerpoAgendar(ids.claseId, '2026-12-21', { agendadaPor: esc.e.secretariaA.id }),
        cuerpoAgendar(ids.claseId, '2026-12-21', { alumnoId: randomUUID() }),
      ];

      for (const cuerpo of cuerpos) {
        const respuesta = await agendarApi(ctx, cookies.secretaria, ids.habilitacionId, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([400, 'SOLICITUD_INVALIDA']);
      }
      const cancelacion = await cancelarAgendadaApi(ctx, cookies.secretaria, ids.agendadaId, {
        motivo: 'Motivo válido',
        academiaId: esc.e.B.id,
      });
      expect([cancelacion.status, codigoDe(cancelacion)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await instantanea()).toBe(antes);
    });
  });
});
