// spec: 038-cupo-por-hora (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { ponerHorario, sesionesAsistidas, sesionesFaltadas } from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  clasesUsadasDe,
  en,
  enLima,
  LUNES,
  marcar,
  marcarManual,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cambiarNivel,
  cambiarNivelConHorario,
  delIntermedio,
  type EscenarioDeNivel,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import { detalleCierreApi, sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, registrarPosterior } from '../../utilidades/escenario-faltas';
import { cambiarHorario, crearAlumnoPagadoDeHorario } from '../../utilidades/escenario-horario';
import { sembrarRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  type AppInscripciones,
  AHORA_005,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  leerMatriculas,
  rutaPublica,
} from '../../utilidades/inscripciones';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 13 b (crítico, DT-15, P-1 de 017b; ronda 1, falla F1): cada cierre se recupera una sola vez por hora del horario, también al cambiar de nivel. Al cambiar el `nivel` de una fila que conserva día y
// hora, `nivel_desde` queda en «ahora»; si la ocurrencia cerrada empezó antes, la recuperación de la clase de ahora es del alumno solo si empieza después de `nivel_desde` y no tiene ya una asistencia o una
// falta de la recuperación de ese mismo cierre con otra clase de ese día y hora. Con una asistencia de recuperación a la misma fecha y hora, otra marca responde 409 y no descuenta.
// Escenario: el cierre del lunes 16/11 de 18:00 a 19:00; el alumno BASICO de los lunes, miércoles y viernes a las 18:00 pasa a INTERMEDIO con las tres clases de ese nivel a las mismas horas.
// Se cambia de nivel por las dos vías: el cambio de nivel con horario y el cambio de nivel sin horario seguido del cambio de horario.
// Lecturas elegidas: (1) «como quien no tiene clase» es `FUERA_DE_HORARIO`, al marcar y al registrar después; (2) «empieza después» es estricto: un cambio a la hora exacta de inicio ya no la da;
// (3) las filas recién agregadas y las que ya tenían el nivel nuevo dejan `nivel_desde` nulo; un cambio posterior sin cambio de nivel conserva el que había.

const JUEVES = '2026-11-19';
const VIERNES = '2026-11-20';
const SABADO = '2026-11-21';
const LUNES_SIGUIENTE = '2026-11-23';

type ViaDeCambio = 'cambio de nivel con horario' | 'cambio de nivel sin horario y después de horario';
const VIAS_DE_CAMBIO: readonly ViaDeCambio[] = [
  'cambio de nivel con horario',
  'cambio de nivel sin horario y después de horario',
];

interface Franja {
  fecha: string;
  hora: string;
}

interface FilaConNivelDesde {
  dia: number;
  hora: string;
  nivel: string;
  nivel_desde: string | null;
}

async function nivelDesdeDe(academiaId: string, matriculaId: string): Promise<FilaConNivelDesde[]> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT dia_semana AS dia, to_char(hora_inicio, 'HH24:MI') AS hora, nivel::text AS nivel, nivel_desde
       FROM matricula_horarios WHERE academia_id = $1::uuid AND matricula_id = $2::uuid ORDER BY dia_semana, hora_inicio`,
    [academiaId, matriculaId],
    { academiaId },
  );
  return (rows as (Omit<FilaConNivelDesde, 'nivel_desde'> & { nivel_desde: Date | null })[]).map((fila) => ({
    ...fila,
    nivel_desde: fila.nivel_desde?.toISOString() ?? null,
  }));
}

describe('cambio de nivel y recuperaciones de un cierre (criterio 13 b)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const nuevoAlumno = () =>
    crearAlumnoPagadoDeHorario(ctx, esc, {
      claseIds: [esc.e.lunes.id, esc.e.miercoles.id, esc.e.viernes.id],
    });

  /** El cierre del lunes `fecha` de 18:00 a 19:00, con la recuperación de la clase BASICO y la de la INTERMEDIO. */
  async function cierreConRecuperaciones(basico: Franja, intermedio: Franja, fecha: string = LUNES): Promise<string> {
    const cierre = await sembrarCierre(esc, { fecha, horaInicio: '18:00', horaFin: '19:00' });
    for (const [claseId, franja] of [
      [esc.e.lunes.id, basico],
      [esc.e.intermedioLunes.id, intermedio],
    ] as const) {
      await sembrarRecuperacion(esc, { cierreId: cierre.id, claseId, fecha: franja.fecha, horaInicio: franja.hora });
    }
    return cierre.id;
  }

  async function pasarAIntermedio(via: ViaDeCambio, alumno: AlumnoDeAsistencia, cuando: Date): Promise<void> {
    const cookie = en(ctx, esc, cuando).admin;
    if (via === 'cambio de nivel con horario') {
      const cambio = await cambiarNivelConHorario(ctx, cookie, alumno.alumnoId, alumno.matriculaId, delIntermedio(esc));
      expect(cambio.status, cambio.texto.slice(0, 500)).toBe(200);
      return;
    }
    const nivel = await cambiarNivel(ctx, cookie, alumno.alumnoId);
    expect(nivel.status, nivel.texto.slice(0, 500)).toBe(200);
    const horario = await cambiarHorario(ctx, cookie, alumno.matriculaId, delIntermedio(esc));
    expect(horario.status, horario.texto.slice(0, 500)).toBe(200);
  }

  const secretaria = (fecha: string, hora: string) => en(ctx, esc, enLima(fecha, hora)).secretaria;
  const marcarA = (alumno: AlumnoDeAsistencia, fecha: string, hora: string) =>
    marcarManual(ctx, secretaria(fecha, hora), alumno.alumnoId);
  const asistenciasDelAlumno = async (alumno: AlumnoDeAsistencia) =>
    (await sesionesAsistidas(A()))
      .filter((s) => s.alumno_id === alumno.alumnoId)
      .map((s) => [s.fecha, s.hora, s.tipo, s.clase_id]);
  /** Solo las faltas de las recuperaciones (de las 08:00 y las 10:00): la tarea registra además las de sus clases normales de la tarde, que aquí no se miran. */
  const faltasDelAlumno = async (alumno: AlumnoDeAsistencia) =>
    (await sesionesFaltadas(A()))
      .filter((s) => s.alumno_id === alumno.alumnoId && (s.hora === '08:00' || s.hora === '10:00'))
      .map((s) => [s.fecha, s.hora, s.clase_id]);

  describe('(a) dos recuperaciones a la misma fecha y hora: una sola clase usada', () => {
    const MISMA: Franja = { fecha: JUEVES, hora: '10:00' };

    it.each<[ViaDeCambio, Via]>([
      ['cambio de nivel con horario', 'QR'],
      ['cambio de nivel con horario', 'MANUAL'],
      ['cambio de nivel sin horario y después de horario', 'QR'],
      ['cambio de nivel sin horario y después de horario', 'MANUAL'],
    ])(
      'criterio 13 b: marca como BASICO, %s y la segunda marca (%s) responde 409 de ya registrada y no descuenta',
      async (viaDeCambio, via) => {
        await cierreConRecuperaciones(MISMA, MISMA);
        const alumno = await nuevoAlumno();
        resultadoDe(await marcar(ctx, via, secretaria(JUEVES, '10:02'), alumno));
        await pasarAIntermedio(viaDeCambio, alumno, enLima(JUEVES, '10:04'));

        const segunda = await marcar(ctx, via, secretaria(JUEVES, '10:06'), alumno);

        rechazoDe(segunda, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
        expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
        expect(await asistenciasDelAlumno(alumno)).toEqual([[JUEVES, '10:00', 'RECUPERACION', esc.e.lunes.id]]);
        await ejecutarFaltas(ctx, enLima(JUEVES, '11:00'));
        expect(await faltasDelAlumno(alumno)).toEqual([]);
      },
    );

    it.each(VIAS_DE_CAMBIO)('criterio 13 b: tampoco por el registro posterior después del %s', async (viaDeCambio) => {
      await cierreConRecuperaciones(MISMA, MISMA);
      const alumno = await nuevoAlumno();
      resultadoDe(await marcarA(alumno, JUEVES, '10:02'));
      await pasarAIntermedio(viaDeCambio, alumno, enLima(JUEVES, '10:04'));

      const posterior = await registrarPosterior(
        ctx,
        en(ctx, esc, enLima(VIERNES, '08:00')).admin,
        alumno.alumnoId,
        JUEVES,
        '10:03',
      );

      rechazoDe(posterior, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      expect(await asistenciasDelAlumno(alumno)).toHaveLength(1);
    });
  });

  describe.each(VIAS_DE_CAMBIO)('con el %s', (viaDeCambio) => {
    const DEL_BASICO: Franja = { fecha: JUEVES, hora: '10:00' };
    const DEL_INTERMEDIO: Franja = { fecha: SABADO, hora: '10:00' };

    /** Recuperó con la clase BASICO el jueves y cambia de nivel ese día a las 12:00. */
    async function yaRecupero(): Promise<AlumnoDeAsistencia> {
      await cierreConRecuperaciones(DEL_BASICO, DEL_INTERMEDIO);
      const alumno = await nuevoAlumno();
      resultadoDe(await marcarA(alumno, JUEVES, '10:02'));
      await pasarAIntermedio(viaDeCambio, alumno, enLima(JUEVES, '12:00'));
      return alumno;
    }

    /** La clase BASICO recuperó el jueves, él no fue y la falta ya está registrada; cambia de nivel ese día a las 12:00. */
    async function yaTieneFalta(): Promise<AlumnoDeAsistencia> {
      await cierreConRecuperaciones(DEL_BASICO, DEL_INTERMEDIO);
      const alumno = await nuevoAlumno();
      await ejecutarFaltas(ctx, enLima(JUEVES, '11:00'));
      expect(await faltasDelAlumno(alumno)).toEqual([[JUEVES, '10:00', esc.e.lunes.id]]);
      await pasarAIntermedio(viaDeCambio, alumno, enLima(JUEVES, '12:00'));
      return alumno;
    }

    it('criterio 13 b (a2): quien ya recuperó con la clase anterior no puede marcar la recuperación de la nueva otro día, ni se le descuenta', async () => {
      const alumno = await yaRecupero();

      const sabado = await marcarA(alumno, SABADO, '10:05');

      rechazoDe(sabado, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(1);
      expect(await asistenciasDelAlumno(alumno)).toHaveLength(1);
    });

    it('criterio 13 b (b): quien ya recuperó con la clase anterior no recibe una falta por la recuperación de la nueva', async () => {
      const alumno = await yaRecupero();

      await ejecutarFaltas(ctx, enLima(SABADO, '11:00'));

      expect(await faltasDelAlumno(alumno)).toEqual([]);
    });

    it('criterio 13 b (b2): con la falta de la recuperación anterior ya registrada, no hay una segunda falta', async () => {
      const alumno = await yaTieneFalta();

      await ejecutarFaltas(ctx, enLima(SABADO, '11:00'));

      expect(await faltasDelAlumno(alumno)).toEqual([[JUEVES, '10:00', esc.e.lunes.id]]);
    });

    it('criterio 13 b (b2): con la falta de la recuperación anterior ya registrada, tampoco puede marcar la de la clase nueva', async () => {
      const alumno = await yaTieneFalta();

      const sabado = await marcarA(alumno, SABADO, '10:05');

      rechazoDe(sabado, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
      expect(await asistenciasDelAlumno(alumno)).toEqual([]);
    });

    it('criterio 13 b (c): una recuperación de la clase nueva anterior al cambio no genera falta', async () => {
      await cierreConRecuperaciones({ fecha: SABADO, hora: '10:00' }, { fecha: JUEVES, hora: '08:00' });
      const alumno = await nuevoAlumno();
      await pasarAIntermedio(viaDeCambio, alumno, enLima(JUEVES, '12:00'));

      await ejecutarFaltas(ctx, enLima(JUEVES, '12:05'));

      expect(await faltasDelAlumno(alumno)).toEqual([]);
    });

    it('criterio 13 b (c): una recuperación de la clase nueva anterior al cambio tampoco se registra después', async () => {
      await cierreConRecuperaciones({ fecha: SABADO, hora: '10:00' }, { fecha: JUEVES, hora: '08:00' });
      const alumno = await nuevoAlumno();
      await pasarAIntermedio(viaDeCambio, alumno, enLima(JUEVES, '12:00'));

      const posterior = await registrarPosterior(
        ctx,
        en(ctx, esc, enLima(JUEVES, '13:00')).admin,
        alumno.alumnoId,
        JUEVES,
        '08:05',
      );

      rechazoDe(posterior, 'FUERA_DE_HORARIO', 'AMARILLA');
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
      expect(await asistenciasDelAlumno(alumno)).toEqual([]);
    });

    it('criterio 13 b (d): quien aún no recuperó marca la recuperación de su clase nueva posterior al cambio', async () => {
      await cierreConRecuperaciones(DEL_BASICO, DEL_INTERMEDIO);
      const alumno = await nuevoAlumno();
      await pasarAIntermedio(viaDeCambio, alumno, enLima('2026-11-18', '12:00'));

      const resultado = resultadoDe(await marcarA(alumno, SABADO, '10:05'));

      expect(resultado.clases).toEqual({ usadas: 1, totales: 12, restantes: 11 });
      expect(await asistenciasDelAlumno(alumno)).toEqual([[SABADO, '10:00', 'RECUPERACION', esc.e.intermedioLunes.id]]);
    });

    it('criterio 13 b (d): si no va, tiene la falta de su clase nueva y ninguna de la anterior', async () => {
      await cierreConRecuperaciones(DEL_BASICO, DEL_INTERMEDIO);
      const alumno = await nuevoAlumno();
      await pasarAIntermedio(viaDeCambio, alumno, enLima('2026-11-18', '12:00'));

      await ejecutarFaltas(ctx, enLima(JUEVES, '11:00'));
      await ejecutarFaltas(ctx, enLima(SABADO, '11:00'));

      expect(await faltasDelAlumno(alumno)).toEqual([[SABADO, '10:00', esc.e.intermedioLunes.id]]);
    });
  });

  describe('bordes de `nivel_desde`', () => {
    it.each<[string, string[][]]>([
      ['09:59:59.999', [[JUEVES, '10:00']]],
      ['10:00:00.000', []],
    ])(
      'criterio 13 b: cambiando a las %s, la recuperación de la clase nueva de las 10:00 es suya solo si empieza después',
      async (hora, esperadas) => {
        await cierreConRecuperaciones({ fecha: SABADO, hora: '10:00' }, { fecha: JUEVES, hora: '10:00' });
        const alumno = await nuevoAlumno();
        await pasarAIntermedio('cambio de nivel con horario', alumno, enLima(JUEVES, hora));

        await ejecutarFaltas(ctx, enLima(JUEVES, '11:00'));

        expect((await faltasDelAlumno(alumno)).map((falta) => falta.slice(0, 2))).toEqual(esperadas);
      },
    );

    it('criterio 13 b: haber recuperado un cierre no le quita la recuperación de otro cierre de la misma hora', async () => {
      await cierreConRecuperaciones({ fecha: JUEVES, hora: '10:00' }, { fecha: '2026-11-26', hora: '10:00' });
      await cierreConRecuperaciones(
        { fecha: '2026-11-28', hora: '10:00' },
        { fecha: '2026-11-27', hora: '10:00' },
        LUNES_SIGUIENTE,
      );
      const alumno = await nuevoAlumno();
      resultadoDe(await marcarA(alumno, JUEVES, '10:02'));
      await pasarAIntermedio('cambio de nivel con horario', alumno, enLima('2026-11-24', '12:00'));

      const delPrimero = await marcarA(alumno, '2026-11-26', '10:05');
      rechazoDe(delPrimero, 'FUERA_DE_HORARIO', 'AMARILLA');
      const resultado = resultadoDe(await marcarA(alumno, '2026-11-27', '10:05'));

      expect(resultado.clases.usadas).toBe(2);
    });

    it('criterio 13 b: un cierre posterior al cambio se recupera con la clase nueva como siempre', async () => {
      const alumno = await nuevoAlumno();
      await pasarAIntermedio('cambio de nivel con horario', alumno, enLima('2026-11-18', '12:00'));
      await cierreConRecuperaciones(
        { fecha: '2026-11-26', hora: '10:00' },
        { fecha: '2026-11-28', hora: '10:00' },
        LUNES_SIGUIENTE,
      );

      resultadoDe(await marcarA(alumno, '2026-11-28', '10:05'));

      expect(await asistenciasDelAlumno(alumno)).toEqual([
        ['2026-11-28', '10:00', 'RECUPERACION', esc.e.intermedioLunes.id],
      ]);
    });
  });

  describe('(e) el detalle del cierre y el panel del alumno', () => {
    async function apariciones(cierreId: string, alumnoId: string) {
      const respuesta = await detalleCierreApi(ctx, en(ctx, esc, enLima(VIERNES, '09:00')).admin, cierreId);
      expect(respuesta.status, respuesta.texto.slice(0, 400)).toBe(200);
      const detalle = respuesta.body as unknown as {
        clases: { id: string; alumnos: { id: string }[] }[];
        horariosSinClase: { alumnos: { id: string }[] }[];
      };
      return {
        intermedio: detalle.clases
          .filter((c) => c.id === esc.e.intermedioLunes.id)
          .flatMap((c) => c.alumnos)
          .filter((a) => a.id === alumnoId).length,
        total: [...detalle.clases, ...detalle.horariosSinClase]
          .flatMap((c) => c.alumnos)
          .filter((a) => a.id === alumnoId).length,
      };
    }

    async function recuperacionesEnSuPanel(alumno: AlumnoDeAsistencia): Promise<(string | null)[]> {
      const instante = enLima(VIERNES, '09:00');
      ctx.reloj.fijar(instante);
      const respuesta = await ctx.http.get('/api/mi-panel/cierres', {
        cookie: cookieDeUsuario({ id: alumno.usuarioId, academiaId: A(), rol: 'ALUMNO' }, instante),
      });
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      return (respuesta.body?.['cierres'] as { fecha: string; recuperacion: { fecha: string } | null }[])
        .filter((c) => c.fecha === LUNES)
        .map((c) => c.recuperacion?.fecha ?? null);
    }

    async function recuperadoYCambiado(): Promise<{ cierreId: string; alumno: AlumnoDeAsistencia }> {
      const cierreId = await cierreConRecuperaciones(
        { fecha: JUEVES, hora: '10:00' },
        { fecha: SABADO, hora: '10:00' },
      );
      const alumno = await nuevoAlumno();
      resultadoDe(await marcarA(alumno, JUEVES, '10:02'));
      await pasarAIntermedio('cambio de nivel con horario', alumno, enLima(JUEVES, '12:00'));
      return { cierreId, alumno };
    }

    it('criterio 13 b (e): quien ya recuperó no cuenta otra vez en la clase nueva del detalle del cierre', async () => {
      const { cierreId, alumno } = await recuperadoYCambiado();

      const cuenta = await apariciones(cierreId, alumno.alumnoId);

      expect(cuenta.intermedio).toBe(0);
      expect(cuenta.total).toBeLessThanOrEqual(1);
    });

    it('criterio 13 b: su panel no le muestra la recuperación de la clase nueva de un cierre que ya recuperó', async () => {
      const { alumno } = await recuperadoYCambiado();

      expect(await recuperacionesEnSuPanel(alumno)).not.toContain(SABADO);
    });

    it('criterio 13 b (d, control): quien aún no recuperó cuenta una vez en la clase nueva y ve su recuperación', async () => {
      const cierreId = await cierreConRecuperaciones(
        { fecha: JUEVES, hora: '10:00' },
        { fecha: SABADO, hora: '10:00' },
      );
      const alumno = await nuevoAlumno();
      await pasarAIntermedio('cambio de nivel con horario', alumno, enLima('2026-11-18', '12:00'));

      expect(await apariciones(cierreId, alumno.alumnoId)).toEqual({ intermedio: 1, total: 1 });
      expect(await recuperacionesEnSuPanel(alumno)).toEqual([SABADO]);
    });
  });

  describe('(g) sin cambio de nivel nada cambia', () => {
    async function cambiaDeHorario(): Promise<AlumnoDeAsistencia> {
      await cierreConRecuperaciones({ fecha: JUEVES, hora: '10:00' }, { fecha: SABADO, hora: '10:00' });
      const alumno = await nuevoAlumno();
      const cambio = await cambiarHorario(ctx, en(ctx, esc, enLima('2026-11-18', '12:00')).admin, alumno.matriculaId, [
        esc.e.lunes.id,
        esc.miercoles19.id,
        esc.e.viernes.id,
      ]);
      expect(cambio.status, cambio.texto.slice(0, 500)).toBe(200);
      return alumno;
    }

    it('criterio 13 b (control): tras un cambio de horario que conserva el lunes, marca la recuperación de su clase', async () => {
      const alumno = await cambiaDeHorario();

      resultadoDe(await marcarA(alumno, JUEVES, '10:05'));

      expect(await asistenciasDelAlumno(alumno)).toEqual([[JUEVES, '10:00', 'RECUPERACION', esc.e.lunes.id]]);
    });

    it('criterio 13 b (control): tras ese cambio de horario, si no va tiene su falta', async () => {
      const alumno = await cambiaDeHorario();

      await ejecutarFaltas(ctx, enLima(JUEVES, '11:00'));

      expect(await faltasDelAlumno(alumno)).toEqual([[JUEVES, '10:00', esc.e.lunes.id]]);
    });
  });

  describe('(f) la columna `nivel_desde`', () => {
    const AL_CAMBIAR = enLima('2026-11-18', '12:00');
    const fila = (dia: number, hora: string, nivel: string, nivel_desde: string | null): FilaConNivelDesde => ({
      dia,
      hora,
      nivel,
      nivel_desde,
    });

    it('criterio 13 b: `matricula_horarios.nivel_desde` es un instante con zona, admite nulos y no tiene valor por defecto', async () => {
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT data_type, is_nullable, column_default FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'matricula_horarios' AND column_name = 'nivel_desde'`,
      );

      expect(rows).toEqual([{ data_type: 'timestamp with time zone', is_nullable: 'YES', column_default: null }]);
    });

    it('criterio 13 b: el cambio de nivel sin horario no toca las filas: `nivel_desde` sigue nulo', async () => {
      const alumno = await nuevoAlumno();

      const cambio = await cambiarNivel(ctx, en(ctx, esc, AL_CAMBIAR).admin, alumno.alumnoId);

      expect(cambio.status, cambio.texto.slice(0, 500)).toBe(200);
      expect(await nivelDesdeDe(A(), alumno.matriculaId)).toEqual([
        fila(1, '18:00', 'BASICO', null),
        fila(3, '18:00', 'BASICO', null),
        fila(5, '18:00', 'BASICO', null),
      ]);
    });

    it.each(VIAS_DE_CAMBIO)(
      'criterio 13 b: con el %s, queda en «ahora» en las filas que cambian de nivel y nulo en la recién agregada',
      async (viaDeCambio) => {
        const alumno = await nuevoAlumno();
        await ponerHorario(A(), alumno.matriculaId, [
          { dia: 1, hora: '18:00' },
          { dia: 3, hora: '18:00' },
          { dia: 5, hora: '19:00' },
        ]);

        await pasarAIntermedio(viaDeCambio, alumno, AL_CAMBIAR);

        const ahora = AL_CAMBIAR.toISOString();
        expect(await nivelDesdeDe(A(), alumno.matriculaId)).toEqual([
          fila(1, '18:00', 'INTERMEDIO', ahora),
          fila(3, '18:00', 'INTERMEDIO', ahora),
          fila(5, '18:00', 'INTERMEDIO', null),
        ]);
      },
    );

    it('criterio 13 b: la fila que ya tenía el nivel nuevo lo conserva con `nivel_desde` nulo', async () => {
      const alumno = await nuevoAlumno();
      await ponerHorario(A(), alumno.matriculaId, [
        { dia: 1, hora: '18:00' },
        { dia: 3, hora: '18:00', nivel: 'INTERMEDIO' },
        { dia: 5, hora: '18:00' },
      ]);

      await pasarAIntermedio('cambio de nivel sin horario y después de horario', alumno, AL_CAMBIAR);

      const ahora = AL_CAMBIAR.toISOString();
      expect(await nivelDesdeDe(A(), alumno.matriculaId)).toEqual([
        fila(1, '18:00', 'INTERMEDIO', ahora),
        fila(3, '18:00', 'INTERMEDIO', null),
        fila(5, '18:00', 'INTERMEDIO', ahora),
      ]);
    });

    it('criterio 13 b: un cambio de horario posterior sin cambio de nivel conserva el `nivel_desde` de las filas que se quedan y deja nulo en la que entra', async () => {
      const viernes17 = await crearClaseDePrueba(A(), esc.interViernes.entrenador_id, {
        nivel: 'INTERMEDIO',
        dia_semana: 5,
        hora_inicio: '17:00',
        aforo: 20,
      });
      const alumno = await nuevoAlumno();
      await pasarAIntermedio('cambio de nivel con horario', alumno, AL_CAMBIAR);

      const cambio = await cambiarHorario(ctx, en(ctx, esc, enLima(VIERNES, '12:00')).admin, alumno.matriculaId, [
        esc.e.intermedioLunes.id,
        esc.interMiercoles.id,
        viernes17.id,
      ]);

      expect(cambio.status, cambio.texto.slice(0, 500)).toBe(200);
      const ahora = AL_CAMBIAR.toISOString();
      expect(await nivelDesdeDe(A(), alumno.matriculaId)).toEqual([
        fila(1, '18:00', 'INTERMEDIO', ahora),
        fila(3, '18:00', 'INTERMEDIO', ahora),
        fila(5, '17:00', 'INTERMEDIO', null),
      ]);
    });
  });
});

describe('`nivel_desde` al inscribir (criterio 13 b)', () => {
  let ctx: AppInscripciones;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('criterio 13 b (f): las filas de una inscripción nueva llevan `nivel_desde` nulo', async () => {
    ctx.reloj.fijar(AHORA_005);
    const e = await crearEscenarioInscripcion();
    const cuerpo = await cuerpoInscripcion(e, { clases: [e.lunes17, e.miercoles, e.viernes] });

    const respuesta = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    const [matricula] = await leerMatriculas(e.A.id);
    const filas = await nivelDesdeDe(e.A.id, (matricula as { id: string }).id);
    expect(filas.map((f) => f.nivel_desde)).toEqual([null, null, null]);
  });
});
