// spec: 012-panel-entrenador (pruebas protegidas)
// Actualizada por la 041a (spec 041-entrenador-aprobaciones, criterios 2 y 5; D-43, punto 16): tras reasignar la clase o cambiar el horario, la ficha del alumno que dejó de ser suyo pasa de 404 a 200 con `clases: []`; su asistencia sigue en 404. El nuevo límite de la ficha, el alumno `INACTIVO`, se suma al caso a)).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { actualizarUsuario } from '../../utilidades/usuarios';
import {
  type AlumnoDeAsistencia,
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  horarioDe,
  idsDeLaClase,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaMiAlumno,
  rutaMiAsistencia,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 2 (crítico, RN-18, DR-4): con la sesión de E1 abierta, a) el administrador reasigna c1 a E2 (`PATCH /api/clases/{c1}`, 004): la siguiente petición de E1 ya no trae c1 ni sus alumnos, y la ficha de un alumno que solo tenía c1 responde 404; E2 lo ve, también su asistencia de c1 anterior a la reasignación; b) la secretaria cambia el horario de un alumno
// de c1 a c2 (`POST /api/matriculas/{id}/horario`, 010c): E1 deja de verlo en la siguiente petición y E2 lo ve; si el alumno conserva otra clase de E1, E1 lo sigue viendo; c) el administrador desactiva al entrenador (002): su sesión responde 401.
// Lecturas estrictas elegidas: «la siguiente petición» es la que sigue a la respuesta 200 del cambio, con la misma cookie de E1 (sin volver a iniciar sesión); la reasignación y el cambio de horario se hacen por las rutas reales de la 004 y la 010c; el alumno que conserva otra clase de E1 tiene dos clases de E1 (c1 y c1b) y pasa a c1b y c2, y su ficha ya trae solo c1b; al
// desactivar, E1 recibe 401 NO_AUTENTICADO en las tres rutas (el alumno de la ficha sigue existiendo) y E2 no se entera; la asistencia de c1 «anterior a la reasignación» es una asistencia del 2 de noviembre a las 18:03, y E2 la ve en la asistencia del mes.

const AHORA = enLima('2026-11-15', '10:00:00.000');
const MOTIVO = 'El alumno pidió otro horario';

describe('los cambios de asignación y de horario se ven en la siguiente petición (criterio 2)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedir = (ruta: string, cookie: string) => pedirCrudo(ctx.app, 'GET', ruta, { cookie });

  /** Desde la 041a la ficha se abre aunque no sea de sus clases (y entonces no trae clases); la asistencia, no. */
  async function soloLaFicha(alumnoId: string, cookie: string): Promise<void> {
    expect(fichaDelEntrenadorDe(await pedir(rutaMiAlumno(alumnoId), cookie)).clases, 'la ficha, sin clases').toEqual(
      [],
    );
    const asistencia = await pedir(rutaMiAsistencia(alumnoId), cookie);
    expect([asistencia.status, codigoDe(asistencia)], 'la asistencia').toEqual([404, 'NO_ENCONTRADO']);
  }

  async function asistenciaDeC1(alumno: AlumnoDeAsistencia, fecha: string, hora: string): Promise<void> {
    const llegada = enLima(fecha, hora);
    await insertarAsistencia(
      'propietario',
      A(),
      filaAsistenciaValida(
        {
          alumnoId: alumno.alumnoId,
          matriculaId: alumno.matriculaId,
          claseId: esc.c1.id,
          usuarioId: esc.e.secretariaA.id,
        },
        { fecha, llegada_en: llegada, registrado_en: llegada },
      ),
    );
  }

  describe('a) el administrador reasigna c1 a E2 (PATCH /api/clases/{c1})', () => {
    it('E1 deja de ver c1, sus alumnos, la asistencia del alumno que solo tenía c1 y sus clases en la ficha; E2 lo ve, con su asistencia anterior a la reasignación; si queda INACTIVO, nadie abre su ficha', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Ana', apellidos: 'ReasignadaZq' });
      const otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1b.id], nombres: 'Beto', apellidos: 'SiguePropioZq' });
      await asistenciaDeC1(alumno, '2026-11-02', '18:03');
      const antesE1 = await pedir(RUTA_MI_HORARIO, sesiones.e1);
      expect(idsDeLaClase(horarioDe(antesE1), esc.c1.id), 'control: antes de reasignar, c1 es de E1').toEqual([
        alumno.alumnoId,
      ]);
      expect((await pedir(rutaMiAlumno(alumno.alumnoId), sesiones.e1)).status, 'control: su ficha').toBe(200);
      await soloLaFicha(alumno.alumnoId, sesiones.e2);

      const cambio = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: sesiones.admin,
        cuerpo: { entrenadorId: esc.E2.id },
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      const despuesE1 = await pedir(RUTA_MI_HORARIO, sesiones.e1);
      const horarioE1 = horarioDe(despuesE1);
      expect(
        horarioE1.clases.map((clase) => clase.id),
        'E1 ya no tiene c1',
      ).toEqual([esc.c1b.id]);
      expect(idsDeLaClase(horarioE1, esc.c1b.id)).toEqual([otro.alumnoId]);
      expect(despuesE1.texto).not.toContain(alumno.alumnoId);
      expect(despuesE1.texto).not.toContain('ReasignadaZq');
      await soloLaFicha(alumno.alumnoId, sesiones.e1);

      const horarioE2 = horarioDe(await pedir(RUTA_MI_HORARIO, sesiones.e2));
      expect(horarioE2.clases.map((clase) => clase.id)).toEqual([esc.c1.id, esc.c2.id, esc.c2b.id]);
      expect(idsDeLaClase(horarioE2, esc.c1.id)).toEqual([alumno.alumnoId]);
      const ficha = fichaDelEntrenadorDe(await pedir(rutaMiAlumno(alumno.alumnoId), sesiones.e2));
      expect(ficha.clases.map((clase) => clase.id)).toEqual([esc.c1.id]);
      const asistencia = await pedir(rutaMiAsistencia(alumno.alumnoId, '2026-11'), sesiones.e2);
      expect(asistencia.status, asistencia.texto.slice(0, 300)).toBe(200);
      const registros = (asistencia.body?.['registros'] ?? []) as { fecha: string; clase: { horaInicio: string } }[];
      expect(
        registros.map((registro) => [registro.fecha, registro.clase.horaInicio]),
        'E2 ve la asistencia de c1 anterior a la reasignación',
      ).toEqual([['2026-11-02', '18:00']]);

      await cambiarAlumno(A(), alumno.alumnoId, { estado: 'INACTIVO' });
      for (const cookie of [sesiones.e1, sesiones.e2]) {
        const respuesta = await pedir(rutaMiAlumno(alumno.alumnoId), cookie);
        expect([respuesta.status, codigoDe(respuesta)], 'INACTIVO').toEqual([404, 'NO_ENCONTRADO']);
      }
    });

    it('la reasignación vale para la siguiente petición con la misma cookie, y devolver la clase a E1 deshace el cambio', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
      await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: sesiones.admin,
        cuerpo: { entrenadorId: esc.E2.id },
      });
      await soloLaFicha(alumno.alumnoId, sesiones.e1);

      const devuelta = await ctx.http.enviar('PATCH', `/api/clases/${esc.c1.id}`, {
        cookie: sesiones.admin,
        cuerpo: { entrenadorId: esc.E1.id },
      });

      expect(devuelta.status, devuelta.texto.slice(0, 300)).toBe(200);
      const fichaE1 = fichaDelEntrenadorDe(await pedir(rutaMiAlumno(alumno.alumnoId), sesiones.e1));
      expect(fichaE1.clases.map((clase) => clase.id)).toEqual([esc.c1.id]);
      expect((await pedir(rutaMiAsistencia(alumno.alumnoId), sesiones.e1)).status).toBe(200);
      await soloLaFicha(alumno.alumnoId, sesiones.e2);
    });
  });

  describe('b) la secretaria cambia el horario de un alumno de c1 a c2 (POST /api/matriculas/{id}/horario)', () => {
    it('E1 deja de ver al alumno en la siguiente petición y E2 lo ve', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        plan: esc.planUno,
        clasesTotales: 4,
        nombres: 'Carla',
        apellidos: 'CambiadaZq',
      });
      expect((await pedir(rutaMiAlumno(alumno.alumnoId), sesiones.e1)).status, 'control: antes del cambio').toBe(200);

      const cambio = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c2.id], {
        motivo: MOTIVO,
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      const horarioE1 = await pedir(RUTA_MI_HORARIO, sesiones.e1);
      expect(idsDeLaClase(horarioDe(horarioE1), esc.c1.id), 'c1 sigue siendo de E1, sin alumnos').toEqual([]);
      expect(horarioE1.texto).not.toContain('CambiadaZq');
      await soloLaFicha(alumno.alumnoId, sesiones.e1);
      const horarioE2 = horarioDe(await pedir(RUTA_MI_HORARIO, sesiones.e2));
      expect(idsDeLaClase(horarioE2, esc.c2.id)).toEqual([alumno.alumnoId]);
      expect((await pedir(rutaMiAlumno(alumno.alumnoId), sesiones.e2)).status).toBe(200);
    });

    it('si el alumno conserva otra clase de E1 (c1b), E1 lo sigue viendo, solo con c1b; E2 lo ve en c2', async () => {
      const alumno = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id, esc.c1b.id],
        plan: esc.planDos,
        clasesTotales: 8,
        nombres: 'Dario',
        apellidos: 'ConservaUnaZq',
      });

      const cambio = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c1b.id, esc.c2.id], {
        motivo: MOTIVO,
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      const horarioE1 = horarioDe(await pedir(RUTA_MI_HORARIO, sesiones.e1));
      expect(idsDeLaClase(horarioE1, esc.c1.id), 'ya no está en c1').toEqual([]);
      expect(idsDeLaClase(horarioE1, esc.c1b.id), 'sigue en c1b').toEqual([alumno.alumnoId]);
      const fichaE1 = fichaDelEntrenadorDe(await pedir(rutaMiAlumno(alumno.alumnoId), sesiones.e1));
      expect(
        fichaE1.clases.map((clase) => clase.id),
        'la ficha trae las de ahora, solo las de E1',
      ).toEqual([esc.c1b.id]);
      expect((await pedir(rutaMiAsistencia(alumno.alumnoId), sesiones.e1)).status).toBe(200);
      const horarioE2 = horarioDe(await pedir(RUTA_MI_HORARIO, sesiones.e2));
      expect(idsDeLaClase(horarioE2, esc.c2.id)).toEqual([alumno.alumnoId]);
      const fichaE2 = fichaDelEntrenadorDe(await pedir(rutaMiAlumno(alumno.alumnoId), sesiones.e2));
      expect(fichaE2.clases.map((clase) => clase.id)).toEqual([esc.c2.id]);
    });
  });

  describe('c) el administrador desactiva al entrenador (002)', () => {
    it('la sesión de E1 responde 401 NO_AUTENTICADO en las tres rutas desde la siguiente petición; E2 sigue igual', async () => {
      const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
      const rutas = [RUTA_MI_HORARIO, rutaMiAlumno(alumno.alumnoId), rutaMiAsistencia(alumno.alumnoId)];
      for (const ruta of rutas) expect((await pedir(ruta, sesiones.e1)).status, `control: ${ruta}`).toBe(200);
      const delE2 = await pedir(RUTA_MI_HORARIO, sesiones.e2);

      const desactivar = await ctx.http.enviar('POST', `/api/usuarios/${esc.E1.id}/desactivar`, {
        cookie: sesiones.admin,
        cuerpo: {},
      });
      expect(desactivar.status, desactivar.texto.slice(0, 300)).toBe(200);

      for (const ruta of rutas) {
        const respuesta = await pedir(ruta, sesiones.e1);
        expect([respuesta.status, codigoDe(respuesta)], ruta).toEqual([401, 'NO_AUTENTICADO']);
        expect(respuesta.texto, ruta).not.toContain(alumno.alumnoId);
      }
      expect((await pedir(RUTA_MI_HORARIO, sesiones.e2)).texto).toBe(delE2.texto);
    });

    it('un entrenador desactivado directamente en la base y reactivado después recupera su horario', async () => {
      await actualizarUsuario(A(), esc.E1.id, { estado: 'INACTIVO' });
      const inactivo = await pedir(RUTA_MI_HORARIO, sesiones.e1);
      await actualizarUsuario(A(), esc.E1.id, { estado: 'ACTIVO' });
      const activo = await pedir(RUTA_MI_HORARIO, sesiones.e1);

      expect([inactivo.status, codigoDe(inactivo)]).toEqual([401, 'NO_AUTENTICADO']);
      expect(activo.status, activo.texto.slice(0, 200)).toBe(200);
    });
  });
});
