// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apareceEnPdf, flujosDelPdf, pdfSinFlujos, rutaCarnet, rutaCarnetPdf } from '../../utilidades/escenario-carnet';
import { sembrarLogo } from '../../utilidades/escenario-logo';
import { extraerTextoPdf, leerInfoPdf, tieneFormaDePdf } from '../../utilidades/pdf';
import { crearUsuario, type Escenario035 } from '../asistencia-entrenadores/utilidades';
import { jpegDeColor, rutaCarnetEntrenador, sembrarFoto } from '../carnet-entrenador/utilidades';
import { celdaDe, esElQr, imagenesDeCelda, jpegDeImagen, leerGeometria, textoDeCelda } from './geometria-pdf';
import {
  AHORA,
  type AlumnoSembrado,
  type AppLote,
  bytesDeData,
  color,
  type Color,
  contexto,
  crearApp047b,
  enA,
  GeneradorDeCarnetsEspia,
  idDeTarjeta,
  medirImagen,
  mismoColor,
  prepararEscenario047b,
  RUTA_PDF,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 34 (crítico; D-44.4, D-44.9, RNF-05): cada tarjeta del lote lleva lo mismo que el PDF individual de esa persona en el mismo instante.

interface Persona {
  id: string;
  tipo: 'ALUMNO' | 'ENTRENADOR';
  nombres: string;
  apellidos: string;
  dni: string;
  tono: Color;
  contenidoQr: string;
}

interface Mundo {
  alumnos: AlumnoSembrado[];
  personas: Persona[];
}

/** Tres alumnos y dos entrenadores, cada uno con una foto de otro color y su propio QR. */
async function sembrarCinco(ctx: AppLote, esc: Escenario035): Promise<Mundo> {
  const nombres = [
    ['Ana', 'Alvarez Ruiz'],
    ['Bruno', 'Benitez Soto'],
    ['Carla', 'Cabrera Luna'],
  ] as const;
  const alumnos = await sembrarAlumnos(
    ctx,
    enA(esc),
    await Promise.all(
      nombres.map(async ([n, a], i) => ({
        nombres: n,
        apellidos: a,
        telefono: `98765432${i}`,
        foto: await jpegDeColor(600, 720, color(i)),
      })),
    ),
  );
  await sembrarFoto(ctx, esc.A.id, esc.e1.id, color(3));
  await sembrarFoto(ctx, esc.A.id, esc.e2.id, color(4));
  const personas: Persona[] = [
    ...alumnos.map((a, i): Persona => ({ ...a, tipo: 'ALUMNO', tono: color(i), contenidoQr: a.contenidoQr as string })),
    { ...esc.e2, tipo: 'ENTRENADOR', tono: color(4), contenidoQr: esc.qr.e2 },
    { ...esc.e1, tipo: 'ENTRENADOR', tono: color(3), contenidoQr: esc.qr.e1 },
  ];
  return { alumnos, personas };
}

describe('cada carnet del lote, el de su persona: con el generador reemplazado (criterio 34)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;
  let mundo: Mundo;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
    mundo = await sembrarCinco(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  async function descargar() {
    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    return generador.ultima();
  }

  it('criterio 34: dato por dato, lo mismo que el carnet individual de cada persona, con su foto y su QR', async () => {
    const { secretaria } = sesiones(ctx, esc);
    const datos = await descargar();

    expect(datos.tarjetas.map(idDeTarjeta)).toEqual(mundo.personas.map((p) => p.id));
    for (const [i, persona] of mundo.personas.entries()) {
      const tarjeta = datos.tarjetas[i]!;
      expect(Object.keys(tarjeta).sort()).toEqual(['carnet', 'contenidoQr', 'tipo']);
      expect(tarjeta.tipo).toBe(persona.tipo);
      const individual = await ctx.get(
        persona.tipo === 'ALUMNO' ? rutaCarnet(persona.id) : rutaCarnetEntrenador(persona.id),
        secretaria,
      );
      expect(individual.status, contexto(individual)).toBe(200);
      const carnet = individual.body as unknown as { foto: string; qr: { contenido: string } };

      expect({ ...tarjeta.carnet, foto: 'x' }).toEqual({ ...carnet, foto: 'x' });
      expect(tarjeta.contenidoQr).toBe(carnet.qr.contenido);
      expect(tarjeta.contenidoQr).toBe(persona.contenidoQr);

      const foto = await medirImagen(bytesDeData(tarjeta.carnet.foto as string));
      expect(mismoColor(foto.color, persona.tono), `la foto de ${persona.apellidos}`).toBe(true);
      expect(Math.max(foto.ancho, foto.alto), 'reducida a 300 píxeles (DT-5)').toBe(300);
    }
  });

  it('criterio 34: nada fuera de los datos del carnet: ni apoderado, teléfono, ficha, monto ni claves de archivo', async () => {
    const datos = await descargar();

    expect(Object.keys(datos).filter((k) => !['tarjetas', 'generadoEn', 'logo', 'colores'].includes(k))).toEqual([]);
    expect(datos.generadoEn).toEqual(AHORA);
    const texto = JSON.stringify(datos.tarjetas);
    for (const prohibido of [
      ...mundo.alumnos.map((a) => a.telefono),
      ...mundo.alumnos.map((a) => a.claveFoto as string),
      esc.planA.id,
      esc.A.id,
      '120.00',
      '2012-05-20',
    ]) {
      expect(texto).not.toContain(prohibido);
    }
  });

  it('criterio 34: el lote sale con el mismo plan y horario que el individual aunque haya dos mensualidades', async () => {
    const [doble] = await sembrarAlumnos(ctx, enA(esc), [
      {
        apellidos: 'Delgado Paz',
        meses: [
          { anio: 2027, mes: 1 },
          { anio: 2027, mes: 2 },
        ],
      },
    ]);
    const datos = await descargar();
    const individual = await ctx.get(rutaCarnet(doble!.id), sesiones(ctx, esc).secretaria);

    const tarjeta = datos.tarjetas.find((t) => idDeTarjeta(t) === doble!.id);

    expect(tarjeta?.carnet).toEqual(individual.body);
  });
});

describe('cada carnet del lote, el de su persona: en el PDF real (criterios 34 y 16)', () => {
  let ctx: AppLote;
  let esc: Escenario035;
  let mundo: Mundo;

  beforeAll(async () => {
    ctx = await crearApp047b();
  });
  beforeEach(async () => {
    esc = await prepararEscenario047b(ctx);
    mundo = await sembrarCinco(ctx, esc);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  async function descargar(): Promise<Buffer> {
    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    expect(tieneFormaDePdf(respuesta.cuerpo)).toBe(true);
    return respuesta.cuerpo;
  }

  it.each([false, true])(
    'criterio 34: junto a cada DNI están su nombre, su foto y su QR, y solo los suyos (con logo: %s)',
    async (conLogo) => {
      if (conLogo) await sembrarLogo(ctx.raiz, esc.A.id);
      const { paginas, objetos } = leerGeometria(await descargar());

      for (const persona of mundo.personas) {
        const sitio = paginas[0]!.textos.find((t) => t.texto.includes(persona.dni));
        expect(sitio, `el DNI de ${persona.apellidos} está en la primera hoja`).toBeDefined();
        const celda = celdaDe(sitio!);
        expect(celda).not.toBeNull();
        const texto = textoDeCelda(paginas[0]!, celda!);
        expect(texto).toContain(persona.apellidos.split(' ')[0]);
        for (const otra of mundo.personas) {
          if (otra.id !== persona.id) expect(texto, 'el DNI de otro en su tarjeta').not.toContain(otra.dni);
        }

        const imagenes = imagenesDeCelda(paginas[0]!, celda!);
        const fotos = imagenes.map((i) => jpegDeImagen(objetos, i)).filter((b): b is Buffer => b !== null);
        expect(fotos, `una sola foto en la tarjeta de ${persona.apellidos}`).toHaveLength(1);
        expect(mismoColor((await medirImagen(fotos[0]!)).color, persona.tono), `la foto de ${persona.apellidos}`).toBe(
          true,
        );
        const qr = imagenes.filter((i) => mundo.personas.some((p) => esElQr(objetos, i, p.contenidoQr)));
        expect(qr, `un solo QR en la tarjeta de ${persona.apellidos}`).toHaveLength(1);
        expect(esElQr(objetos, qr[0]!, persona.contenidoQr), `el QR de ${persona.apellidos} es el suyo`).toBe(true);
        expect(qr[0]!.ancho, 'QR de 25 mm como mínimo (criterio 21)').toBeGreaterThanOrEqual(25);
      }
    },
  );

  it('criterio 34: el texto de cada tarjeta es el del PDF individual de esa persona', async () => {
    const delLote = leerGeometria(await descargar()).paginas[0]!;
    const { secretaria } = sesiones(ctx, esc);

    for (const alumno of mundo.alumnos) {
      const individual = await ctx.get(rutaCarnetPdf(alumno.id), secretaria);
      expect(individual.status, contexto(individual)).toBe(200);
      const celda = celdaDe(delLote.textos.find((t) => t.texto.includes(alumno.dni))!)!;
      const lineas = delLote.textos.filter((t) => {
        const suya = celdaDe(t);
        return suya?.fila === celda.fila && suya.columna === celda.columna;
      });
      // Todo lo del individual, menos la instrucción de la hoja.
      const delIndividual = extraerTextoPdf(individual.cuerpo).lineas.filter((l) => !l.startsWith('Recorta'));

      expect(lineas.map((l) => l.texto).sort()).toEqual([...delIndividual].sort());
    }
  });

  it('criterio 34 y 16: ni los tokens como texto, ni nombres, DNI o ids en los metadatos; ningún id ni teléfono en el archivo', async () => {
    await sembrarLogo(ctx.raiz, esc.A.id);
    const pdf = await descargar();
    const flujos = flujosDelPdf(pdf);
    const crudo = pdf.toString('latin1');
    const texto = extraerTextoPdf(pdf).texto;
    const metadatos = pdfSinFlujos(pdf);
    const info = JSON.stringify(leerInfoPdf(pdf)).toLowerCase();

    // Control: el texto se puede leer (si no, las búsquedas no comprobarían nada).
    for (const persona of mundo.personas) expect(texto).toContain(persona.dni);
    const tokens = mundo.personas.map((p) => p.contenidoQr.slice(p.contenidoQr.indexOf(':') + 1));
    for (const secreto of [...tokens, 'AQ1:', 'AQE1:']) {
      for (const contenido of [crudo, ...flujos]) {
        expect(apareceEnPdf(contenido, secreto), `el PDF lleva ${secreto} como texto`).toBe(false);
      }
      expect(texto).not.toContain(secreto);
    }
    for (const persona of mundo.personas) {
      for (const dato of [persona.dni, persona.apellidos, persona.id]) {
        expect(apareceEnPdf(metadatos, dato), `los metadatos llevan ${dato}`).toBe(false);
        expect(info).not.toContain(dato.toLowerCase());
      }
      expect(apareceEnPdf(metadatos, persona.id) || texto.includes(persona.id), 'un id en el archivo').toBe(false);
    }
    for (const alumno of mundo.alumnos) expect(texto).not.toContain(alumno.telefono);
    expect(texto).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  it('criterio 34: un entrenador que también es alumno sale con sus dos carnets (caso límite)', async () => {
    const tambien = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Dora', 'Doble', { dni: '70998877' });
    await sembrarAlumnos(ctx, enA(esc), [{ dni: '70998877', nombres: 'Dora', apellidos: 'Doble' }]);

    const { paginas } = leerGeometria(await descargar());
    const texto = paginas
      .flatMap((p) => p.textos)
      .map((t) => t.texto)
      .filter((t) => t.includes(tambien.dni));

    expect(texto).toHaveLength(2);
  });
});
