// Pruebas del dimensionamiento (spec 026, criterio 49): las cuentas del plan y la sección del informe.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { tamanosMediosDelAlmacen } from '../../carga/dimensionar.mjs';
import {
  archivosPorAnioMb,
  cpuPorPeticionMs,
  demandaPorSegundo,
  dimensionar,
  FACTOR_DE_DEMANDA,
  ramComercial,
  seccionDeDimensionamiento,
  vcpuDeLaApi,
} from '../../carga/lib/dimensionamiento.mjs';

const entrada = {
  mixto: { peticiones: 1200, segundos: 600 },
  mixtoX3: { cpuMediaPct: 30, segundos: 600, peticiones: 3600 },
  subidas: { rssMaximaMb: 600 },
  estres: { capacidad: 20 },
  pool: 10,
  base: { tamano12MesesMb: 800, crecimientoPorAnioMb: 800 },
  archivos: { tamanoFoto: 300_000, tamanoComprobante: 250_000, tamanoMultimedia: 400_000 },
};

describe('las cuentas', () => {
  it('la demanda es la de la corrida por segundo, por el factor de ráfagas', () => {
    expect(demandaPorSegundo({ peticiones: 1200, segundos: 600 })).toBeCloseTo(2 * FACTOR_DE_DEMANDA);
    expect(() => demandaPorSegundo({ peticiones: 10, segundos: 0 })).toThrow();
  });

  it('el CPU por petición es el CPU medio por la duración entre las peticiones', () => {
    // 30 % de un núcleo durante 600 s = 180 s de CPU entre 3 600 peticiones = 50 ms
    expect(cpuPorPeticionMs({ cpuMediaPct: 30, segundos: 600, peticiones: 3600 })).toBeCloseTo(50);
    expect(() => cpuPorPeticionMs({ cpuMediaPct: 30, segundos: 600, peticiones: 0 })).toThrow();
  });

  it('los vCPU son ceil(D × c × margen / 0,6), al menos 1', () => {
    expect(vcpuDeLaApi({ demanda: 6, cpuMs: 50, margen: 2 })).toBe(1);
    expect(vcpuDeLaApi({ demanda: 60, cpuMs: 50, margen: 5 })).toBe(25);
    expect(vcpuDeLaApi({ demanda: 0.001, cpuMs: 1, margen: 2 })).toBe(1);
  });

  it('la RAM se redondea al tamaño comercial siguiente', () => {
    expect(ramComercial(500)).toBe(512);
    expect(ramComercial(513)).toBe(1024);
    expect(ramComercial(70_000)).toBeGreaterThanOrEqual(70_000);
  });

  it('los archivos por año salen del perfil y de los tamaños medios', () => {
    // 12 × (100 × 300 000 + 1 320 × 250 000 + 2 000 × 400 000) bytes
    const esperado = (12 * (100 * 300_000 + 1320 * 250_000 + 2000 * 400_000)) / (1024 * 1024);
    expect(
      archivosPorAnioMb({ tamanoFoto: 300_000, tamanoComprobante: 250_000, tamanoMultimedia: 400_000 }),
    ).toBeCloseTo(esperado);
  });
});

describe('dimensionar', () => {
  const r = dimensionar(entrada);

  it('da la memoria y PostgreSQL del plan', () => {
    expect(r.ramApiMb).toBe(780);
    expect(r.ramPostgresMb).toBe(456);
    expect(r.perfiles.recomendado.postgres.conexiones).toBe(15);
    // 800 MB × 3 años × 2 = 4 800 MB = 4,7 GB
    expect(r.perfiles.minimo.postgres.discoGb).toBeCloseTo(4.7, 1);
    expect(r.perfiles.minimo.api.ramMb).toBe(2048);
    expect(r.perfiles.minimo.postgres.ramMb).toBe(1024);
  });

  it('el recomendado tiene al menos los vCPU del mínimo y más margen', () => {
    expect(r.perfiles.recomendado.api.vcpu).toBeGreaterThanOrEqual(r.perfiles.minimo.api.vcpu);
    expect(r.perfiles.minimo.margenReal).toBeGreaterThanOrEqual(2);
    expect(r.perfiles.recomendado.margenReal).toBeGreaterThanOrEqual(5);
  });

  it('compara la capacidad del estrés con ×5', () => {
    expect(r.cumpleX5).toBe(true);
    expect(dimensionar({ ...entrada, estres: { capacidad: 3 } }).cumpleX5).toBe(false);
    expect(dimensionar({ ...entrada, estres: { capacidad: null } }).cumpleX5).toBe(false);
  });
});

describe('seccionDeDimensionamiento', () => {
  it('lleva el método, los dos perfiles y no elige proveedor', () => {
    const texto = seccionDeDimensionamiento(dimensionar(entrada));
    expect(texto).toContain('## Dimensionamiento');
    expect(texto).toContain('Mínimo (margen ×2)');
    expect(texto).toContain('Recomendado (margen ×5)');
    expect(texto).toContain('No elige proveedor');
    expect(texto).toContain('×20 del perfil');
  });

  it('avisa si el estrés no llegó a ×5', () => {
    const texto = seccionDeDimensionamiento(dimensionar({ ...entrada, estres: { capacidad: 3 } }));
    expect(texto).toContain('no llega a ×5');
  });
});

describe('tamanosMediosDelAlmacen', () => {
  it('promedia por el prefijo del nombre y usa un valor por defecto si falta un tipo', () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'almacen-'));
    try {
      fs.mkdirSync(path.join(carpeta, 'a', 'b'), { recursive: true });
      fs.writeFileSync(path.join(carpeta, 'a', 'foto-1.jpg'), Buffer.alloc(100));
      fs.writeFileSync(path.join(carpeta, 'a', 'b', 'foto-2.jpg'), Buffer.alloc(300));
      fs.writeFileSync(path.join(carpeta, 'a', 'comprobante-1.jpg'), Buffer.alloc(50));
      const t = tamanosMediosDelAlmacen(carpeta);
      expect(t.tamanoFoto).toBe(200);
      expect(t.tamanoComprobante).toBe(50);
      expect(t.tamanoMultimedia).toBeGreaterThan(0);
    } finally {
      fs.rmSync(carpeta, { recursive: true, force: true });
    }
  });
});
