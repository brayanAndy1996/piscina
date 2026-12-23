// spec: 038-cupo-por-hora (pruebas protegidas)
import {
  horarioDelAlumnoSchema,
  ofertaRenovacionSchema,
  opcionesCambioDeNivelSchema,
  respuestaAsistenciaGeneralSchema,
} from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FilaPedida, ponerHorario } from '../../utilidades/dia-y-hora';
import {
  type AlumnoDeAsistencia,
  crearAlumnoDeAsistencia,
  en,
  enLima,
  type EscenarioDeAsistencia,
  LUNES,
  marcar,
  resultadoDe,
} from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDeNivel, prepararEscenarioDeNivel } from '../../utilidades/escenario-cambio-nivel';
import { ejecutarFaltas } from '../../utilidades/escenario-faltas';
import { AHORA_007 } from '../../utilidades/escenario-pagos';
import { prepararEscenarioDelPanel } from '../../utilidades/escenario-panel';
import { crearAlumnoDeNoviembre, INSTANTES, rutaOferta } from '../../utilidades/escenario-renovacion';
import type { Objeto, RespuestaApi } from '../../utilidades/inscripciones';

// Criterio 12 (crítico), lo que no cubre `lecturas-sin-clase`: las ofertas de horario, renovación y cambio de nivel (010, 029) traen las filas sin clase del horario actual con `id: null`; en R4, una sesión sin
// clase lleva `aforo` y `porcentajeOcupacion` en `null`, no suma aforo a los totales y no entra en `porClase`.
// Lecturas elegidas: (1) de la fila sin clase de una oferta no se fijan `cuposRestantes` ni `conPrioridad`, ni el nivel en la del cambio de nivel; (2) «no suma aforo a los totales» se comprueba con sesiones sin
// clase que solo tienen faltas (la especificación no dice si sus asistentes entran en el porcentaje total); (3) si TODAS las sesiones del rango son sin clase no hay aforo sobre el que calcular y
// `totales.porcentajeOcupacion` es `null` (un rango sin ninguna sesión sigue en "0.0", 034).

const HORARIO_MIXTO: readonly FilaPedida[] = [
  { dia: 1, hora: '18:00' },
  { dia: 3, hora: '18:00' },
  { dia: 5, hora: '17:00' },
];
const LUNES_18 = { diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' };
const MIERCOLES_18 = { diaSemana: 3, horaInicio: '18:00', horaFin: '19:00' };
const VIERNES_17 = { diaSemana: 5, horaInicio: '17:00', horaFin: '18:00' };

function cuerpoDe(respuesta: Pick<RespuestaApi, 'status' | 'body' | 'texto'>, estado = 200): Objeto {
  expect(respuesta.status, respuesta.texto.slice(0, 500)).toBe(estado);
  return respuesta.body as Objeto;
}

const ordenadas = (clases: unknown): Objeto[] =>
  [...(clases as Objeto[])].sort((a, b) => Number(a['diaSemana']) - Number(b['diaSemana']));
const sinClaseDe = (clases: unknown): Objeto[] => (clases as Objeto[]).filter((c) => c['id'] === null);

describe('las ofertas traen las filas sin clase del horario actual (criterio 12)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeNivel;
  let alumno: AlumnoDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    esc = await prepararEscenarioDeNivel(ctx);
    alumno = await crearAlumnoDeNoviembre(ctx, esc);
    await ponerHorario(alumno.academiaId, alumno.matriculaId, HORARIO_MIXTO);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const conId = () => [
    { id: esc.e.lunes.id, ...LUNES_18 },
    { id: esc.e.miercoles.id, ...MIERCOLES_18 },
    { id: null, ...VIERNES_17 },
  ];

  it('criterio 12: la oferta del cambio de horario la trae en las clases de la matrícula y entre las que se pueden elegir', async () => {
    const oferta = cuerpoDe(
      await ctx.http.get(`/api/alumnos/${alumno.alumnoId}/horario`, { cookie: en(ctx, esc, AHORA_007).admin }),
    );

    expect(horarioDelAlumnoSchema.safeParse(oferta).success).toBe(true);
    const [matricula] = oferta['matriculas'] as Objeto[];
    expect(ordenadas(matricula?.['clases'])).toEqual(conId());
    expect(sinClaseDe(matricula?.['clasesDelPlan'])).toEqual([
      expect.objectContaining({ id: null, nivel: 'BASICO', ...VIERNES_17 }),
    ]);
  });

  it('criterio 12: la oferta de renovación la trae en la mensualidad actual y entre las clases', async () => {
    const oferta = cuerpoDe(
      await ctx.http.get(rutaOferta(alumno.alumnoId, '2026-12'), {
        cookie: en(ctx, esc, INSTANTES.jueves26).secretaria,
      }),
    );

    expect(ofertaRenovacionSchema.safeParse(oferta).success).toBe(true);
    expect(ordenadas((oferta['mensualidadActual'] as Objeto)['clases'])).toEqual(conId());
    expect(sinClaseDe(oferta['clases'])).toEqual([
      expect.objectContaining({ id: null, nivel: 'BASICO', ...VIERNES_17 }),
    ]);
  });

  it('criterio 12: la oferta del cambio de nivel la trae en las clases de la matrícula y entre las que se pueden elegir', async () => {
    const oferta = cuerpoDe(
      await ctx.http.get(`/api/alumnos/${alumno.alumnoId}/cambio-de-nivel?nivel=INTERMEDIO`, {
        cookie: en(ctx, esc, AHORA_007).admin,
      }),
    );

    expect(opcionesCambioDeNivelSchema.safeParse(oferta).success).toBe(true);
    const [matricula] = oferta['matriculas'] as Objeto[];
    expect(matricula?.['planAplica']).toBe(true);
    expect(ordenadas(matricula?.['clases'])).toEqual(conId());
    expect(sinClaseDe(matricula?.['clasesDelPlan'])).toEqual([expect.objectContaining({ id: null, ...VIERNES_17 })]);
  });
});

describe('R4 con sesiones sin clase: aforo, porcentajes y `porClase` (criterio 12)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDeAsistencia;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_007);
    esc = await prepararEscenarioDelPanel(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const AL_FINAL = enLima(LUNES, '20:00');
  const RUTA = '/api/reportes/asistencia-general';
  const RANGO = `desde=${LUNES}&hasta=${LUNES}`;
  const admin = () => en(ctx, esc, AL_FINAL).admin;
  const reporte = async () => cuerpoDe(await ctx.http.get(`${RUTA}?${RANGO}`, { cookie: admin() }));

  async function sinClase(filas: readonly FilaPedida[]): Promise<AlumnoDeAsistencia> {
    const alumno = await crearAlumnoDeAsistencia(ctx, esc);
    await ponerHorario(alumno.academiaId, alumno.matriculaId, filas);
    return alumno;
  }
  const marcarA = async (alumno: AlumnoDeAsistencia, hora: string) =>
    resultadoDe(await marcar(ctx, 'QR', en(ctx, esc, enLima(LUNES, hora)).secretaria, alumno));

  interface Sesion {
    clase: { id: string | null };
    aforo: number | null;
    porcentajeOcupacion: string | null;
  }
  const sesionesDe = (cuerpo: Objeto) => cuerpo['sesiones'] as Sesion[];

  /** Lunes 16/11: a las 07:00 sin clase asisten un BASICO y un INTERMEDIO; a las 18:00, en la clase de aforo 20, asiste uno. */
  async function diaMixto(): Promise<void> {
    const basico = await sinClase([{ dia: 1, hora: '07:00' }]);
    const intermedio = await sinClase([{ dia: 1, hora: '07:00', nivel: 'INTERMEDIO' }]);
    const conClase = await crearAlumnoDeAsistencia(ctx, esc);
    await marcarA(basico, '07:05');
    await marcarA(intermedio, '07:06');
    await marcarA(conClase, '18:05');
  }

  async function diaSoloSinClase(): Promise<void> {
    const asiste = await sinClase([{ dia: 1, hora: '07:00' }]);
    await sinClase([{ dia: 1, hora: '07:00' }]);
    await marcarA(asiste, '07:05');
    await ejecutarFaltas(ctx, enLima(LUNES, '09:00'));
  }

  it('criterio 12: la sesión sin clase lleva `aforo` y `porcentajeOcupacion` nulos, y la que tiene clase, los suyos', async () => {
    await diaMixto();

    const cuerpo = await reporte();

    expect(respuestaAsistenciaGeneralSchema.safeParse(cuerpo).success).toBe(true);
    expect(
      sesionesDe(cuerpo)
        .map((s) => [s.clase.id, s.aforo, s.porcentajeOcupacion])
        .sort((a, b) => Number(a[0] !== null) - Number(b[0] !== null)),
    ).toEqual([
      [null, null, null],
      [null, null, null],
      [esc.e.lunes.id, 20, '5.0'],
    ]);
  });

  it('criterio 12: las sesiones sin clase no entran en `porClase`, aunque los totales cuenten su asistencia', async () => {
    await diaMixto();

    const cuerpo = await reporte();

    expect(cuerpo['porClase']).toEqual([
      expect.objectContaining({
        clase: expect.objectContaining({ id: esc.e.lunes.id }) as unknown,
        aforo: 20,
        sesiones: 1,
        asistentes: 1,
        porcentajeOcupacion: '5.0',
      }),
    ]);
    expect(cuerpo['totales']).toMatchObject({ sesiones: 3, asistentes: 3, faltas: 0 });
  });

  it('criterio 12: las sesiones sin clase no suman aforo a los totales', async () => {
    await sinClase([{ dia: 1, hora: '07:00' }]);
    await sinClase([{ dia: 1, hora: '07:00', nivel: 'INTERMEDIO' }]);
    const conClase = await crearAlumnoDeAsistencia(ctx, esc);
    await marcarA(conClase, '18:05');
    await ejecutarFaltas(ctx, enLima(LUNES, '19:00'));

    const cuerpo = await reporte();

    expect(cuerpo['totales']).toMatchObject({ sesiones: 3, asistentes: 1, faltas: 2, porcentajeOcupacion: '5.0' });
  });

  it('criterio 12: si todas las sesiones del rango son sin clase, `totales.porcentajeOcupacion` es null y `porClase` queda vacío', async () => {
    await diaSoloSinClase();

    const cuerpo = await reporte();

    expect(cuerpo['totales']).toMatchObject({ sesiones: 1, asistentes: 1, faltas: 1 });
    expect(cuerpo['porClase']).toEqual([]);
    expect((cuerpo['totales'] as Objeto)['porcentajeOcupacion']).toBeNull();
    expect(respuestaAsistenciaGeneralSchema.safeParse(cuerpo).success).toBe(true);
  });

  it.each(['xlsx', 'pdf'])('criterio 12: R4 en %s se genera con todas las sesiones sin clase', async (formato) => {
    await diaSoloSinClase();

    const respuesta = await ctx.http.get(`${RUTA}/${formato}?${RANGO}`, { cookie: admin() });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
  });
});
