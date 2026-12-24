// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  AHORA_025B,
  HOY_025B,
  insertarAsistenciaDeLaClase,
  insertarFaltaDeLaClase,
} from '../../utilidades/escenario-asistencia-de-hoy';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { codigoDe } from '../../utilidades/escenario-panel';
import {
  asistenciaDeHoyDe,
  estadoDe,
  exigirRutaDeLaAsistenciaDeHoy,
  idsDeLaAsistenciaDe,
  pedirAsistenciaDeHoy,
} from '../../utilidades/lista-alumnos-025b';
import { type ClaseDePrueba, crearClaseDePrueba } from '../../utilidades/planes-clases';
import {
  cookieDeUsuario,
  crearUsuarioDePrueba,
  fijarEstadoDeAcademia,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 34 (crítico, RN-18, D-23, D-28, DR-4 de 012): con E1 (clase c1, hoy) y E2 (clase c2 de hoy, a la misma hora), la respuesta de E1 no trae c2 ni a sus alumnos, aunque un alumno esté en c1 y en c2 (en c1 sale con su asistencia de c1). Si el administrador reasigna c1 a E2, la siguiente petición de E1 ya
// no trae c1. La persona P, entrenadora en A y en B (D-28), con la sesión de A no ve nada de B. Con la transacción de A, la lectura con el id de usuario de P en B no devuelve filas (RLS).
// Lecturas estrictas elegidas: «hoy» es el lunes 16/11/2026 a las 19:30 de Lima; c2 es una clase INTERMEDIO de E2 el lunes a las 19:00 (c1 es AVANZADO a las 18:00; una academia no puede tener dos clases activas del mismo nivel a la misma hora); «no trae» es que ni el id de la clase, ni los ids de sus alumnos, ni el id del entrenador ajeno aparecen en el
// cuerpo; la reasignación es `PATCH /api/clases/{c1}` del administrador y «la siguiente petición» es la que sigue a su 200, con la misma cookie de E1; P tiene el mismo DNI y nombre en las dos academias, una clase y un alumno con su asistencia en cada una (se distinguen por el apellido del alumno, la clase y los ids); «la lectura de la
// asistencia de hoy» son las consultas sobre `asistencias`, `inasistencias` y los alumnos del entrenador (clases → matricula_clases → matriculas → alumnos) corridas con el rol de la aplicación y el contexto de A, con y sin el filtro de academia (la RLS es la segunda capa); con el contexto de B las mismas consultas sí devuelven las filas de B (control);
// suspender B no cambia la respuesta de A.

describe('criterio 34: la asistencia de hoy nunca trae alumnos ni clases ajenas', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    exigirRutaDeLaAsistenciaDeHoy(ctx.app);
    sesiones = sesionesDe012(ctx, esc, AHORA_025B);
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedirComo = (cookie: string) => pedirAsistenciaDeHoy(ctx.app, cookie);

  describe('E1 y E2 con clases a la misma hora', () => {
    let c2: ClaseDePrueba;
    let enAmbas: AlumnoDeAsistencia;
    let soloEnC1: AlumnoDeAsistencia;
    let soloEnC2: AlumnoDeAsistencia;

    beforeEach(async () => {
      c2 = await crearClaseDePrueba(A(), esc.E2.id, {
        nivel: 'INTERMEDIO',
        dia_semana: 1,
        hora_inicio: '19:00',
      });
      enAmbas = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id, c2.id],
        nombres: 'Ana',
        apellidos: 'EnAmbasClasesZq',
      });
      soloEnC1 = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Beto', apellidos: 'SoloEnUnoZq' });
      soloEnC2 = await crearAlumnoDe012(esc, { claseIds: [c2.id], nombres: 'Carla', apellidos: 'SoloEnDosZq' });
      await insertarAsistenciaDeLaClase(esc, enAmbas, esc.c1.id, { hora: '18:03' });
      await insertarAsistenciaDeLaClase(esc, soloEnC2, c2.id, { hora: '18:11', estado: 'TARDE' });
      await insertarFaltaDeLaClase(esc, soloEnC1, esc.c1.id);
    });

    it('criterio 34: la respuesta de E1 trae solo c1, con sus dos alumnos, y nada de c2 ni de su alumno ni de E2; el alumno que está en las dos sale en c1 con su asistencia de c1', async () => {
      const respuesta = await pedirComo(sesiones.e1);

      const asistencia = asistenciaDeHoyDe(respuesta);
      expect(asistencia.clases.map((clase) => clase.claseId)).toEqual([esc.c1.id]);
      expect(idsDeLaAsistenciaDe(asistencia, esc.c1.id)).toEqual([enAmbas.alumnoId, soloEnC1.alumnoId].sort());
      expect(estadoDe(asistencia, esc.c1.id, enAmbas.alumnoId)).toEqual(['PUNTUAL', '18:03']);
      expect(estadoDe(asistencia, esc.c1.id, soloEnC1.alumnoId)).toEqual(['FALTA', null]);
      sinNinguno(respuesta.texto, [c2.id, soloEnC2.alumnoId, esc.E2.id, 'SoloEnDosZq'], 'respuesta de E1');
    });

    it('criterio 34: la respuesta de E2 trae solo c2, con sus dos alumnos; el alumno que está en las dos sale en c2 sin registro (su asistencia es de c1) y nada de c1 ni de su alumno', async () => {
      const respuesta = await pedirComo(sesiones.e2);

      const asistencia = asistenciaDeHoyDe(respuesta);
      expect(asistencia.clases.map((clase) => clase.claseId)).toEqual([c2.id]);
      expect(idsDeLaAsistenciaDe(asistencia, c2.id)).toEqual([enAmbas.alumnoId, soloEnC2.alumnoId].sort());
      expect(estadoDe(asistencia, c2.id, enAmbas.alumnoId)).toEqual(['SIN_REGISTRO', null]);
      expect(estadoDe(asistencia, c2.id, soloEnC2.alumnoId)).toEqual(['TARDE', '18:11']);
      sinNinguno(respuesta.texto, [esc.c1.id, soloEnC1.alumnoId, esc.E1.id, 'SoloEnUnoZq'], 'respuesta de E2');
    });

    it('criterio 34: E3 (sin clases) no ve nada de c1 ni de c2: clases []', async () => {
      const respuesta = await pedirComo(sesiones.e3);

      expect(asistenciaDeHoyDe(respuesta)).toEqual({ hoy: HOY_025B, diaSemanaHoy: 1, clases: [] });
      sinNinguno(
        respuesta.texto,
        [esc.c1.id, c2.id, enAmbas.alumnoId, soloEnC1.alumnoId, soloEnC2.alumnoId],
        'respuesta de E3',
      );
    });
  });

  describe('el administrador reasigna c1 a E2', () => {
    it('criterio 34: la siguiente petición de E1 ya no trae c1 ni sus alumnos; E2 la trae (con su asistencia anterior a la reasignación); devolverla a E1 deshace el cambio', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Ana',
        apellidos: 'ReasignadaHoyZq',
      });
      await insertarAsistenciaDeLaClase(esc, alumno, esc.c1.id, { hora: '18:04' });
      const antesE1 = asistenciaDeHoyDe(await pedirComo(sesiones.e1));
      expect(
        antesE1.clases.map((clase) => clase.claseId),
        'control: antes de reasignar, c1 es de E1',
      ).toEqual([esc.c1.id]);
      expect(asistenciaDeHoyDe(await pedirComo(sesiones.e2)).clases, 'control: E2 todavía no la tiene').toEqual([]);

      const cambio = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: sesiones.admin,
        cuerpo: { entrenadorId: esc.E2.id },
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      const despuesE1 = await pedirComo(sesiones.e1);
      expect(asistenciaDeHoyDe(despuesE1).clases, 'E1 ya no tiene c1').toEqual([]);
      sinNinguno(despuesE1.texto, [esc.c1.id, alumno.alumnoId], 'E1 después de la reasignación');
      const despuesE2 = asistenciaDeHoyDe(await pedirComo(sesiones.e2));
      expect(despuesE2.clases.map((clase) => clase.claseId)).toEqual([esc.c1.id]);
      expect(estadoDe(despuesE2, esc.c1.id, alumno.alumnoId)).toEqual(['PUNTUAL', '18:04']);

      const devuelta = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: sesiones.admin,
        cuerpo: { entrenadorId: esc.E1.id },
      });
      expect(devuelta.status, devuelta.texto.slice(0, 300)).toBe(200);
      expect(asistenciaDeHoyDe(await pedirComo(sesiones.e1)).clases.map((clase) => clase.claseId)).toEqual([esc.c1.id]);
      expect(asistenciaDeHoyDe(await pedirComo(sesiones.e2)).clases).toEqual([]);
    });

    it('criterio 34: si la secretaria cambia el horario de un alumno de c1 a c2, E1 deja de verlo en la asistencia en la siguiente petición y E2 lo ve', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        plan: esc.planUno,
        clasesTotales: 4,
        nombres: 'Dora',
        apellidos: 'CambiaDeClaseZq',
      });
      const c2hoy = await crearClaseDePrueba(A(), esc.E2.id, {
        nivel: 'AVANZADO',
        dia_semana: 1,
        hora_inicio: '17:00',
      });
      expect(idsDeLaAsistenciaDe(asistenciaDeHoyDe(await pedirComo(sesiones.e1)), esc.c1.id), 'control').toEqual([
        alumno.alumnoId,
      ]);

      const cambio = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [c2hoy.id], {
        motivo: 'El alumno pidió otro horario',
      });
      expect(cambio.status, `el cambio de horario (010c): ${cambio.texto.slice(0, 300)}`).toBe(200);

      const delE1 = asistenciaDeHoyDe(await pedirComo(sesiones.e1));
      expect(idsDeLaAsistenciaDe(delE1, esc.c1.id)).toEqual([]);
      const delE2 = asistenciaDeHoyDe(await pedirComo(sesiones.e2));
      expect(idsDeLaAsistenciaDe(delE2, c2hoy.id)).toEqual([alumno.alumnoId]);
    });
  });

  describe('la misma persona entrenadora en dos academias (D-28)', () => {
    const DNI_DE_P = '33500001';
    let enA: UsuarioDePrueba;
    let enB: UsuarioDePrueba;
    let claseDeA: ClaseDePrueba;
    let claseDeB: ClaseDePrueba;
    let alumnoDeA: AlumnoDeAsistencia;
    let alumnoDeB: AlumnoDeAsistencia;
    let asistenciaDeB = '';

    beforeEach(async () => {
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
        dia_semana: 1,
        hora_inicio: '19:00',
      });
      claseDeB = await crearClaseDePrueba(esc.e.B.id, enB.id, {
        nivel: 'AVANZADO',
        dia_semana: 1,
        hora_inicio: '18:00',
      });
      alumnoDeA = await crearAlumnoDe012(esc, { claseIds: [claseDeA.id], nombres: 'Alma', apellidos: 'DeAcademiaAZq' });
      alumnoDeB = await crearAlumnoDe012(esc, {
        academia: 'B',
        claseIds: [claseDeB.id],
        nombres: 'Bruno',
        apellidos: 'DeAcademiaBZq',
      });
      await insertarAsistenciaDeLaClase(esc, alumnoDeA, claseDeA.id, { hora: '19:02' });
      asistenciaDeB = await insertarAsistenciaDeLaClase(esc, alumnoDeB, claseDeB.id, { hora: '18:04', academia: 'B' });
      await insertarFaltaDeLaClase(
        esc,
        await crearAlumnoDe012(esc, { academia: 'B', claseIds: [claseDeB.id], apellidos: 'FaltaDeBZq' }),
        claseDeB.id,
        { academia: 'B' },
      );
    });

    const cookieDeP = (academia: 'A' | 'B') =>
      cookieDeUsuario(
        academia === 'A'
          ? { id: enA.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }
          : { id: enB.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' },
        AHORA_025B,
      );
    const DE_B = () => [
      'DeAcademiaBZq',
      'FaltaDeBZq',
      alumnoDeB.alumnoId,
      claseDeB.id,
      enB.id,
      alumnoDeB.usuarioId,
      alumnoDeB.matriculaId,
      esc.e.B.id,
      'academia-b',
      asistenciaDeB,
    ];
    const DE_A = () => [
      'DeAcademiaAZq',
      alumnoDeA.alumnoId,
      claseDeA.id,
      enA.id,
      alumnoDeA.usuarioId,
      alumnoDeA.matriculaId,
      esc.e.A.id,
      'academia-a',
    ];

    it('criterio 34: con la sesión de P en A, la asistencia es la de A y no trae nada de B; con la de B, al revés', async () => {
      const deA = await pedirComo(cookieDeP('A'));
      const deB = await pedirComo(cookieDeP('B'));

      const asistenciaA = asistenciaDeHoyDe(deA);
      const asistenciaB = asistenciaDeHoyDe(deB);
      expect(asistenciaA.clases.map((clase) => clase.claseId)).toEqual([claseDeA.id]);
      expect(estadoDe(asistenciaA, claseDeA.id, alumnoDeA.alumnoId)).toEqual(['PUNTUAL', '19:02']);
      expect(asistenciaB.clases.map((clase) => clase.claseId)).toEqual([claseDeB.id]);
      expect(estadoDe(asistenciaB, claseDeB.id, alumnoDeB.alumnoId)).toEqual(['PUNTUAL', '18:04']);
      sinNinguno(deA.texto, DE_B(), 'respuesta de A');
      sinNinguno(deB.texto, DE_A(), 'respuesta de B');
    });

    it('criterio 34: con ?academiaId, ?claseId, ?entrenadorId y las cabeceras de B, la sesión de A sigue viendo solo A, y la de B solo B', async () => {
      for (const [cookie, otraAcademia, otraClase, otroEntrenador, ajenos] of [
        [cookieDeP('A'), esc.e.B.id, claseDeB.id, enB.id, DE_B()],
        [cookieDeP('B'), esc.e.A.id, claseDeA.id, enA.id, DE_A()],
      ] as const) {
        const sin = await pedirComo(cookie);
        const con = await pedirAsistenciaDeHoy(ctx.app, cookie, {
          ruta: `/api/mi-horario/asistencia-de-hoy?academiaId=${otraAcademia}&claseId=${otraClase}&entrenadorId=${otroEntrenador}&usuarioId=${otroEntrenador}`,
          headers: { 'x-academia-id': otraAcademia, 'x-usuario-id': otroEntrenador, 'x-entrenador-id': otroEntrenador },
          cuerpo: { academiaId: otraAcademia, claseId: otraClase },
        });

        expect(sin.status, sin.texto.slice(0, 200)).toBe(200);
        expect([con.status, con.texto]).toEqual([200, sin.texto]);
        sinNinguno(sin.texto, ajenos, 'respuesta propia');
      }
    });

    it('criterio 34: una sesión firmada con el usuario de B y la academia de A (o al revés) no entra: ni 200 ni datos de la otra academia', async () => {
      const mezclada = cookieDeUsuario({ id: enB.id, academiaId: esc.e.A.id, rol: 'ENTRENADOR' }, AHORA_025B);
      const alReves = cookieDeUsuario({ id: enA.id, academiaId: esc.e.B.id, rol: 'ENTRENADOR' }, AHORA_025B);

      for (const [etiqueta, cookie, ajenos] of [
        ['usuario de B con la academia de A', mezclada, DE_B()],
        ['usuario de A con la academia de B', alReves, DE_A()],
      ] as const) {
        const respuesta = await pedirComo(cookie);

        expect([401, 404], `${etiqueta}: HTTP ${respuesta.status} ${respuesta.texto.slice(0, 200)}`).toContain(
          respuesta.status,
        );
        sinNinguno(respuesta.texto, ajenos, etiqueta);
      }
    });

    it('criterio 34: suspender B no cambia la respuesta de A; la sesión de B recibe ACADEMIA_SUSPENDIDA', async () => {
      const antes = await pedirComo(cookieDeP('A'));

      await fijarEstadoDeAcademia(esc.e.B.id, 'SUSPENDIDA');
      const despues = await pedirComo(cookieDeP('A'));
      const deB = await pedirComo(cookieDeP('B'));

      expect(antes.status, antes.texto.slice(0, 200)).toBe(200);
      expect([despues.status, despues.texto]).toEqual([200, antes.texto]);
      expect([deB.status, codigoDe(deB)]).toEqual([403, 'ACADEMIA_SUSPENDIDA']);
    });

    describe('la seguridad a nivel de fila: con la transacción de A no se lee la asistencia del entrenador de B', () => {
      const SQL_DE_LAS_ASISTENCIAS = `SELECT s.id::text AS id FROM asistencias s
          JOIN clases c ON c.academia_id = s.academia_id AND c.id = s.clase_id
         WHERE s.academia_id = $1::uuid AND c.entrenador_id = $2::uuid AND s.fecha = DATE '2026-11-16' AND s.tipo = 'NORMAL'::tipo_asistencia`;
      const SQL_DE_LAS_FALTAS = `SELECT i.id::text AS id FROM inasistencias i
          JOIN clases c ON c.academia_id = i.academia_id AND c.id = i.clase_id
         WHERE i.academia_id = $1::uuid AND c.entrenador_id = $2::uuid AND i.fecha = DATE '2026-11-16' AND i.asistencia_id IS NULL`;
      const SQL_SIN_FILTRO_DE_ACADEMIA = `SELECT s.id::text AS id FROM asistencias s
          JOIN clases c ON c.academia_id = s.academia_id AND c.id = s.clase_id
         WHERE c.entrenador_id = $1::uuid AND s.fecha = DATE '2026-11-16'
        UNION ALL
        SELECT i.id::text AS id FROM inasistencias i
          JOIN clases c ON c.academia_id = i.academia_id AND c.id = i.clase_id
         WHERE c.entrenador_id = $1::uuid AND i.fecha = DATE '2026-11-16'`;
      const SQL_DE_SUS_ALUMNOS = `SELECT a.id::text AS id FROM clases c
          JOIN horarios_con_clase mc ON mc.academia_id = c.academia_id AND mc.clase_id = c.id
          JOIN matriculas m ON m.academia_id = mc.academia_id AND m.id = mc.matricula_id
          JOIN alumnos a ON a.academia_id = m.academia_id AND a.id = m.alumno_id
         WHERE c.academia_id = $1::uuid AND c.entrenador_id = $2::uuid AND c.activo
           AND m.anio = 2026 AND m.mes = 11 AND m.estado = 'VIGENTE'::estado_matricula`;

      it('criterio 34: con el rol de la aplicación y la academia A, las lecturas con el id de usuario de P en B no devuelven filas (con y sin el filtro de academia); con la academia B sí devuelven las de B', async () => {
        const deLaAplicacion = (sql: string, parametros: unknown[], academiaId: string) =>
          ejecutarComo('app', sql, parametros, { academiaId });

        for (const sql of [SQL_DE_LAS_ASISTENCIAS, SQL_DE_LAS_FALTAS, SQL_DE_SUS_ALUMNOS]) {
          expect(
            (await deLaAplicacion(sql, [esc.e.A.id, enB.id], esc.e.A.id)).rows,
            'el filtro de A con P de B',
          ).toEqual([]);
          expect(
            (await deLaAplicacion(sql, [esc.e.B.id, enB.id], esc.e.A.id)).rows,
            'el filtro de B con la academia A',
          ).toEqual([]);
        }
        expect(
          (await deLaAplicacion(SQL_SIN_FILTRO_DE_ACADEMIA, [enB.id], esc.e.A.id)).rows,
          'sin filtro de academia',
        ).toEqual([]);
        expect(
          (await deLaAplicacion(SQL_DE_LAS_ASISTENCIAS, [esc.e.B.id, enB.id], esc.e.B.id)).rows,
          'control: la asistencia de B',
        ).toEqual([{ id: asistenciaDeB }]);
        expect(
          (await deLaAplicacion(SQL_DE_LAS_FALTAS, [esc.e.B.id, enB.id], esc.e.B.id)).rows,
          'control: la falta de B',
        ).toHaveLength(1);
        expect(
          (await deLaAplicacion(SQL_DE_SUS_ALUMNOS, [esc.e.B.id, enB.id], esc.e.B.id)).rows.map(
            (fila) => (fila as { id: string }).id,
          ),
        ).toContain(alumnoDeB.alumnoId);
        expect(
          (await deLaAplicacion(SQL_DE_LAS_ASISTENCIAS, [esc.e.A.id, enA.id], esc.e.A.id)).rows,
          'control: la asistencia propia de A',
        ).toHaveLength(1);
      });
    });
  });
});
