// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { pausa } from '../../utilidades/caja-pdf-concurrencia';
import { conLimite, observar } from '../../utilidades/planes-clases';
import type { Escenario035 } from '../asistencia-entrenadores/utilidades';
import {
  type AppLote,
  contexto,
  crearApp047b,
  enA,
  enLima,
  GeneradorDeCarnetsEspia,
  personaDeTarjeta,
  prepararEscenario047b,
  RUTA_PDF,
  RUTA_RESUMEN,
  resumenDe,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 30 (crítico; RNF-12): el mes en curso es el de Lima, con cualquier zona del servidor, y se decide una vez por petición después de recibir el turno.

const ZONAS = ['UTC', 'Asia/Tokyo'] as const;
const ZONA_ORIGINAL = process.env['TZ'];

/** 31/01/2027 23:59:59.999 y 01/02/2027 00:00:00.000 de Lima (UTC−5). */
const FIN_DE_ENERO = new Date('2027-02-01T04:59:59.999Z');
const INICIO_DE_FEBRERO = new Date('2027-02-01T05:00:00.000Z');

async function sembrarMeses(ctx: AppLote, esc: Escenario035): Promise<void> {
  await sembrarAlumnos(ctx, enA(esc), [
    { apellidos: 'Caso Enero', meses: [{ anio: 2027, mes: 1 }] },
    { apellidos: 'Caso Febrero', meses: [{ anio: 2027, mes: 2 }] },
    {
      apellidos: 'Caso Los dos',
      meses: [
        { anio: 2027, mes: 1 },
        { anio: 2027, mes: 2 },
      ],
    },
  ]);
}

describe.each(ZONAS)('el mes de la descarga con el proceso en TZ=%s (criterio 30)', (zona) => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
    await sembrarMeses(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrar();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const alumnos = () =>
    generador
      .ultima()
      .tarjetas.filter((t) => t.tipo === 'ALUMNO')
      .map((t) => personaDeTarjeta(t).apellidos);

  it.each([
    ['31/01 a las 23:59:59.999', FIN_DE_ENERO, '2027-01', ['Caso Enero', 'Caso Los dos']],
    // Enero sigue `VIGENTE`: la tarea del cierre de mes no ha corrido.
    ['01/02 a las 00:00:00.000', INICIO_DE_FEBRERO, '2027-02', ['Caso Febrero', 'Caso Los dos']],
  ] as const)('criterio 30: el %s de Lima', async (_nombre, instante, mes, esperados) => {
    const { secretaria } = sesiones(ctx, esc, instante);

    const resumen = resumenDe(await ctx.get(RUTA_RESUMEN, secretaria));
    const respuesta = await ctx.get(RUTA_PDF, secretaria);

    expect(resumen.mes).toBe(mes);
    expect(resumen.alumnos).toBe(2);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    expect(alumnos()).toEqual(esperados);
    expect(generador.ultima().generadoEn).toEqual(instante);
  });

  it('criterio 30: el mes se decide después de recibir el turno: la que esperó desde enero sale con los de febrero', async () => {
    const cookies = sesiones(ctx, esc, enLima('2027-01-31', '23:00'));
    generador.retener();
    const primera = observar(ctx.get(RUTA_PDF, cookies.adminB));
    expect(await esperarCondicion(() => generador.llamadas.length === 1, 10_000), 'B está armando').toBe(true);
    const segunda = observar(ctx.get(RUTA_PDF, cookies.secretaria));
    await pausa(300);
    expect(segunda.terminada(), 'espera su turno').toBe(false);

    ctx.reloj.fijar(INICIO_DE_FEBRERO);
    generador.liberar();

    const respuesta = await conLimite(segunda.resultado, 'la de A no terminó');
    await conLimite(primera.resultado, 'la de B no terminó');
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    expect(alumnos()).toEqual(['Caso Febrero', 'Caso Los dos']);
  });
});
