// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia, en, enLima, marcar, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { crearAlumnoDeDiciembre, type Escenario017, LUNES_7_DIC } from '../../utilidades/escenario-cierres';
import { rutaMiAsistencia as rutaDelEntrenador } from '../../utilidades/escenario-entrenador';
import {
  CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA,
  CLAVES_DE_UN_REGISTRO_DE_FALTA,
  consultaDe,
  consultarMes,
  ejecutarFaltas,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import { asistenciaEn } from '../../utilidades/panel-alumno-lima';
import { ejecutarComo } from '../../utilidades/base-datos';
import { cookieDeUsuario } from '../../utilidades/usuarios';
import {
  prepararEscenarioDe017b,
  SABADO_12_DIC,
  sembrarCierreConRecuperacion,
} from '../../utilidades/escenario-recuperaciones';

// Criterio 34 (crítico, D-08, RN-18): en `GET /api/alumnos/{id}/asistencias`, `/api/mi-panel/asistencias` y `/api/mis-alumnos/{id}/asistencias`, la asistencia y la falta de una recuperación muestran las horas de la recuperación y `recuperacion: { fechaCerrada }`, clave que solo aparece en ellas; el entrenador las ve si la clase es suya. Los demás registros no cambian.
// Lecturas estrictas elegidas: (1) el cierre es el del lunes 7/12/2026 de 19:00 a 20:00 y la recuperación, la de la clase del lunes de las 19:00 el sábado 12/12 de 10:00 a 11:00 (para que sus horas se distingan de las de la clase); (2) el alumno 1 marca la recuperación a las 10:05 y la clase normal del lunes 14/12 a las 19:05; el alumno 2 no vino a la recuperación y la tarea de faltas le registra la falta a las 11:00; (3) la consulta es del mes 2026-12 con el reloj
// el lunes 14/12 a las 21:00; (4) `recuperacion` solo trae `fechaCerrada` (`AAAA-MM-DD`); (5) la asistencia que cubre una falta de una recuperación también lleva `recuperacion` y `faltaCubierta` en `true`; (6) el entrenador ve a un alumno solo si tiene una clase suya (`entrenador_id` actual): al cambiar la clase de entrenador, el nuevo ve la recuperación y el anterior recibe 404.

const MES = '2026-12';
const AHORA = enLima('2026-12-14', '21:00');
const CLAVES_ASISTENCIA = [...CLAVES_DE_UN_REGISTRO_DE_ASISTENCIA].sort();
const CLAVES_FALTA = [...CLAVES_DE_UN_REGISTRO_DE_FALTA].sort();

describe('la consulta del mes con una recuperación (criterio 34)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;
  let vino: AlumnoDeAsistencia;
  let ausente: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe017b(ctx);
    await sembrarCierreConRecuperacion(esc, {
      cierre: { fecha: LUNES_7_DIC, horaInicio: '19:00', horaFin: '20:00' },
      recuperacion: { fecha: SABADO_12_DIC, horaInicio: '10:00' },
    });
    vino = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
    ausente = await crearAlumnoDeDiciembre(ctx, esc, { claseIds: [esc.lunes19.id] });
    const delSabado = await marcar(ctx, 'QR', en(ctx, esc, enLima(SABADO_12_DIC, '10:05')).secretaria, vino);
    expect(resultadoDe(delSabado, 201).asistencia.fecha).toBe(SABADO_12_DIC);
    await ejecutarFaltas(ctx, enLima(SABADO_12_DIC, '11:00'));
    const delLunes = await marcar(ctx, 'QR', en(ctx, esc, enLima('2026-12-14', '19:05')).secretaria, vino);
    expect(resultadoDe(delLunes, 201).asistencia.fecha).toBe('2026-12-14');
    en(ctx, esc, AHORA);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const delPersonal = (alumno: AlumnoDeAsistencia) =>
    consultarMes(ctx, en(ctx, esc, AHORA).secretaria, alumno.alumnoId, MES);
  const delAlumno = (alumno: AlumnoDeAsistencia) => asistenciaEn(ctx, alumno, AHORA, MES);
  const delEntrenador = (alumno: AlumnoDeAsistencia, cookie = en(ctx, esc, AHORA).entrenador) =>
    ctx.http.get(rutaDelEntrenador(alumno.alumnoId, MES), { cookie });

  describe.each([
    ['el personal: GET /api/alumnos/{id}/asistencias', delPersonal],
    ['el alumno: GET /api/mi-panel/asistencias', delAlumno],
    ['el entrenador de la clase: GET /api/mis-alumnos/{id}/asistencias', (a: AlumnoDeAsistencia) => delEntrenador(a)],
  ])('%s', (_nombre, pedir) => {
    it('la asistencia de la recuperación muestra las horas de la recuperación y recuperacion { fechaCerrada }; la de la clase normal no cambia', async () => {
      const consulta = consultaDe(await pedir(vino));

      expect(consulta.registros.map((registro) => registro.fecha)).toEqual([SABADO_12_DIC, '2026-12-14']);
      const [deLaRecuperacion, normal] = consulta.registros;
      expect(Object.keys(deLaRecuperacion ?? {}).sort()).toEqual([...CLAVES_ASISTENCIA, 'recuperacion'].sort());
      expect(deLaRecuperacion).toMatchObject({
        tipo: 'ASISTENCIA',
        clase: { horaInicio: '10:00', horaFin: '11:00' },
        horaLlegada: '10:05',
        estadoLlegada: 'PUNTUAL',
        metodo: 'QR',
        registroPosterior: false,
        faltaCubierta: false,
      });
      expect((deLaRecuperacion as unknown as { recuperacion: unknown }).recuperacion).toEqual({
        fechaCerrada: LUNES_7_DIC,
      });
      expect(Object.keys(normal ?? {}).sort()).toEqual(CLAVES_ASISTENCIA);
      expect(normal).toMatchObject({ clase: { horaInicio: '19:00', horaFin: '20:00' }, horaLlegada: '19:05' });
      expect(consulta.matricula).toEqual({ clasesTotales: 12, clasesUsadas: 2, clasesRestantes: 10 });
    });

    it('la falta de la recuperación muestra las horas de la recuperación y recuperacion { fechaCerrada }', async () => {
      const consulta = consultaDe(await pedir(ausente));

      expect(consulta.registros).toHaveLength(1);
      const [falta] = consulta.registros;
      expect(Object.keys(falta ?? {}).sort()).toEqual([...CLAVES_FALTA, 'recuperacion'].sort());
      expect(falta).toMatchObject({
        tipo: 'FALTA',
        fecha: SABADO_12_DIC,
        clase: { horaInicio: '10:00', horaFin: '11:00' },
      });
      expect((falta as unknown as { recuperacion: unknown }).recuperacion).toEqual({ fechaCerrada: LUNES_7_DIC });
    });
  });

  it('la falta cubierta por un registro posterior sale como la asistencia, con recuperacion y faltaCubierta true', async () => {
    const posterior = await registrarPosterior(
      ctx,
      en(ctx, esc, AHORA).secretaria,
      ausente.alumnoId,
      SABADO_12_DIC,
      '10:20',
    );
    expect(posterior.status, posterior.texto.slice(0, 300)).toBe(201);

    const consulta = consultaDe(await delPersonal(ausente));

    expect(consulta.registros).toHaveLength(1);
    const [registro] = consulta.registros;
    expect(registro).toMatchObject({
      tipo: 'ASISTENCIA',
      fecha: SABADO_12_DIC,
      clase: { horaInicio: '10:00', horaFin: '11:00' },
      horaLlegada: '10:20',
      estadoLlegada: 'TARDE',
      registroPosterior: true,
      faltaCubierta: true,
    });
    expect((registro as unknown as { recuperacion: unknown }).recuperacion).toEqual({ fechaCerrada: LUNES_7_DIC });
  });

  it('las respuestas no llevan el DNI ni el token del alumno', async () => {
    const respuestas = [await delPersonal(vino), await delAlumno(vino), await delEntrenador(vino)];

    for (const respuesta of respuestas) {
      expect(respuesta.texto).not.toContain(vino.dni);
      expect(respuesta.texto).not.toContain(vino.token);
    }
  });

  it('el entrenador ve la recuperación solo si la clase es suya: al pasar la clase a otro entrenador, el anterior recibe 404 y el nuevo la ve', async () => {
    await ejecutarComo(
      'propietario',
      'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
      [esc.e.A.id, esc.lunes19.id, esc.entrenadorA2.id],
      { academiaId: esc.e.A.id },
    );
    const delNuevo = cookieDeUsuario(esc.entrenadorA2, AHORA);

    const anterior = await delEntrenador(vino);
    const nuevo = await delEntrenador(vino, delNuevo);

    expect(anterior.status, anterior.texto.slice(0, 200)).toBe(404);
    const consulta = consultaDe(nuevo);
    expect(consulta.registros.map((registro) => registro.fecha)).toEqual([SABADO_12_DIC, '2026-12-14']);
    expect((consulta.registros[0] as unknown as { recuperacion: unknown }).recuperacion).toEqual({
      fechaCerrada: LUNES_7_DIC,
    });
  });
});
