// Pruebas de la elección del archivo de k6, la suma SHA-256, la descompresión y la búsqueda del binario (spec 026, criterio 29, DT-12 y 54).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { ErrorDeGuarda } from '../../carga/lib/guardas.mjs';
import { instalarK6 } from '../../carga/instalar-k6.mjs';
import {
  archivoDeK6,
  encontrarK6,
  extraerDeTarGz,
  extraerDeZip,
  extraerEjecutable,
  mensajeDeInstalacion,
  rutaDeK6Instalado,
  sha256,
  sumaCoincide,
  sumaDeArchivo,
  VERSION_DE_K6,
  versionDeLaSalida,
  versionEsSuficiente,
} from '../../carga/lib/k6.mjs';

const BINARIO = Buffer.from('#!/bin/sh\necho "k6 v9.9.9 (falso)"\n');

/** Arma un `.tar.gz` con ustar a mano: una carpeta y un archivo normal (el relleno a 512 bytes y los dos bloques finales en cero). */
function tarGz(archivos) {
  const bloques = [];
  for (const [nombre, contenido] of Object.entries(archivos)) {
    const cabecera = Buffer.alloc(512);
    cabecera.write(nombre, 0, 'utf8');
    cabecera.write('0000755\0', 100);
    cabecera.write('0000000\0', 108);
    cabecera.write('0000000\0', 116);
    cabecera.write(`${contenido.length.toString(8).padStart(11, '0')}\0`, 124);
    cabecera.write('00000000000\0', 136);
    cabecera.write('        ', 148);
    cabecera.write('0', 156);
    cabecera.write('ustar\0', 257);
    cabecera.write('00', 263);
    let suma = 0;
    for (const byte of cabecera) suma += byte;
    cabecera.write(`${suma.toString(8).padStart(6, '0')}\0 `, 148);
    bloques.push(cabecera, contenido, Buffer.alloc((512 - (contenido.length % 512)) % 512));
  }
  bloques.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(bloques));
}

const carpetasTemporales = [];
function carpetaTemporal() {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'aqua-k6-'));
  carpetasTemporales.push(carpeta);
  return carpeta;
}
afterEach(() => {
  for (const carpeta of carpetasTemporales.splice(0)) fs.rmSync(carpeta, { recursive: true, force: true });
});

describe('archivoDeK6: el archivo por sistema y arquitectura', () => {
  it.each([
    ['linux', 'x64', 'k6-v1.8.3-linux-amd64.tar.gz', 'tar.gz', 'k6'],
    ['linux', 'arm64', 'k6-v1.8.3-linux-arm64.tar.gz', 'tar.gz', 'k6'],
    ['darwin', 'arm64', 'k6-v1.8.3-macos-arm64.zip', 'zip', 'k6'],
    ['darwin', 'x64', 'k6-v1.8.3-macos-amd64.zip', 'zip', 'k6'],
    ['win32', 'x64', 'k6-v1.8.3-windows-amd64.zip', 'zip', 'k6.exe'],
  ])('%s %s -> %s', (plataforma, arquitectura, nombre, formato, ejecutable) => {
    const archivo = archivoDeK6({ plataforma, arquitectura, version: '1.8.3' });
    expect(archivo).toMatchObject({ nombre, formato, ejecutable });
    expect(archivo.carpetaInterna).toBe(nombre.replace(/\.(tar\.gz|zip)$/, ''));
    expect(archivo.url).toBe(`https://github.com/grafana/k6/releases/download/v1.8.3/${nombre}`);
    expect(archivo.urlDeSumas).toBe('https://github.com/grafana/k6/releases/download/v1.8.3/k6-v1.8.3-checksums.txt');
  });

  it('usa la versión fijada por defecto, que es una 1.x', () => {
    expect(VERSION_DE_K6).toMatch(/^1\.\d+\.\d+$/);
    expect(archivoDeK6({ plataforma: 'linux', arquitectura: 'x64' }).nombre).toContain(`v${VERSION_DE_K6}-`);
  });

  it.each([
    ['freebsd', 'x64'],
    ['linux', 'ia32'],
    ['win32', 'ppc'],
  ])('un equipo no admitido (%s, %s) dice que no hay k6 publicado', (plataforma, arquitectura) => {
    expect(() => archivoDeK6({ plataforma, arquitectura })).toThrow(/No hay un k6 publicado/);
  });
});

describe('suma SHA-256', () => {
  const hash = sha256(BINARIO);

  it('encuentra la suma de un archivo en el archivo de sumas de la versión', () => {
    const texto = `${'a'.repeat(64)}  k6-v1.8.3-linux-arm64.tar.gz\r\n${hash.toUpperCase()}  k6-v1.8.3-linux-amd64.tar.gz\n`;
    expect(sumaDeArchivo(texto, 'k6-v1.8.3-linux-amd64.tar.gz')).toBe(hash);
    expect(sumaDeArchivo(texto, 'k6-v1.8.3-linux-arm64.tar.gz')).toBe('a'.repeat(64));
  });

  it('no confunde un archivo con otro que lo contiene, ni inventa una suma', () => {
    const texto = `${hash}  otro-k6-v1.8.3-linux-amd64.tar.gz\n${hash}  k6-v1.8.3-linux-amd64.tar.gz.sig\n`;
    expect(sumaDeArchivo(texto, 'k6-v1.8.3-linux-amd64.tar.gz')).toBeUndefined();
    expect(sumaDeArchivo('', 'x')).toBeUndefined();
  });

  it('comprueba que los bytes tienen la suma esperada', () => {
    expect(sumaCoincide(BINARIO, hash)).toBe(true);
    expect(sumaCoincide(BINARIO, ` ${hash.toUpperCase()} `)).toBe(true);
    expect(sumaCoincide(Buffer.from('otro'), hash)).toBe(false);
    expect(sumaCoincide(BINARIO, undefined)).toBe(false);
  });
});

describe('versión de k6', () => {
  it('lee la versión de la salida de k6 version', () => {
    expect(versionDeLaSalida('k6 v1.8.3 (commit/58bbfd8e48, go1.26.11, linux/amd64)\n')).toBe('1.8.3');
    expect(versionDeLaSalida('k6.exe v2.4.0 (x)')).toBe('2.4.0');
    expect(versionDeLaSalida('otra cosa')).toBeUndefined();
  });

  it.each([
    ['1.8.3', '1.0.0', true],
    ['1.0.0', '1.0.0', true],
    ['2.4.0', '1.8.3', true],
    ['0.59.0', '1.0.0', false],
    ['1.7.9', '1.8.0', false],
    ['1.8.2', '1.8.3', false],
    ['1.10.0', '1.9.0', true],
  ])('%s frente a la mínima %s: %s', (version, minima, esperado) => {
    expect(versionEsSuficiente(version, minima)).toBe(esperado);
  });

  it('el mensaje de instalación dice cómo instalar en cada sistema y menciona carga:instalar-k6', () => {
    expect(mensajeDeInstalacion('win32')).toContain('winget install k6 --source winget');
    expect(mensajeDeInstalacion('win32')).toContain('choco install k6');
    expect(mensajeDeInstalacion('darwin')).toContain('brew install k6');
    expect(mensajeDeInstalacion('linux')).toContain('Linux');
    for (const plataforma of ['win32', 'darwin', 'linux']) {
      expect(mensajeDeInstalacion(plataforma)).toContain('npm run carga:instalar-k6');
    }
  });
});

describe('encontrarK6', () => {
  it('prefiere el de .herramientas/k6 y después el del PATH', () => {
    const raiz = carpetaTemporal();
    const propio = rutaDeK6Instalado({ raiz, plataforma: 'linux' });
    const preguntas = [];
    const resultado = encontrarK6({
      raiz,
      plataforma: 'linux',
      existe: (ruta) => ruta === propio,
      preguntarVersion: (ejecutable) => {
        preguntas.push(ejecutable);
        return ejecutable === propio ? '1.8.3' : '2.0.0';
      },
    });
    expect(resultado).toMatchObject({ ejecutable: propio, version: '1.8.3', origen: path.join('.herramientas', 'k6') });
    expect(preguntas).toEqual([propio]);
  });

  it('si el de la carpeta no existe, usa el del PATH', () => {
    const resultado = encontrarK6({
      raiz: carpetaTemporal(),
      plataforma: 'linux',
      existe: () => false,
      preguntarVersion: () => '1.9.0',
    });
    expect(resultado).toMatchObject({ ejecutable: 'k6', version: '1.9.0', origen: 'PATH' });
  });

  it('si ninguno sirve (falta o es una versión menor), da el problema y cómo instalarlo', () => {
    const falta = encontrarK6({
      raiz: carpetaTemporal(),
      plataforma: 'win32',
      existe: () => false,
      preguntarVersion: () => undefined,
    });
    expect(falta.problema).toContain('No se encontró k6');
    expect(falta.problema).toContain('winget install k6');
    const vieja = encontrarK6({
      raiz: carpetaTemporal(),
      plataforma: 'darwin',
      existe: () => false,
      preguntarVersion: () => '0.50.0',
    });
    expect(vieja.problema).toContain('0.50.0');
    expect(vieja.problema).toContain('brew install k6');
  });
});

describe('descompresión con JavaScript puro', () => {
  it('extrae el ejecutable de un .tar.gz y no confunde otros archivos', () => {
    const bytes = tarGz({
      'k6-v1.8.3-linux-amd64/LICENSE': Buffer.from('licencia'),
      'k6-v1.8.3-linux-amd64/k6': BINARIO,
    });
    const archivo = archivoDeK6({ plataforma: 'linux', arquitectura: 'x64', version: '1.8.3' });
    expect(extraerEjecutable(bytes, archivo).equals(BINARIO)).toBe(true);
    expect(extraerDeTarGz(bytes, (nombre) => nombre === 'no/esta')).toBeUndefined();
  });

  it('extrae el ejecutable de un .zip, también con separadores de Windows', () => {
    const bytes = Buffer.from(
      zipSync({ 'k6-v1.8.3-windows-amd64/k6.exe': BINARIO, 'k6-v1.8.3-windows-amd64/README.md': Buffer.from('x') }),
    );
    const archivo = archivoDeK6({ plataforma: 'win32', arquitectura: 'x64', version: '1.8.3' });
    expect(extraerEjecutable(bytes, archivo).equals(BINARIO)).toBe(true);
    expect(extraerDeZip(bytes, () => false)).toBeUndefined();
  });

  it('un archivo sin el ejecutable es un error', () => {
    const archivo = archivoDeK6({ plataforma: 'linux', arquitectura: 'x64', version: '1.8.3' });
    expect(() => extraerEjecutable(tarGz({ 'k6-v1.8.3-linux-amd64/otro': BINARIO }), archivo)).toThrow(/no trae k6/);
  });
});

describe('instalarK6 (con descarga simulada)', () => {
  function descargaSimulada({ bytesDelArchivo, sumaPublicada }) {
    const archivo = archivoDeK6({ plataforma: 'linux', arquitectura: 'x64', version: '1.8.3' });
    const pedidos = [];
    const descargar = async (url) => {
      pedidos.push(url);
      if (url === archivo.urlDeSumas)
        return Buffer.from(`${sumaPublicada ?? sha256(bytesDelArchivo)}  ${archivo.nombre}\n`);
      if (url === archivo.url) return bytesDelArchivo;
      throw new Error(`URL inesperada: ${url}`);
    };
    return { descargar, pedidos };
  }

  it('descarga, comprueba la suma, descomprime y deja el binario ejecutable en .herramientas/k6', async () => {
    const raiz = carpetaTemporal();
    const bytes = tarGz({ 'k6-v1.8.3-linux-amd64/k6': BINARIO });
    const { descargar, pedidos } = descargaSimulada({ bytesDelArchivo: bytes });
    const resultado = await instalarK6({
      raiz,
      plataforma: 'linux',
      arquitectura: 'x64',
      version: '1.8.3',
      descargar,
      preguntarVersion: () => '1.8.3',
    });
    const destino = path.join(raiz, '.herramientas', 'k6', 'k6');
    expect(resultado).toEqual({ ruta: destino, version: '1.8.3' });
    expect(fs.readFileSync(destino).equals(BINARIO)).toBe(true);
    if (process.platform !== 'win32') expect(fs.statSync(destino).mode & 0o111).not.toBe(0);
    expect(pedidos).toHaveLength(2);
    expect(fs.readdirSync(path.dirname(destino))).toEqual(['k6']);
  });

  it('si la suma no coincide, termina con la guarda (código 2) y no deja nada en disco', async () => {
    const raiz = carpetaTemporal();
    const bytes = tarGz({ 'k6-v1.8.3-linux-amd64/k6': BINARIO });
    const { descargar } = descargaSimulada({ bytesDelArchivo: bytes, sumaPublicada: 'b'.repeat(64) });
    const resultado = instalarK6({ raiz, plataforma: 'linux', arquitectura: 'x64', version: '1.8.3', descargar });
    await expect(resultado).rejects.toBeInstanceOf(ErrorDeGuarda);
    await expect(resultado).rejects.toMatchObject({ codigoDeSalida: 2 });
    await expect(resultado).rejects.toThrow(/no coincide/);
    expect(fs.existsSync(path.join(raiz, '.herramientas'))).toBe(false);
  });

  it('si el archivo de sumas no trae el archivo, no instala nada', async () => {
    const raiz = carpetaTemporal();
    const descargar = async () => Buffer.from(`${'c'.repeat(64)}  otro.zip\n`);
    await expect(
      instalarK6({ raiz, plataforma: 'linux', arquitectura: 'x64', version: '1.8.3', descargar }),
    ).rejects.toThrow(/no trae k6-v1.8.3-linux-amd64.tar.gz/);
    expect(fs.existsSync(path.join(raiz, '.herramientas'))).toBe(false);
  });
});
