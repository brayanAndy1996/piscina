// spec: 040-cierre-caja (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCION_CAJA_CERRADA,
  type AppCaja,
  type CajaDePrueba,
  CLAVES_DESGLOSE,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type Desglose,
  type EscenarioCaja,
  exigirRutasDeCaja,
  instantaneaDeCaja,
  retenerCaja,
  rutaCaja,
} from '../../utilidades/caja';
import { desglose, leerCierresConDesglose, ultimoCierreDe } from '../../utilidades/cierre-040-c';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { conRetencion } from '../../utilidades/inscripciones';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 11 (crítico, regla de idempotencia): «los mismos datos» son las once cantidades, los dos declarados («88» y «88.00» son iguales) y
// el nombre recortado. Con la misma clave y los mismos datos, 200 sin otro cierre ni auditoría, también a la vez; con otra cantidad (aunque
// sume igual), otro declarado u otro nombre, 409 CLAVE_YA_USADA sin cambiar lo guardado. La observación y `ultimoMovimientoVisto` no se comparan.

/** Los cambios de cantidades que suman lo mismo que el billete de 100 del conteo original. */
const MISMA_SUMA: readonly [string, Partial<Desglose>][] = [
  ['dos billetes de 50 en vez de uno de 100', { billete50: 2 }],
  ['cinco billetes de 20 en vez de uno de 100', { billete20: 5 }],
  ['un billete de 50 y cinco de 10', { billete50: 1, billete10: 5 }],
  ['veinte monedas de 5', { moneda5: 20 }],
];

describe('doble clic y clave repetida del cierre (criterio 11)', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;
  let caja: CajaDePrueba;
  let clave: string;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
    caja = await crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: '100.00' });
    const alumno = await crearAlumnoDeCaja(e.A.id);
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { monto: '88.00', metodo: 'YAPE' });
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, {
      monto: '120.00',
      metodo: 'TRANSFERENCIA',
    });
    clave = randomUUID();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  /** El cuerpo original: S/ 100 en un billete (cuadra), Yape 88 y transferencia 120. */
  const original = (sobre: Record<string, unknown> = {}): Record<string, unknown> =>
    cuerpoCierre({
      claveIdempotencia: clave,
      desglose: desglose({ billete100: 1 }),
      declaradoYape: '88',
      declaradoTransferencia: '120.00',
      recibidoPor: 'Rosa Alvarez',
      ultimoMovimientoVisto: 2,
      ...sobre,
    });
  const cerrar = (cuerpo: unknown) => ctx.http.post(rutaCaja(caja.id, '/cierre'), cookies.secretaria, cuerpo);
  const auditorias = () => leerAuditoriaDeAcademia(e.A.id, ACCION_CAJA_CERRADA);

  /** Cierra con el cuerpo original y devuelve lo que quedó guardado. */
  async function cerrarPrimero(): Promise<string> {
    const primera = await cerrar(original());
    expect(primera.status, primera.texto).toBe(200);
    return instantaneaDeCaja(e.A.id);
  }

  async function comprobarUnSoloCierre(antes: string): Promise<void> {
    expect(await instantaneaDeCaja(e.A.id), 'no cambia lo guardado').toBe(antes);
    expect(await leerCierresConDesglose(e.A.id)).toHaveLength(1);
    expect(await auditorias(), 'una sola auditoría').toHaveLength(1);
  }

  describe('los mismos datos responden 200 sin otro cierre', () => {
    it.each([
      ['exactamente el mismo cuerpo', {}],
      ['«88.00» y «120» en vez de «88» y «120.00»', { declaradoYape: '88.00', declaradoTransferencia: '120' }],
      ['el nombre con espacios alrededor', { recibidoPor: '  Rosa Alvarez  ' }],
      ['otra observación', { observacion: 'Una observación que no estaba' }],
      ['otro último movimiento visto', { ultimoMovimientoVisto: 7 }],
    ] as const)('criterio 11: con la misma clave y %s responde 200 con la caja', async (_nombre, sobre) => {
      const antes = await cerrarPrimero();

      const respuesta = await cerrar(original(sobre));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(ultimoCierreDe(respuesta)).toMatchObject({ numero: 1, recibidoPor: 'Rosa Alvarez' });
      await comprobarUnSoloCierre(antes);
    });
  });

  async function esperarClaveYaUsada(sobre: Record<string, unknown>): Promise<void> {
    const antes = await cerrarPrimero();

    const respuesta = await cerrar(original(sobre));

    expect(respuesta.status, respuesta.texto).toBe(409);
    expect(codigoDe(respuesta)).toBe('CLAVE_YA_USADA');
    await comprobarUnSoloCierre(antes);
  }

  describe('datos distintos con la misma clave: 409 CLAVE_YA_USADA', () => {
    it('criterio 11: el desglose tiene las once cantidades', () => {
      expect(CLAVES_DESGLOSE).toHaveLength(11);
    });

    it.each([...CLAVES_DESGLOSE])('criterio 11: una más en %s', async (denominacion) => {
      const conUnaMas = desglose({ billete100: 1 });
      conUnaMas[denominacion] += 1;
      await esperarClaveYaUsada({ desglose: conUnaMas });
    });

    it.each(MISMA_SUMA)('criterio 11: aunque sume igual, %s', async (_nombre, cantidades) => {
      await esperarClaveYaUsada({ desglose: desglose(cantidades) });
    });

    it.each([
      ['otro Yape declarado', { declaradoYape: '88.10' }],
      ['otra transferencia declarada', { declaradoTransferencia: '119.99' }],
      ['el Yape y la transferencia intercambiados', { declaradoYape: '120', declaradoTransferencia: '88' }],
      ['otro nombre', { recibidoPor: 'Pedro Ibarra' }],
      ['el mismo nombre en mayúsculas', { recibidoPor: 'ROSA ALVAREZ' }],
    ] as const)('criterio 11: %s', async (_nombre, sobre) => {
      await esperarClaveYaUsada(sobre);
    });
  });

  describe('dos envíos a la vez', () => {
    const aLaVez = (primero: Record<string, unknown>, segundo: Record<string, unknown>) =>
      conRetencion({
        academiaId: e.A.id,
        retener: retenerCaja(e.A.id, caja.id),
        enviar: [() => cerrar(primero), () => cerrar(segundo)],
        liberar: 'ROLLBACK',
        enOrden: true,
      });

    it('criterio 11: el mismo envío dos veces a la vez: los dos responden 200, un solo cierre y una sola auditoría', async () => {
      const { resultados, todasEsperaron } = await aLaVez(original(), original({ declaradoYape: '88.00' }));

      expect(todasEsperaron, 'las dos peticiones no quedaron esperando').toBe(true);
      expect(
        resultados.map((r) => r.status),
        resultados.map((r) => r.texto).join(' | '),
      ).toEqual([200, 200]);
      expect(await leerCierresConDesglose(e.A.id)).toHaveLength(1);
      expect(await auditorias()).toHaveLength(1);
    });

    it('criterio 11: la misma clave con otro nombre a la vez: uno responde 200 y el otro 409 CLAVE_YA_USADA', async () => {
      const { resultados, todasEsperaron } = await aLaVez(original(), original({ recibidoPor: 'Pedro Ibarra' }));

      expect(todasEsperaron, 'las dos peticiones no quedaron esperando').toBe(true);
      expect(
        resultados.map((r) => [r.status, codigoDe(r)]),
        resultados.map((r) => r.texto).join(' | '),
      ).toEqual([
        [200, undefined],
        [409, 'CLAVE_YA_USADA'],
      ]);
      expect(await leerCierresConDesglose(e.A.id)).toMatchObject([{ recibido_por: 'Rosa Alvarez' }]);
      expect(await auditorias()).toHaveLength(1);
    });
  });
});
