// spec: 030-caja-por-turnos (pruebas protegidas)
// Actualizada por la 040 (spec 040-cierre-caja, criterios 15 y 18): las claves del cierre y de los totales suman Yape, transferencia, la diferencia total, quién recibió y las cajas que no cuadran; los declarados 13.25 y 0.23 pasan a montos que se pueden contar (13.30 y 0.20) sin tocar los esperados con céntimos.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AYER,
  camposConError,
  codigoDe,
  cookiesDeCaja,
  crearAlumnoDeCaja,
  crearEscenarioDeCaja,
  enLima,
  type EscenarioCaja,
  HOY,
  instantaneaDeCaja,
  cerrarCajaDePrueba,
} from '../../utilidades/caja';
import { type AppHistorial, crearAppHistorial, reabrirCajaDePrueba } from '../../utilidades/caja-historial';
import {
  type CajaDelDiaApi,
  exigirRutaDeResumenDelDia,
  idsDeResumen,
  personaDe,
  resumenDe,
  rutaResumen,
  sembrarCajaDelDia,
  TOTALES_VACIOS,
} from '../../utilidades/caja-resumen-del-dia';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { AHORA_PRUEBAS } from '../../utilidades/usuarios';

// Criterio 34 (crítico el alcance y el aislamiento; el resto del contrato y del cálculo se prueba aquí también, y el 36 es su prueba obligatoria): `GET /api/cajas/resumen-del-dia?fecha=AAAA-MM-DD`
// responde 200 con `{ fecha, cajas, totales }`:
//   - `fecha`: la pedida, o hoy en Lima si no viene; una fecha que no es real o posterior a hoy responde 400 en `fecha`; los demás parámetros (también `academiaId`) se ignoran;
//   - `cajas`: las cajas con esa `fecha` (la de su apertura en Lima), dentro del alcance del criterio 30, ordenadas por `abiertaEn`, cada una con `id`, `estado`, `deOtroDia`, `abiertaPor`, `abiertaEn`,
//     `montoInicial`, `ingresos` (efectivo, Yape, transferencia), `egresos` (efectivo), `esperado` (por método) y `cierre` (el vigente: número, declarado, diferencia, resultado, `tardio`, quién y cuándo) o `null`;
//   - `totales`: la suma de `montoInicial`, `ingresos`, `egresos` y `esperado` de esas cajas; `declarado` y `diferencia` sumados solo de las cerradas; y `cajasAbiertas` y `cajasCerradas`.
// Una caja abierta el 30/11 y cerrada (tardía) el 1/12 cuenta en el 30/11. Los montos viajan como texto con dos decimales y se suman con `Decimal` (nunca con coma flotante).
// Los nombres del cierre son los de `ultimoCierre` de la lista del historial (PQ4 de 006): `numero`, `montoDeclarado`, `diferencia`, `resultado`, `tardio`, `cerradoPor` y `cerradoEn`.

const CLAVES_DE_RESUMEN = ['cajas', 'fecha', 'totales'];
const CLAVES_DE_CAJA = [
  'abiertaEn',
  'abiertaPor',
  'cierre',
  'deOtroDia',
  'egresos',
  'esperado',
  'estado',
  'id',
  'ingresos',
  'montoInicial',
];
const CLAVES_DE_CIERRE = [
  'cerradoEn',
  'cerradoPor',
  'declaradoTransferencia',
  'declaradoYape',
  'diferencia',
  'diferenciaTotal',
  'diferenciaTransferencia',
  'diferenciaYape',
  'montoDeclarado',
  'numero',
  'recibidoPor',
  'resultado',
  'tardio',
];
const CLAVES_DE_TOTALES = [
  'cajasAbiertas',
  'cajasCerradas',
  'cajasConDiferencia',
  'declarado',
  'declaradoTransferencia',
  'declaradoYape',
  'diferencia',
  'diferenciaTotal',
  'diferenciaTransferencia',
  'diferenciaYape',
  'egresos',
  'esperado',
  'ingresos',
  'montoInicial',
];

/** Todos los textos de monto de un valor (recursivo): las hojas que son números en vez de texto se devuelven aparte para que la prueba falle con ellas. */
function hojas(valor: unknown, camino = ''): { camino: string; valor: unknown }[] {
  if (valor !== null && typeof valor === 'object') {
    return Object.entries(valor).flatMap(([clave, hijo]) => hojas(hijo, camino === '' ? clave : `${camino}.${clave}`));
  }
  return [{ camino, valor }];
}

const PATRON_MONTO = /^-?\d+\.\d{2}$/;
const NO_SON_MONTOS =
  /(^|\.)(id|estado|fecha|abiertaEn|cerradoEn|resultado|nombres|apellidos|numero|deOtroDia|tardio|cierre|cajasAbiertas|cajasCerradas|cajasConDiferencia|recibidoPor)$/;

describe('el resumen del día: forma, fecha de Lima y totales (criterios 34 y 36)', () => {
  let ctx: AppHistorial;
  let e: EscenarioCaja;
  let cookies: ReturnType<typeof cookiesDeCaja>;

  beforeAll(async () => {
    ctx = await crearAppHistorial();
  });
  beforeEach(async () => {
    exigirRutaDeResumenDelDia(ctx.app);
    ctx.reloj.fijar(AHORA_PRUEBAS);
    e = await crearEscenarioDeCaja();
    cookies = cookiesDeCaja(e);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  async function estado() {
    return {
      cajasA: await instantaneaDeCaja(e.A.id),
      cajasB: await instantaneaDeCaja(e.B.id),
      auditoriaA: JSON.stringify(await leerAuditoriaDeAcademia(e.A.id)),
    };
  }

  describe('la forma de la respuesta (criterio 34)', () => {
    it('criterio 34: la respuesta trae exactamente { fecha, cajas, totales }, y cada caja y cada cierre sus campos, con los montos como texto con dos decimales', async () => {
      const alumno = await crearAlumnoDeCaja(e.A.id);
      const cerrada = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
        abiertaA: '07:00',
        montoInicial: '100.00',
        alumnoId: alumno.id,
        ingresos: [
          { monto: '42.00' },
          { monto: '88.00', metodo: 'YAPE' },
          { monto: '120.00', metodo: 'TRANSFERENCIA' },
        ],
        egresos: ['15.50'],
        cierre: { por: e.adminA.id, montoDeclarado: '124.50', cerradoEn: enLima(HOY, '07:45') },
      });
      const abierta = await sembrarCajaDelDia(e.A.id, e.adminA.id, { abiertaA: '08:30', montoInicial: '20.00' });

      const respuesta = await ctx.http.get(rutaResumen(HOY), cookies.admin);

      const resumen = resumenDe(respuesta);
      expect(Object.keys(resumen).sort()).toEqual(CLAVES_DE_RESUMEN);
      expect(Object.keys(resumen.totales).sort()).toEqual(CLAVES_DE_TOTALES);
      expect(resumen.cajas.map((caja) => Object.keys(caja).sort())).toEqual([CLAVES_DE_CAJA, CLAVES_DE_CAJA]);
      expect(resumen.cajas[0]).toEqual({
        id: cerrada.id,
        estado: 'CERRADA',
        deOtroDia: false,
        abiertaPor: personaDe(e.secretariaA),
        abiertaEn: enLima(HOY, '07:00').toISOString(),
        montoInicial: '100.00',
        ingresos: { efectivo: '42.00', yape: '88.00', transferencia: '120.00' },
        egresos: { efectivo: '15.50' },
        esperado: { efectivo: '126.50', yape: '88.00', transferencia: '120.00' },
        cierre: {
          numero: 1,
          montoDeclarado: '124.50',
          diferencia: '-2.00',
          declaradoYape: '88.00',
          declaradoTransferencia: '120.00',
          diferenciaYape: '0.00',
          diferenciaTransferencia: '0.00',
          diferenciaTotal: '-2.00',
          recibidoPor: 'Nilda Quiñones',
          resultado: 'FALTANTE',
          tardio: false,
          cerradoPor: personaDe(e.adminA),
          cerradoEn: enLima(HOY, '07:45').toISOString(),
        },
      });
      expect(Object.keys(resumen.cajas[0]?.cierre ?? {}).sort()).toEqual(CLAVES_DE_CIERRE);
      expect(resumen.cajas[1]).toEqual({
        id: abierta.id,
        estado: 'ABIERTA',
        deOtroDia: false,
        abiertaPor: personaDe(e.adminA),
        abiertaEn: enLima(HOY, '08:30').toISOString(),
        montoInicial: '20.00',
        ingresos: { efectivo: '0.00', yape: '0.00', transferencia: '0.00' },
        egresos: { efectivo: '0.00' },
        esperado: { efectivo: '20.00', yape: '0.00', transferencia: '0.00' },
        cierre: null,
      });
      // Cada monto es un texto con exactamente dos decimales (nunca un número), y no hay DNI ni datos de otros usuarios.
      for (const { camino, valor } of hojas(resumen).filter((hoja) => !NO_SON_MONTOS.test(hoja.camino))) {
        expect(typeof valor, camino).toBe('string');
        expect(valor as string, camino).toMatch(PATRON_MONTO);
      }
      expect(respuesta.texto).not.toContain(e.adminA.dni);
      expect(respuesta.texto).not.toContain(e.secretariaA.dni);
    });

    it('criterio 34: el resultado del cierre es CUADRA, SOBRANTE o FALTANTE y la diferencia lleva el signo del faltante (y nunca "-0.00")', async () => {
      const s1 = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
        abiertaA: '07:00',
        montoInicial: '10.00',
        cierre: { por: e.secretariaA.id, montoDeclarado: '10.00' },
      });
      const s2 = await sembrarCajaDelDia(e.A.id, e.secretariaA2.id, {
        abiertaA: '07:10',
        montoInicial: '10.00',
        cierre: { por: e.secretariaA2.id, montoDeclarado: '13.30' },
      });
      const admin = await sembrarCajaDelDia(e.A.id, e.adminA.id, {
        abiertaA: '07:20',
        montoInicial: '10.00',
        cierre: { por: e.adminA.id, montoDeclarado: '9.90' },
      });

      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      const cierres = new Map(resumen.cajas.map((caja) => [caja.id, caja.cierre]));
      expect(cierres.get(s1.id)).toMatchObject({ resultado: 'CUADRA', diferencia: '0.00', montoDeclarado: '10.00' });
      expect(cierres.get(s2.id)).toMatchObject({ resultado: 'SOBRANTE', diferencia: '3.30', montoDeclarado: '13.30' });
      expect(cierres.get(admin.id)).toMatchObject({
        resultado: 'FALTANTE',
        diferencia: '-0.10',
        montoDeclarado: '9.90',
      });
      expect(resumen.totales).toMatchObject({ declarado: '33.20', diferencia: '3.20', cajasCerradas: 3 });
    });

    it('criterio 34: una caja de otro día todavía abierta (pendiente de cierre) sale con deOtroDia en true y sin cierre', async () => {
      const pendiente = await sembrarCajaDelDia(e.A.id, e.adminA.id, {
        fecha: AYER,
        abiertaA: '08:00',
        montoInicial: '40.00',
      });

      const resumen = resumenDe(await ctx.http.get(rutaResumen(AYER), cookies.admin));

      expect(resumen.cajas).toHaveLength(1);
      expect(resumen.cajas[0]).toMatchObject({ id: pendiente.id, estado: 'ABIERTA', deOtroDia: true, cierre: null });
    });

    it('criterio 34: el cierre es el vigente: si la caja tuvo un cierre reabierto antes de la 030 (el 1) y se volvió a cerrar (el 2), sale el 2 y el declarado de los totales es solo el suyo', async () => {
      const caja = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
        abiertaA: '07:00',
        montoInicial: '100.00',
        cierre: { por: e.secretariaA.id, montoDeclarado: '100.00', cerradoEn: enLima(HOY, '07:30') },
      });
      await reabrirCajaDePrueba(e.A.id, caja.id, 1, e.adminA.id, enLima(HOY, '08:00'), 'Faltó contar un sobre');
      await cerrarCajaDePrueba(e.A.id, caja.id, e.adminA.id, {
        montoDeclarado: '105.00',
        cerradoEn: enLima(HOY, '08:30'),
      });

      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      expect(resumen.cajas).toHaveLength(1);
      expect(resumen.cajas[0]?.cierre).toEqual({
        numero: 2,
        montoDeclarado: '105.00',
        diferencia: '5.00',
        declaradoYape: '0.00',
        declaradoTransferencia: '0.00',
        diferenciaYape: '0.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '5.00',
        recibidoPor: 'Nilda Quiñones',
        resultado: 'SOBRANTE',
        tardio: false,
        cerradoPor: personaDe(e.adminA),
        cerradoEn: enLima(HOY, '08:30').toISOString(),
      });
      expect(resumen.totales).toMatchObject({
        declarado: '105.00',
        diferencia: '5.00',
        cajasAbiertas: 0,
        cajasCerradas: 1,
      });
    });

    it('criterio 34: un día sin cajas responde { fecha, cajas: [], totales } con todo en cero (la suma de nada)', async () => {
      await sembrarCajaDelDia(e.A.id, e.adminA.id, { abiertaA: '07:00', montoInicial: '5.00' });

      const respuesta = await ctx.http.get(rutaResumen('2026-10-01'), cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({ fecha: '2026-10-01', cajas: [], totales: TOTALES_VACIOS });
    });

    it('criterio 34: dos cajas del mismo usuario el mismo día son dos filas, en el orden de apertura', async () => {
      const primera = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
        abiertaA: '07:00',
        montoInicial: '10.00',
        cierre: { por: e.secretariaA.id },
      });
      const segunda = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, { abiertaA: '08:00', montoInicial: '20.00' });

      for (const cookie of [cookies.admin, cookies.secretaria]) {
        const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookie));

        expect(resumen.cajas.map((caja) => caja.id)).toEqual([primera.id, segunda.id]);
        expect(resumen.totales).toMatchObject({ montoInicial: '30.00', cajasAbiertas: 1, cajasCerradas: 1 });
      }
    });
  });

  describe('la fecha: la pedida o hoy en Lima (criterio 34)', () => {
    async function sembrarCajaDeHoy() {
      return sembrarCajaDelDia(e.A.id, e.adminA.id, { abiertaA: '09:00', montoInicial: '10.00' });
    }
    const pedir = (direccion: string, ahora: Date) => ctx.http.get(direccion, cookiesDeCaja(e, ahora).admin);

    it('criterio 34: sin fecha responde la de hoy en Lima: a las 22:30 de Lima del 11/11 (03:30 UTC del 12/11) es el 2026-11-11, y pedir el 12/11 es una fecha futura (400)', async () => {
      const caja = await sembrarCajaDeHoy();
      const ahora = new Date('2026-11-12T03:30:00.000Z');
      ctx.reloj.fijar(ahora);

      const sinFecha = await pedir(rutaResumen(), ahora);
      const delDoce = await pedir(rutaResumen('2026-11-12'), ahora);
      const delOnce = await pedir(rutaResumen('2026-11-11'), ahora);

      expect(resumenDe(sinFecha).fecha).toBe('2026-11-11');
      expect(idsDeResumen(sinFecha)).toEqual([caja.id]);
      expect(delDoce.status, delDoce.texto).toBe(400);
      expect(camposConError(delDoce)).toEqual(['fecha']);
      expect(idsDeResumen(delOnce)).toEqual([caja.id]);
    });

    it('criterio 34: el cambio de día es a las 00:00 de Lima (05:00 UTC): a las 23:59:59.999 de Lima el 12/11 es futuro; a las 00:00 ya es hoy y la caja del 11/11 es de otro día', async () => {
      const caja = await sembrarCajaDeHoy();
      const antes = new Date('2026-11-12T04:59:59.999Z');
      const despues = new Date('2026-11-12T05:00:00.000Z');

      ctx.reloj.fijar(antes);
      const futuro = await pedir(rutaResumen('2026-11-12'), antes);
      const aunDelOnce = await pedir(rutaResumen(), antes);
      ctx.reloj.fijar(despues);
      const hoyDoce = await pedir(rutaResumen(), despues);
      const doceExplicito = await pedir(rutaResumen('2026-11-12'), despues);
      const delOnce = await pedir(rutaResumen('2026-11-11'), despues);
      const delTrece = await pedir(rutaResumen('2026-11-13'), despues);

      expect(futuro.status, futuro.texto).toBe(400);
      expect(resumenDe(aunDelOnce).fecha).toBe('2026-11-11');
      expect(resumenDe(hoyDoce)).toEqual({ fecha: '2026-11-12', cajas: [], totales: TOTALES_VACIOS });
      expect(resumenDe(doceExplicito).fecha).toBe('2026-11-12');
      expect(resumenDe(delOnce).cajas.map((c: CajaDelDiaApi) => [c.id, c.estado, c.deOtroDia])).toEqual([
        [caja.id, 'ABIERTA', true],
      ]);
      expect(delTrece.status, delTrece.texto).toBe(400);
    });

    it.each(['2026-11-11', '2026-11-10', '2026-10-31', '2024-02-29', '2000-02-29', '2020-01-01'])(
      'criterio 34: la fecha %s (hoy o pasada) es válida: responde 200 con esa fecha',
      async (fecha) => {
        const respuesta = await ctx.http.get(rutaResumen(fecha), cookies.admin);

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(resumenDe(respuesta).fecha).toBe(fecha);
      },
    );

    it.each([
      ['un día que no existe', '2026-02-30'],
      ['un 29 de febrero que no existe', '2025-02-29'],
      ['un mes 13', '2026-13-01'],
      ['un mes 0', '2026-00-10'],
      ['un día 0', '2026-11-00'],
      ['un texto cualquiera', 'basura'],
      ['una hora pegada', '2026-11-11T00:00'],
      ['una marca de tiempo completa', '2026-11-11T10:00:00Z'],
      ['el formato de Perú', '11/11/2026'],
      ['sin guiones', '20261111'],
      ['sin ceros', '2026-1-1'],
      ['con espacios', ' 2026-11-11'],
      ['mañana', '2026-11-12'],
      ['dentro de un año', '2027-11-11'],
      ['el año 2099', '2099-12-31'],
      ['el año 9999', '9999-12-31'],
    ])(
      'criterio 34: %s (%s) responde 400 SOLICITUD_INVALIDA con el error en fecha, sin datos y sin escribir ni auditar',
      async (_nombre, fecha) => {
        const antes = await estado();

        for (const cookie of [cookies.admin, cookies.secretaria]) {
          const respuesta = await ctx.http.get(rutaResumen(fecha), cookie);

          expect(respuesta.status, `${fecha}: ${respuesta.texto}`).toBe(400);
          expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
          expect(camposConError(respuesta)).toEqual(['fecha']);
          expect(respuesta.texto).not.toMatch(/"cajas":|"totales":/);
          expect(respuesta.cacheControl).toBe('no-store');
        }
        expect(await estado()).toEqual(antes);
      },
    );
  });

  describe('la caja cuenta en el día de su apertura en Lima (criterio 34)', () => {
    it('criterio 34: una caja abierta el 30/11 y cerrada (tardía) el 1/12 cuenta en el 30/11 y no en el 1/12, también si se abrió a las 20:00 o a las 23:30 de Lima (ya es el 1/12 en UTC)', async () => {
      const ahora = new Date('2026-12-02T15:00:00.000Z');
      const tardiaS1 = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
        fecha: '2026-11-30',
        abiertaA: '20:00',
        montoInicial: '100.00',
        cierre: { por: e.secretariaA.id, cerradoEn: enLima('2026-12-01', '08:00'), tardio: true },
      });
      const tardiaS2 = await sembrarCajaDelDia(e.A.id, e.secretariaA2.id, {
        fecha: '2026-11-30',
        abiertaA: '23:30',
        montoInicial: '50.00',
        cierre: { por: e.adminA.id, cerradoEn: enLima('2026-12-01', '06:00'), tardio: true },
      });
      const delPrimero = await sembrarCajaDelDia(e.A.id, e.adminA.id, {
        fecha: '2026-12-01',
        abiertaA: '09:00',
        montoInicial: '10.00',
      });
      ctx.reloj.fijar(ahora);
      const delAdmin = cookiesDeCaja(e, ahora).admin;
      const delaSecretaria = cookiesDeCaja(e, ahora).secretaria;

      const treinta = resumenDe(await ctx.http.get(rutaResumen('2026-11-30'), delAdmin));
      const primero = resumenDe(await ctx.http.get(rutaResumen('2026-12-01'), delAdmin));
      const treintaDeS1 = resumenDe(await ctx.http.get(rutaResumen('2026-11-30'), delaSecretaria));
      const primeroDeS1 = resumenDe(await ctx.http.get(rutaResumen('2026-12-01'), delaSecretaria));

      expect(treinta.fecha).toBe('2026-11-30');
      expect(treinta.cajas.map((caja) => caja.id)).toEqual([tardiaS1.id, tardiaS2.id]);
      expect(treinta.cajas.map((caja) => caja.cierre?.tardio)).toEqual([true, true]);
      expect(treinta.cajas[0]?.cierre?.cerradoEn).toBe(enLima('2026-12-01', '08:00').toISOString());
      expect(treinta.cajas.map((caja) => caja.abiertaEn)).toEqual([
        enLima('2026-11-30', '20:00').toISOString(),
        enLima('2026-11-30', '23:30').toISOString(),
      ]);
      expect(treinta.totales).toMatchObject({ montoInicial: '150.00', cajasAbiertas: 0, cajasCerradas: 2 });
      expect(primero.cajas.map((caja) => caja.id)).toEqual([delPrimero.id]);
      expect(primero.totales).toMatchObject({ montoInicial: '10.00', cajasAbiertas: 1, cajasCerradas: 0 });
      expect(treintaDeS1.cajas.map((caja) => caja.id)).toEqual([tardiaS1.id]);
      expect(primeroDeS1).toEqual({ fecha: '2026-12-01', cajas: [], totales: TOTALES_VACIOS });
    });
  });

  describe('los totales con Decimal (criterios 34 y 36)', () => {
    it('criterio 36: con una caja abierta y dos cerradas (las dos con faltante: una por los céntimos que no se pueden contar), los totales son la suma exacta de las tres y el declarado y la diferencia, solo de las dos cerradas', async () => {
      const alumno = await crearAlumnoDeCaja(e.A.id);
      // Montos que en coma flotante dan 0.30000000000000004 y compañía: 0.10 + 0.20, 0.10 + 0.07, 33.33 + 33.33 + 33.34.
      const abierta = await sembrarCajaDelDia(e.A.id, e.adminA.id, {
        abiertaA: '08:00',
        montoInicial: '0.10',
        alumnoId: alumno.id,
        ingresos: [{ monto: '0.20' }, { monto: '0.10', metodo: 'YAPE' }, { monto: '0.70', metodo: 'TRANSFERENCIA' }],
        egresos: ['0.05'],
      });
      const cuadra = await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
        abiertaA: '08:10',
        montoInicial: '0.20',
        alumnoId: alumno.id,
        ingresos: [{ monto: '0.10' }, { monto: '0.20', metodo: 'YAPE' }],
        egresos: ['0.07'],
        // El esperado es 0.23 (con céntimos) y con monedas solo se cuentan 0.20: faltan 0.03.
        cierre: { por: e.secretariaA.id, montoDeclarado: '0.20' },
      });
      const faltante = await sembrarCajaDelDia(e.A.id, e.secretariaA2.id, {
        abiertaA: '08:20',
        montoInicial: '1234.56',
        alumnoId: alumno.id,
        ingresos: [{ monto: '33.33' }, { monto: '33.33' }, { monto: '33.34' }, { monto: '0.10', metodo: 'YAPE' }],
        egresos: ['0.30'],
        cierre: { por: e.secretariaA2.id, montoDeclarado: '1334.00' },
      });

      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      expect(resumen.cajas.map((caja) => caja.id)).toEqual([abierta.id, cuadra.id, faltante.id]);
      expect(resumen.cajas.map((caja) => caja.esperado)).toEqual([
        { efectivo: '0.25', yape: '0.10', transferencia: '0.70' },
        { efectivo: '0.23', yape: '0.20', transferencia: '0.00' },
        { efectivo: '1334.26', yape: '0.10', transferencia: '0.00' },
      ]);
      expect(resumen.totales).toEqual({
        montoInicial: '1234.86',
        ingresos: { efectivo: '100.30', yape: '0.40', transferencia: '0.70' },
        egresos: { efectivo: '0.42' },
        esperado: { efectivo: '1334.74', yape: '0.40', transferencia: '0.70' },
        declarado: '1334.20',
        diferencia: '-0.29',
        declaradoYape: '0.30',
        declaradoTransferencia: '0.00',
        diferenciaYape: '0.00',
        diferenciaTransferencia: '0.00',
        diferenciaTotal: '-0.29',
        cajasConDiferencia: 2,
        cajasAbiertas: 1,
        cajasCerradas: 2,
      });
      // Los totales son números de texto, no `number`.
      for (const { camino, valor } of hojas(resumen.totales).filter((hoja) => !NO_SON_MONTOS.test(hoja.camino))) {
        expect(typeof valor, camino).toBe('string');
      }
    });

    it('criterio 36: los montos grandes se suman sin perder céntimos ni pasar a notación científica (tres cajas con S/ 99 999.99 iniciales y S/ 99 999.99 cobrados)', async () => {
      const alumno = await crearAlumnoDeCaja(e.A.id);
      const duenos = [e.adminA.id, e.secretariaA.id, e.secretariaA2.id];
      for (const [i, dueno] of duenos.entries()) {
        await sembrarCajaDelDia(e.A.id, dueno, {
          abiertaA: `08:${String(i * 10).padStart(2, '0')}`,
          montoInicial: '99999.99',
          alumnoId: alumno.id,
          ingresos: [{ monto: '99999.99' }, { monto: '99999.99', metodo: 'YAPE' }],
        });
      }

      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      expect(resumen.totales).toMatchObject({
        montoInicial: '299999.97',
        ingresos: { efectivo: '299999.97', yape: '299999.97', transferencia: '0.00' },
        esperado: { efectivo: '599999.94', yape: '299999.97', transferencia: '0.00' },
        cajasAbiertas: 3,
        cajasCerradas: 0,
      });
    });

    it('criterio 36: un sobrante de 0.10 y un faltante de 0.10 dan una diferencia total de "0.00" (nunca "-0.00" ni "0")', async () => {
      await sembrarCajaDelDia(e.A.id, e.secretariaA.id, {
        abiertaA: '07:00',
        montoInicial: '10.00',
        cierre: { por: e.secretariaA.id, montoDeclarado: '10.10' },
      });
      await sembrarCajaDelDia(e.A.id, e.secretariaA2.id, {
        abiertaA: '07:10',
        montoInicial: '10.00',
        cierre: { por: e.secretariaA2.id, montoDeclarado: '9.90' },
      });

      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      expect(resumen.totales.diferencia).toBe('0.00');
      expect(resumen.totales.declarado).toBe('20.00');
    });

    it('criterio 34: con una sola caja abierta, el declarado y la diferencia de los totales son "0.00" (solo se suman las cerradas)', async () => {
      await sembrarCajaDelDia(e.A.id, e.adminA.id, { abiertaA: '07:00', montoInicial: '75.00' });

      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      expect(resumen.totales).toMatchObject({
        declarado: '0.00',
        diferencia: '0.00',
        cajasAbiertas: 1,
        cajasCerradas: 0,
      });
    });

    it('criterio 34: el esperado de una caja con cobros por los tres métodos y un egreso es el de siempre (inicial + ingresos en efectivo - egresos) y el de Yape y transferencia son sus ingresos', async () => {
      const alumno = await crearAlumnoDeCaja(e.A.id);
      await sembrarCajaDelDia(e.A.id, e.adminA.id, {
        abiertaA: '07:00',
        montoInicial: '100.00',
        alumnoId: alumno.id,
        ingresos: [{ monto: '20.00' }, { monto: '30.00', metodo: 'YAPE' }, { monto: '40.00', metodo: 'TRANSFERENCIA' }],
        egresos: ['5.50'],
      });

      const resumen = resumenDe(await ctx.http.get(rutaResumen(HOY), cookies.admin));

      expect(resumen.cajas[0]).toMatchObject({
        ingresos: { efectivo: '20.00', yape: '30.00', transferencia: '40.00' },
        egresos: { efectivo: '5.50' },
        esperado: { efectivo: '114.50', yape: '30.00', transferencia: '40.00' },
      });
    });
  });
});
