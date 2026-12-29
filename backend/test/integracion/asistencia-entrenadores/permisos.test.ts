// spec: 035-asistencia-entrenadores (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import type { RespuestaApi } from '../../utilidades/inscripciones';
import { cookieDeSesion, crearSuperadminDePrueba } from '../../utilidades/superadmins';
import { cookieDeUsuario } from '../../utilidades/usuarios';
import {
  alas,
  anular,
  asistencias,
  codigo,
  crearClase,
  crearUsuario,
  cuerpoManual,
  elDia,
  enLima,
  type Escenario035,
  filaDeAsistencia,
  insertar,
  instantanea,
  leer,
  LUNES,
  manual,
  miQr,
  prepararEscenario,
  regenerar,
  resultado,
  RUTA_DIA,
  RUTA_MANUAL,
  RUTA_MI_QR,
  RUTA_QR,
  rutaAnulacion,
  rutaRegenerar,
  sembrarQr,
  validas,
} from './utilidades';

// Criterio 20 (crítico, sección 2.1, D-23, D-29): recepción marca (`ADMIN` y `SECRETARIA`); el entrenador no se marca solo; «Mi QR» es solo del entrenador; nada de la academia B; `no-store`; `HEAD`, 404.

type Rol = 'admin' | 'secretaria' | 'e1' | 'alumno' | 'superadmin' | 'sin sesión';

interface Ruta {
  nombre: string;
  metodo: 'GET' | 'POST';
  url: (esc: Escenario035, asistenciaId: string) => string;
  cuerpo?: (esc: Escenario035) => unknown;
}

const DE_RECEPCION: Ruta[] = [
  {
    nombre: 'leer el QR',
    metodo: 'POST',
    url: () => RUTA_QR,
    cuerpo: (esc) => ({ contenido: esc.qr.e1, claveIdempotencia: randomUUID() }),
  },
  {
    nombre: 'registrar a mano',
    metodo: 'POST',
    url: () => RUTA_MANUAL,
    cuerpo: (esc) => cuerpoManual({ entrenadorId: esc.e1.id, claseId: esc.c1.id }),
  },
  {
    nombre: 'anular',
    metodo: 'POST',
    url: (_esc, id) => rutaAnulacion(id),
    cuerpo: () => ({ motivo: 'Se leyó a otro' }),
  },
  { nombre: 'ver el día', metodo: 'GET', url: () => RUTA_DIA },
  {
    nombre: 'cambiar el QR',
    metodo: 'POST',
    url: (esc) => rutaRegenerar(esc.e1.id),
    cuerpo: () => ({ motivo: 'Perdió su QR', claveIdempotencia: randomUUID() }),
  },
];

const MI_QR: Ruta = { nombre: 'Mi QR', metodo: 'GET', url: () => RUTA_MI_QR };

describe('permisos y aislamiento de la asistencia de entrenadores (criterio 20)', () => {
  let ctx: AppCarnet;
  let esc: Escenario035;
  let asistenciaId: string;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenario(ctx);
    // Una asistencia de E1 en c2, para la ruta de anular (c1 queda libre para leer y registrar).
    const fila = filaDeAsistencia(esc, esc.c2);
    await insertar('propietario', 'asistencias_entrenador', esc.A.id, fila);
    asistenciaId = fila['id'] as string;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  async function cookieDe(rol: Rol): Promise<string | undefined> {
    const cookies = alas(ctx, esc, '17:05');
    if (rol === 'sin sesión') return undefined;
    if (rol === 'superadmin') return cookieDeSesion(await crearSuperadminDePrueba(), enLima(LUNES, '17:05'));
    return cookies[rol];
  }

  const enviar = (ruta: Ruta, cookie: string | undefined) =>
    ctx.http.enviar(ruta.metodo, ruta.url(esc, asistenciaId), { cookie, cuerpo: ruta.cuerpo?.(esc) });

  async function rechazada(ruta: Ruta, rol: Rol, estado: 401 | 403): Promise<void> {
    const cookie = await cookieDe(rol);
    const antes = await instantanea(esc);

    const respuesta = await enviar(ruta, cookie);

    expect(respuesta.status, `${ruta.nombre} como ${rol}: ${respuesta.texto}`).toBe(estado);
    expect(await instantanea(esc), `${ruta.nombre} como ${rol} no escribe`).toBe(antes);
  }

  describe.each(DE_RECEPCION)('$nombre', (ruta) => {
    it.each(['admin', 'secretaria'] as const)('%s puede', async (rol) => {
      const respuesta = await enviar(ruta, await cookieDe(rol));

      expect(respuesta.status, respuesta.texto).toBeGreaterThanOrEqual(200);
      expect(respuesta.status, respuesta.texto).toBeLessThan(300);
      expect(respuesta.cacheControl).toContain('no-store');
    });

    it.each(['e1', 'alumno'] as const)('%s: 403', async (rol) => {
      await rechazada(ruta, rol, 403);
    });

    it.each(['superadmin', 'sin sesión'] as const)('%s: 401', async (rol) => {
      await rechazada(ruta, rol, 401);
    });
  });

  describe('«Mi QR»', () => {
    it('solo el entrenador', async () => {
      expect((await enviar(MI_QR, await cookieDe('e1'))).status).toBe(200);
      for (const rol of ['admin', 'secretaria', 'alumno'] as const) await rechazada(MI_QR, rol, 403);
      for (const rol of ['superadmin', 'sin sesión'] as const) await rechazada(MI_QR, rol, 401);
    });
  });

  it('el entrenador no puede marcarse solo desde su cuenta: ni con su QR ni a mano', async () => {
    const cookie = alas(ctx, esc, '17:05').e1;

    expect((await leer(ctx, cookie, esc.qr.e1)).status).toBe(403);
    expect((await manual(ctx, cookie, { entrenadorId: esc.e1.id, claseId: esc.c1.id })).status).toBe(403);
    expect((await validas(esc.A.id)).map((f) => f.clase_id)).toEqual([esc.c2.id]);
  });

  describe('aislamiento entre academias', () => {
    it('desde B, el QR, el entrenador, la clase y la asistencia de A responden como lo que no existe', async () => {
      const cookie = alas(ctx, esc, '17:05').secretariaB;
      const antes = await instantanea(esc);

      const lectura = await leer(ctx, cookie, esc.qr.e1);
      expect([lectura.status, codigo(lectura)]).toEqual([404, 'QR_NO_RECONOCIDO']);
      const pares: [RespuestaApi, RespuestaApi][] = [
        [
          await manual(ctx, cookie, { entrenadorId: esc.e1.id, claseId: esc.claseB.id }),
          await manual(ctx, cookie, { entrenadorId: randomUUID(), claseId: esc.claseB.id }),
        ],
        [
          await manual(ctx, cookie, { entrenadorId: esc.e1B.id, claseId: esc.c1.id }),
          await manual(ctx, cookie, { entrenadorId: esc.e1B.id, claseId: randomUUID() }),
        ],
        [await anular(ctx, cookie, asistenciaId), await anular(ctx, cookie, randomUUID())],
        [await regenerar(ctx, cookie, esc.e1.id), await regenerar(ctx, cookie, randomUUID())],
      ];

      for (const [ajeno, inventado] of pares) {
        expect(ajeno.status, ajeno.texto).toBe(404);
        expect(ajeno.body).toEqual(inventado.body);
      }
      expect(await instantanea(esc)).toBe(antes);
    });

    it('el día y la lista de entrenadores no traen nada de B', async () => {
      const cookies = alas(ctx, esc, '17:05');
      resultado(await leer(ctx, cookies.secretariaB, esc.qr.e1B));

      const respuesta = await elDia(ctx, cookies.secretaria);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body?.['fecha']).toBe(LUNES);
      for (const propio of [esc.e1.id, esc.c1.id, esc.e2.id]) expect(respuesta.texto).toContain(propio);
      for (const ajeno of [esc.B.id, esc.e1B.id, esc.claseB.id, 'Zegarra', 'Fabian']) {
        expect(respuesta.texto, ajeno).not.toContain(ajeno);
      }
    });

    it('la misma persona en A y en B tiene dos QR, y marcar en una no marca en la otra', async () => {
      const enB = await crearUsuario(esc.B.id, 'ENTRENADOR', 'Mario', 'Quispe', { dni: esc.e1.dni });
      await crearClase(esc.B.id, enB.id, '18:00');
      const qrDeB = await sembrarQr(esc.B.id, enB.id);
      expect(qrDeB).not.toBe(esc.qr.e1);
      const cookies = alas(ctx, esc, '18:05');

      // En A, E1 ya tiene la asistencia de c2 sembrada: su lectura no escribe en B.
      const enA = await leer(ctx, cookies.secretaria, esc.qr.e1);
      expect([enA.status, codigo(enA)]).toEqual([409, 'ASISTENCIA_YA_REGISTRADA']);
      const cruzado = await leer(ctx, cookies.secretariaB, esc.qr.e1);
      expect([cruzado.status, codigo(cruzado)]).toEqual([404, 'QR_NO_RECONOCIDO']);
      resultado(await leer(ctx, cookies.secretariaB, qrDeB));

      expect((await asistencias(esc.B.id)).map((f) => f.entrenador_id)).toEqual([enB.id]);
      expect((await asistencias(esc.A.id)).map((f) => f.entrenador_id)).toEqual([esc.e1.id]);
    });

    it('`?academiaId=` no cambia nada', async () => {
      const cookies = alas(ctx, esc, '17:05');
      const consulta = `?academiaId=${esc.B.id}`;

      const dia = await elDia(ctx, cookies.secretaria, consulta);
      expect(dia.status, dia.texto).toBe(200);
      expect(dia.body).toEqual((await elDia(ctx, cookies.secretaria)).body);
      const qr = await miQr(ctx, cookies.e1, consulta);
      expect(qr.body).toEqual((await miQr(ctx, cookies.e1)).body);
      const lectura = await ctx.http.post(
        `${RUTA_QR}${consulta}`,
        { contenido: esc.qr.e1B, claveIdempotencia: randomUUID() },
        { cookie: cookies.secretaria },
      );
      expect([lectura.status, codigo(lectura)]).toEqual([404, 'QR_NO_RECONOCIDO']);
    });

    it.each(DE_RECEPCION.filter((ruta) => ruta.cuerpo))('la academia en el cuerpo de $nombre: 400', async (ruta) => {
      const cookie = alas(ctx, esc, '17:05').secretaria;
      const antes = await instantanea(esc);
      const cuerpo = { ...(ruta.cuerpo?.(esc) as Record<string, unknown>), academiaId: esc.B.id };

      const respuesta = await ctx.http.enviar('POST', ruta.url(esc, asistenciaId), { cookie, cuerpo });

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(await instantanea(esc)).toBe(antes);
    });

    it('la sesión de un usuario de A presentada como de B no entra', async () => {
      const cookie = cookieDeUsuario({ ...esc.secretaria, academiaId: esc.B.id }, enLima(LUNES, '17:05'));
      ctx.reloj.fijar(enLima(LUNES, '17:05'));

      expect((await elDia(ctx, cookie)).status).toBe(401);
    });
  });

  it('las respuestas de error también van con no-store, y HEAD responde 404', async () => {
    const cookies = alas(ctx, esc, '17:05');

    const rechazada = await leer(ctx, cookies.secretaria, 'basura');
    expect(rechazada.cacheControl).toContain('no-store');
    for (const [ruta, cookie] of [
      [RUTA_DIA, cookies.secretaria],
      [`${RUTA_DIA}?fecha=${LUNES}`, cookies.secretaria],
      [RUTA_MI_QR, cookies.e1],
    ] as const) {
      expect((await ctx.http.enviar('HEAD', ruta, { cookie })).status, ruta).toBe(404);
    }
  });
});
