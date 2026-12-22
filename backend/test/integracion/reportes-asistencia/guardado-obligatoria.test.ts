import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { enLima, type Objeto } from '../../utilidades/caja';
import { insertarConfiguracion } from '../../utilidades/datos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import {
  AHORA_034,
  type Academia034,
  type AlumnoModelo,
  type ClaseModelo,
  comprobarR4,
  insertarAsistencia034,
  insertarFalta034,
  R4,
  R5,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';

// Spec 034, criterios 14 y 18 (pruebas obligatorias no protegidas, contra PostgreSQL real): lo guardado manda (cambiar la tolerancia de tardanza no cambia un reporte de días pasados; el aforo es el de
// ahora y cambia el porcentaje de las sesiones pasadas) y la sesión de hoy sale con lo registrado hasta ese instante, sin faltas hasta que la tarea las registre.

const RANGO = { desde: '2026-10-01', hasta: '2026-11-11' };
const CONSULTA = 'desde=2026-10-01&hasta=2026-11-11';
const sinGenerado = (cuerpo: Objeto | null): Objeto => {
  const copia = { ...(cuerpo as Objeto) };
  delete copia['generadoEn'];
  return copia;
};

describe('lo guardado manda (criterio 14)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;
  const c1 = (): ClaseModelo => s.A.clases['c1'] as ClaseModelo;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterEach(async () => {
    await ejecutarComo(
      'propietario',
      'UPDATE clases SET aforo = $3::smallint WHERE academia_id = $1::uuid AND id = $2::uuid',
      [e.A.id, c1().id, c1().aforo],
      { academiaId: e.A.id },
    );
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const leerR4 = async (cookie = cookies.admin): Promise<Objeto> => {
    const respuesta = await ctx.http.get(rutaDe034(R4, undefined, CONSULTA), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };
  const leerR5 = async (alumnoId: string): Promise<Objeto> => {
    const respuesta = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${alumnoId}&desde=2026-10&hasta=2026-11`),
      cookies.admin,
    );
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };

  it('cambiar la tolerancia de tardanza no cambia la puntualidad guardada: R4 y R5 de días pasados dicen lo mismo antes y después', async () => {
    const al2 = s.A.alumnos['AL2'] as AlumnoModelo;
    const r4Antes = await leerR4();
    const r5Antes = await leerR5(al2.id);

    // Con una tolerancia de 1 minuto, casi todas las llegadas serían «tarde»; con 60, ninguna.
    await insertarConfiguracion(e.A.id, 'tolerancia_tardanza_minutos', 1);
    const r4Con1 = await leerR4();
    const r5Con1 = await leerR5(al2.id);
    await ejecutarComo(
      'propietario',
      `UPDATE configuraciones SET valor = '60'::jsonb WHERE academia_id = $1::uuid AND clave = 'tolerancia_tardanza_minutos'`,
      [e.A.id],
      { academiaId: e.A.id },
    );
    const r4Con60 = await leerR4();

    expect(sinGenerado(r4Con1)).toEqual(sinGenerado(r4Antes));
    expect(sinGenerado(r4Con60)).toEqual(sinGenerado(r4Antes));
    expect(sinGenerado(r5Con1)).toEqual(sinGenerado(r5Antes));
    comprobarR4(r4Con60, s.A, RANGO, 'TODO', 'R4 con otra tolerancia');
    expect((r4Con60['totales'] as Objeto)['tardes'], 'las tardes guardadas siguen siendo las de antes').toBe(
      (r4Antes['totales'] as Objeto)['tardes'],
    );
  });

  it('el aforo es el de ahora: cambiar el aforo de c1 cambia el porcentaje de sus sesiones pasadas y de su fila, y no las cifras guardadas', async () => {
    const antes = await leerR4();

    await ejecutarComo(
      'propietario',
      'UPDATE clases SET aforo = 40 WHERE academia_id = $1::uuid AND id = $2::uuid',
      [e.A.id, c1().id],
      { academiaId: e.A.id },
    );
    const despues = await leerR4();

    const con40: Academia034 = { ...s.A, clases: { ...s.A.clases, c1: { ...c1(), aforo: 40 } } };
    comprobarR4(despues, con40, RANGO, 'TODO', 'R4 con el aforo de c1 cambiado');
    const deC1 = (cuerpo: Objeto) =>
      (cuerpo['sesiones'] as Objeto[]).filter((sesion) => (sesion['clase'] as Objeto)['id'] === c1().id);
    expect(deC1(antes).length).toBeGreaterThan(0);
    for (const [i, sesion] of deC1(despues).entries()) {
      const previa = deC1(antes)[i] as Objeto;
      expect(sesion['aforo']).toBe(40);
      expect(sesion['asistentes'], 'las asistencias guardadas no cambian').toBe(previa['asistentes']);
      expect(Number(sesion['porcentajeOcupacion']), 'el porcentaje se calcula con el aforo de ahora').toBeLessThan(
        Number(previa['porcentajeOcupacion']),
      );
    }
    expect((despues['totales'] as Objeto)['asistentes']).toBe((antes['totales'] as Objeto)['asistentes']);
  });
});

describe('la sesión de hoy en curso (criterio 18)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('con hasta igual a hoy, la clase de hoy sale con lo registrado hasta ese instante y sin faltas; cuando la tarea las registra al terminar, aparecen', async () => {
    // Hoy es el miércoles 11/11/2026: c2 (de 18:00 a 19:00) está en curso; AL1 marcó a las 18:02 y AL2 todavía no.
    const al1 = s.A.alumnos['AL1'] as AlumnoModelo;
    const al2 = s.A.alumnos['AL2'] as AlumnoModelo;
    const c2 = s.A.clases['c2'] as ClaseModelo;
    await insertarAsistencia034({
      academiaId: e.A.id,
      alumnoId: al1.id,
      matriculaId: al1.matriculas['2026-11'] as string,
      claseId: c2.id,
      fecha: '2026-11-11',
      hora: '18:02',
      estado: 'PUNTUAL',
      metodo: 'QR',
      tipo: 'NORMAL',
      registradoPor: e.secretariaA.id,
    });
    const enCurso = enLima('2026-11-11', '18:30');
    ctx.reloj.fijar(enCurso);
    const cookies = cookiesDePagos(e, enCurso);

    const durante = await ctx.http.get(rutaDe034(R4, undefined, 'desde=2026-11-11&hasta=2026-11-11'), cookies.admin);
    const r5 = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${al1.id}&desde=2026-11&hasta=2026-11`),
      cookies.admin,
    );

    expect(durante.status, durante.texto.slice(0, 300)).toBe(200);
    expect(durante.body?.['hasta'], 'hoy').toBe('2026-11-11');
    const sesiones = durante.body?.['sesiones'] as Objeto[];
    expect(sesiones).toHaveLength(1);
    expect(sesiones[0]).toMatchObject({
      fecha: '2026-11-11',
      tipo: 'NORMAL',
      horaInicio: '18:00',
      horaFin: '19:00',
      asistentes: 1,
      puntuales: 1,
      tardes: 0,
      faltas: 0,
      porcentajeOcupacion: '5.0',
    });
    const registros = ((r5.body?.['meses'] as Objeto[])[0] as Objeto)['registros'] as Objeto[];
    expect(registros.map((r) => r['fecha'])).toContain('2026-11-11');

    // La tarea de faltas registra a quien no marcó cuando la clase termina (después de las 19:00).
    await insertarFalta034({
      academiaId: e.A.id,
      alumnoId: al2.id,
      matriculaId: al2.matriculas['2026-11'] as string,
      claseId: c2.id,
      fecha: '2026-11-11',
      horaFin: '19:00',
    });
    const despuesDeLaTarea = enLima('2026-11-11', '19:10');
    ctx.reloj.fijar(despuesDeLaTarea);
    const final = await ctx.http.get(
      rutaDe034(R4, undefined, 'desde=2026-11-11&hasta=2026-11-11'),
      cookiesDePagos(e, despuesDeLaTarea).admin,
    );

    expect((final.body?.['sesiones'] as Objeto[])[0]).toMatchObject({ asistentes: 1, faltas: 1 });
    expect((final.body?.['totales'] as Objeto)['faltas']).toBe(1);
  });

  it('una clase de hoy sin ninguna asistencia ni falta todavía no aparece (la sesión existe cuando hay un registro)', async () => {
    const hoySinNada = enLima('2026-11-10', '12:00');
    ctx.reloj.fijar(hoySinNada);

    const respuesta = await ctx.http.get(
      rutaDe034(R4, undefined, 'desde=2026-11-10&hasta=2026-11-10'),
      cookiesDePagos(e, hoySinNada).admin,
    );

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.body?.['sesiones']).toEqual([]);
  });
});
