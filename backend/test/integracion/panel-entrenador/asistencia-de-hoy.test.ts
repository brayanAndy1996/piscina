// spec: 025-lista-alumnos (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16; D-43 punto 9, aprobada por Bryan el 22/12/2026): las clases ya no llevan aforo (solo cambia la siembra).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sembrarAgendadaAsistida } from '../../utilidades/escenario-agenda';
import { cambiarMatricula, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { NOVIEMBRE } from '../../utilidades/escenario-cierre';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  type OpcionesAlumnoDe012,
  horarioDe,
  idsDeLaClase,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import {
  AHORA_025B,
  HOY_025B,
  insertarAsistenciaDeLaClase,
  insertarFaltaDeLaClase,
  MOTIVO_POSTERIOR,
  type PersonaConMatricula,
} from '../../utilidades/escenario-asistencia-de-hoy';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import { sembrarAlumnoDeRecuperables, sembrarHabilitacion } from '../../utilidades/escenario-recuperables';
import { sembrarSolicitud } from '../../utilidades/inscripciones';
import {
  asistenciaDeHoyDe,
  CLAVES_DE_LA_ASISTENCIA_DE_HOY,
  CLAVES_DE_LA_CLASE_DE_LA_ASISTENCIA,
  CLAVES_DEL_ALUMNO_DE_LA_ASISTENCIA,
  estadoDe,
  exigirRutaDeLaAsistenciaDeHoy,
  idsDeLaAsistenciaDe,
  pedirAsistenciaDeHoy,
} from '../../utilidades/lista-alumnos-025b';
import { type ClaseDePrueba, crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 33 (crítico, P16, RN-18, RN-21, DR-3 de 012): `GET /api/mi-horario/asistencia-de-hoy` responde `asistenciaDeHoySchema` (estricto): `hoy`, `diaSemanaHoy` y `clases`: las clases del entrenador cuyo `diaSemana` es el de hoy (ordenadas por hora e id), cada una con exactamente
// `claseId` y `alumnos`; cada alumno, con exactamente `alumnoId`, `estado` (`PUNTUAL`, `TARDE`, `FALTA` o `SIN_REGISTRO`) y `horaLlegada` (`HH:MM` en Lima con `PUNTUAL` o `TARDE`; `null` con los otros dos), según la asistencia de hoy: la fila de `asistencias` del alumno con `clase_id` igual a la clase,
// `fecha` igual a hoy y `tipo` `NORMAL`; si no hay, la falta sin cubrir de `inasistencias` con esa clase y esa fecha; si tampoco, «sin registro». Los alumnos de cada clase son exactamente los de esa clase en `GET /api/mi-horario` en el mismo instante (ni un cliente, ni una reserva, ni un inactivo, ni quien
// solo recupera o asiste autorizado en esa clase). Una falta cubierta por un registro posterior sale como la asistencia. Una asistencia del alumno en otra clase, en otro horario o en una clase particular no cambia su estado en esta clase. Sin nombres, DNI, edad, método, motivo, quién registró ni datos médicos.
// Lecturas estrictas elegidas: «hoy» es el lunes 16/11/2026 a las 19:30 de Lima (E1 tiene c1 los lunes de 18:00 a 19:00 y una clase de 17:00 a 18:00 el mismo día; c1b es del miércoles y no sale); las dos clases de hoy salen ordenadas por hora; «lo mismo que mi-horario» es el mismo conjunto de ids por clase en el mismo instante,
// también después de cambiar una matrícula; las asistencias de «otra clase», «otro horario» (autorizada), recuperación, clase particular y ayer son filas de `asistencias` sembradas como dueño de las tablas; el registro posterior es una asistencia manual con motivo registrada una hora después y la falta que cubre; «sin datos»
// es que el cuerpo no contiene nombres, apellidos, DNI, el motivo del registro posterior ni los ids de quien no sale; el reloj está en `AHORA_025B`.

describe('criterio 33: la asistencia de hoy de las clases del entrenador', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let temprana: ClaseDePrueba;
  const alumnos: Record<string, { alumnoId: string; matriculaId: string; dni: string }> = {};
  const de = (clave: string): { alumnoId: string; matriculaId: string; dni: string } => {
    const alumno = alumnos[clave];
    if (!alumno) throw new Error(`Falta el alumno sembrado «${clave}»`);
    return alumno;
  };
  const excluidos: Record<string, { alumnoId: string; dni: string }> = {};
  let idCubierta = '';

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    exigirRutaDeLaAsistenciaDeHoy(ctx.app);
    sesiones = sesionesDe012(ctx, esc, AHORA_025B);
    const { c1, c1b } = esc;
    // Otra clase de E1 hoy, una hora antes.
    temprana = await crearClaseDePrueba(esc.e.A.id, esc.E1.id, {
      nivel: 'AVANZADO',
      dia_semana: 1,
      hora_inicio: '17:00',
    });
    const nuevo = (
      clave: string,
      apellidos: string,
      nombres: string,
      claseIds: string[],
      sobre: Partial<OpcionesAlumnoDe012> = {},
    ) =>
      crearAlumnoDe012(esc, { claseIds, nombres, apellidos, ...sobre }).then((alumno) => {
        alumnos[clave] = { alumnoId: alumno.alumnoId, matriculaId: alumno.matriculaId, dni: alumno.dni };
        return alumno;
      });

    await nuevo('puntual', 'PuntualHoyZq', 'Ana', [c1.id]);
    await insertarAsistenciaDeLaClase(esc, de('puntual'), c1.id, { hora: '18:04', estado: 'PUNTUAL' });
    await nuevo('tarde', 'TardeHoyZq', 'Beto', [c1.id]);
    await insertarAsistenciaDeLaClase(esc, de('tarde'), c1.id, { hora: '18:15', estado: 'TARDE' });
    await nuevo('falta', 'FaltaHoyZq', 'Carla', [c1.id]);
    await insertarFaltaDeLaClase(esc, de('falta'), c1.id);
    await nuevo('sinRegistro', 'SinRegistroHoyZq', 'Dario', [c1.id]);
    await nuevo('llegaDespues', 'LlegaDespuesZq', 'Kira', [c1.id]);
    await nuevo('cubierta', 'FaltaCubiertaZq', 'Elena', [c1.id]);
    idCubierta = await insertarAsistenciaDeLaClase(esc, de('cubierta'), c1.id, {
      hora: '18:20',
      estado: 'TARDE',
      posterior: true,
    });
    await insertarFaltaDeLaClase(esc, de('cubierta'), c1.id, { cubiertaPor: idCubierta });
    // En dos clases del mismo entrenador hoy: asistió a la de las 18:00 y faltó a la de las 17:00.
    await nuevo('enDosClases', 'EnDosClasesZq', 'Fabio', [temprana.id, c1.id]);
    await insertarAsistenciaDeLaClase(esc, de('enDosClases'), c1.id, { hora: '18:02', estado: 'PUNTUAL' });
    await insertarFaltaDeLaClase(esc, de('enDosClases'), temprana.id);
    // Con asistencia hoy en otra clase suya (c1b es del miércoles, pero la fila es de hoy), en otro horario y en una clase particular: nada de eso cuenta en c1.
    await nuevo('enOtraClase', 'EnOtraClaseZq', 'Gina', [c1.id, c1b.id], { plan: esc.planDos });
    await insertarAsistenciaDeLaClase(esc, de('enOtraClase'), c1b.id, { hora: '18:03' });
    await nuevo('particular', 'ParticularHoyZq', 'Hugo', [c1.id]);
    await insertarAsistenciaDeLaClase(esc, de('particular'), c1.id, { tipo: 'PARTICULAR', hora: '18:06' });
    // La asistencia de ayer y la falta de la semana pasada nunca cuentan.
    await nuevo('deAyer', 'DeAyerZq', 'Irene', [c1.id]);
    await insertarAsistenciaDeLaClase(esc, de('deAyer'), c1.id, { fecha: '2026-11-15', hora: '18:04' });
    await nuevo('faltaDeLaSemanaPasada', 'FaltaPasadaZq', 'Jorge', [c1.id]);
    await insertarFaltaDeLaClase(esc, de('faltaDeLaSemanaPasada'), c1.id, { fecha: '2026-11-09' });

    // Quienes no son alumnos de c1: el cliente con la reserva, el Yape en verificación, el inactivo, la matrícula finalizada, quien solo recupera y quien solo asiste autorizado en c1.
    const cliente = await sembrarSolicitud(esc.e.A.id, {
      planId: esc.e.plan.id,
      claseIds: [c1.id],
      ahora: AHORA_025B,
      mes: NOVIEMBRE,
      nivel: 'AVANZADO',
      nombres: 'Cora',
      apellidos: 'ClienteReservaZq',
    });
    excluidos['cliente'] = { alumnoId: cliente.alumnoId, dni: cliente.dni };
    const registrar = (clave: string, alumno: { alumnoId: string; dni: string }): void => {
      excluidos[clave] = { alumnoId: alumno.alumnoId, dni: alumno.dni };
    };
    registrar(
      'enVerificacion',
      await crearAlumnoDe012(esc, { claseIds: [c1.id], matricula: 'EN_VERIFICACION', apellidos: 'EnVerificacionZq' }),
    );
    registrar(
      'inactivo',
      await crearAlumnoDe012(esc, { claseIds: [c1.id], estadoDelAlumno: 'INACTIVO', apellidos: 'InactivoZq' }),
    );
    registrar(
      'finalizada',
      await crearAlumnoDe012(esc, { claseIds: [c1.id], matricula: 'FINALIZADA', apellidos: 'FinalizadaZq' }),
    );
    const recupera = await sembrarAlumnoDeRecuperables(esc, { claseIds: [c1b.id], apellidos: 'SoloRecuperaZq' });
    const habilitacion = await sembrarHabilitacion(esc, {
      alumnoId: recupera.alumnoId,
      matriculaOrigenId: recupera.matriculaId,
    });
    await sembrarAgendadaAsistida(esc, {
      habilitacionId: habilitacion.id,
      alumnoId: recupera.alumnoId,
      claseId: c1.id,
      fecha: HOY_025B,
      matriculaOrigenId: recupera.matriculaId,
      llegadaEn: enLima(HOY_025B, '18:05'),
    });
    registrar('soloRecupera', recupera);
    const autorizado = await crearAlumnoDe012(esc, { claseIds: [c1b.id], apellidos: 'SoloAutorizadoZq' });
    await insertarAsistenciaDeLaClase(esc, autorizado, c1.id, { tipo: 'FUERA_HORARIO', hora: '18:07' });
    registrar('soloAutorizado', autorizado);
  }, 240_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = () => pedirAsistenciaDeHoy(ctx.app, sesiones.e1);
  const horario = async () => horarioDe(await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e1 }));
  const id = (clave: string) => (alumnos[clave] as { alumnoId: string }).alumnoId;

  it('criterio 33: responde 200 con Cache-Control: no-store y exactamente hoy, diaSemanaHoy y clases (cada clase con claseId y alumnos; cada alumno con alumnoId, estado y horaLlegada)', async () => {
    const respuesta = await pedir();

    const asistencia = asistenciaDeHoyDe(respuesta);
    expect(respuesta.headers['cache-control']).toBe('no-store');
    expect(Object.keys(asistencia).sort()).toEqual(CLAVES_DE_LA_ASISTENCIA_DE_HOY);
    expect(asistencia.hoy).toBe(HOY_025B);
    expect(asistencia.diaSemanaHoy).toBe(1);
    for (const clase of asistencia.clases) {
      expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_LA_CLASE_DE_LA_ASISTENCIA);
      for (const alumno of clase.alumnos) {
        expect(Object.keys(alumno).sort()).toEqual(CLAVES_DEL_ALUMNO_DE_LA_ASISTENCIA);
        expect(['PUNTUAL', 'TARDE', 'FALTA', 'SIN_REGISTRO']).toContain(alumno.estado);
        if (alumno.estado === 'PUNTUAL' || alumno.estado === 'TARDE') {
          expect(alumno.horaLlegada, `${alumno.alumnoId}: la hora de llegada`).toMatch(
            /^([01][0-9]|2[0-3]):[0-5][0-9]$/,
          );
        } else {
          expect(alumno.horaLlegada, `${alumno.alumnoId}: sin asistencia no hay hora`).toBeNull();
        }
      }
    }
  });

  it('criterio 33: trae solo las clases del entrenador de hoy (lunes), ordenadas por hora: la de las 17:00 y la de las 18:00; no la del miércoles ni las de E2', async () => {
    const asistencia = asistenciaDeHoyDe(await pedir());

    expect(asistencia.clases.map((clase) => clase.claseId)).toEqual([temprana.id, esc.c1.id]);
  });

  it('criterio 33: en c1 salen PUNTUAL con su hora, TARDE con su hora, FALTA, SIN_REGISTRO y la falta cubierta por el registro posterior como la asistencia (TARDE 18:20)', async () => {
    const asistencia = asistenciaDeHoyDe(await pedir());

    expect(estadoDe(asistencia, esc.c1.id, id('puntual'))).toEqual(['PUNTUAL', '18:04']);
    expect(estadoDe(asistencia, esc.c1.id, id('tarde'))).toEqual(['TARDE', '18:15']);
    expect(estadoDe(asistencia, esc.c1.id, id('falta'))).toEqual(['FALTA', null]);
    expect(estadoDe(asistencia, esc.c1.id, id('sinRegistro'))).toEqual(['SIN_REGISTRO', null]);
    expect(estadoDe(asistencia, esc.c1.id, id('cubierta')), 'la falta cubierta sale como la asistencia').toEqual([
      'TARDE',
      '18:20',
    ]);
  });

  it('criterio 33: un alumno en dos clases del mismo entrenador hoy sale en las dos, cada una con su propia asistencia (asistió a las 18:00 y faltó a las 17:00)', async () => {
    const asistencia = asistenciaDeHoyDe(await pedir());

    expect(estadoDe(asistencia, esc.c1.id, id('enDosClases'))).toEqual(['PUNTUAL', '18:02']);
    expect(estadoDe(asistencia, temprana.id, id('enDosClases'))).toEqual(['FALTA', null]);
  });

  it('criterio 33: una asistencia en otra clase, en otro tipo (clase particular), de ayer o la falta de la semana pasada no cambian su estado en esta clase: SIN_REGISTRO', async () => {
    const asistencia = asistenciaDeHoyDe(await pedir());

    for (const clave of ['enOtraClase', 'particular', 'deAyer', 'faltaDeLaSemanaPasada']) {
      expect(estadoDe(asistencia, esc.c1.id, id(clave)), clave).toEqual(['SIN_REGISTRO', null]);
    }
  });

  it('criterio 33: los alumnos de cada clase son exactamente los de esa clase en GET /api/mi-horario en el mismo instante (y ni el cliente, ni la reserva, ni el inactivo, ni quien solo recupera o asiste autorizado)', async () => {
    const respuesta = await pedir();
    const asistencia = asistenciaDeHoyDe(respuesta);
    const delHorario = await horario();

    expect(delHorario.hoy).toBe(asistencia.hoy);
    for (const clase of asistencia.clases) {
      expect(idsDeLaAsistenciaDe(asistencia, clase.claseId), `clase ${clase.claseId}`).toEqual(
        idsDeLaClase(delHorario, clase.claseId),
      );
    }
    const esperadosEnC1 = [
      'puntual',
      'tarde',
      'falta',
      'sinRegistro',
      'llegaDespues',
      'cubierta',
      'enDosClases',
      'enOtraClase',
      'particular',
      'deAyer',
      'faltaDeLaSemanaPasada',
    ]
      .map(id)
      .sort();
    expect(idsDeLaAsistenciaDe(asistencia, esc.c1.id)).toEqual(esperadosEnC1);
    expect(idsDeLaAsistenciaDe(asistencia, temprana.id)).toEqual([id('enDosClases')]);
    for (const [clave, persona] of Object.entries(excluidos)) {
      expect(respuesta.texto, `${clave}: no sale su id`).not.toContain(persona.alumnoId);
    }
  });

  it('criterio 33: sin nombres, apellidos, DNI, el motivo del registro posterior, quién registró ni datos médicos: el cuerpo solo trae ids, estados y horas', async () => {
    const respuesta = await pedir();
    asistenciaDeHoyDe(respuesta);

    const valores = [
      ...Object.values(alumnos).flatMap((alumno) => [alumno.dni]),
      ...Object.values(excluidos).flatMap((persona) => [persona.dni]),
      'PuntualHoyZq',
      'TardeHoyZq',
      'FaltaHoyZq',
      'SinRegistroHoyZq',
      'FaltaCubiertaZq',
      'EnDosClasesZq',
      'ClienteReservaZq',
      MOTIVO_POSTERIOR,
      esc.e.secretariaA.id,
      esc.e.A.id,
      esc.E1.id,
      'MANUAL',
      'QR',
      'avisoMedico',
      'nombres',
      'apellidos',
      'dni',
      'metodo',
      'motivo',
      'registradoPor',
    ];
    sinNinguno(respuesta.texto, valores, 'la asistencia de hoy');
    expect(respuesta.texto).not.toMatch(/"(nombres|apellidos|dni|edad|nivel|metodo|motivo|registradoPor|avisoMedico)"/);
  });

  it('criterio 33: la respuesta de E2 (que no tiene clases hoy) es clases: [] con hoy y diaSemanaHoy; nada de E1', async () => {
    const respuesta = await pedirAsistenciaDeHoy(ctx.app, sesiones.e2);

    const asistencia = asistenciaDeHoyDe(respuesta);
    expect(asistencia).toEqual({ hoy: HOY_025B, diaSemanaHoy: 1, clases: [] });
    expect(respuesta.texto).not.toContain(esc.c1.id);
    expect(respuesta.texto).not.toContain(id('puntual'));
  });

  // Las dos últimas cambian las filas sembradas: van al final.
  it('criterio 33: al finalizar la matrícula de un alumno, desaparece de las dos respuestas en el mismo instante (la misma población que mi-horario)', async () => {
    const antes = asistenciaDeHoyDe(await pedir());
    expect(idsDeLaAsistenciaDe(antes, esc.c1.id)).toContain(id('sinRegistro'));

    await cambiarMatricula(esc.e.A.id, (alumnos['sinRegistro'] as { matriculaId: string }).matriculaId, {
      estado: 'FINALIZADA',
    });

    const despues = asistenciaDeHoyDe(await pedir());
    const delHorario = await horario();
    expect(idsDeLaAsistenciaDe(despues, esc.c1.id)).not.toContain(id('sinRegistro'));
    expect(idsDeLaAsistenciaDe(despues, esc.c1.id)).toEqual(idsDeLaClase(delHorario, esc.c1.id));
  });

  it('criterio 33: una asistencia nueva se ve en la siguiente petición con su hora de Lima: quien no tenía registro pasa a PUNTUAL a las 18:10', async () => {
    expect(estadoDe(asistenciaDeHoyDe(await pedir()), esc.c1.id, id('llegaDespues'))).toEqual(['SIN_REGISTRO', null]);

    await insertarAsistenciaDeLaClase(esc, alumnos['llegaDespues'] as PersonaConMatricula, esc.c1.id, {
      hora: '18:10',
    });

    expect(estadoDe(asistenciaDeHoyDe(await pedir()), esc.c1.id, id('llegaDespues'))).toEqual(['PUNTUAL', '18:10']);
  });
});
