// spec: 013-evaluaciones-nivel (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_012,
  conParametro,
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  crearEvaluacionSembrada,
  crearRecomendacionPendiente,
  cuerpoEvaluacion,
  cuerpoRechazo,
  cuerpoRecomendacion,
  exigirFuncionalidadDe013,
  leerEvaluaciones,
  leerSolicitudes,
  nivelDelAlumno,
  RUTA_BANDEJA,
  RUTA_MI_PROGRESO,
  rutaAprobar,
  rutaEvaluacion,
  rutaEvaluaciones,
  rutaProgresoDelPersonal,
  rutaRechazar,
  rutaRecomendar,
} from '../../utilidades/escenario-evaluaciones';
import { codigoDe, instantaneaDeTodasLasTablas, pedirCrudo } from '../../utilidades/escenario-panel';
import { type ClaseDePrueba, crearClaseDePrueba } from '../../utilidades/planes-clases';
import {
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 6 (crítico, D-23, D-28): la persona P (mismo DNI, D-28) es entrenadora en A y en B, con alumnos, evaluaciones y recomendaciones en las dos; la persona Q es alumna en A y en B. Con la sesión de A: ninguna ruta nueva trae nada de B; los ids de alumnos y de recomendaciones de B responden 404; el `PUT` y el `POST` con un alumno de B no
// escriben en B; la bandeja de A no trae recomendaciones de B; el progreso de Q en A no trae evaluaciones de B. Con la transacción de A, las lecturas de evaluaciones y recomendaciones con ids de B no devuelven filas (RLS). Suspender B no cambia las respuestas de A.
// Lecturas estrictas elegidas: P y Q tienen el mismo nombre y el mismo DNI en las dos (son la misma persona) y las dos academias se distinguen por el apellido del alumno, el texto de las observaciones y del motivo, la clase (día y hora) y los ids; «la lectura» con la transacción de A es una consulta con el rol de la aplicación y el contexto de A, con y sin
// el filtro de academia (la RLS es la segunda capa), y con el contexto de B la misma consulta sí devuelve la fila (control); una sesión firmada con el usuario de B y la academia de A (o al revés) no entra: 401 o 404, nunca los datos de B; el reloj está en el 15/11/2026 a las 10:00 de Lima; las dos recomendaciones `PENDIENTE` y las evaluaciones se siembran como dueño.

const DNI_DE_P = '33000001';
const DNI_DE_Q = '33000002';

describe('la misma persona entrenadora y la misma persona alumna en dos academias no mezclan datos (criterio 6)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let enA: UsuarioDePrueba;
  let enB: UsuarioDePrueba;
  let claseDeA: ClaseDePrueba;
  let claseDeB: ClaseDePrueba;
  let alumnoDeA: AlumnoDeAsistencia;
  let alumnoDeB: AlumnoDeAsistencia;
  let qEnA: AlumnoDeAsistencia;
  let qEnB: AlumnoDeAsistencia;
  let solicitudA = '';
  let solicitudB = '';
  let evaluacionB = '';
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    const entrenadora = (academiaId: string) =>
      crearUsuarioDePrueba({
        academiaId,
        rol: 'ENTRENADOR',
        dni: DNI_DE_P,
        nombres: 'Paula',
        apellidos: 'PersonaDobleZq',
      });
    enA = await entrenadora(esc.e.A.id);
    enB = await entrenadora(esc.e.B.id);
    claseDeA = await crearClaseDePrueba(esc.e.A.id, enA.id, {
      nivel: 'AVANZADO',
      dia_semana: 5,
      hora_inicio: '19:00',
    });
    claseDeB = await crearClaseDePrueba(esc.e.B.id, enB.id, {
      nivel: 'AVANZADO',
      dia_semana: 2,
      hora_inicio: '18:00',
    });
    alumnoDeA = await crearAlumnoDe012(esc, { claseIds: [claseDeA.id], nombres: 'Alma', apellidos: 'DeAcademiaAZq' });
    alumnoDeB = await crearAlumnoDe012(esc, {
      academia: 'B',
      claseIds: [claseDeB.id],
      nombres: 'Bruno',
      apellidos: 'DeAcademiaBZq',
    });
    qEnA = await crearAlumnoDe012(esc, {
      claseIds: [claseDeA.id],
      dni: DNI_DE_Q,
      nombres: 'Quena',
      apellidos: 'AlumnaDobleZq',
    });
    qEnB = await crearAlumnoDe012(esc, {
      academia: 'B',
      claseIds: [claseDeB.id],
      dni: DNI_DE_Q,
      nombres: 'Quena',
      apellidos: 'AlumnaDobleZq',
    });
    // Evaluaciones de P en las dos academias, para los dos alumnos de cada una, y una recomendación pendiente de cada alumno «propio».
    await crearEvaluacionSembrada(
      esc.e.A.id,
      { alumnoId: alumnoDeA.alumnoId, entrenadorId: enA.id },
      { observaciones: 'ObsDeAcademiaAZq' },
    );
    evaluacionB = await crearEvaluacionSembrada(
      esc.e.B.id,
      { alumnoId: alumnoDeB.alumnoId, entrenadorId: enB.id },
      { observaciones: 'ObsDeAcademiaBZq', nivel_crol: 'AVANZADO' },
    );
    await crearEvaluacionSembrada(
      esc.e.A.id,
      { alumnoId: qEnA.alumnoId, entrenadorId: enA.id },
      { observaciones: 'ObsQenAZq', nivel_crol: 'BASICO' },
    );
    await crearEvaluacionSembrada(
      esc.e.B.id,
      { alumnoId: qEnB.alumnoId, entrenadorId: enB.id },
      { observaciones: 'ObsQenBZq', nivel_crol: 'AVANZADO' },
    );
    solicitudA = await crearRecomendacionPendiente(
      esc.e.A.id,
      { alumnoId: alumnoDeA.alumnoId, entrenadorId: enA.id },
      { motivo: 'MotivoPendienteAZq' },
    );
    solicitudB = await crearRecomendacionPendiente(
      esc.e.B.id,
      { alumnoId: alumnoDeB.alumnoId, entrenadorId: enB.id },
      { motivo: 'MotivoPendienteBZq' },
    );
    await exigirFuncionalidadDe013(ctx);
  }, 60_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cookieDeP = (academia: 'A' | 'B') =>
    cookieDeUsuario(
      academia === 'A'
        ? { id: enA.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }
        : { id: enB.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' },
      AHORA_012,
    );
  const pedir = (metodo: string, ruta: string, cookie: string, cuerpo?: unknown) =>
    pedirCrudo(ctx.app, metodo, ruta, { cookie, cuerpo });
  const instantanea = () => instantaneaDeTodasLasTablas([esc.e.A, esc.e.B]);
  const DE_B = () => [
    'DeAcademiaBZq',
    'ObsDeAcademiaBZq',
    'ObsQenBZq',
    'MotivoPendienteBZq',
    alumnoDeB.alumnoId,
    qEnB.alumnoId,
    claseDeB.id,
    enB.id,
    alumnoDeB.usuarioId,
    qEnB.usuarioId,
    solicitudB,
    evaluacionB,
    esc.e.B.id,
    'Academia B',
    'academia-b',
  ];
  const DE_A = () => [
    'DeAcademiaAZq',
    'ObsDeAcademiaAZq',
    'ObsQenAZq',
    'MotivoPendienteAZq',
    alumnoDeA.alumnoId,
    qEnA.alumnoId,
    claseDeA.id,
    enA.id,
    alumnoDeA.usuarioId,
    qEnA.usuarioId,
    solicitudA,
    esc.e.A.id,
    'Academia A',
    'academia-a',
  ];

  it('las dos cuentas de P y las dos de Q son distintas, con el mismo DNI y cada una en su academia', () => {
    expect(enA.id).not.toBe(enB.id);
    expect(enA.dni).toBe(enB.dni);
    expect(qEnA.alumnoId).not.toBe(qEnB.alumnoId);
    expect(qEnA.dni).toBe(qEnB.dni);
  });

  it('con la sesión de P en A, el progreso del alumno es el de A y no trae nada de B; con la de B, al revés', async () => {
    const deA = await pedir('GET', rutaEvaluaciones(alumnoDeA.alumnoId), cookieDeP('A'));
    const deB = await pedir('GET', rutaEvaluaciones(alumnoDeB.alumnoId), cookieDeP('B'));

    expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
    expect(deA.texto).toContain('ObsDeAcademiaAZq');
    expect(deA.texto).toContain('MotivoPendienteAZq');
    sinNinguno(deA.texto, DE_B(), 'respuesta de A');
    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    expect(deB.texto).toContain('ObsDeAcademiaBZq');
    sinNinguno(deB.texto, DE_A(), 'respuesta de B');
  });

  it('los ids de alumnos de la otra academia responden 404 NO_ENCONTRADO en las tres rutas del entrenador, y el PUT y el POST no escriben en ninguna academia', async () => {
    const antes = await instantanea();

    for (const [cookie, ajeno, ajenos] of [
      [cookieDeP('A'), alumnoDeB, DE_B()],
      [cookieDeP('B'), alumnoDeA, DE_A()],
    ] as const) {
      for (const [metodo, ruta, cuerpo] of [
        ['GET', rutaEvaluaciones(ajeno.alumnoId), undefined],
        ['PUT', rutaEvaluacion(ajeno.alumnoId), cuerpoEvaluacion({ observaciones: 'EscrituraAjenaZq' })],
        ['POST', rutaRecomendar(ajeno.alumnoId), cuerpoRecomendacion({ motivo: 'EscrituraAjenaZq' })],
      ] as const) {
        const respuesta = await pedir(metodo, ruta, cookie, cuerpo);

        expect([respuesta.status, codigoDe(respuesta)], `${metodo} ${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
        sinNinguno(respuesta.texto, ajenos, `${metodo} ${ruta}`);
      }
    }

    expect(await instantanea(), 'ni una fila cambió, en ninguna academia').toEqual(antes);
  });

  it('con ?academiaId, ?entrenadorId, ?usuarioId, el id del alumno de B y las cabeceras de B, la sesión de A sigue viendo solo A, y la de B solo B', async () => {
    for (const [cookie, propio, ajeno, ajenos] of [
      [cookieDeP('A'), alumnoDeA, alumnoDeB, DE_B()],
      [cookieDeP('B'), alumnoDeB, alumnoDeA, DE_A()],
    ] as const) {
      const esDeA = cookie === cookieDeP('A');
      const otraAcademia = esDeA ? esc.e.B.id : esc.e.A.id;
      const otroEntrenador = esDeA ? enB.id : enA.id;
      const agregados = `academiaId=${otraAcademia}&entrenadorId=${otroEntrenador}&usuarioId=${otroEntrenador}&alumnoId=${ajeno.alumnoId}`;
      const base = rutaEvaluaciones(propio.alumnoId);

      const sin = await pedir('GET', base, cookie);
      const con = await pedir('GET', conParametro(base, agregados), cookie);
      const conCabeceras = await pedirCrudo(ctx.app, 'GET', base, {
        cookie,
        headers: { 'x-academia-id': otraAcademia, 'x-usuario-id': otroEntrenador, 'x-entrenador-id': otroEntrenador },
      });

      expect(sin.status, `${base}: ${sin.texto.slice(0, 200)}`).toBe(200);
      expect([con.status, con.texto], base).toEqual([200, sin.texto]);
      expect([conCabeceras.status, conCabeceras.texto], base).toEqual([200, sin.texto]);
      sinNinguno(sin.texto, ajenos, base);
    }
  });

  it('la bandeja de A trae la recomendación de A y ninguna de B; la de B, al revés', async () => {
    const deA = await pedir('GET', RUTA_BANDEJA, sesiones.secretaria);
    const deB = await pedir('GET', RUTA_BANDEJA, sesiones.secretariaB);

    expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
    expect(deA.texto).toContain('MotivoPendienteAZq');
    sinNinguno(deA.texto, DE_B(), 'bandeja de A');
    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    expect(deB.texto).toContain('MotivoPendienteBZq');
    sinNinguno(deB.texto, DE_A(), 'bandeja de B');
  });

  it('aprobar o rechazar la recomendación de B con la sesión de A responde 404 y no cambia nada (ni el nivel del alumno de B); lo mismo al revés', async () => {
    const antes = await instantanea();
    const nivelDeB = await nivelDelAlumno(esc.e.B.id, alumnoDeB.alumnoId);

    for (const [cookie, solicitud] of [
      [sesiones.secretaria, solicitudB],
      [sesiones.admin, solicitudB],
      [sesiones.secretariaB, solicitudA],
      [sesiones.adminB, solicitudA],
    ] as const) {
      const aprobacion = await pedir('POST', rutaAprobar(solicitud), cookie, {});
      const rechazo = await pedir('POST', rutaRechazar(solicitud), cookie, cuerpoRechazo());

      for (const respuesta of [aprobacion, rechazo]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
      }
    }

    expect(await instantanea()).toEqual(antes);
    expect(await nivelDelAlumno(esc.e.B.id, alumnoDeB.alumnoId)).toBe(nivelDeB);
    expect((await leerSolicitudes(esc.e.B.id)).map((f) => f.estado)).toEqual(['PENDIENTE']);
  });

  it('el progreso de recepción: el alumno de B con la sesión de A responde 404; el de A trae solo lo de A', async () => {
    const ajeno = await pedir('GET', rutaProgresoDelPersonal(alumnoDeB.alumnoId), sesiones.admin);
    const propio = await pedir('GET', rutaProgresoDelPersonal(alumnoDeA.alumnoId), sesiones.admin);
    const alReves = await pedir('GET', rutaProgresoDelPersonal(alumnoDeA.alumnoId), sesiones.adminB);

    expect([ajeno.status, codigoDe(ajeno)]).toEqual([404, 'NO_ENCONTRADO']);
    sinNinguno(ajeno.texto, DE_B(), 'progreso de B con la sesión de A');
    expect(propio.status, propio.texto.slice(0, 300)).toBe(200);
    expect(propio.texto).toContain('ObsDeAcademiaAZq');
    sinNinguno(propio.texto, DE_B(), 'progreso de A');
    expect([alReves.status, codigoDe(alReves)]).toEqual([404, 'NO_ENCONTRADO']);
  });

  it('el progreso de Q en A trae las evaluaciones de A y ninguna de B, aunque Q tenga el mismo DNI en las dos; con la sesión de Q en B, al revés', async () => {
    const enLaA = await pedir('GET', RUTA_MI_PROGRESO, qEnA.cookie);
    const enLaB = await pedir('GET', RUTA_MI_PROGRESO, qEnB.cookie);

    expect(enLaA.status, enLaA.texto.slice(0, 300)).toBe(200);
    expect(enLaA.texto).toContain('ObsQenAZq');
    expect(enLaA.texto).not.toContain('ObsQenBZq');
    sinNinguno(enLaA.texto, DE_B(), 'progreso de Q en A');
    expect(enLaB.status, enLaB.texto.slice(0, 300)).toBe(200);
    expect(enLaB.texto).toContain('ObsQenBZq');
    expect(enLaB.texto).not.toContain('ObsQenAZq');
    sinNinguno(enLaB.texto, DE_A(), 'progreso de Q en B');
  });

  describe('la seguridad a nivel de fila: con la transacción de A no se ven las evaluaciones ni las recomendaciones de B', () => {
    it('las lecturas con el rol de la aplicación y la academia A, con ids de B, no devuelven filas (con y sin el filtro de academia); con la academia B sí devuelven las filas de B', async () => {
      const comoApp = (academiaId: string, sql: string, parametros: unknown[]) =>
        ejecutarComo('app', sql, parametros, { academiaId });
      const deB = (await leerEvaluaciones(esc.e.B.id)).map((fila) => fila.id).sort();
      const solicitudesDeB = (await leerSolicitudes(esc.e.B.id)).map((fila) => fila.id);

      const consultas: [string, string, unknown[]][] = [
        ['evaluaciones por id', 'SELECT id::text AS id FROM evaluaciones WHERE id = $1::uuid', [evaluacionB]],
        [
          'evaluaciones por el entrenador de B',
          'SELECT id::text AS id FROM evaluaciones WHERE entrenador_id = $1::uuid',
          [enB.id],
        ],
        [
          'evaluaciones por el alumno de B',
          'SELECT id::text AS id FROM evaluaciones WHERE alumno_id = $1::uuid',
          [alumnoDeB.alumnoId],
        ],
        [
          'evaluaciones por la academia de B',
          'SELECT id::text AS id FROM evaluaciones WHERE academia_id = $1::uuid',
          [esc.e.B.id],
        ],
        [
          'recomendaciones por id',
          'SELECT id::text AS id FROM solicitudes_cambio_nivel WHERE id = $1::uuid',
          [solicitudB],
        ],
        [
          'recomendaciones por el alumno de B',
          'SELECT id::text AS id FROM solicitudes_cambio_nivel WHERE alumno_id = $1::uuid',
          [alumnoDeB.alumnoId],
        ],
        [
          'recomendaciones por la academia de B',
          'SELECT id::text AS id FROM solicitudes_cambio_nivel WHERE academia_id = $1::uuid',
          [esc.e.B.id],
        ],
      ];
      for (const [nombre, sql, parametros] of consultas) {
        expect((await comoApp(esc.e.A.id, sql, parametros)).rows, `${nombre} con el contexto de A`).toEqual([]);
      }
      const evaluacionesConB = await comoApp(esc.e.B.id, consultas[3]![1], consultas[3]![2]);
      const solicitudesConB = await comoApp(esc.e.B.id, consultas[6]![1], consultas[6]![2]);

      expect(deB.length, 'control: B tiene evaluaciones').toBeGreaterThanOrEqual(2);
      expect((evaluacionesConB.rows as { id: string }[]).map((fila) => fila.id).sort()).toEqual(deB);
      expect((solicitudesConB.rows as { id: string }[]).map((fila) => fila.id)).toEqual(solicitudesDeB);
    });

    it('una sesión firmada con el usuario de B y la academia de A (o al revés) no entra: ni 200 ni datos de la otra academia', async () => {
      const mezclada = cookieDeUsuario({ id: enB.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }, AHORA_012);
      const alReves = cookieDeUsuario({ id: enA.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' }, AHORA_012);

      for (const ruta of [rutaEvaluaciones(alumnoDeA.alumnoId), rutaEvaluaciones(alumnoDeB.alumnoId)]) {
        for (const [etiqueta, cookie, ajenos] of [
          ['usuario de B con la academia de A', mezclada, DE_B()],
          ['usuario de A con la academia de B', alReves, DE_A()],
        ] as const) {
          const respuesta = await pedir('GET', ruta, cookie);

          expect(
            [401, 404],
            `${ruta} (${etiqueta}): HTTP ${respuesta.status} ${respuesta.texto.slice(0, 200)}`,
          ).toContain(respuesta.status);
          sinNinguno(respuesta.texto, ajenos, `${ruta} (${etiqueta})`);
        }
      }
    });
  });

  describe('suspender B no cambia las respuestas de A', () => {
    it('las respuestas de A son idénticas con B suspendida; la sesión de B recibe ACADEMIA_SUSPENDIDA', async () => {
      const pedidas: [string, string, string][] = [
        ['GET', rutaEvaluaciones(alumnoDeA.alumnoId), cookieDeP('A')],
        ['GET', RUTA_BANDEJA, sesiones.secretaria],
        ['GET', rutaProgresoDelPersonal(alumnoDeA.alumnoId), sesiones.admin],
        ['GET', RUTA_MI_PROGRESO, qEnA.cookie],
      ];
      const antes = await Promise.all(pedidas.map(([metodo, ruta, cookie]) => pedir(metodo, ruta, cookie)));

      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const despues = await Promise.all(pedidas.map(([metodo, ruta, cookie]) => pedir(metodo, ruta, cookie)));
      const deB = await Promise.all(
        [rutaEvaluaciones(alumnoDeB.alumnoId), RUTA_BANDEJA].map((ruta) =>
          pedir('GET', ruta, ruta === RUTA_BANDEJA ? sesiones.secretariaB : cookieDeP('B')),
        ),
      );

      antes.forEach((respuesta, indice) => {
        expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
        expect([despues[indice]?.status, despues[indice]?.texto]).toEqual([200, respuesta.texto]);
      });
      for (const respuesta of deB) {
        expect([respuesta.status, codigoDe(respuesta)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
      }
    });
  });
});
