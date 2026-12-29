// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type EscenarioCaja,
  rutaCaja,
} from '../../utilidades/caja';
import { rutaPdf } from '../../utilidades/caja-historial';
import { desglose } from '../../utilidades/cierre-040-c';
import { extraerTextoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 19 (crítico el alcance y la privacidad; el contenido, prueba obligatoria; HU-27, D-43): el PDF suma la tabla «Lo que entró por
// método» (método, número de cobros, entró, esperado, declarado, diferencia), la diferencia total con el resultado, la tabla «Efectivo contado»
// (denominación, cantidad, subtotal y total) y «Efectivo recibido por {nombre}»; cada diferencia dice su palabra por su propio signo; dos
// descargas dan los mismos bytes; ningún DNI. El alcance es el de la 006b.

/** 139.50 = 100 + 20 + 10 + 5 + 2×2 + 0.50. */
const CONTADO = { billete100: 1, billete20: 1, billete10: 1, moneda5: 1, moneda2: 2, moneda050: 1 };

describe('el PDF del cierre por método y por denominación (criterio 19)', () => {
  let ctx: AppReportes;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let cajaId: string;
  let dniDelAlumno: string;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_PRUEBAS });
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    cajaId = caja.id;
    const alumno = await crearAlumnoDeCaja(e.A.id);
    dniDelAlumno = alumno.dni;
    const ingresos = [
      ['42.00', 'EFECTIVO'],
      ['80.00', 'EFECTIVO'],
      ['13.00', 'EFECTIVO'],
      ['88.00', 'YAPE'],
      ['12.00', 'YAPE'],
      ['120.00', 'TRANSFERENCIA'],
    ] as const;
    for (const [monto, metodo] of ingresos) {
      await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto, metodo });
    }
    await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '15.50' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** Esperado: efectivo 219.50 (contado 139.50, -80), Yape 100.00 (declarado 180, +80) y transferencia 120.00 (cuadra). */
  async function cerrar(recibidoPor = 'Rosa Alvarez'): Promise<void> {
    const respuesta = await ctx.http.enviar(
      'POST',
      rutaCaja(cajaId, '/cierre'),
      cookies.secretaria,
      cuerpoCierre({
        desglose: desglose(CONTADO),
        declaradoYape: '180',
        declaradoTransferencia: '120',
        recibidoPor,
        ultimoMovimientoVisto: 7,
        observacion: 'Un cobro entró por Yape',
      }),
    );
    expect(respuesta.status, respuesta.texto).toBe(200);
  }

  async function descargar(cookie = cookies.secretaria): Promise<Buffer> {
    const respuesta = await ctx.http.get(rutaPdf(cajaId, 1), cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(tieneFormaDePdf(respuesta.cuerpo)).toBe(true);
    return respuesta.cuerpo;
  }
  const lineasDe = (pdf: Buffer): readonly string[] => extraerTextoPdf(pdf).lineas.map((linea) => linea.trim());

  /** Las celdas de la fila de un método dentro de «Lo que entró por método». */
  function filaDe(lineas: readonly string[], metodo: 'Efectivo' | 'Yape' | 'Transferencia'): string[] {
    const inicio = lineas.findIndex((linea) => linea.includes('Lo que entró por método'));
    expect(inicio, 'falta la tabla «Lo que entró por método»').toBeGreaterThanOrEqual(0);
    const desde = lineas.indexOf(metodo, inicio);
    expect(desde, `falta la fila de ${metodo}`).toBeGreaterThan(inicio);
    const fila: string[] = [];
    for (let i = desde; i < lineas.length && fila.length < 8; i += 1) {
      const linea = lineas[i] as string;
      if (i > desde && /^(Efectivo|Yape|Transferencia)$|total|contado|recibido|sobra y falta|observ/i.test(linea))
        break;
      fila.push(linea);
    }
    return fila;
  }

  it('criterio 19: «Lo que entró por método» lleva por cada método el número de cobros, lo que entró, lo esperado, lo declarado y la diferencia con su palabra', async () => {
    await cerrar();

    const lineas = lineasDe(await descargar());

    expect(lineas.join(' ')).toMatch(/cobros/i);
    const filas = [
      ['Efectivo', '3', ['S/ 135.00', 'S/ 219.50', 'S/ 139.50', '-S/ 80.00'], 'Faltante'],
      ['Yape', '2', ['S/ 100.00', 'S/ 180.00', 'S/ 80.00'], 'Sobrante'],
      ['Transferencia', '1', ['S/ 120.00', 'S/ 0.00'], 'Cuadra'],
    ] as const;
    for (const [metodo, cobros, montos, palabra] of filas) {
      const fila = filaDe(lineas, metodo);
      const texto = fila.join(' ');
      expect(fila, `${metodo}: número de cobros en «${texto}»`).toContain(cobros);
      for (const monto of montos) expect(texto, metodo).toContain(monto);
      for (const otra of ['Faltante', 'Sobrante', 'Cuadra']) {
        if (otra === palabra) expect(texto, metodo).toContain(otra);
        else expect(texto, `${metodo} no dice ${otra}`).not.toContain(otra);
      }
    }
  });

  it('criterio 19: lleva la diferencia total con el resultado, «Efectivo contado» con cantidades y subtotales, quién recibió, y los movimientos como antes', async () => {
    await cerrar();

    const lineas = lineasDe(await descargar());
    const texto = lineas.join(' ').replace(/\s+/g, ' ');

    expect(texto).toContain('Sobra y falta');
    expect(texto).toContain('Efectivo contado');
    const desdeContado = lineas.slice(lineas.findIndex((linea) => linea.includes('Efectivo contado')));
    const contado = desdeContado.join(' ');
    for (const subtotal of ['S/ 100.00', 'S/ 20.00', 'S/ 10.00', 'S/ 5.00', 'S/ 4.00', 'S/ 0.50', 'S/ 139.50']) {
      expect(contado, `falta ${subtotal} en «Efectivo contado»`).toContain(subtotal);
    }
    expect(desdeContado, 'la cantidad de monedas de S/ 2').toContain('2');
    expect(texto).toContain('Efectivo recibido por Rosa Alvarez');
    expect(texto).toContain('Movimientos');
    expect(texto).toContain('Quispe');
    expect(texto).toContain('Un cobro entró por Yape');
  });

  it('criterio 19: un nombre con tildes, eñe, paréntesis y barra inversa sale como texto y no rompe el documento', async () => {
    await cerrar('Ñusta López (Dueña) \\ Sede 2');

    const texto = lineasDe(await descargar())
      .join(' ')
      .replace(/\s+/g, ' ');

    expect(texto).toContain('Efectivo recibido por Ñusta López (Dueña) \\ Sede 2');
  });

  it('criterio 19: dos descargas dan los mismos bytes y ningún DNI (ni del alumno ni de las personas)', async () => {
    await cerrar();

    const primera = await descargar();
    const segunda = await descargar(cookies.admin);

    expect(segunda.equals(primera)).toBe(true);
    const texto = lineasDe(primera).join(' ');
    expect(texto).toContain('Efectivo contado');
    for (const dni of [dniDelAlumno, e.secretariaA.dni, e.adminA.dni]) expect(texto).not.toContain(dni);
  });

  it('criterio 19: otra secretaria y el administrador de B reciben 404 sin nada del cierre, y el entrenador, 403', async () => {
    await cerrar('Zoila Cifuentes');

    for (const [cookie, status] of [
      [cookies.secretaria2, 404],
      [cookies.adminB, 404],
      [cookies.entrenador, 403],
    ] as const) {
      const respuesta = await ctx.http.get(rutaPdf(cajaId, 1), cookie);
      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(status);
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      expect(respuesta.texto).not.toContain('Cifuentes');
    }
  });
});
