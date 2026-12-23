// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AppCaja,
  type CajaDePrueba,
  cajaDe,
  camposConError,
  cerrarCajaDePrueba,
  CLAVES_DESGLOSE,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  DESGLOSE_CERO,
  desgloseDe,
  type EscenarioCaja,
  exigirRutasDeCaja,
  instantaneaDeCaja,
  leerCierres,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import { exigirContratoDelCierre } from '../../utilidades/cierre-040-b';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 7 (crítico, D-43): la entrada del cierre. Responde 400 `SOLICITUD_INVALIDA` en su campo, sin escribir ni auditar, y antes de mirar la caja:
//   a) `desglose` ausente, nulo, sin una de las once claves o con otra (`moneda005`, `billete500`); una cantidad negativa, decimal, como texto, nula o
//      mayor que 9 999. `-0` cuenta como 0;
//   b) `declaradoYape` o `declaradoTransferencia` ausente, vacío, como número JSON, negativo, con coma, con tres decimales, con espacios o mayor que
//      `9999999.99`. `"0"` y `"88.5"` valen;
//   c) cualquier campo de más: `montoDeclarado`, `diferencia`, `resultado`, `esperado`, `academiaId` o `cerradoPor`. Enviar el total del efectivo nunca
//      lo cambia: es un 400.
// Y la entrada válida del criterio 6, que se guarda tal cual.

const DECLARADOS = ['declaradoYape', 'declaradoTransferencia'] as const;

describe('criterio 7: la entrada del cierre', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let caja: CajaDePrueba;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    exigirContratoDelCierre();
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cerrar = (cuerpo: unknown, id = caja.id) => ctx.http.post(rutaCaja(id, '/cierre'), cookies.secretaria, cuerpo);
  const estado = async () => ({
    filas: await instantaneaDeCaja(e.A.id),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
  });

  /** 400 `SOLICITUD_INVALIDA` (en `campo`, si se da), sin escribir ni auditar. */
  async function rechaza(cuerpo: unknown, campo?: string) {
    const antes = await estado();

    const respuesta = await cerrar(cuerpo);

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
    if (campo !== undefined) {
      const campos = camposConError(respuesta);
      expect(
        campos.some((c) => c === campo || c.startsWith(`${campo}.`)),
        `campos: ${JSON.stringify(campos)}`,
      ).toBe(true);
    }
    expect(await estado()).toEqual(antes);
  }

  /** El cuerpo válido sin un campo. */
  const sin = (campo: string): Objeto => {
    const cuerpo = cuerpoCierre();
    delete cuerpo[campo];
    return cuerpo;
  };
  const conDesglose = (sobre: Record<string, unknown>) =>
    cuerpoCierre({ desglose: { ...desgloseDe('100.00'), ...sobre } });

  describe('a) el desglose', () => {
    it.each([
      ['ausente', () => sin('desglose')],
      ['nulo', () => cuerpoCierre({ desglose: null })],
      ['vacío', () => cuerpoCierre({ desglose: {} })],
      ['una lista', () => cuerpoCierre({ desglose: CLAVES_DESGLOSE.map(() => 0) })],
      ['un texto', () => cuerpoCierre({ desglose: '100.00' })],
      ['con moneda005', () => conDesglose({ moneda005: 0 })],
      ['con billete500', () => conDesglose({ billete500: 1 })],
    ] as [string, () => Objeto][])(
      'criterio 7 a: un desglose %s responde 400 en desglose sin escribir',
      async (_nombre, cuerpo) => {
        await rechaza(cuerpo(), 'desglose');
      },
    );

    it.each(CLAVES_DESGLOSE)(
      'criterio 7 a: un desglose sin la clave %s responde 400 en desglose sin escribir',
      async (clave) => {
        const desglose: Record<string, number> = { ...desgloseDe('100.00') };
        delete desglose[clave];

        await rechaza(cuerpoCierre({ desglose }), 'desglose');
      },
    );

    it.each([
      ['negativa', -1],
      ['decimal', 1.5],
      ['como texto', '1'],
      ['nula', null],
      ['mayor que 9 999', 10_000],
      ['booleana', true],
    ])(
      'criterio 7 a: una cantidad %s, en la primera y en la última denominación, responde 400 en desglose',
      async (_nombre, cantidad) => {
        await rechaza(conDesglose({ moneda010: cantidad }), 'desglose');
        await rechaza(conDesglose({ billete200: cantidad }), 'desglose');
      },
    );

    it('criterio 7 a: -0 cuenta como 0: se cierra y se guarda 0', async () => {
      const cuerpo = JSON.stringify(cuerpoCierre()).replace('"moneda1":0', '"moneda1":-0');
      expect(cuerpo).toContain('"moneda1":-0');
      const { port } = ctx.app.getHttpServer().address() as { port: number };

      const respuesta = await fetch(`http://127.0.0.1:${port}${rutaCaja(caja.id, '/cierre')}`, {
        method: 'POST',
        headers: { cookie: cookies.secretaria, 'content-type': 'application/json' },
        body: cuerpo,
      });

      expect(respuesta.status, await respuesta.text()).toBe(200);
      expect((await leerCierres(e.A.id))[0]).toMatchObject({ moneda_1: 0, monto_declarado: '100.00' });
    });

    it('criterio 7 a: 9 999 monedas de 0.10 valen (límite): suman 999.90', async () => {
      const respuesta = await cerrar(
        cuerpoCierre({
          desglose: { ...DESGLOSE_CERO, moneda010: 9_999 },
          observacion: 'Se juntó el sencillo',
        }),
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta).cierres[0]?.montoDeclarado).toBe('999.90');
    });
  });

  describe.each(DECLARADOS)('b) %s', (campo) => {
    it('criterio 7 b: ausente responde 400 en su campo sin escribir', async () => {
      await rechaza(sin(campo), campo);
    });

    it.each([
      ['nulo', null],
      ['vacío', ''],
      ['como número JSON', 88],
      ['como número cero', 0],
      ['negativo', '-1'],
      ['menos cero', '-0'],
      ['con coma', '88,50'],
      ['con tres decimales', '88.505'],
      ['con un espacio al inicio', ' 88'],
      ['con un espacio al final', '88 '],
      ['solo espacios', '  '],
      ['de 10 millones', '10000000'],
      ['de 10 millones con decimales', '10000000.00'],
      ['en notación científica', '1e2'],
    ])('criterio 7 b: %s responde 400 en su campo sin escribir', async (_nombre, valor) => {
      await rechaza(cuerpoCierre({ [campo]: valor }), campo);
    });

    it.each([
      ['0', '0.00'],
      ['0.00', '0.00'],
      ['88.5', '88.50'],
      ['0.01', '0.01'],
      ['9999999.99', '9999999.99'],
    ])('criterio 7 b: "%s" se acepta y queda como "%s"', async (valor, guardado) => {
      const respuesta = await cerrar(cuerpoCierre({ [campo]: valor, observacion: 'Se revisó en la aplicación' }));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta).cierres[0]?.[campo]).toBe(guardado);
    });
  });

  describe('c) ningún campo de más', () => {
    it.each([
      ['montoDeclarado', '100.00'],
      ['diferencia', '0.00'],
      ['resultado', 'CUADRA'],
      ['esperado', { efectivo: '100.00' }],
      ['academiaId', randomUUID()],
      ['cerradoPor', randomUUID()],
      ['efectivoContado', '100.00'],
      ['total', '100.00'],
    ])('criterio 7 c: con el campo %s responde 400 sin escribir', async (campo, valor) => {
      // `cuerpoCierre` convierte `montoDeclarado` en desglose: aquí el campo se agrega al cuerpo ya armado.
      await rechaza({ ...cuerpoCierre(), [campo]: valor });
    });

    it('criterio 7 c: enviar el total del efectivo nunca lo cambia: con un desglose de 100.00 y "montoDeclarado" 500.00 es un 400', async () => {
      await rechaza({ ...cuerpoCierre(), montoDeclarado: '500.00', observacion: 'Total escrito a mano' });
    });

    it('criterio 7 c: la forma de antes (solo "montoDeclarado", sin desglose ni declarados) es un 400', async () => {
      await rechaza({ claveIdempotencia: randomUUID(), montoDeclarado: '100.00', ultimoMovimientoVisto: 0 });
    });
  });

  describe('antes de mirar la caja', () => {
    it.each([
      ['a) sin desglose', () => sin('desglose')],
      ['b) con Yape negativo', () => cuerpoCierre({ declaradoYape: '-1' })],
      ['c) con un campo de más', () => ({ ...cuerpoCierre(), montoDeclarado: '100.00' })],
    ] as [string, () => Objeto][])(
      'criterio 7 %s: el 400 gana sobre el 404 (caja inexistente o ajena) y sobre CAJA_CERRADA',
      async (_nombre, cuerpo) => {
        const ajena = await crearCajaDePrueba(e.A.id, e.secretariaA2.id);
        await cerrarCajaDePrueba(e.A.id, caja.id, e.secretariaA.id);

        for (const id of [randomUUID(), ajena.id, caja.id]) {
          const respuesta = await cerrar(cuerpo(), id);

          expect(respuesta.status, respuesta.texto).toBe(400);
          expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
        }
      },
    );
  });

  describe('la entrada válida', () => {
    it('criterio 6 y 7: con el desglose de 126.50, Yape "88" y transferencia "120.00" responde 200, con las diferencias en "0.00", CUADRA y el nombre, y la base guarda lo mismo', async () => {
      const alumno = await crearAlumnoDeCaja(e.A.id);
      for (const [metodo, monto] of [
        ['EFECTIVO', '42.00'],
        ['YAPE', '88.00'],
        ['TRANSFERENCIA', '120.00'],
      ] as const) {
        await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { metodo, monto });
      }
      await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '15.50' });
      const desglose = desgloseDe('126.50');

      const respuesta = await cerrar(
        cuerpoCierre({
          desglose,
          declaradoYape: '88',
          declaradoTransferencia: '120.00',
          recibidoPor: 'Rosa Alvarez',
          ultimoMovimientoVisto: 4,
        }),
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta).estado).toBe('CERRADA');
      expect(cajaDe(respuesta).cierres[0]).toMatchObject({
        desglose,
        montoDeclarado: '126.50',
        declaradoYape: '88.00',
        declaradoTransferencia: '120.00',
        diferencia: '0.00',
        diferenciaYape: '0.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '0.00',
        resultado: 'CUADRA',
        recibidoPor: 'Rosa Alvarez',
        movimientosHasta: 4,
        tardio: false,
      });
      expect((await leerCierres(e.A.id))[0]).toMatchObject({
        billete_100: 1,
        billete_20: 1,
        moneda_5: 1,
        moneda_1: 1,
        moneda_050: 1,
        moneda_010: 0,
        monto_declarado: '126.50',
        declarado_yape: '88.00',
        declarado_transferencia: '120.00',
        diferencia: '0.00',
        diferencia_yape: '0.00',
        diferencia_transferencia: '0.00',
        recibido_por: 'Rosa Alvarez',
      });
    });
  });
});
