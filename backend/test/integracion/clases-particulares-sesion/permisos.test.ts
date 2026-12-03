// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  codigoDe,
  instantaneaCompleta,
  instantaneaSinActor,
  leerClasePorId,
  sembrarClase,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import {
  ACCION_ASISTENCIA_PARTICULAR,
  cuerpoAsistenciaParticular,
  DIA_DE_LA_SESION,
  type Escenario016b,
  HORA_DE_LA_SESION,
  leerAsistenciasDeClases,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
  rutaAsistenciaDeClase,
} from '../../utilidades/escenario-sesion-particular';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 30, parte de permisos y aislamiento (crítico, sección 2.1, RN-13, D-29, RN-18 a RN-22): `POST /api/clases-particulares/{id}/asistencia` lleva `@Permiso('REGISTRAR_ASISTENCIA')` (`ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`), con el orden sesión → academia → cambio obligatorio → permiso → cuerpo → recurso → clave → estado → ventana. Sin sesión, o con solo la del
// Superadmin, 401 `NO_AUTENTICADO`; con el cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo mismo que `GET /api/mi-panel`. Un rechazo no escribe, no audita y no guarda archivos. La academia y el actor salen de la sesión y el rol se lee de la base en cada petición. Una clase de otra academia responde 404 como una que no existe.
// Lecturas estrictas elegidas: (1) el rol se lee de la base: un administrador al que se le cambió el rol a `ENTRENADOR` recibe 403 con su cookie anterior; (2) el permiso va antes que el cuerpo y que el recurso (quien no tiene permiso, con un cuerpo inválido y un id que no existe, recibe 403) y el cuerpo va antes que el recurso (quien sí tiene permiso, con un cuerpo inválido y un id que no existe, recibe 400); (3) el cuerpo es estricto: `alumnoId`, `academiaId`,
// `registradoPor`, `estadoLlegada` o `tipo` de más son 400 `SOLICITUD_INVALIDA` y no se leen; (4) `?academiaId=` y `?usuarioId=` en la dirección se ignoran; (5) la clase de la academia B pedida con la sesión de A (o al revés) responde 404 `NO_ENCONTRADO`, el mismo estado y código que un id que no existe, sin tocar ninguna fila de la otra academia; (6) «un 401 o un 403 no escribe» se comprueba con la instantánea de todas las tablas de A y B
// y de los archivos (sin la fila del usuario que la propia prueba cambia).

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const PERMITIDOS: readonly Rol[] = ['admin', 'secretaria'];

describe('permisos, orden de las respuestas y aislamiento del registro de la sesión (criterio 30)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const B = () => esc.e.B.id;
  const AHORA = enLima(DIA_DE_LA_SESION, '19:05:00.000');
  const pagada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase(esc, { estado: 'PAGADA', fecha: DIA_DE_LA_SESION, horaInicio: HORA_DE_LA_SESION, ...sobre });
  const cookieDe = (rol: Rol): string => sesionesEn(ctx, esc, AHORA)[rol];
  const usuarioDe = (rol: Rol) =>
    ({ admin: esc.e.adminA, secretaria: esc.e.secretariaA, entrenador: esc.e.entrenadorA, alumno: esc.e.alumnoA })[rol];
  const instantanea = () => instantaneaCompleta(ctx, esc);
  const sinAuditoria = async () => expect(await leerAuditoriaDeAcademia(A(), ACCION_ASISTENCIA_PARTICULAR)).toEqual([]);

  describe('permiso', () => {
    it.each(PERMITIDOS)('el rol %s pasa el permiso: 201 y la asistencia queda a su nombre', async (rol) => {
      const clase = await pagada();

      const respuesta = await registrarAsistenciaApi(ctx, cookieDe(rol), clase.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      const [fila, ...otras] = await leerAsistenciasDeClases(A());
      expect(otras).toEqual([]);
      expect(fila?.registrado_por).toBe(usuarioDe(rol).id);
    });

    it('el entrenador (incluso el de la clase) y un alumno reciben 403 SIN_PERMISO con el recurso real, con uno que no existe, con ids en la dirección y con un cuerpo inválido; no se escribe, no se audita', async () => {
      const clase = await pagada();
      const antes = await instantanea();

      for (const rol of ['entrenador', 'alumno'] as const) {
        for (const ruta of [
          rutaAsistenciaDeClase(clase.id),
          rutaAsistenciaDeClase(randomUUID()),
          rutaAsistenciaDeClase('no-es-un-uuid'),
          `${rutaAsistenciaDeClase(clase.id)}?academiaId=${B()}&usuarioId=${esc.e.adminA.id}`,
        ]) {
          for (const cuerpo of [cuerpoAsistenciaParticular(), { claveIdempotencia: 'no-es-un-uuid', extra: 1 }]) {
            const respuesta = await ctx.http.post(ruta, cuerpo, { cookie: cookieDe(rol) });

            expect([respuesta.status, codigoDe(respuesta)], `${rol} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual(
              [403, 'SIN_PERMISO'],
            );
          }
        }
      }

      expect(await instantanea()).toBe(antes);
      await sinAuditoria();
    });

    it('el rol se lee de la base en cada petición: un administrador pasado a entrenador recibe 403 con su cookie anterior', async () => {
      const clase = await pagada();
      await actualizarUsuario(A(), esc.e.adminA.id, { rol: 'ENTRENADOR' });
      const antes = await instantanea();

      const respuesta = await registrarAsistenciaApi(ctx, cookieDe('admin'), clase.id);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
      expect(await instantanea()).toBe(antes);
    });
  });

  describe('orden de las respuestas de acceso', () => {
    it('sin sesión, 401 NO_AUTENTICADO (también con un cuerpo inválido y un id que no existe); el Superadmin y una cookie rota también reciben 401; nada se escribe', async () => {
      const clase = await pagada();
      const antes = await instantanea();
      const casos: Array<[string | undefined, string, unknown]> = [
        [undefined, clase.id, cuerpoAsistenciaParticular()],
        [undefined, randomUUID(), { claveIdempotencia: 'no' }],
        [cookieDeSesion(esc.e.superadmin, AHORA), clase.id, cuerpoAsistenciaParticular()],
        ['aq_sesion=no-es-un-token', clase.id, cuerpoAsistenciaParticular()],
      ];

      for (const [cookie, id, cuerpo] of casos) {
        const respuesta = await ctx.http.post(rutaAsistenciaDeClase(id), cuerpo, { cookie });

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el recurso, para todos los roles; nada se escribe', async () => {
      const clase = await pagada();
      for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol).id, { debe_cambiar_clave: true });
      const antes = await instantanea();

      for (const rol of ROLES) {
        for (const [id, cuerpo] of [
          [clase.id, cuerpoAsistenciaParticular()],
          [randomUUID(), { claveIdempotencia: 'no' }],
        ] as const) {
          const respuesta = await ctx.http.post(rutaAsistenciaDeClase(id), cuerpo, { cookie: cookieDe(rol) });

          expect([respuesta.status, codigoDe(respuesta)], rol).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
        }
      }
      expect(await instantanea()).toBe(antes);
    });

    it('con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA, igual que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
      const clase = await pagada();
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });

      for (const rol of ROLES) {
        const delPanel = await ctx.http.get('/api/mi-panel', { cookie: cookieDe(rol) });
        const respuesta = await registrarAsistenciaApi(ctx, cookieDe(rol), clase.id);

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('subir la versión del token deja sin valor la sesión anterior (401) y una sesión con la versión nueva entra', async () => {
      const clase = await pagada();
      await actualizarUsuario(A(), esc.e.secretariaA.id, { version_token: 3 });

      const antigua = await registrarAsistenciaApi(ctx, cookieDe('secretaria'), clase.id);
      const vigente = await registrarAsistenciaApi(
        ctx,
        cookieDeUsuario({ id: esc.e.secretariaA.id, academiaId: A(), rol: 'SECRETARIA' }, AHORA, {}, 3),
        clase.id,
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(201);
    });

    it('un usuario desactivado recibe 401 NO_AUTENTICADO y nada se escribe', async () => {
      const clase = await pagada();
      await actualizarUsuario(A(), esc.e.secretariaA.id, { estado: 'INACTIVO' });
      const antes = await instantaneaSinActor(ctx, esc, esc.e.secretariaA.id);

      const respuesta = await registrarAsistenciaApi(ctx, cookieDe('secretaria'), clase.id);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
      expect(await instantaneaSinActor(ctx, esc, esc.e.secretariaA.id)).toBe(antes);
    });

    it('quien tiene permiso y manda un cuerpo inválido a un recurso que no existe recibe 400 SOLICITUD_INVALIDA, no 404; con un cuerpo válido, 404 NO_ENCONTRADO; nada se escribe', async () => {
      await pagada();
      const antes = await instantanea();

      const invalido = await registrarAsistenciaApi(ctx, cookieDe('secretaria'), randomUUID(), {
        claveIdempotencia: 'no-es-un-uuid',
      });
      const inexistente = await registrarAsistenciaApi(ctx, cookieDe('secretaria'), randomUUID());

      expect([invalido.status, codigoDe(invalido)], invalido.texto.slice(0, 300)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect([inexistente.status, codigoDe(inexistente)], inexistente.texto.slice(0, 300)).toEqual([
        404,
        'NO_ENCONTRADO',
      ]);
      expect(await instantanea()).toBe(antes);
    });
  });

  describe('cuerpo y dirección: la academia y el actor salen de la sesión', () => {
    it.each([
      ['alumnoId', () => randomUUID()],
      ['academiaId', () => randomUUID()],
      ['registradoPor', () => randomUUID()],
      ['estadoLlegada', () => 'PUNTUAL'],
      ['tipo', () => 'NORMAL'],
      ['claseParticularId', () => randomUUID()],
    ])('un campo %s de más en el cuerpo es 400 SOLICITUD_INVALIDA y no se escribe nada', async (campo, valor) => {
      const clase = await pagada();
      const antes = await instantanea();

      const respuesta = await registrarAsistenciaApi(
        ctx,
        cookieDe('secretaria'),
        clase.id,
        cuerpoAsistenciaParticular({ [campo]: valor() }),
      );

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(await instantanea()).toBe(antes);
    });

    it('?academiaId= y ?usuarioId= en la dirección se ignoran: la asistencia es de la academia de la sesión y de quien la registró', async () => {
      const clase = await pagada();

      const respuesta = await ctx.http.post(
        `${rutaAsistenciaDeClase(clase.id)}?academiaId=${B()}&usuarioId=${esc.e.adminA.id}`,
        cuerpoAsistenciaParticular(),
        { cookie: cookieDe('secretaria') },
      );

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await leerAsistenciasDeClases(B())).toEqual([]);
      const [fila] = await leerAsistenciasDeClases(A());
      expect(fila?.registrado_por).toBe(esc.e.secretariaA.id);
      expect(fila?.clase_particular_id).toBe(clase.id);
    });
  });

  describe('aislamiento entre academias', () => {
    it.each([
      ['la clase de B con la sesión de la secretaria de A', 'B', 'secretaria'],
      ['la clase de B con la sesión del administrador de A', 'B', 'admin'],
      ['la clase de A con la sesión de la secretaria de B', 'A', 'secretariaB'],
      ['la clase de A con la sesión del administrador de B', 'A', 'adminB'],
    ] as const)(
      '%s responde 404 NO_ENCONTRADO, como un id que no existe, y no toca nada',
      async (_nombre, deQuien, cookie) => {
        const clase = await pagada({
          academia: deQuien,
          entrenadorId: deQuien === 'A' ? esc.e.entrenadorA.id : esc.entrenadorB.id,
        });
        const antes = await instantanea();
        const control = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, AHORA)[cookie], randomUUID());

        const respuesta = await registrarAsistenciaApi(ctx, sesionesEn(ctx, esc, AHORA)[cookie], clase.id);

        expect([control.status, codigoDe(control)], 'control').toEqual([404, 'NO_ENCONTRADO']);
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([404, 'NO_ENCONTRADO']);
        expect(await instantanea()).toBe(antes);
        expect((await leerClasePorId(clase.academiaId, clase.id)).estado).toBe('PAGADA');
      },
    );

    it('registrar una clase de A no deja ninguna fila ni auditoría en B', async () => {
      const claseA = await pagada();
      const claseB = await pagada({ academia: 'B', entrenadorId: esc.entrenadorB.id });

      const respuesta = await registrarAsistenciaApi(ctx, cookieDe('admin'), claseA.id);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await leerAsistenciasDeClases(B())).toEqual([]);
      expect(await leerAuditoriaDeAcademia(B(), ACCION_ASISTENCIA_PARTICULAR)).toEqual([]);
      expect((await leerClasePorId(B(), claseB.id)).estado).toBe('PAGADA');
    });
  });
});
