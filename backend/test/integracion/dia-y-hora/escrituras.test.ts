// spec: 038-cupo-por-hora (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 25; D-43 punto 9, aprobada por Bryan el 22/12/2026): en la entrada pública, una sola hora para todos los días.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { filasDelHorario, type FilaGuardada, type Nivel, ponerHorario } from '../../utilidades/dia-y-hora';
import { en, enLima, LUNES, marcarManual, resultadoDe } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cambiarHorario,
  cambioDe,
  crearAlumnoDeHorario,
  crearAlumnoPagadoDeHorario,
} from '../../utilidades/escenario-horario';
import {
  cambiarNivel,
  cambiarNivelConHorario,
  delIntermedio,
  type EscenarioDeNivel,
  prepararEscenarioDeNivel,
} from '../../utilidades/escenario-cambio-nivel';
import { insertarSolicitud, filaSolicitudValida, rutaAprobar } from '../../utilidades/escenario-evaluaciones';
import {
  abrirCajaPara,
  crearAlumnoDeNoviembre,
  INSTANTES,
  prepararEscenarioDeRenovacion,
  registrarRenovacion,
  type Via,
} from '../../utilidades/escenario-renovacion';
import type { EscenarioDeAsistencia } from '../../utilidades/escenario-asistencia';
import {
  type AppInscripciones,
  AHORA_005,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  type EscenarioInscripcion,
  leerMatriculas,
  rutaPublica,
} from '../../utilidades/inscripciones';
import { crearPlanDePrueba } from '../../utilidades/planes-clases';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 5 (crítico): con `claseIds` en los contratos (038a), cada vía que escribe el horario guarda el día, la hora y el nivel de las clases elegidas en `matricula_horarios`: envío (público y de recepción), renovación
// (efectivo y comprobante), cambio de horario y cambio de nivel con horario.
// Criterio 13 (crítico, HU-21): aprobar una recomendación o cambiar el nivel sin horario no toca el nivel de las filas; un cambio de horario o de nivel con horario deja todas las filas de esa matrícula con el
// nivel vigente, y una fila que conserva día y hora solo cambia `nivel` y no `agregada_en`, así que no pierde ninguna clase del mes.
// Lecturas elegidas: (1) las filas nuevas de la inscripción y de la renovación llevan `agregada_en` nula (010c, criterio 34); (2) las filas que entran en un cambio de horario llevan `agregada_en` = «ahora».

const fila = (dia: number, hora: string, nivel: Nivel = 'BASICO', agregada_en: string | null = null): FilaGuardada => ({
  dia,
  hora,
  nivel,
  agregada_en,
});

async function matriculaDe(academiaId: string, alumnoId: string, mes: number): Promise<string> {
  const matricula = (await leerMatriculas(academiaId)).find((m) => m.alumno_id === alumnoId && Number(m.mes) === mes);
  expect(matricula, `la matrícula del mes ${mes}`).toBeDefined();
  return (matricula as { id: string }).id;
}

describe('criterio 5: el envío de la inscripción guarda día, hora y nivel', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;

  beforeAll(async () => {
    ctx = await crearAppInscripciones();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_005);
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const unicaMatricula = async () => {
    const matriculas = await leerMatriculas(e.A.id);
    expect(matriculas).toHaveLength(1);
    return (matriculas[0] as { id: string }).id;
  };

  it.each(['público', 'de recepción'])(
    'criterio 5: el envío %s guarda una fila por clase con su día, hora y nivel y `agregada_en` nula',
    async (quien) => {
      // 038b, criterio 25: en la entrada pública, una sola hora; recepción puede poner horas distintas.
      const publico = quien === 'público';
      const cuerpo = await cuerpoInscripcion(e, {
        clases: [publico ? e.lunes : e.lunes17, e.miercoles, e.viernes],
      });
      const opciones = publico ? undefined : { cookie: cookieDeUsuario(e.secretariaA, AHORA_005) };

      const respuesta = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo, opciones);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(await filasDelHorario(e.A.id, await unicaMatricula())).toEqual([
        fila(1, publico ? '18:00' : '17:00'),
        fila(3, '18:00'),
        fila(5, '18:00'),
      ]);
    },
  );

  it('criterio 5: con un alumno INTERMEDIO la fila guarda INTERMEDIO', async () => {
    const planUnDia = await crearPlanDePrueba(e.A.id, {
      nombre: 'Plan de una clase por semana',
      veces_por_semana: 1,
      clases_por_mes: 4,
      precio: '40.00',
      dias_permitidos: [1],
      franjas_permitidas: ['18:00'],
      niveles_aplicables: ['INTERMEDIO'],
    });
    const cuerpo = await cuerpoInscripcion(e, {
      plan: planUnDia,
      clases: [e.intermedioLunes],
      sobre: { alumno: { nivel: 'INTERMEDIO' } },
    });

    const respuesta = await ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    expect(await filasDelHorario(e.A.id, await unicaMatricula())).toEqual([fila(1, '18:00', 'INTERMEDIO')]);
  });
});

describe('criterio 5: la renovación guarda día, hora y nivel', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeRenovacion(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it.each<Via>(['EFECTIVO', 'YAPE', 'TRANSFERENCIA'])(
    'criterio 5: la renovación por %s guarda en la matrícula de diciembre el día, la hora y el nivel de las clases elegidas',
    async (via) => {
      const alumno = await crearAlumnoDeNoviembre(ctx, esc);
      await abrirCajaPara(esc, INSTANTES.viernes27);
      const cookie = en(ctx, esc, INSTANTES.viernes27).secretaria;

      const { respuesta } = await registrarRenovacion(ctx, esc, via, cookie, alumno.alumnoId, {
        fechaOperacion: '2026-11-27',
      });

      expect([200, 201], respuesta.texto.slice(0, 300)).toContain(respuesta.status);
      const diciembre = await matriculaDe(esc.e.A.id, alumno.alumnoId, 12);
      expect(await filasDelHorario(esc.e.A.id, diciembre)).toEqual([
        fila(1, '18:00'),
        fila(3, '18:00'),
        fila(5, '18:00'),
      ]);
    },
  );
});

describe('criterios 5 y 13: el cambio de horario y de nivel', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;
  /** Antes del cambio: las filas tienen este `agregada_en`, para ver que no cambia en las que conservan día y hora. */
  const ANTES = '2026-11-12T15:00:00.000Z';
  const AHORA_DEL_CAMBIO = enLima('2026-11-13', '10:00');

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeNivel(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const admin = () => en(ctx, esc, AHORA_DEL_CAMBIO).admin;
  const conAgregada = async (matriculaId: string) => {
    await ejecutarComo(
      'propietario',
      'UPDATE matricula_horarios SET agregada_en = $2::timestamptz WHERE matricula_id = $1::uuid',
      [matriculaId, ANTES],
      { academiaId: A() },
    );
  };
  const tresDias = (nivel: Nivel, agregada: string | null = ANTES) => [
    fila(1, '18:00', nivel, agregada),
    fila(3, '18:00', nivel, agregada),
    fila(5, '18:00', nivel, agregada),
  ];

  it('criterio 13: cambiar el nivel sin horario (029) no toca el nivel ni `agregada_en` de las filas', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    await conAgregada(alumno.matriculaId);

    const respuesta = await cambiarNivel(ctx, admin(), alumno.alumnoId);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await filasDelHorario(A(), alumno.matriculaId)).toEqual(tresDias('BASICO'));
  });

  it('criterio 13: aprobar una recomendación (013) no toca el nivel ni `agregada_en` de las filas', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    await conAgregada(alumno.matriculaId);
    const solicitud = filaSolicitudValida(
      { alumnoId: alumno.alumnoId, entrenadorId: esc.e.entrenadorA.id },
      { nivel_actual: 'BASICO', nivel_propuesto: 'INTERMEDIO' },
    );
    await insertarSolicitud('propietario', A(), solicitud);

    const respuesta = await ctx.http.post(rutaAprobar(solicitud['id'] as string), {}, { cookie: admin() });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await filasDelHorario(A(), alumno.matriculaId)).toEqual(tresDias('BASICO'));
  });

  it('criterios 5 y 13: el cambio de nivel con horario (029) a los mismos días y horas solo cambia `nivel` en las filas, no `agregada_en`', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    await conAgregada(alumno.matriculaId);

    const respuesta = await cambiarNivelConHorario(
      ctx,
      admin(),
      alumno.alumnoId,
      alumno.matriculaId,
      delIntermedio(esc),
    );

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(await filasDelHorario(A(), alumno.matriculaId)).toEqual(tresDias('INTERMEDIO'));
  });

  it('criterios 5 y 13: en un cambio de horario, la fila que conserva día y hora no cambia `agregada_en`, la nueva lleva «ahora» y la que sale se borra', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    await conAgregada(alumno.matriculaId);

    const respuesta = await cambiarHorario(ctx, admin(), alumno.matriculaId, [
      esc.e.lunes.id,
      esc.miercoles19.id,
      esc.e.viernes.id,
    ]);

    cambioDe(respuesta);
    expect(await filasDelHorario(A(), alumno.matriculaId)).toEqual([
      fila(1, '18:00', 'BASICO', ANTES),
      fila(3, '19:00', 'BASICO', AHORA_DEL_CAMBIO.toISOString()),
      fila(5, '18:00', 'BASICO', ANTES),
    ]);
  });

  it('criterio 13: el cambio de horario después de un cambio de nivel sin horario deja todas las filas con el nivel vigente', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    await conAgregada(alumno.matriculaId);
    expect((await cambiarNivel(ctx, admin(), alumno.alumnoId)).status).toBe(200);

    const respuesta = await cambiarHorario(ctx, admin(), alumno.matriculaId, [
      esc.interLunes17.id,
      esc.interMiercoles.id,
      esc.interViernes.id,
    ]);

    cambioDe(respuesta);
    expect(await filasDelHorario(A(), alumno.matriculaId)).toEqual([
      fila(1, '17:00', 'INTERMEDIO', AHORA_DEL_CAMBIO.toISOString()),
      fila(3, '18:00', 'INTERMEDIO', ANTES),
      fila(5, '18:00', 'INTERMEDIO', ANTES),
    ]);
  });

  it('criterio 5: el cambio de horario de un alumno con un día sin clase lo reemplaza por las clases elegidas', async () => {
    const alumno = await crearAlumnoDeHorario(ctx, esc);
    await ponerHorario(A(), alumno.matriculaId, [
      { dia: 1, hora: '07:00' },
      { dia: 3, hora: '18:00' },
      { dia: 5, hora: '18:00' },
    ]);

    const respuesta = await cambiarHorario(ctx, admin(), alumno.matriculaId, [
      esc.e.lunes.id,
      esc.e.miercoles.id,
      esc.e.viernes.id,
    ]);

    cambioDe(respuesta);
    expect((await filasDelHorario(A(), alumno.matriculaId)).map((f) => [f.dia, f.hora])).toEqual([
      [1, '18:00'],
      [3, '18:00'],
      [5, '18:00'],
    ]);
  });

  it('criterio 13: cambiar el nivel durante la clase conserva la fila, así que el alumno sigue pudiendo marcar esa clase', async () => {
    const alumno = await crearAlumnoPagadoDeHorario(ctx, esc);
    const durante = en(ctx, esc, enLima(LUNES, '18:05')).admin;
    const cambio = await cambiarNivelConHorario(ctx, durante, alumno.alumnoId, alumno.matriculaId, [
      esc.e.intermedioLunes.id,
      esc.interMiercoles.id,
      esc.interViernes.id,
    ]);
    expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

    const marcado = await marcarManual(ctx, en(ctx, esc, enLima(LUNES, '18:08')).secretaria, alumno.alumnoId);

    expect(resultadoDe(marcado).clase).toMatchObject({ id: esc.e.intermedioLunes.id, nivel: 'INTERMEDIO' });
  });
});
