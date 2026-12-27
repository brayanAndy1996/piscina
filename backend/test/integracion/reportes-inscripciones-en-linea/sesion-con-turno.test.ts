// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { esperarCondicion } from '../../utilidades/caja-pdf-senal';
import { pausa } from '../../utilidades/caja-pdf-concurrencia';
import { conLimite, observar } from '../../utilidades/planes-clases';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { AHORA_033, codigoDe } from '../../utilidades/reportes';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  abrirCaja044,
  ACCION_DESCARGA,
  type App044,
  crearApp044,
  exigirRutasDe044,
  imagen,
  rutaXlsx,
  sembrarInscripciones,
} from './utilidades';

// Criterio 2 (crítico; 033 criterio 38): si la descarga espera su turno y mientras tanto el administrador pasa a secretaria, lo desactivan o su academia se suspende,
// recibe el error de una petición nueva, sin archivo. La que ocupa el único lugar de la cola es de B y está detenida leyendo sus imágenes del almacén; la de A espera.

interface Caso {
  nombre: string;
  cambiar: (e: EscenarioPagos) => Promise<unknown>;
  status: number;
  codigo: string;
}

const CASOS: Caso[] = [
  {
    nombre: 'pasa a secretaria',
    cambiar: (e) => actualizarUsuario(e.A.id, e.adminA.id, { rol: 'SECRETARIA' }),
    status: 403,
    codigo: 'SIN_PERMISO',
  },
  {
    nombre: 'lo desactivan',
    cambiar: (e) => actualizarUsuario(e.A.id, e.adminA.id, { estado: 'INACTIVO' }),
    status: 401,
    codigo: 'NO_AUTENTICADO',
  },
  {
    nombre: 'su academia se suspende',
    cambiar: (e) => fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA'),
    status: 403,
    codigo: 'ACADEMIA_SUSPENDIDA',
  },
  {
    nombre: 'le piden cambiar la contraseña',
    cambiar: (e) => actualizarUsuario(e.A.id, e.adminA.id, { debe_cambiar_clave: true }),
    status: 403,
    codigo: 'CAMBIO_DE_CLAVE_OBLIGATORIO',
  },
];

describe('044: la sesión se vuelve a comprobar cuando a la descarga le toca el turno (criterio 2)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let lanzadas: Promise<unknown>[] = [];

  beforeAll(async () => {
    ctx = await crearApp044();
  });
  beforeEach(async () => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.almacen.restablecer();
    lanzadas = [];
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    for (const academia of [
      { academiaId: e.A.id, planId: e.plan.id, admin: e.adminA.id },
      { academiaId: e.B.id, planId: e.planB.id, admin: e.adminB.id },
    ]) {
      const caja = await abrirCaja044(academia.academiaId, academia.admin, '2026-11-11');
      await sembrarInscripciones(academia, [{ caja, voucher: await imagen(0), foto: await imagen(1) }], ctx.almacen);
    }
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

  it.each(CASOS)(
    'criterio 2: mientras espera, el administrador de A $nombre: $status $codigo, igual que una petición nueva, sin archivo, sin leer imágenes y sin auditar',
    async (caso) => {
      ctx.almacen.retener();
      const primera = lanzar(cookies.adminB);
      expect(await esperarCondicion(() => ctx.almacen.lecturas.length > 0, 10_000), 'la de B está leyendo').toBe(true);
      const enEspera = lanzar(cookies.admin);
      await pausa(300);
      expect(enEspera.terminada(), 'la del administrador de A espera su turno').toBe(false);

      await caso.cambiar(e);
      ctx.almacen.liberar();

      const respuesta = await conLimite(enEspera.resultado, 'la descarga de A no terminó');
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([
        caso.status,
        caso.codigo,
      ]);
      expect(respuesta.cacheControl).toBe('no-store');
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      const nueva = await ctx.http.get(rutaXlsx(), cookies.admin);
      expect([respuesta.status, respuesta.body], 'el mismo error que una petición nueva').toEqual([
        nueva.status,
        nueva.body,
      ]);
      expect(
        ctx.almacen.lecturas.filter((l) => l.academiaId === e.A.id),
        'no leyó imágenes de A',
      ).toEqual([]);
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_DESCARGA)).toEqual([]);
      expect((await conLimite(primera.resultado, 'la de B no terminó')).status).toBe(200);
      const despues = await ctx.http.get(rutaXlsx(), cookies.adminB);
      expect(despues.status, 'el lugar quedó libre').toBe(200);
    },
  );
});
