// Pruebas del dimensionamiento (spec 026, criterio 49): las cuentas del plan y la sección del informe.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { principal, tamanosMediosDelAlmacen } from '../../carga/dimensionar.mjs';
import {
  archivosPorAnioMb,
  clasificarArchivoDelAlmacen,
  cpuPorPeticionMs,
  demandaPorSegundo,
  dimensionar,
  CAPACIDAD_MINIMA_DEL_ESTRES,
  cumpleElMargenDeCapacidad,
  FACTOR_DE_DEMANDA,
  MARGEN_MINIMO_DE_CAPACIDAD,
  ramComercial,
  seccionDeDimensionamiento,
  tamanoDeLaBaseDe12Meses,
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

  it('compara la capacidad del estrés con el margen del plan: capacidad ÷ demanda ×3 ≥ 5 (×15 del perfil)', () => {
    expect(r.cumpleX5).toBe(true);
    expect(dimensionar({ ...entrada, estres: { capacidad: 3 } }).cumpleX5).toBe(false);
    expect(dimensionar({ ...entrada, estres: { capacidad: null } }).cumpleX5).toBe(false);
    // La lectura laxa (capacidad ≥ ×5 del perfil) ya no vale: ×10 es 3,3 veces la demanda ×3.
    expect(dimensionar({ ...entrada, estres: { capacidad: 5 } }).cumpleX5).toBe(false);
    expect(dimensionar({ ...entrada, estres: { capacidad: 10 } }).cumpleX5).toBe(false);
    expect(dimensionar({ ...entrada, estres: { capacidad: 14 } }).cumpleX5).toBe(false);
    expect(dimensionar({ ...entrada, estres: { capacidad: 15 } }).cumpleX5).toBe(true);
    expect(dimensionar({ ...entrada, estres: { capacidad: 40 } }).cumpleX5).toBe(true);
  });

  it('cumpleElMargenDeCapacidad: 5 veces la demanda ×3, o sea ×15 del perfil', () => {
    expect(MARGEN_MINIMO_DE_CAPACIDAD).toBe(5);
    expect(CAPACIDAD_MINIMA_DEL_ESTRES).toBe(15);
    expect(cumpleElMargenDeCapacidad(15)).toBe(true);
    expect(cumpleElMargenDeCapacidad(10)).toBe(false);
    expect(cumpleElMargenDeCapacidad(null)).toBe(false);
    expect(cumpleElMargenDeCapacidad(undefined)).toBe(false);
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

  it('avisa si el estrés no llegó a 5 veces la demanda ×3 (×15 del perfil), también con ×10, que cumplía la lectura laxa', () => {
    for (const capacidad of [3, 10]) {
      const texto = seccionDeDimensionamiento(dimensionar({ ...entrada, estres: { capacidad } }));
      expect(texto).toContain('no llega a 5 veces la demanda ×3 (×15 del perfil)');
      expect(texto).toContain('no validado por la medición');
    }
    const bien = seccionDeDimensionamiento(dimensionar({ ...entrada, estres: { capacidad: 40 } }));
    expect(bien).toContain('13.3 veces la demanda ×3');
    expect(bien).toContain('el perfil recomendado está respaldado por la medición');
  });
});

describe('clasificarArchivoDelAlmacen', () => {
  it('clasifica por la ruta real de cada tipo de archivo, con / o con \\', () => {
    const id = '0b1c2d3e-0000-4000-8000-000000000001';
    expect(clasificarArchivoDelAlmacen(`academias/${id}/alumnos/${id}/foto-${id}.jpg`)).toBe('foto');
    expect(clasificarArchivoDelAlmacen(`academias/${id}/alumnos/${id}/multimedia/foto-abc.jpg`)).toBe('multimedia');
    expect(clasificarArchivoDelAlmacen(`academias/${id}/alumnos/${id}/multimedia/miniatura-abc.jpg`)).toBe('miniatura');
    expect(clasificarArchivoDelAlmacen(`academias/${id}/pagos/${id}/comprobante-${id}.jpg`)).toBe('comprobante');
    expect(clasificarArchivoDelAlmacen(`academias\\${id}\\pagos\\${id}\\comprobante-${id}.jpg`)).toBe('comprobante');
    expect(clasificarArchivoDelAlmacen('academias/x/otra-cosa.txt')).toBeNull();
  });

  it('las fotos de multimedia no cuentan como fotos del alumno ni las miniaturas como multimedia', () => {
    expect(clasificarArchivoDelAlmacen('academias/a/alumnos/b/multimedia/foto-1.jpg')).not.toBe('foto');
    expect(clasificarArchivoDelAlmacen('academias/a/alumnos/b/multimedia/miniatura-1.jpg')).not.toBe('multimedia');
  });
});

describe('tamanosMediosDelAlmacen', () => {
  const escribir = (carpeta, relativa, bytes) => {
    const ruta = path.join(carpeta, ...relativa.split('/'));
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.writeFileSync(ruta, Buffer.alloc(bytes));
  };

  it('promedia por la ruta real: foto, comprobante y multimedia con su miniatura', () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'almacen-'));
    try {
      escribir(carpeta, 'academias/a/alumnos/1/foto-x.jpg', 100);
      escribir(carpeta, 'academias/a/alumnos/2/foto-y.jpg', 300);
      escribir(carpeta, 'academias/a/pagos/1/comprobante-x.jpg', 50);
      escribir(carpeta, 'academias/a/alumnos/1/multimedia/foto-m1.jpg', 1000);
      escribir(carpeta, 'academias/a/alumnos/1/multimedia/miniatura-m1.jpg', 10);
      const t = tamanosMediosDelAlmacen(carpeta);
      expect(t.tamanoFoto).toBe(200);
      expect(t.tamanoComprobante).toBe(50);
      expect(t.tamanoMultimedia).toBe(1010);
      expect(t.sinMedir).toEqual([]);
      expect(t.archivos).toEqual({ foto: 2, comprobante: 1, multimedia: 1, miniatura: 1 });
    } finally {
      fs.rmSync(carpeta, { recursive: true, force: true });
    }
  });

  it('un tipo que no está en el almacén usa el valor por defecto y se anota como sin medir', () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'almacen-'));
    try {
      escribir(carpeta, 'academias/a/alumnos/1/foto-x.jpg', 100);
      const t = tamanosMediosDelAlmacen(carpeta);
      expect(t.tamanoFoto).toBe(100);
      expect(t.sinMedir.sort()).toEqual(['comprobante', 'miniatura', 'multimedia']);
      expect(t.tamanoComprobante).toBeGreaterThan(0);
    } finally {
      fs.rmSync(carpeta, { recursive: true, force: true });
    }
  });
});

describe('tamanoDeLaBaseDe12Meses', () => {
  const informe = (meses, mb) => ({ parametros: { mesesDeHistoria: meses }, postgres: { tamanoInicialMb: mb } });

  it('toma el tamaño inicial de la primera corrida sembrada con 12 meses o más', () => {
    expect(
      tamanoDeLaBaseDe12Meses([
        { nombre: 'subidas', informe: informe(2, 40) },
        { nombre: 'estrés', informe: informe(12, 800) },
      ]),
    ).toEqual({ mb: 800, de: 'estrés' });
  });

  it('si ninguna corrida es de 12 meses (o no tiene el dato de PostgreSQL) no lo inventa', () => {
    expect(tamanoDeLaBaseDe12Meses([{ nombre: 'subidas', informe: informe(2, 40) }])).toBeNull();
    expect(
      tamanoDeLaBaseDe12Meses([{ nombre: 'x', informe: { parametros: { mesesDeHistoria: 12 }, postgres: null } }]),
    ).toBeNull();
  });
});

describe('la sección, rotulada', () => {
  it('dice que la hora pico va comprimida en 10 minutos, da la demanda comprimida y la real, y el supuesto de PostgreSQL', () => {
    const resultado = dimensionar(entrada);
    // 1 200 peticiones en 600 s = 2 por segundo, por 3 = 6 comprimida; la hora real la reparte en 60 minutos: 6 / 6 = 1.
    expect(resultado.demandaPorSegundo).toBe(6);
    expect(resultado.demandaRealPorSegundo).toBe(1);
    const texto = seccionDeDimensionamiento(resultado);
    expect(texto).toContain('comprimida en 10 minutos');
    expect(texto).toContain('hora real (60 minutos)');
    expect(texto).toContain('ceil(vCPU de la API ÷ 2)');
  });

  it('con el estrés en ×5 o más el perfil recomendado está validado; con menos, lo dice', () => {
    const bien = dimensionar(entrada);
    expect(bien.cumpleX5).toBe(true);
    expect(bien.perfiles.recomendado.nota).toBeNull();
    const mal = dimensionar({ ...entrada, estres: { capacidad: 3 } });
    expect(mal.cumpleX5).toBe(false);
    expect(mal.perfiles.recomendado.nota).toContain('no validado por la medición');
    const texto = seccionDeDimensionamiento(mal);
    expect(texto).toContain('Recomendado (margen ×5), no validado por el estrés');
    expect(texto).toContain('no validado por la medición');
    expect(seccionDeDimensionamiento(bien)).not.toContain('no validado');
  });

  it('con el estrés sin ningún escalón que cumpla, no está validado', () => {
    expect(dimensionar({ ...entrada, estres: { capacidad: null } }).cumpleX5).toBe(false);
  });
});

describe('criterio 4: carga:dimensionar nunca corre con NODE_ENV=production', () => {
  it.each(['production', 'PRODUCTION', ' Production '])(
    'termina con código 2 y no lee nada con NODE_ENV=%j',
    (valor) => {
      const errores = [];
      const original = console.error;
      console.error = (...datos) => errores.push(datos.join(' '));
      try {
        expect(principal(['--mixto', 'no-existe'], { NODE_ENV: valor })).toBe(2);
      } finally {
        console.error = original;
      }
      expect(errores.join('\n')).toContain('NODE_ENV=production');
    },
  );

  it('con otro NODE_ENV la guarda deja pasar (falla después, por los argumentos)', () => {
    const errores = [];
    const original = console.error;
    console.error = (...datos) => errores.push(datos.join(' '));
    try {
      expect(principal([], { NODE_ENV: 'development' })).toBe(2);
    } finally {
      console.error = original;
    }
    expect(errores.join('\n')).toContain('Falta --mixto');
    expect(errores.join('\n')).not.toContain('NODE_ENV=production');
  });
});
