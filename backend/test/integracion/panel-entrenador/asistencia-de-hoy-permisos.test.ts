// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, RUTA_MI_CARNET } from '../../utilidades/escenario-carnet';
import { AHORA_025B, HOY_025B, insertarAsistenciaDeLaClase } from '../../utilidades/escenario-asistencia-de-hoy';
import {
  conParametro,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  codigoDe,
  instantaneaDeTodasLasTablas,
  pedirCrudo,
  type RespuestaCruda,
} from '../../utilidades/escenario-panel';
import {
  asistenciaDeHoyDe,
  CLAVES_DE_LA_ASISTENCIA_DE_HOY,
  exigirRutaDeLaAsistenciaDeHoy,
  pedirAsistenciaDeHoy,
  RUTA_ASISTENCIA_DE_HOY,
} from '../../utilidades/lista-alumnos-025b';
import { type ClaseDePrueba, crearClaseDePrueba } from '../../utilidades/planes-clases';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 32 (crítico, sección 2.1, RN-18, D-29): `GET /api/mi-horario/asistencia-de-hoy` lleva `@Permiso('VER_REPORTES_ASISTENCIA')` y exige el alcance `SUS_CLASES` con `exigirAlcanceDelEntrenador`. `ENTRENADOR`, 200; `ADMIN` y `SECRETARIA` (alcance `TODO`) y `ALUMNO` (`PROPIO`),
// 403 `SIN_PERMISO`; sin sesión o solo con la del Superadmin, 401 `NO_AUTENTICADO`; cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; academia suspendida, como `GET /api/mi-horario`. El entrenador sale solo de la sesión: la respuesta es idéntica con y sin `?entrenadorId=`, `?usuarioId=`,
// `?academiaId=`, `?claseId=`, `?fecha=` y las cabeceras `X-Usuario-Id`, `X-Entrenador-Id` y `X-Academia-Id` con ids de otro entrenador o de otra academia. `Cache-Control: no-store`; `POST`, `PUT`, `PATCH`, `DELETE` y `HEAD`, 404.
// Lecturas estrictas elegidas: «hoy» es el lunes 16/11/2026 a las 19:30 de Lima; E1 tiene c1 y E2 una clase INTERMEDIO de los lunes a las 19:00, cada una con un alumno con su asistencia, así que las respuestas de E1 y de E2 son distintas y la comparación «idéntica» no es vacía; los rechazos no escriben ni auditan
// nada (instantánea de todas las tablas de A y de B) y no traen datos de los alumnos; «como GET /api/mi-horario» es el mismo estado y el mismo cuerpo con la misma cookie; el rol se lee de la base en cada petición; «404 como una ruta inexistente» es el mismo estado, código y texto que el mismo método sobre una
// dirección que no existe, con y sin cuerpo; el `HEAD` responde 404 sin cuerpo.

describe('criterio 32: permisos y orden de las respuestas de acceso de GET /api/mi-horario/asistencia-de-hoy', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let deE1: AlumnoDeAsistencia;
  let deE2: AlumnoDeAsistencia;
  let c2hoy: ClaseDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    exigirRutaDeLaAsistenciaDeHoy(ctx.app);
    sesiones = sesionesDe012(ctx, esc, AHORA_025B);
    c2hoy = await crearClaseDePrueba(esc.e.A.id, esc.E2.id, {
      nivel: 'INTERMEDIO',
      dia_semana: 1,
      hora_inicio: '19:00',
    });
    deE1 = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'PermisosHoyUnoZq' });
    deE2 = await crearAlumnoDe012(esc, { claseIds: [c2hoy.id], nombres: 'Bruno', apellidos: 'PermisosHoyDosZq' });
    await insertarAsistenciaDeLaClase(esc, deE1, esc.c1.id, { hora: '18:04' });
    await insertarAsistenciaDeLaClase(esc, deE2, c2hoy.id, { hora: '18:12', estado: 'TARDE' });
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
  const cookieDe = (rol: Rol): string =>
    rol === 'alumno' ? deE1.cookie : rol === 'entrenador' ? sesiones.e1 : sesiones[rol];
  const pedir = (cookie?: string, opciones: Parameters<typeof pedirAsistenciaDeHoy>[2] = {}) =>
    pedirAsistenciaDeHoy(ctx.app, cookie, opciones);
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  describe('cada rol de A', () => {
    it('criterio 32: E1 recibe 200 con asistenciaDeHoySchema (hoy, diaSemanaHoy y clases), Cache-Control: no-store y solo su clase y sus alumnos', async () => {
      const respuesta = await pedir(sesiones.e1);

      const asistencia = asistenciaDeHoyDe(respuesta);
      expect(respuesta.headers['cache-control']).toBe('no-store');
      expect(Object.keys(asistencia).sort()).toEqual(CLAVES_DE_LA_ASISTENCIA_DE_HOY);
      expect(asistencia.hoy).toBe(HOY_025B);
      expect(asistencia.clases.map((clase) => clase.claseId)).toEqual([esc.c1.id]);
      expect(asistencia.clases[0]?.alumnos).toEqual([
        { alumnoId: deE1.alumnoId, estado: 'PUNTUAL', horaLlegada: '18:04' },
      ]);
      expect(respuesta.texto).not.toContain(deE2.alumnoId);
    });

    it('criterio 32: E2 recibe la suya: su clase de los lunes y su alumno con la hora de llegada TARDE; nada de E1', async () => {
      const respuesta = await pedir(sesiones.e2);

      const asistencia = asistenciaDeHoyDe(respuesta);
      expect(asistencia.clases).toEqual([
        { claseId: c2hoy.id, alumnos: [{ alumnoId: deE2.alumnoId, estado: 'TARDE', horaLlegada: '18:12' }] },
      ]);
      expect(respuesta.texto).not.toContain(deE1.alumnoId);
    });

    it.each(['admin', 'secretaria', 'alumno'] as const)(
      'criterio 32: %s recibe 403 SIN_PERMISO con Cache-Control: no-store (con ids y fechas en la consulta también), sin datos, sin escribir ni auditar',
      async (rol) => {
        const antes = await instantanea();

        for (const ruta of [
          RUTA_ASISTENCIA_DE_HOY,
          conParametro(RUTA_ASISTENCIA_DE_HOY, `entrenadorId=${esc.E1.id}&claseId=${esc.c1.id}`),
          conParametro(RUTA_ASISTENCIA_DE_HOY, 'fecha=2026-11-16'),
        ]) {
          const respuesta = await pedir(cookieDe(rol), { ruta });

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
          expect(respuesta.body?.['clases'], `${rol}: sin clases`).toBeUndefined();
          expect(respuesta.texto, `${rol}: ni el apellido`).not.toContain('PermisosHoyUnoZq');
          expect(respuesta.texto, `${rol}: ni el id del alumno`).not.toContain(deE1.alumnoId);
        }

        expect(await instantanea()).toEqual(antes);
      },
    );
  });

  describe('sin sesión y Superadmin', () => {
    it('criterio 32: sin sesión, 401 NO_AUTENTICADO; el Superadmin (aq_plataforma) y una cookie rota también', async () => {
      const antes = await instantanea();
      const respuestas = [
        await pedir(undefined),
        await pedir(cookieDeSesion(esc.e.superadmin, AHORA_025B)),
        await pedir('aq_sesion=no-es-un-token'),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
        expect(respuesta.texto).not.toContain(deE1.alumnoId);
      }
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('cambio de contraseña pendiente y academia suspendida', () => {
    it('criterio 32: con el cambio pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, para E1, el personal y el alumno', async () => {
      await actualizarUsuario(A(), esc.E1.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.adminA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), deE1.usuarioId, { debe_cambiar_clave: true });

      for (const rol of ['entrenador', 'secretaria', 'admin', 'alumno'] as const) {
        const respuesta = await pedir(cookieDe(rol));

        expect([respuesta.status, codigoDe(respuesta)], rol).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
      }
    });

    it('criterio 32: con la academia suspendida responde lo mismo que GET /api/mi-horario (y que GET /api/mi-panel y GET /api/mi-carnet), antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.E1.id, { debe_cambiar_clave: true });

      for (const rol of ['entrenador', 'admin', 'secretaria', 'alumno'] as const) {
        const delHorario = await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: cookieDe(rol) });
        const delPanel = await pedirCrudo(ctx.app, 'GET', '/api/mi-panel', { cookie: cookieDe(rol) });
        const delCarnet = await pedirCrudo(ctx.app, 'GET', RUTA_MI_CARNET, { cookie: cookieDe(rol) });
        const respuesta = await pedir(cookieDe(rol));

        expect([delHorario.status, codigoDe(delHorario)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([delPanel.status, delPanel.texto], `control con /api/mi-panel: ${rol}`).toEqual([
          delHorario.status,
          delHorario.texto,
        ]);
        expect([delCarnet.status, delCarnet.texto], `control con /api/mi-carnet: ${rol}`).toEqual([
          delHorario.status,
          delHorario.texto,
        ]);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delHorario.status, delHorario.texto]);
      }
    });
  });

  describe('el rol y la sesión se leen de la base en cada petición', () => {
    it('criterio 32: E1 que pasa a SECRETARIA pierde la ruta al instante y, al volver a ENTRENADOR, la recupera', async () => {
      await actualizarUsuario(A(), esc.E1.id, { rol: 'SECRETARIA' });
      const comoSecretaria = await pedir(sesiones.e1);
      await actualizarUsuario(A(), esc.E1.id, { rol: 'ENTRENADOR' });
      const deNuevoEntrenador = await pedir(sesiones.e1);

      expect([comoSecretaria.status, codigoDe(comoSecretaria)]).toEqual([403, 'SIN_PERMISO']);
      expect(deNuevoEntrenador.status, deNuevoEntrenador.texto.slice(0, 200)).toBe(200);
    });

    it('criterio 32: subir la versión del token deja sin valor la sesión anterior (401) y una sesión con la versión nueva vuelve a entrar; un entrenador desactivado recibe 401', async () => {
      await actualizarUsuario(A(), esc.E1.id, { version_token: 3 });

      const antigua = await pedir(sesiones.e1);
      const vigente = await pedir(
        cookieDeUsuario({ id: esc.E1.id, academiaId: A(), rol: 'ENTRENADOR' }, AHORA_025B, {}, 3),
      );
      await actualizarUsuario(A(), esc.E2.id, { estado: 'INACTIVO' });
      const desactivado = await pedir(sesiones.e2);

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(200);
      expect([desactivado.status, codigoDe(desactivado)]).toEqual([401, 'NO_AUTENTICADO']);
    });

    it('criterio 32: la sesión va antes que todo: una cookie rota recibe 401 aunque la academia esté suspendida', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');

      const respuesta = await pedir('aq_sesion=no-es-un-token');

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    });
  });

  describe('el entrenador sale solo de la sesión', () => {
    interface Variante {
      nombre: string;
      ruta: string;
      headers?: Record<string, string>;
      cuerpo?: unknown;
    }
    const variantesDe = (entrenadorAjeno: string, alumnoAjeno: string, claseAjena: string): Variante[] => {
      const cabeceras = {
        'x-usuario-id': entrenadorAjeno,
        'x-entrenador-id': entrenadorAjeno,
        'x-academia-id': esc.e.B.id,
        'x-alumno-id': alumnoAjeno,
      };
      const campos = {
        entrenadorId: entrenadorAjeno,
        usuarioId: entrenadorAjeno,
        academiaId: esc.e.B.id,
        claseId: claseAjena,
        fecha: '2026-11-17',
      };
      const base = RUTA_ASISTENCIA_DE_HOY;
      return [
        { nombre: '?entrenadorId= el de otro entrenador', ruta: conParametro(base, `entrenadorId=${entrenadorAjeno}`) },
        { nombre: '?usuarioId= el de otro entrenador', ruta: conParametro(base, `usuarioId=${entrenadorAjeno}`) },
        { nombre: '?academiaId= el de B', ruta: conParametro(base, `academiaId=${esc.e.B.id}`) },
        { nombre: '?claseId= la de otro entrenador', ruta: conParametro(base, `claseId=${claseAjena}`) },
        { nombre: '?fecha= otro día', ruta: conParametro(base, 'fecha=2026-11-17') },
        {
          nombre: '?fecha= otro día y otra clase',
          ruta: conParametro(conParametro(base, 'fecha=2026-11-17'), `claseId=${claseAjena}`),
        },
        {
          nombre: 'todos los parámetros juntos',
          ruta: conParametro(
            conParametro(
              conParametro(
                conParametro(conParametro(base, `entrenadorId=${entrenadorAjeno}`), `usuarioId=${entrenadorAjeno}`),
                `academiaId=${esc.e.B.id}`,
              ),
              `claseId=${claseAjena}`,
            ),
            'fecha=2026-11-17',
          ),
        },
        { nombre: 'un cuerpo JSON con esos campos', ruta: base, cuerpo: campos },
        { nombre: 'las cabeceras X-Usuario-Id, X-Entrenador-Id y X-Academia-Id', ruta: base, headers: cabeceras },
        {
          nombre: 'parámetros, cuerpo y cabeceras a la vez',
          ruta: conParametro(base, `entrenadorId=${entrenadorAjeno}&academiaId=${esc.e.B.id}`),
          headers: cabeceras,
          cuerpo: campos,
        },
      ];
    };
    const pedirVariante = (variante: Variante, cookie: string): Promise<RespuestaCruda> =>
      pedirCrudo(ctx.app, 'GET', variante.ruta, { cookie, headers: variante.headers, cuerpo: variante.cuerpo });

    it('criterio 32: con la sesión de E1, los agregados con el id de E2, de su clase, de otra fecha o de B no cambian la respuesta (y la de E1 es distinta de la de E2)', async () => {
      const base = await pedir(sesiones.e1);
      const deOtro = await pedir(sesiones.e2);
      expect(base.status, base.texto.slice(0, 300)).toBe(200);
      expect(base.texto, 'las respuestas de E1 y de E2 son distintas').not.toBe(deOtro.texto);
      expect(base.texto).toContain(deE1.alumnoId);
      expect(base.texto).not.toContain(deE2.alumnoId);

      for (const variante of variantesDe(esc.E2.id, deE2.alumnoId, c2hoy.id)) {
        const respuesta = await pedirVariante(variante, sesiones.e1);

        expect([respuesta.status, respuesta.texto], variante.nombre).toEqual([200, base.texto]);
      }
    });

    it('criterio 32: con la sesión de E2, los agregados con el id de E1 no cambian la respuesta', async () => {
      const base = await pedir(sesiones.e2);
      expect(base.status, base.texto.slice(0, 300)).toBe(200);
      expect(base.texto).toContain(deE2.alumnoId);
      expect(base.texto).not.toContain(deE1.alumnoId);

      for (const variante of variantesDe(esc.E1.id, deE1.alumnoId, esc.c1.id)) {
        const respuesta = await pedirVariante(variante, sesiones.e2);

        expect([respuesta.status, respuesta.texto], variante.nombre).toEqual([200, base.texto]);
      }
    });
  });

  describe('POST, PUT, PATCH, DELETE y HEAD responden 404 como una ruta inexistente', () => {
    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 32: %s sobre la ruta responde 404 NO_ENCONTRADO, con el mismo texto que una ruta inexistente, con y sin cuerpo',
      async (metodo) => {
        const antes = await instantanea();

        for (const cookie of [sesiones.e1, sesiones.admin, sesiones.secretaria, deE1.cookie]) {
          const inexistente = await pedirCrudo(ctx.app, metodo, '/api/ruta-que-no-existe-025b', { cookie });

          for (const cuerpo of [undefined, {}, { fecha: '2026-11-16' }]) {
            const respuesta = await pedirCrudo(ctx.app, metodo, RUTA_ASISTENCIA_DE_HOY, { cookie, cuerpo });

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${metodo} ${RUTA_ASISTENCIA_DE_HOY}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([404, 'NO_ENCONTRADO']);
            expect(respuesta.texto, `${metodo}`).toBe(inexistente.texto);
          }
        }

        expect(await instantanea()).toEqual(antes);
      },
    );

    it('criterio 32: HEAD responde 404 sin cuerpo para E1 y para el personal; la ruta sigue sirviendo con GET', async () => {
      for (const cookie of [sesiones.e1, sesiones.admin, sesiones.secretaria]) {
        const respuesta = await pedirCrudo(ctx.app, 'HEAD', RUTA_ASISTENCIA_DE_HOY, { cookie });

        expect([respuesta.status, respuesta.texto]).toEqual([404, '']);
      }
      expect((await pedir(sesiones.e1)).status).toBe(200);
    });
  });
});
