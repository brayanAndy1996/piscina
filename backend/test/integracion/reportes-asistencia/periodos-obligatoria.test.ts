import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima, type Objeto } from '../../utilidades/caja';
import { DICIEMBRE, sembrarAlumno } from '../../utilidades/escenario-cierre';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  camposDelError,
  codigoDe,
  crearAppReportes,
  leerExcel,
  textoDelLibro,
} from '../../utilidades/reportes';
import {
  AHORA_034,
  comprobarR4,
  insertarAsistencia034,
  insertarFalta034,
  R4,
  R5,
  R7,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';

// Spec 034, criterios 11, 12, 13 y 18 (pruebas obligatorias no protegidas, contra PostgreSQL real): el periodo de cada reporte y sus bordes con el reloj de Lima (también con el proceso en
// TZ=Asia/Tokyo y en TZ=UTC), el periodo sin datos y los filtros de R4 combinados. Los criterios críticos (acceso, aislamiento, cuadre y archivos) los cubren las pruebas protegidas de esta carpeta.

const ZONAS = ['UTC', 'Asia/Tokyo'] as const;

describe('el periodo de R4, R5 y R7 (criterio 11)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let ahora: Date;

  beforeAll(async () => {
    ahora = enLima('2027-02-15', '10:00');
    ctx = await crearAppReportes({ ahora });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
  });
  beforeEach(() => {
    ctx.reloj.fijar(ahora);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const pedir = (reporte: string, consulta: string) =>
    ctx.http.get(rutaDe034(reporte, undefined, consulta), cookiesDePagos(e, ahora).admin);
  const alumno = (): string => (s.A.alumnos['AL1'] as { id: string }).id;
  const periodo = (cuerpo: Objeto | null) => [cuerpo?.['desde'], cuerpo?.['hasta']];

  it('R4 sin parámetros va del día 1 del mes a hoy; con solo hasta, del día 1 de su mes; la respuesta trae el periodo aplicado', async () => {
    const sinParametros = await pedir(R4, '');
    const conHasta = await pedir(R4, 'hasta=2027-01-20');

    expect(periodo(sinParametros.body)).toEqual(['2027-02-01', '2027-02-15']);
    expect(periodo(conHasta.body)).toEqual(['2027-01-01', '2027-01-20']);
  });

  it('R4: 12 meses exactos valen y un día más es un 400 en desde; un día vale; una fecha futura es un 400 en hasta', async () => {
    for (const consulta of [
      'desde=2026-01-01&hasta=2026-12-31',
      'desde=2026-01-31&hasta=2027-01-30',
      'desde=2026-02-15&hasta=2027-02-14',
      'desde=2027-02-10&hasta=2027-02-10',
      'desde=2000-01-01&hasta=2000-01-31',
      'desde=2026-02-16',
    ])
      expect((await pedir(R4, consulta)).status, consulta).toBe(200);

    for (const consulta of [
      'desde=2026-01-01&hasta=2027-01-01',
      'desde=2026-01-31&hasta=2027-01-31',
      'desde=2026-02-14',
    ]) {
      const respuesta = await pedir(R4, consulta);
      expect([respuesta.status, codigoDe(respuesta), camposDelError(respuesta)], consulta).toEqual([
        400,
        'SOLICITUD_INVALIDA',
        ['desde'],
      ]);
    }
    expect(camposDelError(await pedir(R4, 'hasta=2027-02-16'))).toEqual(['hasta']);
    expect(camposDelError(await pedir(R4, 'desde=1999-12-31'))).toEqual(['desde']);
    expect(camposDelError(await pedir(R4, 'desde=2027-02-11&hasta=2027-02-10'))).toEqual(['desde']);
  });

  it('R5 sin parámetros es el mes de hoy; con solo hasta, igual a hasta; 12 meses valen y 13 no; un mes futuro es un 400 en hasta', async () => {
    const sinParametros = await pedir(R5, `alumnoId=${alumno()}`);
    const conHasta = await pedir(R5, `alumnoId=${alumno()}&hasta=2026-12`);

    expect(periodo(sinParametros.body)).toEqual(['2027-02', '2027-02']);
    expect(periodo(conHasta.body)).toEqual(['2026-12', '2026-12']);
    expect(((sinParametros.body?.['meses'] as Objeto[]) ?? []).map((m) => m['mes'])).toEqual(['2027-02']);
    expect((await pedir(R5, `alumnoId=${alumno()}&desde=2026-03&hasta=2027-02`)).status).toBe(200);
    const trece = await pedir(R5, `alumnoId=${alumno()}&desde=2026-02&hasta=2027-02`);
    expect([trece.status, camposDelError(trece)]).toEqual([400, ['desde']]);
    expect(camposDelError(await pedir(R5, `alumnoId=${alumno()}&hasta=2027-03`))).toEqual(['hasta']);
    expect(camposDelError(await pedir(R5, `alumnoId=${alumno()}&desde=2027-02&hasta=2027-01`))).toEqual(['desde']);
  });

  it('R7 sin mes es el mes de hoy; 2000-01 vale; un mes posterior al de hoy o anterior a 2000-01 es un 400 en mes', async () => {
    const sinMes = await pedir(R7, '');

    expect(periodo(sinMes.body)).toEqual(['2027-02', '2027-02']);
    expect((await pedir(R7, 'mes=2000-01')).status).toBe(200);
    expect((await pedir(R7, 'mes=2027-02')).status).toBe(200);
    expect(camposDelError(await pedir(R7, 'mes=2027-03'))).toEqual(['mes']);
    expect(camposDelError(await pedir(R7, 'mes=1999-12'))).toEqual(['mes']);
  });
});

describe.each(ZONAS)('los bordes de Lima con el proceso en TZ=%s (criterio 12)', (zona) => {
  const original = process.env['TZ'];
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let alumnoId: string;
  let matriculaId: string;
  let claseId: string;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    // La premisa: el proceso de verdad está en esa zona (si no, la prueba no probaría nada).
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zona);
    ctx = await crearAppReportes({ ahora: enLima('2026-12-31', '20:30') });
    e = await crearEscenarioDePagos();
    // La clase de 19:00 a 20:00 del jueves 31/12/2026: una asistencia marcada a las 19:55 de Lima (00:55 UTC del 01/01/2027) y la falta de otro alumno, registrada después de las 20:00.
    const clase = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
      nivel: 'AVANZADO',
      dia_semana: 4,
      hora_inicio: '19:00',
    });
    claseId = clase.id;
    const quien = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        nombres: 'Noche',
        apellidos: 'Cierre',
        matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
      },
    );
    alumnoId = quien.alumnoId;
    matriculaId = quien.matriculaIds[0] as string;
    await insertarAsistencia034({
      academiaId: e.A.id,
      alumnoId,
      matriculaId,
      claseId,
      fecha: '2026-12-31',
      hora: '19:55',
      estado: 'TARDE',
      metodo: 'QR',
      tipo: 'NORMAL',
      registradoPor: e.secretariaA.id,
    });
    const otro = await sembrarAlumno(
      { e },
      {
        estado: 'ALUMNO_ACTIVO',
        nombres: 'Falta',
        apellidos: 'Cierre',
        matriculas: [{ mes: DICIEMBRE, estado: 'VIGENTE' }],
      },
    );
    await insertarFalta034({
      academiaId: e.A.id,
      alumnoId: otro.alumnoId,
      matriculaId: otro.matriculaIds[0] as string,
      claseId,
      fecha: '2026-12-31',
      horaFin: '20:00',
    });
  });
  afterAll(async () => {
    if (original === undefined) delete process.env['TZ'];
    else process.env['TZ'] = original;
    await ctx?.http.cerrar();
  });

  const como = (instante: Date) => {
    ctx.reloj.fijar(instante);
    return cookiesDePagos(e, instante);
  };

  it('la asistencia de las 19:55 de Lima (00:55 UTC del 01/01) es del 31/12 en R4 y de 2026-12 en R5, y la falta registrada después de las 20:00 también es del 31/12', async () => {
    const cookies = como(enLima('2027-01-01', '09:00'));

    const r4Diciembre = await ctx.http.get(
      rutaDe034(R4, undefined, 'desde=2026-12-31&hasta=2026-12-31'),
      cookies.admin,
    );
    const r4Enero = await ctx.http.get(rutaDe034(R4, undefined, 'desde=2027-01-01&hasta=2027-01-01'), cookies.admin);
    const r5 = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${alumnoId}&desde=2026-12&hasta=2027-01`),
      cookies.admin,
    );

    expect(r4Diciembre.status, r4Diciembre.texto.slice(0, 300)).toBe(200);
    const sesiones = r4Diciembre.body?.['sesiones'] as Objeto[];
    expect(sesiones).toHaveLength(1);
    expect(sesiones[0]).toMatchObject({
      fecha: '2026-12-31',
      horaInicio: '19:00',
      horaFin: '20:00',
      asistentes: 1,
      tardes: 1,
      faltas: 1,
    });
    expect(r4Enero.body?.['sesiones'], 'nada es del 01/01').toEqual([]);
    const meses = r5.body?.['meses'] as Objeto[];
    expect(meses.map((m) => m['mes'])).toEqual(['2026-12', '2027-01']);
    const registros = (meses[0] as Objeto)['registros'] as Objeto[];
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({ fecha: '2026-12-31', horaLlegada: '19:55', estadoLlegada: 'TARDE' });
    expect((meses[1] as Objeto)['registros'], 'enero no tiene nada').toEqual([]);
  });

  it('las horas de las sesiones son de Lima, también en el Excel y en el PDF', async () => {
    const cookies = como(enLima('2027-01-01', '09:00'));
    const consulta = 'desde=2026-12-31&hasta=2026-12-31';

    const excel = await ctx.http.get(rutaDe034(R4, 'xlsx', consulta), cookies.admin);
    const pdf = await ctx.http.get(rutaDe034(R4, 'pdf', consulta), cookies.admin);

    expect(excel.status).toBe(200);
    expect(pdf.status).toBe(200);
    expect(textoDelLibro(await leerExcel(excel.cuerpo))).toContain('19:00 a 20:00');
    expect(extraerTextoPdf(pdf.cuerpo).texto).toContain('31/12/2026');
  });

  it('sin parámetros, a las 20:30 de Lima del 31/12 (01:30 UTC del 01/01) hoy es el 31/12: R4 va del 01/12 al 31/12 y R7 es diciembre', async () => {
    const cookies = como(enLima('2026-12-31', '20:30'));

    const r4 = await ctx.http.get(rutaDe034(R4), cookies.admin);
    const r7 = await ctx.http.get(rutaDe034(R7), cookies.admin);

    expect([r4.body?.['desde'], r4.body?.['hasta']]).toEqual(['2026-12-01', '2026-12-31']);
    expect((r4.body?.['sesiones'] as Objeto[]).map((x) => x['fecha'])).toEqual(['2026-12-31']);
    expect([r7.body?.['desde'], r7.body?.['hasta']]).toEqual(['2026-12', '2026-12']);
  });

  it.each([
    ['las 23:59:59.999 de Lima del 31/12', enLima('2026-12-31', '23:59:59.999'), '2026-12'],
    ['las 00:00 de Lima del 01/01/2027', enLima('2027-01-01', '00:00'), '2027-01'],
  ])('en el borde de %s, M es %s: R7 sin mes y los límites de R4 y R5 lo respetan', async (_nombre, instante, mes) => {
    const cookies = como(instante);

    const r7 = await ctx.http.get(rutaDe034(R7), cookies.admin);
    const r4 = await ctx.http.get(rutaDe034(R4), cookies.admin);
    const r5 = await ctx.http.get(rutaDe034(R5, undefined, `alumnoId=${alumnoId}`), cookies.admin);
    const mañana = await ctx.http.get(rutaDe034(R4, undefined, `hasta=${mes}-31`), cookies.admin);

    expect([r7.body?.['desde'], r7.body?.['hasta']], 'R7').toEqual([mes, mes]);
    expect(r4.body?.['desde'], 'R4 desde').toBe(`${mes}-01`);
    expect(r4.body?.['hasta'], 'R4 hasta').toBe(mes === '2026-12' ? '2026-12-31' : '2027-01-01');
    expect([r5.body?.['desde'], r5.body?.['hasta']], 'R5').toEqual([mes, mes]);
    // Un hasta posterior a hoy es un 400 (en diciembre, el 31 es hoy y vale; en enero, el 31 es futuro).
    expect(mañana.status, mañana.texto.slice(0, 200)).toBe(mes === '2026-12' ? 200 : 400);
  });
});

describe('el periodo sin datos (criterio 13)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('R4 de un periodo sin asistencias ni faltas responde 200 con todo en cero, y sus archivos dicen «Sin datos en el periodo»', async () => {
    const consulta = 'desde=2026-09-01&hasta=2026-09-30';

    const json = await ctx.http.get(rutaDe034(R4, undefined, consulta), cookies.admin);
    const excel = await ctx.http.get(rutaDe034(R4, 'xlsx', consulta), cookies.admin);
    const pdf = await ctx.http.get(rutaDe034(R4, 'pdf', consulta), cookies.admin);

    expect(json.status, json.texto.slice(0, 300)).toBe(200);
    expect(json.body).toMatchObject({
      desde: '2026-09-01',
      hasta: '2026-09-30',
      sesiones: [],
      porClase: [],
      porHora: [],
      totales: {
        sesiones: 0,
        asistentes: 0,
        puntuales: 0,
        tardes: 0,
        deOtroHorario: 0,
        recuperando: 0,
        faltas: 0,
        promedioPorSesion: '0.0',
        porcentajeOcupacion: null,
      },
    });
    expect(textoDelLibro(await leerExcel(excel.cuerpo))).toContain('Sin datos en el periodo');
    expect(extraerTextoPdf(pdf.cuerpo).texto).toContain('Sin datos en el periodo');
  });

  it('R5 de un alumno sin nada en el periodo trae un bloque por mes, sin matrícula ni registros y con los totales en cero; sus archivos dicen «Sin datos en el periodo»', async () => {
    const al3 = (s.A.alumnos['AL3'] as { id: string }).id;
    const consulta = `alumnoId=${al3}&desde=2026-08&hasta=2026-09`;

    const json = await ctx.http.get(rutaDe034(R5, undefined, consulta), cookies.admin);
    const excel = await ctx.http.get(rutaDe034(R5, 'xlsx', consulta), cookies.admin);

    expect(json.status, json.texto.slice(0, 300)).toBe(200);
    const meses = json.body?.['meses'] as Objeto[];
    expect(meses.map((m) => [m['mes'], m['matricula'], m['registros']])).toEqual([
      ['2026-08', null, []],
      ['2026-09', null, []],
    ]);
    expect(json.body?.['totales']).toEqual({ asistencias: 0, puntuales: 0, tardes: 0, faltas: 0, qr: 0, manuales: 0 });
    expect(textoDelLibro(await leerExcel(excel.cuerpo))).toContain('Sin datos en el periodo');
  });

  it('R7 de un mes sin alumnos responde 200 con la lista vacía y los totales en cero, y sus archivos dicen «Sin datos en el periodo»', async () => {
    const json = await ctx.http.get(rutaDe034(R7, undefined, 'mes=2026-03'), cookies.admin);
    const excel = await ctx.http.get(rutaDe034(R7, 'xlsx', 'mes=2026-03'), cookies.admin);

    expect(json.status, json.texto.slice(0, 300)).toBe(200);
    expect(json.body?.['alumnos']).toEqual([]);
    expect(json.body?.['totales']).toEqual({
      AL_DIA: 0,
      POR_VENCER: 0,
      VENCIDO: 0,
      PENDIENTE_VERIFICACION: 0,
      conMesPagado: 0,
    });
    expect(textoDelLibro(await leerExcel(excel.cuerpo))).toContain('Sin datos en el periodo');
  });
});

describe('los filtros de R4 se combinan con «y» (criterio 18)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;
  const rango = { desde: '2026-10-01', hasta: '2026-11-11' };
  const RANGO = 'desde=2026-10-01&hasta=2026-11-11';

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    ctx.reloj.fijar(AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r4 = async (consulta: string): Promise<Objeto> => {
    const respuesta = await ctx.http.get(rutaDe034(R4, undefined, `${RANGO}&${consulta}`), cookies.admin);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };
  const c1 = (): string => (s.A.clases['c1'] as { id: string }).id;

  // 038b (criterio 36): la hora del filtro es la de la sesión; la recuperación de cierre de c4 (clase de las 18:00) es de 10:00 a 11:00.
  it('horaInicio deja las sesiones de esa hora (las 18:00 sin la recuperación de c4, que sale a las 10:00; las 19:00, c3)', async () => {
    comprobarR4(await r4('horaInicio=19:00'), s.A, { ...rango, horaInicio: '19:00' }, 'TODO', 'las 19:00');
    const todo = await r4('');
    const deHora = (cuerpo: Objeto, clave: 'sesiones' | 'porHora', hora: string) =>
      (cuerpo[clave] as Objeto[]).filter((fila) => fila['horaInicio'] === hora);
    for (const hora of ['10:00', '18:00']) {
      const cuerpo = await r4(`horaInicio=${hora}`);
      expect(cuerpo['sesiones'], hora).toEqual(deHora(todo, 'sesiones', hora));
      expect(cuerpo['porHora'], hora).toEqual(deHora(todo, 'porHora', hora));
      expect((cuerpo['sesiones'] as Objeto[]).length, hora).toBeGreaterThan(0);
      expect(new Set((cuerpo['porClase'] as Objeto[]).map((f) => (f['clase'] as Objeto)['id'])), hora).toEqual(
        new Set((cuerpo['sesiones'] as Objeto[]).map((f) => (f['clase'] as Objeto)['id'])),
      );
    }
    const c4 = (s.A.clases['c4'] as { id: string }).id;
    const clasesDe = async (hora: string) =>
      ((await r4(`horaInicio=${hora}`))['sesiones'] as Objeto[]).map((f) => (f['clase'] as Objeto)['id']);
    expect(await clasesDe('10:00')).toContain(c4);
    expect((await r4('horaInicio=20:00'))['sesiones']).toEqual([]);
  });

  it('claseId, nivel, horaInicio y entrenadorId juntos dan solo lo que cumple los cuatro', async () => {
    const e1 = e.entrenadorA.id;
    const e2 = s.entrenador2.id;

    comprobarR4(
      await r4(`claseId=${c1()}&nivel=BASICO&horaInicio=18:00&entrenadorId=${e1}`),
      s.A,
      { ...rango, claseId: c1(), nivel: 'BASICO', horaInicio: '18:00', entrenadorId: e1 },
      'TODO',
      'los cuatro de c1',
    );
    comprobarR4(
      await r4(`nivel=INTERMEDIO&horaInicio=19:00&entrenadorId=${e2}`),
      s.A,
      { ...rango, nivel: 'INTERMEDIO', horaInicio: '19:00', entrenadorId: e2 },
      'TODO',
      'los tres de c3',
    );
    for (const [consulta, motivo] of [
      [`claseId=${c1()}&nivel=INTERMEDIO`, 'la clase es básica'],
      [`claseId=${c1()}&horaInicio=19:00`, 'la clase es de las 18:00'],
      [`claseId=${c1()}&entrenadorId=${e2}`, 'la clase no es de ese entrenador'],
      [`horaInicio=19:00&entrenadorId=${e1}`, 'a las 19:00 no dicta E1'],
      ['nivel=AVANZADO', 'no hay clases avanzadas'],
    ] as const) {
      const cuerpo = await r4(consulta);
      expect(cuerpo['sesiones'], motivo).toEqual([]);
      expect((cuerpo['totales'] as Objeto)['sesiones'], motivo).toBe(0);
    }
  });

  it('la respuesta lleva los filtros aplicados que existen en la academia y no repite uno que no existe', async () => {
    const cuerpo = await r4(`claseId=${c1()}&nivel=BASICO&horaInicio=18:00`);
    const inventado = await r4('claseId=00000000-0000-4000-8000-00000000dead');

    expect(cuerpo['filtros']).toEqual({ claseId: c1(), nivel: 'BASICO', horaInicio: '18:00' });
    expect(inventado['filtros'], 'un filtro que no existe no se devuelve').toBeNull();
  });
});
