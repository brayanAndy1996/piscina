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
  rutaCaja,
} from '../../utilidades/caja';
import { listaDe, rutaPdf } from '../../utilidades/caja-historial';
import { resumenDe, rutaResumen } from '../../utilidades/caja-resumen-del-dia';
import { camposDeLosTres, cuerpoDeCierre, ultimoCierreDe } from '../../utilidades/cierre-040-c';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, crearAppReportes, cuerpoJson, rutaDe } from '../../utilidades/reportes';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterios 5 y 17 a 20 (crítico, riesgo del plan: «una lectura olvidada»): la misma caja cerrada da los mismos tres métodos y el mismo
// resultado en el detalle, «Tu caja», el historial, el resumen del día, el PDF del cierre y R3. Ninguna lectura decide el resultado mirando solo
// el efectivo ni la diferencia total.

interface Caso {
  nombre: string;
  ingreso: { monto: string; metodo: MetodoPago };
  declarado: { efectivo: string; yape: string };
  esperado: Record<string, string>;
  /** Lo que el PDF tiene que decir y lo que no puede decir. */
  enElPdf: readonly string[];
  noEnElPdf: readonly string[];
}

const CASOS: readonly Caso[] = [
  {
    // Un cobro de 80 anotado en efectivo y pagado por Yape: falta en efectivo, sobra en Yape y la total es cero.
    nombre: 'MIXTO con total 0.00',
    ingreso: { monto: '80.00', metodo: 'EFECTIVO' },
    declarado: { efectivo: '100.00', yape: '80' },
    esperado: {
      montoDeclarado: '100.00',
      diferencia: '-80.00',
      resultado: 'MIXTO',
      declaradoYape: '80.00',
      declaradoTransferencia: '0.00',
      diferenciaYape: '80.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '0.00',
      recibidoPor: 'Rosa Alvarez',
    },
    enElPdf: ['Sobra y falta', 'Faltante', 'Sobrante', '-S/ 80.00'],
    noEnElPdf: [],
  },
  {
    // El efectivo cuadra y falta en Yape: mirando solo el efectivo diría «Cuadra».
    nombre: 'faltante solo en Yape, con el efectivo cuadrado',
    ingreso: { monto: '30.00', metodo: 'YAPE' },
    declarado: { efectivo: '100.00', yape: '0' },
    esperado: {
      montoDeclarado: '100.00',
      diferencia: '0.00',
      resultado: 'FALTANTE',
      declaradoYape: '0.00',
      declaradoTransferencia: '0.00',
      diferenciaYape: '-30.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '-30.00',
      recibidoPor: 'Rosa Alvarez',
    },
    enElPdf: ['Faltante', '-S/ 30.00'],
    noEnElPdf: ['Sobrante', 'Sobra y falta'],
  },
];

describe('la misma caja en todas las lecturas (criterios 17 a 20)', () => {
  let ctx: AppReportes;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;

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

  it.each(CASOS)(
    'criterios 17 a 20: $nombre: detalle, «Tu caja», historial, resumen del día y R3 dicen lo mismo, y el PDF también',
    async (caso) => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      const alumno = await crearAlumnoDeCaja(e.A.id);
      await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, caso.ingreso);

      const cierre = await ctx.http.enviar(
        'POST',
        rutaCaja(caja.id, '/cierre'),
        cookies.secretaria,
        cuerpoDeCierre({ ...caso.declarado, visto: 1 }),
      );
      expect(cierre.status, cierre.texto).toBe(200);
      expect(camposDeLosTres(ultimoCierreDe(cierre))).toEqual(caso.esperado);

      const consulta = `desde=${HOY}&hasta=${HOY}`;
      const r3 = cuerpoJson(await ctx.http.get(rutaDe('cierres-caja', undefined, consulta), cookies.secretaria));
      const lecturas: Record<string, unknown> = {
        detalle: ultimoCierreDe(await ctx.http.get(rutaCaja(caja.id), cookies.secretaria)),
        'Tu caja': ultimoCierreDe(await ctx.http.get('/api/cajas/actual', cookies.secretaria)),
        historial: listaDe(await ctx.http.get('/api/cajas', cookies.secretaria)).cajas[0]?.ultimoCierre,
        'resumen del día': resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.secretaria)).cajas[0]?.cierre,
        R3: (r3['cajas'] as { cierre: unknown }[])[0]?.cierre,
      };
      for (const [nombre, leido] of Object.entries(lecturas)) {
        expect(camposDeLosTres(leido), nombre).toEqual(caso.esperado);
      }

      const pdf = await ctx.http.get(rutaPdf(caja.id, 1), cookies.secretaria);
      expect(pdf.status, pdf.texto.slice(0, 300)).toBe(200);
      const texto = extraerTextoPdf(pdf.cuerpo).lineas.join(' ').replace(/\s+/g, ' ');
      for (const parte of caso.enElPdf) expect(texto, parte).toContain(parte);
      for (const parte of caso.noEnElPdf) expect(texto, parte).not.toContain(parte);
    },
  );
});
