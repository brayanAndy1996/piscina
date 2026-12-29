import { describe, expect, it } from 'vitest';
import { celularParaWhatsApp } from './celular';

// Lote 037b, criterio 5.3 (D-43, P2): el teléfono de la academia sirve para el WhatsApp solo si es un celular.
describe('celularParaWhatsApp', () => {
  it.each([
    '987654321',
    '987 654 321',
    '987-654-321',
    '(987) 654-321',
    '+51 987654321',
    '+51987654321',
    '51 987 654 321',
    '(+51) 987 654 321',
  ])('«%s» es el celular 987654321', (telefono) => {
    expect(celularParaWhatsApp(telefono)).toBe('987654321');
  });

  it.each([
    '(01) 445-5667',
    '01 4455667',
    '4455667',
    '+51 1 4455667',
    '51 4455667',
    '887654321',
    '98765432',
    '9876543210',
    '+52 987654321',
    '0051 987654321',
    '987654321 / 955512345',
    '987.654.321',
    'Llamar al 987654321',
    '',
  ])('«%s» no es un celular', (telefono) => {
    expect(celularParaWhatsApp(telefono)).toBeNull();
  });

  it('sin teléfono es null', () => {
    expect(celularParaWhatsApp(null)).toBeNull();
    expect(celularParaWhatsApp(undefined)).toBeNull();
  });
});
