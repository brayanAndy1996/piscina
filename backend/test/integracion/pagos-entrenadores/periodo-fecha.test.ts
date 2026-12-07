// spec: 019-pagos-entrenadores (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { camposConError } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { leerPagosEntrenadores } from '../../utilidades/pagos-entrenadores';
import {
  ACCION_PAGO_REGISTRADO,
  type AppPagos,
  cookiesDePagos,
  crearAppPagosEntrenadores,
  crearEscenarioDePagosEntrenadores,
  cuerpoPagoExterno,
  type EscenarioPagosEntrenadores,
  estadoYCodigo,
  exigirRutasDePagosEntrenadores,
  instantaneaDeLasDos,
  pagoDe,
  registrarPago,
} from '../../utilidades/pagos-entrenadores-api';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 10 (crítico, RNF-12; «Fechas y horas de negocio» de docs/arquitectura.md): el periodo y la fecha de pago se deciden en el servicio con «ahora»
// (después de la clave y del entrenador), en la zona America/Lima. Con `RELOJ` fijo y el proceso en TZ=Asia/Tokyo y en TZ=UTC:
//   a) `fechaPago` no es futura (DR-5): a las 2026-12-01T04:59:59.999Z (23:59:59.999 del 30/11 en Lima), '2026-12-01' responde 400 en `fechaPago` y
//      '2026-11-30' responde 201; a las 2026-12-01T05:00:00Z, '2026-12-01' responde 201.
//   b) `periodo` hasta M+1 (DR-4): a las 2026-12-01T04:59:59.999Z (M es 2026-11), '2027-01' responde 400 en `periodo` y '2026-12' responde 201; a las
//      2026-12-01T05:00:00Z, '2027-01' responde 201. Lo mismo en el cambio de año: a las 2027-01-01T04:59:59.999Z, '2027-02' responde 400, y a las
//      2027-01-01T05:00:00Z, 201.
//   c) `periodo` anterior a 2000-01 y `fechaPago` anterior a 2000-01-01 responden 400 en su campo.
// Lecturas estrictas elegidas: (1) el pago es externo (el desde caja toma la fecha de la caja y su rechazo por la fecha de la caja está en
// `caja-rechazos.test.ts`); (2) la sesión se firma para el mismo instante que el reloj (su vencimiento se lee del reloj); (3) las combinaciones de la
// tabla que no son el valor del borde llevan valores válidos en el otro campo (el periodo del mes de ayer y la fecha del día anterior a hoy).

const ZONA_ORIGINAL = process.env['TZ'];

interface Caso {
  nombre: string;
  instante: string;
  periodo: string;
  fechaPago: string;
  /** `201` o el campo con el 400. */
  esperado: 201 | { campo: 'periodo' | 'fechaPago' };
}

const CASOS: Caso[] = [
  // a) la fecha de pago frente a hoy en Lima
  {
    nombre: 'a) a las 23:59:59.999 del 30/11 en Lima, la fecha del 1/12 es futura',
    instante: '2026-12-01T04:59:59.999Z',
    periodo: '2026-11',
    fechaPago: '2026-12-01',
    esperado: { campo: 'fechaPago' },
  },
  {
    nombre: 'a) a las 23:59:59.999 del 30/11 en Lima, la fecha del 30/11 es hoy',
    instante: '2026-12-01T04:59:59.999Z',
    periodo: '2026-11',
    fechaPago: '2026-11-30',
    esperado: 201,
  },
  {
    nombre: 'a) a las 00:00 del 1/12 en Lima, la fecha del 1/12 ya es hoy',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '2026-11',
    fechaPago: '2026-12-01',
    esperado: 201,
  },
  {
    nombre: 'a) a las 00:00 del 1/12 en Lima, la fecha del 2/12 es futura',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '2026-12',
    fechaPago: '2026-12-02',
    esperado: { campo: 'fechaPago' },
  },
  {
    nombre:
      'a) a las 19:30 del 30/11 en Lima (en UTC ya es el 1/12), la fecha del 1/12 es futura y la del 30/11 es hoy',
    instante: '2026-12-01T00:30:00.000Z',
    periodo: '2026-11',
    fechaPago: '2026-12-01',
    esperado: { campo: 'fechaPago' },
  },
  {
    nombre: 'a) a las 19:30 del 30/11 en Lima (en UTC ya es el 1/12), la fecha del 30/11 se acepta',
    instante: '2026-12-01T00:30:00.000Z',
    periodo: '2026-11',
    fechaPago: '2026-11-30',
    esperado: 201,
  },
  {
    nombre: 'a) cambio de año: a las 23:59:59.999 del 31/12 en Lima, la fecha del 1/1 es futura',
    instante: '2027-01-01T04:59:59.999Z',
    periodo: '2026-12',
    fechaPago: '2027-01-01',
    esperado: { campo: 'fechaPago' },
  },
  {
    nombre: 'a) cambio de año: a las 23:59:59.999 del 31/12 en Lima, la fecha del 31/12 se acepta',
    instante: '2027-01-01T04:59:59.999Z',
    periodo: '2026-12',
    fechaPago: '2026-12-31',
    esperado: 201,
  },
  {
    nombre: 'a) cambio de año: a las 00:00 del 1/1 en Lima, la fecha del 1/1 se acepta',
    instante: '2027-01-01T05:00:00.000Z',
    periodo: '2026-12',
    fechaPago: '2027-01-01',
    esperado: 201,
  },
  // b) el periodo hasta M+1
  {
    nombre: 'b) a las 23:59:59.999 del 30/11 en Lima (M es 2026-11), el periodo 2027-01 es M+2',
    instante: '2026-12-01T04:59:59.999Z',
    periodo: '2027-01',
    fechaPago: '2026-11-30',
    esperado: { campo: 'periodo' },
  },
  {
    nombre: 'b) a las 23:59:59.999 del 30/11 en Lima (M es 2026-11), el periodo 2026-12 es M+1 y se acepta',
    instante: '2026-12-01T04:59:59.999Z',
    periodo: '2026-12',
    fechaPago: '2026-11-30',
    esperado: 201,
  },
  {
    nombre: 'b) a las 00:00 del 1/12 en Lima (M es 2026-12), el periodo 2027-01 es M+1 y se acepta',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '2027-01',
    fechaPago: '2026-12-01',
    esperado: 201,
  },
  {
    nombre: 'b) a las 00:00 del 1/12 en Lima (M es 2026-12), el periodo 2027-02 es M+2',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '2027-02',
    fechaPago: '2026-12-01',
    esperado: { campo: 'periodo' },
  },
  {
    nombre: 'b) a las 19:30 del 30/11 en Lima (en UTC ya es el 1/12), el periodo 2027-01 es M+2',
    instante: '2026-12-01T00:30:00.000Z',
    periodo: '2027-01',
    fechaPago: '2026-11-30',
    esperado: { campo: 'periodo' },
  },
  {
    nombre: 'b) cambio de año: a las 23:59:59.999 del 31/12 en Lima (M es 2026-12), el periodo 2027-02 es M+2',
    instante: '2027-01-01T04:59:59.999Z',
    periodo: '2027-02',
    fechaPago: '2026-12-31',
    esperado: { campo: 'periodo' },
  },
  {
    nombre:
      'b) cambio de año: a las 23:59:59.999 del 31/12 en Lima (M es 2026-12), el periodo 2027-01 es M+1 y se acepta',
    instante: '2027-01-01T04:59:59.999Z',
    periodo: '2027-01',
    fechaPago: '2026-12-31',
    esperado: 201,
  },
  {
    nombre: 'b) cambio de año: a las 00:00 del 1/1 en Lima (M es 2027-01), el periodo 2027-02 es M+1 y se acepta',
    instante: '2027-01-01T05:00:00.000Z',
    periodo: '2027-02',
    fechaPago: '2027-01-01',
    esperado: 201,
  },
  // c) los límites inferiores
  {
    nombre: 'c) un periodo anterior a 2000-01 (1999-12)',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '1999-12',
    fechaPago: '2026-12-01',
    esperado: { campo: 'periodo' },
  },
  {
    nombre: 'c) el periodo 2000-01 se acepta',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '2000-01',
    fechaPago: '2026-12-01',
    esperado: 201,
  },
  {
    nombre: 'c) una fechaPago anterior a 2000-01-01 (1999-12-31)',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '2026-11',
    fechaPago: '1999-12-31',
    esperado: { campo: 'fechaPago' },
  },
  {
    nombre: 'c) la fechaPago 2000-01-01 se acepta',
    instante: '2026-12-01T05:00:00.000Z',
    periodo: '2026-11',
    fechaPago: '2000-01-01',
    esperado: 201,
  },
];

describe.each(['UTC', 'Asia/Tokyo'])(
  'criterio 10: el periodo y la fecha del pago frente a hoy en Lima, con el proceso en TZ=%s',
  (zona) => {
    let ctx: AppPagos;
    let e: EscenarioPagosEntrenadores;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppPagosEntrenadores();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      exigirRutasDePagosEntrenadores(ctx.app);
      ctx.reloj.fijar(AHORA_PRUEBAS);
      e = await crearEscenarioDePagosEntrenadores();
    });
    afterAll(async () => {
      await ctx?.http.cerrar();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    it('el proceso corre en la zona de la prueba', () => {
      expect(process.env['TZ']).toBe(zona);
    });

    it.each(CASOS)('criterio 10 $nombre ($instante)', async ({ instante, periodo, fechaPago, esperado }) => {
      const ahora = new Date(instante);
      ctx.reloj.fijar(ahora);
      const cookie = cookiesDePagos(e, ahora).admin;
      const antes = await instantaneaDeLasDos(e);

      const respuesta = await registrarPago(ctx, cookie, cuerpoPagoExterno(e.e1.id, { periodo, fechaPago }));

      if (esperado === 201) {
        expect(respuesta.status, respuesta.texto).toBe(201);
        const pago = pagoDe(respuesta);
        expect(pago.periodo).toBe(periodo);
        expect(pago.fechaPago).toBe(fechaPago);
        expect(Date.parse(pago.registradoEn)).toBe(ahora.getTime());
        const filas = await leerPagosEntrenadores(e.A.id);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({
          periodo: `${periodo}-01`,
          fecha_pago: fechaPago,
          registrado_en: ahora.toISOString(),
        });
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_PAGO_REGISTRADO)).toHaveLength(1);
        return;
      }
      expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(camposConError(respuesta)).toContain(esperado.campo);
      expect(await instantaneaDeLasDos(e), 'un 400 no escribe ni audita').toEqual(antes);
    });

    describe('el orden: el entrenador se decide antes que las fechas', () => {
      it('criterio 10: con un entrenador que no existe y una fecha futura responde 409 ENTRENADOR_NO_VALIDO, no el 400 de la fecha', async () => {
        const respuesta = await registrarPago(
          ctx,
          cookiesDePagos(e).admin,
          cuerpoPagoExterno('00000000-0000-4000-8000-000000000010', { fechaPago: '2026-12-25', periodo: '2027-06' }),
        );

        expect(estadoYCodigo(respuesta), respuesta.texto).toEqual([409, 'ENTRENADOR_NO_VALIDO']);
      });
    });
  },
);
