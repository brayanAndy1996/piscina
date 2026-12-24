// spec: 032-dashboard (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 35 y 43; D-43 punto 9, aprobada por Bryan el 22/12/2026): `ocupacion.clases` (con entrenador y aforo) pasa a `ocupacion.horas` (por día y hora, con `cupo`).
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterios 3 y 6 (críticos; spec 032, «Contrato»): en `packages/contratos/src/dashboard.ts`, reexportados en el índice del paquete:
//   - `consultaDashboardSchema`: un objeto vacío estricto (la ruta no recibe academia ni ningún otro parámetro, criterio 3);
//   - `respuestaDashboardSchema`: estricto en todos sus objetos (criterio 6): `hoy`, `mes`, `generadoEn`, `ingresos.dia` e `ingresos.mes` (`efectivo`, `yape`, `transferencia` y `total`, montos de texto con dos
//     decimales), `alumnos` (`activos`, `porVencer` y `porVencerDesde`), `pagosPorVerificar` (`cantidad`, `monto` y `masAntiguoEn`, ISO 8601 o `null`) y `ocupacion.horas` (038b, criterio 35: por día y hora, `diaSemana`, `horaInicio`, `horaFin`,
//     `cupo` (`null` si está cerrada), `ocupados` y `libres`), sin clases ni entrenadores. Nada más: ningún dato personal de un alumno, ningún id de alumno, pago, matrícula o caja, ningún número de operación ni monto individual.
// Lecturas elegidas: (1) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos; (2) el día de la semana, un entero de 1 a 7 (`diaSemanaSchema`); (3) no se fija cuántas horas trae la lista, pero sí que sea una lista.

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean };
}

function esquema(nombre: string): Esquema {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 032: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as Esquema;
}

const MONTOS = { efectivo: '15.15', yape: '20.20', transferencia: '30.30', total: '65.65' };
const HORA = {
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  cupo: 20,
  ocupados: 6,
  libres: 14,
};
const RESPUESTA = {
  hoy: '2026-11-27',
  mes: '2026-11',
  generadoEn: '2026-11-27T15:00:00.000Z',
  ingresos: { dia: MONTOS, mes: { ...MONTOS, total: '65.65' } },
  alumnos: { activos: 4, porVencer: 2, porVencerDesde: '2026-11-26' },
  pagosPorVerificar: { cantidad: 2, monto: '200.00', masAntiguoEn: '2026-11-20T15:00:00.000Z' },
  ocupacion: { horas: [HORA] },
};
const VACIA = {
  hoy: '2026-11-27',
  mes: '2026-11',
  generadoEn: '2026-11-27T15:00:00.000Z',
  ingresos: {
    dia: { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00' },
    mes: { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00' },
  },
  alumnos: { activos: 0, porVencer: 0, porVencerDesde: '2026-11-26' },
  pagosPorVerificar: { cantidad: 0, monto: '0.00', masAntiguoEn: null },
  ocupacion: { horas: [] },
};

/** Una copia de la respuesta con `cambio` aplicado sobre el objeto que está en `ruta`. */
function conCambio(ruta: readonly (string | number)[], cambio: Record<string, unknown>): unknown {
  const copia = JSON.parse(JSON.stringify(RESPUESTA)) as Record<string, unknown>;
  let actual: unknown = copia;
  for (const paso of ruta) actual = (actual as Record<string | number, unknown>)[paso];
  Object.assign(actual as Record<string, unknown>, cambio);
  return copia;
}

describe('consultaDashboardSchema (criterio 3)', () => {
  it('acepta el objeto vacío', () => {
    expect(esquema('consultaDashboardSchema').safeParse({}).success).toBe(true);
  });

  it.each([
    { academiaId: '6f1c6d3e-3b52-4d4b-9a40-0a7a3d6c9f11' },
    { fecha: '2026-11-27' },
    { mes: '2026-11' },
    { alumnoId: '6f1c6d3e-3b52-4d4b-9a40-0a7a3d6c9f11' },
    { inventado: 'x' },
    { x: ['1', '2'] },
  ])('rechaza cualquier campo: %j', (consulta) => {
    expect(esquema('consultaDashboardSchema').safeParse(consulta).success).toBe(false);
  });

  it('rechaza lo que no es un objeto', () => {
    for (const valor of [null, undefined, 'x', 1, []]) {
      expect(esquema('consultaDashboardSchema').safeParse(valor).success, JSON.stringify(valor)).toBe(false);
    }
  });
});

describe('respuestaDashboardSchema (criterio 6)', () => {
  const { safeParse } = { safeParse: (valor: unknown) => esquema('respuestaDashboardSchema').safeParse(valor) };

  it('acepta una respuesta completa y la de una academia sin datos (ceros, masAntiguoEn null y sin horas)', () => {
    expect(safeParse(RESPUESTA).success).toBe(true);
    expect(safeParse(VACIA).success).toBe(true);
  });

  it('acepta una hora llena (libres 0), una por encima del cupo, mostrada tal cual, y una cerrada con gente (cupo null)', () => {
    expect(safeParse(conCambio(['ocupacion', 'horas', 0], { ocupados: 20, libres: 0 })).success).toBe(true);
    expect(safeParse(conCambio(['ocupacion', 'horas', 0], { ocupados: 23, libres: 0 })).success).toBe(true);
    expect(safeParse(conCambio(['ocupacion', 'horas', 0], { cupo: null, ocupados: 6, libres: 0 })).success).toBe(true);
  });

  it.each([
    ['la raíz', [], { alumnoId: 'x' }],
    ['la raíz (lista de alumnos)', [], { alumnos2: [] }],
    ['ingresos', ['ingresos'], { semana: MONTOS }],
    ['ingresos.dia', ['ingresos', 'dia'], { egresos: '1.00' }],
    ['ingresos.mes', ['ingresos', 'mes'], { cajero: 'x' }],
    ['alumnos', ['alumnos'], { nombres: ['x'] }],
    ['pagosPorVerificar', ['pagosPorVerificar'], { numeroOperacion: '123' }],
    ['ocupacion', ['ocupacion'], { reservas: [] }],
    ['una hora (clases)', ['ocupacion', 'horas', 0], { clases: [] }],
    ['una hora (entrenador)', ['ocupacion', 'horas', 0], { entrenador: { nombres: 'Mario', apellidos: 'Castro' } }],
    ['una hora (nivel)', ['ocupacion', 'horas', 0], { nivel: 'BASICO' }],
    ['una hora (aforo)', ['ocupacion', 'horas', 0], { aforo: 20 }],
    ['una hora (inscritos)', ['ocupacion', 'horas', 0], { inscritos: [] }],
    ['la ocupación por clase de antes', ['ocupacion'], { clases: [] }],
  ])('es estricto: rechaza un campo de más en %s', (_donde, ruta, extra) => {
    expect(safeParse(conCambio(ruta as (string | number)[], extra)).success).toBe(false);
  });

  it('exige los cinco bloques y las tres fechas: rechaza la respuesta si falta cualquiera', () => {
    for (const clave of ['hoy', 'mes', 'generadoEn', 'ingresos', 'alumnos', 'pagosPorVerificar', 'ocupacion']) {
      const incompleta = { ...RESPUESTA } as Record<string, unknown>;
      delete incompleta[clave];
      expect(safeParse(incompleta).success, `sin ${clave}`).toBe(false);
    }
  });

  it('exige los cuatro montos de cada bloque de ingresos, como texto con dos decimales', () => {
    for (const bloque of ['dia', 'mes']) {
      for (const clave of ['efectivo', 'yape', 'transferencia', 'total']) {
        const faltante = JSON.parse(JSON.stringify(RESPUESTA)) as { ingresos: Record<string, Record<string, unknown>> };
        delete faltante.ingresos[bloque]?.[clave];
        expect(safeParse(faltante).success, `ingresos.${bloque} sin ${clave}`).toBe(false);
      }
      for (const monto of [15.15, '15.1', '15', '15.150', '-1.00', '', '1,50', null]) {
        expect(
          safeParse(conCambio(['ingresos', bloque], { efectivo: monto })).success,
          `${bloque}: ${String(monto)}`,
        ).toBe(false);
      }
    }
    for (const monto of [200, '200', '200.5', '200,00']) {
      expect(safeParse(conCambio(['pagosPorVerificar'], { monto })).success, String(monto)).toBe(false);
    }
  });

  it('rechaza las fechas que no son fechas reales (hoy, porVencerDesde) ni el mes AAAA-MM, ni un instante que no es ISO 8601', () => {
    for (const hoy of ['2026-02-30', '27/11/2026', '2026-11', '', 20261127, null]) {
      expect(safeParse({ ...RESPUESTA, hoy }).success, `hoy ${String(hoy)}`).toBe(false);
    }
    for (const mes of ['2026-13', '2026-00', '2026-11-27', '202611', '', null]) {
      expect(safeParse({ ...RESPUESTA, mes }).success, `mes ${String(mes)}`).toBe(false);
    }
    for (const generadoEn of ['ayer', '2026-11-27', '27/11/2026 10:00', 1_795_000_000_000, null]) {
      expect(safeParse({ ...RESPUESTA, generadoEn }).success, `generadoEn ${String(generadoEn)}`).toBe(false);
    }
    for (const porVencerDesde of ['2026-11-31', '26-11-2026', null]) {
      expect(
        safeParse(conCambio(['alumnos'], { porVencerDesde })).success,
        `porVencerDesde ${String(porVencerDesde)}`,
      ).toBe(false);
    }
    for (const masAntiguoEn of ['2026-11-20', 'nunca', 0]) {
      expect(
        safeParse(conCambio(['pagosPorVerificar'], { masAntiguoEn })).success,
        `masAntiguoEn ${String(masAntiguoEn)}`,
      ).toBe(false);
    }
  });

  it('rechaza las cantidades que no son enteros no negativos', () => {
    for (const valor of [-1, 1.5, '2', null]) {
      expect(safeParse(conCambio(['alumnos'], { activos: valor })).success, `activos ${String(valor)}`).toBe(false);
      expect(safeParse(conCambio(['alumnos'], { porVencer: valor })).success, `porVencer ${String(valor)}`).toBe(false);
      expect(
        safeParse(conCambio(['pagosPorVerificar'], { cantidad: valor })).success,
        `cantidad ${String(valor)}`,
      ).toBe(false);
      expect(
        safeParse(conCambio(['ocupacion', 'horas', 0], { ocupados: valor })).success,
        `ocupados ${String(valor)}`,
      ).toBe(false);
      expect(
        safeParse(conCambio(['ocupacion', 'horas', 0], { libres: valor })).success,
        `libres ${String(valor)}`,
      ).toBe(false);
    }
  });

  it('exige de cada hora sus seis datos', () => {
    for (const clave of ['diaSemana', 'horaInicio', 'horaFin', 'cupo', 'ocupados', 'libres']) {
      const sinClave = JSON.parse(JSON.stringify(RESPUESTA)) as { ocupacion: { horas: Record<string, unknown>[] } };
      delete sinClave.ocupacion.horas[0]?.[clave];
      expect(safeParse(sinClave).success, `hora sin ${clave}`).toBe(false);
    }
  });

  it('rechaza una hora con un día fuera de rango, una hora que no es HH:MM o un cupo que no es un entero', () => {
    for (const cambio of [
      { diaSemana: 8 },
      { diaSemana: 0 },
      { diaSemana: 1.5 },
      { horaInicio: '6pm' },
      { horaFin: '7pm' },
      { cupo: '20' },
      { cupo: 20.5 },
      { cupo: -1 },
    ]) {
      expect(safeParse(conCambio(['ocupacion', 'horas', 0], cambio)).success, JSON.stringify(cambio)).toBe(false);
    }
  });

  it('rechaza que las horas no sean una lista', () => {
    for (const horas of [null, {}, 'x', HORA]) {
      expect(safeParse(conCambio(['ocupacion'], { horas })).success, JSON.stringify(horas)).toBe(false);
    }
  });
});
