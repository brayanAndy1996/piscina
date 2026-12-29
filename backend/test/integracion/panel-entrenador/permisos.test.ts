// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 1 y 2; D-43, punto 16): la ficha pasa al alcance `DATOS_LIMITADOS` y la de un alumno de otro entrenador, a 200 con `clases: []` (se suma ese caso). No se quitó ni se cambió ninguna comprobación).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet, RUTA_MI_CARNET } from '../../utilidades/escenario-carnet';
import {
  AHORA_012,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaFichaDelPersonal,
  rutaMiAlumno,
  rutaMiAsistencia,
  RUTAS_DEL_ENTRENADOR,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { camposConError, codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  actualizarUsuario,
  cookieDeAcademia,
  cookieDeUsuario,
  fijarEstadoDeAcademia,
  iniciarSesionAcademia,
  leerUsuario,
  pedir,
} from '../../utilidades/usuarios';

// Criterio 4 (crítico, sección 2.1, D-29): `GET /api/mi-horario` y `GET /api/mis-alumnos/{id}` llevan `@Permiso('VER_FICHA_ALUMNO')` y exigen el alcance del entrenador (desde la 041a, `DATOS_LIMITADOS`); `GET /api/mis-alumnos/{id}/asistencias` lleva `@Permiso('VER_REPORTES_ASISTENCIA')` y exige `SUS_CLASES` (DT-2). `ADMIN` y `SECRETARIA` reciben 403 `SIN_PERMISO` (su alcance es `TODO`); `ALUMNO`, 403
// `SIN_PERMISO`. Sin sesión, o con solo la del Superadmin, 401 `NO_AUTENTICADO` (D-29). Con el cambio de contraseña pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`. Una sesión invalidada (se subió `version_token`) responde 401. Con la academia suspendida, lo mismo que `GET /api/mi-panel`. Orden: sesión → academia → cambio obligatorio → permiso → alcance → `mes` (criterio 19)
// → alumno del entrenador.
// Criterio 6 (crítico, sección 2.1): con la sesión de E1 y el id de un alumno suyo, las rutas del personal siguen en 403 `SIN_PERMISO`: `GET /api/alumnos/{id}/carnet`, `/carnet/pdf`, `/asistencias`, `/horario`, `/renovacion` y `/ficha`, `POST /api/alumnos/buscar`, `GET /api/mensualidades?alumnoId={id}`, `GET /api/clases`, `GET /api/clases/ocupacion`, `GET /api/mi-panel` y `GET /api/mi-carnet`.
// Lecturas estrictas elegidas: «lo mismo que GET /api/mi-panel» es el mismo estado y el mismo cuerpo con la misma cookie (y, como control, lo mismo que `GET /api/mi-carnet`); los rechazos no escriben ni auditan nada (instantánea de todas las tablas de A y de B); el rol se lee de la base en cada petición; el alcance va antes que el `mes` y que el alumno (el personal con un `mes` inválido
// o con el id de un alumno que no existe recibe 403, no 400 ni 404) y el `mes` va antes que el alumno (E1 con un `mes` inválido y un id que no existe recibe 400, no 404).

describe('permisos y orden de las respuestas de acceso de las rutas del entrenador (criterios 4 y 6)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let cuentaDeAlumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'PermisosZq' });
    cuentaDeAlumno = alumno;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
  const cookieDe = (rol: Rol): string =>
    rol === 'alumno' ? cuentaDeAlumno.cookie : rol === 'entrenador' ? sesiones.e1 : sesiones[rol];
  const pedirRuta = (ruta: string, cookie?: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  describe.each(RUTAS_DEL_ENTRENADOR)('$nombre', ({ ruta: armar }) => {
    const ruta = () => armar(alumno.alumnoId);

    it('E1 pasa el permiso y el alcance con un alumno suyo: 200', async () => {
      const respuesta = await pedirRuta(ruta(), sesiones.e1);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    });

    it.each(['admin', 'secretaria', 'alumno'] as const)(
      'el rol %s recibe 403 SIN_PERMISO (con el id de un alumno, con uno que no existe, con ids en la consulta y con un mes inválido), sin escribir ni auditar',
      async (rol) => {
        const antes = await instantanea();

        for (const camino of [
          ruta(),
          armar(randomUUID()),
          armar('no-es-un-uuid'),
          `${ruta()}${ruta().includes('?') ? '&' : '?'}entrenadorId=${esc.E1.id}&alumnoId=${alumno.alumnoId}`,
          `${rutaMiAsistencia(alumno.alumnoId)}?mes=no-es-un-mes`,
        ]) {
          const respuesta = await pedirRuta(camino, cookieDe(rol));

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}: ${respuesta.texto.slice(0, 200)}`).toEqual(
            [403, 'SIN_PERMISO'],
          );
          expect(respuesta.texto, 'ni un dato del alumno en el rechazo').not.toContain(alumno.dni);
          expect(respuesta.texto, 'ni su apellido').not.toContain('PermisosZq');
        }

        expect(await instantanea()).toEqual(antes);
      },
    );

    it('sin sesión, 401 NO_AUTENTICADO (también con un mes inválido); el Superadmin y una cookie rota también reciben 401', async () => {
      const respuestas = [
        await pedirRuta(ruta()),
        await pedirRuta(`${rutaMiAsistencia(alumno.alumnoId)}?mes=no-es-un-mes`),
        await pedirRuta(ruta(), cookieDeSesion(esc.e.superadmin, AHORA_012)),
        await pedirRuta(ruta(), 'aq_sesion=no-es-un-token'),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
    });

    it('con el cambio de contraseña pendiente (primer ingreso), 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el mes y el alumno, para E1 y para quien no tiene permiso', async () => {
      await actualizarUsuario(A(), esc.E1.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.e.adminA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), alumno.usuarioId, { debe_cambiar_clave: true });

      for (const rol of ['entrenador', 'secretaria', 'admin', 'alumno'] as const) {
        for (const camino of [ruta(), armar(randomUUID()), `${rutaMiAsistencia(alumno.alumnoId)}?mes=no-es-un-mes`]) {
          const respuesta = await pedirRuta(camino, cookieDe(rol));

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}`).toEqual([
            403,
            'CAMBIO_DE_CLAVE_OBLIGATORIO',
          ]);
        }
      }
    });

    it('con la academia suspendida responde lo mismo que GET /api/mi-panel (y que GET /api/mi-carnet), antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.E1.id, { debe_cambiar_clave: true });

      for (const rol of ['entrenador', 'admin', 'secretaria', 'alumno'] as const) {
        const delPanel = await pedirRuta('/api/mi-panel', cookieDe(rol));
        const delCarnet = await pedirRuta(RUTA_MI_CARNET, cookieDe(rol));
        const respuesta = await pedirRuta(ruta(), cookieDe(rol));

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([delCarnet.status, delCarnet.texto], `control con /api/mi-carnet: ${rol}`).toEqual([
          delPanel.status,
          delPanel.texto,
        ]);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('el rol se lee de la base en cada petición: E1 que pasa a SECRETARIA pierde el panel al instante y, al volver a ENTRENADOR, lo recupera', async () => {
      await actualizarUsuario(A(), esc.E1.id, { rol: 'SECRETARIA' });
      const comoSecretaria = await pedirRuta(ruta(), sesiones.e1);
      await actualizarUsuario(A(), esc.E1.id, { rol: 'ENTRENADOR' });
      const deNuevoEntrenador = await pedirRuta(ruta(), sesiones.e1);

      expect([comoSecretaria.status, codigoDe(comoSecretaria)]).toEqual([403, 'SIN_PERMISO']);
      expect(deNuevoEntrenador.status, deNuevoEntrenador.texto.slice(0, 200)).toBe(200);
    });

    it('subir la versión del token en la base (otro dispositivo, otra clave) deja sin valor la sesión anterior: 401, y una sesión con la versión nueva vuelve a entrar', async () => {
      await actualizarUsuario(A(), esc.E1.id, { version_token: 3 });

      const antigua = await pedirRuta(ruta(), sesiones.e1);
      const vigente = await pedirRuta(
        ruta(),
        cookieDeUsuario({ id: esc.E1.id, academiaId: A(), rol: 'ENTRENADOR' }, AHORA_012, {}, 3),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(200);
    });

    it('un entrenador desactivado recibe 401 NO_AUTENTICADO', async () => {
      await actualizarUsuario(A(), esc.E1.id, { estado: 'INACTIVO' });

      const respuesta = await pedirRuta(ruta(), sesiones.e1);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    });
  });

  describe('el orden de las comprobaciones: sesión → academia → cambio obligatorio → permiso → alcance → mes → alumno del entrenador', () => {
    it('el alcance va antes que el mes y que el alumno: el personal y el alumno con un mes inválido o con un id que no existe reciben 403 SIN_PERMISO y no 400 ni 404', async () => {
      for (const rol of ['admin', 'secretaria', 'alumno'] as const) {
        for (const mes of ['no-es-un-mes', '2026-13', '2030-01', '1999-12', '2026-09']) {
          const respuesta = await pedirRuta(`${rutaMiAsistencia(randomUUID())}?mes=${mes}`, cookieDe(rol));

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${mes}`).toEqual([403, 'SIN_PERMISO']);
        }
      }
    });

    it('el mes va antes que el alumno: E1 con un mes inválido recibe 400 SOLICITUD_INVALIDA con el campo `mes`, aunque el alumno no exista, no sea suyo o no sea un UUID', async () => {
      const deOtroEntrenador = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id] });

      for (const id of [alumno.alumnoId, randomUUID(), 'no-es-un-uuid', deOtroEntrenador.alumnoId]) {
        for (const mes of [
          'no-es-un-mes',
          '2026-13',
          '2026-09',
          '2026-12',
          '2030-01',
          '1999-12',
          '202611',
          '2026-11-01',
        ]) {
          const respuesta = await pedirRuta(`${rutaMiAsistencia(id)}?mes=${mes}`, sesiones.e1);

          expect([respuesta.status, codigoDe(respuesta)], `${id} ${mes}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            400,
            'SOLICITUD_INVALIDA',
          ]);
          expect(camposConError(respuesta), `${id} ${mes}`).toContain('mes');
        }
      }
    });

    it('con un mes válido, el alumno que no existe, no es suyo o no es un UUID es 404 NO_ENCONTRADO', async () => {
      const deOtroEntrenador = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id] });

      for (const id of [randomUUID(), 'no-es-un-uuid', deOtroEntrenador.alumnoId]) {
        for (const mes of ['2026-11', '2026-10']) {
          const respuesta = await pedirRuta(`${rutaMiAsistencia(id)}?mes=${mes}`, sesiones.e1);

          expect([respuesta.status, codigoDe(respuesta)], `${id} ${mes}`).toEqual([404, 'NO_ENCONTRADO']);
        }
      }
    });

    it('el cambio pendiente va antes que el alcance y el mes: la secretaria con el cambio pendiente recibe CAMBIO_DE_CLAVE_OBLIGATORIO y no SIN_PERMISO', async () => {
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });

      const respuesta = await pedirRuta(`${rutaMiAsistencia(alumno.alumnoId)}?mes=no-es-un-mes`, sesiones.secretaria);

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'CAMBIO_DE_CLAVE_OBLIGATORIO']);
    });

    it('la sesión va antes que todo: una cookie de un usuario que ya no existe recibe 401 aunque la academia esté suspendida', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');

      const respuesta = await pedirRuta(RUTA_MI_HORARIO, 'aq_sesion=no-es-un-token');

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    });
  });

  describe('la clave restablecida por el administrador', () => {
    it('la sesión anterior de E1 responde 401; con la clave restablecida se entra con el DNI, las rutas exigen el cambio (403) y, hecho el cambio, responden 200', async () => {
      const restablecer = await ctx.http.post(
        `/api/usuarios/${esc.E1.id}/restablecer-clave`,
        {},
        { cookie: sesiones.admin },
      );
      expect(restablecer.status, restablecer.texto.slice(0, 300)).toBeLessThan(300);
      const fila = await leerUsuario(A(), esc.E1.id);
      expect(fila?.debe_cambiar_clave, 'la clave restablecida exige el cambio').toBe(true);
      expect(fila?.version_token, 'restablecer sube la versión del token').toBeGreaterThan(0);
      const rutas = [RUTA_MI_HORARIO, rutaMiAlumno(alumno.alumnoId), rutaMiAsistencia(alumno.alumnoId)];

      for (const ruta of rutas) {
        const antigua = await pedirRuta(ruta, sesiones.e1);
        expect([antigua.status, codigoDe(antigua)], `${ruta}: la sesión anterior`).toEqual([401, 'NO_AUTENTICADO']);
      }

      const nueva = await iniciarSesionAcademia(ctx.app, 'academia-a', { usuario: esc.E1.dni, clave: esc.E1.dni });
      for (const ruta of rutas) {
        const pendiente = await pedirRuta(ruta, nueva);
        expect([pendiente.status, codigoDe(pendiente)], `${ruta}: con el cambio pendiente`).toEqual([
          403,
          'CAMBIO_DE_CLAVE_OBLIGATORIO',
        ]);
      }

      const cambio = await pedir(ctx.app, 'post', '/api/sesion/clave', {
        cookie: nueva,
        cuerpo: { claveActual: esc.E1.dni, claveNueva: 'Una-Clave-Nueva-2026' },
      });
      expect(cambio.status).toBe(200);
      const despues = (cookieDeAcademia(cambio.headers) ?? '').split(';')[0] ?? '';
      expect(despues, 'el cambio de clave deja la cookie nueva').not.toBe('');
      for (const ruta of rutas) {
        const respuesta = await pedirRuta(ruta, despues);
        expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
      }
    });
  });

  describe('con el alumno de otro entrenador (041a)', () => {
    it('E1 pasa el permiso y el alcance de la ficha, sin clases, y su asistencia sigue en 404', async () => {
      const deOtro = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id] });

      const ficha = await pedirRuta(rutaMiAlumno(deOtro.alumnoId), sesiones.e1);
      const asistencia = await pedirRuta(rutaMiAsistencia(deOtro.alumnoId), sesiones.e1);

      expect(ficha.status, ficha.texto.slice(0, 300)).toBe(200);
      expect(ficha.body?.['clases']).toEqual([]);
      expect([asistencia.status, codigoDe(asistencia)]).toEqual([404, 'NO_ENCONTRADO']);
    });
  });

  describe('las rutas del personal siguen cerradas para el entrenador (criterio 6)', () => {
    const delPersonal = (id: string): [string, string, unknown?][] => [
      ['GET', `/api/alumnos/${id}/carnet`],
      ['GET', `/api/alumnos/${id}/carnet/pdf`],
      ['GET', `/api/alumnos/${id}/asistencias`],
      ['GET', `/api/alumnos/${id}/asistencias?mes=2026-11`],
      ['GET', `/api/alumnos/${id}/horario`],
      ['GET', `/api/alumnos/${id}/renovacion`],
      ['GET', rutaFichaDelPersonal(id)],
      ['POST', '/api/alumnos/buscar', { texto: 'PermisosZq' }],
      ['GET', `/api/mensualidades?alumnoId=${id}`],
      ['GET', '/api/clases'],
      ['GET', '/api/clases/ocupacion'],
      ['GET', '/api/mi-panel'],
      ['GET', RUTA_MI_CARNET],
    ];

    it('con el id de un alumno suyo, cada ruta responde 403 SIN_PERMISO, no cambia ninguna fila y no trae datos del alumno', async () => {
      const antes = await instantanea();

      for (const [metodo, ruta, cuerpo] of delPersonal(alumno.alumnoId)) {
        const respuesta = await pedirCrudo(ctx.app, metodo, ruta, { cookie: sesiones.e1, cuerpo });

        expect([respuesta.status, codigoDe(respuesta)], `${metodo} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          403,
          'SIN_PERMISO',
        ]);
        expect(respuesta.texto, `${metodo} ${ruta}`).not.toContain('PermisosZq');
        expect(respuesta.texto, `${metodo} ${ruta}`).not.toContain(alumno.dni);
      }

      expect(await instantanea()).toEqual(antes);
    });

    it('con el id de un alumno de otro entrenador, que no existe o que no es un UUID, también 403 SIN_PERMISO (el 404 no delata nada)', async () => {
      const deOtro = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id] });

      for (const id of [deOtro.alumnoId, randomUUID(), 'no-es-un-uuid']) {
        for (const [metodo, ruta, cuerpo] of delPersonal(id)) {
          const respuesta = await pedirCrudo(ctx.app, metodo, ruta, { cookie: sesiones.e1, cuerpo });

          expect([respuesta.status, codigoDe(respuesta)], `${metodo} ${ruta}`).toEqual([403, 'SIN_PERMISO']);
        }
      }
    });
  });
});
