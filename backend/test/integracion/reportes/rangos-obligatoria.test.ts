// Actualizada por la 039a (spec 039-cobro, criterio 13): R1 trae `ajustes`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeCaja, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  camposDelError,
  codigoDe,
  crearAppReportes,
  cuerpoJson,
  exigirRutasDeReportes,
  filasDe,
  GeneradorQueAnota,
  hojaDe,
  ingreso,
  leerExcel,
  sembrarCajasDe,
  sembrarIngresosMasivos,
  rutaDe,
  textoDeLaFila,
} from '../../utilidades/reportes';

// Spec 033, criterios 10, 11, 12 y 13 (pruebas obligatorias no protegidas, contra PostgreSQL real): el rango y sus bordes con el reloj de Lima, el tope de 5 000 filas y el
// rango sin datos. Los criterios críticos (acceso, aislamiento, cuadre y archivos) los cubren las pruebas protegidas de esta carpeta.

const instanteEnLima = (fecha: string, hora: string): Date => new Date(`${fecha}T${hora}:00-05:00`);

describe('el rango y sus bordes (criterios 10 y 11)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let ahora: Date;

  beforeAll(async () => {
    ahora = instanteEnLima('2027-02-15', '10:00');
    ctx = await crearAppReportes({ ahora });
    e = await crearEscenarioDePagos();
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(ahora);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const pedir = (consulta: string, reporte = 'ingresos') =>
    ctx.http.get(rutaDe(reporte, undefined, consulta), cookiesDePagos(e, ahora).admin);

  it('12 meses exactos valen y un día más es un 400 en desde, con el mensaje del periodo', async () => {
    const valen = [
      'desde=2026-01-01&hasta=2026-12-31',
      'desde=2026-01-31&hasta=2027-01-30',
      'desde=2026-02-15&hasta=2027-02-14',
    ];
    for (const consulta of valen) expect((await pedir(consulta)).status, consulta).toBe(200);

    for (const consulta of ['desde=2026-01-01&hasta=2027-01-01', 'desde=2026-01-31&hasta=2027-01-31']) {
      const respuesta = await pedir(consulta);
      expect(respuesta.status, consulta).toBe(400);
      expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
      expect(camposDelError(respuesta)).toEqual(['desde']);
      expect(respuesta.texto).toContain('El periodo no puede pasar de 12 meses. Consulta o exporta en partes.');
    }
  });

  it('un rango de un solo día vale; desde posterior a hasta es un 400 en desde; una fecha que no existe o anterior al 2000 es un 400 en su campo', async () => {
    expect((await pedir('desde=2027-02-10&hasta=2027-02-10')).status).toBe(200);
    expect(camposDelError(await pedir('desde=2027-02-11&hasta=2027-02-10'))).toEqual(['desde']);
    expect(camposDelError(await pedir('desde=2026-02-30'))).toEqual(['desde']);
    expect(camposDelError(await pedir('hasta=2027-02-29'))).toEqual(['hasta']);
    expect(camposDelError(await pedir('desde=1999-12-31'))).toEqual(['desde']);
    expect((await pedir('desde=2000-01-01&hasta=2000-01-31')).status).toBe(200);
  });

  it('sin parámetros: R1 y R3 van del día 1 del mes a hoy y R2 es solo hoy; con solo hasta, R1 va del día 1 de su mes y R2 es ese día; la respuesta trae el rango aplicado', async () => {
    const r1 = cuerpoJson(await pedir(''));
    const r2 = cuerpoJson(await pedir('', 'ingresos-diarios'));
    const r3 = cuerpoJson(await pedir('', 'cierres-caja'));
    const r1Hasta = cuerpoJson(await pedir('hasta=2027-01-20'));
    const r2Hasta = cuerpoJson(await pedir('hasta=2027-01-20', 'ingresos-diarios'));

    expect([r1['desde'], r1['hasta']]).toEqual(['2027-02-01', '2027-02-15']);
    expect([r3['desde'], r3['hasta']]).toEqual(['2027-02-01', '2027-02-15']);
    expect([r2['desde'], r2['hasta']]).toEqual(['2027-02-15', '2027-02-15']);
    expect([r1Hasta['desde'], r1Hasta['hasta']]).toEqual(['2027-01-01', '2027-01-20']);
    expect([r2Hasta['desde'], r2Hasta['hasta']]).toEqual(['2027-01-20', '2027-01-20']);
  });

  it('con solo desde, hasta es hoy: un desde de más de 12 meses atrás es un 400 en desde', async () => {
    expect((await pedir('desde=2026-02-16')).status).toBe(200);
    expect(camposDelError(await pedir('desde=2026-02-14'))).toEqual(['desde']);
  });

  it('a las 00:00 de Lima del 01/01/2027 (05:00 UTC) hoy es 2027-01-01 y hasta=2027-01-01 vale; a las 21:00 de Lima del 31/12/2026 (02:00 UTC del 01/01) es un 400 en hasta', async () => {
    const medianoche = instanteEnLima('2027-01-01', '00:00');
    ctx.reloj.fijar(medianoche);
    const conMedianoche = await ctx.http.get(
      rutaDe('ingresos', undefined, 'hasta=2027-01-01'),
      cookiesDePagos(e, medianoche).admin,
    );

    const nocheAnterior = instanteEnLima('2026-12-31', '21:00');
    ctx.reloj.fijar(nocheAnterior);
    const conNoche = await ctx.http.get(
      rutaDe('ingresos', undefined, 'hasta=2027-01-01'),
      cookiesDePagos(e, nocheAnterior).admin,
    );

    expect(conMedianoche.status, conMedianoche.texto.slice(0, 200)).toBe(200);
    expect(conMedianoche.body).toMatchObject({ desde: '2027-01-01', hasta: '2027-01-01' });
    expect(conNoche.status).toBe(400);
    expect(camposDelError(conNoche)).toEqual(['hasta']);
  });

  it('las horas de R2 son las de Lima: un cobro registrado a las 23:30 de Lima (04:30 UTC del día siguiente) es de las 23:30 de su día', async () => {
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Noche', 'Tarde');
    await sembrarCajasDe(e.A.id, alumno, [
      {
        clave: 'NOCHE',
        persona: e.adminA.id,
        fecha: '2027-02-14',
        abiertaA: '23:00',
        ingresos: [ingreso('9.00', 'EFECTIVO', 'MENSUALIDAD')],
      },
    ]);

    const r2 = cuerpoJson(await pedir('desde=2027-02-14&hasta=2027-02-14', 'ingresos-diarios'));

    expect((r2['cobros'] as Objeto[])[0]).toMatchObject({ fecha: '2027-02-14', hora: '23:01', monto: '9.00' });
  });
});

describe('el rango sin datos (criterio 13)', () => {
  const excel = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  const CONSULTA = 'desde=2026-09-01&hasta=2026-09-03';

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    excel.restablecer();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('una academia recién creada (sin ninguna caja) responde 200 con montos en "0.00", cantidades en 0 y listas vacías; R1 conserva sus días, semanas y meses en cero', async () => {
    const r1 = cuerpoJson(await ctx.http.get(rutaDe('ingresos', undefined, CONSULTA), cookies.admin));
    const r2 = cuerpoJson(await ctx.http.get(rutaDe('ingresos-diarios', undefined, CONSULTA), cookies.admin));
    const r3 = cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, CONSULTA), cookies.admin));

    const cero = { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00', cantidad: 0 };
    expect((r1['ingresos'] as Objeto)['total']).toEqual(cero);
    expect(r1['porDia'] as Objeto[]).toHaveLength(3);
    expect((r1['porSemana'] as Objeto[]).map((s) => [s['desde'], s['hasta']])).toEqual([['2026-09-01', '2026-09-03']]);
    expect((r1['porMes'] as Objeto[]).map((m) => m['mes'])).toEqual(['2026-09']);
    expect(r1['ajustes']).toEqual({
      cantidad: 0,
      montoCalculado: '0.00',
      rebajas: '0.00',
      recargos: '0.00',
      montoCobrado: '0.00',
    });
    expect([(r1['egresos'] as Objeto)['total'], r1['neto']]).toEqual(['0.00', '0.00']);
    expect(r2['cobros']).toEqual([]);
    expect(r2['totales']).toEqual(cero);
    expect(r3['cajas']).toEqual([]);
    expect(r3['totales']).toMatchObject({
      cajas: 0,
      abiertas: 0,
      cerradas: 0,
      montoInicial: '0.00',
      declarado: '0.00',
      diferencia: '0.00',
    });
  });

  it('el Excel y el PDF se generan igual, con el encabezado y la línea «Sin datos en el periodo»', async () => {
    for (const reporte of ['ingresos-diarios', 'cierres-caja']) {
      const archivo = await ctx.http.get(rutaDe(reporte, 'xlsx', CONSULTA), cookies.admin);
      const pdf = await ctx.http.get(rutaDe(reporte, 'pdf', CONSULTA), cookies.admin);

      expect(archivo.status, `${reporte}: ${archivo.texto.slice(0, 200)}`).toBe(200);
      expect(pdf.status, `${reporte}: ${pdf.texto.slice(0, 200)}`).toBe(200);
      const libro = await leerExcel(archivo.cuerpo);
      const hoja = hojaDe(libro, reporte === 'ingresos-diarios' ? 'Cobros' : 'Cajas');
      const texto = filasDe(hoja).map(textoDeLaFila).join('\n');
      expect(texto).toContain('Del 01/09/2026 al 03/09/2026');
      expect(texto).toContain('Sin datos en el periodo');
      expect(extraerTextoPdf(pdf.cuerpo).texto).toContain('Sin datos en el periodo');
    }
  });
});

describe('el tope de 5 000 filas (criterio 12)', () => {
  const excel = new GeneradorQueAnota();
  const pdf = new GeneradorQueAnota();
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033, excel, pdf });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Masivo', 'Del reporte');
    await sembrarIngresosMasivos(e.A.id, e.adminA.id, alumno.id, '2026-11-08', 5001, '0.01');
  }, 120_000);
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    excel.restablecer();
    pdf.restablecer();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('con 5 001 ingresos R2 responde 422 REPORTE_DEMASIADO_GRANDE con el tope (el 200 con 5 000 exactos lo prueba la de cuadre), también en el Excel y el PDF y sin armar ningún archivo', async () => {
    const consulta = 'desde=2026-11-08&hasta=2026-11-08';

    for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
      const respuesta = await ctx.http.get(rutaDe('ingresos-diarios', formato, consulta), cookies.admin);

      expect(respuesta.status, `${formato ?? 'json'}: ${respuesta.texto.slice(0, 200)}`).toBe(422);
      expect(codigoDe(respuesta)).toBe('REPORTE_DEMASIADO_GRANDE');
      expect(respuesta.body?.['detalles']).toEqual({ tope: 5000 });
      expect(respuesta.body?.['mensaje']).toBe(
        'El reporte tiene más de 5 000 filas. Elige un periodo más corto o descárgalo en partes.',
      );
      expect(respuesta.cacheControl).toBe('no-store');
      expect(respuesta.headers.get('content-disposition')).toBeNull();
    }
    expect([excel.documentos.length, pdf.documentos.length], 'no se armó ningún archivo').toEqual([0, 0]);
  }, 60_000);

  it('un día sin ingresos del mismo periodo sigue respondiendo 200 (el tope es por consulta)', async () => {
    const respuesta = await ctx.http.get(
      rutaDe('ingresos-diarios', undefined, 'desde=2026-11-09&hasta=2026-11-09'),
      cookies.admin,
    );

    expect(respuesta.status).toBe(200);
    expect((respuesta.body as Objeto)['cobros']).toEqual([]);
  });

  it('R1 no tiene lista de detalle: con 5 001 ingresos responde 200 con sus totales', async () => {
    const r1 = await ctx.http.get(rutaDe('ingresos', undefined, 'desde=2026-11-08&hasta=2026-11-09'), cookies.admin);

    expect(r1.status).toBe(200);
    expect(((r1.body as Objeto)['ingresos'] as Objeto)['total']).toMatchObject({ total: '50.01', cantidad: 5001 });
  });
});
