// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, cambiarAlumno, GeneradorDeCarnetDePrueba } from '../../utilidades/escenario-carnet';
import { leerArchivoDeClave, png } from '../../utilidades/inscripciones-005b';
import { rutasRegistradas } from '../../utilidades/usuarios';
import { en, enLima, leer, LUNES, sembrarAlumno } from '../asistencia-entrenadores/utilidades';
import {
  carnetEntrenadorDe,
  claveDeFoto,
  comoData,
  crearApp047,
  type Escenario047,
  listaDeCarnetsDe,
  prepararEscenario047,
  RUTA_CARNETS_ENTRENADORES,
  RUTA_MI_CARNET_ENTRENADOR,
  RUTA_MI_CARNET_ENTRENADOR_PDF,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaCarnetEntrenador,
  rutaCarnetEntrenadorPdf,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterio 14 (crítico, D-45.12): la foto del entrenador sale solo en los criterios 3, 4 y 5 y en sus PDF: no en el escáner, el día de entrenadores, los
// reportes, el horario, el panel del alumno ni para otro entrenador. Se piden todas las rutas `GET` sin parámetros de la aplicación con cada rol.

describe('quién ve la foto del entrenador (criterio 14)', () => {
  const generador = new GeneradorDeCarnetDePrueba();
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047({ generadorEntrenador: generador });
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
    generador.llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  /** E1 sube su foto. Devuelve su clave y los textos que delatan que la foto (o una miniatura) salió. */
  async function conFoto(): Promise<{ clave: string; data: string }> {
    const respuesta = await subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, sesiones(ctx, esc).e1, {
      cuerpo: png(400, 480),
    });
    expect(respuesta.status, respuesta.texto).toBe(204);
    const clave = (await claveDeFoto(esc.A.id, esc.e1.id)) as string;
    return { clave, data: comoData(leerArchivoDeClave(ctx.raiz, clave)) };
  }

  it('criterio 14: sale en su carnet, en la lista y el carnet del personal y en lo que reciben sus dos PDF', async () => {
    const { data } = await conFoto();
    const cookies = sesiones(ctx, esc);

    const propio = await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: cookies.e1 });
    const delPersonal = await ctx.http.get(rutaCarnetEntrenador(esc.e1.id), { cookie: cookies.secretaria });
    const lista = listaDeCarnetsDe(await ctx.http.get(RUTA_CARNETS_ENTRENADORES, { cookie: cookies.admin }));
    await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.e1 });
    await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: cookies.secretaria });

    expect(carnetEntrenadorDe(propio).foto).toBe(data);
    expect(carnetEntrenadorDe(delPersonal).foto).toBe(data);
    expect(lista.find((f) => f.id === esc.e1.id)?.foto).toMatch(/^data:image\/jpeg;base64,/);
    expect(generador.llamadas.map((l) => (l['carnet'] as { foto: string | null }).foto)).toEqual([data, data]);
  });

  it('criterio 14: ninguna otra ruta la devuelve, a ningún rol, ni la del escáner', async () => {
    const { alumnoId } = await sembrarAlumno(esc, [esc.c1.id]);
    await cambiarAlumno(esc.A.id, alumnoId, { usuario_id: esc.alumnoUsuario.id });
    const { clave, data } = await conFoto();
    const cookies = sesiones(ctx, esc);
    const permitidas = [RUTA_CARNETS_ENTRENADORES, RUTA_MI_CARNET_ENTRENADOR, RUTA_MI_CARNET_ENTRENADOR_PDF];
    const rutas = [
      ...new Set(
        rutasRegistradas(ctx.app)
          .filter(([metodo, ruta]) => metodo === 'GET' && ruta.startsWith('/api/') && !/[:*{]/.test(ruta))
          .map(([, ruta]) => ruta),
      ),
    ].filter((ruta) => !permitidas.includes(ruta));
    for (const esperada of ['/api/asistencias-entrenadores', '/api/mi-horario', '/api/mi-panel', '/api/usuarios']) {
      expect(rutas, 'la prueba no puede pasar en vacío').toContain(esperada);
    }
    const sinFoto = (texto: string, donde: string) => {
      expect(texto.includes(data.slice(data.indexOf(',') + 1, data.indexOf(',') + 200)), `${donde}: la foto`).toBe(
        false,
      );
      expect(texto.includes('data:image/jpeg'), `${donde}: una foto`).toBe(false);
      expect(texto.includes(clave), `${donde}: la clave`).toBe(false);
    };

    // El escáner de recepción, con el QR de E1 a la hora de su clase (las 16:55 del lunes).
    const enLaClase = en(ctx, esc, enLima(LUNES, '16:55'));
    const lectura = await leer(ctx, enLaClase.secretaria, esc.qr.e1, { claveIdempotencia: randomUUID() });
    expect(lectura.status, lectura.texto.slice(0, 300)).toBe(201);
    sinFoto(lectura.texto, 'escáner');
    sesiones(ctx, esc);

    for (const [rol, cookie] of Object.entries({
      admin: cookies.admin,
      secretaria: cookies.secretaria,
      e1: cookies.e1,
      e2: cookies.e2,
      alumno: cookies.alumno,
      secretariaB: cookies.secretariaB,
    })) {
      for (const ruta of rutas) {
        const respuesta = await ctx.http.get(ruta, { cookie });
        sinFoto(respuesta.texto, `${rol} ${ruta}`);
      }
    }
    // Y lo que sí puede pedir otro entrenador de su propio carnet no trae la de E1.
    const deE2 = await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: cookies.e2 });
    expect(carnetEntrenadorDe(deE2).foto).toBeNull();
    sinFoto(deE2.texto, 'carnet de E2');
  });
});
