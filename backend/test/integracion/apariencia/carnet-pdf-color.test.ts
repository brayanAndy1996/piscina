import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, GeneradorDeCarnetDePrueba, rutaCarnetPdf } from '../../utilidades/escenario-carnet';
import { sembrarColores } from '../../utilidades/escenario-apariencia';
import { sembrarAlumno } from '../asistencia-entrenadores/utilidades';
import {
  crearApp047,
  type Escenario047,
  prepararEscenario047,
  RUTA_MI_CARNET_ENTRENADOR_PDF,
  rutaCarnetEntrenadorPdf,
  sesiones,
} from '../carnet-entrenador/utilidades';

// Spec 048, criterio 17 (prueba obligatoria, no protegida): el PDF del carnet del alumno y el del entrenador reciben el color de los encabezados de la academia de la sesión, para el frente y el dorso; sin elegirlo, el de
// por defecto. El color de los botones no cambia el PDF. Que el dibujo use el color recibido lo comprueba `carnet-pdf.test.ts`.

const POR_DEFECTO = { encabezado: '#0b7a7e', dorso: '#0b7a7e' };
const deColor = (color: string) => ({ encabezado: color, dorso: color });

describe('el color de los encabezados en el PDF del carnet (048, criterio 17)', () => {
  const delEntrenador = new GeneradorDeCarnetDePrueba();
  const delAlumno = new GeneradorDeCarnetDePrueba();
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047({ generadorEntrenador: delEntrenador, generadorAlumno: delAlumno });
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
    for (const generador of [delEntrenador, delAlumno]) generador.llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const coloresRecibidos = (generador: GeneradorDeCarnetDePrueba) => generador.llamadas.map((l) => l['colores']);

  /** Descarga el carnet de un alumno de A, y el de un entrenador de A por sus dos rutas. */
  const descargarLosDeA = async (): Promise<void> => {
    const { alumnoId } = await sembrarAlumno(esc, [esc.c1.id]);
    const cookies = sesiones(ctx, esc);
    const respuestas = [
      await ctx.http.get(rutaCarnetPdf(alumnoId), { cookie: cookies.secretaria }),
      await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: cookies.admin }),
      await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.e1 }),
    ];
    expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200]);
  };

  it('el del alumno y el del entrenador reciben el color de los encabezados de su academia, no el de otra ni el de los botones', async () => {
    await sembrarColores(esc.A.id, '#111111', '#80000a');
    await sembrarColores(esc.B.id, '#222222', '#123456');

    await descargarLosDeA();
    await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: sesiones(ctx, esc).e1B });

    expect(coloresRecibidos(delAlumno)).toEqual([deColor('#80000a')]);
    expect(coloresRecibidos(delEntrenador)).toEqual([deColor('#80000a'), deColor('#80000a'), deColor('#123456')]);
  });

  it.each([
    ['sin nada elegido', null],
    ['solo con el color de los botones', '#111111'],
  ])('%s, salen con el de por defecto aunque otra academia tenga el suyo', async (_caso, colorBotones) => {
    if (colorBotones !== null) await sembrarColores(esc.A.id, colorBotones, null);
    await sembrarColores(esc.B.id, '#222222', '#123456');

    await descargarLosDeA();

    expect(coloresRecibidos(delAlumno)).toEqual([POR_DEFECTO]);
    expect(coloresRecibidos(delEntrenador)).toEqual([POR_DEFECTO, POR_DEFECTO]);
  });
});
