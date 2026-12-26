// spec: 005-inscripcion-publica (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterio 1; D-43 punto 10): se retiran los criterios 9 (`montoProporcional`) y 10 (`calcularTotal` con descuento), que desaparecen; el total del cobro se prueba en `cobro-039-protegido.test.ts`. `clasesRestantes` sigue como dato informativo y para `SIN_CLASES_EN_EL_MES`.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// Criterio 8 (crítico, RNF-12): `clasesRestantes(clases, ahora)` cuenta, para cada fecha desde hoy hasta el último día del mes en curso (en America/Lima), las clases
// elegidas cuyo día de la semana coincide; las de hoy cuentan solo si su hora de inicio en Lima es posterior a "ahora".
// Se carga con importación dinámica: antes de implementarlo la prueba falla con un mensaje claro. Los casos están escritos a mano, de forma independiente de la implementación.

type Dia = 1 | 2 | 3 | 4 | 5 | 6 | 7;
interface ClaseElegida {
  diaSemana: Dia;
  horaInicio: string;
}
interface Cobro {
  clasesRestantes: (clases: readonly ClaseElegida[], ahora: Date) => number;
}

async function cargar(): Promise<Cobro> {
  const ruta = path.join(__dirname, 'cobro.ts');
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(/* @vite-ignore */ pathToFileURL(ruta).href)) as Record<string, unknown>;
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Falta la funcionalidad de la 005a: no se pudo cargar "backend/src/modulos/matriculas/dominio/cobro.ts" (${motivo}).`,
      {
        cause: error,
      },
    );
  }
  for (const nombre of ['clasesRestantes']) {
    if (typeof modulo[nombre] !== 'function') {
      throw new Error(`Falta la funcionalidad de la 005a: "dominio/cobro.ts" no exporta ${nombre}.`);
    }
  }
  return modulo as unknown as Cobro;
}

const clase = (diaSemana: Dia, horaInicio: string): ClaseElegida => ({ diaSemana, horaInicio });
const instante = (texto: string) => new Date(texto);
const LUNES = 1;
const MIERCOLES = 3;
const JUEVES = 4;
const VIERNES = 5;
const MARTES = 2;

const ZONA_ORIGINAL = process.env['TZ'];
afterEach(() => {
  if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
  else process.env['TZ'] = ZONA_ORIGINAL;
});

describe('criterio 8: clasesRestantes (America/Lima)', () => {
  const lmv18 = [clase(LUNES, '18:00'), clase(MIERCOLES, '18:00'), clase(VIERNES, '18:00')];

  it('criterio 8: miércoles 11 de noviembre de 2026, 10:00 en Lima: cuenta los lunes, miércoles y viernes que faltan (la clase de hoy a las 18:00 todavía no empezó)', async () => {
    const { clasesRestantes } = await cargar();

    // Lunes 16, 23 y 30; miércoles 11, 18 y 25; viernes 13, 20 y 27.
    expect(clasesRestantes(lmv18, instante('2026-11-11T15:00:00.000Z'))).toBe(9);
  });

  it('criterio 8: el mismo día, la clase de 08:00 que ya empezó no cuenta y la de 18:00 sí', async () => {
    const { clasesRestantes } = await cargar();

    expect(clasesRestantes([clase(MIERCOLES, '08:00')], instante('2026-11-11T15:00:00.000Z'))).toBe(2);
    expect(clasesRestantes([clase(MIERCOLES, '18:00')], instante('2026-11-11T15:00:00.000Z'))).toBe(3);
  });

  it('criterio 8: la clase de 19:00 a las 18:59:59 de Lima todavía cuenta y a las 19:00:00 ya no (borde exacto)', async () => {
    const { clasesRestantes } = await cargar();
    const viernes19 = [clase(VIERNES, '19:00')];

    // Viernes 20 de noviembre: quedan el 20 (si no empezó) y el 27.
    expect(clasesRestantes(viernes19, instante('2026-11-20T23:59:59.000Z'))).toBe(2);
    expect(clasesRestantes(viernes19, instante('2026-11-21T00:00:00.000Z'))).toBe(1);
  });

  it('criterio 8: una clase que empieza exactamente en "ahora" ya no cuenta (la hora de inicio debe ser posterior)', async () => {
    const { clasesRestantes } = await cargar();

    expect(clasesRestantes([clase(MIERCOLES, '10:00')], instante('2026-11-11T14:59:59.000Z'))).toBe(3);
    expect(clasesRestantes([clase(MIERCOLES, '10:00')], instante('2026-11-11T15:00:00.000Z'))).toBe(2);
  });

  it('criterio 8: el último día del mes después de la última clase quedan 0 (lunes 30 de noviembre a las 20:00 y a las 23:59:59 de Lima)', async () => {
    const { clasesRestantes } = await cargar();

    expect(clasesRestantes([clase(LUNES, '19:00')], instante('2026-12-01T01:00:00.000Z'))).toBe(0);
    expect(clasesRestantes(lmv18, instante('2026-12-01T04:59:59.000Z'))).toBe(0);
    expect(
      clasesRestantes([clase(LUNES, '19:00')], instante('2026-12-01T00:59:59.000Z')),
      'a las 19:59:59 de Lima la clase de las 19:00 ya empezó',
    ).toBe(0);
    expect(
      clasesRestantes([clase(LUNES, '19:00')], instante('2026-11-30T23:59:59.000Z')),
      '18:59:59 del lunes 30: sí',
    ).toBe(1);
  });

  it('criterio 8: un día de la semana que ya no vuelve en el mes da 0 aunque falten días', async () => {
    const { clasesRestantes } = await cargar();

    // Martes 24 de noviembre es el último martes de 2026-11; el 25 ya no quedan martes.
    expect(clasesRestantes([clase(MARTES, '18:00')], instante('2026-11-25T13:00:00.000Z'))).toBe(0);
    expect(clasesRestantes([clase(MARTES, '18:00')], instante('2026-11-24T13:00:00.000Z'))).toBe(1);
  });

  it('criterio 8: sin clases elegidas da 0', async () => {
    const { clasesRestantes } = await cargar();

    expect(clasesRestantes([], instante('2026-11-11T15:00:00.000Z'))).toBe(0);
  });

  it('criterio 8: un mes con cinco lunes (noviembre de 2026) desde el domingo 1 a las 10:00 cuenta los cinco; con dos clases el mismo lunes, el doble', async () => {
    const { clasesRestantes } = await cargar();

    expect(clasesRestantes([clase(LUNES, '18:00')], instante('2026-11-01T15:00:00.000Z'))).toBe(5);
    expect(clasesRestantes([clase(LUNES, '17:00'), clase(LUNES, '18:00')], instante('2026-11-01T15:00:00.000Z'))).toBe(
      10,
    );
  });

  it('criterio 8: febrero de 2027 (28 días, empieza en lunes): cuatro lunes, y el lunes 1 a las 18:00 ya no cuenta el de las 18:00', async () => {
    const { clasesRestantes } = await cargar();

    expect(clasesRestantes([clase(LUNES, '18:00')], instante('2027-02-01T13:00:00.000Z'))).toBe(4); // 08:00 de Lima
    expect(clasesRestantes([clase(LUNES, '18:00')], instante('2027-02-01T23:00:00.000Z'))).toBe(3); // 18:00 de Lima
    expect(clasesRestantes([clase(MARTES, '08:00')], instante('2027-02-28T13:00:00.000Z'))).toBe(0); // domingo 28: no hay más martes
  });

  it('criterio 8: febrero de un año bisiesto (2028) tiene un día más: el martes 29 cuenta', async () => {
    const { clasesRestantes } = await cargar();

    // El 29 de febrero de 2028 es martes.
    expect(clasesRestantes([clase(MARTES, '18:00')], instante('2028-02-28T13:00:00.000Z'))).toBe(1);
    expect(clasesRestantes([clase(MARTES, '18:00')], instante('2028-02-29T13:00:00.000Z'))).toBe(1);
    // Marzo de 2028 empieza en miércoles: martes 7, 14, 21 y 28.
    expect(clasesRestantes([clase(MARTES, '18:00')], instante('2028-03-01T13:00:00.000Z'))).toBe(4);
  });

  it('criterio 8: cambio de año: el 31 de diciembre a las 15:00 de Lima la clase del jueves a las 18:00 cuenta una vez; a las 23:59:59 ya no; el 1 de enero es otro mes', async () => {
    const { clasesRestantes } = await cargar();
    const jueves18 = [clase(JUEVES, '18:00')];

    expect(clasesRestantes(jueves18, instante('2026-12-31T20:00:00.000Z'))).toBe(1);
    expect(clasesRestantes(jueves18, instante('2027-01-01T04:59:59.000Z'))).toBe(0);
    // 00:00:00 del viernes 1 de enero de 2027 en Lima: enero tiene cinco viernes (1, 8, 15, 22 y 29).
    expect(clasesRestantes([clase(VIERNES, '08:00')], instante('2027-01-01T05:00:00.000Z'))).toBe(5);
  });

  it.each(['Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC'])(
    'criterio 8: con el proceso en la zona %s da lo mismo que en Lima (borde de las 19:00, fin de mes y cambio de año)',
    async (zona) => {
      const { clasesRestantes } = await cargar();
      process.env['TZ'] = zona;

      expect(clasesRestantes([clase(VIERNES, '19:00')], instante('2026-11-20T23:59:59.000Z'))).toBe(2);
      expect(clasesRestantes([clase(VIERNES, '19:00')], instante('2026-11-21T00:00:00.000Z'))).toBe(1);
      expect(clasesRestantes(lmv18, instante('2026-11-11T15:00:00.000Z'))).toBe(9);
      expect(clasesRestantes(lmv18, instante('2026-12-01T04:59:59.000Z'))).toBe(0);
      expect(clasesRestantes([clase(JUEVES, '18:00')], instante('2026-12-31T20:00:00.000Z'))).toBe(1);
      expect(clasesRestantes([clase(VIERNES, '08:00')], instante('2027-01-01T05:00:00.000Z'))).toBe(5);
    },
  );
});
