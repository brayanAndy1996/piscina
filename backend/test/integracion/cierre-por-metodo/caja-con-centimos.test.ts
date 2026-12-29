// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AppCaja,
  AYER,
  cajaDe,
  camposConError,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearAppCaja,
  crearCajaDePrueba,
  crearEgresoDePrueba,
  crearEscenarioDeCaja,
  crearIngresoDePrueba,
  cuerpoCierre,
  type EscenarioCaja,
  exigirRutasDeCaja,
  instantaneaDeCaja,
  leerCierres,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import { exigirContratoDelCierre } from '../../utilidades/cierre-040-b';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 16 (crítico): una caja que ya tenía céntimos. Si el esperado no se puede formar (por ejemplo, 99.95 en una caja abierta antes de actualizar),
// el cierre funciona igual: contando 99.90 queda un faltante de 0.05 con su observación. No hay tolerancia: un céntimo es una diferencia.
// Las cajas con céntimos se siembran directamente: la API ya no las deja crear.

describe('criterio 16: una caja que ya tenía céntimos', () => {
  let ctx: AppCaja;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;

  beforeAll(async () => {
    ctx = await crearAppCaja();
  });
  beforeEach(async () => {
    exigirRutasDeCaja(ctx.app);
    exigirContratoDelCierre();
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const abierta = (montoInicial: string, sobre: Objeto = {}) =>
    crearCajaDePrueba(e.A.id, e.secretariaA.id, { monto_inicial: montoInicial, ...sobre });
  const cerrar = (id: string, cuerpo: unknown) => ctx.http.post(rutaCaja(id, '/cierre'), cookies.secretaria, cuerpo);

  /**
   * Sin observación, 400 en `observacion` sin escribir; con ella, 200 con la diferencia del efectivo y su resultado.
   */
  async function exigirDiferencia(
    cajaId: string,
    cuerpo: Objeto,
    esperado: string,
    diferencia: string,
    resultado: 'SOBRANTE' | 'FALTANTE',
  ) {
    const antes = await instantaneaDeCaja(e.A.id);
    const sinObservacion = await cerrar(cajaId, cuerpo);
    expect(sinObservacion.status, sinObservacion.texto).toBe(400);
    expect(codigoDe(sinObservacion)).toBe('SOLICITUD_INVALIDA');
    expect(camposConError(sinObservacion)).toContain('observacion');
    expect(await instantaneaDeCaja(e.A.id)).toBe(antes);

    const respuesta = await cerrar(cajaId, { ...cuerpo, observacion: 'La caja tenía céntimos' });

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(cajaDe(respuesta).cierres[0]).toMatchObject({
      esperado: { efectivo: esperado },
      diferencia,
      diferenciaTotal: diferencia,
      resultado,
    });
    expect((await leerCierres(e.A.id))[0]).toMatchObject({
      esperado_efectivo: esperado,
      diferencia,
      observacion: 'La caja tenía céntimos',
    });
  }

  it.each([
    ['99.95', '99.90', '-0.05', 'FALTANTE'],
    ['99.95', '100.00', '0.05', 'SOBRANTE'],
    ['99.91', '99.90', '-0.01', 'FALTANTE'],
    ['99.99', '100.00', '0.01', 'SOBRANTE'],
    ['0.05', '0.00', '-0.05', 'FALTANTE'],
  ] as const)(
    'criterio 16: con un esperado de %s y contando %s queda una diferencia de %s (%s) que pide observación',
    async (inicial, contado, diferencia, resultado) => {
      const caja = await abierta(inicial);

      await exigirDiferencia(caja.id, cuerpoCierre({ montoDeclarado: contado }), inicial, diferencia, resultado);
    },
  );

  it('criterio 16: también si los céntimos vienen de un egreso registrado antes (100.00 − 0.01 = 99.99): contando 99.90 faltan 0.09', async () => {
    const caja = await abierta('100.00');
    await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '0.01' });

    await exigirDiferencia(
      caja.id,
      cuerpoCierre({ montoDeclarado: '99.90', ultimoMovimientoVisto: 1 }),
      '99.99',
      '-0.09',
      'FALTANTE',
    );
  });

  it('criterio 16: una caja de otro día con céntimos se cierra igual (tardía)', async () => {
    const caja = await abierta('99.95', { fecha: AYER });

    await exigirDiferencia(caja.id, cuerpoCierre({ montoDeclarado: '99.90' }), '99.95', '-0.05', 'FALTANTE');

    expect((await leerCierres(e.A.id))[0]?.tardio).toBe(true);
  });

  it('criterio 16: el Yape y la transferencia con céntimos se declaran tal cual y cuadran: solo el efectivo marca la diferencia', async () => {
    const caja = await abierta('99.95');
    const alumno = await crearAlumnoDeCaja(e.A.id);
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { metodo: 'YAPE', monto: '10.05' });
    await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, {
      metodo: 'TRANSFERENCIA',
      monto: '0.01',
    });

    const respuesta = await cerrar(
      caja.id,
      cuerpoCierre({
        montoDeclarado: '99.90',
        declaradoYape: '10.05',
        declaradoTransferencia: '0.01',
        ultimoMovimientoVisto: 2,
        observacion: 'La caja tenía céntimos',
      }),
    );

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(cajaDe(respuesta).cierres[0]).toMatchObject({
      diferencia: '-0.05',
      diferenciaYape: '0.00',
      diferenciaTransferencia: '0.00',
      diferenciaTotal: '-0.05',
      resultado: 'FALTANTE',
    });
  });

  it('criterio 16: el 400 de la observación no escribe auditoría', async () => {
    const caja = await abierta('99.95');
    const antes = await leerAuditoriaDeAcademia(e.A.id);

    const respuesta = await cerrar(caja.id, cuerpoCierre({ montoDeclarado: '99.90' }));

    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(await leerAuditoriaDeAcademia(e.A.id)).toEqual(antes);
  });
});
