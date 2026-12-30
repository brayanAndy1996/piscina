// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, transaccionesAbiertasDeLaApp } from '../../utilidades/escenario-carnet';
import {
  AlmacenDeFallosDePrueba,
  archivosBajo,
  cargarSharp,
  existeArchivoDeClave,
  jpeg,
  leerArchivoDeClave,
  metadatosDe,
  png,
  TEXTO_DE_RUTA_EN_EL_ERROR,
  TEXTO_MARCADO,
} from '../../utilidades/inscripciones-005b';
import { forzarFalla } from '../asistencia-entrenadores/utilidades';
import {
  ACCION_FOTO_ENTRENADOR,
  archivosDelEntrenador,
  claveDeFoto,
  codigoDe,
  crearApp047,
  type Escenario047,
  patronDeClaveEntrenador,
  prepararEscenario047,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaFotoEntrenador,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterio 12 (crítico, RNF-05, D-21, Ley 29733): lo guardado es un JPEG nuevo de como mucho 800 píxeles, con la orientación aplicada y sin EXIF, GPS, XMP,
// ICC ni comentarios, en la carpeta del criterio 1. Primero el archivo, después la fila en una transacción corta y, al confirmar, se borra el anterior.
// Invariante: la fila no existe o apunta a un archivo que existe. La confirmación incierta está en `foto-confirmacion-incierta.test.ts`.

type Cual = 'propia' | 'personal';
const CUALES: readonly Cual[] = ['propia', 'personal'];

describe('lo que se guarda de la foto del entrenador (criterio 12)', () => {
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047({
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
    fallos.fallarGuardar = false;
    fallos.fallarBorrar = false;
    fallos.alGuardar = undefined;
    fallos.alBorrar = undefined;
    fallos.llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (cual: Cual, cuerpo: Buffer = png(100, 100), tipo = 'image/png') => {
    const cookies = sesiones(ctx, esc);
    return cual === 'propia'
      ? subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, cookies.e1, { cuerpo, tipo })
      : subirFotoDeEntrenador(ctx, rutaFotoEntrenador(esc.e1.id), cookies.secretaria, { cuerpo, tipo });
  };
  const clave = () => claveDeFoto(esc.A.id, esc.e1.id);
  const archivos = () => archivosDelEntrenador(ctx.raiz, esc.A.id, esc.e1.id);

  async function subirYLeer(cual: Cual, subido: Buffer, tipo: string): Promise<Buffer> {
    const respuesta = await subir(cual, subido, tipo);
    expect(respuesta.status, respuesta.texto).toBe(204);
    const guardada = (await clave()) as string;
    expect(guardada).toMatch(patronDeClaveEntrenador(esc.A.id, esc.e1.id));
    expect(archivos()).toEqual([guardada]);
    expect(archivosBajo(ctx.raiz), 'ningún archivo fuera de la carpeta del entrenador').toEqual([guardada]);
    return leerArchivoDeClave(ctx.raiz, guardada);
  }

  async function comprobarLimpia(guardado: Buffer, subido: Buffer, medidas: [number, number]): Promise<void> {
    expect([...guardado.subarray(0, 3)], 'empieza con FF D8 FF').toEqual([0xff, 0xd8, 0xff]);
    const metadatos = await metadatosDe(guardado);
    expect(metadatos.format).toBe('jpeg');
    expect([metadatos.width, metadatos.height]).toEqual(medidas);
    for (const metadato of ['exif', 'icc', 'iptc', 'xmp', 'orientation'] as const) {
      expect(metadatos[metadato], `lo guardado lleva ${metadato}`).toBeUndefined();
    }
    expect(guardado.equals(subido), 'lo guardado es el archivo original').toBe(false);
    for (const texto of [TEXTO_MARCADO, 'Exif', 'ns.adobe.com', 'COLA-', 'POLIGLOTA', 'tEXt', 'IEND']) {
      expect(guardado.includes(Buffer.from(texto, 'latin1')), `lo guardado contiene ${texto}`).toBe(false);
    }
  }

  it.each(CUALES)(
    'ruta %s: un JPEG con GPS, comentario, XMP y perfil de color se guarda sin ninguno y a 800 de lado como mucho',
    async (cual) => {
      const subido = await jpeg(1600, 1200, { gps: true, comentario: TEXTO_MARCADO, xmp: TEXTO_MARCADO, icc: true });
      const original = await metadatosDe(subido);
      expect(
        [original.exif, original.xmp, original.icc].every((dato) => dato !== undefined),
        'la prueba',
      ).toBe(true);

      await comprobarLimpia(await subirYLeer(cual, subido, 'image/jpeg'), subido, [800, 600]);
    },
  );

  it.each(CUALES)(
    'ruta %s: la orientación EXIF se aplica, un PNG con texto pierde el texto y un políglota queda solo como imagen',
    async (cual) => {
      const girada = await jpeg(200, 100, { orientacion: 6 });
      await comprobarLimpia(await subirYLeer(cual, girada, 'image/jpeg'), girada, [100, 200]);

      const conTexto = png(1200, 1600, { texto: TEXTO_MARCADO });
      await comprobarLimpia(await subirYLeer(cual, conTexto, 'image/png'), conTexto, [600, 800]);

      const poliglota = png(400, 300, { despues: Buffer.from(`PK\u0003\u0004 POLIGLOTA ${TEXTO_MARCADO}`, 'latin1') });
      const guardado = await subirYLeer(cual, poliglota, 'image/png');
      await comprobarLimpia(guardado, poliglota, [400, 300]);
      const sharp = await cargarSharp();
      await expect(sharp(guardado).toBuffer()).resolves.toBeInstanceOf(Buffer);
    },
  );

  it.each(CUALES)(
    'ruta %s: el archivo se guarda antes de tocar la fila y sin transacción abierta; el anterior se borra con la fila ya confirmada',
    async (cual) => {
      expect((await subir(cual)).status).toBe(204);
      const anterior = (await clave()) as string;
      const alGuardar: { fila: string | null; transacciones: number }[] = [];
      const alBorrar: { fila: string | null; clave: string }[] = [];
      fallos.alGuardar = async () => {
        alGuardar.push({ fila: await clave(), transacciones: await transaccionesAbiertasDeLaApp() });
      };
      fallos.alBorrar = async (_academia, borrada) => {
        alBorrar.push({ fila: await clave(), clave: borrada });
      };

      expect((await subir(cual, png(150, 150))).status).toBe(204);

      const nueva = (await clave()) as string;
      expect(alGuardar).toEqual([{ fila: anterior, transacciones: 0 }]);
      expect(alBorrar).toEqual([{ fila: nueva, clave: anterior }]);
    },
  );

  it.each(CUALES)(
    'ruta %s: si el almacén no puede guardar, 500 sin filtrar el motivo; la fila, el archivo anterior y la auditoría siguen igual',
    async (cual) => {
      expect((await subir(cual)).status).toBe(204);
      const anterior = (await clave()) as string;
      const auditorias = (await leerAuditoriaDeAcademia(esc.A.id, ACCION_FOTO_ENTRENADOR)).length;
      fallos.fallarGuardar = true;

      const respuesta = await subir(cual, png(150, 150));

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([500, 'ERROR_INTERNO']);
      expect(respuesta.texto).not.toContain(TEXTO_DE_RUTA_EN_EL_ERROR);
      expect(await clave()).toBe(anterior);
      expect(archivos()).toEqual([anterior]);
      expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_FOTO_ENTRENADOR)).toHaveLength(auditorias);
    },
  );

  it.each(['auditoria', 'fotos_entrenadores'])(
    'si la transacción falla al escribir en %s, 500, se borra el archivo nuevo y no queda fila, archivo ni auditoría',
    async (tabla) => {
      const quitar = await forzarFalla(tabla, esc.A.id);
      try {
        for (const cual of CUALES) {
          const respuesta = await subir(cual);
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([500, 'ERROR_INTERNO']);
          expect(await clave()).toBeNull();
          expect(archivosBajo(ctx.raiz)).toEqual([]);
        }
      } finally {
        await quitar();
      }
      expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_FOTO_ENTRENADOR)).toEqual([]);
      expect((await subir('propia')).status, 'sin la falla, la misma subida pasa').toBe(204);
    },
  );

  it.each(CUALES)(
    'ruta %s: si no se puede borrar el anterior, igual responde 204 y la fila apunta al archivo nuevo, que existe',
    async (cual) => {
      expect((await subir(cual)).status).toBe(204);
      const anterior = (await clave()) as string;
      fallos.fallarBorrar = true;

      const respuesta = await subir(cual, png(150, 150));

      expect(respuesta.status, respuesta.texto).toBe(204);
      const nueva = (await clave()) as string;
      expect(nueva).not.toBe(anterior);
      expect(existeArchivoDeClave(ctx.raiz, nueva)).toBe(true);
    },
  );
});
