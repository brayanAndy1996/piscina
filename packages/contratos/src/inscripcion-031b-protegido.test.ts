// spec: 031-inscripcion-anticipada (pruebas protegidas)
import { describe, expect, it } from 'vitest';
import * as contratos from './index';
import { MATRIZ_PERMISOS, PERMISOS, puede } from './permisos';

// Criterio 24 (prueba obligatoria; spec 031b, «Contrato»): en `packages/contratos/src/inscripcion.ts`, reexportados en el índice: `aperturasInscripcionSchema` (la respuesta del `GET` y del `PUT` de `/api/inscripciones/aperturas`: `hoy` y `meses`, y en cada mes `mes`, `abreEl` (o `null`), `ventanaDesde`, `inscripcionDesde` y `abierta`; estricto) y `programarAperturaSchema` (`{ abreEl }` con `fechaSchema` o `null`; estricto).
// `mesesInscripcionSchema` no cambia de forma. Criterio 23: sin filas nuevas en la matriz de permisos.
// Lecturas elegidas: (1) los esquemas se leen con una comprobación previa para que, antes de implementarlos, la prueba falle con un mensaje claro y no con un error de tipos; (2) no se fija cuántos meses trae la lista (la spec dice «M+1 y M+2 en orden»): se aceptan los dos de los ejemplos y se rechaza lo que no es una lista; (3) `abreEl` de `programarAperturaSchema` es obligatorio (la clave debe venir, con una fecha o con `null`);
// (4) las fechas son `AAAA-MM-DD` reales (`fechaSchema`) y el mes es `AAAA-MM`.

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; data?: unknown };
}

function esquema(nombre: string): Esquema {
  const valor = (contratos as unknown as Record<string, unknown>)[nombre];
  if (valor === undefined) {
    throw new Error(`Falta la funcionalidad de la 031b: @aquagestion/contratos no exporta ${nombre}.`);
  }
  return valor as Esquema;
}

const ENERO = {
  mes: '2027-01',
  abreEl: '2026-12-10',
  ventanaDesde: '2026-12-27',
  inscripcionDesde: '2026-12-10',
  abierta: true,
};
const FEBRERO = {
  mes: '2027-02',
  abreEl: null,
  ventanaDesde: '2027-01-27',
  inscripcionDesde: '2027-01-27',
  abierta: false,
};
const RESPUESTA = { hoy: '2026-12-18', meses: [ENERO, FEBRERO] };

describe('aperturasInscripcionSchema (criterio 24)', () => {
  it('acepta la respuesta con enero abierto por la apertura y febrero sin abrir (con abreEl null)', () => {
    expect(esquema('aperturasInscripcionSchema').safeParse(RESPUESTA).success).toBe(true);
  });

  it('acepta una apertura futura sin abrir, el cambio de año y un mes con la ventana en febrero (28 días)', () => {
    const { safeParse } = esquema('aperturasInscripcionSchema');
    const sinAbrir = { ...ENERO, abreEl: '2026-12-20', inscripcionDesde: '2026-12-20', abierta: false };
    const deMarzo = {
      mes: '2027-03',
      abreEl: '2027-02-10',
      ventanaDesde: '2027-02-24',
      inscripcionDesde: '2027-02-10',
      abierta: false,
    };
    expect(safeParse({ hoy: '2026-12-18', meses: [sinAbrir, FEBRERO] }).success).toBe(true);
    expect(safeParse({ hoy: '2027-01-30', meses: [{ ...FEBRERO, mes: '2027-02' }, deMarzo] }).success).toBe(true);
  });

  it('es estricto: rechaza claves de más en la respuesta y en cada mes', () => {
    const { safeParse } = esquema('aperturasInscripcionSchema');
    expect(safeParse({ ...RESPUESTA, x: 1 }).success).toBe(false);
    expect(safeParse({ ...RESPUESTA, academiaId: '3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f' }).success).toBe(false);
    expect(safeParse({ ...RESPUESTA, meses: [{ ...ENERO, extra: true }, FEBRERO] }).success).toBe(false);
    expect(safeParse({ ...RESPUESTA, meses: [{ ...ENERO, actualizadoPor: 'x' }, FEBRERO] }).success).toBe(false);
  });

  it('exige las dos claves de la respuesta y las cinco de cada mes', () => {
    const { safeParse } = esquema('aperturasInscripcionSchema');
    for (const clave of ['hoy', 'meses'] as const) {
      const sinLaClave: Record<string, unknown> = { ...RESPUESTA };
      delete sinLaClave[clave];
      expect(safeParse(sinLaClave).success, `sin ${clave}`).toBe(false);
    }
    for (const clave of ['mes', 'abreEl', 'ventanaDesde', 'inscripcionDesde', 'abierta'] as const) {
      const sinLaClave: Record<string, unknown> = { ...ENERO };
      delete sinLaClave[clave];
      expect(safeParse({ ...RESPUESTA, meses: [sinLaClave, FEBRERO] }).success, `un mes sin ${clave}`).toBe(false);
    }
  });

  it('valida los formatos: `mes` es AAAA-MM; `hoy`, `abreEl`, `ventanaDesde` e `inscripcionDesde` son AAAA-MM-DD (abreEl también puede ser null); `abierta` es un booleano', () => {
    const { safeParse } = esquema('aperturasInscripcionSchema');
    const conMes = (mes: unknown) => ({ ...RESPUESTA, meses: [{ ...ENERO, mes }, FEBRERO] });
    for (const mal of ['2027-13', '2027-1', '202701', '2027-01-01', 'enero', 202701, null]) {
      expect(safeParse(conMes(mal)).success, `mes ${String(mal)}`).toBe(false);
    }
    for (const mal of ['2026-12', '2026-13-01', '2026-02-30', '26-12-18', '18/12/2026', '', 20261218, null]) {
      expect(safeParse({ ...RESPUESTA, hoy: mal }).success, `hoy ${String(mal)}`).toBe(false);
      for (const campo of ['ventanaDesde', 'inscripcionDesde'] as const) {
        expect(
          safeParse({ ...RESPUESTA, meses: [{ ...ENERO, [campo]: mal }, FEBRERO] }).success,
          `${campo} ${String(mal)}`,
        ).toBe(false);
      }
    }
    for (const mal of ['2026-12', '2026-13-01', '2026-02-30', '10/12/2026', '', 20261210, undefined]) {
      expect(
        safeParse({ ...RESPUESTA, meses: [{ ...ENERO, abreEl: mal }, FEBRERO] }).success,
        `abreEl ${String(mal)}`,
      ).toBe(false);
    }
    for (const mal of ['true', 1, 0, null, undefined]) {
      expect(
        safeParse({ ...RESPUESTA, meses: [{ ...ENERO, abierta: mal }, FEBRERO] }).success,
        `abierta ${String(mal)}`,
      ).toBe(false);
    }
  });

  it('exige `meses` como lista (no acepta un texto, un objeto ni null)', () => {
    const { safeParse } = esquema('aperturasInscripcionSchema');
    for (const mal of ['2027-01', null, {}, 1]) {
      expect(safeParse({ ...RESPUESTA, meses: mal }).success, JSON.stringify(mal)).toBe(false);
    }
  });
});

describe('programarAperturaSchema (criterio 24)', () => {
  it('acepta una fecha AAAA-MM-DD real y null (quitar la apertura)', () => {
    const { safeParse } = esquema('programarAperturaSchema');
    expect(safeParse({ abreEl: '2026-12-20' }).success).toBe(true);
    expect(safeParse({ abreEl: '2026-12-31' }).success).toBe(true);
    expect(safeParse({ abreEl: '2027-01-15' }).success).toBe(true);
    expect(safeParse({ abreEl: null }).success).toBe(true);
  });

  it('exige la clave `abreEl` (con una fecha o con null)', () => {
    const { safeParse } = esquema('programarAperturaSchema');
    expect(safeParse({}).success).toBe(false);
    expect(safeParse({ abreEl: undefined }).success).toBe(false);
  });

  it('rechaza una fecha que no es AAAA-MM-DD, una que no existe y valores de otro tipo', () => {
    const { safeParse } = esquema('programarAperturaSchema');
    for (const mal of [
      '2026-12',
      '2026-13-01',
      '2026-02-30',
      '2026-12-32',
      '20/12/2026',
      '2026/12/20',
      '',
      ' ',
      20261220,
      true,
      [],
      {},
    ]) {
      expect(safeParse({ abreEl: mal }).success, `abreEl ${JSON.stringify(mal)}`).toBe(false);
    }
  });

  it('es estricto: rechaza claves de más (y no acepta el mes en el cuerpo: va en la dirección)', () => {
    const { safeParse } = esquema('programarAperturaSchema');
    expect(safeParse({ abreEl: '2026-12-20', mes: '2027-01' }).success).toBe(false);
    expect(safeParse({ abreEl: null, x: 1 }).success).toBe(false);
    expect(safeParse({ abre_el: '2026-12-20' }).success).toBe(false);
  });

  it('rechaza lo que no es un objeto', () => {
    const { safeParse } = esquema('programarAperturaSchema');
    for (const mal of [null, undefined, '2026-12-20', 1, []]) {
      expect(safeParse(mal).success, JSON.stringify(mal)).toBe(false);
    }
  });
});

describe('mesesInscripcionSchema no cambia de forma (criterio 24)', () => {
  const abierto = {
    hoy: '2026-12-10',
    meses: [
      { mes: '2026-12', fechaInicio: '2026-12-10', inscripcionHasta: '2026-12-31' },
      { mes: '2027-01', fechaInicio: '2027-01-01', inscripcionHasta: '2026-12-31' },
    ],
    aperturaMesSiguiente: null,
  };

  it('acepta enero abierto por la apertura con la misma forma de siempre (hoy, meses y aperturaMesSiguiente)', () => {
    expect(esquema('mesesInscripcionSchema').safeParse(abierto).success).toBe(true);
  });

  it('sigue estricto: no acepta claves de las aperturas (inscripcionDesde, abreEl, abierta) ni en la respuesta ni en cada mes', () => {
    const { safeParse } = esquema('mesesInscripcionSchema');
    expect(safeParse({ ...abierto, abreEl: '2026-12-10' }).success).toBe(false);
    expect(safeParse({ ...abierto, meses: [{ ...abierto.meses[0], abierta: true }] }).success).toBe(false);
    expect(safeParse({ ...abierto, meses: [{ ...abierto.meses[0], inscripcionDesde: '2026-12-10' }] }).success).toBe(
      false,
    );
  });
});

describe('la matriz de permisos no suma filas (criterio 23)', () => {
  it('las aperturas usan CONFIGURAR_PLANES_HORARIOS_AFORO: solo el ADMIN, y no hay permisos nuevos de aperturas ni de inscripción anticipada', () => {
    expect(MATRIZ_PERMISOS.CONFIGURAR_PLANES_HORARIOS_AFORO).toEqual({ ADMIN: 'TODO' });
    expect(puede('ADMIN', 'CONFIGURAR_PLANES_HORARIOS_AFORO')).toBe(true);
    for (const rol of ['SECRETARIA', 'ENTRENADOR', 'ALUMNO']) {
      expect(puede(rol, 'CONFIGURAR_PLANES_HORARIOS_AFORO'), rol).toBe(false);
    }
    expect(PERMISOS.filter((permiso) => /APERTURA|ANTICIPAD/.test(permiso))).toEqual([]);
    // Historia 041a (criterio 1): la matriz suma APROBAR_PROPUESTAS (de 28 a 29).
    expect(PERMISOS).toHaveLength(29);
  });
});
