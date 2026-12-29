// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  instantaneaDeLoRegistrado,
  ponerHorario,
  sesionesAsistidas,
  sesionesFaltadas,
} from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  cambiarMatricula,
  crearAlumnoDeAsistencia,
  en,
  enLima,
  type EscenarioDeAsistencia,
  LUNES,
  marcar,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import {
  ejecutarFaltas,
  inasistenciasDe,
  prepararEscenarioDe009b,
  registrarPosterior,
} from '../../utilidades/escenario-faltas';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';

// Criterio 8 (crítico, D-08, D-16): la tarea registra la falta de quien no marcó en un horario sin entrenador, con las condiciones de la 009b y la 010c; con la falta ya registrada, crear la clase y volver a correr la
// tarea no deja otra. Borde: la sesión de 20:00 a 21:00 del 31/12 con el proceso en `TZ=Asia/Tokyo` es del 31/12 en Lima.
// Criterio 9 (prueba obligatoria, DT-5): una asistencia o falta guardada sin clase sigue sin clase; crear o cambiar clases no cambia filas de `asistencias` ni de `inasistencias`.
// Lecturas elegidas: (1) «las condiciones» = matrícula del día con pago confirmado, con clases por usar, alumno no inactivo, sin cierre, y la ocurrencia posterior a la creación de la matrícula y a `agregada_en`;
// (2) dos horas distintas del mismo día son dos sesiones («única por alumno, fecha y hora», criterio 6).

describe('las faltas sin clase (criterios 8 y 9)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    esc = await prepararEscenarioDe009b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const A_LAS_8 = enLima(LUNES, '08:00:00.000');

  async function alumnoSinClase(
    opciones: Parameters<typeof crearAlumnoDeAsistencia>[2] = {},
  ): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDeAsistencia(ctx, esc, opciones);
    await ponerHorario(A(), alumno.matriculaId, [{ dia: 1, hora: '07:00' }]);
    return alumno;
  }

  const faltasDe = async (alumno: Pick<AlumnoDeAsistencia, 'alumnoId'>) =>
    (await sesionesFaltadas(A())).filter((f) => f.alumno_id === alumno.alumnoId);

  const laFalta = (alumno: AlumnoDeAsistencia) => ({
    alumno_id: alumno.alumnoId,
    clase_id: null,
    nivel: 'BASICO',
    hora: '07:00',
    fecha: LUNES,
  });

  const crearLaClase = () =>
    crearClaseDePrueba(A(), esc.e.entrenadorA.id, { nivel: 'BASICO', dia_semana: 1, hora_inicio: '07:00' });

  it('criterio 8: la falta se registra al terminar la hora (a las 07:59:59.999 todavía no), sin clase, con el nivel y la hora, y no descuenta', async () => {
    const alumno = await alumnoSinClase();

    await ejecutarFaltas(ctx, enLima(LUNES, '07:59:59.999'));
    expect(await faltasDe(alumno)).toEqual([]);
    await ejecutarFaltas(ctx, A_LAS_8);

    expect(await faltasDe(alumno)).toEqual([laFalta(alumno)]);
  });

  it('criterio 8: quien marcó sin clase no tiene falta', async () => {
    const alumno = await alumnoSinClase();
    resultadoDe(await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES, '07:05')).secretaria, alumno));

    await ejecutarFaltas(ctx, A_LAS_8);

    expect(await faltasDe(alumno)).toEqual([]);
  });

  it('criterio 8: no hay falta sin clases por usar, con el alumno inactivo, con la matrícula creada o el horario agregado después de las 07:00; sí si se agregó antes', async () => {
    const agotado = await alumnoSinClase({ clasesUsadas: 12 });
    const inactivo = await alumnoSinClase({ estadoDelAlumno: 'INACTIVO' });
    const tarde = await alumnoSinClase({ matriculaCreadaEn: enLima(LUNES, '07:00') });
    const agregadaTarde = await alumnoSinClase();
    await ponerHorario(A(), agregadaTarde.matriculaId, [{ dia: 1, hora: '07:00', agregadaEn: enLima(LUNES, '07:00') }]);
    const agregadaAntes = await alumnoSinClase();
    await ponerHorario(A(), agregadaAntes.matriculaId, [
      { dia: 1, hora: '07:00', agregadaEn: enLima(LUNES, '06:59:59.999') },
    ]);

    await ejecutarFaltas(ctx, A_LAS_8);

    for (const alumno of [agotado, inactivo, tarde, agregadaTarde]) expect(await faltasDe(alumno)).toEqual([]);
    expect(await faltasDe(agregadaAntes)).toEqual([laFalta(agregadaAntes)]);
  });

  it('criterio 8: con la piscina cerrada de 07:00 a 08:00 no hay falta', async () => {
    const alumno = await alumnoSinClase();
    await sembrarCierre(esc, { fecha: LUNES, horaInicio: '07:00', horaFin: '08:00' });

    await ejecutarFaltas(ctx, A_LAS_8);

    expect(await faltasDe(alumno)).toEqual([]);
  });

  it('criterio 8: con la falta de las 07:00 registrada sin clase, crear la clase y volver a correr la tarea no deja otra fila', async () => {
    const alumno = await alumnoSinClase();
    await ejecutarFaltas(ctx, A_LAS_8);
    const antes = await instantaneaDeLoRegistrado(A());
    await crearLaClase();

    await ejecutarFaltas(ctx, enLima(LUNES, '08:05'));
    await ejecutarFaltas(ctx, enLima('2026-11-17', '08:00'));

    expect(await faltasDe(alumno)).toEqual([laFalta(alumno)]);
    expect(await instantaneaDeLoRegistrado(A())).toBe(antes);
  });

  it('criterio 8: con el lunes 07:00 sin clase y el lunes 18:00 con clase hay una falta por cada hora, cada una con su clase o sin ella', async () => {
    const alumno = await alumnoSinClase();
    await ponerHorario(A(), alumno.matriculaId, [
      { dia: 1, hora: '07:00' },
      { dia: 1, hora: '18:00' },
    ]);

    await ejecutarFaltas(ctx, enLima(LUNES, '19:00'));

    expect((await faltasDe(alumno)).map((f) => [f.hora, f.clase_id])).toEqual([
      ['07:00', null],
      ['18:00', esc.e.lunes.id],
    ]);
  });

  it('criterio 8: el registro posterior cubre la falta sin clase, también si la clase ya existe', async () => {
    const alumno = await alumnoSinClase();
    await ejecutarFaltas(ctx, A_LAS_8);
    await crearLaClase();
    const cookie = en(ctx, esc, enLima(LUNES, '09:00')).secretaria;

    const resultado = resultadoDe(await registrarPosterior(ctx, cookie, alumno.alumnoId, LUNES, '07:05'));

    const faltas = await inasistenciasDe(A(), alumno.alumnoId);
    expect(faltas).toHaveLength(1);
    expect(faltas[0]?.asistencia_id).toBe(resultado.asistencia.id);
  });

  it('criterio 9: lo guardado sin clase sigue sin clase: crear la clase, cambiar su entrenador y su vigencia o desactivarla no cambia ninguna fila de asistencias ni de faltas', async () => {
    const asistio = await alumnoSinClase();
    const falto = await alumnoSinClase();
    resultadoDe(await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES, '07:05')).secretaria, asistio));
    await ejecutarFaltas(ctx, A_LAS_8);
    const antes = await instantaneaDeLoRegistrado(A());
    const otro = await crearEntrenadorDePrueba(A());
    const clase = await crearLaClase();
    const admin = () => en(ctx, esc, enLima(LUNES, '10:00')).admin;
    const patch = async (cuerpo: Record<string, unknown>) => {
      const respuesta = await ctx.http.enviar('PATCH', `/api/clases/${clase.id}`, { cuerpo, cookie: admin() });
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    };

    await patch({ entrenadorId: otro.id });
    await patch({ vigenciaInicio: '2026-11', vigenciaFin: '2026-12' });
    for (const alumno of [asistio, falto]) {
      await cambiarMatricula(A(), alumno.matriculaId, { estado: 'FINALIZADA' });
    }
    await patch({ activo: false });
    await ejecutarFaltas(ctx, enLima(LUNES, '10:00'));

    expect(await instantaneaDeLoRegistrado(A())).toBe(antes);
    expect((await sesionesAsistidas(A())).map((s) => s.clase_id)).toEqual([null]);
    expect((await sesionesFaltadas(A())).map((s) => s.clase_id)).toEqual([null]);
  });

  describe('la sesión de 20:00 a 21:00 del 31/12, con el proceso en TZ=Asia/Tokyo', () => {
    const ZONA_ORIGINAL = process.env['TZ'];
    const ULTIMO_DIA = '2026-12-31';

    beforeAll(() => {
      process.env['TZ'] = 'Asia/Tokyo';
    });
    afterAll(() => {
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    async function alumnoDeDiciembre(): Promise<AlumnoDeAsistencia> {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc);
      await cambiarMatricula(A(), alumno.matriculaId, {
        anio: 2026,
        mes: 12,
        fecha_inicio: '2026-12-01',
        fecha_fin: '2026-12-31',
      });
      // El 31/12/2026 es jueves.
      await ponerHorario(A(), alumno.matriculaId, [{ dia: 4, hora: '20:00' }]);
      return alumno;
    }

    it('criterio 8: la falta se registra a las 21:00 de Lima con la fecha 31/12 (en UTC y en Tokio ya es 2027), y no antes', async () => {
      const alumno = await alumnoDeDiciembre();

      await ejecutarFaltas(ctx, enLima(ULTIMO_DIA, '20:59:59.999'));
      expect(await faltasDe(alumno)).toEqual([]);
      await ejecutarFaltas(ctx, enLima(ULTIMO_DIA, '21:00:00.000'));

      expect(await faltasDe(alumno)).toEqual([
        { alumno_id: alumno.alumnoId, clase_id: null, nivel: 'BASICO', hora: '20:00', fecha: ULTIMO_DIA },
      ]);
    });

    it('criterio 8: la vuelta del 01/01 registra la del 31/12 que no corrió la noche anterior', async () => {
      const alumno = await alumnoDeDiciembre();

      await ejecutarFaltas(ctx, enLima('2027-01-01', '08:00'));

      expect((await faltasDe(alumno)).map((f) => [f.fecha, f.hora])).toEqual([[ULTIMO_DIA, '20:00']]);
    });

    it('criterios 7 y 8: a las 20:59 del 31/12 se marca con la fecha 31/12 y no queda falta', async () => {
      const alumno = await alumnoDeDiciembre();
      const cookie = en(ctx, esc, enLima(ULTIMO_DIA, '20:59')).secretaria;

      const resultado = resultadoDe(await marcar(ctx, 'QR', cookie, alumno));

      expect(resultado.asistencia).toMatchObject({ fecha: ULTIMO_DIA, horaLlegada: '20:59' });
      expect(resultado.clase).toMatchObject({ id: null, horaInicio: '20:00', horaFin: '21:00' });
      await ejecutarFaltas(ctx, enLima(ULTIMO_DIA, '21:00'));
      expect(await faltasDe(alumno)).toEqual([]);
    });
  });
});
