// spec: 041-entrenador-aprobaciones (pruebas protegidas)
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
  cuerpoRecomendacion,
} from '../../utilidades/escenario-evaluaciones';
import { camposConError, codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import {
  cuerpoComentario,
  cuerpoMotivo,
  insertarComentario,
  insertarPropuestaEvaluacion,
  rutaAnulacionDe,
  rutaAprobacionDe,
  RUTA_APROBACIONES,
  RUTA_MIS_PROPUESTAS,
  rutaMisComentarios,
  rutaEvaluacion,
  rutaRecomendar,
  rutaRechazoDe,
} from '../../utilidades/propuestas-041';
import { exigirRutas, permisoDeLaRuta, RUTAS_NUEVAS_041 } from '../../utilidades/propuestas-041-d';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 24 de la 041a (crítico, sección 2.1, D-29): la bandeja y todas las resoluciones piden `APROBAR_PROPUESTAS` (`ADMIN` y `SECRETARIA`; `ENTRENADOR` y `ALUMNO`, 403; sin sesión o con la del
// Superadmin, 401); las escrituras del entrenador piden `EDITAR_RENDIMIENTO` (`ADMIN` y `SECRETARIA`, 403). Orden: sesión → academia → cambio de clave → permiso → celda → cuerpo → recurso. Nadie,
// tampoco el administrador, cambia el contenido al aprobar: un campo de más es 400.

type Rol = 'admin' | 'secretaria' | 'entrenador' | 'alumno';
const ROLES: readonly Rol[] = ['admin', 'secretaria', 'entrenador', 'alumno'];

interface Caso {
  nombre: string;
  metodo: 'GET' | 'POST' | 'PUT';
  /** El recurso real de la dirección; `ids` da la ruta con un id que se pida. */
  recurso: 'evaluacion' | 'comentario' | 'confirmado' | 'alumno' | 'ninguno';
  ruta: (id: string) => string;
  cuerpo?: () => unknown;
  cuerpoInvalido?: unknown;
}

const DE_RECEPCION: readonly Caso[] = [
  { nombre: 'GET /api/aprobaciones', metodo: 'GET', recurso: 'ninguno', ruta: () => RUTA_APROBACIONES },
  {
    nombre: 'aprobar una evaluación',
    metodo: 'POST',
    recurso: 'evaluacion',
    ruta: (id) => rutaAprobacionDe('evaluaciones', id),
    cuerpo: () => ({}),
    cuerpoInvalido: { observaciones: 'Cambiada' },
  },
  {
    nombre: 'rechazar una evaluación',
    metodo: 'POST',
    recurso: 'evaluacion',
    ruta: (id) => rutaRechazoDe('evaluaciones', id),
    cuerpo: () => cuerpoMotivo(),
    cuerpoInvalido: {},
  },
  {
    nombre: 'aprobar un comentario',
    metodo: 'POST',
    recurso: 'comentario',
    ruta: (id) => rutaAprobacionDe('comentarios', id),
    cuerpo: () => ({}),
    cuerpoInvalido: { texto: 'Cambiado' },
  },
  {
    nombre: 'rechazar un comentario',
    metodo: 'POST',
    recurso: 'comentario',
    ruta: (id) => rutaRechazoDe('comentarios', id),
    cuerpo: () => cuerpoMotivo(),
    cuerpoInvalido: {},
  },
  {
    nombre: 'anular un comentario',
    metodo: 'POST',
    recurso: 'confirmado',
    ruta: rutaAnulacionDe,
    cuerpo: () => cuerpoMotivo(),
    cuerpoInvalido: {},
  },
];

const DEL_ENTRENADOR: readonly Caso[] = [
  { nombre: 'GET /api/mis-propuestas', metodo: 'GET', recurso: 'ninguno', ruta: () => RUTA_MIS_PROPUESTAS },
  { nombre: 'GET comentarios del alumno', metodo: 'GET', recurso: 'alumno', ruta: rutaMisComentarios },
  {
    nombre: 'POST un comentario',
    metodo: 'POST',
    recurso: 'alumno',
    ruta: rutaMisComentarios,
    cuerpo: () => cuerpoComentario(),
    cuerpoInvalido: { texto: 'a' },
  },
  {
    nombre: 'PUT la evaluación',
    metodo: 'PUT',
    recurso: 'alumno',
    ruta: rutaEvaluacion,
    cuerpo: () => cuerpoEvaluacion(),
    cuerpoInvalido: { mes: 'no-es-un-mes' },
  },
  {
    nombre: 'POST la recomendación de nivel',
    metodo: 'POST',
    recurso: 'alumno',
    ruta: rutaRecomendar,
    cuerpo: () => cuerpoRecomendacion(),
    cuerpoInvalido: { nivelPropuesto: 'EXPERTO' },
  },
];

describe('permisos y orden de los rechazos de las aprobaciones (criterio 24 de la 041a)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let ids: Record<Caso['recurso'], string>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Pia', apellidos: 'PermisosAprobarZq' });
    const deE1 = { academiaId: esc.e.A.id, alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id };
    ids = {
      evaluacion: await insertarPropuestaEvaluacion(deE1),
      comentario: await insertarComentario(deE1),
      confirmado: await insertarComentario({ ...deE1, estado: 'CONFIRMADA' }),
      alumno: alumno.alumnoId,
      ninguno: '',
    };
    await crearRecomendacionPendiente(esc.e.A.id, { alumnoId: alumno.alumnoId, entrenadorId: esc.E1.id });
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
  const exigir = () => exigirRutas(ctx.app, RUTAS_NUEVAS_041);
  const caminos = (caso: Caso): string[] =>
    caso.recurso === 'ninguno'
      ? [caso.ruta('')]
      : [caso.ruta(ids[caso.recurso]), caso.ruta(randomUUID()), caso.ruta('no-es-un-uuid')];
  const pedir = (caso: Caso, ruta: string, cookie: string | undefined, cuerpo: unknown = caso.cuerpo?.()) =>
    pedirCrudo(ctx.app, caso.metodo, ruta, { cookie, cuerpo: caso.metodo === 'GET' ? undefined : cuerpo });

  it.each(RUTAS_NUEVAS_041.filter(([, ruta]) => ruta.startsWith('/api/aprobaciones')))(
    '%s %s pide APROBAR_PROPUESTAS',
    (metodo, ruta) => {
      expect(permisoDeLaRuta(ctx.app, metodo, ruta)).toBe('APROBAR_PROPUESTAS');
    },
  );

  it.each(RUTAS_NUEVAS_041.filter(([, , permiso]) => permiso === 'EDITAR_RENDIMIENTO'))(
    '%s %s pide EDITAR_RENDIMIENTO',
    (metodo, ruta) => {
      expect(permisoDeLaRuta(ctx.app, metodo, ruta)).toBe('EDITAR_RENDIMIENTO');
    },
  );

  describe.each([
    ['de la bandeja y las resoluciones', DE_RECEPCION, ['admin', 'secretaria'] as readonly Rol[]],
    ['del entrenador', DEL_ENTRENADOR, ['entrenador'] as readonly Rol[]],
  ] as const)('las rutas %s', (_grupo, casos, permitidos) => {
    const sinPermiso = ROLES.filter((rol) => !permitidos.includes(rol));

    it.each(casos)(
      '$nombre: cada rol sin permiso recibe 403 SIN_PERMISO, también con ids y cuerpos que no sirven, sin escribir ni auditar',
      async (caso) => {
        exigir();
        const antes = await instantanea();

        for (const rol of sinPermiso) {
          for (const camino of caminos(caso)) {
            for (const cuerpo of caso.cuerpo === undefined ? [undefined] : [caso.cuerpo(), caso.cuerpoInvalido]) {
              const respuesta = await pedir(caso, camino, cookieDe(rol), cuerpo);

              expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}`).toEqual([403, 'SIN_PERMISO']);
              expect(respuesta.texto).not.toContain('PermisosAprobarZq');
            }
          }
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each(casos)(
      '$nombre: sin sesión, con la del Superadmin o con una cookie rota es 401 NO_AUTENTICADO',
      async (caso) => {
        exigir();
        const antes = await instantanea();

        for (const cookie of [undefined, cookieDeSesion(esc.e.superadmin, AHORA_012), 'aq_sesion=no-es-un-token']) {
          for (const camino of caminos(caso)) {
            const respuesta = await pedir(caso, camino, cookie);

            expect([respuesta.status, codigoDe(respuesta)], camino).toEqual([401, 'NO_AUTENTICADO']);
          }
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each(casos)(
      '$nombre: con el cambio de clave pendiente es 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que el permiso, el cuerpo y el recurso',
      async (caso) => {
        exigir();
        for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol), { debe_cambiar_clave: true });
        const antes = await instantanea();

        for (const rol of ROLES) {
          for (const camino of caminos(caso)) {
            const respuesta = await pedir(caso, camino, cookieDe(rol), caso.cuerpoInvalido);

            expect([respuesta.status, codigoDe(respuesta)], `${rol} ${camino}`).toEqual([
              403,
              'CAMBIO_DE_CLAVE_OBLIGATORIO',
            ]);
          }
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each(casos)(
      '$nombre: con la academia suspendida es 403 ACADEMIA_SUSPENDIDA antes que el cambio de clave y el permiso',
      async (caso) => {
        exigir();
        await fijarEstadoDeAcademia(A(), 'SUSPENDIDA');
        for (const rol of ROLES) await actualizarUsuario(A(), usuarioDe(rol), { debe_cambiar_clave: true });
        const antes = await instantanea();

        for (const rol of ROLES) {
          const respuesta = await pedir(caso, caminos(caso)[0] as string, cookieDe(rol), caso.cuerpoInvalido);

          expect([respuesta.status, codigoDe(respuesta)], rol).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
        }
        expect(await instantanea()).toEqual(antes);
      },
    );
  });

  describe('el cuerpo va antes que el recurso y nadie cambia el contenido al aprobar', () => {
    const conCuerpo = DE_RECEPCION.filter((caso) => caso.cuerpo !== undefined);

    it.each(conCuerpo)(
      '$nombre: un cuerpo inválido es 400 SOLICITUD_INVALIDA, con un id real o con uno que no existe, sin escribir',
      async (caso) => {
        exigir();
        const antes = await instantanea();

        for (const rol of ['admin', 'secretaria'] as const) {
          for (const camino of caminos(caso)) {
            const respuesta = await pedir(caso, camino, cookieDe(rol), caso.cuerpoInvalido);

            expect(
              [respuesta.status, codigoDe(respuesta)],
              `${rol} ${camino}: ${respuesta.texto.slice(0, 200)}`,
            ).toEqual([400, 'SOLICITUD_INVALIDA']);
          }
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each(conCuerpo)(
      '$nombre: un campo de más, también del administrador, es 400 y la propuesta queda como estaba',
      async (caso) => {
        exigir();
        const antes = await instantanea();
        const valido = caso.cuerpo!() as Record<string, unknown>;

        for (const demas of [
          { crol: 'AVANZADO' },
          { observaciones: 'Otra' },
          { texto: 'Otro texto' },
          { evaluacion: { crol: 'AVANZADO' } },
          { estado: 'CONFIRMADA' },
          { academiaId: esc.e.B.id },
        ]) {
          const respuesta = await pedir(caso, caso.ruta(ids[caso.recurso]), sesiones.admin, { ...valido, ...demas });

          expect([respuesta.status, codigoDe(respuesta)], JSON.stringify(demas)).toEqual([400, 'SOLICITUD_INVALIDA']);
        }
        expect(await instantanea()).toEqual(antes);
      },
    );

    it.each(['evaluaciones', 'comentarios'] as const)('aprobar (%s) acepta un pedido sin cuerpo', async (coleccion) => {
      const id = coleccion === 'evaluaciones' ? ids.evaluacion : ids.comentario;

      const respuesta = await pedirCrudo(ctx.app, 'POST', rutaAprobacionDe(coleccion, id), { cookie: sesiones.admin });

      expect([respuesta.status, respuesta.body], respuesta.texto.slice(0, 300)).toEqual([
        200,
        { id, estado: 'CONFIRMADA' },
      ]);
    });

    it('rechazar sin motivo dice que el campo que falta es motivo', async () => {
      exigir();

      for (const coleccion of ['evaluaciones', 'comentarios'] as const) {
        const respuesta = await pedirCrudo(ctx.app, 'POST', rutaRechazoDe(coleccion, randomUUID()), {
          cookie: sesiones.secretaria,
          cuerpo: {},
        });

        expect(camposConError(respuesta), coleccion).toContain('motivo');
      }
    });
  });
});
