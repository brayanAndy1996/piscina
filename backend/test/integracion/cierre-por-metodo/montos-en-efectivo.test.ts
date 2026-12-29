// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  AYER,
  type AppCaja,
  camposConError,
  codigoDe,
  crearAppCaja,
  crearCajaDePrueba,
  cuerpoApertura,
  cuerpoEgreso,
  leerCajas,
  leerMovimientos,
  mensajeDelCampo,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import { cuerpoAjuste, rutaAjusteDeCaja } from '../../utilidades/caja-turnos';
import { leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  cuerpoDesdeCaja,
  cuerpoExterno,
  type Escenario019,
  prepararEscenario019,
  RUTA_PAGOS_ENTRENADORES,
} from '../../utilidades/pagos-entrenadores-api-2';

// Criterio 15 (crítico, D-43, P-1): de diez en diez céntimos. La apertura, el egreso menor, el ajuste de caja y el pago a entrenador `DESDE_CAJA` aceptan
// solo montos múltiplos de S/ 0.10: "12.3", "12.30" y "99999.90" valen; "12.35", "0.01" y "99999.99" responden 400 en `montoInicial` o `monto`, sin
// escribir, con «En efectivo no hay monedas de menos de S/ 0.10. Escribe, por ejemplo, 12.30.». El pago `EXTERNO` no cambia. Las interfaces, en
// `montos-interfaces.test.ts`; los esquemas, en `packages/contratos`.

const MENSAJE = 'En efectivo no hay monedas de menos de S/ 0.10. Escribe, por ejemplo, 12.30.';

const VALIDOS: readonly (readonly [string, string])[] = [
  ['12.3', '12.30'],
  ['12.30', '12.30'],
  ['99999.90', '99999.90'],
  ['0.1', '0.10'],
];
const CON_CENTIMOS = ['12.35', '0.01', '99999.99', '100.05'];

describe('criterio 15: montos en efectivo de diez en diez céntimos', () => {
  let ctx: AppCaja;
  let x: Escenario019;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    x = await prepararEscenario019(ctx);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const A = () => x.e.A.id;
  // Sin leer `cierres_caja`: ninguna de estas operaciones cierra una caja, y así el rojo no depende de la migración.
  const estado = async () => ({
    cajas: JSON.stringify(await leerCajas(A())),
    movimientos: JSON.stringify(await leerMovimientos(A())),
    pagos: JSON.stringify(await leerPagosEntrenadores(A())),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(A())),
  });

  /** 400 en `campo` con el mensaje del 0.10, sin escribir ni auditar. */
  async function rechaza(campo: string, ruta: string, cookie: string, cuerpo: Objeto) {
    const antes = await estado();

    const respuesta = await ctx.http.post(ruta, cookie, cuerpo);

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
    expect(camposConError(respuesta)).toContain(campo);
    expect(mensajeDelCampo(respuesta, campo)).toBe(MENSAJE);
    expect(await estado()).toEqual(antes);
  }

  describe('la apertura', () => {
    const abrir = (montoInicial: string) => cuerpoApertura({ montoInicial });

    it.each(CON_CENTIMOS)('criterio 15: "%s" responde 400 en montoInicial sin escribir', async (monto) => {
      await rechaza('montoInicial', '/api/cajas', x.cookies.secretaria, abrir(monto));
    });

    it.each([...VALIDOS, ['0', '0.00'] as const, ['0.00', '0.00'] as const])(
      'criterio 15 (control): "%s" abre la caja con "%s"',
      async (monto, guardado) => {
        const respuesta = await ctx.http.post('/api/cajas', x.cookies.secretaria, abrir(monto));

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect((await leerCajas(A()))[0]?.monto_inicial).toBe(guardado);
      },
    );
  });

  describe('el egreso menor', () => {
    const conCaja = () => crearCajaDePrueba(A(), x.e.secretariaA.id, { monto_inicial: '99999.90' });

    it.each(CON_CENTIMOS)('criterio 15: "%s" responde 400 en monto sin escribir', async (monto) => {
      const caja = await conCaja();

      await rechaza('monto', rutaCaja(caja.id, '/egresos'), x.cookies.secretaria, cuerpoEgreso({ monto }));
    });

    it('criterio 15: el 400 va antes que la caja: sobre una caja de otro día, "12.35" responde 400 en monto', async () => {
      const caja = await crearCajaDePrueba(A(), x.e.secretariaA.id, { fecha: AYER });

      await rechaza('monto', rutaCaja(caja.id, '/egresos'), x.cookies.secretaria, cuerpoEgreso({ monto: '12.35' }));
    });

    it.each(VALIDOS)('criterio 15 (control): "%s" se registra como "%s"', async (monto, guardado) => {
      const caja = await conCaja();

      const respuesta = await ctx.http.post(
        rutaCaja(caja.id, '/egresos'),
        x.cookies.secretaria,
        cuerpoEgreso({ monto }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMovimientos(A()))[0]?.monto).toBe(guardado);
    });
  });

  describe('el ajuste de caja', () => {
    async function conCajas() {
      // La que se corrige solo necesita estar CERRADA (el ajuste no lee su cierre).
      const corregida = await crearCajaDePrueba(A(), x.e.secretariaA.id, { fecha: AYER, estado: 'CERRADA' });
      const caja = await crearCajaDePrueba(A(), x.e.adminA.id, { monto_inicial: '99999.90' });
      return { corregida, caja };
    }

    it.each(CON_CENTIMOS.flatMap((monto) => [['INGRESO', monto] as const, ['EGRESO', monto] as const]))(
      'criterio 15: un ajuste %s de "%s" responde 400 en monto sin escribir',
      async (tipo, monto) => {
        const { corregida, caja } = await conCajas();

        await rechaza('monto', rutaAjusteDeCaja(caja.id), x.cookies.admin, cuerpoAjuste(corregida.id, { tipo, monto }));
      },
    );

    it.each(
      VALIDOS.flatMap(([monto, guardado]) => [
        ['INGRESO', monto, guardado],
        ['EGRESO', monto, guardado],
      ]),
    )('criterio 15 (control): un ajuste %s de "%s" se registra como "%s"', async (tipo, monto, guardado) => {
      const { corregida, caja } = await conCajas();

      const respuesta = await ctx.http.post(
        rutaAjusteDeCaja(caja.id),
        x.cookies.admin,
        cuerpoAjuste(corregida.id, { tipo, monto }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMovimientos(A()))[0]?.monto).toBe(guardado);
    });
  });

  describe('el pago a entrenador', () => {
    const conCaja = () => crearCajaDePrueba(A(), x.e.adminA.id, { monto_inicial: '99999.90' });

    it.each(CON_CENTIMOS)('criterio 15: DESDE_CAJA con "%s" responde 400 en monto sin escribir', async (monto) => {
      await conCaja();

      await rechaza('monto', RUTA_PAGOS_ENTRENADORES, x.cookies.admin, cuerpoDesdeCaja(x.e1.id, { monto }));
    });

    it('criterio 15: sin caja abierta, DESDE_CAJA con "12.35" responde 400 en monto (el esquema va antes que SIN_CAJA_ABIERTA)', async () => {
      await rechaza('monto', RUTA_PAGOS_ENTRENADORES, x.cookies.admin, cuerpoDesdeCaja(x.e1.id, { monto: '12.35' }));
    });

    it.each(VALIDOS)('criterio 15 (control): DESDE_CAJA con "%s" se paga como "%s"', async (monto, guardado) => {
      await conCaja();

      const respuesta = await ctx.http.post(
        RUTA_PAGOS_ENTRENADORES,
        x.cookies.admin,
        cuerpoDesdeCaja(x.e1.id, { monto }),
      );

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerMovimientos(A()))[0]?.monto).toBe(guardado);
    });

    it.each(['12.35', '0.01', '99999.99'])(
      'criterio 15 (control): un pago EXTERNO de "%s" sigue valiendo',
      async (monto) => {
        const respuesta = await ctx.http.post(
          RUTA_PAGOS_ENTRENADORES,
          x.cookies.admin,
          cuerpoExterno(x.e1.id, { monto }),
        );

        expect(respuesta.status, respuesta.texto).toBe(201);
        expect((await leerPagosEntrenadores(A()))[0]).toMatchObject({ origen: 'EXTERNO', monto });
      },
    );
  });
});
