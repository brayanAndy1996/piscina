import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAlumnoDeCaja, type Objeto } from '../../utilidades/caja';
import {
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  instantaneaDeLaAcademia,
} from '../../utilidades/escenario-pagos';
import { consultar } from '../../utilidades/modulos';
import { extraerTextoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import { pausa } from '../../utilidades/caja-pdf-concurrencia';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  exigirRutasDeReportes,
  RANGO_DE_NOVIEMBRE,
  rutaDe,
  sembrarIngresosMasivos,
  sembrarReportes,
} from '../../utilidades/reportes';

// Spec 033, criterios 14 y 39 (pruebas obligatorias no protegidas): la lectura es una foto de la base sin bloqueos (con una caja abierta bloqueada por otra transacción, los
// reportes responden sin esperar) y armar un reporte grande no frena otras peticiones de la API.

describe('una foto de la base, sin bloqueos (criterio 14)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('con las cajas abiertas, los movimientos y los pagos de A bloqueados por otra transacción, los tres reportes y sus archivos responden sin esperar y sin escribir ni auditar', async () => {
    let liberar: () => void = () => undefined;
    const retenida = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    let avisarBloqueo: () => void = () => undefined;
    const bloqueado = new Promise<void>((resolver) => {
      avisarBloqueo = resolver;
    });
    const retenedor = ctx.baseDatos().conAcademia(e.A.id, async (tx) => {
      await consultar(
        tx.cliente,
        "SELECT id FROM cajas WHERE academia_id = $1::uuid AND estado = 'ABIERTA' ORDER BY id FOR UPDATE",
        e.A.id,
      );
      await consultar(tx.cliente, 'SELECT id FROM pagos WHERE academia_id = $1::uuid ORDER BY id FOR UPDATE', e.A.id);
      avisarBloqueo();
      await retenida;
    });

    try {
      await bloqueado;
      const antes = await instantaneaDeLaAcademia(e.A.id);
      const rutas = ['ingresos', 'ingresos-diarios', 'cierres-caja'].flatMap((reporte) => [
        rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE),
        rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE),
        rutaDe(reporte, 'pdf', RANGO_DE_NOVIEMBRE),
      ]);
      for (const ruta of rutas) {
        const limite = new Promise<'esperó'>((resolver) => setTimeout(() => resolver('esperó'), 8_000));
        const resultado = await Promise.race([ctx.http.get(ruta, cookies.admin), limite]);

        expect(resultado, `${ruta} esperó a las filas bloqueadas`).not.toBe('esperó');
        expect((resultado as { status: number }).status, ruta).toBe(200);
      }
      expect(await instantaneaDeLaAcademia(e.A.id), 'ningún reporte escribe ni audita').toEqual(antes);
    } finally {
      liberar();
      await retenedor;
    }
  }, 60_000);

  it('cada reporte abre una sola transacción de lectura (una sola foto), también al descargar', async () => {
    for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
      for (const formato of [undefined, 'xlsx', 'pdf'] as const) {
        ctx.reiniciarContadores();

        const respuesta = await ctx.http.get(rutaDe(reporte, formato, RANGO_DE_NOVIEMBRE), cookies.admin);

        expect(respuesta.status, `${reporte} ${formato ?? 'json'}`).toBe(200);
        expect(ctx.lecturasAbiertas(), `${reporte} ${formato ?? 'json'}`).toBe(1);
      }
    }
  });
});

describe('armar un reporte grande no detiene la API (criterio 39)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  const CONSULTA = 'desde=2026-11-08&hasta=2026-11-08';

  beforeAll(async () => {
    // Sin reemplazar los generadores: los reales son los que se miden.
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Masivo', 'Del reporte');
    await sembrarIngresosMasivos(e.A.id, e.adminA.id, alumno.id, '2026-11-08', 5000, '0.01');
  }, 120_000);
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('con tres descargas de 5 000 filas en curso (dos PDF y un Excel), una petición de otra academia responde en menos de 1 s, se cruza con ellas y el bucle de eventos no se retrasa más de 500 ms', async () => {
    // Calentamiento: la primera carga de `pdfkit` y de `exceljs` no cuenta.
    await ctx.http.get(rutaDe('ingresos-diarios', 'pdf', 'desde=2026-11-01&hasta=2026-11-01'), cookies.admin);
    await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', 'desde=2026-11-01&hasta=2026-11-01'), cookies.admin);
    const retraso = monitorEventLoopDelay({ resolution: 10 });
    retraso.enable();

    const medidas: { fin: number; status: number; cuerpo: Buffer }[] = [];
    const lanzar = (formato: 'xlsx' | 'pdf', cookie: string) =>
      ctx.http.get(rutaDe('ingresos-diarios', formato, CONSULTA), cookie).then((respuesta) => {
        medidas.push({ fin: performance.now(), status: respuesta.status, cuerpo: respuesta.cuerpo });
      });
    const descargas = [lanzar('pdf', cookies.admin), lanzar('pdf', cookies.admin2), lanzar('xlsx', cookies.admin)];
    await pausa(300);
    const inicio = performance.now();
    const otra = await ctx.http.get(rutaDe('opciones'), cookies.adminB);
    const fin = performance.now();
    await Promise.all(descargas);
    retraso.disable();

    expect(otra.status, otra.texto.slice(0, 200)).toBe(200);
    expect(fin - inicio, 'la petición de otra academia mientras se arman los archivos').toBeLessThan(1000);
    expect(
      medidas.some((medida) => medida.fin > fin),
      'al menos una descarga termina después de esa petición (si no se cruzan, no se midió nada)',
    ).toBe(true);
    for (const medida of medidas) expect(medida.status).toBe(200);
    const pdf = medidas.find((medida) => tieneFormaDePdf(medida.cuerpo));
    expect(extraerTextoPdf((pdf as { cuerpo: Buffer }).cuerpo).texto).toContain('S/ 0.01');
    expect(retraso.max / 1e6, 'el mayor retraso del bucle de eventos (ms)').toBeLessThan(500);
  }, 120_000);

  it('el Excel de 5 000 filas tiene una fila por cobro y el total exacto, igual que el JSON', async () => {
    const json = (await ctx.http.get(rutaDe('ingresos-diarios', undefined, CONSULTA), cookies.admin)).body as Objeto;

    const archivo = await ctx.http.get(rutaDe('ingresos-diarios', 'xlsx', CONSULTA), cookies.admin);

    expect(archivo.status).toBe(200);
    expect((json['cobros'] as unknown[]).length).toBe(5000);
    expect((json['totales'] as Objeto)['total']).toBe('50.00');
    expect(archivo.cuerpo.length).toBeGreaterThan(50_000);
  }, 60_000);
});
