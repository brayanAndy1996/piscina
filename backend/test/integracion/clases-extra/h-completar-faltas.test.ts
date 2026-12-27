// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { agendarApi, cuerpoAgendar } from '../../utilidades/escenario-agenda';
import { asistenciasDe, marcar, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { sembrarCierre } from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe, registrarPosterior } from '../../utilidades/escenario-faltas';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { llenarClase } from '../../utilidades/inscripciones';
import { autorizar } from '../fuera-de-horario/ayudantes';
import {
  ACCION_QUITADAS,
  alumnoDeMarzo,
  type AlumnoExtra,
  auditoriasDe,
  CAUSA_PLAN_COMPLETO,
  enLima,
  type Escenario045,
  extrasDe,
  JUE25,
  LUN22,
  MAR23,
  MARZO,
  MIE24,
  prepararEscenarioDe045,
  SAB20,
  SAB27,
  sembrarExtra,
  sesiones,
  usadasDe,
} from './utilidades';

// Criterio 16 (crítico, RN-11, RN-14): cuando una asistencia usa la última clase, las extras que aún no terminan se quitan en la misma transacción («Completó las clases del plan»), liberan su lugar y quedan auditadas. Las que ya
// faltó no cambian. Pasa igual al marcar, al registrar después y al autorizar otro horario.
// Criterio 17 (crítico, D-08, D-16): la tarea registra la falta de una extra terminada sin asistencia, con su clase, su hora y la matrícula de M, si le quedan clases, no está cerrada y no fue a otra sesión a esa misma hora. No
// descuenta. Quien no va ni a su clase ni a la extra tiene dos faltas; ir a la extra no quita la falta de su clase. El registro posterior marca la extra con las reglas de hoy, descuenta y cubre solo esa falta.

describe('completar el plan, faltas y registro posterior de las extras (criterios 16 y 17)', () => {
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
  const leer = (a: AlumnoExtra, fecha: string, hora: string) => marcar(ctx, 'QR', secretaria(fecha, hora), a);
  const estados = async (a: AlumnoExtra) => (await extrasDe(a)).map((f) => [f.fecha, f.estado, f.motivo_cancelacion]);

  describe('al completar el plan (criterio 16)', () => {
    it('al marcar la última: las que aún no terminan se quitan con su causa, la ya faltada queda, se auditan y su lugar se libera', async () => {
      await llenarClase(A(), esc.jueves18.id, esc.e.plan.id, 19, { mes: MARZO, ahora: enLima(LUN22, '10:00') });
      const a = await alumnoDeMarzo(esc, { usadas: 11 });
      await sembrarExtra(esc, a, esc.c.id, SAB20);
      await sembrarExtra(esc, a, esc.jueves18.id, JUE25);
      await sembrarExtra(esc, a, esc.c.id, SAB27);

      const respuesta = await leer(a, LUN22, '18:05');

      resultadoDe(respuesta);
      expect(await estados(a)).toEqual([
        [SAB20, 'AGENDADA', null],
        [JUE25, 'CANCELADA', CAUSA_PLAN_COMPLETO],
        [SAB27, 'CANCELADA', CAUSA_PLAN_COMPLETO],
      ]);
      const auditadas = await auditoriasDe(A(), ACCION_QUITADAS);
      expect(auditadas.length).toBeGreaterThanOrEqual(1);
      expect(auditadas.every((f) => f.entidad === 'matricula' && f.entidad_id === a.matriculaId)).toBe(true);
      const texto = JSON.stringify(auditadas);
      for (const dato of [a.alumnoId, JUE25, SAB27, esc.jueves18.id, esc.c.id, CAUSA_PLAN_COMPLETO]) {
        expect(texto).toContain(dato);
      }
      expect(texto).not.toContain(SAB20);
      expect(texto).not.toContain(a.dni);
      // El lugar del jueves 25 (lleno con la extra) queda libre: entra una clase recuperable de otro alumno.
      const otro = await sembrarAlumnoDeRecuperables(esc, { mes: { anio: 2027, mes: 2 } });
      const h = await sembrarHabilitacion(esc, {
        alumnoId: otro.alumnoId,
        matriculaOrigenId: otro.matriculaId,
        fechaLimite: '2027-03-31',
        autorizadoEn: enLima('2027-03-01', '10:00'),
      });
      const agenda = await agendarApi(ctx, secretaria(LUN22, '18:10'), h.id, cuerpoAgendar(esc.jueves18.id, JUE25));
      expect(agenda.status, agenda.texto).toBe(201);
    });

    it('si todavía le quedan clases (11 de 12) no se quita ninguna', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 10 });
      await sembrarExtra(esc, a, esc.c.id, SAB27);

      resultadoDe(await leer(a, LUN22, '18:05'));

      expect(await estados(a)).toEqual([[SAB27, 'AGENDADA', null]]);
      expect(await auditoriasDe(A(), ACCION_QUITADAS)).toEqual([]);
    });

    it('si la última es una extra, la asistida queda y las demás por venir se quitan', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 11 });
      const marcada = await sembrarExtra(esc, a, esc.miercoles19.id, MIE24);
      await sembrarExtra(esc, a, esc.c.id, SAB27);

      resultadoDe(await leer(a, MIE24, '19:05'));

      const filas = await extrasDe(a);
      expect(filas.find((f) => f.id === marcada)).toMatchObject({ estado: 'AGENDADA' });
      expect(filas.find((f) => f.id === marcada)?.asistencia_id).toBeTruthy();
      expect(filas.find((f) => f.fecha === SAB27)).toMatchObject({
        estado: 'CANCELADA',
        motivo_cancelacion: CAUSA_PLAN_COMPLETO,
      });
    });

    it('al registrar después la última (una extra en curso también se quita)', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 11 });
      await sembrarExtra(esc, a, esc.e.martes.id, MAR23);

      const respuesta = await registrarPosterior(ctx, secretaria(MAR23, '18:30'), a.alumnoId, LUN22, '18:10');

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estados(a)).toEqual([[MAR23, 'CANCELADA', CAUSA_PLAN_COMPLETO]]);
    });

    it('al autorizar otro horario con la última clase', async () => {
      const a = await alumnoDeMarzo(esc, { usadas: 11 });
      await sembrarExtra(esc, a, esc.c.id, SAB27);

      const respuesta = await autorizar(ctx, secretaria(MAR23, '08:10'), a, esc.martes08.id);

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(await estados(a)).toEqual([[SAB27, 'CANCELADA', CAUSA_PLAN_COMPLETO]]);
    });
  });

  describe('falta y registro posterior (criterio 17)', () => {
    /** Un alumno con pago confirmado (la tarea lo exige), LMV 18:00 y una extra el miércoles 24/03 a las 19:00. */
    async function conExtra(usadas = 0) {
      const a = await alumnoDeMarzo(esc, { pagado: true, usadas });
      const extraId = await sembrarExtra(esc, a, esc.miercoles19.id, MIE24);
      return { a, extraId };
    }
    const faltasDel24 = async (a: AlumnoExtra) =>
      (await inasistenciasDe(A(), a.alumnoId))
        .filter((f) => f.fecha === MIE24)
        .map((f) => f.clase_id)
        .sort();
    const tarea = () => ejecutarFaltas(ctx, enLima(MIE24, '20:05'));

    it('quien fue a su clase y no a la extra tiene la falta de la extra, con la matrícula de M, y no se descuenta', async () => {
      const { a } = await conExtra();
      resultadoDe(await leer(a, MIE24, '18:05'));

      await tarea();

      const faltas = (await inasistenciasDe(A(), a.alumnoId)).filter((f) => f.fecha === MIE24);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]).toMatchObject({
        clase_id: esc.miercoles19.id,
        matricula_id: a.matriculaId,
        asistencia_id: null,
      });
      expect(await usadasDe(a)).toBe(1);
    });

    it('quien no va ni a su clase ni a la extra tiene dos faltas; quien va solo a la extra conserva la de su clase', async () => {
      const { a: ausente } = await conExtra();
      const { a: soloExtra } = await conExtra();
      resultadoDe(await leer(soloExtra, MIE24, '19:05'));

      await tarea();

      expect(await faltasDel24(ausente)).toEqual([esc.e.miercoles.id, esc.miercoles19.id].sort());
      expect(await faltasDel24(soloExtra)).toEqual([esc.e.miercoles.id]);
    });

    it('sin falta de la extra: sin clases restantes, con la hora de la extra cerrada o si fue a su clase de esa misma hora', async () => {
      const { a: sinClases } = await conExtra(12);
      const mismaHora = await alumnoDeMarzo(esc, { pagado: true });
      await sembrarExtra(esc, mismaHora, esc.e.miercoles.id, MIE24);
      resultadoDe(await leer(mismaHora, MIE24, '18:05'));
      const { a: cerrada } = await conExtra();
      await sembrarCierre(esc, { fecha: MIE24, horaInicio: '19:00', horaFin: '20:00' });

      await tarea();

      expect(await faltasDel24(sinClases)).toEqual([]);
      expect(await faltasDel24(mismaHora)).toEqual([]);
      expect(await faltasDel24(cerrada)).toEqual([esc.e.miercoles.id]);
    });

    it('el registro posterior de la extra responde 201 con claseExtra, descuenta, la enlaza y cubre solo su falta', async () => {
      const { a, extraId } = await conExtra();
      await tarea();

      const respuesta = await registrarPosterior(ctx, secretaria(MIE24, '20:30'), a.alumnoId, MIE24, '19:10');

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect(respuesta.body?.['claseExtra']).toBe(true);
      expect(respuesta.body?.['siguienteClase']).toBeUndefined();
      const [fila] = await asistenciasDe(A(), a.alumnoId);
      expect(fila).toMatchObject({ tipo: 'RECUPERACION', clase_id: esc.miercoles19.id, matricula_id: a.matriculaId });
      const faltas = await inasistenciasDe(A(), a.alumnoId);
      expect(faltas.find((f) => f.clase_id === esc.miercoles19.id)?.asistencia_id).toBe(fila?.id);
      expect(faltas.find((f) => f.clase_id === esc.e.miercoles.id)?.asistencia_id).toBeNull();
      expect((await extrasDe(a)).find((f) => f.id === extraId)?.asistencia_id).toBe(fila?.id);
      expect(await usadasDe(a)).toBe(1);
    });
  });
});
