// spec: 016-clases-particulares (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  codigoDe,
  instantaneaCompleta,
  instantaneaSinActor,
  sembrarClase,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import {
  CLAVES_DE_MIS_CLASES,
  type Escenario016b,
  misClasesParticularesApi,
  prepararEscenarioDe016b,
} from '../../utilidades/escenario-sesion-particular';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 36, parte de permisos (crítico, sección 2.1, D-29, RN-18, RN-21): `GET /api/mi-horario/clases-particulares` lleva `@Permiso('VER_FICHA_ALUMNO')` y exige el alcance `SUS_ALUMNOS` (`exigirAlcanceDelEntrenador`, como `GET /api/mi-horario`): el `ENTRENADOR` pasa; `ADMIN` y `SECRETARIA` (su alcance es `TODO`), 403 `SIN_PERMISO`; `ALUMNO`, 403. Sin sesión, o con solo la del Superadmin, 401 `NO_AUTENTICADO`; con el cambio de contraseña pendiente,
// 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo mismo que `GET /api/mi-panel`. `Cache-Control: no-store`. Es una lectura: no escribe ni audita.
// Lecturas estrictas elegidas: (1) los rechazos no escriben ni audita nada (instantánea de todas las tablas de A y de B y de los archivos, sin la fila del usuario que la propia prueba cambia); (2) el rol se lee de la base en cada petición (un entrenador pasado a administrador recibe 403 con su cookie anterior); (3) el alcance va antes que cualquier parámetro: el personal con `?entrenadorId=` o un parámetro cualquiera recibe 403, no 200 con las clases de ese entrenador; (4) la
// consulta no tiene parámetros propios: `?entrenadorId=`, `?mes=no-es-un-mes` y `?academiaId=` del propio entrenador se ignoran y la respuesta es la de siempre (200); (5) la dirección con `HEAD` no se prueba aquí (el prefijo `/mi-horario` ya está en `PREFIJOS_SIN_HEAD` de la 012).

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];

describe('permisos y orden de las respuestas de «mis clases particulares» (criterio 36)', () => {
  let ctx: AppCarnet;
  let esc: Escenario016b;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe016b(ctx);
    // Una clase suya de jueves 3/12/2026 (la semana de las clases grupales no tiene jueves), para que haya algo que mostrar.
    await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: '2026-12-03', horaInicio: '10:00' });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const AHORA = enLima('2026-12-03', '09:00:00.000');
  const cookieDe = (rol: Rol): string => sesionesEn(ctx, esc, AHORA)[rol];
  const usuarioDe = (rol: Rol) =>
    ({ admin: esc.e.adminA, secretaria: esc.e.secretariaA, entrenador: esc.e.entrenadorA, alumno: esc.e.alumnoA })[rol];
  const instantanea = () => instantaneaCompleta(ctx, esc);

  it('el entrenador pasa el permiso y el alcance: 200 con { hoy, clasesParticulares } y Cache-Control: no-store', async () => {
    const respuesta = await misClasesParticularesApi(ctx, cookieDe('entrenador'));

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_MIS_CLASES);
    expect(respuesta.cacheControl).toBe('no-store');
  });

  it.each(['admin', 'secretaria', 'alumno'] as const)(
    'el rol %s recibe 403 SIN_PERMISO (también con ?entrenadorId=, con un parámetro inválido y con otros ids en la consulta), sin escribir ni auditar y sin ningún dato de la clase',
    async (rol) => {
      const antes = await instantanea();

      for (const consulta of [
        '',
        `?entrenadorId=${esc.e.entrenadorA.id}`,
        `?entrenadorId=${randomUUID()}&academiaId=${esc.e.B.id}`,
        '?mes=no-es-un-mes',
      ]) {
        const respuesta = await misClasesParticularesApi(ctx, cookieDe(rol), consulta);

        expect([respuesta.status, codigoDe(respuesta)], `${rol} ${consulta}: ${respuesta.texto.slice(0, 200)}`).toEqual(
          [403, 'SIN_PERMISO'],
        );
        expect(Object.keys(respuesta.body ?? {})).not.toContain('clasesParticulares');
      }

      expect(await instantanea()).toBe(antes);
    },
  );

  it('sin sesión, 401 NO_AUTENTICADO (también con parámetros); el Superadmin y una cookie rota también reciben 401', async () => {
    const respuestas = [
      await misClasesParticularesApi(ctx, undefined),
      await misClasesParticularesApi(ctx, undefined, '?mes=no-es-un-mes'),
      await misClasesParticularesApi(ctx, cookieDeSesion(esc.e.superadmin, AHORA)),
      await misClasesParticularesApi(ctx, 'aq_sesion=no-es-un-token'),
    ];

    for (const respuesta of respuestas) {
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
    }
  });

  it('con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, para todos los roles', async () => {
    for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol).id, { debe_cambiar_clave: true });
    const antes = await instantanea();

    for (const rol of ROLES) {
      for (const consulta of ['', '?mes=no-es-un-mes']) {
        const respuesta = await misClasesParticularesApi(ctx, cookieDe(rol), consulta);

        expect([respuesta.status, codigoDe(respuesta)], `${rol} ${consulta}`).toEqual([
          403,
          'CAMBIO_DE_CLAVE_OBLIGATORIO',
        ]);
      }
    }
    expect(await instantanea()).toBe(antes);
  });

  it('con la academia suspendida responde lo mismo que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
    await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
    await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
    await actualizarUsuario(A(), esc.e.entrenadorA.id, { debe_cambiar_clave: true });

    for (const rol of ROLES) {
      const delPanel = await ctx.http.get('/api/mi-panel', { cookie: cookieDe(rol) });
      const respuesta = await misClasesParticularesApi(ctx, cookieDe(rol));

      expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
    }
  });

  it('subir la versión del token deja sin valor la sesión anterior (401) y una sesión con la versión nueva entra', async () => {
    await actualizarUsuario(A(), esc.e.entrenadorA.id, { version_token: 3 });

    const antigua = await misClasesParticularesApi(ctx, cookieDe('entrenador'));
    const vigente = await misClasesParticularesApi(
      ctx,
      cookieDeUsuario({ id: esc.e.entrenadorA.id, academiaId: A(), rol: 'ENTRENADOR' }, AHORA, {}, 3),
    );

    expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
    expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(200);
  });

  it('un entrenador desactivado recibe 401 NO_AUTENTICADO', async () => {
    await actualizarUsuario(A(), esc.e.entrenadorA.id, { estado: 'INACTIVO' });
    const antes = await instantaneaSinActor(ctx, esc, esc.e.entrenadorA.id);

    const respuesta = await misClasesParticularesApi(ctx, cookieDe('entrenador'));

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    expect(await instantaneaSinActor(ctx, esc, esc.e.entrenadorA.id)).toBe(antes);
  });

  it('el rol se lee de la base en cada petición: un entrenador pasado a administrador recibe 403 con su cookie anterior', async () => {
    await actualizarUsuario(A(), esc.e.entrenadorA.id, { rol: 'ADMIN' });

    const respuesta = await misClasesParticularesApi(ctx, cookieDe('entrenador'));

    expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'SIN_PERMISO']);
  });

  it('la lectura no escribe: la instantánea de todas las tablas y archivos no cambia con una respuesta 200', async () => {
    const antes = await instantanea();

    const respuesta = await misClasesParticularesApi(ctx, cookieDe('entrenador'));

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await instantanea()).toBe(antes);
  });

  it('?entrenadorId= del propio entrenador, de otro entrenador o de uno que no existe se ignora: la respuesta es la de siempre', async () => {
    const base = await misClasesParticularesApi(ctx, cookieDe('entrenador'));

    for (const consulta of [
      `?entrenadorId=${esc.e.entrenadorA.id}`,
      `?entrenadorId=${esc.entrenadorA2.id}`,
      `?entrenadorId=${esc.entrenadorB.id}`,
      `?entrenadorId=${randomUUID()}`,
    ]) {
      const respuesta = await misClasesParticularesApi(ctx, cookieDe('entrenador'), consulta);

      expect([respuesta.status, respuesta.texto], consulta).toEqual([200, base.texto]);
    }
  });
});
