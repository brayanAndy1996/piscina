// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  AHORA_012,
  fichaDelEntrenadorDe,
  horarioDe,
  idsDeLaClase,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaMiAlumno,
  rutaMiAsistencia,
  sesionesDe012,
  sinNinguno,
  conParametro,
} from '../../utilidades/escenario-entrenador';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { type ClaseDePrueba, crearClaseDePrueba } from '../../utilidades/planes-clases';
import {
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 7 (crítico, D-23, D-28): la persona P (mismo DNI) es entrenadora en A y en B, con clases y alumnos distintos. Con la sesión de A, ninguna ruta del entrenador trae nada de B, y los ids de alumnos y clases de B responden 404 o no aparecen. Con la transacción de A, la lectura de los alumnos del entrenador con el id de usuario de P en B no devuelve filas (RLS). Suspender B no cambia las
// respuestas de A.
// Lecturas estrictas elegidas: P tiene el mismo nombre en las dos (es la misma persona) y las dos academias se distinguen por el apellido del alumno, la clase (día y hora) y los ids; «la lectura de los alumnos del entrenador» es la consulta del plan («Sus alumnos», `clases` → `matricula_clases` → `matriculas` → `alumnos`) corrida con el rol de la aplicación y el contexto de A, con y sin el filtro de academia (la
// RLS de las cuatro tablas es la segunda capa); con el contexto de B la misma consulta sí devuelve al alumno de B (control); una sesión firmada con el usuario de B y la academia de A (o al revés) no entra: 401 o 404, nunca los datos de B; el reloj está en el 15/11/2026 a las 10:00 de Lima.

const DNI_DE_P = '33000001';

describe('la misma persona entrenadora en dos academias no mezcla datos (criterio 7)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let enA: UsuarioDePrueba;
  let enB: UsuarioDePrueba;
  let claseDeA: ClaseDePrueba;
  let claseDeB: ClaseDePrueba;
  let alumnoDeA: AlumnoDeAsistencia;
  let alumnoDeB: AlumnoDeAsistencia;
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
  });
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
  const pedir = (ruta: string, cookie: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });
  const DE_B = () => [
    'DeAcademiaBZq',
    alumnoDeB.alumnoId,
    claseDeB.id,
    enB.id,
    alumnoDeB.usuarioId,
    alumnoDeB.matriculaId,
    esc.e.B.id,
    'Academia B',
    'academia-b',
  ];
  const DE_A = () => [
    'DeAcademiaAZq',
    alumnoDeA.alumnoId,
    claseDeA.id,
    enA.id,
    alumnoDeA.usuarioId,
    alumnoDeA.matriculaId,
    esc.e.A.id,
    'Academia A',
    'academia-a',
  ];

  it('las dos cuentas de P son distintas, con el mismo DNI y cada una en su academia', () => {
    expect(enA.id).not.toBe(enB.id);
    expect(enA.dni).toBe(enB.dni);
    expect(claseDeA.id).not.toBe(claseDeB.id);
  });

  it('con la sesión de P en A, el horario, la ficha y la asistencia son los de A y no traen nada de B; con la de B, al revés', async () => {
    const horarioA = await pedir(RUTA_MI_HORARIO, cookieDeP('A'));
    const fichaA = await pedir(rutaMiAlumno(alumnoDeA.alumnoId), cookieDeP('A'));
    const asistenciaA = await pedir(rutaMiAsistencia(alumnoDeA.alumnoId, '2026-11'), cookieDeP('A'));
    const horarioB = await pedir(RUTA_MI_HORARIO, cookieDeP('B'));
    const fichaB = await pedir(rutaMiAlumno(alumnoDeB.alumnoId), cookieDeP('B'));
    const asistenciaB = await pedir(rutaMiAsistencia(alumnoDeB.alumnoId, '2026-11'), cookieDeP('B'));

    expect(horarioDe(horarioA).clases.map((clase) => clase.id)).toEqual([claseDeA.id]);
    expect(idsDeLaClase(horarioDe(horarioA), claseDeA.id)).toEqual([alumnoDeA.alumnoId]);
    expect(fichaDelEntrenadorDe(fichaA).alumno).toMatchObject({ id: alumnoDeA.alumnoId, apellidos: 'DeAcademiaAZq' });
    expect(asistenciaA.status, asistenciaA.texto.slice(0, 200)).toBe(200);
    expect(horarioDe(horarioB).clases.map((clase) => clase.id)).toEqual([claseDeB.id]);
    expect(idsDeLaClase(horarioDe(horarioB), claseDeB.id)).toEqual([alumnoDeB.alumnoId]);
    expect(fichaDelEntrenadorDe(fichaB).alumno).toMatchObject({ id: alumnoDeB.alumnoId, apellidos: 'DeAcademiaBZq' });
    expect(asistenciaB.status, asistenciaB.texto.slice(0, 200)).toBe(200);
    for (const respuesta of [horarioA, fichaA, asistenciaA]) sinNinguno(respuesta.texto, DE_B(), 'respuesta de A');
    for (const respuesta of [horarioB, fichaB, asistenciaB]) sinNinguno(respuesta.texto, DE_A(), 'respuesta de B');
  });

  it('los ids de alumnos de la otra academia responden 404 NO_ENCONTRADO en la ficha y en la asistencia, con cualquier mes, y sin datos del otro', async () => {
    for (const [cookie, ajeno, ajenos] of [
      [cookieDeP('A'), alumnoDeB, DE_B()],
      [cookieDeP('B'), alumnoDeA, DE_A()],
    ] as const) {
      for (const ruta of [
        rutaMiAlumno(ajeno.alumnoId),
        rutaMiAsistencia(ajeno.alumnoId),
        rutaMiAsistencia(ajeno.alumnoId, '2026-11'),
        rutaMiAsistencia(ajeno.alumnoId, '2026-10'),
      ]) {
        const respuesta = await pedir(ruta, cookie);

        expect([respuesta.status, codigoDe(respuesta)], `${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual([
          404,
          'NO_ENCONTRADO',
        ]);
        sinNinguno(respuesta.texto, ajenos, ruta);
      }
    }
  });

  it('con ?academiaId, ?claseId, ?entrenadorId, el id de la ficha de B y las cabeceras de B, la sesión de A sigue viendo solo A, y la de B solo B', async () => {
    for (const [cookie, propio, ajeno, ajenos] of [
      [cookieDeP('A'), alumnoDeA, alumnoDeB, DE_B()],
      [cookieDeP('B'), alumnoDeB, alumnoDeA, DE_A()],
    ] as const) {
      const otraAcademia = cookie === cookieDeP('A') ? esc.e.B.id : esc.e.A.id;
      const otraClase = cookie === cookieDeP('A') ? claseDeB.id : claseDeA.id;
      const otroEntrenador = cookie === cookieDeP('A') ? enB.id : enA.id;
      const agregados = `academiaId=${otraAcademia}&claseId=${otraClase}&entrenadorId=${otroEntrenador}&alumnoId=${ajeno.alumnoId}&usuarioId=${otroEntrenador}`;

      for (const base of [
        RUTA_MI_HORARIO,
        rutaMiAlumno(propio.alumnoId),
        rutaMiAsistencia(propio.alumnoId, '2026-11'),
      ]) {
        const sin = await pedir(base, cookie);
        const con = await pedir(conParametro(base, agregados), cookie);
        const conCuerpoYCabeceras = await pedirCrudo(ctx.app, 'GET', base, {
          cookie,
          headers: { 'x-academia-id': otraAcademia, 'x-usuario-id': otroEntrenador, 'x-entrenador-id': otroEntrenador },
          cuerpo: { academiaId: otraAcademia, claseId: otraClase },
        });

        expect(sin.status, `${base}: ${sin.texto.slice(0, 200)}`).toBe(200);
        expect([con.status, con.texto], base).toEqual([200, sin.texto]);
        expect([conCuerpoYCabeceras.status, conCuerpoYCabeceras.texto], base).toEqual([200, sin.texto]);
        sinNinguno(sin.texto, ajenos, base);
      }
    }
  });

  describe('la seguridad a nivel de fila: con la transacción de A no se ven los alumnos del entrenador de B', () => {
    const SQL_DE_SUS_ALUMNOS = `SELECT a.id::text AS id FROM clases c
        JOIN horarios_con_clase mc ON mc.academia_id = c.academia_id AND mc.clase_id = c.id
        JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
        JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
       WHERE c.academia_id = $1::uuid AND c.entrenador_id = $2::uuid AND c.activo
         AND m.anio = 2026 AND m.mes = 11 AND m.estado = 'VIGENTE'::estado_matricula
         AND a.estado NOT IN ('CLIENTE'::estado_alumno, 'INACTIVO'::estado_alumno)`;
    const SQL_SIN_FILTRO_DE_ACADEMIA = `SELECT a.id::text AS id FROM clases c
        JOIN horarios_con_clase mc ON mc.academia_id = c.academia_id AND mc.clase_id = c.id
        JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
        JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
       WHERE c.entrenador_id = $1::uuid AND c.activo
         AND m.anio = 2026 AND m.mes = 11 AND m.estado = 'VIGENTE'::estado_matricula`;

    it('la lectura con el rol de la aplicación, la academia A y el id de usuario de P en B no devuelve filas (con y sin el filtro de academia); con la academia B sí devuelve al alumno de B', async () => {
      const conFiltroEnA = await ejecutarComo('app', SQL_DE_SUS_ALUMNOS, [esc.e.A.id, enB.id], {
        academiaId: esc.e.A.id,
      });
      const conFiltroDeBEnA = await ejecutarComo('app', SQL_DE_SUS_ALUMNOS, [esc.e.B.id, enB.id], {
        academiaId: esc.e.A.id,
      });
      const sinFiltroEnA = await ejecutarComo('app', SQL_SIN_FILTRO_DE_ACADEMIA, [enB.id], { academiaId: esc.e.A.id });
      const control = await ejecutarComo('app', SQL_DE_SUS_ALUMNOS, [esc.e.B.id, enB.id], { academiaId: esc.e.B.id });
      const deLaPropia = await ejecutarComo('app', SQL_DE_SUS_ALUMNOS, [esc.e.A.id, enA.id], {
        academiaId: esc.e.A.id,
      });

      expect(conFiltroEnA.rows).toEqual([]);
      expect(conFiltroDeBEnA.rows).toEqual([]);
      expect(sinFiltroEnA.rows).toEqual([]);
      expect(control.rows).toEqual([{ id: alumnoDeB.alumnoId }]);
      expect(deLaPropia.rows).toEqual([{ id: alumnoDeA.alumnoId }]);
    });

    it('una sesión firmada con el usuario de B y la academia de A (o al revés) no entra: ni 200 ni datos de la otra academia', async () => {
      const mezclada = cookieDeUsuario({ id: enB.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }, AHORA_012);
      const alReves = cookieDeUsuario({ id: enA.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' }, AHORA_012);

      for (const ruta of [RUTA_MI_HORARIO, rutaMiAlumno(alumnoDeA.alumnoId), rutaMiAlumno(alumnoDeB.alumnoId)]) {
        for (const [etiqueta, cookie, ajenos] of [
          ['usuario de B con la academia de A', mezclada, DE_B()],
          ['usuario de A con la academia de B', alReves, DE_A()],
        ] as const) {
          const respuesta = await pedir(ruta, cookie);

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
      const rutas = [
        RUTA_MI_HORARIO,
        rutaMiAlumno(alumnoDeA.alumnoId),
        rutaMiAsistencia(alumnoDeA.alumnoId, '2026-11'),
      ];
      const antes = await Promise.all(rutas.map((ruta) => pedir(ruta, cookieDeP('A'))));

      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const despues = await Promise.all(rutas.map((ruta) => pedir(ruta, cookieDeP('A'))));
      const deB = await Promise.all(
        [RUTA_MI_HORARIO, rutaMiAlumno(alumnoDeB.alumnoId)].map((ruta) => pedir(ruta, cookieDeP('B'))),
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

  it('el personal de A no ve nada de B con las rutas de la 012: el horario de E1 no menciona la clase ni al alumno de B', async () => {
    const respuesta = await pedir(RUTA_MI_HORARIO, sesiones.e1);

    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    sinNinguno(respuesta.texto, DE_B(), 'horario de E1');
  });
});
