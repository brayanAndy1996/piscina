// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { agendarApi, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import { asistenciasDe, marcar, resultadoDe, type Via } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import {
  leerHabilitacionPorId,
  sembrarHabilitacion,
  sembrarMatriculaDeOrigen,
} from '../../utilidades/escenario-recuperables';
import {
  alumnoDeMarzo,
  type AlumnoExtra,
  detallesDe,
  enLima,
  type Escenario045,
  extrasDe,
  JUE25,
  MIE24,
  prepararEscenarioDe045,
  resumen,
  sembrarExtra,
  sesiones,
  usadasDe,
  VIE26,
} from './utilidades';

// Criterio 16, ronda 1 (crítico, RN-11, RN-14): una extra ya quitada nunca tapa otra sesión.
// F1: si después se agenda una clase recuperable en la misma clase y fecha, la lectura, el registro posterior y la falta son los de la recuperable, y descuentan de su habilitación.
// F2: tampoco es la «próxima clase de hoy» ni la última; solo dentro de su propia hora y sin otra sesión a esa hora responde SIN_CLASES_RESTANTES; fuera de ella, todo responde como si no hubiera existido.
// Cada caso de F1 va junto a su control: el mismo recorrido sin la extra.

describe('una extra quitada no tapa otra sesión (criterio 16, ronda 1)', () => {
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
  const secretaria = (fecha: string, hora: string) => sesiones(ctx, esc, enLima(fecha, hora)).secretaria;
  const leer = (a: AlumnoExtra, fecha: string, hora: string, via: Via = 'QR') =>
    marcar(ctx, via, secretaria(fecha, hora), a);

  describe.each([
    ['con la extra quitada al completar el plan', true],
    ['control, sin extra', false],
  ])('F1: una clase recuperable en la misma clase y fecha, %s', (_caso, conExtra) => {
    /** Usa la clase 12 el miércoles (lo que quita la extra del viernes 19:00) y después se le agenda una recuperable de febrero en esa misma clase y fecha. */
    async function conRecuperable() {
      const a = await alumnoDeMarzo(esc, { usadas: 11, pagado: true });
      const origenId = await sembrarMatriculaDeOrigen(esc, { alumnoId: a.alumnoId, mes: { anio: 2027, mes: 2 } });
      const habilitacion = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: origenId,
        fechaLimite: '2027-03-31',
        autorizadoEn: enLima('2027-03-01', '10:00'),
      });
      if (conExtra) await sembrarExtra(esc, a, esc.viernes19.id, VIE26);
      resultadoDe(await leer(a, MIE24, '18:05'));
      expect((await extrasDe(a)).map((f) => f.estado)).toEqual(conExtra ? ['CANCELADA'] : []);
      const agenda = await agendarApi(
        ctx,
        secretaria(JUE25, '10:00'),
        habilitacion.id,
        cuerpoAgendar(esc.viernes19.id, VIE26),
      );
      expect(agenda.status, agenda.texto).toBe(201);
      return { a, origenId, habilitacionId: habilitacion.id };
    }
    type Caso = Awaited<ReturnType<typeof conRecuperable>>;

    /** La asistencia del viernes es la de la recuperable: descuenta de la habilitación y no de la matrícula, y la extra sigue quitada y sin asistencia. */
    async function comprobarDeLaRecuperable(respuesta: Awaited<ReturnType<typeof leer>>, caso: Caso) {
      const { a, origenId, habilitacionId } = caso;
      const resultado = resultadoDe(respuesta) as unknown as Record<string, unknown>;
      expect(resultado['recuperacionAgendada']).toEqual({ mesOrigen: '2027-02', fechaLimite: '2027-03-31' });
      expect(resultado['claseExtra']).toBeUndefined();
      expect(resultado['clases']).toEqual({ usadas: 1, totales: 2, restantes: 1 });
      expect((await leerHabilitacionPorId(A(), habilitacionId)).usadas).toBe(1);
      expect(await usadasDe(a)).toBe(12);

      const fila = (await asistenciasDe(A(), a.alumnoId))[1];
      expect(fila).toMatchObject({ tipo: 'RECUPERACION', clase_id: esc.viernes19.id, matricula_id: origenId });
      const { rows } = await ejecutarComo(
        'propietario',
        `SELECT asistencia_id FROM recuperaciones_agendadas WHERE academia_id = $1::uuid AND clase_recuperable_id = $2::uuid`,
        [A(), habilitacionId],
        { academiaId: A() },
      );
      expect(rows).toEqual([{ asistencia_id: fila?.id }]);
      expect((await extrasDe(a)).map((f) => [f.estado, f.asistencia_id])).toEqual(
        conExtra ? [['CANCELADA', null]] : [],
      );
    }

    it.each<Via>(['QR', 'MANUAL'])(
      'la lectura por %s a las 19:05 responde 201 con la recuperable y descuenta de su habilitación',
      async (via) => {
        const caso = await conRecuperable();

        const respuesta = await leer(caso.a, VIE26, '19:05', via);

        await comprobarDeLaRecuperable(respuesta, caso);
      },
    );

    it('el registro posterior responde 201 con la recuperable y descuenta de su habilitación', async () => {
      const caso = await conRecuperable();

      const respuesta = await registrarPosterior(ctx, secretaria(VIE26, '20:30'), caso.a.alumnoId, VIE26, '19:05');

      await comprobarDeLaRecuperable(respuesta, caso);
    });

    it('sin asistir, la tarea registra una sola falta, la de la recuperable (matrícula de origen), sin descontar', async () => {
      const { a, origenId, habilitacionId } = await conRecuperable();

      await ejecutarFaltas(ctx, enLima(VIE26, '20:05'));
      await ejecutarFaltas(ctx, enLima(VIE26, '20:35'));

      const faltas = (await inasistenciasDe(A(), a.alumnoId)).filter((f) => f.fecha === VIE26);
      expect(faltas.map((f) => [f.clase_id, f.matricula_id, f.asistencia_id])).toEqual([
        [esc.viernes19.id, origenId, null],
      ]);
      expect((await leerHabilitacionPorId(A(), habilitacionId)).usadas).toBe(0);
      expect(await usadasDe(a)).toBe(12);
    });
  });

  describe('F2: la extra quitada no es la próxima clase de hoy ni la última', () => {
    /** Dos alumnos con 11 de 12 que usan la última a las 18:05: a `conQuitada` se le quita su extra de las 20:00; `control` no tenía ninguna. */
    async function completados() {
      const conQuitada = await alumnoDeMarzo(esc, { usadas: 11 });
      await sembrarExtra(esc, conQuitada, esc.miercoles20.id, MIE24);
      const control = await alumnoDeMarzo(esc, { usadas: 11 });
      resultadoDe(await leer(conQuitada, MIE24, '18:05'));
      resultadoDe(await leer(control, MIE24, '18:05'));
      expect((await extrasDe(conQuitada)).map((f) => f.estado)).toEqual(['CANCELADA']);
      return { conQuitada, control };
    }
    /** El rechazo sin los datos del alumno, que son lo único que puede diferir entre los dos. */
    const sinAlumno = (respuesta: Awaited<ReturnType<typeof leer>>) => ({
      respuesta: resumen(respuesta),
      detalles: { ...detallesDe(respuesta), alumno: undefined },
    });

    it.each(['19:30', '21:30'])(
      'a las %s responde ASISTENCIA_YA_REGISTRADA, lo mismo que un alumno sin extra',
      async (hora) => {
        const { conQuitada, control } = await completados();

        const respuesta = await leer(conQuitada, MIE24, hora);
        const delControl = await leer(control, MIE24, hora);

        expect(resumen(delControl), delControl.texto).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
        expect(sinAlumno(respuesta)).toEqual(sinAlumno(delControl));
      },
    );

    it('a las 20:05, dentro de la hora de la extra quitada, responde SIN_CLASES_RESTANTES y no descuenta', async () => {
      const { conQuitada } = await completados();

      const respuesta = await leer(conQuitada, MIE24, '20:05');

      expect(resumen(respuesta), respuesta.texto).toEqual([409, 'SIN_CLASES_RESTANTES']);
      expect(await usadasDe(conQuitada)).toBe(12);
      expect(await asistenciasDe(A(), conQuitada.alumnoId)).toHaveLength(1);
    });
  });
});
