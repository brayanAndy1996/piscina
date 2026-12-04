// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_017,
  type CierreSembrado,
  type Escenario017,
  LUNES_7_DIC,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { instantaneaCompleta, instantaneaSinActor } from '../../utilidades/escenario-clases-particulares';
import {
  asignarRecuperacionApi,
  codigoDe,
  cuerpoRecuperacion,
  leerRecuperaciones,
  prepararEscenarioDe017b,
} from '../../utilidades/escenario-recuperaciones';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, fijarEstadoDeAcademia, type RolUsuario } from '../../utilidades/usuarios';

// Criterio 4 de la 017a extendido a la ruta de la 017b (crítico, sección 2.1, D-29): `PUT /api/cierres/{id}/recuperaciones/{claseId}` lleva `@Permiso('REGISTRAR_DIAS_CIERRE')`, solo `ADMIN`; `SECRETARIA`, `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`; sin sesión, o con la del Superadmin, 401 `NO_AUTENTICADO`; un 401 o un 403 no escribe ni audita.
// Lecturas estrictas elegidas (las del criterio 4 de la 017a): (1) el orden es sesión → cambio de contraseña obligatorio → permiso → cuerpo y parámetros → recurso: quien no tiene permiso, con un cuerpo inválido y ids que no existen, recibe 403, no 400 ni 404; el administrador con un cuerpo inválido y ids que no existen recibe 400, no 404; (2) el éxito se prueba con un cierre `VIGENTE` futuro del lunes 7/12 de 19:00 a 20:00 y la clase del
// lunes de las 19:00; (3) un administrador desactivado recibe 401 antes que cualquier 400 o 404; (4) la academia suspendida responde 403 `ACADEMIA_SUSPENDIDA`, como `GET /api/mi-panel`; (5) el id de la academia o del actor en la dirección o en el cuerpo no cambia nada.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];
const ROL_DE_USUARIO: Record<Rol, RolUsuario> = {
  admin: 'ADMIN',
  secretaria: 'SECRETARIA',
  entrenador: 'ENTRENADOR',
  alumno: 'ALUMNO',
};

describe('permisos y orden de las respuestas de acceso de PUT /api/cierres/{id}/recuperaciones/{claseId}', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let cierre: CierreSembrado;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
    cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' });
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
  const pedir = (
    cookie: string | undefined,
    cierreId: string,
    claseId: string,
    cuerpo: unknown = cuerpoRecuperacion(),
  ) => asignarRecuperacionApi(ctx, cookie, cierreId, claseId, cuerpo);
  const caminos = (): [string, string][] => [
    [cierre.id, esc.lunes19.id],
    [randomUUID(), randomUUID()],
    ['no-es-un-uuid', 'tampoco-es-un-uuid'],
  ];
  const como = (respuesta: { status: number; body: Record<string, unknown> | null }): [number, string | undefined] => [
    respuesta.status,
    codigoDe(respuesta),
  ];

  it('el administrador pasa el permiso: responde 200 y escribe la recuperación', async () => {
    const respuesta = await pedir(cookieDe('admin'), cierre.id, esc.lunes19.id);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await leerRecuperaciones(A())).toHaveLength(1);
  });

  it('la secretaria, el entrenador y el alumno reciben 403 SIN_PERMISO (con el recurso real, con ids que no existen y con un cuerpo inválido), sin escribir ni auditar', async () => {
    const antes = await instantanea();

    for (const rol of ['secretaria', 'entrenador', 'alumno'] as const) {
      for (const [cierreId, claseId] of caminos()) {
        for (const cuerpo of [cuerpoRecuperacion(), { fecha: 'mañana' }, {}]) {
          const respuesta = await pedir(cookieDe(rol), cierreId, claseId, cuerpo);

          expect(como(respuesta), `${rol} ${cierreId}`).toEqual([403, 'SIN_PERMISO']);
        }
      }
    }

    expect(await instantanea()).toBe(antes);
  });

  it('sin sesión, 401 NO_AUTENTICADO; el Superadmin y una cookie rota también reciben 401, y nada se escribe', async () => {
    const antes = await instantanea();
    const respuestas = [
      await pedir(undefined, cierre.id, esc.lunes19.id),
      await pedir(cookieDeSesion(esc.e.superadmin, AHORA_017), cierre.id, esc.lunes19.id),
      await pedir('aq_sesion=no-es-un-token', cierre.id, esc.lunes19.id),
    ];

    for (const respuesta of respuestas) {
      expect(como(respuesta), respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
    }
    expect(await instantanea()).toBe(antes);
  });

  it('con el cambio de contraseña pendiente (primer ingreso), 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el recurso, para todos los roles', async () => {
    for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol), { debe_cambiar_clave: true });
    const antes = await instantanea();

    for (const rol of ROLES) {
      for (const [cierreId, claseId] of caminos()) {
        const respuesta = await pedir(cookieDe(rol), cierreId, claseId, { fecha: 'mañana' });

        expect(como(respuesta), `${rol} ${cierreId}`).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
      }
    }
    expect(await instantanea()).toBe(antes);
  });

  it('con la academia suspendida responde 403 ACADEMIA_SUSPENDIDA, antes que el permiso', async () => {
    await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
    const antes = await instantanea();

    for (const rol of ROLES) {
      const respuesta = await pedir(cookieDe(rol), cierre.id, esc.lunes19.id);

      expect(como(respuesta), rol).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
    }
    expect(await instantanea()).toBe(antes);
  });

  it('un administrador desactivado recibe 401 NO_AUTENTICADO, también con ids que no existen o un cuerpo que no vale, y nada se escribe', async () => {
    await actualizarUsuario(A(), usuarioDe('admin'), { estado: 'INACTIVO' });
    const antes = await instantaneaSinActor(ctx, esc, usuarioDe('admin'));

    for (const [cierreId, claseId] of caminos()) {
      for (const cuerpo of [cuerpoRecuperacion(), { fecha: 'mañana' }]) {
        const respuesta = await pedir(cookieDe('admin'), cierreId, claseId, cuerpo);

        expect(como(respuesta), cierreId).toEqual([401, 'NO_AUTENTICADO']);
      }
    }
    expect(await instantaneaSinActor(ctx, esc, usuarioDe('admin'))).toBe(antes);
  });

  it('quien tiene permiso y manda un cuerpo inválido con ids que no existen recibe 400 SOLICITUD_INVALIDA, no 404 (el cuerpo va antes que el recurso); con un cuerpo válido, el mismo 404 NO_ENCONTRADO', async () => {
    const antes = await instantanea();

    for (const [cierreId, claseId] of caminos().slice(1)) {
      const invalido = await pedir(cookieDe('admin'), cierreId, claseId, { fecha: 'mañana' });
      const valido = await pedir(cookieDe('admin'), cierreId, claseId);

      expect(como(invalido), cierreId).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(como(valido), cierreId).toEqual([404, 'NO_ENCONTRADO']);
    }
    expect(await instantanea()).toBe(antes);
  });

  it('un cuerpo con la academia o el actor (academiaId, usuarioId) se rechaza con 400 SOLICITUD_INVALIDA (campo de más) y no escribe', async () => {
    const antes = await instantanea();

    const respuesta = await pedir(cookieDe('admin'), cierre.id, esc.lunes19.id, {
      ...cuerpoRecuperacion(),
      academiaId: esc.e.B.id,
      usuarioId: esc.e.adminA.id,
    });

    expect(como(respuesta), respuesta.texto.slice(0, 200)).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(await instantanea()).toBe(antes);
  });

  it('el rol se lee de la base en cada petición: un administrador que pasa a SECRETARIA pierde el permiso al instante', async () => {
    await actualizarUsuario(A(), usuarioDe('admin'), { rol: ROL_DE_USUARIO.secretaria });

    const respuesta = await pedir(cookieDe('admin'), cierre.id, esc.lunes19.id);

    expect(como(respuesta)).toEqual([403, 'SIN_PERMISO']);
    expect(await leerRecuperaciones(A())).toEqual([]);
  });
});
