// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, GeneradorDeCarnetDePrueba } from '../../utilidades/escenario-carnet';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { png } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import { elDia, leer, qrDe, regenerar } from '../asistencia-entrenadores/utilidades';
import {
  carnetEntrenadorDe,
  crearApp047,
  PREFIJO_ENTRENADOR,
  prepararEscenario047,
  RUTA_CARNETS_ENTRENADORES,
  RUTA_MI_CARNET_ENTRENADOR,
  RUTA_MI_CARNET_ENTRENADOR_PDF,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaCarnetEntrenador,
  rutaCarnetEntrenadorPdf,
  rutaFotoEntrenador,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterio 8 (crítico, RN-06, D-45.11): el token sale solo en «Mi QR», en los dos carnets y dentro de la imagen del QR de los PDF. No sale en la lista, en
// la respuesta de regenerar, en el día de entrenadores, en la auditoría, en el registro técnico (ningún nivel) ni en una dirección (las direcciones se
// comprueban con el registro de peticiones, que lleva la ruta). Va en su propio archivo porque el registro técnico es global del proceso.

describe('el token del QR del entrenador no sale de donde debe (criterio 8)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  const generador = new GeneradorDeCarnetDePrueba();
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearApp047({ nivelRegistro: 'trace', destinoRegistro: destino, generadorEntrenador: generador });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('criterio 8: la lista, regenerar, el día, la auditoría y el registro técnico no lo llevan, tampoco cuando algo falla', async () => {
    const esc = await prepararEscenario047(ctx);
    const token = esc.qr.e1.slice(PREFIJO_ENTRENADOR.length);
    const cookies = sesiones(ctx, esc);
    const sinToken: RespuestaApi[] = [];
    const guardar = (respuesta: RespuestaApi) => {
      sinToken.push(respuesta);
      return respuesta;
    };
    const conToken = [
      carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: cookies.e1 })),
      carnetEntrenadorDe(await ctx.http.get(rutaCarnetEntrenador(esc.e1.id), { cookie: cookies.secretaria })),
    ];
    // Control: el token sí está donde debe (la prueba no pasa en vacío).
    for (const carnet of conToken) expect(carnet.qr?.contenido).toBe(esc.qr.e1);

    guardar(await ctx.http.get(RUTA_CARNETS_ENTRENADORES, { cookie: cookies.secretaria }));
    expect((await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.e1 })).status).toBe(200);
    expect((await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: cookies.admin })).status).toBe(200);
    expect(
      (await subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, cookies.e1, { cuerpo: png(100, 100) })).status,
    ).toBe(204);
    for (const modo of ['rechaza', 'lanza'] as const) {
      generador.modo = modo;
      const fallo = guardar(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR_PDF, { cookie: cookies.e1 }));
      expect(fallo.status).toBe(500);
      expect(guardar(await ctx.http.get(rutaCarnetEntrenadorPdf(esc.e1.id), { cookie: cookies.admin })).status).toBe(
        500,
      );
    }
    generador.modo = 'falso';
    guardar(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: cookies.secretaria }));
    guardar(await ctx.http.get(rutaCarnetEntrenador(randomUUID()), { cookie: cookies.secretaria }));
    guardar(await ctx.http.get(rutaCarnetEntrenador(esc.e1.id), { cookie: cookies.e1 }));
    guardar(
      await subirFotoDeEntrenador(ctx, rutaFotoEntrenador(esc.e1.id), cookies.secretaria, {
        cuerpo: Buffer.from('basura'),
      }),
    );
    guardar(await leer(ctx, cookies.secretaria, esc.qr.e1));
    guardar(await elDia(ctx, cookies.secretaria));
    guardar(await regenerar(ctx, cookies.secretaria, esc.e1.id));
    const nuevo = (await qrDe(esc.A.id, esc.e1.id))?.token as string;
    expect(nuevo).not.toBe(token);
    carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: cookies.e1 }));

    const auditoria = JSON.stringify(await leerAuditoriaDeAcademia(esc.A.id));
    const registro = lineas.join('\n');
    expect(lineas.length, 'el registro técnico no recibió nada').toBeGreaterThan(0);
    for (const secreto of [token, nuevo, esc.qr.e1B.slice(PREFIJO_ENTRENADOR.length)]) {
      for (const respuesta of sinToken) expect(respuesta.texto).not.toContain(secreto);
      expect(auditoria).not.toContain(secreto);
      expect(registro).not.toContain(secreto);
    }
  });
});
