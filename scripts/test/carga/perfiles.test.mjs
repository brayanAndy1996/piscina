// Pruebas del catálogo de escenarios del lanzador (spec 026, criterio 22).
import { describe, expect, it } from 'vitest';
import { buscarEscenario, ESCENARIOS, ESCENARIOS_DE_LA_026B, multiplicadorDe } from '../../carga/lib/perfiles.mjs';

describe('buscarEscenario', () => {
  it('encuentra los escenarios de la 026a y su script de k6', () => {
    for (const nombre of ['qr-nominal', 'qr-pico', 'qr-spike', 'salud']) {
      const r = buscarEscenario(nombre);
      expect(r.escenario).toBeDefined();
      expect(r.escenario.archivo).toMatch(/\.js$/);
    }
    expect(ESCENARIOS['qr-pico'].usaQr).toBe(true);
    expect(ESCENARIOS.salud.usaQr).toBe(false);
  });

  it('distingue un escenario de la 026b de un nombre mal escrito', () => {
    expect(buscarEscenario(ESCENARIOS_DE_LA_026B[0]).problema).toContain('026b');
    expect(buscarEscenario('qr-nomial').problema).toContain('No existe');
    expect(buscarEscenario(undefined).problema).toContain('Indica el escenario');
  });
});

describe('multiplicadorDe', () => {
  it('qr-pico es ×3 por defecto y los demás ×1', () => {
    expect(multiplicadorDe(ESCENARIOS['qr-pico'], undefined)).toBe(3);
    for (const nombre of ['qr-nominal', 'qr-spike', 'salud'])
      expect(multiplicadorDe(ESCENARIOS[nombre], undefined)).toBe(1);
  });

  it('lo que pide --multiplicador manda sobre el del escenario', () => {
    expect(multiplicadorDe(ESCENARIOS['qr-pico'], '2')).toBe(2);
    expect(multiplicadorDe(ESCENARIOS['qr-nominal'], '1.5')).toBe(1.5);
  });

  it('solo los escenarios que simulan muchos clientes necesitan IPs: ninguno de la 026a', () => {
    expect(Object.values(ESCENARIOS).filter((e) => e.necesitaIps)).toEqual([]);
  });
});
