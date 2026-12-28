// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { IP_RE, type RespuestaApi } from '../../utilidades/inscripciones';
import { dniInventado, leerUsuarios } from '../../utilidades/usuarios';
import {
  ACCION_QR_REGENERADO,
  alas,
  codigo,
  enLima,
  type Escenario035,
  forzarFalla,
  FORMATO_TOKEN,
  instantanea,
  leer,
  LUNES,
  miQr,
  PREFIJO,
  prepararEscenario,
  qrDe,
  qrs,
  regenerar,
  resultado,
  validas,
} from './utilidades';

// Criterio 3 (crítico, RN-06, D-42 punto 4): el QR es `AQE1:` y 32 bytes al azar; lo recibe cada entrenador al crear su cuenta, en la misma transacción.
// Criterio 4 (crítico): «Mi QR» da al entrenador de la sesión su nombre y su QR, o `qr: null`; ningún parámetro lo cambia; no escribe; `no-store`.
// Criterio 5 (crítico, RN-22): S o AD regeneran con motivo; el anterior deja de servir; la misma clave no lo cambia otra vez; auditado sin el token; cualquier otro id, el mismo 404.
// (La lectura que espera a la regeneración está en `carreras.test.ts`; el token fuera de sitio, en `token-fuera-de-sitio.test.ts`.)

describe('el QR del entrenador (criterios 3 a 5)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const tokenDe = async (entrenadorId: string) => (await qrDe(esc.A.id, entrenadorId))?.token as string;

  describe('al crear la cuenta (criterio 3)', () => {
    const crear = (rol: string, dni = dniInventado()): Promise<RespuestaApi> =>
      ctx.http.post(
        '/api/usuarios',
        { dni, nombres: 'Rosa', apellidos: 'Paredes', rol },
        { cookie: alas(ctx, esc, '10:00').admin },
      );

    it('criterio 3: cada entrenador nuevo recibe un token de 32 bytes al azar, sin nada de la persona, con la hora del momento', async () => {
      const dnis = [dniInventado(), dniInventado()];
      const creados: string[] = [];
      for (const dni of dnis) {
        const respuesta = await crear('ENTRENADOR', dni);
        expect(respuesta.status, respuesta.texto).toBe(201);
        creados.push((await leerUsuarios(esc.A.id)).find((u) => u.dni === dni)?.id as string);
      }

      const tokens: string[] = [];
      for (const [i, id] of creados.entries()) {
        const fila = await qrDe(esc.A.id, id);
        expect(fila, 'el entrenador nuevo no tiene QR').toBeDefined();
        const token = fila?.token as string;
        tokens.push(token);
        expect(token).toMatch(FORMATO_TOKEN);
        expect(Buffer.from(token, 'base64url')).toHaveLength(32);
        expect(fila?.generado_en.toISOString()).toBe(enLima(LUNES, '10:00').toISOString());
        const dni = dnis[i] as string;
        expect(token).not.toContain(dni);
        for (const derivado of [
          createHash('sha256').update(id).digest('base64url'),
          createHash('sha256').update(dni).digest('base64url'),
          Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url'),
        ]) {
          expect(token).not.toBe(derivado);
        }
      }
      expect(tokens[0]).not.toBe(tokens[1]);
    });

    it.each(['ADMIN', 'SECRETARIA'])('criterio 3: una cuenta de %s no recibe QR', async (rol) => {
      const antes = (await qrs(esc.A.id)).length;

      expect((await crear(rol)).status).toBe(201);
      expect(await qrs(esc.A.id)).toHaveLength(antes);
    });

    it('criterio 3: si el QR no se puede guardar, tampoco queda la cuenta (la misma transacción)', async () => {
      const dni = dniInventado();
      const quitar = await forzarFalla('qr_entrenadores', esc.A.id);
      let respuesta: RespuestaApi;
      try {
        respuesta = await crear('ENTRENADOR', dni);
      } finally {
        await quitar();
      }

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect((await leerUsuarios(esc.A.id)).find((u) => u.dni === dni)).toBeUndefined();
    });
  });

  describe('«Mi QR» (criterio 4)', () => {
    it('criterio 4: el entrenador recibe su nombre, su contenido `AQE1:` y cuándo se generó; no-store', async () => {
      const respuesta = await miQr(ctx, alas(ctx, esc, '10:00').e1);

      expect(respuesta.status, respuesta.texto).toBe(200);
      const fila = await qrDe(esc.A.id, esc.e1.id);
      expect(respuesta.body).toEqual({
        entrenador: { nombres: 'Mario', apellidos: 'Quispe' },
        qr: { contenido: `${PREFIJO}${fila?.token}`, generadoEn: fila?.generado_en.toISOString() },
      });
      expect(respuesta.cacheControl).toContain('no-store');
    });

    it('criterio 4: ningún parámetro lo cambia por el de otro, y cada uno ve el suyo', async () => {
      const cookies = alas(ctx, esc, '10:00');

      const ajeno = await miQr(ctx, cookies.e1, `?entrenadorId=${esc.e2.id}&id=${esc.e2.id}&academiaId=${esc.B.id}`);
      const deE2 = await miQr(ctx, cookies.e2);

      expect(ajeno.status, ajeno.texto).toBe(200);
      expect((ajeno.body?.['qr'] as { contenido: string }).contenido).toBe(esc.qr.e1);
      expect((deE2.body?.['qr'] as { contenido: string }).contenido).toBe(esc.qr.e2);
    });

    it('criterio 4: sin QR devuelve `qr: null`; no escribe ni audita', async () => {
      await ejecutarComo('propietario', 'DELETE FROM qr_entrenadores WHERE entrenador_id = $1::uuid', [esc.e1.id], {
        academiaId: esc.A.id,
      });
      const antes = await instantanea(esc);

      const respuesta = await miQr(ctx, alas(ctx, esc, '10:00').e1);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({ entrenador: { nombres: 'Mario', apellidos: 'Quispe' }, qr: null });
      expect(await instantanea(esc)).toBe(antes);
    });
  });

  describe('regenerar (criterio 5)', () => {
    it.each(['secretaria', 'admin'] as const)(
      'criterio 5: la %s lo regenera: responde solo cuándo, el anterior deja de servir y el nuevo marca',
      async (quien) => {
        const anterior = esc.qr.e1;
        const cookies = alas(ctx, esc, '17:05');

        const respuesta = await regenerar(ctx, cookies[quien], esc.e1.id);

        expect(respuesta.status, respuesta.texto).toBe(200);
        expect(respuesta.body).toEqual({ generadoEn: enLima(LUNES, '17:05').toISOString() });
        expect(respuesta.cacheControl).toContain('no-store');
        const nuevo = await tokenDe(esc.e1.id);
        expect(nuevo).toMatch(FORMATO_TOKEN);
        expect(`${PREFIJO}${nuevo}`).not.toBe(anterior);

        const vieja = await leer(ctx, cookies.secretaria, anterior);
        expect([vieja.status, codigo(vieja)]).toEqual([404, 'QR_NO_RECONOCIDO']);
        expect(await validas(esc.A.id)).toEqual([]);
        expect(resultado(await leer(ctx, cookies.secretaria, `${PREFIJO}${nuevo}`)).entrenador.id).toBe(esc.e1.id);
        expect((await miQr(ctx, cookies.e1)).texto).toContain(nuevo);
        expect(await tokenDe(esc.e2.id), 'el QR de E2 no cambia').toBe(esc.qr.e2.slice(PREFIJO.length));
      },
    );

    it('criterio 5: la misma clave responde 200 sin cambiarlo otra vez; otra clave sí', async () => {
      const clave = randomUUID();
      const primera = await regenerar(ctx, alas(ctx, esc, '17:05').secretaria, esc.e1.id, { claveIdempotencia: clave });
      const token = await tokenDe(esc.e1.id);

      const repetida = await regenerar(ctx, alas(ctx, esc, '17:10').secretaria, esc.e1.id, {
        claveIdempotencia: clave,
      });

      expect(repetida.status, repetida.texto).toBe(200);
      expect(repetida.body).toEqual(primera.body);
      expect(await tokenDe(esc.e1.id)).toBe(token);
      expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_QR_REGENERADO)).toHaveLength(1);

      expect((await regenerar(ctx, alas(ctx, esc, '17:11').secretaria, esc.e1.id)).status).toBe(200);
      expect(await tokenDe(esc.e1.id)).not.toBe(token);
    });

    it('criterio 5: queda auditado con quién, cuándo, IP y motivo, y sin el token', async () => {
      const anterior = await tokenDe(esc.e1.id);
      await regenerar(ctx, alas(ctx, esc, '17:05').secretaria, esc.e1.id, { motivo: 'Lo compartió en un chat' });
      const nuevo = await tokenDe(esc.e1.id);

      const auditadas = await leerAuditoriaDeAcademia(esc.A.id, ACCION_QR_REGENERADO);

      expect(auditadas).toHaveLength(1);
      expect(auditadas[0]?.actor_id).toBe(esc.secretaria.id);
      expect(auditadas[0]?.ip).toMatch(IP_RE);
      expect(auditadas[0]?.fecha_hora.toISOString()).toBe(enLima(LUNES, '17:05').toISOString());
      const texto = JSON.stringify(auditadas[0]);
      expect(texto).toContain('Lo compartió en un chat');
      expect(texto).not.toContain(anterior);
      expect(texto).not.toContain(nuevo);
    });

    it('criterio 5: a un entrenador que no tiene QR (cuenta sembrada) se le crea', async () => {
      await ejecutarComo('propietario', 'DELETE FROM qr_entrenadores WHERE entrenador_id = $1::uuid', [esc.e1.id], {
        academiaId: esc.A.id,
      });

      const respuesta = await regenerar(ctx, alas(ctx, esc, '17:05').secretaria, esc.e1.id);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(await tokenDe(esc.e1.id)).toMatch(FORMATO_TOKEN);
    });

    it('criterio 5: un entrenador de B, un alumno, una secretaria, un id inventado o uno que no es UUID: el mismo 404, sin escribir', async () => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const antes = await instantanea(esc);

      const respuestas = [];
      for (const id of [esc.e1B.id, esc.alumnoUsuario.id, esc.secretaria.id, randomUUID(), 'no-es-un-uuid']) {
        respuestas.push(await regenerar(ctx, cookie, id));
      }

      for (const respuesta of respuestas) {
        expect(respuesta.status, respuesta.texto).toBe(404);
        expect(respuesta.body).toEqual(respuestas[0]?.body);
      }
      expect(await instantanea(esc)).toBe(antes);
    });

    it.each([
      ['sin motivo', { motivo: undefined }],
      ['con un motivo de 2 caracteres', { motivo: 'no' }],
      ['sin clave', { claveIdempotencia: undefined }],
      ['con la academia en el cuerpo', { academiaId: randomUUID() }],
    ])('criterio 5: %s responde 400 y no cambia nada', async (_nombre, sobre) => {
      const antes = await instantanea(esc);

      const respuesta = await regenerar(ctx, alas(ctx, esc, '17:05').secretaria, esc.e1.id, sobre);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(await instantanea(esc)).toBe(antes);
    });
  });
});
