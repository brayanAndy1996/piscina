// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeAsistencia, clasesUsadasDe, enLima, en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreApi,
  cierreDe,
  cuerpoCierre,
  type Escenario017,
  leerCierres,
  LUNES_30,
  prepararEscenarioDe017,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { ejecutarFaltas, inasistenciasDe, instantaneaDeFaltas } from '../../utilidades/escenario-faltas';

// Criterio 15 (crítico, D-08, RN-14, RN-33): la tarea de faltas (criterio 24 de la 009) no registra falta de una ocurrencia cerrada; sí de las ocurrencias no cerradas del mismo día (un cierre de 08:00 a 12:00 no quita la falta de las 18:00). Con el cierre anulado antes de empezar, la falta se registra como siempre. La clase cerrada no cambia `clases_usadas` ni `clases_totales`.
// Prueba con `TZ=Asia/Tokyo` (y en UTC): la clase del lunes 30/11/2026 de 19:00 a 20:00, cerrada, no tiene falta a `2026-12-01T01:00:00.000Z`.
// Lecturas estrictas elegidas: (1) las vueltas de la tarea se hacen llamando a `registrarFaltas(ahora)` con el «ahora» indicado, como en la 009; (2) la falta de la clase cerrada tampoco aparece en la vuelta del día siguiente que recupera lo que no corrió (1/12 a las 08:00); (3) un cierre de otra academia no cierra la clase; (4) «sin falta» se comprueba también con las tablas completas (nada más cambia).

const ZONA_ORIGINAL = process.env['TZ'];
const FIN_DE_LAS_20 = '2026-12-01T01:00:00.000Z';

describe.each(['UTC', 'Asia/Tokyo'])(
  'la tarea de faltas y los cierres con el proceso en TZ=%s (criterio 15)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario017;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe017(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const alumnoDe19 = () => crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.lunes19.id] });
    const alumnoDe18 = () => crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.e.lunes.id] });
    const franja = (horaInicio: string, horaFin: string, sobre: Parameters<typeof sembrarCierre>[1] = {}) =>
      sembrarCierre(esc, { fecha: LUNES_30, horaInicio, horaFin, ...sobre });

    it('la clase de 19:00 a 20:00 del 30/11, cerrada, no tiene falta a 2026-12-01T01:00:00.000Z, y no cambia clases_usadas ni clases_totales', async () => {
      const alumno = await alumnoDe19();
      await franja('19:00', '20:00');
      expect(enLima(LUNES_30, '20:00').toISOString()).toBe(FIN_DE_LAS_20);
      const antes = await instantaneaDeFaltas(esc.e);

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));

      expect(await inasistenciasDe(A(), alumno.alumnoId)).toEqual([]);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
      expect(await instantaneaDeFaltas(esc.e)).toBe(antes);
    });

    it('sin el cierre, la misma clase y el mismo instante sí tienen falta (control)', async () => {
      const alumno = await alumnoDe19();

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));

      const faltas = await inasistenciasDe(A(), alumno.alumnoId);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]).toMatchObject({ fecha: LUNES_30, clase_id: esc.lunes19.id });
    });

    it('no hay falta de la clase cerrada en ninguna vuelta que corra después: ni de la noche, ni del día siguiente que recupera lo pendiente', async () => {
      const alumno = await alumnoDe19();
      await franja('19:00', '20:00');

      await ejecutarFaltas(ctx, enLima(LUNES_30, '21:00'));
      await ejecutarFaltas(ctx, enLima(LUNES_30, '23:30'));
      await ejecutarFaltas(ctx, enLima('2026-12-01', '08:00'));

      expect(await inasistenciasDe(A(), alumno.alumnoId)).toEqual([]);
    });

    it('un cierre de 08:00 a 12:00 no quita la falta de la clase de las 18:00 del mismo día', async () => {
      const alumno = await alumnoDe18();
      await franja('08:00', '12:00');

      await ejecutarFaltas(ctx, enLima(LUNES_30, '19:30'));

      const faltas = await inasistenciasDe(A(), alumno.alumnoId);
      expect(faltas).toHaveLength(1);
      expect(faltas[0]).toMatchObject({ fecha: LUNES_30, clase_id: esc.e.lunes.id, matricula_id: alumno.matriculaId });
    });

    it('un cierre de 18:00 a 19:00 quita solo la falta de las 18:00: la de las 19:00 del mismo alumno sí se registra', async () => {
      const alumno = await crearAlumnoDeAsistencia(ctx, esc, { claseIds: [esc.e.lunes.id, esc.lunes19.id] });
      await franja('18:00', '19:00');

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));

      const faltas = await inasistenciasDe(A(), alumno.alumnoId);
      expect(faltas.map((falta) => falta.clase_id)).toEqual([esc.lunes19.id]);
      expect(await clasesUsadasDe(A(), alumno.matriculaId)).toBe(0);
    });

    it('un cierre de todo el día quita las faltas de todas las clases de ese día, también de las 18:00', async () => {
      const de18 = await alumnoDe18();
      const de19 = await alumnoDe19();
      await sembrarCierre(esc, { fecha: LUNES_30, todoElDia: true });

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));
      await ejecutarFaltas(ctx, enLima('2026-12-01', '08:00'));

      expect(await inasistenciasDe(A(), de18.alumnoId)).toEqual([]);
      expect(await inasistenciasDe(A(), de19.alumnoId)).toEqual([]);
    });

    it('la clase de otro día no se ve afectada: un cierre de otro lunes no quita la falta del 30/11', async () => {
      const alumno = await alumnoDe19();
      await sembrarCierre(esc, { fecha: '2026-11-23', todoElDia: true });

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));

      expect((await inasistenciasDe(A(), alumno.alumnoId)).map((falta) => falta.fecha)).toEqual([LUNES_30]);
    });

    it('un cierre de otra academia no cierra la clase de A', async () => {
      const alumno = await alumnoDe19();
      await sembrarCierre(esc, { academia: 'B', fecha: LUNES_30, todoElDia: true });

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));

      expect(await inasistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('con el cierre anulado la falta se registra como siempre', async () => {
      const alumno = await alumnoDe19();
      await franja('19:00', '20:00', { estado: 'ANULADO' });

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));

      expect(await inasistenciasDe(A(), alumno.alumnoId)).toHaveLength(1);
    });

    it('un cierre registrado y anulado por la API antes de empezar deja la falta como siempre; sin anular, no hay falta', async () => {
      const sinAnular = await alumnoDe19();
      const registrar = (hora: string, cuando: string) =>
        registrarCierreApi(
          ctx,
          en(ctx, esc, new Date(cuando)).admin,
          cuerpoCierre({ fecha: LUNES_30, horaInicio: hora, horaFin: `${Number(hora.slice(0, 2)) + 1}:00` }),
        );
      const cierre = cierreDe(await registrar('19:00', '2026-11-27T17:00:00.000Z'), 201);

      await ejecutarFaltas(ctx, new Date(FIN_DE_LAS_20));
      expect(await inasistenciasDe(A(), sinAnular.alumnoId)).toEqual([]);

      const anulado = await anularCierreApi(ctx, en(ctx, esc, new Date('2026-11-27T18:00:00.000Z')).admin, cierre.id);
      expect(cierreDe(anulado, 200).estado).toBe('ANULADO');
      expect((await leerCierres(A()))[0]?.estado).toBe('ANULADO');
      await ejecutarFaltas(ctx, enLima('2026-12-01', '08:00'));

      expect((await inasistenciasDe(A(), sinAnular.alumnoId)).map((falta) => falta.fecha)).toEqual([LUNES_30]);
    });
  },
);
