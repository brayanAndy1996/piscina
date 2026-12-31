// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pausa } from '../../utilidades/caja-pdf-concurrencia';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cambiarAlumno } from '../../utilidades/escenario-carnet';
import { esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { observar } from '../../utilidades/planes-clases';
import type { Escenario035 } from '../asistencia-entrenadores/utilidades';
import { claveDeFoto, jpegDeColor, sembrarFoto } from '../carnet-entrenador/utilidades';
import { celdaDe, jpegDeImagen, leerGeometria, imagenesDeCelda, textoDeCelda } from './geometria-pdf';
import {
  ACCION_DESCARGA,
  type AlumnoSembrado,
  type AppLote,
  codigoDe,
  color,
  contexto,
  crearApp047b,
  enA,
  GeneradorDeCarnetsEspia,
  idDeTarjeta,
  prepararEscenario047b,
  RUTA_PDF,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 38 (D-44.9): lo que falta no detiene la descarga. Una lectura del almacén de más de 15 s cuenta como no disponible; a la tercera, 500 y se libera
// el turno. El registro técnico anota solo la academia y el tipo del error.

const lineas: string[] = [];
const destino = {
  write: (linea: string) => {
    lineas.push(linea);
  },
};

interface Mundo {
  buena: AlumnoSembrado;
  sinArchivo: AlumnoSembrado;
  rota: AlumnoSembrado;
  sinFoto: AlumnoSembrado;
  sinQr: AlumnoSembrado;
}

async function sembrarMundo(ctx: AppLote, esc: Escenario035): Promise<Mundo> {
  const foto = await jpegDeColor(600, 720, color(1));
  const [buena, sinArchivo, rota, sinFoto, sinQr] = (await sembrarAlumnos(ctx, enA(esc), [
    { apellidos: 'Aguilar Buena', foto },
    { apellidos: 'Barrios Sinarchivo' },
    { apellidos: 'Castro Rota', foto: Buffer.from('esto no es un JPEG: está dañado') },
    { apellidos: 'Diaz Sinfoto' },
    { apellidos: 'Espino Sinqr', foto, qr: false },
  ])) as [AlumnoSembrado, AlumnoSembrado, AlumnoSembrado, AlumnoSembrado, AlumnoSembrado];
  // La fila dice que hay foto, pero el archivo no existe.
  sinArchivo.claveFoto = `academias/${esc.A.id}/alumnos/${sinArchivo.id}/foto-${randomUUID()}.jpg`;
  await cambiarAlumno(esc.A.id, sinArchivo.id, { foto_clave: sinArchivo.claveFoto });
  return { buena, sinArchivo, rota, sinFoto, sinQr };
}

describe('lo que falta no detiene la descarga (criterio 38)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;
  let mundo: Mundo;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador, nivelRegistro: 'info', destinoRegistro: destino });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
    mundo = await sembrarMundo(ctx, esc);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  async function descargar() {
    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    return generador.ultima().tarjetas;
  }

  it('criterio 38: sin foto, con un archivo que no está o que no se puede leer, `foto: null`; sin QR, `contenidoQr: null`', async () => {
    const tarjetas = await descargar();
    const de = (a: AlumnoSembrado) => tarjetas.find((t) => idDeTarjeta(t) === a.id);

    expect(de(mundo.buena)?.carnet.foto).not.toBeNull();
    for (const sin of [mundo.sinArchivo, mundo.rota, mundo.sinFoto]) {
      expect(de(sin)?.carnet.foto, sin.apellidos).toBeNull();
      expect(de(sin)?.contenidoQr, sin.apellidos).toBe(sin.contenidoQr);
    }
    expect(de(mundo.sinQr)?.contenidoQr).toBeNull();
    expect(de(mundo.sinQr)?.carnet.qr).toBeNull();
    expect(tarjetas).toHaveLength(7);
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).toHaveLength(1);
  });

  it('criterio 38: un entrenador cuya foto no está en el almacén sale sin foto', async () => {
    await sembrarFoto(ctx, esc.A.id, esc.e1.id);
    const clave = (await claveDeFoto(esc.A.id, esc.e1.id)) as string;
    await ctx.almacen.borrar(esc.A.id, clave);

    const tarjetas = await descargar();

    expect(tarjetas.find((t) => idDeTarjeta(t) === esc.e1.id)?.carnet.foto).toBeNull();
  });

  it('criterio 38: el registro técnico anota la academia y el tipo del error, sin claves, rutas, nombres ni DNI', async () => {
    await descargar();

    const avisos = lineas.filter((l) => /"level":(40|50)/.test(l));
    expect(avisos.length, 'queda un aviso').toBeGreaterThan(0);
    for (const aviso of avisos) {
      expect(aviso).toContain(esc.A.id);
      expect(aviso).toMatch(/"tipo":"[^"]+"/);
    }
    const todo = lineas.join('');
    for (const persona of Object.values(mundo) as AlumnoSembrado[]) {
      for (const secreto of [persona.apellidos, persona.dni, persona.claveFoto, persona.token]) {
        if (secreto) expect(todo, `el registro lleva ${secreto}`).not.toContain(secreto);
      }
    }
    expect(todo).not.toMatch(/foto-[0-9a-f]{8}/);
  });
});

describe('un almacén que no responde (criterio 38)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
    const foto = await jpegDeColor(600, 720, color(1));
    await sembrarAlumnos(
      ctx,
      enA(esc),
      ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco'].map((apellidos) => ({ apellidos, foto })),
    );
  });
  afterEach(async () => {
    ctx.almacen.liberar();
    await pausa(100);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const auditorias = async () => (await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).length;

  it('criterio 38: una lectura de más de 15 s cuenta como no disponible y el archivo se entrega', async () => {
    ctx.almacen.retener();
    const desde = Date.now();
    const descarga = observar(ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria));
    expect(await esperarCondicion(() => ctx.almacen.lecturas.length === 1, 10_000)).toBe(true);
    // La primera sigue colgada; las siguientes responden.
    ctx.almacen.dejarColgadas();

    const respuesta = await descarga.resultado;

    expect(respuesta.status, contexto(respuesta)).toBe(200);
    expect(Date.now() - desde, 'esperó el plazo de 15 s').toBeGreaterThanOrEqual(14_500);
    expect(Date.now() - desde).toBeLessThan(30_000);
    expect(ctx.almacen.lecturas).toHaveLength(5);
    expect(generador.ultima().tarjetas.filter((t) => t.tipo === 'ALUMNO' && t.carnet.foto === null)).toHaveLength(1);
    expect(await auditorias()).toBe(1);
  }, 60_000);

  it('criterio 38: a la tercera, 500 sin seguir leyendo ni auditar, y el turno queda libre', async () => {
    ctx.almacen.retener();
    const descarga = observar(ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria));

    const respuesta = await descarga.resultado;

    expect([respuesta.status, codigoDe(respuesta)], contexto(respuesta)).toEqual([500, 'ERROR_INTERNO']);
    expect(respuesta.headers.get('content-disposition')).toBeNull();
    expect(ctx.almacen.lecturas).toHaveLength(3);
    expect(generador.llamadas).toEqual([]);
    expect(await auditorias()).toBe(0);
    ctx.almacen.liberar();
    expect((await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria)).status, 'el turno quedó libre').toBe(200);
  }, 90_000);
});

describe('lo que falta, en el PDF real (criterio 38)', () => {
  let ctx: AppLote;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearApp047b();
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  it('criterio 38: la silueta dice «Foto pendiente», y sin QR sale «QR sin generar: pide en recepción que lo generen»', async () => {
    esc = await prepararEscenario047b(ctx);
    const mundo = await sembrarMundo(ctx, esc);

    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);

    expect(respuesta.status, contexto(respuesta)).toBe(200);
    const { paginas, objetos } = leerGeometria(respuesta.cuerpo);
    const hoja = paginas[0]!;
    const tarjetaDe = (a: AlumnoSembrado) => {
      const celda = celdaDe(hoja.textos.find((t) => t.texto.includes(a.dni))!)!;
      return {
        texto: textoDeCelda(hoja, celda).replace(/\s+/g, ' '),
        fotos: imagenesDeCelda(hoja, celda).filter((i) => jpegDeImagen(objetos, i) !== null),
      };
    };

    expect(tarjetaDe(mundo.buena).texto).not.toContain('Foto pendiente');
    expect(tarjetaDe(mundo.buena).fotos).toHaveLength(1);
    for (const sin of [mundo.sinArchivo, mundo.rota, mundo.sinFoto]) {
      expect(tarjetaDe(sin).texto, sin.apellidos).toContain('Foto pendiente');
      expect(tarjetaDe(sin).fotos, sin.apellidos).toEqual([]);
      expect(tarjetaDe(sin).texto).not.toContain('QR sin generar');
    }
    expect(tarjetaDe(mundo.sinQr).texto).toContain('QR sin generar');
    expect(tarjetaDe(mundo.sinQr).texto).toContain('pide en recepción que lo generen');
    expect(tarjetaDe(mundo.buena).texto).not.toContain('QR sin generar');
  });
});
