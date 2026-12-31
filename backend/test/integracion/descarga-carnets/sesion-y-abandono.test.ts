// spec: 047-carnets (pruebas protegidas)
import fs from 'node:fs';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pausa } from '../../utilidades/caja-pdf-concurrencia';
import { descargaCortable, esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { conLimite, observar } from '../../utilidades/planes-clases';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import type { Escenario035 } from '../asistencia-entrenadores/utilidades';
import { jpegDeColor } from '../carnet-entrenador/utilidades';
import {
  ACCION_DESCARGA,
  type AppLote,
  codigoDe,
  color,
  contexto,
  crearApp047b,
  enA,
  GeneradorDeCarnetsEspia,
  prepararEscenario047b,
  RUTA_PDF,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 37 (crítico; 044 criterios 2 y 13): la sesión se vuelve a comprobar al recibir el turno; las fotos se leen con la transacción cerrada y de una en
// una; el archivo vive solo en memoria; si el cliente corta se deja de leer y se libera el turno; a quien deja de recibir se le corta en 30 s como mucho.

async function escenario(ctx: AppLote): Promise<Escenario035> {
  const esc = await prepararEscenario047b(ctx);
  const foto = await jpegDeColor(600, 720, color(1));
  await sembrarAlumnos(ctx, enA(esc), [
    { apellidos: 'Uno', foto },
    { apellidos: 'Dos', foto },
    { apellidos: 'Tres', foto },
  ]);
  return esc;
}

interface Caso {
  nombre: string;
  cambiar: (e: Escenario035) => Promise<unknown>;
  status: number;
  codigo: string;
}

const CASOS: Caso[] = [
  {
    nombre: 'la desactivan',
    cambiar: (e) => actualizarUsuario(e.A.id, e.secretaria.id, { estado: 'INACTIVO' }),
    status: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'cierran su sesión',
    cambiar: (e) => actualizarUsuario(e.A.id, e.secretaria.id, { version_token: 1 }),
    status: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'suspenden la academia',
    cambiar: (e) => fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA'),
    status: 403,
    codigo: 'ACADEMIA_SUSPENDIDA',
  },
  {
    nombre: 'pasa a entrenadora',
    cambiar: (e) => actualizarUsuario(e.A.id, e.secretaria.id, { rol: 'ENTRENADOR' }),
    status: 403,
    codigo: 'SIN_PERMISO',
  },
  {
    nombre: 'le piden cambiar la contraseña',
    cambiar: (e) => actualizarUsuario(e.A.id, e.secretaria.id, { debe_cambiar_clave: true }),
    status: 403,
    codigo: 'CAMBIO_DE_CLAVE_OBLIGATORIO',
  },
];

describe('la sesión y el abandono de la descarga de todos (criterio 37)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;
  let lanzadas: Promise<unknown>[] = [];
  const cortadas: string[] = [];

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
    ctx.app.getHttpServer().on('request', (solicitud: IncomingMessage, respuesta: ServerResponse) => {
      respuesta.once('close', () => {
        if (!respuesta.writableFinished) cortadas.push(solicitud.url ?? '');
      });
    });
  });
  beforeEach(async () => {
    generador.restablecer();
    lanzadas = [];
    cortadas.length = 0;
    esc = await escenario(ctx);
  });
  afterEach(async () => {
    generador.liberar();
    ctx.almacen.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const lanzar = (cookie: string) => {
    const descarga = observar(ctx.get(RUTA_PDF, cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  const cortable = (cookie: string) => {
    const descarga = descargaCortable(ctx.app, RUTA_PDF, cookie);
    descarga.resultado.catch(() => undefined);
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  const auditorias = async (academiaId = esc.A.id) =>
    (await leerAuditoriaDeAcademia(academiaId, ACCION_DESCARGA)).length;
  const lecturasDeA = () => ctx.almacen.lecturas.filter((l) => l.academiaId === esc.A.id).length;

  /** La descarga del administrador de B (que no tiene fotos) detenida en el generador. */
  async function ocuparElTurnoConB() {
    generador.retener();
    const deB = lanzar(sesiones(ctx, esc).adminB);
    expect(await esperarCondicion(() => generador.llamadas.length === 1, 10_000), 'B está armando').toBe(true);
    return deB;
  }

  it.each(CASOS)(
    'criterio 37: mientras espera, $nombre: $status $codigo, igual que una petición nueva, sin archivo, sin leer y sin auditar',
    async (caso) => {
      const cookies = sesiones(ctx, esc);
      const primera = await ocuparElTurnoConB();
      const enEspera = lanzar(cookies.secretaria);
      await pausa(300);
      expect(enEspera.terminada(), 'espera su turno').toBe(false);

      await caso.cambiar(esc);
      generador.liberar();

      const respuesta = await conLimite(enEspera.resultado, 'la de A no terminó');
      expect([respuesta.status, codigoDe(respuesta)], contexto(respuesta)).toEqual([caso.status, caso.codigo]);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      const nueva = await ctx.get(RUTA_PDF, cookies.secretaria);
      expect([respuesta.status, respuesta.body], 'el mismo error que una petición nueva').toEqual([
        nueva.status,
        nueva.body,
      ]);
      expect(lecturasDeA(), 'no leyó fotos de A').toBe(0);
      expect(generador.llamadas, 'solo armó la de B').toHaveLength(1);
      expect(await auditorias()).toBe(0);
      expect((await conLimite(primera.resultado, 'la de B no terminó')).status).toBe(200);
      expect((await ctx.get(RUTA_PDF, cookies.adminB)).status, 'el turno quedó libre').toBe(200);
    },
  );

  it('criterio 37: las fotos se leen con la transacción ya cerrada y de una en una, y nada se guarda ni se escribe en disco', async () => {
    const temporales = () => fs.readdirSync(os.tmpdir()).filter((n) => /carnet|\.pdf$/i.test(n));
    const antes = temporales();

    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);

    expect(respuesta.status, contexto(respuesta)).toBe(200);
    expect(lecturasDeA()).toBe(3);
    expect(ctx.almacen.transaccionesEnLecturas).toEqual([0, 0, 0]);
    expect(generador.transaccionesAbiertas).toEqual([0]);
    expect(ctx.almacen.maximoALaVez).toBe(1);
    expect(ctx.almacen.guardados).toEqual([]);
    expect(ctx.almacen.borrados).toEqual([]);
    expect(temporales()).toEqual(antes);
  });

  it('criterio 37: si el cliente corta mientras se leen las fotos, deja de leer, libera el turno y no audita', async () => {
    const cookies = sesiones(ctx, esc);
    ctx.almacen.retener();
    const deA = cortable(cookies.secretaria);
    expect(await esperarCondicion(() => lecturasDeA() === 1, 10_000), 'está leyendo la primera foto').toBe(true);
    const deB = lanzar(cookies.adminB);
    await pausa(300);
    expect(deB.terminada()).toBe(false);
    // La lectura retenida no termina nunca: el turno se tiene que liberar igual.
    ctx.almacen.dejarColgadas();

    deA.cortar();

    expect((await conLimite(deB.resultado, 'la de B no terminó: el turno no se liberó')).status).toBe(200);
    expect(await esperarCondicion(() => cortadas.length === 1, 10_000), 'el servidor vio el corte').toBe(true);
    expect(lecturasDeA(), 'no siguió leyendo').toBe(1);
    expect(generador.llamadas, 'solo armó la de B').toHaveLength(1);
    expect(await auditorias()).toBe(0);
    expect((await ctx.get(RUTA_PDF, cookies.secretaria)).status, 'la misma persona puede volver a descargar').toBe(200);
    expect(await auditorias()).toBe(1);
  });

  it('criterio 37: si corta una que espera turno, sale de la fila sin leer ni auditar y su lugar queda libre', async () => {
    const cookies = sesiones(ctx, esc);
    const primera = await ocuparElTurnoConB();
    const deA = cortable(cookies.secretaria);
    await pausa(300);
    deA.cortar();
    expect(await esperarCondicion(() => cortadas.length === 1, 10_000), 'el servidor vio el corte').toBe(true);

    const otra = lanzar(cookies.secretaria);
    await pausa(300);
    expect(otra.terminada(), 'espera su turno, no recibe 429').toBe(false);
    generador.liberar();

    expect((await conLimite(primera.resultado, 'la de B no terminó')).status).toBe(200);
    expect((await conLimite(otra.resultado, 'la segunda de A no terminó')).status).toBe(200);
    expect(generador.llamadas, 'la cortada no llegó al generador').toHaveLength(2);
    expect(await auditorias()).toBe(1);
  });

  it('criterio 37 y 35: si el cliente corta mientras se arma, no queda auditoría y el turno se libera', async () => {
    const cookies = sesiones(ctx, esc);
    generador.retener();
    const deA = cortable(cookies.secretaria);
    expect(await esperarCondicion(() => generador.llamadas.length === 1, 10_000), 'está armando').toBe(true);

    deA.cortar();
    expect(await esperarCondicion(() => cortadas.length === 1, 10_000), 'el servidor vio el corte').toBe(true);
    generador.liberar();

    expect((await conLimite(ctx.get(RUTA_PDF, cookies.adminB), 'el turno no se liberó')).status).toBe(200);
    await pausa(500);
    expect(await auditorias()).toBe(0);
  });

  it('criterio 37: quien deja de recibir pierde la conexión en 30 s como mucho', async () => {
    generador.archivo = Buffer.alloc(64 * 1024 * 1024, 'x');
    const puerto = (ctx.app.getHttpServer().address() as { port: number }).port;
    let respuestaDelCliente: http.IncomingMessage | undefined;
    const peticion = http.get(
      { host: '127.0.0.1', port: puerto, path: RUTA_PDF, headers: { cookie: sesiones(ctx, esc).secretaria } },
      (respuesta) => {
        respuestaDelCliente = respuesta;
        respuesta.on('error', () => undefined);
        respuesta.pause();
      },
    );
    peticion.on('error', () => undefined);

    try {
      expect(await esperarCondicion(() => respuestaDelCliente !== undefined, 20_000), 'empezó a enviar').toBe(true);
      expect(respuestaDelCliente?.statusCode).toBe(200);
      const desde = Date.now();

      // El margen sobre los 30 s es para una máquina cargada.
      expect(await esperarCondicion(() => cortadas.length === 1, 40_000), 'la conexión sigue abierta').toBe(true);
      expect(Date.now() - desde).toBeLessThan(36_000);
    } finally {
      peticion.destroy();
    }
  }, 90_000);
});
