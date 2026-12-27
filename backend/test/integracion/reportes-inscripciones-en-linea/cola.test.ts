// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conexionesInactivasEnTransaccion } from '../../utilidades/caja-historial';
import { crearAcademiaConPersonas, type PersonaConCookie } from '../../utilidades/caja-pdf-academias';
import { esperarHasta, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { conLimite, observar } from '../../utilidades/planes-clases';
import {
  AHORA_033,
  archivosDeReporteNuevos,
  archivosEnElDirectorioTemporal,
  codigoDe,
  MENSAJE_DE_429,
  type RespuestaReporte,
  rutaDe,
} from '../../utilidades/reportes';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';
import {
  abrirCaja044,
  ACCION_DESCARGA,
  type App044,
  crearApp044,
  exigirRutasDe044,
  imagen,
  RUTA_044,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
} from './utilidades';

// Criterio 13 (crítico; 033 criterios 36 y 37; DT-6): el archivo se arma en memoria, sin tocar el disco ni guardarse, y las imágenes se leen después de cerrar la
// transacción. Cola propia: 1 a la vez, 4 en espera, 1 por persona y 2 por academia; pasado un límite, 429 sin leer nada. Los demás reportes de cualquier academia se
// descargan sin esperar. Si el cliente corta, deja de leer imágenes y libera su lugar (y no queda auditoría, criterio 14).
// «Armando» es: detenida en la lectura de una imagen del almacén. A tiene 5 inscripciones con voucher y foto; B, 2.

const ASENTAR_MS = 300;
const RESPUESTA_ENSEGUIDA_MS = 5_000;

describe('044: la cola del archivo con imágenes (criterio 13)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let adminB2: string;
  let adminA3: string;
  let deC: PersonaConCookie[];
  let lanzadas: Promise<unknown>[] = [];
  const cortadas: string[] = [];

  beforeAll(async () => {
    ctx = await crearApp044();
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const usuario = (academiaId: string) => crearUsuarioDePrueba({ academiaId, rol: 'ADMIN' });
    adminB2 = cookieDeUsuario(await usuario(e.B.id), AHORA_033);
    adminA3 = cookieDeUsuario(await usuario(e.A.id), AHORA_033);
    deC = (await crearAcademiaConPersonas('academia-c', 'Academia C', ['ADMIN', 'ADMIN'])).personas;
    for (const academia of [
      { academiaId: e.A.id, planId: e.plan.id, admin: e.adminA.id, cantidad: 5 },
      { academiaId: e.B.id, planId: e.planB.id, admin: e.adminB.id, cantidad: 2 },
    ]) {
      const caja = await abrirCaja044(academia.academiaId, academia.admin, '2026-11-11');
      const casos = [];
      for (let i = 0; i < academia.cantidad; i += 1)
        casos.push({ caja, voucher: await imagen(0), foto: await imagen(1) });
      await sembrarInscripciones(academia, casos, ctx.almacen);
    }
    ctx.app.getHttpServer().on('request', (solicitud: IncomingMessage, respuesta: ServerResponse) => {
      respuesta.once('close', () => {
        if (!respuesta.writableFinished) cortadas.push(solicitud.url ?? '');
      });
    });
  });
  beforeEach(() => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.reiniciarContadores();
    ctx.almacen.restablecer();
    lanzadas = [];
    cortadas.length = 0;
  });
  afterEach(async () => {
    ctx.almacen.liberar();
    await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const lanzar = (cookie: string) => {
    const descarga = observar(ctx.http.get(rutaXlsx(), cookie));
    lanzadas.push(descarga.resultado);
    return descarga;
  };
  const lecturasDe = (academiaId: string) => ctx.almacen.lecturas.filter((l) => l.academiaId === academiaId).length;
  const auditorias = async (academiaId: string) => (await leerAuditoriaDeAcademia(academiaId, ACCION_DESCARGA)).length;

  /** Una descarga de A detenida leyendo su primera imagen. */
  async function ocuparElLugar(cookie = cookies.admin) {
    ctx.almacen.retener();
    const primera = lanzar(cookie);
    expect(await esperarCondicion(() => ctx.almacen.lecturas.length > 0, 10_000), 'está leyendo imágenes').toBe(true);
    return primera;
  }

  async function esperar429(cookie: string, contexto: string): Promise<void> {
    const lecturas = ctx.lecturasAbiertas();
    const imagenes = ctx.almacen.lecturas.length;
    const auditadas = [await auditorias(e.A.id), await auditorias(e.B.id)];

    const respuesta = await esperarHasta(lanzar(cookie).resultado, RESPUESTA_ENSEGUIDA_MS);

    expect(respuesta, `${contexto}: no respondió enseguida`).toBeDefined();
    const r = respuesta as RespuestaReporte;
    expect([r.status, codigoDe(r), r.body?.['mensaje']], `${contexto}: ${r.texto.slice(0, 200)}`).toEqual([
      429,
      'DEMASIADAS_SOLICITUDES',
      MENSAJE_DE_429,
    ]);
    expect(r.cacheControl).toBe('no-store');
    expect(r.headers.get('content-disposition')).toBeNull();
    expect(ctx.lecturasAbiertas(), `${contexto}: un 429 no lee la base`).toBe(lecturas);
    expect(ctx.almacen.lecturas.length, `${contexto}: ni archivos`).toBe(imagenes);
    expect([await auditorias(e.A.id), await auditorias(e.B.id)]).toEqual(auditadas);
  }

  async function terminarTodas(descargas: { resultado: Promise<RespuestaReporte> }[]): Promise<void> {
    ctx.almacen.liberar();
    const respuestas = await conLimite(Promise.all(descargas.map((d) => d.resultado)), 'las descargas no terminaron');
    for (const r of respuestas) expect(r.status, r.texto.slice(0, 200)).toBe(200);
  }

  it('criterio 13: se arma en memoria, sin tocar el disco ni guardarse, y las imágenes se leen con la transacción ya cerrada', async () => {
    const antes = archivosEnElDirectorioTemporal();
    const primera = await ocuparElLugar();

    expect(await conexionesInactivasEnTransaccion(), 'ninguna transacción abierta mientras lee imágenes').toEqual([]);
    expect(archivosDeReporteNuevos(antes)).toEqual([]);
    await terminarTodas([primera]);

    expect(archivosDeReporteNuevos(antes)).toEqual([]);
    expect(ctx.almacen.guardados).toEqual([]);
    expect(ctx.almacen.borrados).toEqual([]);
  });

  it('criterio 13: 1 a la vez y 4 en espera: las que esperan no leen; la sexta recibe 429; al soltar, las cinco reciben su archivo', async () => {
    const primera = await ocuparElLugar();
    const enEspera = [cookies.adminB, adminB2, deC[0]!.cookie, deC[1]!.cookie].map(lanzar);
    await pausa(ASENTAR_MS);

    expect(enEspera.filter((d) => d.terminada())).toEqual([]);
    expect(ctx.lecturasAbiertas(), 'el turno se pide antes de leer').toBe(1);
    expect(lecturasDe(e.B.id), 'ninguna otra lee imágenes a la vez').toBe(0);
    await esperar429(cookies.admin2, 'la sexta');

    await terminarTodas([primera, ...enEspera]);
  });

  it('criterio 13: 1 por persona: la segunda de la misma persona recibe 429 aunque la cola tenga lugar, y después puede volver a descargar', async () => {
    const primera = await ocuparElLugar();

    await esperar429(cookies.admin, 'la segunda del mismo administrador');

    await terminarTodas([primera]);
    expect((await ctx.http.get(rutaXlsx(), cookies.admin)).status).toBe(200);
  });

  it('criterio 13: 2 por academia: la tercera de la misma academia recibe 429 y otra academia espera su turno', async () => {
    const primera = await ocuparElLugar();
    const segunda = lanzar(cookies.admin2);
    await pausa(ASENTAR_MS);

    await esperar429(adminA3, 'la tercera de la academia A');
    const deB = lanzar(cookies.adminB);
    await pausa(ASENTAR_MS);
    expect(deB.terminada(), 'la de B espera, no recibe 429').toBe(false);

    await terminarTodas([primera, segunda, deB]);
  });

  it('criterio 13: mientras se arma, la pantalla y los demás reportes de cualquier academia se descargan sin esperar', async () => {
    const primera = await ocuparElLugar();

    for (const cookie of [cookies.admin2, cookies.adminB]) {
      for (const ruta of [rutaJson(), rutaDe('ingresos-diarios', 'xlsx'), rutaDe('ingresos-diarios', 'pdf')]) {
        const respuesta = await esperarHasta(ctx.http.get(ruta, cookie), RESPUESTA_ENSEGUIDA_MS);

        expect(respuesta, `${ruta}: esperó al reporte con imágenes`).toBeDefined();
        expect(respuesta?.status, respuesta?.texto.slice(0, 200)).toBe(200);
      }
    }
    expect(primera.terminada()).toBe(false);
    await terminarTodas([primera]);
  });

  it('criterio 13 y 14: si el cliente corta, deja de leer imágenes, libera su lugar (la que esperaba sigue) y no queda auditoría', async () => {
    const antes = [await auditorias(e.A.id), await auditorias(e.B.id)];
    ctx.almacen.retener();
    const cortable = ctx.descargaCortable(rutaXlsx(), cookies.admin);
    cortable.resultado.catch(() => undefined);
    lanzadas.push(cortable.resultado);
    expect(await esperarCondicion(() => lecturasDe(e.A.id) > 0, 10_000)).toBe(true);
    const deB = lanzar(cookies.adminB);
    await pausa(ASENTAR_MS);
    expect(deB.terminada()).toBe(false);

    cortable.cortar();
    expect(
      await esperarCondicion(() => cortadas.some((url) => url.startsWith(`${RUTA_044}/xlsx`)), 10_000),
      'el servidor vio el corte',
    ).toBe(true);
    ctx.almacen.liberar();

    expect((await conLimite(deB.resultado, 'la de B no terminó: el lugar no se liberó')).status).toBe(200);
    expect(lecturasDe(e.A.id), 'como mucho las dos imágenes de la fila que estaba leyendo (de 10)').toBeLessThanOrEqual(
      2,
    );
    expect([await auditorias(e.A.id), await auditorias(e.B.id)]).toEqual([antes[0], antes[1]! + 1]);
    expect((await ctx.http.get(rutaXlsx(), cookies.admin)).status, 'su lugar quedó libre').toBe(200);
  });

  it('criterio 13 (ronda 1): si el cliente corta con una lectura del almacén que no termina, su lugar se libera igual', async () => {
    const antes = await auditorias(e.A.id);
    ctx.almacen.retener();
    const cortable = ctx.descargaCortable(rutaXlsx(), cookies.admin);
    cortable.resultado.catch(() => undefined);
    lanzadas.push(cortable.resultado);
    expect(await esperarCondicion(() => lecturasDe(e.A.id) > 0, 10_000)).toBe(true);
    const deB = lanzar(cookies.adminB);
    await pausa(ASENTAR_MS);
    ctx.almacen.dejarColgadas();
    expect(deB.terminada()).toBe(false);

    cortable.cortar();

    const respuesta = await esperarHasta(deB.resultado, RESPUESTA_ENSEGUIDA_MS);
    expect(respuesta, 'la de B sigue esperando el lugar de una descarga cortada').toBeDefined();
    expect((respuesta as RespuestaReporte).status).toBe(200);
    expect((await ctx.http.get(rutaXlsx(), cookies.admin)).status, 'la misma persona puede volver a descargar').toBe(
      200,
    );
    expect(await auditorias(e.A.id), 'solo la segunda queda registrada').toBe(antes + 1);
  });
});
