import { edadEnFecha } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AlumnoDeAsistencia,
  en,
  enLima,
  marcarPorQr,
  PRIMERO_DE_DICIEMBRE,
  ULTIMO_LUNES_DE_NOVIEMBRE,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  DICIEMBRE_012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  horarioDe,
  idsDeLaClase,
  prepararEscenarioDelEntrenador,
} from '../../utilidades/escenario-entrenador';
import { consultaDe } from '../../utilidades/escenario-faltas';
import { codigoDe } from '../../utilidades/escenario-panel';
import { sembrarMatriculaDelMes } from '../../utilidades/escenario-renovacion';
import { asistenciaDelEntrenadorEn, fichaEn, horarioEn } from '../../utilidades/panel-entrenador-lima';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterios 12 y 20 de la 012 (pruebas obligatorias, no críticas, RNF-12): con el reloj de la aplicación fijo y el proceso en `TZ=Asia/Tokyo` (y en UTC), el horario y la asistencia del
// entrenador cambian de día y de mes a las 00:00 de Lima, no de UTC ni de Tokio.
// Lecturas elegidas: el domingo es el día 7 y el lunes el 1; quien no renovó deja de ser alumno del entrenador el 1/12 a las 00:00:00.000 de Lima sin que corra la tarea del cierre de mes (aquí
// nada la corre) y quien renovó para diciembre aparece ese mismo instante; la edad cambia a las 00:00 de Lima (el alumno cumple años el 1/12); la asistencia de la clase de 19:00 a 20:00 del
// 30/11 se marca por la API a las 19:05 (ya es 1/12 en UTC) y sale en `2026-11` como puntual; el 1/12 `mes=2026-11` se acepta (M−1) si el alumno renovó y sigue en una clase del entrenador.

const ZONA_ORIGINAL = process.env['TZ'];
const DOMINGO_29 = enLima('2026-11-29', '23:59:59.999');
const LUNES_30_A_LAS_19_30 = enLima(ULTIMO_LUNES_DE_NOVIEMBRE, '19:30');
const LUNES_30_ULTIMO_INSTANTE = enLima(ULTIMO_LUNES_DE_NOVIEMBRE, '23:59:59.999');
const PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE = enLima(PRIMERO_DE_DICIEMBRE, '00:00:00.000');

describe.each(['UTC', 'Asia/Tokyo'])(
  'el horario y la asistencia del entrenador en los bordes de Lima, con el proceso en TZ=%s',
  (zona) => {
    let ctx: AppCarnet;
    let esc: EscenarioDelEntrenador;
    let lunes19: { id: string };
    let noRenovo: AlumnoDeAsistencia;
    let renovo: AlumnoDeAsistencia;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDelEntrenador(ctx);
      lunes19 = await crearClaseDePrueba(esc.e.A.id, esc.E1.id, {
        nivel: 'AVANZADO',
        dia_semana: 1,
        hora_inicio: '19:00',
        aforo: 20,
      });
      // Los dos cumplen 13 años el 1/12/2026; el segundo renovó para diciembre en la misma clase.
      noRenovo = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Nora',
        apellidos: 'NoRenovoZq',
        fechaNacimiento: '2013-12-01',
      });
      renovo = await crearAlumnoDe012(esc, {
        claseIds: [esc.c1.id],
        nombres: 'Rita',
        apellidos: 'RenovoZq',
        fechaNacimiento: '2013-12-01',
      });
      await sembrarMatriculaDelMes(esc.e.A.id, esc.planUno.id, [renovo.alumnoId], [esc.c1.id], DICIEMBRE_012);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    describe('el horario (criterio 12)', () => {
      it('el domingo 29/11 a las 23:59:59.999 de Lima, hoy es 2026-11-29, el día 7 y el mes 2026-11, con los alumnos de noviembre', async () => {
        const cuerpo = horarioDe(await horarioEn(ctx, esc.E1, DOMINGO_29));

        expect([cuerpo.hoy, cuerpo.diaSemanaHoy, cuerpo.mes]).toEqual(['2026-11-29', 7, '2026-11']);
        expect(idsDeLaClase(cuerpo, esc.c1.id)).toEqual([noRenovo.alumnoId, renovo.alumnoId].sort());
      });

      it('el lunes 30/11 a las 19:30 (ya es 1/12 en UTC), hoy es 2026-11-30, el día 1 y el mes 2026-11, con los alumnos de noviembre y su edad de ese día', async () => {
        expect(LUNES_30_A_LAS_19_30.toISOString().slice(0, 10), 'en UTC ya es el 1/12').toBe('2026-12-01');

        const cuerpo = horarioDe(await horarioEn(ctx, esc.E1, LUNES_30_A_LAS_19_30));

        expect([cuerpo.hoy, cuerpo.diaSemanaHoy, cuerpo.mes]).toEqual(['2026-11-30', 1, '2026-11']);
        expect(idsDeLaClase(cuerpo, esc.c1.id)).toEqual([noRenovo.alumnoId, renovo.alumnoId].sort());
        const edades = cuerpo.clases.flatMap((clase) => clase.alumnos.map((alumno) => alumno.edad));
        expect(new Set(edades), 'cumplen 13 años el 1/12: el 30/11 tienen 12').toEqual(new Set([12]));
        expect(edadEnFecha('2013-12-01', '2026-11-30')).toBe(12);
      });

      it('el 1/12 a las 00:00:00.000: mes 2026-12, el día 2 (martes), quien no renovó ya no está, quien renovó sí, y cumplieron 13 años', async () => {
        const cuerpo = horarioDe(await horarioEn(ctx, esc.E1, PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE));

        expect([cuerpo.hoy, cuerpo.diaSemanaHoy, cuerpo.mes]).toEqual(['2026-12-01', 2, '2026-12']);
        expect(idsDeLaClase(cuerpo, esc.c1.id), 'solo quien renovó para diciembre').toEqual([renovo.alumnoId]);
        expect(cuerpo.clases.find((clase) => clase.id === esc.c1.id)?.alumnos.map((alumno) => alumno.edad)).toEqual([
          13,
        ]);
      });

      it('un instante antes (30/11 a las 23:59:59.999) todavía es noviembre y los dos siguen en la lista', async () => {
        const cuerpo = horarioDe(await horarioEn(ctx, esc.E1, LUNES_30_ULTIMO_INSTANTE));

        expect([cuerpo.hoy, cuerpo.mes]).toEqual(['2026-11-30', '2026-11']);
        expect(idsDeLaClase(cuerpo, esc.c1.id)).toEqual([noRenovo.alumnoId, renovo.alumnoId].sort());
      });

      it('la ficha cambia con el mes: el 1/12 a las 00:00 quien no renovó la conserva sin clases (041a) y sin asistencia, y quien renovó trae los meses [2026-12, 2026-11]', async () => {
        const deNoRenovo = await fichaEn(ctx, esc.E1, noRenovo.alumnoId, PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE);
        const deRenovo = await fichaEn(ctx, esc.E1, renovo.alumnoId, PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE);
        const antes = await fichaEn(ctx, esc.E1, noRenovo.alumnoId, LUNES_30_ULTIMO_INSTANTE);

        expect(fichaDelEntrenadorDe(deNoRenovo).clases, 'ya no es de sus clases').toEqual([]);
        const asistencia = await asistenciaDelEntrenadorEn(
          ctx,
          esc.E1,
          noRenovo.alumnoId,
          PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE,
        );
        expect([asistencia.status, codigoDe(asistencia)]).toEqual([404, 'NO_ENCONTRADO']);
        const ficha = fichaDelEntrenadorDe(deRenovo);
        expect([ficha.hoy, ficha.mesesDeAsistencia]).toEqual(['2026-12-01', ['2026-12', '2026-11']]);
        expect(ficha.alumno.edad).toBe(13);
        expect(fichaDelEntrenadorDe(antes).alumno.edad, 'el día anterior tenía 12').toBe(12);
      });

      it('si quien no renovó renueva el día 3, vuelve a aparecer en ese momento', async () => {
        const el3 = enLima('2026-12-03', '10:00');
        expect(idsDeLaClase(horarioDe(await horarioEn(ctx, esc.E1, el3)), esc.c1.id)).toEqual([renovo.alumnoId]);

        await sembrarMatriculaDelMes(esc.e.A.id, esc.planUno.id, [noRenovo.alumnoId], [esc.c1.id], DICIEMBRE_012);

        expect(idsDeLaClase(horarioDe(await horarioEn(ctx, esc.E1, el3)), esc.c1.id)).toEqual(
          [noRenovo.alumnoId, renovo.alumnoId].sort(),
        );
      });
    });

    describe('la asistencia (criterio 20)', () => {
      let deLaNoche: AlumnoDeAsistencia;
      let sinRenovar: AlumnoDeAsistencia;

      beforeEach(async () => {
        deLaNoche = await crearAlumnoDe012(esc, {
          claseIds: [lunes19.id],
          nombres: 'Nico',
          apellidos: 'DeLaNocheZq',
          clasesUsadas: 4,
        });
        await sembrarMatriculaDelMes(esc.e.A.id, esc.planUno.id, [deLaNoche.alumnoId], [lunes19.id], DICIEMBRE_012);
        sinRenovar = await crearAlumnoDe012(esc, {
          claseIds: [lunes19.id],
          nombres: 'Sara',
          apellidos: 'SinRenovarZq',
        });
        const marcado = enLima(ULTIMO_LUNES_DE_NOVIEMBRE, '19:05');
        expect(marcado.toISOString().slice(0, 10), 'en UTC ya es el 1/12').toBe('2026-12-01');
        for (const alumno of [deLaNoche, sinRenovar]) {
          const respuesta = await marcarPorQr(ctx, en(ctx, esc, marcado).secretaria, alumno.contenido);
          expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        }
      });

      const REGISTRO_DEL_30 = {
        tipo: 'ASISTENCIA',
        fecha: '2026-11-30',
        clase: { horaInicio: '19:00', horaFin: '20:00' },
        horaLlegada: '19:05',
        estadoLlegada: 'PUNTUAL',
        metodo: 'QR',
        registroPosterior: false,
        faltaCubierta: false,
      };

      it('la asistencia de la clase de 19:00 a 20:00 del 30/11 marcada a las 19:05 sale en 2026-11 como puntual, y la consulta sin mes a las 19:30 es la de 2026-11', async () => {
        const sinMes = consultaDe(
          await asistenciaDelEntrenadorEn(ctx, esc.E1, deLaNoche.alumnoId, LUNES_30_A_LAS_19_30),
        );
        const conMes = consultaDe(
          await asistenciaDelEntrenadorEn(ctx, esc.E1, deLaNoche.alumnoId, LUNES_30_A_LAS_19_30, '2026-11'),
        );

        expect(sinMes.mes).toBe('2026-11');
        expect(sinMes.matricula).toEqual({ clasesTotales: 12, clasesUsadas: 5, clasesRestantes: 7 });
        expect(sinMes.registros).toEqual([REGISTRO_DEL_30]);
        expect(conMes).toEqual(sinMes);
      });

      it('el 30/11 a las 23:59:59.999 la consulta sin mes es la de 2026-11 y diciembre todavía no se puede pedir (400)', async () => {
        const sinMes = consultaDe(
          await asistenciaDelEntrenadorEn(ctx, esc.E1, deLaNoche.alumnoId, LUNES_30_ULTIMO_INSTANTE),
        );
        const diciembre = await asistenciaDelEntrenadorEn(
          ctx,
          esc.E1,
          deLaNoche.alumnoId,
          LUNES_30_ULTIMO_INSTANTE,
          '2026-12',
        );

        expect(sinMes.mes).toBe('2026-11');
        expect(sinMes.registros).toHaveLength(1);
        expect([diciembre.status, codigoDe(diciembre)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      });

      it('el 1/12 a las 00:00:00.000 la consulta sin mes es la de 2026-12 y mes=2026-11 se acepta (es M−1) si el alumno renovó y sigue en una clase del entrenador', async () => {
        const sinMes = consultaDe(
          await asistenciaDelEntrenadorEn(ctx, esc.E1, deLaNoche.alumnoId, PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE),
        );
        const noviembre = consultaDe(
          await asistenciaDelEntrenadorEn(
            ctx,
            esc.E1,
            deLaNoche.alumnoId,
            PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE,
            '2026-11',
          ),
        );

        expect(sinMes).toMatchObject({ mes: '2026-12', registros: [] });
        expect(sinMes.matricula).toMatchObject({ clasesTotales: 12, clasesUsadas: 0 });
        expect(noviembre.mes).toBe('2026-11');
        expect(noviembre.registros).toEqual([REGISTRO_DEL_30]);
      });

      it('el 1/12 quien no renovó ya no es alumno del entrenador: 404 sin mes y con mes=2026-11, aunque tenga asistencia de noviembre', async () => {
        for (const mes of [undefined, '2026-11', '2026-12']) {
          const respuesta = await asistenciaDelEntrenadorEn(
            ctx,
            esc.E1,
            sinRenovar.alumnoId,
            PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE,
            mes,
          );

          expect([respuesta.status, codigoDe(respuesta)], `mes=${mes}`).toEqual([404, 'NO_ENCONTRADO']);
        }
      });

      it('el 1/12 el mes de hace dos meses (2026-10) ya no se acepta: 400', async () => {
        const respuesta = await asistenciaDelEntrenadorEn(
          ctx,
          esc.E1,
          deLaNoche.alumnoId,
          PRIMERO_DE_DICIEMBRE_A_MEDIANOCHE,
          '2026-10',
        );

        expect([respuesta.status, codigoDe(respuesta)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      });
    });
  },
);
