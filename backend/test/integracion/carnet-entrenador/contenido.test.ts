// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { metadatosDe } from '../../utilidades/inscripciones-005b';
import { actualizarUsuario } from '../../utilidades/usuarios';
import { crearUsuario, CREADO_EN, qrDe, regenerar } from '../asistencia-entrenadores/utilidades';
import {
  carnetEntrenadorDe,
  codigoDe,
  comoData,
  crearApp047,
  type Escenario047,
  instantanea047,
  listaDeCarnetsDe,
  PREFIJO_ENTRENADOR,
  prepararEscenario047,
  RUTA_CARNETS_ENTRENADORES,
  RUTA_MI_CARNET_ENTRENADOR,
  RUTA_MI_CARNET_ENTRENADOR_PDF,
  rutaCarnetEntrenador,
  rutaCarnetEntrenadorPdf,
  sembrarFoto,
  sesiones,
} from './utilidades';

// Criterios 4, 7 y 8 (críticos; D-44.2, D-45.11 y 12, RN-06, RNF-05): las claves exactas de la lista y del carnet, el QR (el mismo de «Mi QR», que cambia
// con él al regenerar), lecturas que no escriben, `no-store` y `HEAD` 404.

const RUTA_MI_QR = '/api/mi-horario/qr';

describe('lo que lleva el carnet del entrenador (criterios 7 y 8)', () => {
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

  const propio = async (cookie: string) =>
    carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie }));
  const delPersonal = async (cookie: string, id = esc.e1.id) =>
    carnetEntrenadorDe(await ctx.http.get(rutaCarnetEntrenador(id), { cookie }));

  it('criterio 7: las claves exactas del carnet, propio y del personal, con foto y QR', async () => {
    const { bytes } = await sembrarFoto(ctx, esc.A.id, esc.e1.id);
    const cookies = sesiones(ctx, esc);

    for (const carnet of [await propio(cookies.e1), await delPersonal(cookies.secretaria)]) {
      expect(Object.keys(carnet).sort()).toEqual(['academia', 'entrenador', 'foto', 'qr']);
      expect(carnet.academia).toEqual({ nombre: 'Academia A' });
      expect(carnet.entrenador).toEqual({ id: esc.e1.id, nombres: 'Mario', apellidos: 'Quispe', dni: esc.e1.dni });
      expect(carnet.foto).toBe(comoData(bytes));
      expect(Object.keys(carnet.qr ?? {}).sort()).toEqual(['contenido', 'generadoEn']);
      expect(carnet.qr?.contenido).toBe(esc.qr.e1);
      expect(new Date(carnet.qr?.generadoEn ?? '').getTime()).toBe(CREADO_EN.getTime());
    }
  });

  it('criterio 7: sin foto y sin QR, las dos claves van en null (y siguen siendo cuatro)', async () => {
    const nuevo = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Nora', 'Vilca');
    const cookies = sesiones(ctx, esc);

    const carnet = await delPersonal(cookies.admin, nuevo.id);

    expect(carnet).toEqual({
      academia: { nombre: 'Academia A' },
      entrenador: { id: nuevo.id, nombres: 'Nora', apellidos: 'Vilca', dni: nuevo.dni },
      foto: null,
      qr: null,
    });
  });

  it('criterio 8: qr.contenido es AQE1: + el token guardado, el mismo de «Mi QR», y al regenerarlo cambian juntos sin que quede el anterior', async () => {
    const cookies = sesiones(ctx, esc);
    const guardado = async () => `${PREFIJO_ENTRENADOR}${(await qrDe(esc.A.id, esc.e1.id))?.token}`;
    const deMiQr = async () => {
      const respuesta = await ctx.http.get(RUTA_MI_QR, { cookie: cookies.e1 });
      expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
      return (respuesta.body as { qr: { contenido: string } }).qr.contenido;
    };
    const anterior = await guardado();
    expect((await propio(cookies.e1)).qr?.contenido).toBe(anterior);
    expect((await delPersonal(cookies.secretaria)).qr?.contenido).toBe(anterior);
    expect(await deMiQr()).toBe(anterior);

    const regenerado = await regenerar(ctx, cookies.secretaria, esc.e1.id);
    expect(regenerado.status, regenerado.texto.slice(0, 300)).toBeLessThan(300);
    const nuevo = await guardado();

    expect(nuevo).not.toBe(anterior);
    expect(await deMiQr()).toBe(nuevo);
    for (const carnet of [await propio(cookies.e1), await delPersonal(cookies.secretaria)]) {
      expect(carnet.qr?.contenido).toBe(nuevo);
      expect(JSON.stringify(carnet)).not.toContain(anterior.slice(PREFIJO_ENTRENADOR.length));
    }
  });

  it('criterio 8: las lecturas (la lista, los dos carnets y los dos PDF) no escriben ni auditan', async () => {
    await sembrarFoto(ctx, esc.A.id, esc.e1.id);
    const sinQr = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Nora', 'Vilca');
    const cookies = sesiones(ctx, esc);
    const antes = await instantanea047(ctx, esc);

    for (const [ruta, cookie] of [
      [RUTA_MI_CARNET_ENTRENADOR, cookies.e1],
      [RUTA_MI_CARNET_ENTRENADOR_PDF, cookies.e1],
      [RUTA_CARNETS_ENTRENADORES, cookies.secretaria],
      [rutaCarnetEntrenador(esc.e1.id), cookies.secretaria],
      [rutaCarnetEntrenadorPdf(esc.e1.id), cookies.admin],
      // Uno sin QR tampoco se le crea al mirarlo.
      [rutaCarnetEntrenador(sinQr.id), cookies.admin],
    ] as const) {
      const respuesta = await ctx.http.get(ruta, { cookie });
      expect(respuesta.status, `${ruta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
    }

    expect(await instantanea047(ctx, esc)).toBe(antes);
  });

  it('criterio 8: no-store en todas, con éxito y con error', async () => {
    const cookies = sesiones(ctx, esc);

    for (const [ruta, cookie, estado] of [
      [RUTA_MI_CARNET_ENTRENADOR, cookies.e1, 200],
      [RUTA_MI_CARNET_ENTRENADOR_PDF, cookies.e1, 200],
      [RUTA_CARNETS_ENTRENADORES, cookies.secretaria, 200],
      [rutaCarnetEntrenador(esc.e1.id), cookies.secretaria, 200],
      [rutaCarnetEntrenadorPdf(esc.e1.id), cookies.secretaria, 200],
      [rutaCarnetEntrenador(randomUUID()), cookies.secretaria, 404],
      [RUTA_MI_CARNET_ENTRENADOR, cookies.secretaria, 403],
      [RUTA_MI_CARNET_ENTRENADOR, undefined, 401],
    ] as const) {
      const respuesta = await ctx.http.get(ruta, { cookie });
      expect([respuesta.status, respuesta.cacheControl], `${ruta}: ${respuesta.texto.slice(0, 200)}`).toEqual([
        estado,
        'no-store',
      ]);
    }
  });

  it('criterio 8: HEAD responde 404 en todas las rutas de lectura', async () => {
    const cookies = sesiones(ctx, esc);

    for (const [ruta, cookie] of [
      [RUTA_MI_CARNET_ENTRENADOR, cookies.e1],
      [RUTA_MI_CARNET_ENTRENADOR_PDF, cookies.e1],
      [RUTA_CARNETS_ENTRENADORES, cookies.secretaria],
      [rutaCarnetEntrenador(esc.e1.id), cookies.secretaria],
      [rutaCarnetEntrenadorPdf(esc.e1.id), cookies.secretaria],
    ] as const) {
      const respuesta = await ctx.http.enviar('HEAD', ruta, { cookie });
      expect(respuesta.status, `HEAD ${ruta}`).toBe(404);
    }
  });
});

describe('«Carnets de entrenadores» (criterio 4)', () => {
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

  const lista = async (cookie: string) => listaDeCarnetsDe(await ctx.http.get(RUTA_CARNETS_ENTRENADORES, { cookie }));

  it('criterio 4: por apellidos, en orden alfabético de español, y solo los entrenadores activos', async () => {
    for (const [nombres, apellidos] of [
      ['Ana', 'Zambrano'],
      ['Eva', 'Ñahui'],
      ['Luz', 'Álvarez'],
      ['Ivo', 'Ochoa'],
      ['Raul', 'Núñez'],
    ] as const) {
      await crearUsuario(esc.A.id, 'ENTRENADOR', nombres, apellidos);
    }
    const inactivo = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Hugo', 'Baja');
    await actualizarUsuario(esc.A.id, inactivo.id, { estado: 'INACTIVO' });

    const filas = await lista(sesiones(ctx, esc).secretaria);

    expect(filas.map((f) => f.apellidos)).toEqual([
      'Álvarez',
      'Flores',
      'Núñez',
      'Ñahui',
      'Ochoa',
      'Quispe',
      'Zambrano',
    ]);
  });

  it('criterio 4: cada fila trae exactamente id, nombres, apellidos, dni, foto (miniatura o null) y tieneQr', async () => {
    const { bytes } = await sembrarFoto(ctx, esc.A.id, esc.e1.id, { r: 20, g: 90, b: 160 }, { ancho: 800, alto: 600 });
    const sinQr = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Nora', 'Vilca');

    const filas = await lista(sesiones(ctx, esc).admin);

    for (const fila of filas) {
      expect(Object.keys(fila).sort()).toEqual(['apellidos', 'dni', 'foto', 'id', 'nombres', 'tieneQr']);
    }
    const de = (id: string) => filas.find((f) => f.id === id);
    expect(de(esc.e2.id)).toEqual({
      id: esc.e2.id,
      nombres: 'Lucia',
      apellidos: 'Flores',
      dni: esc.e2.dni,
      foto: null,
      tieneQr: true,
    });
    expect(de(sinQr.id)).toMatchObject({ foto: null, tieneQr: false, dni: sinQr.dni });
    const foto = de(esc.e1.id)?.foto as string;
    expect(foto.startsWith('data:image/jpeg;base64,')).toBe(true);
    const miniatura = Buffer.from(foto.slice(foto.indexOf(',') + 1), 'base64');
    const medidas = await metadatosDe(miniatura);
    expect(medidas.format).toBe('jpeg');
    expect(Math.max(medidas.width ?? 0, medidas.height ?? 0), 'DT-5: miniatura de 160 píxeles').toBeLessThanOrEqual(
      160,
    );
    expect(miniatura.length).toBeLessThan(bytes.length);
  });

  it('criterio 4: sin entrenadores activos, la lista va vacía', async () => {
    await actualizarUsuario(esc.B.id, esc.e1B.id, { estado: 'INACTIVO' });

    const respuesta = await ctx.http.get(RUTA_CARNETS_ENTRENADORES, { cookie: sesiones(ctx, esc).secretariaB });

    expect(listaDeCarnetsDe(respuesta)).toEqual([]);
    expect(codigoDe(respuesta)).toBeUndefined();
  });
});
