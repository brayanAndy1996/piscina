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
import { asistenciasDe, marcar, rechazoDe, resultadoDe, type Via } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { asignarRecuperacionApi, cuerpoRecuperacion } from '../../utilidades/escenario-recuperaciones';
import {
  leerHabilitacionPorId,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { crearClaseDePrueba, crearEntrenadorDePrueba } from '../../utilidades/planes-clases';
import {
  alumnoDeMarzo,
  type AlumnoExtra,
  codigoDe,
  enLima,
  type Escenario045,
  JUE25,
  LUN22,
  MIE24,
  prepararEscenarioDe045,
  sembrarExtra,
  sesiones,
  usadasDe,
  VIE26,
} from './utilidades';

// Criterio 14, segundo párrafo (crítico, RN-14, HU-36; O2): con el plan completo, la recuperable va antes que la clase NORMAL del horario a esa misma hora, con o sin recuperación de cierre.
// El montaje: la recuperable se agenda primero (por la API, jueves 25/03 a las 18:00), cuando el alumno es de lunes, miércoles y viernes; con cierre, se le asigna a esa fecha y hora la recuperación de su miércoles 24/03;
// y después se le cambia el horario (por la API) a miércoles, jueves 18:00 y viernes: su clase normal queda a la hora de la recuperable.
// Con clases restantes gana la clase normal, como hoy; sin recuperable a esa hora, SIN_CLASES_RESTANTES, como hoy.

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

const VARIANTES = [
  { nombre: 'clase normal y recuperable', cierre: false },
  { nombre: 'las tres a la vez: clase normal, recuperación de cierre y recuperable', cierre: true },
];

describe.each(VARIANTES)(
  'con el plan completo, la recuperable va antes que la clase normal (criterio 14, O2): $nombre',
  ({ cierre: conCierre }) => {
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

    async function montar(
      usadas: number,
      opciones: { agendada?: boolean; cancelada?: boolean; pagado?: boolean } = {},
    ): Promise<Caso> {
      // El plan de tres veces por semana admite el jueves, para poder cambiarle el horario.
      await ejecutarComo(
        'propietario',
        `UPDATE planes SET dias_permitidos = '{1,2,3,4,5,6}' WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [A(), esc.e.plan.id],
        { academiaId: A() },
      );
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
      if (conCierre) {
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
      }
      const cambio = await cambiarHorario(ctx, secretaria(LUN22, '19:30'), a.matriculaId, [
        esc.e.miercoles.id,
        esc.jueves18.id,
        esc.e.viernes.id,
      ]);
      expect(cambio.status, cambio.texto).toBe(200);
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

    const faltasDelJueves = async (caso: Caso) =>
      (await inasistenciasDe(A(), caso.a.alumnoId)).filter((f) => f.fecha === JUE25);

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
        expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(1);
        expect(await usadasDeLaHabilitacion(caso)).toBe(1);
        expect(await usadasDe(caso.a)).toBe(12);
      });

      it('tras usar la recuperable, la tarea de faltas no pone falta a esa hora', async () => {
        const caso = await montar(12, { pagado: true });
        await comprobarDeLaRecuperable(await leer(caso.a, JUE25, '18:05'), caso);

        await ejecutarFaltas(ctx, enLima(JUE25, '19:05'));

        expect(await faltasDelJueves(caso)).toEqual([]);
        expect(await usadasDe(caso.a)).toBe(12);
        expect(await usadasDeLaHabilitacion(caso)).toBe(1);
      });
    });

    /** Una extra suya el jueves 25/03 a las 10:00, además de las sesiones de las 18:00; la marca a las 10:05. */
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

    describe('en el borde: usa la última clase del plan más temprano ese mismo día', () => {
      it.each<Via>(['QR', 'MANUAL'])('a las 18:05 por %s usa la recuperable', async (via) => {
        const caso = await conExtraDeLaManana(11);

        const respuesta = await leer(caso.a, JUE25, '18:05', via);

        await comprobarDeLaRecuperable(respuesta, caso);
        expect(await asistenciasDe(A(), caso.a.alumnoId)).toHaveLength(2);
      });

      it('control: si después de la de la mañana aún le queda una, a las 18:05 gana la clase normal', async () => {
        const caso = await conExtraDeLaManana(10);

        const resultado = resultadoDe(await leer(caso.a, JUE25, '18:05')) as unknown as Marcado;

        expect(resultado.recuperacionAgendada).toBeUndefined();
        expect(resultado.recuperacion).toBeUndefined();
        expect(resultado.clase.id).toBe(esc.jueves18.id);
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

      it('cubre la falta que la tarea dejó a esa hora cuando aún le quedaban clases', async () => {
        const caso = await montar(11, { pagado: true });
        await ejecutarFaltas(ctx, enLima(JUE25, '19:05'));
        const antes = await faltasDelJueves(caso);
        expect(antes.map((f) => [f.matricula_id, f.asistencia_id])).toEqual([[caso.a.matriculaId, null]]);
        // Usa la última clase del plan el viernes, en su horario.
        resultadoDe(await leer(caso.a, VIE26, '18:05'));
        expect(await usadasDe(caso.a)).toBe(12);

        const respuesta = await posterior(caso, VIE26, '20:30');

        const resultado = await comprobarDeLaRecuperable(respuesta, caso);
        expect((await faltasDelJueves(caso)).map((f) => [f.clase_id, f.asistencia_id])).toEqual([
          [antes[0]?.clase_id, resultado.asistencia.id],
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
        'con clases restantes gana la clase normal: descuenta del plan y la habilitación no cambia (%s)',
        async (camino) => {
          const caso = await montar(11);

          const resultado = resultadoDe(await intentar(caso, camino)) as unknown as Marcado;

          expect(resultado.recuperacionAgendada).toBeUndefined();
          expect(resultado.recuperacion).toBeUndefined();
          expect(resultado.claseExtra).toBeUndefined();
          expect(resultado.clase.id).toBe(esc.jueves18.id);
          expect((await asistenciasDe(A(), caso.a.alumnoId)).map((f) => [f.tipo, f.clase_id, f.matricula_id])).toEqual([
            ['NORMAL', esc.jueves18.id, caso.a.matriculaId],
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
    });
  },
);
