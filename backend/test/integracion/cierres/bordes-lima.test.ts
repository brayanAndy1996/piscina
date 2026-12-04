// spec: 017-dias-cierre-recuperacion (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  anularCierreApi,
  cierreDe,
  codigoDe,
  cuerpoCierre,
  cuerpoCierreTodoElDia,
  detallesDe,
  type Escenario017,
  leerCierres,
  prepararEscenarioDe017,
  registrarCierreApi,
  sembrarCierre,
} from '../../utilidades/escenario-cierres';
import { sesionesEn } from '../../utilidades/escenario-clases-particulares';

// Criterio 8 (crítico, RNF-12, DR-3): con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo` (y en UTC): la franja de las 10:00 del 7/12/2026 se acepta a `2026-12-07T14:59:59.999Z` y responde `PASADO` a `15:00:00.000Z`; la de 19:00 a 20:00 del 7/12 se acepta a `2026-12-07T23:59:59.999Z` y responde `PASADO` a `2026-12-08T00:00:00.000Z`; todo el día
// del 8/12 se acepta a `2026-12-08T04:59:59.999Z` (aún 7/12 en Lima) y responde `PASADO` a `05:00:00.000Z`. Lo mismo vale para anular (criterio 9, DR-4): el cierre de las 10:00 se anula hasta `14:59:59.999Z` y a las `15:00:00.000Z` responde `CIERRE_YA_EMPEZO`; y el tope de 366 días cambia de día a la medianoche de Lima, no a la del proceso.
// Lecturas estrictas elegidas: (1) «se acepta» es 201 y «PASADO» es 409 `CIERRE_NO_PERMITIDO` con `detalles.motivo` `PASADO`; (2) cada caso corre con la base vacía (un cierre por caso) para que ni la clave ni la superposición intervengan; (3) la sesión del administrador se firma para el mismo instante del reloj (la sesión del personal dura 12 horas); (4) el tope: hoy en Lima es el 11/11/2026 mientras el reloj marque
// hasta `2026-11-12T04:59:59.999Z`, así que el 12/11/2027 (hoy + 366) se acepta y el 13/11/2027 no; desde `2026-11-12T05:00:00.000Z` hoy es el 12/11 y el 13/11/2027 sí se acepta.

const ZONA_ORIGINAL = process.env['TZ'];

const CASOS_DE_REGISTRO = [
  {
    nombre: 'la franja de las 10:00 del 7/12/2026',
    cuerpo: () => cuerpoCierre({ fecha: '2026-12-07', horaInicio: '10:00', horaFin: '11:00' }),
    antes: '2026-12-07T14:59:59.999Z',
    enElInicio: '2026-12-07T15:00:00.000Z',
  },
  {
    nombre: 'la franja de 19:00 a 20:00 del 7/12/2026 (ya es el 8/12 en UTC y en Tokio)',
    cuerpo: () => cuerpoCierre({ fecha: '2026-12-07', horaInicio: '19:00', horaFin: '20:00' }),
    antes: '2026-12-07T23:59:59.999Z',
    enElInicio: '2026-12-08T00:00:00.000Z',
  },
  {
    nombre: 'todo el día del 8/12/2026 (a las 23:59 del 7/12 de Lima)',
    cuerpo: () => cuerpoCierreTodoElDia('2026-12-08'),
    antes: '2026-12-08T04:59:59.999Z',
    enElInicio: '2026-12-08T05:00:00.000Z',
  },
] as const;

describe.each(['UTC', 'Asia/Tokyo'])(
  'los bordes de Lima de los cierres con el proceso en TZ=%s (criterios 8 y 9)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario017;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe017(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const cuando = (instante: string) => sesionesEn(ctx, esc, new Date(instante)).admin;
    const motivoDe = (respuesta: Parameters<typeof detallesDe>[0]) => detallesDe(respuesta)['motivo'];

    it('el proceso corre en la zona de la prueba, y en Tokyo el 8/12 ya empezó cuando en Lima todavía es 7/12', () => {
      const instante = new Date('2026-12-07T23:59:59.999Z');

      expect(process.env['TZ']).toBe(zona);
      expect(instante.getDate()).toBe(zona === 'UTC' ? 7 : 8);
    });

    describe.each(CASOS_DE_REGISTRO)('registrar $nombre', ({ cuerpo, antes, enElInicio }) => {
      it('se acepta un milisegundo antes de su inicio en Lima', async () => {
        const respuesta = await registrarCierreApi(ctx, cuando(antes), cuerpo());

        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
        expect(await leerCierres(esc.e.A.id)).toHaveLength(1);
      });

      it('responde PASADO a la hora exacta de su inicio, y no escribe', async () => {
        const respuesta = await registrarCierreApi(ctx, cuando(enElInicio), cuerpo());

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'CIERRE_NO_PERMITIDO',
        ]);
        expect(motivoDe(respuesta)).toBe('PASADO');
        expect(await leerCierres(esc.e.A.id)).toEqual([]);
      });
    });

    describe.each([
      {
        nombre: 'la franja de las 10:00 del 7/12/2026',
        siembra: { fecha: '2026-12-07', horaInicio: '10:00', horaFin: '11:00' },
        antes: '2026-12-07T14:59:59.999Z',
        enElInicio: '2026-12-07T15:00:00.000Z',
      },
      {
        nombre: 'todo el día del 8/12/2026',
        siembra: { fecha: '2026-12-08', todoElDia: true },
        antes: '2026-12-08T04:59:59.999Z',
        enElInicio: '2026-12-08T05:00:00.000Z',
      },
    ])('anular $nombre', ({ siembra, antes, enElInicio }) => {
      it('se anula un milisegundo antes de su inicio en Lima', async () => {
        const cierre = await sembrarCierre(esc, siembra);

        const respuesta = await anularCierreApi(ctx, cuando(antes), cierre.id);

        expect(cierreDe(respuesta, 200).estado).toBe('ANULADO');
      });

      it('responde CIERRE_YA_EMPEZO a la hora exacta de su inicio, y el cierre sigue vigente', async () => {
        const cierre = await sembrarCierre(esc, siembra);

        const respuesta = await anularCierreApi(ctx, cuando(enElInicio), cierre.id);

        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
          409,
          'CIERRE_YA_EMPEZO',
        ]);
        expect((await leerCierres(esc.e.A.id))[0]?.estado).toBe('VIGENTE');
      });
    });

    describe('el tope de 366 días cambia de día a la medianoche de Lima', () => {
      it('hasta 2026-11-12T04:59:59.999Z (aún 11/11 en Lima): el 12/11/2027 se acepta y el 13/11/2027 responde DEMASIADO_LEJOS', async () => {
        const cookie = cuando('2026-11-12T04:59:59.999Z');

        const dentro = await registrarCierreApi(ctx, cookie, cuerpoCierreTodoElDia('2027-11-12'));
        const fuera = await registrarCierreApi(ctx, cookie, cuerpoCierreTodoElDia('2027-11-13'));

        expect(dentro.status, dentro.texto.slice(0, 300)).toBe(201);
        expect([fuera.status, codigoDe(fuera)], fuera.texto.slice(0, 300)).toEqual([409, 'CIERRE_NO_PERMITIDO']);
        expect(motivoDe(fuera)).toBe('DEMASIADO_LEJOS');
      });

      it('desde 2026-11-12T05:00:00.000Z (ya 12/11 en Lima): el 13/11/2027 se acepta y el 14/11/2027 responde DEMASIADO_LEJOS', async () => {
        const cookie = cuando('2026-11-12T05:00:00.000Z');

        const dentro = await registrarCierreApi(ctx, cookie, cuerpoCierreTodoElDia('2027-11-13'));
        const fuera = await registrarCierreApi(ctx, cookie, cuerpoCierreTodoElDia('2027-11-14'));

        expect(dentro.status, dentro.texto.slice(0, 300)).toBe(201);
        expect([fuera.status, codigoDe(fuera)], fuera.texto.slice(0, 300)).toEqual([409, 'CIERRE_NO_PERMITIDO']);
        expect(motivoDe(fuera)).toBe('DEMASIADO_LEJOS');
      });
    });
  },
);
