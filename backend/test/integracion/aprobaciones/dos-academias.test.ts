// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { crearAlumnoDe012, rutaMiAsistencia } from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  rutaAprobar,
  rutaRechazar,
  solicitudesDe,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';
import {
  AHORA_012,
  anularComentario,
  aprobarPropuesta,
  buscarAlumnos,
  comentar,
  cuerpoMotivo,
  enviarEvaluacion,
  type Escenario041,
  insertarComentario,
  insertarPropuestaEvaluacion,
  leerBandeja,
  leerComentarios,
  leerMisPropuestas,
  leerPropuestas,
  recomendarNivel,
  rechazarPropuesta,
  rutaComentariosDelPersonal,
  rutaEvaluaciones,
  rutaMiAlumno,
  rutaMisComentarios,
  sembrarEscenario041,
  sesiones041,
} from '../../utilidades/propuestas-041';
import {
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// 041a, criterio 9 (crítico; D-23, D-28): la persona P es entrenadora en A y en B, y Q, alumna en las dos. Con la sesión de A, la búsqueda, la ficha, las
// propuestas y la bandeja no traen nada de B, y los ids de B son 404 y no escriben. Con la transacción de A, leer las dos tablas nuevas con ids de B no
// devuelve filas. Suspender B no cambia las respuestas de A.

const DNI_DE_P = '33000041';
const DNI_DE_Q = '33000042';

interface DeUnaAcademia {
  P: UsuarioDePrueba;
  Q: AlumnoDeAsistencia;
  claseDeP: string;
  evaluacionPendiente: string;
  comentarioPendiente: string;
  comentarioConfirmado: string;
  comentarioRechazado: string;
  nivel: string;
}

describe('la misma persona entrenadora y la misma alumna en dos academias (041a, criterio 9)', () => {
  let ctx: AppCarnet;
  let esc: Escenario041;
  let A: DeUnaAcademia;
  let B: DeUnaAcademia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });

  async function sembrarAcademia(lado: 'A' | 'B', claseIds: readonly string[], claseDeP: string, P: UsuarioDePrueba) {
    const academiaId = esc.e[lado].id;
    const Q = await crearAlumnoDe012(esc, {
      academia: lado,
      claseIds,
      dni: DNI_DE_Q,
      nombres: 'Quina',
      apellidos: 'DosacademiasZq',
      conApoderado: true,
    });
    await ejecutarComo(
      'propietario',
      'UPDATE fichas_medicas SET alergias = $3 WHERE academia_id = $1::uuid AND alumno_id = $2::uuid',
      [academiaId, Q.alumnoId, `ALERGIA-EN-${lado}`],
      { academiaId },
    );
    const padres = { alumnoId: Q.alumnoId, entrenadorId: P.id };
    const evaluacionPendiente = await insertarPropuestaEvaluacion({
      academiaId,
      ...padres,
      campos: { observaciones: `OBSERVACION-EN-${lado}` },
    });
    const comentario = (estado: 'PENDIENTE' | 'CONFIRMADA' | 'RECHAZADA', texto: string) =>
      insertarComentario({
        academiaId,
        ...padres,
        estado,
        texto,
        ...(estado === 'RECHAZADA' ? { motivoRechazo: `MOTIVO-EN-${lado}` } : {}),
      });
    const comentarioPendiente = await comentario('PENDIENTE', `PENDIENTE-EN-${lado}`);
    const comentarioConfirmado = await comentario('CONFIRMADA', `CONFIRMADO-EN-${lado}`);
    const comentarioRechazado = await comentario('RECHAZADA', `RECHAZADO-EN-${lado}`);
    const nivel = await crearRecomendacionPendiente(academiaId, padres, { motivo: `RECOMENDACION-EN-${lado}` });
    return {
      P,
      Q,
      claseDeP,
      evaluacionPendiente,
      comentarioPendiente,
      comentarioConfirmado,
      comentarioRechazado,
      nivel,
    };
  }

  beforeEach(async () => {
    esc = await sembrarEscenario041(ctx);
    const entrenadora = (academiaId: string) =>
      crearUsuarioDePrueba({
        academiaId,
        rol: 'ENTRENADOR',
        dni: DNI_DE_P,
        nombres: 'Paula',
        apellidos: 'DobleZq',
      });
    const enA = await entrenadora(esc.e.A.id);
    const enB = await entrenadora(esc.e.B.id);
    const clase = (academiaId: string, entrenadorId: string) =>
      crearClaseDePrueba(academiaId, entrenadorId, {
        nivel: 'AVANZADO',
        dia_semana: 5,
        hora_inicio: '19:00',
        aforo: 20,
      });
    const deEnA = await clase(esc.e.A.id, enA.id);
    const deEnB = await clase(esc.e.B.id, enB.id);
    // Q no es de las clases de P en A (está en la de E2), pero sí en la de P en B.
    A = await sembrarAcademia('A', [esc.c2.id], deEnA.id, enA);
    B = await sembrarAcademia('B', [deEnB.id], deEnB.id, enB);
    await crearEvaluacionSembrada(
      esc.e.B.id,
      { alumnoId: B.Q.alumnoId, entrenadorId: B.P.id },
      { observaciones: 'EVALUACION-CONFIRMADA-EN-B', mes: 10 },
    );
    ctx.reloj.fijar(AHORA_012);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cookieDeP = () => cookieDeUsuario({ id: A.P.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }, AHORA_012);
  const sesiones = () => sesiones041(ctx, esc);

  /** Todo lo que identifica a B: no puede salir en ninguna respuesta de A. */
  const deB = (): string[] => [
    '-EN-B',
    B.Q.alumnoId,
    B.Q.usuarioId,
    B.Q.matriculaId,
    B.P.id,
    B.claseDeP,
    B.evaluacionPendiente,
    B.comentarioPendiente,
    B.comentarioConfirmado,
    B.comentarioRechazado,
    B.nivel,
    esc.e.B.id,
    'Academia B',
    'academia-b',
  ];

  function sinNadaDeB(texto: string, contexto: string): void {
    for (const valor of deB()) expect(texto, `${contexto}: no puede aparecer «${valor}»`).not.toContain(valor);
  }

  /** Las lecturas de la entrenadora en A, con lo de A que tienen que traer. */
  const lecturasDeP = (): [string, () => Promise<{ status: number; texto: string }>, string][] => {
    const cookie = cookieDeP();
    return [
      ['búsqueda', () => buscarAlumnos(ctx, cookie, 'Dosacademias'), A.Q.alumnoId],
      ['ficha', () => pedirCrudo(ctx.app, 'GET', rutaMiAlumno(A.Q.alumnoId), { cookie }), 'ALERGIA-EN-A'],
      [
        'evaluaciones',
        () => pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(A.Q.alumnoId), { cookie }),
        'OBSERVACION-EN-A',
      ],
      [
        'comentarios',
        () => pedirCrudo(ctx.app, 'GET', rutaMisComentarios(A.Q.alumnoId), { cookie }),
        'CONFIRMADO-EN-A',
      ],
      ['mis propuestas', () => leerMisPropuestas(ctx, cookie), 'MOTIVO-EN-A'],
    ];
  };

  it('las dos cuentas de P y las dos de Q son distintas, con el mismo DNI y cada una en su academia', () => {
    expect(A.P.id).not.toBe(B.P.id);
    expect(A.P.dni).toBe(B.P.dni);
    expect(A.Q.alumnoId).not.toBe(B.Q.alumnoId);
    expect(A.Q.dni).toBe(B.Q.dni);
  });

  it('con la sesión de P en A, la búsqueda, la ficha, las evaluaciones, los comentarios y «Mis propuestas» traen lo de A y nada de B', async () => {
    for (const [nombre, pedir, propio] of lecturasDeP()) {
      const respuesta = await pedir();

      expect(respuesta.status, `${nombre}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      expect(respuesta.texto, `${nombre}: trae lo de A`).toContain(propio);
      sinNadaDeB(respuesta.texto, nombre);
    }
  });

  it.each([['admin'], ['secretaria']] as const)(
    'la bandeja de A (%s) trae las tres pendientes de A, sus totales solo cuentan las de A y no trae nada de B',
    async (quien) => {
      const respuesta = await leerBandeja(ctx, sesiones()[quien]);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const cuerpo = respuesta.body as unknown as { pendientes: { id: string }[]; totales: Record<string, number> };
      expect(cuerpo.pendientes.map((fila) => fila.id).sort()).toEqual(
        [A.evaluacionPendiente, A.comentarioPendiente, A.nivel].sort(),
      );
      expect(Object.values(cuerpo.totales).reduce((suma, n) => suma + n, 0)).toBe(3);
      sinNadaDeB(respuesta.texto, 'bandeja');
    },
  );

  it('con la sesión de P en A, los ids de B son 404 en las lecturas y en las escrituras, y no escriben nada', async () => {
    const cookie = cookieDeP();
    // Control: con el alumno de A las escrituras se aceptan (la ruta existe).
    const control = await comentar(ctx, cookie, A.Q.alumnoId);
    expect(control.status, control.texto.slice(0, 300)).toBe(201);
    const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

    const intentos: [string, () => Promise<{ status: number; texto: string; body: unknown }>][] = [
      ['ficha', () => pedirCrudo(ctx.app, 'GET', rutaMiAlumno(B.Q.alumnoId), { cookie })],
      ['evaluaciones', () => pedirCrudo(ctx.app, 'GET', rutaEvaluaciones(B.Q.alumnoId), { cookie })],
      ['comentarios', () => pedirCrudo(ctx.app, 'GET', rutaMisComentarios(B.Q.alumnoId), { cookie })],
      ['asistencia', () => pedirCrudo(ctx.app, 'GET', rutaMiAsistencia(B.Q.alumnoId), { cookie })],
      ['evaluación', () => enviarEvaluacion(ctx, cookie, B.Q.alumnoId)],
      ['recomendación', () => recomendarNivel(ctx, cookie, B.Q.alumnoId)],
      ['comentario', () => comentar(ctx, cookie, B.Q.alumnoId)],
    ];
    for (const [nombre, intento] of intentos) {
      const respuesta = await intento();

      expect(
        [respuesta.status, codigoDe(respuesta as Parameters<typeof codigoDe>[0])],
        `${nombre}: ${respuesta.texto.slice(0, 200)}`,
      ).toEqual([404, 'NO_ENCONTRADO']);
    }

    expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
  });

  it.each([['admin'], ['secretaria']] as const)(
    'con la sesión de %s de A, resolver, anular o leer lo de B es 404 y no escribe nada',
    async (quien) => {
      const cookie = sesiones()[quien];
      // Control: la misma persona sí resuelve lo de A (las rutas existen).
      const control = await rechazarPropuesta(ctx, cookie, 'comentarios', A.comentarioPendiente);
      expect(control.status, control.texto.slice(0, 300)).toBe(200);
      const antes = await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);

      const intentos: [string, () => Promise<{ status: number; texto: string; body: unknown }>][] = [
        ['aprobar evaluación', () => aprobarPropuesta(ctx, cookie, 'evaluaciones', B.evaluacionPendiente)],
        ['rechazar evaluación', () => rechazarPropuesta(ctx, cookie, 'evaluaciones', B.evaluacionPendiente)],
        ['aprobar comentario', () => aprobarPropuesta(ctx, cookie, 'comentarios', B.comentarioPendiente)],
        ['rechazar comentario', () => rechazarPropuesta(ctx, cookie, 'comentarios', B.comentarioPendiente)],
        ['anular comentario', () => anularComentario(ctx, cookie, B.comentarioConfirmado)],
        ['aprobar nivel', () => ctx.http.post(rutaAprobar(B.nivel), undefined, { cookie })],
        ['rechazar nivel', () => ctx.http.post(rutaRechazar(B.nivel), cuerpoMotivo(), { cookie })],
        ['comentarios del alumno', () => ctx.http.get(rutaComentariosDelPersonal(B.Q.alumnoId), { cookie })],
      ];
      for (const [nombre, intento] of intentos) {
        const respuesta = await intento();

        expect(
          [respuesta.status, codigoDe(respuesta as Parameters<typeof codigoDe>[0])],
          `${nombre}: ${respuesta.texto.slice(0, 200)}`,
        ).toEqual([404, 'NO_ENCONTRADO']);
        sinNadaDeB(respuesta.texto, nombre);
      }

      expect(await instantaneaDeTodasLasTablas([esc.e.A, esc.e.B])).toEqual(antes);
      expect((await solicitudesDe(esc.e.B.id, B.Q.alumnoId)).map((fila) => fila.estado)).toEqual(['PENDIENTE']);
    },
  );

  it('con la transacción de A, leer las dos tablas nuevas con ids de B no devuelve filas (con la de B, sí)', async () => {
    const idsDeB = {
      propuestas_evaluacion: [B.evaluacionPendiente],
      comentarios_alumno: [B.comentarioPendiente, B.comentarioConfirmado, B.comentarioRechazado],
    };
    for (const [tabla, ids] of Object.entries(idsDeB)) {
      const porId = `SELECT id FROM ${tabla} WHERE id = ANY($1::uuid[])`;
      const conLaDeB = `SELECT id FROM ${tabla} WHERE academia_id = $1::uuid`;

      expect((await ejecutarComo('app', porId, [ids], { academiaId: esc.e.A.id })).rows, tabla).toEqual([]);
      expect((await ejecutarComo('app', conLaDeB, [esc.e.B.id], { academiaId: esc.e.A.id })).rows, tabla).toEqual([]);
      expect((await ejecutarComo('app', porId, [ids], { academiaId: esc.e.B.id })).rows, tabla).toHaveLength(
        ids.length,
      );
    }
    // Las filas de A siguen siendo las que se sembraron (el control de que las dos lecturas miran las tablas).
    expect((await leerPropuestas(esc.e.A.id)).map((fila) => fila.id)).toEqual([A.evaluacionPendiente]);
    expect(await leerComentarios(esc.e.A.id)).toHaveLength(3);
  });

  it('suspender B no cambia las respuestas de A; la sesión de P en B recibe ACADEMIA_SUSPENDIDA', async () => {
    const pedirTodo = async () => {
      const respuestas: [string, number, string][] = [];
      for (const [nombre, pedir] of lecturasDeP()) {
        const respuesta = await pedir();
        respuestas.push([nombre, respuesta.status, respuesta.texto]);
      }
      const bandeja = await leerBandeja(ctx, sesiones().secretaria);
      respuestas.push(['bandeja', bandeja.status, bandeja.texto]);
      return respuestas;
    };
    const antes = await pedirTodo();
    expect(antes.map(([, estado]) => estado)).toEqual(antes.map(() => 200));

    await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');

    expect(await pedirTodo()).toEqual(antes);
    const enB = await pedirCrudo(ctx.app, 'GET', rutaMiAlumno(B.Q.alumnoId), {
      cookie: cookieDeUsuario({ id: B.P.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' }, AHORA_012),
    });
    expect([enB.status, codigoDe(enB)], enB.texto.slice(0, 200)).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
  });
});
