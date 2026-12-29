// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { MATRIZ_PERMISOS, puede } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlumnoDeAsistencia,
  type EscenarioDeAsistencia,
  prepararEscenarioDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, RUTA_MI_CARNET } from '../../utilidades/escenario-carnet';
import {
  camposConError,
  codigoDe,
  grabarSentencias,
  instantaneaDeTodasLasTablas,
  pedirCrudo,
} from '../../utilidades/escenario-panel';
import { crearAlumnoDeNoviembre } from '../../utilidades/escenario-renovacion';
import {
  CLAVES_DE_LA_LISTA,
  exigirRutaDeLaLista,
  idsDeLaLista,
  listaDe,
  pedirLista,
  RUTA_LISTA,
} from '../../utilidades/lista-alumnos';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, AHORA_PRUEBAS, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 1 (crítico, sección 2.1, D-29): `POST /api/alumnos/lista` lleva `@Permiso('VER_CARNET')` y exige el alcance `TODO` con `exigirAlcanceDelCarnet` antes de validar el cuerpo. Con sesiones válidas de A: `ADMIN` y `SECRETARIA`
// responden 200 con `listaAlumnosSchema` y `Cache-Control: no-store`; `ENTRENADOR`, 403 `SIN_PERMISO`; `ALUMNO`, 403 `SIN_PERMISO` también con un cuerpo inválido o con su propio nombre. Sin sesión, o solo con la cookie del Superadmin
// (`aq_plataforma`), 401 `NO_AUTENTICADO`; con el cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con A suspendida, 403 `ACADEMIA_SUSPENDIDA`; una sesión invalidada (`version_token` subido), 401. Orden: sesión →
// academia → cambio obligatorio → permiso → alcance → cuerpo → lectura. `GET`, `PUT`, `PATCH`, `DELETE` y `HEAD` sobre la ruta responden 404 como una ruta inexistente. `MATRIZ_PERMISOS` no cambia.
// Lecturas estrictas elegidas: los rechazos no escriben ni auditan nada (instantánea de todas las tablas de A y de B) y no traen datos del alumno (ni su nombre ni su DNI); «la academia suspendida» es lo mismo que responde `GET /api/mi-carnet`
// con la misma cookie; el alcance va antes que el cuerpo (el entrenador y el alumno con un cuerpo inválido reciben 403 y no 400; el administrador sí recibe 400 con el campo); el cuerpo inválido no lee ninguna tabla del negocio (la validación
// va antes de la lectura); «404 como una ruta inexistente» es el mismo estado, código y texto que el mismo método sobre una dirección que no existe, con y sin cuerpo; el rol se lee de la base en cada petición; el reloj está en el 11/11/2026
// a las 10:00 de Lima.

describe('criterio 1: permisos y orden de las respuestas de acceso de POST /api/alumnos/lista', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;
  let alumno: AlumnoDeAsistencia;
  let cookies: { admin: string; secretaria: string; entrenador: string; alumno: string };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    exigirRutaDeLaLista(ctx.app);
    esc = await prepararEscenarioDeAsistencia(ctx);
    alumno = await crearAlumnoDeNoviembre(undefined, esc, {
      dni: '34000001',
      nombres: 'Diego',
      apellidos: 'PermisosListaZq',
    });
    await crearAlumnoDeNoviembre(undefined, esc, {
      academia: 'B',
      dni: '34000002',
      nombres: 'Bruno',
      apellidos: 'DeLaOtraZq',
    });
    cookies = {
      admin: esc.cookies.admin,
      secretaria: esc.cookies.secretaria,
      entrenador: esc.cookies.entrenador,
      alumno: alumno.cookie,
    };
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedirComo = (cookie: string | undefined, cuerpo?: unknown) => pedirLista(ctx.app, cookie, cuerpo);
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  /** Cuerpos válidos e inválidos: con todos, quien no tiene permiso recibe lo mismo. */
  const CUERPOS: [string, () => unknown][] = [
    ['sin cuerpo', () => undefined],
    ['{}', () => ({})],
    ['un cuerpo válido con filtros', () => ({ texto: 'Diego', estado: 'ALUMNO_ACTIVO', pagina: 1 })],
    ['su propio nombre', () => ({ texto: 'Diego PermisosListaZq' })],
    ['su DNI', () => ({ texto: '34000001' })],
    ['una página inválida', () => ({ pagina: 0 })],
    ['un texto demasiado corto', () => ({ texto: 'x' })],
    ['un estado que no existe', () => ({ estado: 'CLIENTE' })],
    ['academiaId de B', () => ({ academiaId: esc.e.B.id })],
    ['claves desconocidas', () => ({ dni: '34000001', porPagina: 10 })],
  ];

  describe('cada rol de A', () => {
    it.each(['admin', 'secretaria'] as const)(
      'criterio 1: %s recibe 200 con listaAlumnosSchema (las seis claves), Cache-Control: no-store y los alumnos de A',
      async (rol) => {
        const respuesta = await pedirComo(cookies[rol]);

        const lista = listaDe(respuesta);
        expect(Object.keys(lista).sort()).toEqual(CLAVES_DE_LA_LISTA);
        expect(respuesta.headers['cache-control']).toBe('no-store');
        expect(lista.total).toBe(1);
        expect(lista.alumnos.map((fila) => fila.id)).toEqual([alumno.alumnoId]);
        expect(respuesta.texto).not.toContain('DeLaOtraZq');
      },
    );

    it.each(['admin', 'secretaria'] as const)(
      'criterio 1: %s con {} y con un cuerpo con filtros recibe 200 también',
      async (rol) => {
        for (const cuerpo of [{}, { texto: 'Diego', nivel: 'BASICO', pagina: 1 }]) {
          const respuesta = await pedirComo(cookies[rol], cuerpo);

          expect(respuesta.status, `${rol} con ${JSON.stringify(cuerpo)}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          expect(respuesta.headers['cache-control']).toBe('no-store');
        }
      },
    );

    it.each(['entrenador', 'alumno'] as const)(
      'criterio 1: %s recibe 403 SIN_PERMISO con Cache-Control: no-store, con cualquier cuerpo (válido, inválido o con su propio nombre), sin datos, sin escribir ni auditar',
      async (rol) => {
        const antes = await instantanea();

        for (const [nombre, cuerpo] of CUERPOS) {
          const respuesta = await pedirComo(cookies[rol], cuerpo());

          expect(
            [respuesta.status, codigoDe(respuesta)],
            `${rol} con ${nombre}: ${respuesta.texto.slice(0, 200)}`,
          ).toEqual([403, 'SIN_PERMISO']);
          expect(respuesta.headers['cache-control'], `${rol} con ${nombre}`).toBe('no-store');
          expect(respuesta.body?.['alumnos'], `${rol} con ${nombre}: sin lista`).toBeUndefined();
          expect(respuesta.texto, `${rol} con ${nombre}: ni el nombre`).not.toContain('PermisosListaZq');
          expect(respuesta.texto, `${rol} con ${nombre}: ni el DNI`).not.toContain('34000001');
        }

        expect(await instantanea()).toEqual(antes);
      },
    );

    it('criterio 1: el alcance va antes que el cuerpo: con un cuerpo inválido el entrenador y el alumno reciben 403 y el administrador y la secretaria 400 SOLICITUD_INVALIDA con el campo', async () => {
      const invalidos: [unknown, string][] = [
        [{ pagina: 0 }, 'pagina'],
        [{ texto: 'x' }, 'texto'],
        [{ estado: 'CLIENTE' }, 'estado'],
        [{ mensualidad: 'VIGENTE' }, 'mensualidad'],
      ];

      for (const [cuerpo, campo] of invalidos) {
        for (const rol of ['entrenador', 'alumno'] as const) {
          const sinPermiso = await pedirComo(cookies[rol], cuerpo);
          expect([sinPermiso.status, codigoDe(sinPermiso)], `${rol} con ${JSON.stringify(cuerpo)}`).toEqual([
            403,
            'SIN_PERMISO',
          ]);
        }
        for (const rol of ['admin', 'secretaria'] as const) {
          const conPermiso = await pedirComo(cookies[rol], cuerpo);
          expect([conPermiso.status, codigoDe(conPermiso)], `${rol} con ${JSON.stringify(cuerpo)}`).toEqual([
            400,
            'SOLICITUD_INVALIDA',
          ]);
          expect(camposConError(conPermiso), `${rol} con ${JSON.stringify(cuerpo)}`).toContain(campo);
        }
      }
    });

    it('criterio 1: el cuerpo se valida antes de leer: un cuerpo inválido del administrador (400) no lee ninguna tabla del negocio', async () => {
      const TABLAS =
        /\b(alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|configuraciones|pagos|planes|clases|fichas_medicas|apoderados)\b/i;

      const { resultado, sentencias } = await grabarSentencias(() => pedirComo(cookies.admin, { pagina: 0 }));

      expect(resultado.status, resultado.texto.slice(0, 200)).toBe(400);
      expect(
        sentencias.filter((sentencia) => TABLAS.test(sentencia) && !/\b(usuarios|academias)\b/i.test(sentencia)),
        'el 400 no lee ninguna tabla del negocio',
      ).toEqual([]);
    });

    it('criterio 1: el rol se lee de la base en cada petición: la secretaria que pasa a ENTRENADOR pierde la lista al instante y, al volver a SECRETARIA, la recupera', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { rol: 'ENTRENADOR' });
      const comoEntrenador = await pedirComo(cookies.secretaria);
      await actualizarUsuario(A(), esc.e.secretariaA.id, { rol: 'SECRETARIA' });
      const deNuevoSecretaria = await pedirComo(cookies.secretaria);

      expect([comoEntrenador.status, codigoDe(comoEntrenador)]).toEqual([403, 'SIN_PERMISO']);
      expect(deNuevoSecretaria.status, deNuevoSecretaria.texto.slice(0, 200)).toBe(200);
    });

    it('criterio 1: el administrador de B recibe la lista de B y no la de A', async () => {
      const respuesta = await pedirComo(esc.cookies.adminB);

      const lista = listaDe(respuesta);
      expect(lista.total).toBe(1);
      expect(lista.alumnos.map((fila) => fila.apellidos)).toEqual(['DeLaOtraZq']);
      expect(respuesta.texto).not.toContain('PermisosListaZq');
    });
  });

  describe('sin sesión y Superadmin', () => {
    it('criterio 1: sin sesión, 401 NO_AUTENTICADO (también con un cuerpo inválido) y una cookie con un token que no es válido también', async () => {
      const respuestas = [
        await pedirComo(undefined),
        await pedirComo(undefined, {}),
        await pedirComo(undefined, { pagina: 0 }),
        await pedirComo(undefined, { texto: 'Diego' }),
        await pedirComo('aq_sesion=no-es-un-token', {}),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
        expect(respuesta.texto).not.toContain('PermisosListaZq');
      }
    });

    it('criterio 1 (D-29): la sesión de plataforma del Superadmin (aq_plataforma) responde 401 NO_AUTENTICADO, con cuerpo válido o inválido, y no lee ni escribe nada', async () => {
      const cookie = cookieDeSesion(esc.e.superadmin, AHORA_PRUEBAS);
      const antes = await instantanea();

      for (const cuerpo of [undefined, {}, { texto: 'Diego' }, { pagina: 0 }]) {
        const respuesta = await pedirComo(cookie, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(cuerpo)).toEqual([401, 'NO_AUTENTICADO']);
        expect(respuesta.texto).not.toContain('PermisosListaZq');
      }
      expect(await instantanea()).toEqual(antes);
    });
  });

  describe('cambio de contraseña pendiente', () => {
    it('criterio 1: con el cambio pendiente (primer ingreso), 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el alcance y el cuerpo, para los cuatro roles', async () => {
      await actualizarUsuario(A(), esc.e.adminA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.entrenadorA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), alumno.usuarioId, { debe_cambiar_clave: true });

      for (const rol of ['admin', 'secretaria', 'entrenador', 'alumno'] as const) {
        for (const [nombre, cuerpo] of CUERPOS) {
          const respuesta = await pedirComo(cookies[rol], cuerpo());

          expect([respuesta.status, codigoDe(respuesta)], `${rol} con ${nombre}`).toEqual([
            403,
            'CAMBIO_DE_CLAVE_OBLIGATORIO',
          ]);
        }
      }
    });
  });

  describe('academia suspendida', () => {
    it('criterio 1: con A suspendida, 403 ACADEMIA_SUSPENDIDA para los cuatro roles, igual que GET /api/mi-carnet, antes que el cambio pendiente y el permiso; B sigue sirviendo', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.entrenadorA.id, { debe_cambiar_clave: true });

      for (const rol of ['admin', 'secretaria', 'entrenador', 'alumno'] as const) {
        const delCarnet = await pedirCrudo(ctx.app, 'GET', RUTA_MI_CARNET, { cookie: cookies[rol] });
        for (const cuerpo of [undefined, {}, { pagina: 0 }]) {
          const respuesta = await pedirComo(cookies[rol], cuerpo);

          expect([delCarnet.status, codigoDe(delCarnet)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
          expect([respuesta.status, respuesta.texto], `${rol} con ${JSON.stringify(cuerpo)}`).toEqual([
            delCarnet.status,
            delCarnet.texto,
          ]);
        }
      }
      const deB = await pedirComo(esc.cookies.secretariaB);
      expect(deB.status, deB.texto.slice(0, 200)).toBe(200);
    });
  });

  describe('sesión invalidada y usuario desactivado', () => {
    it('criterio 1: subir la versión del token (otra clave, otro dispositivo) deja sin valor la sesión anterior (401) y una sesión con la versión nueva vuelve a entrar', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { version_token: 3 });

      const antigua = await pedirComo(cookies.secretaria);
      const vigente = await pedirComo(
        cookieDeUsuario({ id: esc.e.secretariaA.id, academiaId: A(), rol: 'SECRETARIA' }, AHORA_PRUEBAS, {}, 3),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(200);
    });

    it('criterio 1: una secretaria desactivada recibe 401 NO_AUTENTICADO', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { estado: 'INACTIVO' });

      const respuesta = await pedirComo(cookies.secretaria);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    });
  });

  describe('el orden de las comprobaciones: sesión → academia → cambio obligatorio → permiso → alcance → cuerpo → lectura', () => {
    it('criterio 1: la sesión va antes que todo: una cookie rota recibe 401 aunque A esté suspendida', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');

      const respuesta = await pedirComo('aq_sesion=no-es-un-token', {});

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    });

    it('criterio 1: el cambio pendiente va antes que el permiso: el entrenador con el cambio pendiente recibe CAMBIO_DE_CLAVE_OBLIGATORIO y no SIN_PERMISO', async () => {
      await actualizarUsuario(A(), esc.e.entrenadorA.id, { debe_cambiar_clave: true });

      const respuesta = await pedirComo(cookies.entrenador, {});

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
    });

    it('criterio 1: la academia suspendida va antes que el cambio pendiente y que el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), alumno.usuarioId, { debe_cambiar_clave: true });

      for (const rol of ['alumno', 'entrenador'] as const) {
        const respuesta = await pedirComo(cookies[rol], { pagina: 0 });

        expect([respuesta.status, codigoDe(respuesta)], rol).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      }
    });
  });

  describe('GET, PUT, PATCH, DELETE y HEAD responden 404 como una ruta inexistente', () => {
    it.each(['GET', 'PUT', 'PATCH', 'DELETE'])(
      'criterio 1: %s sobre /api/alumnos/lista responde 404 NO_ENCONTRADO, con el mismo texto que una ruta inexistente, con y sin cuerpo, para el administrador y el entrenador',
      async (metodo) => {
        const antes = await instantanea();

        for (const cookie of [cookies.admin, cookies.secretaria, cookies.entrenador, cookies.alumno]) {
          const inexistente = await pedirCrudo(ctx.app, metodo, '/api/ruta-que-no-existe-025', { cookie });

          for (const cuerpo of [undefined, {}, { texto: 'Diego' }]) {
            const respuesta = await pedirCrudo(ctx.app, metodo, RUTA_LISTA, { cookie, cuerpo });

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${metodo} ${RUTA_LISTA}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([404, 'NO_ENCONTRADO']);
            expect(respuesta.texto, `${metodo} ${RUTA_LISTA}`).toBe(inexistente.texto);
          }
        }

        expect(await instantanea()).toEqual(antes);
      },
    );

    it('criterio 1: HEAD sobre /api/alumnos/lista responde 404 sin cuerpo y sin leer las tablas del negocio, con la sesión del personal y con la del entrenador; sin sesión responde lo mismo que otra ruta sin HEAD', async () => {
      const TABLAS =
        /\b(alumnos|matriculas|matricula_horarios|horarios_con_clase|asistencias|inasistencias|configuraciones|pagos|planes|clases|fichas_medicas|apoderados)\b/i;

      for (const [nombre, cookie] of [
        ['administrador', cookies.admin],
        ['secretaria', cookies.secretaria],
        ['entrenador', cookies.entrenador],
        ['sin sesión', undefined],
      ] as const) {
        const { resultado, sentencias } = await grabarSentencias(() =>
          pedirCrudo(ctx.app, 'HEAD', RUTA_LISTA, { cookie }),
        );

        if (cookie === undefined) {
          const delCarnet = await pedirCrudo(ctx.app, 'HEAD', RUTA_MI_CARNET);
          expect([resultado.status, resultado.texto], nombre).toEqual([delCarnet.status, delCarnet.texto]);
        } else {
          expect([resultado.status, resultado.texto], nombre).toEqual([404, '']);
        }
        expect(
          sentencias.filter((sentencia) => TABLAS.test(sentencia) && !/\b(usuarios|academias)\b/i.test(sentencia)),
          `${nombre}: HEAD no lee las tablas del negocio`,
        ).toEqual([]);
      }
      // Un POST sigue funcionando después de los HEAD.
      expect((await pedirComo(cookies.secretaria)).status).toBe(200);
    });
  });

  describe('la matriz de permisos no cambia', () => {
    it('criterio 1: VER_CARNET sigue siendo ADMIN: TODO, SECRETARIA: TODO y ALUMNO: PROPIO, sin celda para ENTRENADOR', () => {
      expect(MATRIZ_PERMISOS['VER_CARNET']).toEqual({ ADMIN: 'TODO', SECRETARIA: 'TODO', ALUMNO: 'PROPIO' });
      expect(puede('ADMIN', 'VER_CARNET')).toBe(true);
      expect(puede('SECRETARIA', 'VER_CARNET')).toBe(true);
      expect(puede('ENTRENADOR', 'VER_CARNET')).toBe(false);
    });
  });

  it('criterio 1 (control): la lista que ve el administrador y la de la secretaria son la misma', async () => {
    const delAdministrador = await pedirComo(cookies.admin);
    const deLaSecretaria = await pedirComo(cookies.secretaria);

    expect(idsDeLaLista(delAdministrador)).toEqual(idsDeLaLista(deLaSecretaria));
    expect(delAdministrador.texto).toBe(deLaSecretaria.texto);
  });
});
