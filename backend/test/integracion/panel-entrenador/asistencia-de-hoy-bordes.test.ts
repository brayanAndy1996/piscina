import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { DICIEMBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import {
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { insertarAsistenciaDeLaClase, insertarFaltaDeLaClase } from '../../utilidades/escenario-asistencia-de-hoy';
import {
  asistenciaDeHoyDe,
  estadoDe,
  exigirRutaDeLaAsistenciaDeHoy,
  idsDeLaAsistenciaDe,
  pedirAsistenciaDeHoy,
} from '../../utilidades/lista-alumnos-025b';
import { type ClaseDePrueba, crearClaseDePrueba } from '../../utilidades/planes-clases';

// Pruebas no protegidas de la 025b, criterio 36 (bordes de Lima de la asistencia de hoy del entrenador), con el proceso en `TZ=Asia/Tokyo`: el domingo 13/12/2026 a las 23:59:59.999 de Lima trae las clases del domingo (`diaSemanaHoy` 7) y el
// lunes 14/12 a las 00:00:00.000, las del lunes con todos en `SIN_REGISTRO`; el lunes 14/12 a las 19:30 (ya martes en UTC) sigue siendo lunes; la clase de 19:00 a 20:00 con una llegada a las 19:10 muestra el estado que decidió el marcado y
// `horaLlegada` `19:10`; la falta que la tarea registra después del fin de la clase pasa a `FALTA` en la siguiente petición; una asistencia de ayer nunca cuenta. M es 2026-12 (las matrículas son de diciembre).

const ZONA_ORIGINAL = process.env['TZ'];
const ZONA = 'Asia/Tokyo';
const DOMINGO = '2026-12-13';
const LUNES = '2026-12-14';

describe(`criterio 36: bordes de Lima de la asistencia de hoy con el proceso en TZ=${ZONA}`, () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let domingo: ClaseDePrueba;
  let lunes19: ClaseDePrueba;
  let a1: { alumnoId: string; matriculaId: string };
  let a2: { alumnoId: string; matriculaId: string };
  let a3: { alumnoId: string; matriculaId: string };
  let a4: { alumnoId: string; matriculaId: string };

  beforeAll(async () => {
    process.env['TZ'] = ZONA;
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    exigirRutaDeLaAsistenciaDeHoy(ctx.app);
    domingo = await crearClaseDePrueba(esc.e.A.id, esc.E1.id, {
      nivel: 'AVANZADO',
      dia_semana: 7,
      hora_inicio: '10:00',
      aforo: 20,
    });
    lunes19 = await crearClaseDePrueba(esc.e.A.id, esc.E1.id, {
      nivel: 'AVANZADO',
      dia_semana: 1,
      hora_inicio: '19:00',
      aforo: 20,
    });
    const alumno = async (apellidos: string, claseIds: string[]) => {
      const sembrado = await sembrarAlumno(esc, {
        estado: 'ALUMNO_ACTIVO',
        matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
        claseIds,
        nombres: 'Ana',
        apellidos,
      });
      return { alumnoId: sembrado.alumnoId, matriculaId: sembrado.matriculaIds[0] as string };
    };
    a1 = await alumno('BordeUnoZq', [domingo.id, esc.c1.id, lunes19.id]);
    a2 = await alumno('BordeDosZq', [lunes19.id]);
    a3 = await alumno('BordeTresZq', [lunes19.id]);
    a4 = await alumno('BordeCuatroZq', [esc.c1.id]);
  }, 240_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  /** Fija el reloj en `instante` y pide la asistencia de E1 con su sesión firmada para ese instante. */
  async function pedirEn(instante: Date) {
    process.env['TZ'] = ZONA;
    const sesiones = sesionesDe012(ctx, esc, instante);
    return asistenciaDeHoyDe(await pedirAsistenciaDeHoy(ctx.app, sesiones.e1));
  }

  it('el domingo 13/12 a las 23:59:59.999 de Lima trae la clase del domingo (diaSemanaHoy 7) y el lunes 14/12 a las 00:00:00.000 las del lunes por hora, todos en SIN_REGISTRO', async () => {
    await insertarAsistenciaDeLaClase(esc, a1, domingo.id, { fecha: DOMINGO, hora: '10:05' });

    const domingoNoche = await pedirEn(enLima(DOMINGO, '23:59:59.999'));
    const lunesMedianoche = await pedirEn(enLima(LUNES, '00:00:00.000'));

    expect([domingoNoche.hoy, domingoNoche.diaSemanaHoy]).toEqual([DOMINGO, 7]);
    expect(domingoNoche.clases.map((clase) => clase.claseId)).toEqual([domingo.id]);
    expect(estadoDe(domingoNoche, domingo.id, a1.alumnoId), 'la asistencia del domingo cuenta ese domingo').toEqual([
      'PUNTUAL',
      '10:05',
    ]);
    expect([lunesMedianoche.hoy, lunesMedianoche.diaSemanaHoy]).toEqual([LUNES, 1]);
    expect(lunesMedianoche.clases.map((clase) => clase.claseId)).toEqual([esc.c1.id, lunes19.id]);
    for (const clase of lunesMedianoche.clases) {
      for (const alumno of clase.alumnos) {
        expect([alumno.estado, alumno.horaLlegada], `${clase.claseId} / ${alumno.alumnoId}`).toEqual([
          'SIN_REGISTRO',
          null,
        ]);
      }
    }
    expect(idsDeLaAsistenciaDe(lunesMedianoche, lunes19.id)).toEqual([a1.alumnoId, a2.alumnoId, a3.alumnoId].sort());
  });

  it('el lunes 14/12 a las 19:30 de Lima (ya martes en UTC) sigue siendo lunes', async () => {
    const asistencia = await pedirEn(enLima(LUNES, '19:30'));

    expect([asistencia.hoy, asistencia.diaSemanaHoy]).toEqual([LUNES, 1]);
    expect(asistencia.clases.map((clase) => clase.claseId)).toEqual([esc.c1.id, lunes19.id]);
  });

  it('una asistencia de ayer nunca cuenta: la del domingo, la del lunes anterior y la falta de la semana pasada no cambian el estado de hoy', async () => {
    await insertarAsistenciaDeLaClase(esc, a4, esc.c1.id, { fecha: DOMINGO, hora: '18:04' });
    await insertarAsistenciaDeLaClase(esc, a4, esc.c1.id, { fecha: '2026-12-07', hora: '18:04' });
    await insertarFaltaDeLaClase(esc, a1, esc.c1.id, { fecha: '2026-12-07' });

    const asistencia = await pedirEn(enLima(LUNES, '19:30'));

    expect(estadoDe(asistencia, esc.c1.id, a4.alumnoId)).toEqual(['SIN_REGISTRO', null]);
    expect(estadoDe(asistencia, esc.c1.id, a1.alumnoId)).toEqual(['SIN_REGISTRO', null]);
  });

  it('la clase de 19:00 a 20:00 con una llegada a las 19:10 muestra el estado que guardó el marcado y horaLlegada 19:10 (no el de las 00:10 UTC del martes)', async () => {
    await insertarAsistenciaDeLaClase(esc, a2, lunes19.id, { fecha: LUNES, hora: '19:10', estado: 'PUNTUAL' });
    await insertarAsistenciaDeLaClase(esc, a1, lunes19.id, { fecha: LUNES, hora: '19:25', estado: 'TARDE' });

    const asistencia = await pedirEn(enLima(LUNES, '19:30'));

    expect(estadoDe(asistencia, lunes19.id, a2.alumnoId)).toEqual(['PUNTUAL', '19:10']);
    expect(estadoDe(asistencia, lunes19.id, a1.alumnoId)).toEqual(['TARDE', '19:25']);
    expect(estadoDe(asistencia, lunes19.id, a3.alumnoId)).toEqual(['SIN_REGISTRO', null]);
  });

  it('la falta que la tarea registra después del fin de la clase pasa a FALTA en la siguiente petición', async () => {
    expect(estadoDe(await pedirEn(enLima(LUNES, '20:00')), lunes19.id, a3.alumnoId)).toEqual(['SIN_REGISTRO', null]);

    await insertarFaltaDeLaClase(esc, a3, lunes19.id, { fecha: LUNES });

    expect(estadoDe(await pedirEn(enLima(LUNES, '20:05')), lunes19.id, a3.alumnoId)).toEqual(['FALTA', null]);
  });
});
