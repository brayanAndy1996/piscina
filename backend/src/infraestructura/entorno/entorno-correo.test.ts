import { describe, expect, it } from 'vitest';
import { ErrorEntorno, validarEntorno, VALORES_DE_CORREO_PROVEEDOR } from './index';

const BASE = {
  DATABASE_URL_APP: 'postgresql://aquagestion_app:clave-inventada@localhost:5432/aquagestion',
  JWT_SECRETO: 'secreto-de-prueba-largo-con-muchos-caracteres-distintos-9876',
};

function problemas(env: Record<string, string | undefined>): readonly string[] {
  try {
    validarEntorno(env);
  } catch (error) {
    if (error instanceof ErrorEntorno) return error.problemas;
    throw error;
  }
  throw new Error('Se esperaba un ErrorEntorno');
}

describe('CORREO_PROVEEDOR (spec 028, criterios 1 a 3)', () => {
  it('los valores permitidos son ninguno y simulado', () => {
    expect([...VALORES_DE_CORREO_PROVEEDOR]).toEqual(['ninguno', 'simulado']);
  });

  it('sin la variable, el valor por defecto es ninguno (sin NODE_ENV, en desarrollo y en producción)', () => {
    expect(validarEntorno(BASE).CORREO_PROVEEDOR).toBe('ninguno');
    expect(validarEntorno({ ...BASE, NODE_ENV: 'development' }).CORREO_PROVEEDOR).toBe('ninguno');
    expect(validarEntorno({ ...BASE, NODE_ENV: 'production' }).CORREO_PROVEEDOR).toBe('ninguno');
  });

  it('con NODE_ENV=test, el valor por defecto es simulado', () => {
    expect(validarEntorno({ ...BASE, NODE_ENV: 'test' }).CORREO_PROVEEDOR).toBe('simulado');
  });

  it('una variable en blanco cuenta como ausente', () => {
    expect(validarEntorno({ ...BASE, CORREO_PROVEEDOR: '   ' }).CORREO_PROVEEDOR).toBe('ninguno');
    expect(validarEntorno({ ...BASE, NODE_ENV: 'test', CORREO_PROVEEDOR: '' }).CORREO_PROVEEDOR).toBe('simulado');
  });

  it('un valor explícito manda sobre el de NODE_ENV, con recorte de espacios', () => {
    expect(validarEntorno({ ...BASE, NODE_ENV: 'test', CORREO_PROVEEDOR: 'ninguno' }).CORREO_PROVEEDOR).toBe('ninguno');
    expect(validarEntorno({ ...BASE, CORREO_PROVEEDOR: ' simulado ' }).CORREO_PROVEEDOR).toBe('simulado');
    expect(validarEntorno({ ...BASE, NODE_ENV: 'development', CORREO_PROVEEDOR: 'simulado' }).CORREO_PROVEEDOR).toBe(
      'simulado',
    );
    expect(validarEntorno({ ...BASE, NODE_ENV: 'production', CORREO_PROVEEDOR: 'ninguno' }).CORREO_PROVEEDOR).toBe(
      'ninguno',
    );
  });

  it.each(['Simulado', 'NINGUNO', 'resend-xyz', 'proveedor-raro'])(
    'el valor %s es inválido: nombra la variable, los valores permitidos y no repite el valor',
    (valor) => {
      const lista = problemas({ ...BASE, CORREO_PROVEEDOR: valor });
      expect(lista).toEqual(['La variable CORREO_PROVEEDOR debe ser ninguno o simulado.']);
      expect(lista.join('\n')).not.toContain(valor);
    },
  );

  it('simulado está prohibido con NODE_ENV=production, sin repetir el valor', () => {
    const lista = problemas({ ...BASE, NODE_ENV: 'production', CORREO_PROVEEDOR: 'simulado' });
    expect(lista).toEqual(['La variable CORREO_PROVEEDOR no puede ser simulado en producción.']);
  });

  it('el problema de CORREO_PROVEEDOR se suma a los demás', () => {
    const lista = problemas({ ...BASE, PUERTO_API: 'x', CORREO_PROVEEDOR: 'otro' });
    expect(lista).toHaveLength(2);
  });
});
