import { describe, expect, it } from 'vitest';
import {
  actualizarDescuentoSchema,
  aplicarDescuentoSchema,
  crearDescuentoSchema,
  descuentoAplicadoSchema,
  esValorDeDescuento,
} from './index';

// Esquemas de la 015 que no cubre la prueba protegida (criterios 6, 9, 21 y 32): el alta, la edición, la aplicación en recepción y el descuento aplicado.

const alta = {
  codigo: ' verano-10 ',
  tipo: 'PORCENTAJE',
  valor: '10',
  fechaInicio: '2026-01-01',
  fechaFin: '2026-12-31',
  usosMaximos: 100,
  usosPorAlumno: null,
  planIds: null,
};

describe('crearDescuentoSchema', () => {
  it('normaliza el código y deja activo y descripcion como opcionales', () => {
    const resultado = crearDescuentoSchema.safeParse(alta);

    expect(resultado.success).toBe(true);
    expect(resultado.data?.codigo).toBe('VERANO10');
    expect(resultado.data?.activo).toBeUndefined();
  });

  it.each([
    ['un porcentaje de 0', { valor: '0' }, 'valor'],
    ['un porcentaje de 100', { valor: '100' }, 'valor'],
    ['un porcentaje con decimales', { valor: '10.50' }, 'valor'],
    ['un porcentaje con un solo decimal (10.0)', { valor: '10.0' }, 'valor'],
    ['un porcentaje de 100.00', { valor: '100.00' }, 'valor'],
    ['un monto fijo de 0.00', { tipo: 'MONTO_FIJO', valor: '0.00' }, 'valor'],
    ['un monto fijo con tres decimales', { tipo: 'MONTO_FIJO', valor: '5.001' }, 'valor'],
    ['fechaFin anterior a fechaInicio', { fechaInicio: '2026-12-01', fechaFin: '2026-11-30' }, 'fechaFin'],
    ['un año fuera de 2000 a 2100', { fechaFin: '2101-01-01' }, 'fechaFin'],
    ['un código de 21 caracteres', { codigo: 'ABCDEFGHIJ01234567890' }, 'codigo'],
    [
      'planIds repetidos',
      { planIds: ['3f2b8c1e-5d4a-4b6c-8e7f-9a0b1c2d3e4f', '3F2B8C1E-5D4A-4B6C-8E7F-9A0B1C2D3E4F'] },
      'planIds',
    ],
    ['un campo de más', { creadoPor: 'x' }, 'creadoPor'],
  ])('rechaza %s en el campo %s', (_nombre, cambios, campo) => {
    const resultado = crearDescuentoSchema.safeParse({ ...alta, ...cambios });

    expect(resultado.success).toBe(false);
    expect(
      resultado.error?.issues.some(
        (problema) =>
          String(problema.path[0]) === campo ||
          (problema.code === 'unrecognized_keys' && problema.keys.includes(campo)),
      ),
    ).toBe(true);
  });

  it('acepta un porcentaje entero escrito con .00 (DT-47) y lo conserva tal cual para que la API lo guarde como entero', () => {
    for (const valor of ['10.00', '1.00', '99.00']) {
      const resultado = crearDescuentoSchema.safeParse({ ...alta, valor });

      expect(resultado.success, valor).toBe(true);
      expect(Number(resultado.data?.valor), valor).toBe(Number(valor.slice(0, -3)));
    }
  });

  it('acepta los límites: 1 y 99 %, S/ 0.01 y S/ 99999.99', () => {
    for (const [tipo, valor] of [
      ['PORCENTAJE', '1'],
      ['PORCENTAJE', '99'],
      ['MONTO_FIJO', '0.01'],
      ['MONTO_FIJO', '99999.99'],
    ] as const) {
      expect(crearDescuentoSchema.safeParse({ ...alta, tipo, valor }).success, `${tipo} ${valor}`).toBe(true);
    }
  });
});

describe('actualizarDescuentoSchema', () => {
  it('acepta un cuerpo vacío y rechaza el código por campo de más', () => {
    expect(actualizarDescuentoSchema.safeParse({}).success).toBe(true);
    expect(actualizarDescuentoSchema.safeParse({ codigo: 'OTRO1234' }).success).toBe(false);
  });

  it('cambiar el tipo exige el valor, y el valor se comprueba contra el tipo del cuerpo', () => {
    expect(actualizarDescuentoSchema.safeParse({ tipo: 'PORCENTAJE' }).success).toBe(false);
    expect(actualizarDescuentoSchema.safeParse({ tipo: 'PORCENTAJE', valor: '25' }).success).toBe(true);
    expect(actualizarDescuentoSchema.safeParse({ tipo: 'PORCENTAJE', valor: '25.50' }).success).toBe(false);
    expect(actualizarDescuentoSchema.safeParse({ tipo: 'PORCENTAJE', valor: '25.00' }).success).toBe(true);
    expect(actualizarDescuentoSchema.safeParse({ tipo: 'PORCENTAJE', valor: '25.0' }).success).toBe(false);
  });

  it('permite quitar la descripción con null', () => {
    expect(actualizarDescuentoSchema.safeParse({ descripcion: null }).success).toBe(true);
  });
});

describe('esValorDeDescuento', () => {
  it('un porcentaje es un entero de 1 a 99 y un monto fijo un monto de dos decimales', () => {
    expect(esValorDeDescuento('PORCENTAJE', '99')).toBe(true);
    expect(esValorDeDescuento('PORCENTAJE', '100')).toBe(false);
    expect(esValorDeDescuento('PORCENTAJE', '10.00')).toBe(true);
    expect(esValorDeDescuento('PORCENTAJE', '99.00')).toBe(true);
    expect(esValorDeDescuento('PORCENTAJE', '10.0')).toBe(false);
    expect(esValorDeDescuento('PORCENTAJE', '10.50')).toBe(false);
    expect(esValorDeDescuento('PORCENTAJE', '0.00')).toBe(false);
    expect(esValorDeDescuento('MONTO_FIJO', '20.5')).toBe(true);
    expect(esValorDeDescuento('MONTO_FIJO', '0')).toBe(false);
  });
});

describe('aplicarDescuentoSchema y descuentoAplicadoSchema', () => {
  it('aplicar es estricto: solo { codigo } de 1 a 40 caracteres', () => {
    expect(aplicarDescuentoSchema.safeParse({ codigo: 'verano 10' }).success).toBe(true);
    expect(aplicarDescuentoSchema.safeParse({ codigo: 'x', otro: 1 }).success).toBe(false);
    expect(aplicarDescuentoSchema.safeParse({}).success).toBe(false);
  });

  it('el descuento aplicado lleva sus seis claves y acepta el porcentaje con o sin decimales', () => {
    const base = {
      codigo: 'VERANO10',
      tipo: 'PORCENTAJE',
      totalSinDescuento: '42.00',
      montoDescontado: '4.00',
      total: '38.00',
    };

    expect(descuentoAplicadoSchema.safeParse({ ...base, valor: '10' }).success).toBe(true);
    expect(descuentoAplicadoSchema.safeParse({ ...base, valor: '10.00' }).success).toBe(true);
    expect(descuentoAplicadoSchema.safeParse({ ...base, valor: '10', id: 'x' }).success).toBe(false);
    expect(descuentoAplicadoSchema.safeParse({ ...base, valor: '10', total: '38' }).success).toBe(false);
  });
});
