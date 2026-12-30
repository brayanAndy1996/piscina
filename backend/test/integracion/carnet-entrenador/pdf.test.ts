// spec: 047-carnets (pruebas protegidas)
import { randomBytes, randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { OPCIONES_QR } from '@aquagestion/contratos';
import QRCode from 'qrcode';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  apareceEnPdf,
  type AppCarnet,
  carnetDe,
  fijarQr,
  flujosDelPdf,
  GeneradorDeCarnetDePrueba,
  PDF_FALSO,
  pdfSinFlujos,
  rutaCarnet,
  rutaCarnetPdf,
} from '../../utilidades/escenario-carnet';
import { pngSolido, sembrarLogo } from '../../utilidades/escenario-logo';
import { extraerTextoPdf, leerInfoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import { type Escenario035, regenerar, sembrarAlumno, sembrarBase } from '../asistencia-entrenadores/utilidades';
import {
  carnetEntrenadorDe,
  codigoDe,
  crearApp047,
  type Escenario047,
  instantanea047,
  prepararEscenario047,
  RUTA_MI_CARNET_ENTRENADOR,
  RUTA_MI_CARNET_ENTRENADOR_PDF,
  rutaCarnetEntrenador,
  rutaCarnetEntrenadorPdf,
  sembrarFoto,
  sesiones,
} from './utilidades';

// Criterios 15 y 16 (críticos; D-44.4, RN-06, 008a criterio 11): las dos rutas del PDF del entrenador, con las mismas protecciones que las del alumno, y, en
// los PDF de los dos, ni nombres, DNI, ids o token en los metadatos, ni el token ni `AQ1:`/`AQE1:` en ningún flujo; el QR dibujado es el de la pantalla en
// ese momento, con `OPCIONES_QR`.

describe('las rutas del PDF del carnet del entrenador (criterio 15)', () => {
  const delEntrenador = new GeneradorDeCarnetDePrueba();
  const delAlumno = new GeneradorDeCarnetDePrueba();
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047({ generadorEntrenador: delEntrenador, generadorAlumno: delAlumno });
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
    for (const generador of [delEntrenador, delAlumno]) {
      generador.modo = 'falso';
      generador.llamadas.length = 0;
      generador.transaccionesAbiertas.length = 0;
    }
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const propio = () => ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: sesiones(ctx, esc).e1 });
  const delPersonal = (rol: 'admin' | 'secretaria' = 'secretaria', id = esc.e1.id) =>
    ctx.http.get(rutaCarnetEntrenadorPdf(id), { cookie: sesiones(ctx, esc)[rol] });
  const enPantalla = async (id = esc.e1.id) =>
    carnetEntrenadorDe(await ctx.http.get(rutaCarnetEntrenador(id), { cookie: sesiones(ctx, esc).secretaria }));
  const logoRecibido = () => delEntrenador.llamadas.at(-1)?.['logo'];

  it('criterio 15: el entrenador y el personal reciben 200 application/pdf, attachment carnet.pdf y no-store', async () => {
    for (const respuesta of [await propio(), await delPersonal('secretaria'), await delPersonal('admin')]) {
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.headers.get('content-type')).toBe('application/pdf');
      expect(respuesta.headers.get('content-disposition')).toBe('attachment; filename="carnet.pdf"');
      expect(respuesta.cacheControl).toBe('no-store');
      expect(respuesta.cuerpo.equals(PDF_FALSO)).toBe(true);
    }
    expect(delEntrenador.llamadas).toHaveLength(3);
    expect(delAlumno.llamadas).toEqual([]);
  });

  it('criterio 15: el generador recibe el carnet de la pantalla, su QR y los datos ya leídos, sin ninguna transacción abierta', async () => {
    await sembrarFoto(ctx, esc.A.id, esc.e1.id);
    const carnet = await enPantalla();
    expect(carnet.foto).not.toBeNull();

    await propio();
    await delPersonal();

    expect(delEntrenador.llamadas).toHaveLength(2);
    for (const llamada of delEntrenador.llamadas) {
      expect(llamada['carnet']).toEqual(carnet);
      expect(llamada['contenidoQr']).toBe(carnet.qr?.contenido);
      expect(llamada['contenidoQr']).toBe(esc.qr.e1);
      expect(llamada['logo'], 'sin logo').toBeFalsy();
    }
    expect(delEntrenador.transaccionesAbiertas).toEqual([0, 0]);
  });

  it('criterio 15: cada uno recibe en el PDF su carnet y su QR, no el de otro', async () => {
    const cookies = sesiones(ctx, esc);

    await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.e2 });
    await delPersonal('admin', esc.e1.id);
    await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.e1B });

    expect([0, 1, 2].map((i) => delEntrenador.contenidoRecibido(i))).toEqual([esc.qr.e2, esc.qr.e1, esc.qr.e1B]);
    expect(delEntrenador.llamadas.map((l) => (l['carnet'] as { entrenador: { id: string } }).entrenador.id)).toEqual([
      esc.e2.id,
      esc.e1.id,
      esc.e1B.id,
    ]);
  });

  it('criterio 15: el logo es el de la academia de la sesión', async () => {
    const logoA = await sembrarLogo(ctx.raiz, esc.A.id, { png: await pngSolido(120, 80) });
    const logoB = await sembrarLogo(ctx.raiz, esc.B.id, { png: await pngSolido(80, 80, { r: 0, g: 90, b: 200 }) });

    await delPersonal();
    expect((logoRecibido() as Buffer).equals(logoA.png)).toBe(true);
    await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: sesiones(ctx, esc).e1B });
    expect((logoRecibido() as Buffer).equals(logoB.png)).toBe(true);
  });

  it('criterio 15: después de regenerar el QR, el PDF lleva el contenido nuevo de la pantalla', async () => {
    const regenerado = await regenerar(ctx, sesiones(ctx, esc).secretaria, esc.e1.id);
    expect(regenerado.status, regenerado.texto.slice(0, 300)).toBeLessThan(300);
    const carnet = await enPantalla();
    expect(carnet.qr?.contenido).not.toBe(esc.qr.e1);

    await propio();

    expect(delEntrenador.contenidoRecibido()).toBe(carnet.qr?.contenido);
  });

  it.each(['rechaza', 'lanza'] as const)(
    'criterio 15: si el generador %s, 500 ERROR_INTERNO sin filtrar nada y nada cambia',
    async (modo) => {
      await sembrarFoto(ctx, esc.A.id, esc.e1.id);
      const antes = await instantanea047(ctx, esc);
      delEntrenador.modo = modo;

      for (const respuesta of [await propio(), await delPersonal()]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([500, 'ERROR_INTERNO']);
        expect(respuesta.headers.get('content-disposition')).toBeNull();
        expect(respuesta.cacheControl).toBe('no-store');
        for (const secreto of ['Falla simulada', esc.e1.dni, 'AQE1:', 'Quispe']) {
          expect(respuesta.texto).not.toContain(secreto);
        }
      }

      expect(await instantanea047(ctx, esc)).toBe(antes);
      delEntrenador.modo = 'falso';
      expect((await propio()).status).toBe(200);
    },
  );

  it('criterio 15: descargar no escribe ni audita', async () => {
    const antes = await instantanea047(ctx, esc);

    expect((await propio()).status).toBe(200);
    expect((await delPersonal()).status).toBe(200);

    expect(await instantanea047(ctx, esc)).toBe(antes);
  });

  it('criterio 15: un rechazo (401, 403 o 404) no llega a ningún generador', async () => {
    const cookies = sesiones(ctx, esc);
    const respuestas = [
      await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF),
      await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id)),
      await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.secretaria }),
      await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: cookies.e1 }),
      await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: cookies.alumno }),
      await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1B.id), { cookie: cookies.secretaria }),
      await ctx.http.get(rutaCarnetEntrenadorPdf(randomUUID()), { cookie: cookies.admin }),
    ];

    expect(respuestas.map((r) => r.status)).toEqual([401, 401, 403, 403, 403, 404, 404]);
    expect(delEntrenador.llamadas).toEqual([]);
    expect(delAlumno.llamadas).toEqual([]);
  });

  it('criterio 15: el PDF del alumno sigue usando su generador, con su QR', async () => {
    const { alumnoId } = await sembrarAlumno(esc, [esc.c1.id]);
    const token = randomBytes(32).toString('base64url');
    await fijarQr(esc.A.id, alumnoId, { token });

    const respuesta = await ctx.http.get(rutaCarnetPdf(alumnoId), { cookie: sesiones(ctx, esc).secretaria });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(delAlumno.contenidoRecibido()).toBe(`AQ1:${token}`);
    expect(delEntrenador.llamadas).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Con los generadores reales (criterio 16)
// ---------------------------------------------------------------------------------------------------------------------

/** Las imágenes del PDF como su ancho, alto y el primer canal de cada píxel (0 a 255). */
function imagenesDelPdf(pdf: Buffer): { ancho: number; alto: number; pixel: (x: number, y: number) => number }[] {
  const texto = pdf.toString('latin1');
  const objetos = new Map<string, { diccionario: string; flujo: Buffer | null }>();
  const patron = /(?:^|[\r\n])(\d+) 0 obj\b/g;
  for (let m = patron.exec(texto); m !== null; m = patron.exec(texto)) {
    const inicio = m.index + m[0].length;
    const fin = texto.indexOf('endobj', inicio);
    const marca = texto.indexOf('stream', inicio);
    if (marca === -1 || marca > fin) {
      objetos.set(m[1] as string, { diccionario: texto.slice(inicio, fin), flujo: null });
      continue;
    }
    let desde = marca + 'stream'.length;
    if (texto.startsWith('\r\n', desde)) desde += 2;
    else if (texto.startsWith('\n', desde)) desde += 1;
    const hasta = texto.indexOf('endstream', desde);
    objetos.set(m[1] as string, { diccionario: texto.slice(inicio, marca), flujo: pdf.subarray(desde, hasta) });
    patron.lastIndex = hasta;
  }
  const imagenes = [];
  for (const { diccionario, flujo } of objetos.values()) {
    if (!flujo || !/\/Subtype\s*\/Image/.test(diccionario)) continue;
    const numero = (nombre: string, en = diccionario) => Number(new RegExp(`/${nombre}\\s+(\\d+)`).exec(en)?.[1]);
    const ancho = numero('Width');
    const alto = numero('Height');
    const bits = numero('BitsPerComponent');
    const canales = /\/DeviceRGB/.test(diccionario) ? 3 : /\/DeviceGray/.test(diccionario) ? 1 : 0;
    if (canales === 0 || /\/DCTDecode|\/Indexed/.test(diccionario) || (bits !== 8 && bits !== 1)) continue;
    const referencia = /\/DecodeParms\s+(\d+)\s+0\s+R/.exec(diccionario)?.[1];
    const parametros = referencia ? (objetos.get(referencia)?.diccionario ?? '') : diccionario;
    let datos = inflateSync(flujo.subarray(0, numero('Length') || flujo.length));
    const porFila = Math.ceil((ancho * canales * bits) / 8);
    if (numero('Predictor', parametros) >= 10) {
      // Filtros de PNG: un byte de filtro por fila.
      const salto = Math.max(1, (canales * bits) / 8);
      const claro = Buffer.alloc(porFila * alto);
      for (let y = 0; y < alto; y++) {
        const filtro = datos[y * (porFila + 1)] as number;
        for (let x = 0; x < porFila; x++) {
          const a = x >= salto ? (claro[y * porFila + x - salto] as number) : 0;
          const b = y > 0 ? (claro[(y - 1) * porFila + x] as number) : 0;
          const c = x >= salto && y > 0 ? (claro[(y - 1) * porFila + x - salto] as number) : 0;
          const p = a + b - c;
          const paeth =
            Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
              ? a
              : Math.abs(p - b) <= Math.abs(p - c)
                ? b
                : c;
          const suma = [0, a, b, (a + b) >> 1, paeth][filtro] as number;
          claro[y * porFila + x] = ((datos[y * (porFila + 1) + 1 + x] as number) + suma) & 0xff;
        }
      }
      datos = claro;
    }
    const pixel = (x: number, y: number): number => {
      if (bits === 8) return datos[y * porFila + x * canales] as number;
      return ((datos[y * porFila + (x >> 3)] as number) >> (7 - (x & 7))) & 1 ? 255 : 0;
    };
    imagenes.push({ ancho, alto, pixel });
  }
  return imagenes;
}

/** `true` si alguna imagen del PDF es el QR de `contenido` con las opciones de `OPCIONES_QR` (nivel de corrección y margen), negro sobre blanco. */
function dibujaElQr(pdf: Buffer, contenido: string): boolean {
  const { modules } = QRCode.create(contenido, { errorCorrectionLevel: OPCIONES_QR.errorCorrectionLevel });
  const margen = OPCIONES_QR.margin;
  const lado = modules.size + 2 * margen;
  return imagenesDelPdf(pdf).some(({ ancho, alto, pixel }) => {
    if (ancho !== alto || ancho < lado) return false;
    const centro = (i: number) => Math.floor(((i + 0.5) * ancho) / lado);
    for (let fila = 0; fila < lado; fila++) {
      for (let columna = 0; columna < lado; columna++) {
        const dentro = [fila - margen, columna - margen].every((i) => i >= 0 && i < modules.size);
        const oscuro = dentro && modules.data[(fila - margen) * modules.size + (columna - margen)] === 1;
        if (pixel(centro(columna), centro(fila)) < 128 !== oscuro) return false;
      }
    }
    return true;
  });
}

interface Persona {
  textos: string[];
  token: string;
}

/** Los metadatos no llevan nada de la persona y el token no está como texto en ninguna parte. */
function comprobarSinSecretos(pdf: Buffer, persona: Persona): void {
  expect(tieneFormaDePdf(pdf)).toBe(true);
  const metadatos = pdfSinFlujos(pdf);
  const info = JSON.stringify(leerInfoPdf(pdf));
  for (const secreto of [...persona.textos, persona.token, 'AQ1:', 'AQE1:']) {
    expect(apareceEnPdf(metadatos, secreto), `los metadatos llevan ${secreto}`).toBe(false);
    expect(info.toLowerCase(), `la información del documento lleva ${secreto}`).not.toContain(secreto.toLowerCase());
  }
  const flujos = flujosDelPdf(pdf);
  expect(flujos.length).toBeGreaterThan(0);
  const crudo = pdf.toString('latin1');
  for (const secreto of [persona.token, 'AQ1:', 'AQE1:']) {
    for (const contenido of [crudo, ...flujos]) {
      expect(apareceEnPdf(contenido, secreto), `el PDF lleva ${secreto} como texto`).toBe(false);
    }
    expect(extraerTextoPdf(pdf).texto).not.toContain(secreto);
  }
}

describe('el PDF real del alumno no lleva el token como texto y dibuja su QR (criterio 16)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearApp047();
  });
  beforeEach(async () => {
    // A propósito no exige nada de la 047a: esto ya se cumple y el dibujo nuevo tiene que seguir cumpliéndolo.
    ctx.vaciarAlmacen();
    esc = await sembrarBase({ conAlumnos: false });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it.each([false, true])('criterio 16: PDF del alumno (con logo: %s)', async (conLogo) => {
    const { alumnoId } = await sembrarAlumno(esc, [esc.c1.id]);
    const token = randomBytes(32).toString('base64url');
    await fijarQr(esc.A.id, alumnoId, { token });
    if (conLogo) await sembrarLogo(ctx.raiz, esc.A.id);
    const { secretaria } = sesiones(ctx, esc);
    const carnet = carnetDe(await ctx.http.get(rutaCarnet(alumnoId), { cookie: secretaria }));

    const respuesta = await ctx.http.get(rutaCarnetPdf(alumnoId), { cookie: secretaria });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const { nombres, apellidos, dni, id } = carnet.alumno;
    // Control: el texto del PDF se puede leer (si no, las búsquedas de abajo no comprobarían nada).
    expect(extraerTextoPdf(respuesta.cuerpo).texto).toContain(dni);
    comprobarSinSecretos(respuesta.cuerpo, { textos: [nombres, apellidos, dni, id, esc.A.id], token });
    expect(carnet.qr?.contenido).toBe(`AQ1:${token}`);
    expect(dibujaElQr(respuesta.cuerpo, `AQ1:${token}`), 'el QR dibujado es el de la pantalla').toBe(true);
  });
});

describe('el PDF real del entrenador no lleva el token como texto y dibuja su QR (criterios 15 y 16)', () => {
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047();
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it.each([
    ['sin foto ni logo', false, false],
    ['con foto y logo', true, true],
  ] as const)('criterio 16: PDF del entrenador %s, propio y del personal', async (_nombre, conFoto, conLogo) => {
    if (conFoto) await sembrarFoto(ctx, esc.A.id, esc.e1.id);
    if (conLogo) await sembrarLogo(ctx.raiz, esc.A.id);
    const cookies = sesiones(ctx, esc);
    const carnet = carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: cookies.e1 }));
    const token = (carnet.qr?.contenido ?? '').slice('AQE1:'.length);
    expect(token).toHaveLength(43);
    const { nombres, apellidos, dni, id } = carnet.entrenador;

    for (const respuesta of [
      await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.e1 }),
      await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: cookies.secretaria }),
    ]) {
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.headers.get('content-disposition')).toBe('attachment; filename="carnet.pdf"');
      expect(extraerTextoPdf(respuesta.cuerpo).texto).toContain(dni);
      comprobarSinSecretos(respuesta.cuerpo, { textos: [nombres, apellidos, dni, id, esc.A.id], token });
      expect(dibujaElQr(respuesta.cuerpo, `AQE1:${token}`), 'el QR dibujado es el de la pantalla').toBe(true);
    }
  });

  it('criterio 16: después de regenerar, el PDF dibuja el QR nuevo y no el anterior', async () => {
    const { secretaria } = sesiones(ctx, esc);
    const regenerado = await regenerar(ctx, secretaria, esc.e1.id);
    expect(regenerado.status, regenerado.texto.slice(0, 300)).toBeLessThan(300);
    const carnet = carnetEntrenadorDe(await ctx.http.get(rutaCarnetEntrenador(esc.e1.id), { cookie: secretaria }));

    const respuesta = await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: secretaria });

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(dibujaElQr(respuesta.cuerpo, carnet.qr?.contenido ?? '')).toBe(true);
    expect(dibujaElQr(respuesta.cuerpo, esc.qr.e1), 'no queda el QR anterior').toBe(false);
  });
});
