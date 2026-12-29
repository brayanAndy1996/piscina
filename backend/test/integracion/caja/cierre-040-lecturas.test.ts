// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type CajaDePrueba,
  cajaDe,
  cerrarCajaDePrueba,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoEgreso,
  desgloseDe,
  enLima,
  type EscenarioCaja,
  filaCierreValida,
  HOY,
  insertarFilaCaja,
  rutaCaja,
} from '../../utilidades/caja';
import { listaDe } from '../../utilidades/caja-historial';
import { resumenDe, rutaResumen } from '../../utilidades/caja-resumen-del-dia';
import { cuerpoAjuste, rutaAjusteDeCaja } from '../../utilidades/caja-turnos';
import { camposDeLosTres, cuerpoDeCierre, ultimoCierreDe, type Declaracion } from '../../utilidades/cierre-040-c';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import { AHORA_PRUEBAS, cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterios 17 y 18 (crítico, sección 2.1, 030 criterios 34 y 35).
//  17. El detalle, «Tu caja» y las respuestas de cierre, egreso y ajuste devuelven en cada cierre el desglose, los tres declarados, las cuatro
//      diferencias, el resultado por los tres métodos y quién recibió; también los cierres reabiertos antes de la 030. S2 no ve la caja de S1.
//  18. El historial y el resumen del día suman los declarados y diferencias de Yape y transferencia, la total y quién recibió (sin desglose); los
//      totales del día, además, las cajas que no cuadran, solo de las cerradas; S1 suma solo sus cajas.

describe('el cierre en el detalle, el historial y el resumen del día (criterios 17 y 18)', () => {
  let ctx: AppReportes;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let alumnoId: string;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_PRUEBAS });
  });
  beforeEach(async () => {
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    alumnoId = (await crearAlumnoDeCaja(e.A.id)).id;
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function cerrar(cajaId: string, cookie: string, declaracion: Declaracion) {
    const respuesta = await ctx.http.enviar('POST', rutaCaja(cajaId, '/cierre'), cookie, cuerpoDeCierre(declaracion));
    expect(respuesta.status, respuesta.texto).toBe(200);
    return respuesta;
  }

  describe('criterio 17: el detalle, «Tu caja» y las respuestas', () => {
    it('criterio 17: la respuesta del cierre, el detalle y «Tu caja» llevan el mismo cierre, con el desglose, los tres declarados, las cuatro diferencias y quién recibió', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumnoId, { monto: '80.00', metodo: 'EFECTIVO' });

      const respuesta = await cerrar(caja.id, cookies.secretaria, { efectivo: '100.00', yape: '80', visto: 1 });

      const esperado = {
        montoDeclarado: '100.00',
        diferencia: '-80.00',
        resultado: 'MIXTO',
        declaradoYape: '80.00',
        declaradoTransferencia: '0.00',
        diferenciaYape: '80.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '0.00',
        recibidoPor: 'Rosa Alvarez',
      };
      const cierre = ultimoCierreDe(respuesta);
      expect(camposDeLosTres(cierre)).toEqual(esperado);
      expect(cierre.desglose).toEqual(desgloseDe('100.00'));
      for (const [nombre, ruta] of [
        ['el detalle', rutaCaja(caja.id)],
        ['«Tu caja»', '/api/cajas/actual'],
      ] as const) {
        const leida = await ctx.http.get(ruta, cookies.secretaria);
        expect(leida.status, `${nombre}: ${leida.texto}`).toBe(200);
        expect(ultimoCierreDe(leida), nombre).toEqual(cierre);
      }
    });

    /** Una caja ABIERTA con un cierre reabierto antes de la 030 (fila histórica escrita como dueño). */
    async function conCierreReabierto(abiertaPor: string): Promise<CajaDePrueba> {
      const caja = await crearCajaDePrueba(e.A.id, abiertaPor, { monto_inicial: '100.00' });
      const cerradoEn = enLima(HOY, '09:30');
      await insertarFilaCaja(
        'propietario',
        'cierres_caja',
        e.A.id,
        filaCierreValida(
          caja.id,
          abiertaPor,
          { declaradoYape: '90.00', declaradoTransferencia: '110.00', recibidoPor: 'Sin registro' },
          {
            cerrado_en: cerradoEn,
            creado_en: cerradoEn,
            reabierto_por: e.adminA.id,
            reabierto_en: enLima(HOY, '09:40'),
            motivo_reapertura: 'Se cerró por error',
          },
        ),
      );
      return caja;
    }

    const DEL_REABIERTO = {
      montoDeclarado: '126.50',
      diferencia: '0.00',
      resultado: 'MIXTO',
      declaradoYape: '90.00',
      declaradoTransferencia: '110.00',
      diferenciaYape: '2.00',
      diferenciaTransferencia: '-10.00',
      diferenciaTotal: '-8.00',
      recibidoPor: 'Sin registro',
    };

    function comprobarReabierto(respuesta: { status: number; texto: string; body: Record<string, unknown> | null }) {
      const cierres = cajaDe(respuesta).cierres;
      expect(cierres).toHaveLength(1);
      expect(cierres[0]?.reapertura).toMatchObject({ motivo: 'Se cerró por error' });
      expect(camposDeLosTres(cierres[0])).toEqual(DEL_REABIERTO);
      expect(cierres[0]?.desglose).toEqual(desgloseDe('126.50'));
    }

    it('criterio 17: la respuesta de un egreso y el detalle de una caja con un cierre reabierto traen el desglose y los tres métodos de ese cierre', async () => {
      const caja = await conCierreReabierto(e.secretariaA.id);

      const egreso = await ctx.http.enviar(
        'POST',
        rutaCaja(caja.id, '/egresos'),
        cookies.secretaria,
        cuerpoEgreso({ monto: '10.00' }),
      );

      expect(egreso.status, egreso.texto).toBe(201);
      comprobarReabierto(egreso);
      comprobarReabierto(await ctx.http.get(rutaCaja(caja.id), cookies.secretaria));
      comprobarReabierto(await ctx.http.get('/api/cajas/actual', cookies.secretaria));
    });

    it('criterio 17: la respuesta de un ajuste del administrador también los trae', async () => {
      const corregida = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
      await cerrarCajaDePrueba(e.A.id, corregida.id, e.secretariaA2.id);
      const propia = await conCierreReabierto(e.adminA.id);

      const ajuste = await ctx.http.enviar(
        'POST',
        rutaAjusteDeCaja(propia.id),
        cookies.admin,
        cuerpoAjuste(corregida.id),
      );

      expect(ajuste.status, ajuste.texto).toBe(201);
      comprobarReabierto(ajuste);
    });

    it('criterio 17: otra secretaria y el administrador de B reciben 404 del detalle, sin nada del cierre', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      await cerrar(caja.id, cookies.secretaria, { efectivo: '100.00', recibidoPor: 'Zoila Cifuentes', visto: 0 });

      for (const cookie of [cookies.secretaria2, cookies.adminB, cookies.secretariaB]) {
        const respuesta = await ctx.http.get(rutaCaja(caja.id), cookie);
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(respuesta.texto).not.toContain('Cifuentes');
      }
      for (const cookie of [cookies.secretaria2, cookies.adminB]) {
        for (const ruta of ['/api/cajas', rutaResumen(HOY), '/api/cajas/actual']) {
          const respuesta = await ctx.http.get(ruta, cookie);
          expect(respuesta.status, `${ruta}: ${respuesta.texto}`).toBe(200);
          expect(respuesta.texto, ruta).not.toContain('Cifuentes');
        }
      }
    });
  });

  describe('criterio 18: el historial y el resumen del día', () => {
    it('criterio 18: el cierre del historial y del resumen lleva los declarados, las diferencias y quién recibió, sin el desglose, igual que el detalle', async () => {
      const caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumnoId, { monto: '30.00', metodo: 'YAPE' });
      await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumnoId, {
        monto: '50.00',
        metodo: 'TRANSFERENCIA',
      });
      const detalle = ultimoCierreDe(
        await cerrar(caja.id, cookies.secretaria, {
          efectivo: '110.00',
          yape: '20',
          transferencia: '50',
          visto: 2,
        }),
      );

      const lista = listaDe(await ctx.http.get('/api/cajas', cookies.admin));
      const delDia = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));
      const enLaLista = lista.cajas.find((c) => c.id === caja.id)?.ultimoCierre;
      const enElResumen = delDia.cajas.find((c) => c.id === caja.id)?.cierre;

      expect(camposDeLosTres(enLaLista)).toEqual(camposDeLosTres(detalle));
      expect(camposDeLosTres(enElResumen)).toEqual(camposDeLosTres(detalle));
      expect(camposDeLosTres(detalle)).toEqual({
        montoDeclarado: '110.00',
        diferencia: '10.00',
        resultado: 'MIXTO',
        declaradoYape: '20.00',
        declaradoTransferencia: '50.00',
        diferenciaYape: '-10.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '0.00',
        recibidoPor: 'Rosa Alvarez',
      });
      expect(enLaLista).not.toHaveProperty('desglose');
      expect(enElResumen).not.toHaveProperty('desglose');
    });

    it('criterio 18: con una caja de +10.00 y otra de -10.00, la diferencia total del día es "0.00" y son 2 las cajas con diferencia', async () => {
      const una = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
      const otra = await crearCajaDePrueba(e.A.id, e.secretariaA2.id, { monto_inicial: '100.00' });
      await cerrar(una.id, cookies.secretaria, { efectivo: '110.00', visto: 0 });
      await cerrar(otra.id, cookies.secretaria2, { efectivo: '90.00', visto: 0 });

      const delDia = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      expect(delDia.totales).toMatchObject({
        declarado: '200.00',
        diferencia: '0.00',
        diferenciaTotal: '0.00',
        cajasConDiferencia: 2,
        cajasCerradas: 2,
      });
    });

    it('criterio 18: los totales suman cada método solo de las cerradas; el administrador ve todas y la secretaria, solo las suyas', async () => {
      const otraPersona = await crearUsuarioDePrueba({
        academiaId: e.A.id,
        rol: 'SECRETARIA',
        clave: 'Clave-Comun-2026',
        nombres: 'Noemi',
        apellidos: 'Lazo',
      });
      const cajaDeUsuario = async (
        usuarioId: string,
        inicial: string,
        ingresos: [string, 'YAPE' | 'TRANSFERENCIA'][],
      ) => {
        const caja = await crearCajaDePrueba(e.A.id, usuarioId, { monto_inicial: inicial });
        for (const [monto, metodo] of ingresos) {
          await crearIngresoDePrueba(e.A.id, caja.id, usuarioId, alumnoId, { monto, metodo });
        }
        return caja;
      };
      // S1: efectivo +10, Yape -10, transferencia 0 (MIXTO, total 0).
      const c1 = await cajaDeUsuario(e.secretariaA.id, '100.00', [
        ['30.00', 'YAPE'],
        ['50.00', 'TRANSFERENCIA'],
      ]);
      await cerrar(c1.id, cookies.secretaria, { efectivo: '110.00', yape: '20', transferencia: '50', visto: 2 });
      // S2: Yape +5 (SOBRANTE).
      const c2 = await cajaDeUsuario(e.secretariaA2.id, '100.00', [['40.00', 'YAPE']]);
      await cerrar(c2.id, cookies.secretaria2, { efectivo: '100.00', yape: '45', visto: 1 });
      // AD: transferencia -10 (FALTANTE).
      const c3 = await cajaDeUsuario(e.adminA.id, '50.00', [['70.00', 'TRANSFERENCIA']]);
      await cerrar(c3.id, cookies.admin, { efectivo: '50.00', transferencia: '60', visto: 1 });
      // El otro administrador: cuadra.
      const c4 = await cajaDeUsuario(e.adminA2.id, '20.00', []);
      await cerrar(c4.id, cookies.admin2, { efectivo: '20.00', visto: 0 });
      // Una abierta: no suma en lo declarado ni en las diferencias.
      await cajaDeUsuario(otraPersona.id, '100.00', [['99.00', 'YAPE']]);

      const delAdmin = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin)).totales;
      const deS1 = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.secretaria)).totales;
      const deLaAbierta = resumenDe(
        await ctx.http.get(rutaResumen(HOY), cookieDeUsuario(otraPersona, AHORA_PRUEBAS)),
      ).totales;

      expect(delAdmin).toMatchObject({
        declarado: '280.00',
        diferencia: '10.00',
        declaradoYape: '65.00',
        declaradoTransferencia: '110.00',
        diferenciaYape: '-5.00',
        diferenciaTransferencia: '-10.00',
        diferenciaTotal: '-5.00',
        cajasConDiferencia: 3,
        cajasCerradas: 4,
        cajasAbiertas: 1,
      });
      expect(deS1).toMatchObject({
        declarado: '110.00',
        diferencia: '10.00',
        declaradoYape: '20.00',
        declaradoTransferencia: '50.00',
        diferenciaYape: '-10.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '0.00',
        cajasConDiferencia: 1,
        cajasCerradas: 1,
        cajasAbiertas: 0,
      });
      expect(deLaAbierta).toMatchObject({
        declarado: '0.00',
        declaradoYape: '0.00',
        declaradoTransferencia: '0.00',
        diferenciaYape: '0.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '0.00',
        cajasConDiferencia: 0,
        cajasAbiertas: 1,
      });
    });
  });
});
