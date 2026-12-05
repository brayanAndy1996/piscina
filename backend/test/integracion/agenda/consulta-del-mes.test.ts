// spec: 018-clases-recuperables (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia, en, enLima, marcar, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { rutaMiAsistencia as rutaDelEntrenador } from '../../utilidades/escenario-entrenador';
import {
  CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA,
  CLAVES_DE_UN_REGISTRO_DE_FALTA,
  consultaDe,
  consultarMes,
  ejecutarFaltas,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import {
  type AlumnoDeAgenda,
  crearAlumnoDeAgenda,
  LUNES_14_DIC,
  prepararEscenarioDe018b,
  sembrarAgendada,
} from '../../utilidades/escenario-agenda';
import type { EscenarioMesSiguiente } from '../../utilidades/escenario-mes-siguiente';
import { asistenciaEn } from '../../utilidades/panel-alumno-lima';
import { crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 33 (crítico, D-08, RN-18): en `GET /api/alumnos/{id}/asistencias`, `/api/mi-panel/asistencias` y `/api/mis-alumnos/{id}/asistencias`, la asistencia y la falta de una agendada aparecen en el mes de su fecha, con las horas de la clase y la clave opcional `recuperacionAgendada: { mesOrigen }`; `matricula` (las clases del mes) no cambia por ellas. El entrenador solo las ve si la clase es suya
// y el alumno es «suyo» (012, sin cambios). Los demás registros no cambian y la clave no aparece en ellos.
// Lecturas estrictas elegidas: (1) la agendada es la del lunes 14/12/2026 de 19:00 a 20:00 (`lunes19`) y la consulta es del mes 2026-12 con el reloj ese lunes a las 21:00; (2) el alumno 1 (con matrícula de diciembre en el lunes de las 18:00 y su origen de noviembre) marca la agendada a las 19:05; el alumno 2 no vino y la tarea le registra la falta a las 20:00; el alumno 3 (sin matrícula de diciembre, `ALUMNO_VENCIDO`) marca la suya;
// (3) `recuperacionAgendada` solo trae `mesOrigen` (`AAAA-MM`); (4) `matricula` del alumno 1 sigue en 12 clases totales, 0 usadas y 12 restantes (la agendada descuenta de la habilitación, no del plan) y la del alumno 3 sigue en `null`; (5) la asistencia que cubre una falta de una agendada también lleva `recuperacionAgendada` y `faltaCubierta` en `true`; (6) el entrenador de la clase de diciembre del alumno ve
// el alumno (es suyo) y, si la clase de la agendada es suya, ve su registro; si esa clase pasa a otro entrenador, el anterior sigue viendo al alumno pero sin el registro de la agendada, y el nuevo recibe 404 (el alumno no es suyo); (7) la agendada de diciembre no aparece en la consulta de noviembre.

const MES = '2026-12';
const AHORA = enLima(LUNES_14_DIC, '21:00');
const CLAVES_ASISTENCIA = [...CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA].sort();
const CLAVES_FALTA = [...CLAVES_DE_UN_REGISTRO_DE_FALTA].sort();

describe('la consulta del mes con una recuperación agendada (criterio 33)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioMesSiguiente;
  let vino: AlumnoDeAgenda;
  let ausente: AlumnoDeAgenda;
  let vencido: AlumnoDeAgenda;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe018b(ctx);
    const agendar = async (alumno: AlumnoDeAgenda) =>
      sembrarAgendada(esc, {
        habilitacionId: alumno.h.id,
        alumnoId: alumno.alumnoId,
        claseId: esc.lunes19.id,
        fecha: LUNES_14_DIC,
      });
    vino = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
    ausente = await crearAlumnoDeAgenda(ctx, esc, { conDiciembre: true });
    vencido = await crearAlumnoDeAgenda(ctx, esc);
    for (const alumno of [vino, ausente, vencido]) await agendar(alumno);
    for (const alumno of [vino, vencido]) {
      const marcado = await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES_14_DIC, '19:05')).secretaria, alumno);
      expect(resultadoDe(marcado, 201).asistencia.fecha).toBe(LUNES_14_DIC);
    }
    await ejecutarFaltas(ctx, enLima(LUNES_14_DIC, '20:00'));
    en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const delPersonal = (alumno: AlumnoDeAsistencia, mes = MES) =>
    consultarMes(ctx, en(ctx, esc, AHORA).secretaria, alumno.alumnoId, mes);
  const delAlumno = (alumno: AlumnoDeAsistencia) => asistenciaEn(ctx, alumno, AHORA, MES);
  const delEntrenador = (alumno: AlumnoDeAsistencia, cookie = en(ctx, esc, AHORA).entrenador) =>
    ctx.http.get(rutaDelEntrenador(alumno.alumnoId, MES), { cookie });
  /** Los registros del lunes 14/12 de la agendada (los de la clase de 19:00 a 20:00). */
  const deLaAgendada = (consulta: ReturnType<typeof consultaDe>) =>
    consulta.registros.filter((r) => r.clase.horaInicio === '19:00' && r.fecha === LUNES_14_DIC);

  describe.each([
    ['el personal: GET /api/alumnos/{id}/asistencias', delPersonal],
    ['el alumno: GET /api/mi-panel/asistencias', delAlumno],
    ['el entrenador de la clase: GET /api/mis-alumnos/{id}/asistencias', (a: AlumnoDeAsistencia) => delEntrenador(a)],
  ])('%s', (_nombre, pedir) => {
    it('la asistencia de la agendada muestra las horas de la clase y recuperacionAgendada { mesOrigen }; matricula no cambia', async () => {
      const consulta = consultaDe(await pedir(vino));

      const [registro] = deLaAgendada(consulta);
      expect(deLaAgendada(consulta)).toHaveLength(1);
      expect(Object.keys(registro ?? {}).sort()).toEqual([...CLAVES_ASISTENCIA, 'recuperacionAgendada'].sort());
      expect(registro).toMatchObject({
        tipo: 'ASISTENCIA',
        fecha: LUNES_14_DIC,
        clase: { horaInicio: '19:00', horaFin: '20:00' },
        horaLlegada: '19:05',
        estadoLlegada: 'PUNTUAL',
        metodo: 'QR',
        registroPosterior: false,
        faltaCubierta: false,
      });
      expect((registro as unknown as { recuperacionAgendada: unknown }).recuperacionAgendada).toEqual({
        mesOrigen: '2026-11',
      });
      expect(consulta.matricula).toEqual({ clasesTotales: 12, clasesUsadas: 0, clasesRestantes: 12 });
    });

    it('la falta de la agendada muestra las horas de la clase y recuperacionAgendada { mesOrigen }', async () => {
      const consulta = consultaDe(await pedir(ausente));

      const faltas = deLaAgendada(consulta).filter((r) => r.tipo === 'FALTA');
      expect(faltas).toHaveLength(1);
      expect(Object.keys(faltas[0] ?? {}).sort()).toEqual([...CLAVES_FALTA, 'recuperacionAgendada'].sort());
      expect(faltas[0]).toMatchObject({
        tipo: 'FALTA',
        fecha: LUNES_14_DIC,
        clase: { horaInicio: '19:00', horaFin: '20:00' },
      });
      expect((faltas[0] as unknown as { recuperacionAgendada: unknown }).recuperacionAgendada).toEqual({
        mesOrigen: '2026-11',
      });
    });
  });

  it('un alumno sin matrícula de diciembre ve su asistencia de la agendada y matricula sigue en null', async () => {
    const consulta = consultaDe(await delPersonal(vencido));

    expect(consulta.matricula).toBeNull();
    const [registro] = deLaAgendada(consulta);
    expect(registro).toMatchObject({ tipo: 'ASISTENCIA', fecha: LUNES_14_DIC, clase: { horaInicio: '19:00' } });
    expect((registro as unknown as { recuperacionAgendada: unknown }).recuperacionAgendada).toEqual({
      mesOrigen: '2026-11',
    });
  });

  it('la falta cubierta por un registro posterior sale como la asistencia, con recuperacionAgendada y faltaCubierta true', async () => {
    const posterior = await registrarPosterior(
      ctx,
      en(ctx, esc, AHORA).secretaria,
      ausente.alumnoId,
      LUNES_14_DIC,
      '19:20',
    );
    expect(posterior.status, posterior.texto.slice(0, 300)).toBe(201);

    const consulta = consultaDe(await delPersonal(ausente));

    const [registro] = deLaAgendada(consulta).filter((r) => r.tipo === 'ASISTENCIA');
    expect(registro).toMatchObject({
      tipo: 'ASISTENCIA',
      fecha: LUNES_14_DIC,
      horaLlegada: '19:20',
      estadoLlegada: 'TARDE',
      registroPosterior: true,
      faltaCubierta: true,
    });
    expect((registro as unknown as { recuperacionAgendada: unknown }).recuperacionAgendada).toEqual({
      mesOrigen: '2026-11',
    });
  });

  it('los demás registros no cambian: la falta de la clase normal de las 18:00 no lleva la clave recuperacionAgendada', async () => {
    const consulta = consultaDe(await delPersonal(vino));

    const normales = consulta.registros.filter((r) => r.clase.horaInicio !== '19:00');
    for (const registro of normales) expect(Object.keys(registro)).not.toContain('recuperacionAgendada');
    expect(normales.length, 'la falta de la clase normal de las 18:00 está en la consulta').toBeGreaterThan(0);
  });

  it('la agendada de diciembre no aparece en la consulta de noviembre', async () => {
    const consulta = consultaDe(await delPersonal(vino, '2026-11'));

    expect(consulta.registros.map((r) => r.fecha).filter((f) => f === LUNES_14_DIC)).toEqual([]);
    expect(JSON.stringify(consulta)).not.toContain('recuperacionAgendada');
  });

  it('las respuestas no llevan el DNI ni el token del alumno', async () => {
    const respuestas = [await delPersonal(vino), await delAlumno(vino), await delEntrenador(vino)];

    for (const respuesta of respuestas) {
      expect(respuesta.texto).not.toContain(vino.dni);
      expect(respuesta.texto).not.toContain(vino.token);
    }
  });

  it('el entrenador ve la agendada solo si la clase es suya: al pasar la clase de la agendada a otro entrenador, el anterior sigue viendo al alumno sin ese registro y el nuevo recibe 404', async () => {
    const otroEntrenador = await crearEntrenadorDePrueba(esc.e.A.id, { nombres: 'Rafael', apellidos: 'Montes' });
    await ejecutarComo(
      'propietario',
      'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
      [esc.e.A.id, esc.lunes19.id, otroEntrenador.id],
      { academiaId: esc.e.A.id },
    );
    const delNuevo = cookieDeUsuario(otroEntrenador, AHORA);

    const anterior = await delEntrenador(vino);
    const nuevo = await delEntrenador(vino, delNuevo);

    expect(deLaAgendada(consultaDe(anterior))).toEqual([]);
    expect(nuevo.status, nuevo.texto.slice(0, 200)).toBe(404);
  });
});
