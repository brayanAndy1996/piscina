import type { Multimedia } from '@aquagestion/contratos';
import { describe, expect, it } from 'vitest';
import { nombreDeFoto, rutasEnElZip } from './descarga';

// Lote 037, criterios 8.1 y 8.2: los nombres de los archivos descargados.

const foto = (subidaEn: string, mes = subidaEn.slice(0, 7)): Multimedia => ({
  id: 'f1111111-1111-4111-8111-111111111111',
  mes,
  tipo: 'FOTO',
  ancho: 100,
  alto: 100,
  subidaEn,
  subidoPor: { nombres: 'Ernesto', apellidos: 'Valdivia Soto' },
});

describe('nombres de las fotos descargadas', () => {
  it('usa la fecha y la hora de Lima, también cuando en UTC ya es otro día y otro mes', () => {
    expect(nombreDeFoto('2026-12-01T04:05:00.000Z')).toBe('foto-2026-11-30-2305.jpg');
    expect(nombreDeFoto('2027-01-01T05:00:00.000Z')).toBe('foto-2027-01-01-0000.jpg');
  });

  it('en el ZIP van por mes y las del mismo minuto llevan -2 y -3', () => {
    const misma = '2026-11-20T15:00:00.000Z';
    expect(rutasEnElZip([foto(misma), foto(misma), foto('2026-11-20T15:00:40.000Z')])).toEqual([
      '2026-11/foto-2026-11-20-1000.jpg',
      '2026-11/foto-2026-11-20-1000-2.jpg',
      '2026-11/foto-2026-11-20-1000-3.jpg',
    ]);
  });
});
