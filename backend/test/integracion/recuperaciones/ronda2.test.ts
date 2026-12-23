// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AlumnoDeAsistencia,
  asistenciasDe,
  clasesUsadasDe,
  en,
  enLima,
  marcar,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDeDiciembre,
  type Escenario017,
  LUNES_7_DIC,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import { prepararEscenarioDe017b, sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import { exigirMigracionDeUnaPorDia } from '../../utilidades/escenario-ronda1-017b';

// Ronda 2 de la 017b (ataque, M-1 y B-2; P-1 aprobada por Bryan el 05/12/2026). Pruebas NO protegidas, a propósito: precisan P-1 sin cambiar lo que fijan las protegidas.
// M-1: a una misma hora la tarea de faltas registra como mucho una falta, la de la sesión que P-1 elige (la clase normal si su ocurrencia está incluida; entre recuperaciones, la de fecha cerrada más antigua y luego
// el menor `clase_id`), y el registro posterior a esa hora la cubre. B-2: con la clase normal no incluida en la mensualidad (entró con un cambio de horario después de empezar), la sesión de esa hora es la recuperación.

const ZONA_ORIGINAL = process.env['TZ'];
const MIERCOLES_9_DIC = '2026-12-09';
const VIERNES_4_DIC = '2026-12-04';

describe('a una misma hora, una sola falta y la sesión que P-1 elige (017b, ronda 2, M-1 y B-2)', () => {
  let ctx: AppCarnet;
  let esc: Escenario017;

  beforeAll(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = 'Asia/Tokyo';
    await exigirMigracionDeUnaPorDia();
    esc = await prepararEscenarioDe017b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const EN = (hora24: string) => enLima(MIERCOLES_9_DIC, hora24);
  const secretariaEn = (instante: Date) => en(ctx, esc, instante).secretaria;

  async function alumnoQueRenueva(): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDeDiciembre(ctx, esc, {
      claseIds: [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id],
      matriculaCreadaEn: enLima('2026-11-26', '10:00'),
    });
    await ejecutarComo(
      'propietario',
      'UPDATE matricula_horarios SET agregada_en = $3 WHERE academia_id = $1::uuid AND matricula_id = $2::uuid',
      [A(), alumno.matriculaId, enLima('2026-11-26', '10:00')],
      { academiaId: A() },
    );
    return alumno;
  }

  /** La recuperación del lunes 7/12 el miércoles 9/12 a `horaInicio`, sembrada como dueño (la API la rechazaría por `ENTRENADOR_OCUPADO` a las 18:00). */
  async function recuperacionDelLunesA(horaInicio: string): Promise<void> {
    const cierre = await sembrarCierre(esc, { fecha: LUNES_7_DIC, horaInicio: '18:00', horaFin: '19:00' });
    await sembrarRecuperacion(esc, {
      cierreId: cierre.id,
      claseId: esc.e.lunes.id,
      fecha: MIERCOLES_9_DIC,
      horaInicio,
    });
  }

  const faltasDe = async (alumno: AlumnoDeAsistencia) =>
    (await inasistenciasDe(A(), alumno.alumnoId)).map((falta) => ({
      claseId: falta.clase_id,
      fecha: falta.fecha,
      cubierta: falta.asistencia_id !== null,
    }));

  describe('M-1: la clase normal y una recuperación a las 18:00 del miércoles 9/12', () => {
    it('quien no va a ninguna recibe una sola falta, la de la clase normal; la tarea es idempotente', async () => {
      await recuperacionDelLunesA('18:00');
      const alumno = await alumnoQueRenueva();

      await ejecutarFaltas(ctx, EN('20:00'));
      await ejecutarFaltas(ctx, EN('20:05'));

      expect(await faltasDe(alumno)).toEqual([
        { claseId: esc.e.miercoles.id, fecha: MIERCOLES_9_DIC, cubierta: false },
      ]);
    });

    it('el registro posterior a las 18:05 cubre esa falta: no queda ninguna sin cubrir y se descuenta una sola clase', async () => {
      await recuperacionDelLunesA('18:00');
      const alumno = await alumnoQueRenueva();
      await ejecutarFaltas(ctx, EN('19:00'));

      resultadoDe(
        await registrarPosterior(ctx, secretariaEn(EN('19:30')), alumno.alumnoId, MIERCOLES_9_DIC, '18:05'),
        201,
      );

      expect(await faltasDe(alumno)).toEqual([{ claseId: esc.e.miercoles.id, fecha: MIERCOLES_9_DIC, cubierta: true }]);
      expect((await asistenciasDe(A(), alumno.alumnoId)).map((fila) => fila.tipo)).toEqual(['NORMAL']);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });

    it('a distinta hora siguen siendo dos sesiones con sus dos faltas (la recuperación a las 17:00)', async () => {
      await recuperacionDelLunesA('17:00');
      const alumno = await alumnoQueRenueva();

      await ejecutarFaltas(ctx, EN('20:00'));

      const faltas = await faltasDe(alumno);
      expect(faltas.map((falta) => falta.claseId).sort()).toEqual([esc.e.lunes.id, esc.e.miercoles.id].sort());
    });
  });

  describe('M-1: dos recuperaciones a las 17:00 del miércoles 9/12 (viernes cerrada el 4/12 y lunes cerrada el 7/12)', () => {
    async function dosRecuperacionesALasCinco(): Promise<void> {
      const delViernes = await sembrarCierre(esc, { fecha: VIERNES_4_DIC, horaInicio: '18:00', horaFin: '19:00' });
      await sembrarRecuperacion(esc, {
        cierreId: delViernes.id,
        claseId: esc.e.viernes.id,
        fecha: MIERCOLES_9_DIC,
        horaInicio: '17:00',
      });
      await recuperacionDelLunesA('17:00');
    }

    it('la tarea deja la falta de la de fecha cerrada más antigua (la del viernes) y la de la clase normal de las 18:00', async () => {
      await dosRecuperacionesALasCinco();
      const alumno = await alumnoQueRenueva();

      await ejecutarFaltas(ctx, EN('20:00'));

      const faltas = await faltasDe(alumno);
      expect(faltas.map((falta) => falta.claseId).sort()).toEqual([esc.e.viernes.id, esc.e.miercoles.id].sort());
      expect(faltas.every((falta) => !falta.cubierta)).toBe(true);
    });

    it('el registro posterior a las 17:05 elige la del viernes y cubre su falta: ninguna sin cubrir de esa hora', async () => {
      await dosRecuperacionesALasCinco();
      const alumno = await alumnoQueRenueva();
      await ejecutarFaltas(ctx, EN('20:00'));

      resultadoDe(
        await registrarPosterior(ctx, secretariaEn(EN('20:30')), alumno.alumnoId, MIERCOLES_9_DIC, '17:05'),
        201,
      );

      const faltas = await faltasDe(alumno);
      expect(faltas.find((falta) => falta.claseId === esc.e.viernes.id)?.cubierta).toBe(true);
      expect(faltas.find((falta) => falta.claseId === esc.e.lunes.id)).toBeUndefined();
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
    });
  });

  describe('B-2: la clase normal de las 18:00 entró a la matrícula con un cambio de horario después de empezar', () => {
    async function conLaClaseNormalNoIncluida(): Promise<AlumnoDeAsistencia> {
      await recuperacionDelLunesA('18:00');
      const alumno = await alumnoQueRenueva();
      await ejecutarComo(
        'propietario',
        `UPDATE matricula_horarios mh SET agregada_en = $4 FROM clases c
          WHERE mh.academia_id = $1::uuid AND mh.matricula_id = $2::uuid AND c.academia_id = mh.academia_id AND c.id = $3::uuid
            AND c.dia_semana = mh.dia_semana AND c.hora_inicio = mh.hora_inicio`,
        [A(), alumno.matriculaId, esc.e.miercoles.id, EN('18:30')],
        { academiaId: A() },
      );
      return alumno;
    }

    it('el registro posterior de las 18:05 registra la recuperación (no CLASE_NO_INCLUIDA) con tipo RECUPERACION', async () => {
      const alumno = await conLaClaseNormalNoIncluida();

      const respuesta = await registrarPosterior(
        ctx,
        secretariaEn(EN('20:30')),
        alumno.alumnoId,
        MIERCOLES_9_DIC,
        '18:05',
      );

      const resultado = resultadoDe(respuesta, 201);
      expect(Object.keys(resultado)).toContain('recuperacion');
      expect((await asistenciasDe(A(), alumno.alumnoId)).map((fila) => fila.tipo)).toEqual(['RECUPERACION']);
    });

    it('la tarea solo registra la falta de la recuperación (la clase normal no incluida no genera falta)', async () => {
      const alumno = await conLaClaseNormalNoIncluida();

      await ejecutarFaltas(ctx, EN('20:00'));

      expect(await faltasDe(alumno)).toEqual([{ claseId: esc.e.lunes.id, fecha: MIERCOLES_9_DIC, cubierta: false }]);
    });

    it('el marcado a las 18:05 no responde CLASE_NO_INCLUIDA: registra la recuperación', async () => {
      const alumno = await conLaClaseNormalNoIncluida();

      const respuesta = await marcar(ctx, 'QR', secretariaEn(EN('18:05')), alumno);

      expect(Object.keys(resultadoDe(respuesta, 201))).toContain('recuperacion');
    });
  });
});
