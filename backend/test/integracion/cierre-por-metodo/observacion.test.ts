// spec: 040-cierre-caja (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type AppCaja,
  type CajaDePrueba,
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
  mensajeDelCampo,
  type Objeto,
  rutaCaja,
} from '../../utilidades/caja';
import { exigirContratoDelCierre } from '../../utilidades/cierre-040-b';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 9 (crítico, D-43, sección 4.3): si cualquiera de las tres diferencias no es cero y no hay observación, 400 en `observacion` con el mensaje de
// hoy («Explica la diferencia (sobrante o faltante)»), sin escribir: con diferencia solo en Yape, solo en transferencia y en un `MIXTO` con total 0.00.
// Con observación, 200 y se guardan las diferencias. Si las tres son cero, la observación es opcional.
// La caja: S/ 100.00 iniciales, ingresos de 42.00 (efectivo), 88.00 (Yape) y 120.00 (transferencia) y un egreso de 15.50: esperado 126.50, 88.00 y 120.00.

const MENSAJE = 'Explica la diferencia (sobrante o faltante)';

interface Caso {
  nombre: string;
  contado: string;
  yape: string;
  transferencia: string;
  diferencias: [string, string, string, string];
  resultado: string;
}

const CON_DIFERENCIA: readonly Caso[] = [
  {
    nombre: 'solo en Yape, faltante',
    contado: '126.50',
    yape: '87.99',
    transferencia: '120',
    diferencias: ['0.00', '-0.01', '0.00', '-0.01'],
    resultado: 'FALTANTE',
  },
  {
    nombre: 'solo en Yape, sobrante',
    contado: '126.50',
    yape: '98',
    transferencia: '120',
    diferencias: ['0.00', '10.00', '0.00', '10.00'],
    resultado: 'SOBRANTE',
  },
  {
    nombre: 'solo en transferencia, faltante',
    contado: '126.50',
    yape: '88',
    transferencia: '0',
    diferencias: ['0.00', '0.00', '-120.00', '-120.00'],
    resultado: 'FALTANTE',
  },
  {
    nombre: 'solo en transferencia, sobrante',
    contado: '126.50',
    yape: '88',
    transferencia: '120.01',
    diferencias: ['0.00', '0.00', '0.01', '0.01'],
    resultado: 'SOBRANTE',
  },
  {
    nombre: 'solo en efectivo, faltante',
    contado: '126.40',
    yape: '88',
    transferencia: '120',
    diferencias: ['-0.10', '0.00', '0.00', '-0.10'],
    resultado: 'FALTANTE',
  },
  {
    nombre: 'de -80.00 en efectivo y +80.00 en Yape (MIXTO con total 0.00)',
    contado: '46.50',
    yape: '168',
    transferencia: '120',
    diferencias: ['-80.00', '80.00', '0.00', '0.00'],
    resultado: 'MIXTO',
  },
  {
    nombre: 'de +10.00 en Yape y -10.00 en transferencia (MIXTO con total 0.00)',
    contado: '126.50',
    yape: '98',
    transferencia: '110',
    diferencias: ['0.00', '10.00', '-10.00', '0.00'],
    resultado: 'MIXTO',
  },
  {
    nombre: 'de efectivo que sobra y Yape que falta (MIXTO con total distinto de cero)',
    contado: '226.50',
    yape: '58',
    transferencia: '120',
    diferencias: ['100.00', '-30.00', '0.00', '70.00'],
    resultado: 'MIXTO',
  },
];

describe('criterio 9: la observación cuando algo no cuadra', () => {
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
    const alumno = await crearAlumnoDeCaja(e.A.id);
    for (const [metodo, monto] of [
      ['EFECTIVO', '42.00'],
      ['YAPE', '88.00'],
      ['TRANSFERENCIA', '120.00'],
    ] as const) {
      await crearIngresoDePrueba(e.A.id, caja.id, e.secretariaA.id, alumno.id, { metodo, monto });
    }
    await crearEgresoDePrueba(e.A.id, caja.id, e.secretariaA.id, { monto: '15.50' });
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const cerrar = (cuerpo: unknown) => ctx.http.post(rutaCaja(caja.id, '/cierre'), cookies.secretaria, cuerpo);
  const cuerpoDe = (caso: Pick<Caso, 'contado' | 'yape' | 'transferencia'>, sobre: Objeto = {}) =>
    cuerpoCierre({
      montoDeclarado: caso.contado,
      declaradoYape: caso.yape,
      declaradoTransferencia: caso.transferencia,
      ultimoMovimientoVisto: 4,
      ...sobre,
    });
  const estado = async () => ({
    filas: await instantaneaDeCaja(e.A.id),
    auditoria: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
  });

  it.each(CON_DIFERENCIA)(
    'criterio 9: con diferencia $nombre y sin observación responde 400 en observacion con su mensaje, sin escribir ni auditar',
    async (caso) => {
      const antes = await estado();

      for (const sobre of [{}, { observacion: null }, { observacion: '' }, { observacion: '   ' }]) {
        const respuesta = await cerrar(cuerpoDe(caso, sobre));

        expect(respuesta.status, respuesta.texto).toBe(400);
        expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
        expect(camposConError(respuesta)).toContain('observacion');
        if (!('observacion' in sobre) || sobre.observacion === null) {
          expect(mensajeDelCampo(respuesta, 'observacion')).toBe(MENSAJE);
        }
      }
      expect(await estado()).toEqual(antes);
    },
  );

  it.each(CON_DIFERENCIA)(
    'criterio 9: con diferencia $nombre y con observación responde 200 y guarda las tres diferencias ($resultado)',
    async (caso) => {
      const [efectivo, yape, transferencia, total] = caso.diferencias;

      const respuesta = await cerrar(cuerpoDe(caso, { observacion: 'Se revisó con quien recibió' }));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta).cierres[0]).toMatchObject({
        diferencia: efectivo,
        diferenciaYape: yape,
        diferenciaTransferencia: transferencia,
        diferenciaTotal: total,
        resultado: caso.resultado,
        observacion: 'Se revisó con quien recibió',
      });
      expect((await leerCierres(e.A.id))[0]).toMatchObject({
        diferencia: efectivo,
        diferencia_yape: yape,
        diferencia_transferencia: transferencia,
        observacion: 'Se revisó con quien recibió',
      });
    },
  );

  it('criterio 9: el 400 de la observación no gasta la clave: el mismo envío con observación responde 200', async () => {
    const cuerpo = cuerpoDe(CON_DIFERENCIA[0] as Caso);
    expect((await cerrar(cuerpo)).status).toBe(400);

    const respuesta = await cerrar({ ...cuerpo, observacion: 'Faltó un céntimo en Yape' });

    expect(respuesta.status, respuesta.texto).toBe(200);
  });

  it.each([
    ['ausente', {}, null],
    ['nula', { observacion: null }, null],
    ['escrita', { observacion: 'Cierre sin novedades' }, 'Cierre sin novedades'],
  ] as [string, Objeto, string | null][])(
    'criterio 9: si las tres diferencias son cero la observación es opcional (%s)',
    async (_nombre, sobre, guardada) => {
      const respuesta = await cerrar(cuerpoDe({ contado: '126.50', yape: '88', transferencia: '120' }, sobre));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(cajaDe(respuesta).cierres[0]).toMatchObject({ resultado: 'CUADRA', observacion: guardada });
    },
  );
});
