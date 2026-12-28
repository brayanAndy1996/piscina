// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  agendarApi,
  cancelarAgendadaApi,
  cuerpoAgendar,
  cuerpoCancelacionDeAgendada,
} from '../../utilidades/escenario-agenda';
import {
  asistenciasDe,
  comprobarSinErrores,
  marcar,
  rechazoDe,
  resultadoDe,
  type Via,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  leerHabilitacionPorId,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import { conRetencion, type RespuestaApi } from '../../utilidades/inscripciones';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import {
  alumnoDeMarzo,
  type AlumnoExtra,
  codigoDe,
  enLima,
  type Escenario045,
  extrasDe,
  JUE25,
  LUN22,
  MIE24,
  prepararEscenarioDe045,
  sembrarExtra,
  sesiones,
  usadasDe,
  VIE26,
} from './utilidades';

// Criterio 14, segundo párrafo (crítico, RN-14, HU-36; O1): con el plan completo, la recuperable va antes que la recuperación de cierre.
// El montaje es el del ataque: la recuperable se agenda primero (por la API, jueves 25/03 a las 18:00) y después se le asigna a esa misma fecha y hora la recuperación del cierre de su clase del miércoles 24/03 (por la API).
// Con clases restantes gana la recuperación de cierre, como hoy; sin recuperable a esa hora, SIN_CLASES_RESTANTES, como hoy. A esa hora hay una sola asistencia y el registro posterior cubre la falta de esa hora.

interface Marcado {
  asistencia: { id: string; registroPosterior: boolean };
  clase: { id: string };
  clases: { usadas: number; totales: number; restantes: number };
  repetida: boolean;
  claseExtra?: boolean;
  recuperacion?: unknown;
  recuperacionAgendada?: { mesOrigen: string; fechaLimite: string };
}

const HABILITACION_DE_LA_AGENDADA = { mesOrigen: '2027-02', fechaLimite: '2027-03-31' };

describe('con el plan completo, la recuperable va antes que la recuperación de un cierre (criterio 14, O1)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045(ctx, { rutas: false });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const sesionDe = (fecha: string, hora: string) => sesiones(ctx, esc, enLima(fecha, hora));
  const secretaria = (fecha: string, hora: string) => sesionDe(fecha, hora).secretaria;
  const leer = (a: AlumnoExtra, fecha: string, hora: string, via: Via = 'QR', sobre: Record<string, unknown> = {}) =>
    marcar(ctx, via, secretaria(fecha, hora), a, sobre);

  interface Caso {
    a: AlumnoExtra;
    origenId: string;
    habilitacionId: string;
    agendadaId: string | null;
  }

  /**
   * LMV 18:00 con `usadas` de 12. Si `agendada`, se le agenda por la API una recuperable de febrero el jueves 25/03 a las 18:00 (y con `cancelada`, se cancela). Después se cierra su clase del miércoles 24/03 y se le asigna
   * por la API su recuperación ese mismo jueves 25/03 a las 18:00.
   */
  async function montar(
    usadas: number,
    opciones: { agendada?: boolean; cancelada?: boolean; pagado?: boolean } = {},
  ): Promise<Caso> {
    const a = await alumnoDeMarzo(esc, { usadas, pagado: opciones.pagado });
    const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: a.alumnoId,
      matriculaOrigenId: origenId,
      fechaLimite: '2027-03-31',
      autorizadoEn: enLima('2027-03-01', '10:00'),
    });
    let agendadaId: string | null = null;
    if (opciones.agendada !== false) {
      const agenda = await agendarApi(
        ctx,
        secretaria(LUN22, '10:00'),
        habilitacion.id,
        cuerpoAgendar(esc.jueves18.id, JUE25),
      );
      expect(agenda.status, agenda.texto).toBe(201);
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT id FROM recuperaciones_agendadas WHERE academia_id = $1::uuid AND clase_recuperable_id = $2::uuid`,
        [A(), habilitacion.id],
        { academiaId: A() },
      );
      agendadaId = (rows[0] as { id: string }).id;
      if (opciones.cancelada) {
        const cancelacion = await cancelarAgendadaApi(
          ctx,
          secretaria(LUN22, '10:05'),
          agendadaId,
          cuerpoCancelacionDeAgendada(),
        );
        expect(cancelacion.status, cancelacion.texto).toBe(200);
      }
    }
    const cierre = await sembrarCierre(esc, {
      fecha: MIE24,
      horaInicio: '18:00',
      horaFin: '19:00',
      registradoEn: enLima(LUN22, '09:00'),
    });
    const asignacion = await asignarRecuperacionApi(
      ctx,
      sesionDe(LUN22, '10:10').admin,
      cierre.id,
      esc.e.miercoles.id,
      cuerpoRecuperacion({ fecha: JUE25, horaInicio: '18:00' }),
    );
    expect(asignacion.status, asignacion.texto).toBe(200);
    return { a, origenId, habilitacionId: habilitacion.id, agendadaId };
  }

  const usadasDeLaHabilitacion = async (caso: Caso) => (await leerHabilitacionPorId(A(), caso.habilitacionId)).usadas;

  async function asistenciaDeLaAgendada(caso: Caso): Promise<string | null> {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT asistencia_id FROM recuperaciones_agendadas WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [A(), caso.agendadaId],
      { academiaId: A() },
    );
    return (rows[0] as { asistencia_id: string | null }).asistencia_id;
  }

  /** El 201 usó la recuperable: descuenta de su habilitación y no del plan, con la matrícula de origen y la clase de la agendada, y la enlaza. */
  async function comprobarDeLaRecuperable(respuesta: RespuestaApi, caso: Caso): Promise<Marcado> {
    const resultado = resultadoDe(respuesta) as unknown as Marcado;
    expect(resultado.recuperacionAgendada).toEqual(HABILITACION_DE_LA_AGENDADA);
    expect(resultado.recuperacion).toBeUndefined();
    expect(resultado.claseExtra).toBeUndefined();
    expect(resultado.clase.id).toBe(esc.jueves18.id);
    expect(resultado.clases).toEqual({ usadas: 1, totales: 2, restantes: 1 });
    expect(await usadasDeLaHabilitacion(caso)).toBe(1);
    expect(await usadasDe(caso.a)).toBe(12);
    const fila = (await asistenciasDe(A(), caso.a.alumnoId)).find((f) => f.id === resultado.asistencia.id);
    expect(fila).toMatchObject({ tipo: 'RECUPERACION', clase_id: esc.jueves18.id, matricula_id: caso.origenId });
    expect(await asistenciaDeLaAgendada(caso)).toBe(resultado.asistencia.id);
    return resultado;
  }

  describe('con el plan completo, la lectura usa la recuperable', () => {
    it.each<Via>(['QR', 'MANUAL'])('por %s a las 18:05: 201 con recuperacionAgendada', async (via) => {
      const caso = await montar(12);

      const respuesta = await leer(caso.a, JUE25, '18:05', via);

      await comprobarDeLaRecuperable(respuesta, caso);
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(1);
    });

    it('a esa hora hay una sola asistencia: la misma clave repite con 200 y otra clave responde ASISTENCIA_YA_REGISTRADA', async () => {
      const caso = await montar(12);
      const clave = randomUUID();
      const primera = await comprobarDeLaRecuperable(
        await leer(caso.a, JUE25, '18:05', 'QR', { claveIdempotencia: clave }),
        caso,
      );

      const repetida = resultadoDe(
        await leer(caso.a, JUE25, '18:06', 'QR', { claveIdempotencia: clave }),
        200,
      ) as unknown as Marcado;
      rechazoDe(await leer(caso.a, JUE25, '18:10'), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      rechazoDe(await leer(caso.a, JUE25, '18:15', 'MANUAL'), 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');

      expect(repetida.repetida).toBe(true);
      expect(repetida.asistencia).toEqual(primera.asistencia);
      expect(repetida.recuperacionAgendada).toEqual(HABILITACION_DE_LA_AGENDADA);
      expect(repetida.clases).toEqual(primera.clases);
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(1);
      expect(await usadasDeLaHabilitacion(caso)).toBe(1);
      expect(await usadasDe(caso.a)).toBe(12);
    });

    it('dos lecturas a la vez con claves distintas: una 201 y la otra ASISTENCIA_YA_REGISTRADA, una asistencia y un descuento', async () => {
      const caso = await montar(12);
      const cookie = secretaria(JUE25, '18:05');

      const { resultados, todasEsperaron } = await conRetencion({
        academiaId: A(),
        retener: async (retenedor) => {
          await retenedor.consultar(
            `SELECT id FROM alumnos WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE`,
            [A(), caso.a.alumnoId],
          );
        },
        enviar: [() => marcar(ctx, 'QR', cookie, caso.a), () => marcar(ctx, 'MANUAL', cookie, caso.a)],
        enOrden: true,
        liberar: 'COMMIT',
      });
      // Gana cualquiera de las dos: PostgreSQL no garantiza que se despierten en el orden en que llegaron (018b, criterio 32).
      const [ganadora, otra] = [...resultados].sort((x, y) => x.status - y.status) as [RespuestaApi, RespuestaApi];

      expect(todasEsperaron, resultados.map((r) => r.texto.slice(0, 200)).join(' / ')).toBe(true);
      comprobarSinErrores(resultados);
      await comprobarDeLaRecuperable(ganadora, caso);
      rechazoDe(otra, 'ASISTENCIA_YA_REGISTRADA', 'AMARILLA');
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(1);
    });
  });

  describe('en el borde: usa la última clase del plan más temprano ese mismo día', () => {
    /** Una extra suya el jueves 25/03 a las 10:00, además de la recuperable y la recuperación de cierre de las 18:00; la marca a las 10:05. */
    async function conExtraDeLaManana(usadas: number): Promise<Caso> {
      const caso = await montar(usadas);
      const entrenador = await crearEntrenadorDePrueba(A());
      const jueves10 = await crearClaseDePrueba(
        A(),
        entrenador.id,
        { nivel: 'BASICO', dia_semana: 4, hora_inicio: '10:00' },
        { cupo: 20 },
      );
      await sembrarExtra(esc, caso.a, jueves10.id, JUE25);
      const manana = resultadoDe(await leer(caso.a, JUE25, '10:05')) as unknown as Marcado;
      expect(manana.claseExtra).toBe(true);
      expect(await usadasDe(caso.a)).toBe(usadas + 1);
      return caso;
    }

    it.each<Via>(['QR', 'MANUAL'])('a las 18:05 por %s usa la recuperable', async (via) => {
      const caso = await conExtraDeLaManana(11);

      const respuesta = await leer(caso.a, JUE25, '18:05', via);

      await comprobarDeLaRecuperable(respuesta, caso);
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(2);
    });

    it('control: si después de la de la mañana aún le queda una, a las 18:05 gana la recuperación de cierre', async () => {
      const caso = await conExtraDeLaManana(10);

      const resultado = resultadoDe(await leer(caso.a, JUE25, '18:05')) as unknown as Marcado;

      expect(resultado.recuperacion).toBeDefined();
      expect(resultado.recuperacionAgendada).toBeUndefined();
      expect(await usadasDe(caso.a)).toBe(12);
      expect(await usadasDeLaHabilitacion(caso)).toBe(0);
      expect(await asistenciaDeLaAgendada(caso)).toBeNull();
    });
  });

  describe('registro posterior', () => {
    const posterior = (caso: Caso, fecha: string, hora: string) =>
      registrarPosterior(ctx, secretaria(fecha, hora), caso.a.alumnoId, JUE25, '18:05');

    it('con el plan completo, usa la recuperable y descuenta de su habilitación', async () => {
      const caso = await montar(12);

      const respuesta = await posterior(caso, JUE25, '20:30');

      const resultado = await comprobarDeLaRecuperable(respuesta, caso);
      expect(resultado.asistencia.registroPosterior).toBe(true);
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(1);
    });

    it('cubre la falta de la recuperación de cierre que la tarea dejó a esa hora cuando aún le quedaban clases', async () => {
      const caso = await montar(11, { pagado: true });
      await ejecutarFaltas(ctx, enLima(JUE25, '19:05'));
      const faltasDelJueves = async () =>
        (await inasistenciasDe(A(), caso.a.alumnoId)).filter((f) => f.fecha === JUE25);
      expect((await faltasDelJueves()).map((f) => [f.clase_id, f.matricula_id, f.asistencia_id])).toEqual([
        [esc.e.miercoles.id, caso.a.matriculaId, null],
      ]);
      // Usa la última clase del plan el viernes, en su horario.
      resultadoDe(await leer(caso.a, VIE26, '18:05'));
      expect(await usadasDe(caso.a)).toBe(12);

      const respuesta = await posterior(caso, VIE26, '20:30');

      const resultado = await comprobarDeLaRecuperable(respuesta, caso);
      expect((await faltasDelJueves()).map((f) => [f.clase_id, f.matricula_id, f.asistencia_id])).toEqual([
        [esc.e.miercoles.id, caso.a.matriculaId, resultado.asistencia.id],
      ]);
      // La del viernes y la de las 18:00 del jueves: una sola a esa hora.
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(2);
    });
  });

  describe('controles: lo que no cambia', () => {
    type Camino = Via | 'POSTERIOR';
    const intentar = (caso: Caso, camino: Camino) =>
      camino === 'POSTERIOR'
        ? registrarPosterior(ctx, secretaria(JUE25, '20:30'), caso.a.alumnoId, JUE25, '18:05')
        : leer(caso.a, JUE25, '18:05', camino);

    it.each<Camino>(['QR', 'MANUAL', 'POSTERIOR'])(
      'con clases restantes gana la recuperación de cierre: descuenta del plan y la habilitación no cambia (%s)',
      async (camino) => {
        const caso = await montar(11);

        const resultado = resultadoDe(await intentar(caso, camino)) as unknown as Marcado;

        expect(resultado.recuperacion).toBeDefined();
        expect(resultado.recuperacionAgendada).toBeUndefined();
        expect(resultado.clase.id).toBe(esc.e.miercoles.id);
        expect((await asistenciasDe(A(), caso.a.alumnoId)).map((f) => [f.tipo, f.clase_id, f.matricula_id])).toEqual([
          ['RECUPERACION', esc.e.miercoles.id, caso.a.matriculaId],
        ]);
        expect(await usadasDe(caso.a)).toBe(12);
        expect(await usadasDeLaHabilitacion(caso)).toBe(0);
        expect(await asistenciaDeLaAgendada(caso)).toBeNull();
      },
    );

    /** Con el plan completo y sin recuperable vigente a esa hora: SIN_CLASES_RESTANTES, sin escribir ni descontar. */
    async function comprobarSinClases(caso: Caso, camino: Camino) {
      const respuesta = await intentar(caso, camino);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([409, 'SIN_CLASES_RESTANTES']);
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toEqual([]);
      expect(await usadasDe(caso.a)).toBe(12);
      expect(await usadasDeLaHabilitacion(caso)).toBe(0);
    }

    it.each<Camino>(['QR', 'MANUAL', 'POSTERIOR'])(
      'plan completo sin recuperable: SIN_CLASES_RESTANTES (%s)',
      async (camino) => {
        await comprobarSinClases(await montar(12, { agendada: false }), camino);
      },
    );

    it.each<Camino>(['QR', 'MANUAL', 'POSTERIOR'])(
      'plan completo y la recuperable CANCELADA: SIN_CLASES_RESTANTES (%s)',
      async (camino) => {
        const caso = await montar(12, { cancelada: true });

        await comprobarSinClases(caso, camino);

        expect(await asistenciaDeLaAgendada(caso)).toBeNull();
      },
    );

    // La spec no fija el código fuera de la ventana: solo que no registra nada.
    it.each(['17:59:59.999', '19:00', '21:30'])('plan completo, lectura a las %s: no registra nada', async (hora) => {
      const caso = await montar(12);

      const respuesta = await leer(caso.a, JUE25, hora);

      expect(respuesta.status, respuesta.texto).toBe(409);
      expect(['FUERA_DE_HORARIO', 'SIN_CLASES_RESTANTES'], respuesta.texto).toContain(codigoDe(respuesta));
      expect(await asistenciasDe(A(), caso.a.alumnoId)).toEqual([]);
      expect(await usadasDeLaHabilitacion(caso)).toBe(0);
      expect(await usadasDe(caso.a)).toBe(12);
      expect(await asistenciaDeLaAgendada(caso)).toBeNull();
      expect(await extrasDe(caso.a)).toEqual([]);
    });

    it.each(['17:59', '19:00'])(
      'plan completo, registro posterior con llegada a las %s: no registra nada',
      async (llegada) => {
        const caso = await montar(12);

        const respuesta = await registrarPosterior(ctx, secretaria(JUE25, '20:30'), caso.a.alumnoId, JUE25, llegada);

        expect(respuesta.status, respuesta.texto).toBe(409);
        expect(await asistenciasDe(A(), caso.a.alumnoId)).toEqual([]);
        expect(await usadasDeLaHabilitacion(caso)).toBe(0);
        expect(await usadasDe(caso.a)).toBe(12);
      },
    );
  });
});
