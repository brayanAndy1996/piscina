// spec: 012-panel-entrenador (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  enLima,
  filaAsistenciaValida,
  insertarAsistencia,
  type AlumnoDeAsistencia,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  prepararEscenarioDelEntrenador,
  rutaMiAsistencia,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  actualizarInasistencia,
  type ConsultaDelMesApi,
  consultaDe,
  filaInasistenciaValida,
  insertarInasistencia,
  rutaAsistenciasDelMes,
} from '../../utilidades/escenario-faltas';
import { camposConError, codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';

// Criterio 19 (crítico, sección 2.1 «sus clases», DR-2, DR-3): `GET /api/mis-alumnos/{id}/asistencias?mes=AAAA-MM` (sin `mes`, M) responde 200 con `asistenciaDelMesSchema` (009b, sin cambios): `mes`, `matricula` (clases totales, usadas y restantes de la matrícula `VIGENTE` o `FINALIZADA` del alumno en ese mes, o `null`) y `registros`, con solo las asistencias y faltas sin cubrir de las clases del entrenador. Prueba: un alumno
// con c1 (de E1) y c2 (de E2), con asistencias, faltas y un registro posterior en las dos; la respuesta a E1 es igual a la de `GET /api/alumnos/{id}/asistencias` del mismo mes e instante pedida por el administrador, quitando los registros de c2; ningún registro de c2 aparece. `mes` distinto de M y de M−1, con otra forma o repetido responde 400 `SOLICITUD_INVALIDA` con el campo `mes`, antes de buscar al alumno.
// Lecturas estrictas elegidas: c1 es la clase de los lunes de 18:00 a 19:00 y c2, la de los martes de 17:00 a 18:00, así que un registro de c2 se reconoce porque su clase empieza a las 17:00 (la respuesta de la 009b no trae el id de la clase); «igual» es la igualdad profunda del JSON (`mes`, `matricula` y `registros`) y la matrícula no se filtra (es la del alumno, no de la clase); E2 recibe lo simétrico (solo los registros de c2); el mes anterior (octubre,
// sin matrícula ni registros) responde 200 con `matricula: null` y `registros: []`, igual al del administrador; los registros posteriores traen su marca pero no el motivo ni quién los registró; «repetido» es `?mes=2026-11&mes=2026-10` y `?mes=2026-11&mes=2026-11`; el `400` se prueba también con un id que no existe, que es de otro entrenador o que no es un UUID, porque el `mes` va antes que el alumno.

const MOTIVO_C1 = 'MOTIVO-POSTERIOR-C1-ZQ91';
const MOTIVO_C2 = 'MOTIVO-POSTERIOR-C2-ZQ92';
const HORA_DE_C1 = '18:00';
const HORA_DE_C2 = '17:00';

describe('la asistencia de sus clases (criterio 19)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let alumno: AlumnoDeAsistencia;
  let soloDeE2: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    alumno = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id, esc.c2.id],
      clasesUsadas: 4,
      nombres: 'Ana',
      apellidos: 'DosClasesZq',
    });
    soloDeE2 = await crearAlumnoDe012(esc, { claseIds: [esc.c2.id], nombres: 'Beto', apellidos: 'SoloE2Zq' });
    const A = esc.e.A.id;
    const asistencia = async (claseId: string, fecha: string, hora: string, sobre: Record<string, unknown> = {}) => {
      const llegada = enLima(fecha, hora);
      const columnas = filaAsistenciaValida(
        { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId, usuarioId: esc.e.secretariaA.id },
        { fecha, llegada_en: llegada, registrado_en: new Date(llegada.getTime() + 60_000), ...sobre },
      );
      await insertarAsistencia('propietario', A, columnas);
      return columnas['id'] as string;
    };
    const falta = async (claseId: string, fecha: string, hora: string) => {
      const columnas = filaInasistenciaValida(
        { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, claseId },
        { fecha, registrada_en: enLima(fecha, hora) },
      );
      await insertarInasistencia('propietario', A, columnas);
      return columnas['id'] as string;
    };
    const posterior = async (
      claseId: string,
      fecha: string,
      horaClase: string,
      horaLlegada: string,
      motivo: string,
    ) => {
      const faltaId = await falta(claseId, fecha, horaClase);
      const asistenciaId = await asistencia(claseId, fecha, horaLlegada, {
        metodo: 'MANUAL',
        estado_llegada: 'TARDE',
        registro_posterior: true,
        motivo,
        registrado_en: enLima(fecha, '20:30'),
      });
      await actualizarInasistencia('propietario', A, faltaId, {
        asistencia_id: asistenciaId,
        cubierta_en: enLima(fecha, '20:30'),
      });
    };

    // c1 (lunes 18:00): una asistencia por QR, una falta sin cubrir y una falta cubierta por un registro posterior.
    await asistencia(esc.c1.id, '2026-11-02', '18:03', { metodo: 'QR' });
    await falta(esc.c1.id, '2026-11-09', '19:05');
    await posterior(esc.c1.id, '2026-11-12', '19:05', '18:25', MOTIVO_C1);
    // c2 (martes 17:00): lo mismo, con otras fechas.
    await asistencia(esc.c2.id, '2026-11-03', '17:04', { metodo: 'MANUAL' });
    await falta(esc.c2.id, '2026-11-10', '18:05');
    await posterior(esc.c2.id, '2026-11-13', '18:05', '17:25', MOTIVO_C2);
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const delEntrenador = (cookie: string, id: string, mes?: string) =>
    pedirCrudo(ctx.app, 'GET', rutaMiAsistencia(id, mes), { cookie });
  const deRecepcion = (id: string, mes?: string) =>
    pedirCrudo(ctx.app, 'GET', rutaAsistenciasDelMes(id, mes), { cookie: sesiones.admin });
  const sinLaClase = (consulta: ConsultaDelMesApi, horaInicio: string): ConsultaDelMesApi => ({
    ...consulta,
    registros: consulta.registros.filter((registro) => registro.clase.horaInicio !== horaInicio),
  });
  const soloLaClase = (consulta: ConsultaDelMesApi, horaInicio: string): ConsultaDelMesApi => ({
    ...consulta,
    registros: consulta.registros.filter((registro) => registro.clase.horaInicio === horaInicio),
  });

  describe('solo las asistencias y faltas de sus clases', () => {
    it('la recepción ve las dos clases (control): seis registros, tres de cada una', async () => {
      const completa = consultaDe(await deRecepcion(alumno.alumnoId, '2026-11'));

      expect(completa.registros).toHaveLength(6);
      expect(completa.registros.filter((r) => r.clase.horaInicio === HORA_DE_C1)).toHaveLength(3);
      expect(completa.registros.filter((r) => r.clase.horaInicio === HORA_DE_C2)).toHaveLength(3);
      expect(completa.matricula).toEqual({ clasesTotales: 12, clasesUsadas: 4, clasesRestantes: 8 });
    });

    it('la respuesta a E1 es igual a la que recibe el administrador para el mismo mes e instante, sin los registros de c2', async () => {
      const deE1 = await delEntrenador(sesiones.e1, alumno.alumnoId, '2026-11');
      const delAdmin = consultaDe(await deRecepcion(alumno.alumnoId, '2026-11'));

      const consulta = consultaDe(deE1);
      expect(consulta).toEqual(sinLaClase(delAdmin, HORA_DE_C2));
      expect(consulta.registros.map((r) => [r.tipo, r.fecha])).toEqual([
        ['ASISTENCIA', '2026-11-02'],
        ['FALTA', '2026-11-09'],
        ['ASISTENCIA', '2026-11-12'],
      ]);
      expect(consulta.matricula, 'la matrícula no se filtra').toEqual(delAdmin.matricula);
    });

    it('ningún registro de c2 aparece: ni su hora, ni sus fechas, ni su motivo, ni quién registró', async () => {
      const respuesta = await delEntrenador(sesiones.e1, alumno.alumnoId, '2026-11');

      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      for (const registro of consultaDe(respuesta).registros) expect(registro.clase.horaInicio).toBe(HORA_DE_C1);
      sinNinguno(
        respuesta.texto,
        [HORA_DE_C2, '2026-11-03', '2026-11-10', '2026-11-13', '17:04', '17:25', MOTIVO_C1, MOTIVO_C2],
        'GET /api/mis-alumnos/{id}/asistencias',
      );
      sinNinguno(
        respuesta.texto,
        [esc.e.secretariaA.id, alumno.dni, alumno.token, alumno.matriculaId, alumno.usuarioId],
        'GET /api/mis-alumnos/{id}/asistencias',
      );
    });

    it('E2 recibe lo simétrico: solo los registros de c2, iguales a los de la recepción', async () => {
      const deE2 = consultaDe(await delEntrenador(sesiones.e2, alumno.alumnoId, '2026-11'));
      const delAdmin = consultaDe(await deRecepcion(alumno.alumnoId, '2026-11'));

      expect(deE2).toEqual(soloLaClase(delAdmin, HORA_DE_C2));
      expect(deE2.registros.map((r) => [r.tipo, r.fecha])).toEqual([
        ['ASISTENCIA', '2026-11-03'],
        ['FALTA', '2026-11-10'],
        ['ASISTENCIA', '2026-11-13'],
      ]);
    });

    it('un alumno que solo tiene c2 no tiene registros para E1: es un 404, no una lista vacía', async () => {
      const respuesta = await delEntrenador(sesiones.e1, soloDeE2.alumnoId, '2026-11');

      expect([respuesta.status, codigoDe(respuesta)]).toEqual([404, 'NO_ENCONTRADO']);
    });
  });

  describe('el mes', () => {
    it('sin ?mes responde con el mes en curso de Lima (2026-11), lo mismo que con el mes explícito', async () => {
      const porDefecto = await delEntrenador(sesiones.e1, alumno.alumnoId);
      const explicito = await delEntrenador(sesiones.e1, alumno.alumnoId, '2026-11');

      expect(porDefecto.status, porDefecto.texto.slice(0, 200)).toBe(200);
      expect(consultaDe(porDefecto).mes).toBe('2026-11');
      expect(porDefecto.texto).toBe(explicito.texto);
    });

    it('el mes anterior (2026-10) se acepta: 200, y es lo mismo que recibe el administrador (sin matrícula ni registros)', async () => {
      const deE1 = await delEntrenador(sesiones.e1, alumno.alumnoId, '2026-10');
      const delAdmin = await deRecepcion(alumno.alumnoId, '2026-10');

      expect(deE1.status, deE1.texto.slice(0, 200)).toBe(200);
      expect(consultaDe(deE1)).toEqual({ mes: '2026-10', matricula: null, registros: [] });
      expect(deE1.texto).toBe(delAdmin.texto);
    });

    it.each([
      ['el mes siguiente', '2026-12'],
      ['dos meses atrás', '2026-09'],
      ['el año 2000', '2000-01'],
      ['un mes lejano', '2030-01'],
      ['otro año', '1999-12'],
      ['el mes 13', '2026-13'],
      ['otra forma', '202611'],
      ['con día', '2026-11-01'],
      ['letras', 'no-es-un-mes'],
      ['mes de un dígito', '2026-1'],
    ])(
      'con %s (%s), 400 SOLICITUD_INVALIDA con el campo mes, también con un alumno que no existe o que no es suyo',
      async (_nombre, mes) => {
        for (const id of [alumno.alumnoId, randomUUID(), 'no-es-un-uuid', soloDeE2.alumnoId]) {
          const respuesta = await delEntrenador(sesiones.e1, id, mes);

          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            400,
            'SOLICITUD_INVALIDA',
          ]);
          expect(camposConError(respuesta)).toContain('mes');
        }
      },
    );

    it.each(['mes=2026-11&mes=2026-10', 'mes=2026-11&mes=2026-11', 'mes=2026-11&mes='])(
      'con el mes repetido (?%s), 400 SOLICITUD_INVALIDA con el campo mes, antes de buscar al alumno',
      async (consulta) => {
        for (const id of [alumno.alumnoId, randomUUID()]) {
          const respuesta = await pedirCrudo(ctx.app, 'GET', `${rutaMiAsistencia(id)}?${consulta}`, {
            cookie: sesiones.e1,
          });

          expect([respuesta.status, codigoDe(respuesta)], `${id}: ${respuesta.texto.slice(0, 200)}`).toEqual([
            400,
            'SOLICITUD_INVALIDA',
          ]);
          expect(camposConError(respuesta)).toContain('mes');
        }
      },
    );
  });

  describe('no cambia lo de la recepción', () => {
    it('GET /api/alumnos/{id}/asistencias sigue trayendo las dos clases para el administrador y la secretaria, y sigue en 403 para el entrenador', async () => {
      const deAdmin = consultaDe(await deRecepcion(alumno.alumnoId, '2026-11'));
      const deSecretaria = consultaDe(
        await pedirCrudo(ctx.app, 'GET', rutaAsistenciasDelMes(alumno.alumnoId, '2026-11'), {
          cookie: sesiones.secretaria,
        }),
      );
      const delEntrenadorEnLaRutaDelPersonal = await pedirCrudo(
        ctx.app,
        'GET',
        rutaAsistenciasDelMes(alumno.alumnoId),
        {
          cookie: sesiones.e1,
        },
      );

      expect(deAdmin.registros).toHaveLength(6);
      expect(deSecretaria).toEqual(deAdmin);
      expect([delEntrenadorEnLaRutaDelPersonal.status, codigoDe(delEntrenadorEnLaRutaDelPersonal)]).toEqual([
        403,
        'SIN_PERMISO',
      ]);
    });
  });
});
