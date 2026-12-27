// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { ThrottlerStorage } from '@nestjs/throttler';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALMACEN_ARCHIVOS } from '../../../src/infraestructura/almacen-archivos/index';
import { escucharAplicacion } from '../../utilidades/carreras';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { borrarDirectorio, metadatosDe } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { AHORA_033, textoDeCelda } from '../../utilidades/reportes';
import { crearAppConReloj } from '../../utilidades/usuarios';
import {
  abrirCaja044,
  abrirLibro044,
  type AlmacenVigilado,
  color,
  crearAlmacenVigilado,
  exigirRutasDe044,
  filaDeOperacion,
  halladosEnElZip,
  entradasDelZip,
  imagen,
  type ImagenEnCelda,
  imagenesDeFila,
  type InscripcionSembrada,
  type Libro044,
  MARCA_DE_METADATOS,
  mismoColor,
  reporteDe,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
  textoDeFilaDeOperacion,
} from './utilidades';

// Criterio 11 (crítico; P10): cada fila lleva su voucher (el del pago confirmado) y su foto (la actual del alumno), dentro del archivo y en su fila; sin foto, «Sin foto»;
// una imagen que falta o no se puede leer dice «No disponible», deja un aviso en el registro solo con la academia y el tipo del error, y no impide la descarga. El voucher
// se reduce a 1 200 píxeles de lado mayor y la foto a 300, sin metadatos. En la respuesta JSON no hay imágenes ni enlaces: solo `conFoto`.

const almacenSinLimites = {
  increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

describe('044: las imágenes de cada fila (criterio 11)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let app: NestExpressApplication;
  let cerrar: () => Promise<void>;
  let base: string;
  let almacen: AlmacenVigilado;
  let e: EscenarioPagos;
  let cookie: string;
  let completa: InscripcionSembrada;
  let vertical: InscripcionSembrada;
  let sinFoto: InscripcionSembrada;
  let sinVoucher: InscripcionSembrada;
  let fotoRota: InscripcionSembrada;
  let nada: InscripcionSembrada;

  beforeAll(async () => {
    almacen = await crearAlmacenVigilado();
    ({ app } = await crearAppConReloj(AHORA_033, {
      nivelRegistro: 'warn',
      destinoRegistro: destino,
      ajustar: (constructor) =>
        constructor
          .overrideProvider(ThrottlerStorage)
          .useValue(almacenSinLimites)
          .overrideProvider(ALMACEN_ARCHIVOS)
          .useValue(almacen),
    }));
    const escuchando = await escucharAplicacion(app);
    cerrar = () => escuchando.cerrar();
    base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;

    e = await crearEscenarioDePagos();
    cookie = cookiesDePagos(e, AHORA_033).admin;
    const caja = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    const claveSinArchivo = (tipo: string) => `academias/${e.A.id}/${tipo}/falta-044.jpg`;
    const claveRota = `academias/${e.A.id}/alumnos/rota/foto-044.jpg`;
    const claveVoucherRoto = `academias/${e.A.id}/pagos/roto/comprobante-044.jpg`;
    await almacen.sembrar(e.A.id, claveRota, Buffer.from('esto no es una imagen'));
    await almacen.sembrar(e.A.id, claveVoucherRoto, Buffer.from('tampoco esto'));
    [completa, vertical, sinFoto, sinVoucher, fotoRota, nada] = (await sembrarInscripciones(
      { academiaId: e.A.id, planId: e.plan.id },
      [
        { caja, voucher: await imagen(0, 2000, 1000), foto: await imagen(1, 800, 600) },
        { caja, voucher: await imagen(2, 900, 1800), foto: await imagen(3, 600, 900) },
        { caja, voucher: await imagen(4) },
        { caja, claveVoucher: claveSinArchivo('pagos'), foto: await imagen(5) },
        { caja, voucher: await imagen(6), claveFoto: claveRota },
        { caja, claveVoucher: claveVoucherRoto, claveFoto: claveSinArchivo('alumnos') },
      ],
      almacen,
    )) as [
      InscripcionSembrada,
      InscripcionSembrada,
      InscripcionSembrada,
      InscripcionSembrada,
      InscripcionSembrada,
      InscripcionSembrada,
    ];
  });
  beforeEach(() => {
    exigirRutasDe044(app);
    almacen.restablecer();
    lineas.length = 0;
  });
  afterAll(async () => {
    await cerrar?.();
    if (almacen) borrarDirectorio(almacen.raiz);
  });

  async function pedir(ruta: string) {
    const respuesta = await fetch(`${base}${ruta}`, { headers: { cookie } });
    const cuerpo = Buffer.from(await respuesta.arrayBuffer());
    const texto = cuerpo.toString('utf8');
    const esJson = (respuesta.headers.get('content-type') ?? '').includes('application/json');
    const body = esJson ? (JSON.parse(texto) as Record<string, unknown>) : null;
    return { status: respuesta.status, texto, cuerpo, body };
  }
  async function excel(): Promise<{ libro: Libro044; cuerpo: Buffer }> {
    const respuesta = await pedir(rutaXlsx());
    return { libro: await abrirLibro044(respuesta), cuerpo: respuesta.cuerpo };
  }
  const deLaFila = (libro: Libro044, s: InscripcionSembrada): Promise<ImagenEnCelda[]> =>
    imagenesDeFila(libro, filaDeOperacion(libro.hoja, s.numeroOperacion));
  const conColor = (imagenes: ImagenEnCelda[], indice: number): ImagenEnCelda => {
    const halladas = imagenes.filter((i) => mismoColor(i.color, color(indice)));
    expect(halladas, `la imagen de color ${indice}`).toHaveLength(1);
    return halladas[0] as ImagenEnCelda;
  };
  const noDisponibles = (libro: Libro044, s: InscripcionSembrada): number =>
    textoDeFilaDeOperacion(libro.hoja, s.numeroOperacion).split('No disponible').length - 1;

  it('criterio 11: cada fila lleva su voucher y su foto, cada uno en su columna, y el archivo no trae ninguna imagen de más', async () => {
    const { libro } = await excel();

    expect(libro.hoja.getImages()).toHaveLength(7);
    const primera = await deLaFila(libro, completa);
    const segunda = await deLaFila(libro, vertical);
    expect([primera.length, segunda.length]).toEqual([2, 2]);
    const columnaDeVoucher = conColor(primera, 0).columna;
    const columnaDeFoto = conColor(primera, 1).columna;
    expect(columnaDeVoucher).not.toBe(columnaDeFoto);
    expect(conColor(segunda, 2).columna).toBe(columnaDeVoucher);
    expect(conColor(segunda, 3).columna).toBe(columnaDeFoto);
    expect(conColor(await deLaFila(libro, sinFoto), 4).columna).toBe(columnaDeVoucher);
    expect(conColor(await deLaFila(libro, sinVoucher), 5).columna).toBe(columnaDeFoto);
    expect(conColor(await deLaFila(libro, fotoRota), 6).columna).toBe(columnaDeVoucher);
    const primeraFilaDeDatos = Math.min(
      ...[completa, vertical].map((s) => filaDeOperacion(libro.hoja, s.numeroOperacion)),
    );
    const titulos = (columna: number) =>
      Array.from({ length: primeraFilaDeDatos - 1 }, (_, i) =>
        textoDeCelda(libro.hoja.getCell(i + 1, columna).value),
      ).join(' | ');
    expect(titulos(columnaDeVoucher)).toMatch(/voucher|comprobante/i);
    expect(titulos(columnaDeFoto)).toMatch(/foto/i);
  });

  it('criterio 11: el voucher se reduce a 1 200 píxeles de lado mayor y la foto a 300, sin deformarse y sin metadatos', async () => {
    const { libro, cuerpo } = await excel();

    const primera = await deLaFila(libro, completa);
    const segunda = await deLaFila(libro, vertical);
    const medidas = (i: ImagenEnCelda) => [i.ancho, i.alto];
    expect(medidas(conColor(primera, 0))).toEqual([1200, 600]);
    expect(medidas(conColor(primera, 1))).toEqual([300, 225]);
    expect(medidas(conColor(segunda, 2))).toEqual([600, 1200]);
    expect(medidas(conColor(segunda, 3))).toEqual([200, 300]);
    for (const una of [...primera, ...segunda]) {
      const datos = await metadatosDe(una.contenido);
      expect([datos.exif, datos.xmp, datos.iptc, datos.icc]).toEqual([undefined, undefined, undefined, undefined]);
    }
    expect(halladosEnElZip(await entradasDelZip(cuerpo), [MARCA_DE_METADATOS])).toEqual([]);
  });

  it('criterio 11: sin foto dice «Sin foto»; una imagen que falta o no se puede leer dice «No disponible», y la descarga sale igual', async () => {
    const { libro } = await excel();

    expect(textoDeFilaDeOperacion(libro.hoja, sinFoto.numeroOperacion)).toContain('Sin foto');
    expect(noDisponibles(libro, sinFoto)).toBe(0);
    expect(noDisponibles(libro, completa)).toBe(0);
    expect(noDisponibles(libro, sinVoucher)).toBe(1);
    expect(noDisponibles(libro, fotoRota)).toBe(1);
    expect(noDisponibles(libro, nada)).toBe(2);
    expect(await deLaFila(libro, nada)).toEqual([]);
    for (const s of [sinVoucher, fotoRota, nada])
      expect(textoDeFilaDeOperacion(libro.hoja, s.numeroOperacion)).not.toContain('Sin foto');
    expect(almacen.lecturas.every((l) => l.academiaId === e.A.id)).toBe(true);
  });

  it('criterio 11: cada imagen que falla deja un aviso solo con la academia y el tipo del error: sin claves, rutas ni datos de la persona', async () => {
    await excel();
    const avisos = () =>
      lineas
        .map((linea) => JSON.parse(linea) as { level: number; academiaId?: string; error?: { tipo?: unknown } })
        .filter((linea) => linea.level === 40 && linea.academiaId !== undefined);
    await esperarHasta(() => avisos().length >= 4);

    expect(avisos().length).toBeGreaterThanOrEqual(4);
    for (const aviso of avisos()) {
      expect(aviso.academiaId).toBe(e.A.id);
      expect(typeof aviso.error?.tipo).toBe('string');
    }
    const registro = lineas.join('\n');
    const prohibidos = [
      almacen.raiz,
      'academias/',
      'falta-044',
      ...[completa, sinVoucher, fotoRota, nada].flatMap((s) => [s.dni, s.alumnoId, s.pagoId]),
    ];
    expect(prohibidos.filter((valor) => registro.includes(valor))).toEqual([]);
  });

  it('criterio 11: la respuesta JSON no lleva imágenes ni enlaces, solo «conFoto», y no lee ningún archivo', async () => {
    const respuesta = await pedir(rutaJson());

    const reporte = reporteDe(respuesta);
    const conFoto = new Map(reporte.inscripciones.map((f) => [f.numeroOperacion, f.conFoto]));
    expect(conFoto.get(completa.numeroOperacion)).toBe(true);
    expect(conFoto.get(sinFoto.numeroOperacion)).toBe(false);
    expect(respuesta.texto).not.toMatch(/data:|base64|academias\/|\.jpg|https?:\/\/|\/api\//);
    expect(almacen.lecturas).toEqual([]);
  });
});
