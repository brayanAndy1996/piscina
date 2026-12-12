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

  it('encuentra los escenarios de la 026b y su script de k6 (salvo tareas, que no usa k6)', () => {
    for (const nombre of ESCENARIOS_DE_LA_026B) {
      const r = buscarEscenario(nombre);
      expect(r.escenario, nombre).toBeDefined();
      expect(r.escenario.entrega).toBe('026b');
      if (r.escenario.sinK6) expect(r.escenario.archivo).toBe('');
      else expect(r.escenario.archivo).toMatch(/\.js$/);
    }
    expect(ESCENARIOS.tareas.sinK6).toBe(true);
  });

  it('un nombre mal escrito no existe y el nombre heredado de Object no es un escenario', () => {
    expect(buscarEscenario('qr-nomial').problema).toContain('No existe');
    expect(buscarEscenario('constructor').problema).toContain('No existe');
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

  it('solo los escenarios que simulan muchos clientes necesitan IPs: ninguno de la 026a ni misma-ip', () => {
    const conIps = Object.entries(ESCENARIOS)
      .filter(([, e]) => e.necesitaIps)
      .map(([nombre]) => nombre)
      .sort();
    expect(conIps).toEqual([
      'estres',
      'ingreso-masivo',
      'inscripciones',
      'mixto-pico',
      'paneles',
      'resistencia',
      'subidas',
    ]);
    expect(ESCENARIOS['misma-ip'].necesitaIps).toBe(false);
  });

  it('los escenarios que gastan la siembra la marcan y los que cambian de ritmo traen sus minutos', () => {
    for (const nombre of [
      'cobros',
      'inscripciones',
      'ingreso-masivo',
      'mixto-pico',
      'resistencia',
      'estres',
      'subidas',
      'tareas',
    ])
      expect(ESCENARIOS[nombre].gastaSiembra, nombre).toBe(true);
    expect(ESCENARIOS.resistencia.minutos).toBe(30);
    expect(multiplicadorDe(ESCENARIOS.resistencia, undefined)).toBe(2);
    expect(ESCENARIOS.estres.minutos).toBe(2);
  });
});
