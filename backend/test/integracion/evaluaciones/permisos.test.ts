// spec: 013-evaluaciones-nivel (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 1, 2 y 24; D-43, punto 16): el alumno de otro entrenador deja de ser 404 (se suma ese caso); el 404 y el orden cuerpo-recurso se comprueban con `INACTIVO`, `CLIENTE` y un alumno de B).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_012,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import {
  crearRecomendacionPendiente,
  cuerpoEvaluacion,
  cuerpoRechazo,
  cuerpoRecomendacion,
  exigirFuncionalidadDe013,
  rutaAprobar,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaProgresoDelPersonal,
  rutaRechazar,
  rutaRecomendar,
  RUTA_BANDEJA,
  RUTA_MI_PROGRESO,
} from '../../utilidades/escenario-evaluaciones';
import { camposConError, codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, cookieDeUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 3 (crítico, sección 2.1, HU-21, D-29): cada ruta nueva para el rol que dice la matriz, con el orden de las respuestas sesión → academia → cambio obligatorio → permiso → alcance → cuerpo y parámetros → recurso. Sin sesión, o con solo la del Superadmin, 401 `NO_AUTENTICADO`; con
// el cambio de clave pendiente, 403 `CAMBIO_DE_CLAVE_OBLIGATORIO`; con la academia suspendida, lo mismo que `GET /api/mi-panel`. Además:
//   - `GET /api/mis-alumnos/{id}/evaluaciones`, `PUT …/evaluacion` y `POST …/recomendacion-nivel`: solo el `ENTRENADOR` (desde la 041a, con alcance `CON_APROBACION`); `ADMIN`, `SECRETARIA` y `ALUMNO`, 403 `SIN_PERMISO`;
//   - `GET /api/cambios-de-nivel`, `POST /api/cambios-de-nivel/{id}/aprobacion` y `.../rechazo`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`;
//   - `GET /api/alumnos/{id}/progreso`: `ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403 `SIN_PERMISO`;
//   - `GET /api/mi-panel/progreso`: solo el `ALUMNO`; `ADMIN`, `SECRETARIA` y `ENTRENADOR`, 403 `SIN_PERMISO`.
// Un 403 o un 401 no escribe nada ni deja auditoría.
// Lecturas estrictas elegidas: los rechazos no escriben ni auditan nada (instantánea de todas las tablas de A y de B, que incluye `evaluaciones`, `solicitudes_cambio_nivel` y `auditoria`); el rol se lee de la base en cada petición; el permiso y el alcance van antes que el cuerpo y que el recurso (quien no
// tiene permiso recibe 403 con un cuerpo inválido o con el id de un recurso que no existe, no 400 ni 404) y el cuerpo va antes que el recurso (quien sí tiene permiso, con un cuerpo inválido y un id que no existe, recibe 400, no 404); «lo mismo que `GET /api/mi-panel`» es el mismo estado y el mismo cuerpo con la misma cookie.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];

interface CasoDeRuta {
  nombre: string;
  metodo: 'GET' | 'PUT' | 'POST';
  /** El recurso de la dirección: un alumno, una recomendación o ninguno. */
  recurso: 'alumno' | 'solicitud' | 'ninguno';
  ruta: (id: string) => string;
  /** El cuerpo válido (ninguno en los `GET`) y uno inválido (para probar que el permiso va antes que el cuerpo). */
  cuerpo?: () => unknown;
  cuerpoInvalido?: unknown;
  permitidos: readonly Rol[];
  exito: number;
}

const CASOS: readonly CasoDeRuta[] = [
  {
    nombre: 'GET /api/mis-alumnos/{id}/evaluaciones',
    metodo: 'GET',
    recurso: 'alumno',
    ruta: rutaEvaluaciones,
    permitidos: ['entrenador'],
    exito: 200,
  },
  {
    nombre: 'PUT /api/mis-alumnos/{id}/evaluacion',
    metodo: 'PUT',
    recurso: 'alumno',
    ruta: rutaEvaluacion,
    cuerpo: () => cuerpoEvaluacion(),
    cuerpoInvalido: { mes: 'no-es-un-mes' },
    permitidos: ['entrenador'],
    exito: 200,
  },
  {
    nombre: 'POST /api/mis-alumnos/{id}/recomendacion-nivel',
    metodo: 'POST',
    recurso: 'alumno',
    ruta: rutaRecomendar,
    cuerpo: () => cuerpoRecomendacion(),
    cuerpoInvalido: { nivelPropuesto: 'EXPERTO' },
    permitidos: ['entrenador'],
    exito: 201,
  },
  {
    nombre: 'GET /api/cambios-de-nivel',
    metodo: 'GET',
    recurso: 'ninguno',
    ruta: () => RUTA_BANDEJA,
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
  {
    nombre: 'POST /api/cambios-de-nivel/{id}/aprobacion',
    metodo: 'POST',
    recurso: 'solicitud',
    ruta: rutaAprobar,
    cuerpo: () => ({}),
    cuerpoInvalido: { otraClave: 1 },
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
  {
    nombre: 'POST /api/cambios-de-nivel/{id}/rechazo',
    metodo: 'POST',
    recurso: 'solicitud',
    ruta: rutaRechazar,
    cuerpo: () => cuerpoRechazo(),
    cuerpoInvalido: {},
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
  {
    nombre: 'GET /api/alumnos/{id}/progreso',
    metodo: 'GET',
    recurso: 'alumno',
    ruta: rutaProgresoDelPersonal,
    permitidos: ['admin', 'secretaria'],
    exito: 200,
  },
  {
    nombre: 'GET /api/mi-panel/progreso',
    metodo: 'GET',
    recurso: 'ninguno',
    ruta: () => RUTA_MI_PROGRESO,
    permitidos: ['alumno'],
    exito: 200,
  },
];

describe('permisos y orden de las respuestas de acceso de las rutas nuevas (criterio 3)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let solicitudId = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'PermisosNuevosZq' });
    await exigirFuncionalidadDe013(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookieDe = (rol: Rol): string =>
    rol === 'alumno' ? alumno.cookie : rol === 'entrenador' ? sesiones.e1 : sesiones[rol];
  const usuarioDe = (rol: Rol): string =>
    rol === 'alumno'
      ? alumno.usuarioId
      : rol === 'entrenador'
        ? esc.E1.id
        : rol === 'admin'
          ? esc.e.adminA.id
          : esc.e.secretariaA.id;
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

  /** Un alumno de E1 con una recomendación pendiente: la recepción la puede aprobar o rechazar. */
  async function nuevaPendiente(): Promise<string> {
    const otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Rita', apellidos: 'ConPendienteZq' });
    return crearRecomendacionPendiente(A(), { alumnoId: otro.alumnoId, entrenadorId: esc.E1.id });
  }

  describe.each(CASOS)('$nombre', (caso) => {
    beforeEach(async () => {
      if (caso.recurso === 'solicitud') solicitudId = await nuevaPendiente();
    });

    const idReal = () => (caso.recurso === 'solicitud' ? solicitudId : alumno.alumnoId);
    const ruta = (id: string = idReal()) => caso.ruta(id);
    const pedirComo = (rol: Rol | undefined, camino: string, cuerpo?: unknown) =>
      pedirCrudo(ctx.app, caso.metodo, camino, {
        cookie: rol === undefined ? undefined : cookieDe(rol),
        cuerpo: caso.cuerpo === undefined ? undefined : (cuerpo ?? caso.cuerpo()),
      });
    const pedirConCookie = (cookie: string | undefined, camino: string) =>
      pedirCrudo(ctx.app, caso.metodo, camino, {
        cookie,
        cuerpo: caso.cuerpo === undefined ? undefined : caso.cuerpo(),
      });
    const CAMINOS_DE_PRUEBA = (): string[] =>
      caso.recurso === 'ninguno'
        ? [ruta(), `${ruta()}?entrenadorId=${esc.E1.id}&alumnoId=${alumno.alumnoId}`]
        : [
            ruta(),
            ruta(randomUUID()),
            ruta('no-es-un-uuid'),
            `${ruta()}?entrenadorId=${esc.E1.id}&alumnoId=${alumno.alumnoId}`,
          ];

    it.each(caso.permitidos)('el rol %s pasa el permiso y el alcance: responde con el estado de éxito', async (rol) => {
      const respuesta = await pedirComo(rol, ruta());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(caso.exito);
    });

    it('cada rol sin permiso recibe 403 SIN_PERMISO (con el recurso real, con uno que no existe, con ids en la consulta y con un cuerpo inválido), sin escribir ni auditar', async () => {
      const sinPermiso = ROLES.filter((rol) => !caso.permitidos.includes(rol));
      const antes = await instantanea();

      for (const rol of sinPermiso) {
        for (const camino of CAMINOS_DE_PRUEBA()) {
          for (const cuerpo of caso.cuerpo === undefined ? [undefined] : [caso.cuerpo(), caso.cuerpoInvalido]) {
            const respuesta = await pedirComo(rol, camino, cuerpo);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${camino}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([403, 'SIN_PERMISO']);
            expect(respuesta.texto, 'ni un dato del alumno en el rechazo').not.toContain(alumno.dni);
            expect(respuesta.texto, 'ni su apellido').not.toContain('PermisosNuevosZq');
          }
        }
      }

      expect(await instantanea()).toEqual(antes);
    });

    it('sin sesión, 401 NO_AUTENTICADO; el Superadmin y una cookie rota también reciben 401, y nada se escribe', async () => {
      const antes = await instantanea();
      const respuestas = [
        await pedirConCookie(undefined, ruta()),
        await pedirConCookie(cookieDeSesion(esc.e.superadmin, AHORA_012), ruta()),
        await pedirConCookie('aq_sesion=no-es-un-token', ruta()),
      ];

      for (const respuesta of respuestas) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([401, 'NO_AUTENTICADO']);
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('con el cambio de contraseña pendiente (primer ingreso), 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el recurso, para todos los roles, y nada se escribe', async () => {
      for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol), { debe_cambiar_clave: true });
      const antes = await instantanea();

      for (const rol of ROLES) {
        for (const camino of CAMINOS_DE_PRUEBA()) {
          const respuesta = await pedirComo(rol, camino, caso.cuerpoInvalido);

          expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}`).toEqual([
            403,
            'CAMBIO_DE_CLAVE_OBLIGATORIO',
          ]);
        }
      }
      expect(await instantanea()).toEqual(antes);
    });

    it('con la academia suspendida responde lo mismo que GET /api/mi-panel, antes que el cambio pendiente y el permiso', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
      await actualizarUsuario(A(), esc.e.secretariaA.id, { debe_cambiar_clave: true });
      await actualizarUsuario(A(), esc.E1.id, { debe_cambiar_clave: true });

      for (const rol of ROLES) {
        const delPanel = await pedirCrudo(ctx.app, 'GET', '/api/mi-panel', { cookie: cookieDe(rol) });
        const respuesta = await pedirComo(rol, ruta());

        expect([delPanel.status, codigoDe(delPanel)], `control: ${rol}`).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        expect([respuesta.status, respuesta.texto], rol).toEqual([delPanel.status, delPanel.texto]);
      }
    });

    it('subir la versión del token en la base deja sin valor la sesión anterior (401), y una sesión con la versión nueva vuelve a entrar', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { version_token: 3 });

      const antigua = await pedirComo(rol, ruta());
      const vigente = await pedirConCookie(
        cookieDeUsuario(
          {
            id: usuarioDe(rol),
            academiaId: A(),
            rol:
              rol === 'alumno'
                ? 'ALUMNO'
                : rol === 'entrenador'
                  ? 'ENTRENADOR'
                  : rol === 'admin'
                    ? 'ADMIN'
                    : 'SECRETARIA',
          },
          AHORA_012,
          {},
          3,
        ),
        ruta(),
      );

      expect([antigua.status, codigoDe(antigua)], 'la anterior').toEqual([401, 'NO_AUTENTICADO']);
      expect(vigente.status, `la nueva: ${vigente.texto.slice(0, 200)}`).toBe(caso.exito);
    });

    it('un usuario desactivado recibe 401 NO_AUTENTICADO', async () => {
      const rol = caso.permitidos[0] as Rol;
      await actualizarUsuario(A(), usuarioDe(rol), { estado: 'INACTIVO' });

      const respuesta = await pedirComo(rol, ruta());

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([401, 'NO_AUTENTICADO']);
    });
  });

  describe('el orden de las comprobaciones: permiso y alcance → cuerpo y parámetros → recurso', () => {
    it('el cuerpo va antes que el recurso: E1 con un cuerpo inválido y un alumno que no existe, no es visible o no es un UUID recibe 400 SOLICITUD_INVALIDA con el campo, no 404', async () => {
      const inactivo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });

      for (const id of [randomUUID(), inactivo.alumnoId]) {
        const evaluacion = await pedirCrudo(ctx.app, 'PUT', rutaEvaluacion(id), {
          cookie: sesiones.e1,
          cuerpo: cuerpoEvaluacion({ mes: 'no-es-un-mes' }),
        });
        const recomendacion = await pedirCrudo(ctx.app, 'POST', rutaRecomendar(id), {
          cookie: sesiones.e1,
          cuerpo: cuerpoRecomendacion({ nivelPropuesto: 'EXPERTO' }),
        });

        expect([evaluacion.status, codigoDe(evaluacion)], `PUT ${id}: ${evaluacion.texto.slice(0, 200)}`).toEqual([
          400,
          'SOLICITUD_INVALIDA',
        ]);
        expect(camposConError(evaluacion)).toContain('mes');
        expect(
          [recomendacion.status, codigoDe(recomendacion)],
          `POST ${id}: ${recomendacion.texto.slice(0, 200)}`,
        ).toEqual([400, 'SOLICITUD_INVALIDA']);
        expect(camposConError(recomendacion)).toContain('nivelPropuesto');
      }
    });

    it('el cuerpo va antes que el recurso en la resolución: la secretaria con un cuerpo inválido y una recomendación que no existe recibe 400, no 404', async () => {
      const rechazo = await pedirCrudo(ctx.app, 'POST', rutaRechazar(randomUUID()), {
        cookie: sesiones.secretaria,
        cuerpo: {},
      });
      const aprobacion = await pedirCrudo(ctx.app, 'POST', rutaAprobar(randomUUID()), {
        cookie: sesiones.secretaria,
        cuerpo: { otraClave: 1 },
      });

      expect([rechazo.status, codigoDe(rechazo)], rechazo.texto.slice(0, 200)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(rechazo)).toContain('motivo');
      expect([aprobacion.status, codigoDe(aprobacion)], aprobacion.texto.slice(0, 200)).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
    });

    it('con un cuerpo válido, un alumno que no existe, no es visible o no es un UUID, o una recomendación que no existe, es 404 NO_ENCONTRADO', async () => {
      const inactivo = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'INACTIVO' });
      const cliente = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], estadoDelAlumno: 'CLIENTE' });
      const deB = await crearAlumnoDe012(esc, { claseIds: [esc.e.lunesB.id], academia: 'B' });

      for (const id of [randomUUID(), 'no-es-un-uuid', inactivo.alumnoId, cliente.alumnoId, deB.alumnoId]) {
        const respuestas = [
          await pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(id), { cookie: sesiones.e1 }),
          await pedirCrudo(ctx.app, 'PUT', rutaEvaluacion(id), { cookie: sesiones.e1, cuerpo: cuerpoEvaluacion() }),
          await pedirCrudo(ctx.app, 'POST', rutaRecomendar(id), { cookie: sesiones.e1, cuerpo: cuerpoRecomendacion() }),
        ];
        for (const respuesta of respuestas) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }
      for (const id of [randomUUID(), 'no-es-un-uuid']) {
        const aprobacion = await pedirCrudo(ctx.app, 'POST', rutaAprobar(id), {
          cookie: sesiones.secretaria,
          cuerpo: {},
        });
        const rechazo = await pedirCrudo(ctx.app, 'POST', rutaRechazar(id), {
          cookie: sesiones.secretaria,
          cuerpo: cuerpoRechazo(),
        });
        const progreso = await pedirCrudo(ctx.app, 'GET', rutaProgresoDelPersonal(id), { cookie: sesiones.secretaria });

        for (const respuesta of [aprobacion, rechazo, progreso]) {
          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }
    });

    it('el alumno de otro entrenador pasa el alcance (041a): E1 lo consulta, le envía su evaluación y lo recomienda', async () => {
      const deOtroEntrenador = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id] });
      const id = deOtroEntrenador.alumnoId;

      const consulta = await pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(id), { cookie: sesiones.e1 });
      const evaluacion = await pedirCrudo(ctx.app, 'PUT', rutaEvaluacion(id), {
        cookie: sesiones.e1,
        cuerpo: cuerpoEvaluacion(),
      });
      const recomendacion = await pedirCrudo(ctx.app, 'POST', rutaRecomendar(id), {
        cookie: sesiones.e1,
        cuerpo: cuerpoRecomendacion(),
      });

      expect([consulta.status, evaluacion.status, recomendacion.status]).toEqual([200, 200, 201]);
    });

    it('la sesión va antes que todo: una cookie de un usuario que ya no existe recibe 401 aunque la academia esté suspendida', async () => {
      await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');

      for (const caso of CASOS) {
        const respuesta = await pedirCrudo(ctx.app, caso.metodo, caso.ruta(alumno.alumnoId), {
          cookie: 'aq_sesion=no-es-un-token',
          cuerpo: caso.cuerpo === undefined ? undefined : caso.cuerpo(),
        });

        expect([respuesta.status, codigoDe(respuesta)], caso.nombre).toEqual([401, 'NO_AUTENTICADO']);
      }
    });
  });
});
