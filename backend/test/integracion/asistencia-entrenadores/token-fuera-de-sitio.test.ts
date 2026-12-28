// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';
import {
  alas,
  anular,
  elDia,
  enLima,
  leer,
  LUNES,
  manual,
  PREFIJO,
  prepararEscenario,
  qrDe,
  regenerar,
  resultado,
  vuelta,
} from './utilidades';

// Criterio 3 (crítico, RN-06): el token no aparece en respuestas del personal, en la auditoría, en los registros técnicos ni en direcciones.
// Va en su propio archivo porque el nivel y la redacción del registro técnico (pino) son globales del proceso y los fija la primera aplicación.
// Lectura de la prueba: «direcciones» se comprueba con el registro de peticiones (lleva la ruta); la 035a no crea archivos.

describe('el token del QR no sale de donde debe (criterio 3)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;

  beforeAll(async () => {
    ctx = await crearAppCarnet({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  it('criterio 3: ni leer (con éxito o rechazado), registrar a mano, ver el día, anular o regenerar lo devuelven, lo auditan o lo registran', async () => {
    const esc = await prepararEscenario(ctx);
    const token = esc.qr.e1.slice(PREFIJO.length);
    const respuestas: RespuestaApi[] = [];
    const guardar = (respuesta: RespuestaApi) => {
      respuestas.push(respuesta);
      return respuesta;
    };
    let cookies = alas(ctx, esc, '17:05');
    const clave = randomUUID();
    const marcada = resultado(guardar(await leer(ctx, cookies.secretaria, esc.qr.e1, { claveIdempotencia: clave })));
    guardar(await leer(ctx, cookies.secretaria, esc.qr.e1, { claveIdempotencia: clave }));
    guardar(await leer(ctx, cookies.secretaria, esc.qr.e1));
    guardar(await leer(ctx, cookies.secretaria, `${esc.qr.e1}x`));
    guardar(await leer(ctx, cookies.secretaria, esc.qr.e1, { claveIdempotencia: 'no-es-una-clave' }));
    guardar(
      await ctx.http.post(
        '/api/asistencias/qr',
        { contenido: esc.qr.e1, claveIdempotencia: randomUUID() },
        { cookie: cookies.secretaria },
      ),
    );
    guardar(await elDia(ctx, cookies.secretaria));
    guardar(await anular(ctx, cookies.secretaria, marcada.asistencia.id));
    guardar(
      await manual(ctx, cookies.secretaria, { entrenadorId: esc.e1.id, claseId: esc.c1.id, horaLlegada: '17:01' }),
    );
    await vuelta(ctx, enLima(LUNES, '21:00'));
    cookies = alas(ctx, esc, '21:05');
    guardar(await elDia(ctx, cookies.secretaria));
    guardar(await regenerar(ctx, cookies.secretaria, esc.e1.id));
    const nuevo = (await qrDe(esc.A.id, esc.e1.id))?.token as string;
    guardar(await leer(ctx, cookies.secretaria, esc.qr.e1));

    const auditoria = JSON.stringify(await leerAuditoriaDeAcademia(esc.A.id));
    const registro = lineas.join('\n');
    expect(lineas.length, 'el registro técnico no recibió nada').toBeGreaterThan(0);
    for (const secreto of [token, nuevo]) {
      for (const respuesta of respuestas) expect(respuesta.texto).not.toContain(secreto);
      expect(auditoria).not.toContain(secreto);
      expect(registro).not.toContain(secreto);
    }
    const qrB = esc.qr.e1B.slice(PREFIJO.length);
    for (const respuesta of respuestas) expect(respuesta.texto).not.toContain(qrB);
  });
});
