// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  habilitacionDe,
  habilitacionesDe,
  rechazoDeRecuperables,
  sembrarAlumnoDeRecuperables,
} from '../../utilidades/escenario-recuperables';
import { enLima, type Escenario045, sesiones } from '../clases-extra/utilidades';
import { alumnoConMarzoCerrado, pasar, prepararEscenarioDe045b } from './utilidades';

// Criterio 27 (crítico, P-1, RNF-12): `fechaLimite` va de hoy al último día de M. Las de marzo, pasadas en abril, hasta el 30/04: el 30/04 se acepta y el 01/05 responde `FECHA_LIMITE_NO_PERMITIDA` con `hasta` 2027-04-30 (hoy se aceptaba hasta el 31/05). Bordes con el proceso en `Asia/Tokyo` (y UTC), en febrero de 2028 (hasta el 29/02) y de diciembre a enero.

const ZONAS = ['UTC', 'Asia/Tokyo'] as const;
const ZONA_ORIGINAL = process.env['TZ'];

interface Borde {
  nombre: string;
  /** Fecha y hora de Lima del «ahora». */
  ahora: readonly [string, string];
  /** El mes de origen (M−1). */
  origen: { anio: number; mes: number };
  aceptadas: readonly string[];
  rechazadas: readonly string[];
  desde: string;
  hasta: string;
}

const BORDES: readonly Borde[] = [
  {
    nombre: 'el 01/04 a las 00:00 (marzo se pasa hasta el 30/04)',
    ahora: ['2027-04-01', '00:00'],
    origen: { anio: 2027, mes: 3 },
    aceptadas: ['2027-04-01', '2027-04-30'],
    rechazadas: ['2027-03-31', '2027-05-01', '2027-05-31'],
    desde: '2027-04-01',
    hasta: '2027-04-30',
  },
  {
    nombre: 'el 30/04 a las 23:59:59.999 (último instante de abril)',
    ahora: ['2027-04-30', '23:59:59.999'],
    origen: { anio: 2027, mes: 3 },
    aceptadas: ['2027-04-30'],
    rechazadas: ['2027-05-01', '2027-05-31'],
    desde: '2027-04-30',
    hasta: '2027-04-30',
  },
  {
    nombre: 'el 31/12/2026 a las 23:59:59.999 (M es diciembre)',
    ahora: ['2026-12-31', '23:59:59.999'],
    origen: { anio: 2026, mes: 11 },
    aceptadas: ['2026-12-31'],
    rechazadas: ['2027-01-01', '2027-01-31'],
    desde: '2026-12-31',
    hasta: '2026-12-31',
  },
  {
    nombre: 'el 01/01/2027 a las 00:00 (de diciembre a enero)',
    ahora: ['2027-01-01', '00:00'],
    origen: { anio: 2026, mes: 12 },
    aceptadas: ['2027-01-31'],
    rechazadas: ['2027-02-01', '2027-02-28'],
    desde: '2027-01-01',
    hasta: '2027-01-31',
  },
  {
    nombre: 'el 01/02/2028 a las 00:00 (bisiesto: hasta el 29/02)',
    ahora: ['2028-02-01', '00:00'],
    origen: { anio: 2028, mes: 1 },
    aceptadas: ['2028-02-29'],
    rechazadas: ['2028-03-01', '2028-03-31'],
    desde: '2028-02-01',
    hasta: '2028-02-29',
  },
];

describe.each(ZONAS)('hasta cuándo valen las clases pasadas (criterio 27), con TZ=%s', (zona) => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenarioDe045b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  it.each(BORDES)('$nombre', async (borde) => {
    const instante = enLima(...borde.ahora);
    const admin = () => sesiones(ctx, esc, instante).admin;
    // Un alumno por pedido: hay un solo pase por mes de origen.
    const alumno = () => sembrarAlumnoDeRecuperables(esc, { mes: borde.origen });

    for (const fecha of borde.aceptadas) {
      const respuesta = await pasar(ctx, admin(), (await alumno()).alumnoId, { fechaLimite: fecha });
      expect(habilitacionDe(respuesta, 201).fechaLimite, `aceptada ${fecha}`).toBe(fecha);
    }
    for (const fecha of borde.rechazadas) {
      const a = await alumno();
      const respuesta = await pasar(ctx, admin(), a.alumnoId, { fechaLimite: fecha });
      expect(rechazoDeRecuperables(respuesta, 'FECHA_LIMITE_NO_PERMITIDA'), `rechazada ${fecha}`).toEqual({
        desde: borde.desde,
        hasta: borde.hasta,
      });
      expect(await habilitacionesDe(esc.e.A.id, a.alumnoId)).toEqual([]);
    }
  });

  it('a la secretaria le vale el mismo tope: el 30/04 entra y el 01/05 responde hasta 2027-04-30', async () => {
    const secretaria = sesiones(ctx, esc, enLima('2027-04-01', '10:00')).secretaria;
    const dentro = await alumnoConMarzoCerrado(esc);
    const fuera = await alumnoConMarzoCerrado(esc);

    const bien = await pasar(ctx, secretaria, dentro.alumnoId, { fechaLimite: '2027-04-30' });
    const mal = await pasar(ctx, secretaria, fuera.alumnoId, { fechaLimite: '2027-05-01' });

    expect(habilitacionDe(bien, 201).fechaLimite).toBe('2027-04-30');
    expect(rechazoDeRecuperables(mal, 'FECHA_LIMITE_NO_PERMITIDA')).toEqual({
      desde: '2027-04-01',
      hasta: '2027-04-30',
    });
  });
});
