// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  type EscenarioCaja,
  HOY,
  type MetodoPago,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import { resumenDe, rutaResumen } from '../../utilidades/caja-resumen-del-dia';
import { camposDeLosTres, cuerpoDeCierre, type Declaracion, ultimoCierreDe } from '../../utilidades/cierre-040-c';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  crearAppReportes,
  cuerpoJson,
  filasDe,
  hojaDe,
  leerExcel,
  rutaDe,
  textoDeLaFila,
  textoDelLibro,
} from '../../utilidades/reportes';
import { comprobarExcelDeR3 } from '../../utilidades/reportes-comprobaciones';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 20 (crítico, sección 10, 033 criterios 7, 25 y 34): cada cierre de R3 suma los declarados y diferencias de Yape y transferencia, la
// total y quién recibió, y los totales, los del criterio 18; todo igual a lo que responden el resumen del día y el detalle. El Excel y el PDF
// conservan la hoja «Cajas» («Efectivo contado», «Diferencia en efectivo») y suman la hoja «Cierres» con su fila «Total». S1 ve solo sus cajas
// y B no aparece en ninguna celda.

const CONSULTA = `desde=${HOY}&hasta=${HOY}`;

describe('R3 con los tres métodos (criterio 20)', () => {
  let ctx: AppReportes;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaDeS1: string;
  let cajaDeS2: string;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_PRUEBAS });
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function caja(
    academiaId: string,
    usuarioId: string,
    ingresos: readonly [string, MetodoPago][],
  ): Promise<string> {
    const creada = await crearCajaDePrueba(academiaId, usuarioId, { monto_inicial: '100.00' });
    const alumno = await crearAlumnoDeCaja(academiaId);
    for (const [monto, metodo] of ingresos) {
      await crearIngresoDePrueba(academiaId, creada.id, usuarioId, alumno.id, { monto, metodo });
    }
    return creada.id;
  }

  async function cerrar(cajaId: string, cookie: string, declaracion: Declaracion): Promise<void> {
    const respuesta = await ctx.http.enviar('POST', rutaCaja(cajaId, '/cierre'), cookie, cuerpoDeCierre(declaracion));
    expect(respuesta.status, respuesta.texto).toBe(200);
  }

  /** S1 con un MIXTO, S2 con un faltante de transferencia, el administrador con su caja abierta y una caja de B con su sobrante. */
  async function sembrar(): Promise<void> {
    cajaDeS1 = await caja(e.A.id, e.secretariaA.id, [['80.00', 'EFECTIVO']]);
    cajaDeS2 = await caja(e.A.id, e.secretariaA2.id, [['120.00', 'TRANSFERENCIA']]);
    await caja(e.A.id, e.adminA.id, [['9.00', 'YAPE']]);
    const cajaDeB = await caja(e.B.id, e.adminB.id, [['57.00', 'YAPE']]);
    await cerrar(cajaDeS1, cookies.secretaria, {
      efectivo: '100.00',
      yape: '80',
      recibidoPor: 'Recibe Uno',
      visto: 1,
    });
    await cerrar(cajaDeS2, cookies.secretaria2, {
      efectivo: '100.00',
      transferencia: '100',
      recibidoPor: 'Recibe Dos',
      visto: 1,
    });
    await cerrar(cajaDeB, cookies.adminB, {
      efectivo: '100.00',
      yape: '63.70',
      recibidoPor: 'Receptor Del Bazar',
      visto: 1,
    });
  }

  const json = async (cookie: string) =>
    cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, CONSULTA), cookie));
  async function excel(cookie: string) {
    const respuesta = await ctx.http.get(rutaDe('cierres-caja', 'xlsx', CONSULTA), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return leerExcel(respuesta.cuerpo);
  }
  async function pdf(cookie: string): Promise<string> {
    const respuesta = await ctx.http.get(rutaDe('cierres-caja', 'pdf', CONSULTA), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return extraerTextoPdf(respuesta.cuerpo).lineas.join(' ').replace(/\s+/g, ' ');
  }

  it('criterio 20: cada cierre y los totales son iguales a los del resumen del día y el detalle', async () => {
    await sembrar();

    const r3 = await json(cookies.admin);
    const delDia = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));
    const cajas = r3['cajas'] as { id: string; cierre: Objeto | null }[];

    for (const [cajaId, resultado] of [
      [cajaDeS1, 'MIXTO'],
      [cajaDeS2, 'FALTANTE'],
    ] as const) {
      const cierre = cajas.find((c) => c.id === cajaId)?.cierre;
      const detalle = ultimoCierreDe(await ctx.http.get(rutaCaja(cajaId), cookies.admin));
      expect(cierre?.['resultado']).toBe(resultado);
      expect(camposDeLosTres(cierre)).toEqual(camposDeLosTres(detalle));
      expect(camposDeLosTres(cierre)).toEqual(camposDeLosTres(delDia.cajas.find((c) => c.id === cajaId)?.cierre));
      expect(cierre).not.toHaveProperty('desglose');
    }
    const totales = r3['totales'] as Objeto;
    const esperados = {
      declarado: '200.00',
      diferencia: '-80.00',
      declaradoYape: '80.00',
      declaradoTransferencia: '100.00',
      diferenciaYape: '80.00',
      diferenciaTransferencia: '-20.00',
      diferenciaTotal: '-20.00',
      cajasConDiferencia: 2,
    };
    expect(totales).toMatchObject(esperados);
    expect(delDia.totales).toMatchObject(esperados);
  });

  it('criterio 20: el Excel tiene las hojas «Cajas» y «Cierres»; cada cierre va con sus tres declarados, sus cuatro diferencias, el resultado y quién recibió, con su fila «Total»', async () => {
    await sembrar();

    const cuerpo = await json(cookies.admin);
    const libro = await excel(cookies.admin);

    comprobarExcelDeR3(libro, cuerpo);
    const cierres = filasDe(hojaDe(libro, 'Cierres')).map(textoDeLaFila);
    expect(cierres.filter((fila) => fila.includes('Recibe Uno') && fila.includes('Sobra y falta'))).toHaveLength(1);
    expect(cierres.filter((fila) => fila.includes('Recibe Dos') && fila.includes('Faltante'))).toHaveLength(1);
    expect(textoDelLibro(libro)).not.toMatch(/Bazar|63\.7/);
  });

  it('criterio 20: el PDF conserva los títulos «Efectivo contado» y «Diferencia en efectivo» y suma los cierres con quién recibió', async () => {
    await sembrar();

    const texto = await pdf(cookies.admin);

    expect(texto).toContain('Efectivo contado');
    expect(texto).toContain('Diferencia en efectivo');
    for (const parte of ['Recibe Uno', 'Recibe Dos', 'Sobra y falta']) expect(texto, parte).toContain(parte);
    expect(texto).not.toMatch(/Bazar|63\.70/);
  });

  it('criterio 20: la secretaria ve solo su caja en el JSON, el Excel y el PDF', async () => {
    await sembrar();

    const cuerpo = await json(cookies.secretaria);
    const libro = await excel(cookies.secretaria);
    const texto = await pdf(cookies.secretaria);

    expect((cuerpo['cajas'] as { id: string }[]).map((c) => c.id)).toEqual([cajaDeS1]);
    expect(cuerpo['totales']).toMatchObject({
      declaradoYape: '80.00',
      declaradoTransferencia: '0.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '0.00',
      cajasConDiferencia: 1,
    });
    comprobarExcelDeR3(libro, cuerpo);
    for (const contenido of [JSON.stringify(cuerpo), textoDelLibro(libro), texto]) {
      expect(contenido).toContain('Recibe Uno');
      expect(contenido).not.toMatch(/Recibe Dos|Bazar/);
    }
  });
});
