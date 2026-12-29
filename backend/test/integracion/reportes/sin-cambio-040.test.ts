// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bajarADiezCentimos,
  cajaDe,
  centimos,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearIngresoDePrueba,
  HOY,
  leerCajas,
  montoTexto,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import { resumenDe, rutaResumen } from '../../utilidades/caja-resumen-del-dia';
import { cuerpoDeCierre, ultimoCierreDe } from '../../utilidades/cierre-040-c';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { type AppReportes, AHORA_033, crearAppReportes, cuerpoJson, rutaDe } from '../../utilidades/reportes';
import { sembrar033b } from '../../utilidades/reportes-033b';

// Criterio 21 (crítico, 033 sección C): R1, R2, R8, R14 y el dashboard dan los mismos cuerpos antes y después de cerrar con diferencias (suman
// lo registrado, no lo declarado), y el esperado de cada caja tampoco cambia.

const RANGO = `desde=2026-11-01&hasta=${HOY}`;

const LECTURAS: readonly (readonly [string, string])[] = [
  ['R1', rutaDe('ingresos', undefined, RANGO)],
  ['R2', rutaDe('ingresos-diarios', undefined, RANGO)],
  ['R8', rutaDe('pagos-yape-transferencia', undefined, RANGO)],
  ['R14', rutaDe('pagos-entrenadores', undefined, 'desde=2026-01&hasta=2026-11')],
  ['el dashboard', '/api/dashboard'],
];

describe('lo que no cambia al cerrar con diferencias (criterio 21)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
  });
  beforeEach(async () => {
    e = await crearEscenarioDePagos();
    await sembrar033b(e);
    // Además de la caja abierta del administrador que trae el sembrado, una de la secretaria de hoy con los tres métodos.
    const alumno = await crearAlumnoDeCaja(e.A.id, 'Lorena', 'Del turno');
    const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    for (const [monto, metodo] of [
      ['42.00', 'EFECTIVO'],
      ['88.00', 'YAPE'],
      ['120.00', 'TRANSFERENCIA'],
    ] as const) {
      await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto, metodo });
    }
    await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '15.50' });
    cookies = cookiesDePagos(e, AHORA_033);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function foto(): Promise<Record<string, Objeto>> {
    const resultado: Record<string, Objeto> = {};
    for (const [nombre, ruta] of LECTURAS) {
      resultado[nombre] = cuerpoJson(await ctx.http.get(ruta, cookies.admin));
    }
    return resultado;
  }

  it('criterio 21: R1, R2, R8, R14, el dashboard y el esperado de cada caja son iguales antes y después de cerrar con diferencias', async () => {
    const abiertas = (await leerCajas(e.A.id)).filter((caja) => caja.estado === 'ABIERTA');
    expect(abiertas.length, 'el sembrado trae cajas abiertas').toBeGreaterThanOrEqual(2);
    const antes = await foto();
    const delDiaAntes = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));
    expect(antes['R8']?.['pagos'], 'R8 no está vacío').not.toEqual([]);

    const esperadosAntes: Record<string, unknown> = {};
    for (const abierta of abiertas) {
      const resumen = cajaDe(await ctx.http.get(rutaCaja(abierta.id), cookies.admin)).resumen;
      esperadosAntes[abierta.id] = resumen.esperado;
      // Falta en efectivo y sobra en Yape y en transferencia.
      const efectivo = montoTexto(centimos(bajarADiezCentimos(resumen.esperado.efectivo)) - centimos('10.00'));
      const cierre = await ctx.http.enviar(
        'POST',
        rutaCaja(abierta.id, '/cierre'),
        abierta.abierta_por === e.secretariaA.id ? cookies.secretaria : cookies.admin,
        cuerpoDeCierre({
          efectivo,
          yape: montoTexto(centimos(resumen.esperado.yape) + centimos('5.00')),
          transferencia: montoTexto(centimos(resumen.esperado.transferencia) + centimos('3.00')),
          visto: resumen.ultimoMovimiento,
        }),
      );
      expect(cierre.status, cierre.texto).toBe(200);
      expect(ultimoCierreDe(cierre)).toMatchObject({
        resultado: 'MIXTO',
        diferenciaYape: '5.00',
        diferenciaTransferencia: '3.00',
      });
    }

    expect(await foto()).toEqual(antes);
    for (const [cajaId, esperado] of Object.entries(esperadosAntes)) {
      const caja = cajaDe(await ctx.http.get(rutaCaja(cajaId), cookies.admin));
      expect(caja.resumen.esperado).toEqual(esperado);
      expect(caja.cierres.at(-1)?.esperado).toEqual(esperado);
    }
    const delDia = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));
    expect(delDia.totales.esperado).toEqual(delDiaAntes.totales.esperado);
    expect(delDia.totales.ingresos).toEqual(delDiaAntes.totales.ingresos);
  });
});
