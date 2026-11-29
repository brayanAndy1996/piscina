import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { codigoDe } from '../../utilidades/escenario-panel';
import { fichaEn } from '../../utilidades/panel-entrenador-lima';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 16 de la 012 (prueba obligatoria, HU-20, DR-2): `clases` de la ficha no trae las clases del alumno que dicta otro entrenador y, después de un cambio de horario (010c), trae las de
// ahora, por día y hora; `mesesDeAsistencia` es siempre M y M−1, del más nuevo al más viejo, también en el cambio de año de Lima.
// Lecturas elegidas: el cambio de horario se hace por la ruta real de la 010c; el cambio de año se prueba con un alumno de diciembre (el 31/12 a las 23:59:59.999) y otro de enero (el 1/1 a
// las 00:00:00.000), con el proceso en la zona del sistema (la hora de Lima sale del reloj de la aplicación, no de la zona del proceso).

const MOTIVO = 'El alumno pidió otro horario';

describe('las clases y los meses de la ficha del entrenador (criterio 16)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('las clases van por día y hora, no por el orden de la matrícula, y no traen las de otro entrenador', async () => {
    const lunes17 = await crearClaseDePrueba(esc.e.A.id, esc.E1.id, {
      nivel: 'AVANZADO',
      dia_semana: 1,
      hora_inicio: '17:00',
      aforo: 20,
    });
    const alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c2b.id, esc.c1b.id, esc.c1.id, esc.c2.id, lunes17.id],
      nombres: 'Ana',
      apellidos: 'OrdenZq',
    });

    const ficha = fichaDelEntrenadorDe(await fichaEn(ctx, esc.E1, alumno.alumnoId, enLima('2026-11-15', '10:00')));
    const deE2 = fichaDelEntrenadorDe(await fichaEn(ctx, esc.E2, alumno.alumnoId, enLima('2026-11-15', '10:00')));

    expect(ficha.clases.map((clase) => [clase.id, clase.diaSemana, clase.horaInicio])).toEqual([
      [lunes17.id, 1, '17:00'],
      [esc.c1.id, 1, '18:00'],
      [esc.c1b.id, 3, '18:00'],
    ]);
    expect(deE2.clases.map((clase) => clase.id)).toEqual([esc.c2.id, esc.c2b.id]);
  });

  it('después de un cambio de horario (010c) la ficha trae las clases de ahora', async () => {
    const alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id, esc.c2.id],
      plan: esc.planDos,
      clasesTotales: 8,
      nombres: 'Dario',
      apellidos: 'CambioZq',
    });
    const antes = fichaDelEntrenadorDe(await fichaEn(ctx, esc.E1, alumno.alumnoId, enLima('2026-11-15', '10:00')));
    expect(
      antes.clases.map((clase) => clase.id),
      'control: antes del cambio',
    ).toEqual([esc.c1.id]);

    const cambio = await cambiarHorario(ctx, sesiones.secretaria, alumno.matriculaId, [esc.c1b.id, esc.c2.id], {
      motivo: MOTIVO,
    });
    expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

    const despues = fichaDelEntrenadorDe(await fichaEn(ctx, esc.E1, alumno.alumnoId, enLima('2026-11-15', '10:00')));
    expect(despues.clases).toEqual([
      { id: esc.c1b.id, nivel: 'AVANZADO', diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' },
    ]);
    const deE2 = fichaDelEntrenadorDe(await fichaEn(ctx, esc.E2, alumno.alumnoId, enLima('2026-11-15', '10:00')));
    expect(deE2.clases.map((clase) => clase.id)).toEqual([esc.c2.id]);
  });

  it('mesesDeAsistencia es M y M−1, del más nuevo al más viejo, en cualquier día del mes', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id], nombres: 'Mes', apellidos: 'DosMesesZq' });

    for (const [instante, esperado] of [
      [enLima('2026-11-01', '00:00:00.000'), ['2026-11', '2026-10']],
      [enLima('2026-11-15', '10:00'), ['2026-11', '2026-10']],
      [enLima('2026-11-30', '23:59:59.999'), ['2026-11', '2026-10']],
    ] as const) {
      const ficha = fichaDelEntrenadorDe(await fichaEn(ctx, esc.E1, alumno.alumnoId, instante));

      expect(ficha.mesesDeAsistencia, instante.toISOString()).toEqual(esperado);
    }
  });

  it('en el cambio de año de Lima, mesesDeAsistencia pasa de [2026-12, 2026-11] a [2027-01, 2026-12] a las 00:00:00.000 del 1/1', async () => {
    const deDiciembre = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      mes: { anio: 2026, mes: 12 },
      nombres: 'Dic',
      apellidos: 'DiciembreZq',
    });
    const deEnero = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id],
      mes: { anio: 2027, mes: 1 },
      nombres: 'Ene',
      apellidos: 'EneroZq',
    });
    const finDeAnio = enLima('2026-12-31', '23:59:59.999');
    const añoNuevo = enLima('2027-01-01', '00:00:00.000');

    const dic = await fichaEn(ctx, esc.E1, deDiciembre.alumnoId, finDeAnio);
    const eneroEnDiciembre = await fichaEn(ctx, esc.E1, deEnero.alumnoId, finDeAnio);
    const ene = await fichaEn(ctx, esc.E1, deEnero.alumnoId, añoNuevo);
    const dicEnEnero = await fichaEn(ctx, esc.E1, deDiciembre.alumnoId, añoNuevo);

    expect(fichaDelEntrenadorDe(dic)).toMatchObject({ hoy: '2026-12-31', mesesDeAsistencia: ['2026-12', '2026-11'] });
    expect(fichaDelEntrenadorDe(ene)).toMatchObject({ hoy: '2027-01-01', mesesDeAsistencia: ['2027-01', '2026-12'] });
    expect(
      [eneroEnDiciembre.status, codigoDe(eneroEnDiciembre)],
      'quien solo pagó enero no es alumno el 31/12',
    ).toEqual([404, 'NO_ENCONTRADO']);
    expect([dicEnEnero.status, codigoDe(dicEnEnero)], 'quien solo pagó diciembre no es alumno el 1/1').toEqual([
      404,
      'NO_ENCONTRADO',
    ]);
  });
});
