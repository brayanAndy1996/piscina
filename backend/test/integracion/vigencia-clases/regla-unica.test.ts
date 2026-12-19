// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  clasesDelFormulario,
  type EscenarioMesSiguiente,
  pedirFormulario,
  prepararEscenarioDeMesSiguiente,
} from '../../utilidades/escenario-mes-siguiente';
import { fechaEnLima, instanteEnLima } from '../../utilidades/inscripciones';
import { obtenerBaseDatos } from '../../utilidades/modulos';
import {
  type ClaseParaLaRegla,
  cargarReglaDeVigencia,
  crearClaseConVigencia,
  type MesDePrueba,
  type ReglaDeVigencia,
} from '../../utilidades/vigencia-clases';

// Criterio 2 (crítico, D-40): `claseVigenteEnMes(clase, mes)` (pura, en `clases/dominio/`) y su fragmento SQL (`claseVigenteEnMesSql`) dan el mismo resultado en una tabla de casos escrita a mano:
// las dos nulas; solo inicio; solo fin; inicio y fin en el mismo mes; el mes justo antes del inicio y justo después del fin; cambio de año (2026-12 → 2027-01); clase inactiva. El mes se calcula en
// Lima, también con el proceso en `TZ=Asia/Tokyo`: una fecha del 31/12/2026 a las 23:59:59.999 de Lima es de diciembre.
// Lecturas elegidas: (1) el contrato interno que fijan estas pruebas está en `utilidades/vigencia-clases.ts` (fechas `AAAA-MM-DD` o `null`, `mes` como `{ anio, mes }`, el fragmento sobre las columnas `<alias>.activo`,
// `<alias>.vigencia_inicio` y `<alias>.vigencia_fin`); (2) el fragmento se prueba con una tabla en línea (`SELECT … AS c`), sin crear clases; (3) «el mes se calcula en Lima» se prueba de punta a punta: el
// formulario público con «ahora» fijo en los dos bordes del 31/12/2026 al 01/01/2027, con el proceso en `TZ=Asia/Tokyo`, trae la clase que termina en diciembre (y no la que empieza en enero) hasta el
// último milisegundo de diciembre en Lima, y desde las 00:00:00.000 del 01/01 trae la de enero (y no la de diciembre); (4) las dos clases del formulario son jueves a las 08:00 y 09:00, con aforo 30.

type Caso = [nombre: string, clase: ClaseParaLaRegla, mes: MesDePrueba, vigente: boolean];

const m = (anio: number, mes: number): MesDePrueba => ({ anio, mes });
const clase = (vigenciaInicio: string | null, vigenciaFin: string | null, activo = true): ClaseParaLaRegla => ({
  activo,
  vigenciaInicio,
  vigenciaFin,
});

const CASOS: Caso[] = [
  ['sin vigencia, en 2020-01', clase(null, null), m(2020, 1), true],
  ['sin vigencia, en 2026-12', clase(null, null), m(2026, 12), true],
  ['sin vigencia, en 2030-05', clase(null, null), m(2030, 5), true],
  ['solo inicio 2027-01: el mes anterior (2026-12)', clase('2027-01-01', null), m(2026, 12), false],
  ['solo inicio 2027-01: el mismo mes', clase('2027-01-01', null), m(2027, 1), true],
  ['solo inicio 2027-01: un mes después', clase('2027-01-01', null), m(2027, 2), true],
  ['solo inicio 2027-01: dos años después', clase('2027-01-01', null), m(2029, 1), true],
  ['solo fin 2026-12: un mes antes', clase(null, '2026-12-31'), m(2026, 11), true],
  ['solo fin 2026-12: el mismo mes', clase(null, '2026-12-31'), m(2026, 12), true],
  ['solo fin 2026-12: el mes siguiente (cambio de año)', clase(null, '2026-12-31'), m(2027, 1), false],
  ['solo fin 2026-12: mucho después', clase(null, '2026-12-31'), m(2028, 6), false],
  ['inicio y fin en el mismo mes (2027-02): el mes anterior', clase('2027-02-01', '2027-02-28'), m(2027, 1), false],
  ['inicio y fin en el mismo mes (2027-02): ese mes', clase('2027-02-01', '2027-02-28'), m(2027, 2), true],
  ['inicio y fin en el mismo mes (2027-02): el mes siguiente', clase('2027-02-01', '2027-02-28'), m(2027, 3), false],
  ['de 2027-01 a 2027-03: justo antes del inicio', clase('2027-01-01', '2027-03-31'), m(2026, 12), false],
  ['de 2027-01 a 2027-03: el primer mes', clase('2027-01-01', '2027-03-31'), m(2027, 1), true],
  ['de 2027-01 a 2027-03: un mes del medio', clase('2027-01-01', '2027-03-31'), m(2027, 2), true],
  ['de 2027-01 a 2027-03: el último mes', clase('2027-01-01', '2027-03-31'), m(2027, 3), true],
  ['de 2027-01 a 2027-03: justo después del fin', clase('2027-01-01', '2027-03-31'), m(2027, 4), false],
  ['de 2026-12 a 2027-01 (cambio de año): diciembre', clase('2026-12-01', '2027-01-31'), m(2026, 12), true],
  ['de 2026-12 a 2027-01 (cambio de año): enero', clase('2026-12-01', '2027-01-31'), m(2027, 1), true],
  ['de 2026-12 a 2027-01 (cambio de año): febrero', clase('2026-12-01', '2027-01-31'), m(2027, 2), false],
  ['de 2026-12 a 2027-01 (cambio de año): noviembre', clase('2026-12-01', '2027-01-31'), m(2026, 11), false],
  ['un fin del 29 de febrero de un año bisiesto: febrero de 2028', clase(null, '2028-02-29'), m(2028, 2), true],
  ['un fin del 29 de febrero de un año bisiesto: marzo de 2028', clase(null, '2028-02-29'), m(2028, 3), false],
  ['inactiva sin vigencia', clase(null, null, false), m(2026, 12), false],
  ['inactiva con la vigencia que cubre el mes', clase('2026-12-01', '2026-12-31', false), m(2026, 12), false],
  ['inactiva con inicio que cubre el mes', clase('2027-01-01', null, false), m(2027, 3), false],
];

describe.each(['UTC', 'Asia/Tokyo'])('criterio 2: la regla única de vigencia con el proceso en TZ=%s', (zona) => {
  const ZONA_ORIGINAL = process.env['TZ'];
  let ctx: AppCarnet;
  let regla: ReglaDeVigencia;
  let academiaId: string;
  let esc: EscenarioMesSiguiente;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet();
    regla = await cargarReglaDeVigencia();
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenarioDeMesSiguiente(ctx);
    academiaId = esc.e.A.id;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  async function vigenteEnSql(c: ClaseParaLaRegla, mes: MesDePrueba): Promise<boolean> {
    const bd = await obtenerBaseDatos(ctx.app);
    const fragmento = regla.claseVigenteEnMesSql('c', mes);
    const filas = await bd.conAcademia(
      academiaId,
      (tx) =>
        tx.cliente.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n
          FROM (SELECT ${c.activo}::boolean AS activo, ${c.vigenciaInicio}::date AS vigencia_inicio, ${c.vigenciaFin}::date AS vigencia_fin) c
         WHERE ${fragmento}`,
    );
    return (filas[0] as { n: number }).n === 1;
  }

  it.each(CASOS)('criterio 2 (función pura): %s', (_nombre, c, mes, vigente) => {
    expect(regla.claseVigenteEnMes(c, mes)).toBe(vigente);
  });

  it.each(CASOS)('criterio 2 (fragmento SQL): %s', async (_nombre, c, mes, vigente) => {
    expect(await vigenteEnSql(c, mes)).toBe(vigente);
  });

  it('criterio 2: la función pura y el fragmento SQL dan lo mismo en toda la tabla de casos', async () => {
    const puras = CASOS.map(([, c, mes]) => regla.claseVigenteEnMes(c, mes));
    const sql: boolean[] = [];
    for (const [, c, mes] of CASOS) sql.push(await vigenteEnSql(c, mes));

    expect(sql).toEqual(puras);
    expect(puras).toEqual(CASOS.map(([, , , vigente]) => vigente));
  });

  it('criterio 2: el mes de un instante se toma en Lima: el 31/12/2026 a las 23:59:59.999 de Lima (ya es 2027-01-01 en UTC y en Tokio) es de diciembre', () => {
    const ultimoDeDiciembre = fechaEnLima(new Date('2027-01-01T04:59:59.999Z'));
    const primeroDeEnero = fechaEnLima(new Date('2027-01-01T05:00:00.000Z'));
    const hastaDiciembre = clase(null, '2026-12-31');
    const desdeEnero = clase('2027-01-01', null);

    expect([ultimoDeDiciembre.anio, ultimoDeDiciembre.mes]).toEqual([2026, 12]);
    expect(regla.claseVigenteEnMes(hastaDiciembre, ultimoDeDiciembre)).toBe(true);
    expect(regla.claseVigenteEnMes(desdeEnero, ultimoDeDiciembre)).toBe(false);
    expect([primeroDeEnero.anio, primeroDeEnero.mes]).toEqual([2027, 1]);
    expect(regla.claseVigenteEnMes(hastaDiciembre, primeroDeEnero)).toBe(false);
    expect(regla.claseVigenteEnMes(desdeEnero, primeroDeEnero)).toBe(true);
  });

  describe('de punta a punta: el formulario público en los bordes del 31/12/2026 al 01/01/2027 (en Lima)', () => {
    it('criterio 2: hasta el 31/12 a las 23:59:59.999 de Lima el formulario trae la clase que termina en diciembre y no la que empieza en enero; desde las 00:00:00.000 del 01/01, al revés', async () => {
      const termina = await crearClaseConVigencia(academiaId, { dia: 4, hora: '09:00', fin: '2026-12-31' });
      const empieza = await crearClaseConVigencia(academiaId, { dia: 4, hora: '08:00', inicio: '2027-01-01' });
      const ids = async (instante: Date): Promise<string[]> => {
        en(ctx, esc, instante);
        return clasesDelFormulario(await pedirFormulario(ctx))
          .map((c) => c.id)
          .filter((id) => id === termina.id || id === empieza.id);
      };

      const ultimoDeDiciembre = await ids(instanteEnLima('2026-12-31', '23:59:59.999'));
      const primeroDeEnero = await ids(instanteEnLima('2027-01-01', '00:00:00.000'));
      const antesDelUltimo = await ids(instanteEnLima('2026-12-31', '23:59:59.998'));

      expect(ultimoDeDiciembre).toEqual([termina.id]);
      expect(antesDelUltimo).toEqual([termina.id]);
      expect(primeroDeEnero).toEqual([empieza.id]);
    });
  });
});
