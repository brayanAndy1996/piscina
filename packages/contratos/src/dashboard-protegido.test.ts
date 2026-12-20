// spec: 032-dashboard (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import * as contratos from './index';

// Criterios 3 y 6 (críticos; spec 032, «Contrato»): en `packages/contratos/src/dashboard.ts`, reexportados en el índice del paquete:
//   - `consultaDashboardSchema`: un objeto vacío estricto (la ruta no recibe academia ni ningún otro parámetro, criterio 3);
//   - `respuestaDashboardSchema`: estricto en todos sus objetos (criterio 6): `hoy`, `mes`, `generadoEn`, `ingresos.dia` e `ingresos.mes` (`efectivo`, `yape`, `transferencia` y `total`, montos de texto con dos
//     decimales), `alumnos` (`activos`, `porVencer` y `porVencerDesde`), `pagosPorVerificar` (`cantidad`, `monto` y `masAntiguoEn`, ISO 8601 o `null`) y `ocupacion.clases` (por clase, `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`,
//     `aforo`, `ocupados`, `libres` y los `nombres` y `apellidos` de su `entrenador`). Nada más: ningún dato personal de un alumno, ningún id de alumno, pago, matrícula o caja, ningún número de operación ni monto individual.
// Lecturas elegidas: (1) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos; (2) el nivel de la clase es uno de los tres niveles
// de natación del sistema (`BASICO`, `INTERMEDIO`, `AVANZADO`) y el día de la semana, un entero de 1 a 7 (`diaSemanaSchema`); (3) no se fija cuántas clases trae la lista, pero sí que sea una lista.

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
const CLASE = {
  id: '6f1c6d3e-3b52-4d4b-9a40-0a7a3d6c9f11',
  nivel: 'BASICO',
  diaSemana: 1,
  horaInicio: '18:00',
  horaFin: '19:00',
  aforo: 20,
  ocupados: 6,
  libres: 14,
  entrenador: { nombres: 'Mario', apellidos: 'Castro' },
};
const RESPUESTA = {
  hoy: '2026-11-27',
  mes: '2026-11',
  generadoEn: '2026-11-27T15:00:00.000Z',
  ingresos: { dia: MONTOS, mes: { ...MONTOS, total: '65.65' } },
  alumnos: { activos: 4, porVencer: 2, porVencerDesde: '2026-11-26' },
  pagosPorVerificar: { cantidad: 2, monto: '200.00', masAntiguoEn: '2026-11-20T15:00:00.000Z' },
  ocupacion: { clases: [CLASE] },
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
  ocupacion: { clases: [] },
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

  it('acepta una respuesta completa y la de una academia sin datos (ceros, masAntiguoEn null y sin clases)', () => {
    expect(safeParse(RESPUESTA).success).toBe(true);
    expect(safeParse(VACIA).success).toBe(true);
  });

  it('acepta una clase llena (libres 0) y una con la ocupación por encima del aforo, mostrada tal cual', () => {
    expect(safeParse(conCambio(['ocupacion', 'clases', 0], { ocupados: 20, libres: 0 })).success).toBe(true);
    expect(safeParse(conCambio(['ocupacion', 'clases', 0], { ocupados: 23, libres: 0 })).success).toBe(true);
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
    ['una clase', ['ocupacion', 'clases', 0], { alumnoId: 'x' }],
    ['una clase (inscritos)', ['ocupacion', 'clases', 0], { inscritos: [] }],
    ['el entrenador', ['ocupacion', 'clases', 0, 'entrenador'], { dni: '12345678' }],
    ['el entrenador (id)', ['ocupacion', 'clases', 0, 'entrenador'], { id: '6f1c6d3e-3b52-4d4b-9a40-0a7a3d6c9f11' }],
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
        safeParse(conCambio(['ocupacion', 'clases', 0], { ocupados: valor })).success,
        `ocupados ${String(valor)}`,
      ).toBe(false);
      expect(
        safeParse(conCambio(['ocupacion', 'clases', 0], { libres: valor })).success,
        `libres ${String(valor)}`,
      ).toBe(false);
    }
  });

  it('exige de cada clase sus ocho datos y los nombres y apellidos de su entrenador', () => {
    for (const clave of [
      'id',
      'nivel',
      'diaSemana',
      'horaInicio',
      'horaFin',
      'aforo',
      'ocupados',
      'libres',
      'entrenador',
    ]) {
      const sinClave = JSON.parse(JSON.stringify(RESPUESTA)) as { ocupacion: { clases: Record<string, unknown>[] } };
      delete sinClave.ocupacion.clases[0]?.[clave];
      expect(safeParse(sinClave).success, `clase sin ${clave}`).toBe(false);
    }
    for (const clave of ['nombres', 'apellidos']) {
      const sinNombre = JSON.parse(JSON.stringify(RESPUESTA)) as {
        ocupacion: { clases: { entrenador: Record<string, unknown> }[] };
      };
      delete sinNombre.ocupacion.clases[0]?.entrenador[clave];
      expect(safeParse(sinNombre).success, `entrenador sin ${clave}`).toBe(false);
    }
  });

  it('rechaza una clase con un id que no es uuid, un nivel inventado, un día fuera de 1 a 7 o una hora que no es HH:MM', () => {
    for (const cambio of [
      { id: 'no-es-uuid' },
      { nivel: 'EXPERTO' },
      { diaSemana: 8 },
      { diaSemana: 0 },
      { diaSemana: 1.5 },
      { horaInicio: '6pm' },
      { horaFin: '7pm' },
      { aforo: '20' },
    ]) {
      expect(safeParse(conCambio(['ocupacion', 'clases', 0], cambio)).success, JSON.stringify(cambio)).toBe(false);
    }
  });

  it('rechaza que las clases no sean una lista', () => {
    for (const clases of [null, {}, 'x', CLASE]) {
      expect(safeParse(conCambio(['ocupacion'], { clases })).success, JSON.stringify(clases)).toBe(false);
    }
  });
});
