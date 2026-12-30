// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
// Actualizada por la 047a (spec 047-carnets, criterio 2 y «Pruebas protegidas existentes que cambian»; D-44 punto 2 y D-45 punto 11, aprobada por Bryan el 30/12/2026): la matriz suma `MI_CARNET_DE_ENTRENADOR` (solo `ENTRENADOR: 'PROPIO'`), de 30 a 31 filas. No se quitó ni se cambió nada más.
// Actualizada por la 036a (spec 036-auditoria-avanzada, criterio 3 y «Pruebas protegidas existentes que cambian»; D-42 punto 6, aprobada por Bryan el 27/12/2026): la matriz suma `VER_AUDITORIA` (solo `ADMIN: 'TODO'`), de 29 a 30 filas. No se quitó ni se cambió nada más.
import { MATRIZ_PERMISOS } from '@aquagestion/contratos';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cookiesDePagos,
  crearEscenarioDePagos,
  type EscenarioPagos,
  instantaneaDeLaAcademia,
} from '../../utilidades/escenario-pagos';
import { AHORA_033, codigoDe } from '../../utilidades/reportes';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import {
  abrirCaja044,
  type App044,
  crearApp044,
  exigirRutasDe044,
  imagen,
  reporteDe,
  RUTA_044,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
  TIPO_XLSX,
} from './utilidades';

// Criterio 1 (crítico; D-43 punto 21, 2.1, D-29) y la parte de parámetros del criterio 3: `GET /api/reportes/inscripciones-en-linea` y `…/xlsx` piden
// `VER_REPORTES_FINANCIEROS` con alcance `TODO`; el 403 va antes que el 400; ningún error lee la base ni archivos; no hay `/pdf`, `HEAD` ni otros métodos; `no-store` en
// todas; la matriz sigue en 29 filas. Se siembra una inscripción con voucher y foto para que «ningún error lee archivos» tenga algo que leer.

const RUTAS = [rutaJson(), rutaXlsx()];
const CONSULTAS_MALAS = ['academiaId=__B__', 'x=1', 'x=1&x=2', 'desde=basura', 'desde=2026-11-01&desde=2026-11-02'];

describe('044: quién ve las inscripciones en línea (criterio 1)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearApp044();
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const caja = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    await sembrarInscripciones(
      { academiaId: e.A.id, planId: e.plan.id },
      [{ caja, voucher: await imagen(0), foto: await imagen(1) }],
      ctx.almacen,
    );
  });
  beforeEach(() => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.reiniciarContadores();
    ctx.almacen.restablecer();
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const estado = async () => ({ a: await instantaneaDeLaAcademia(e.A.id), b: await instantaneaDeLaAcademia(e.B.id) });

  async function esperarError(
    cookie: string | undefined,
    status: number,
    codigo: string,
    contexto: string,
    consultas: readonly string[] = ['', ...CONSULTAS_MALAS],
  ): Promise<void> {
    for (const ruta of RUTAS) {
      for (const consulta of consultas) {
        const direccion = consulta ? `${ruta}?${consulta.replace('__B__', e.B.id)}` : ruta;
        const respuesta = await ctx.http.get(direccion, cookie);

        expect(respuesta.status, `${contexto} ${direccion}: ${respuesta.texto.slice(0, 200)}`).toBe(status);
        expect(codigoDe(respuesta), `${contexto} ${direccion}`).toBe(codigo);
        expect(respuesta.cacheControl, direccion).toBe('no-store');
        expect(respuesta.headers.get('content-disposition'), direccion).toBeNull();
        expect(respuesta.texto, direccion).not.toMatch(/"inscripciones"|"totales"|"archivos"/);
      }
    }
  }

  it.each(['admin', 'admin2', 'adminB'] as const)(
    'criterio 1: %s recibe 200 en la pantalla y en el archivo, con no-store y alcance TODO',
    async (quien) => {
      const json = await ctx.http.get(rutaJson(), cookies[quien]);
      const archivo = await ctx.http.get(rutaXlsx(), cookies[quien]);

      expect(reporteDe(json).alcance).toBe('TODO');
      expect(json.cacheControl).toBe('no-store');
      expect(archivo.status, archivo.texto.slice(0, 300)).toBe(200);
      expect(archivo.headers.get('content-type')).toBe(TIPO_XLSX);
      expect(archivo.cacheControl).toBe('no-store');
    },
  );

  it('criterio 9 y 1: la pantalla abre una sola lectura REPEATABLE READ y no escribe ni audita nada', async () => {
    const antes = await estado();

    const respuesta = await ctx.http.get(rutaJson(), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(ctx.lecturasAbiertas()).toBe(1);
    expect(await estado()).toEqual(antes);
  });

  it.each(['secretaria', 'secretaria2', 'secretariaB', 'entrenador', 'alumno'] as const)(
    'criterio 1: %s recibe 403 SIN_PERMISO en la pantalla y en el archivo, también con parámetros inválidos (el 403 va antes que el 400), sin leer la base ni archivos y sin auditar',
    async (quien) => {
      const antes = await estado();

      await esperarError(cookies[quien], 403, 'SIN_PERMISO', quien);

      expect(ctx.lecturasAbiertas(), 'ningún error lee la base').toBe(0);
      expect(ctx.almacen.lecturas, 'ningún error lee archivos').toEqual([]);
      expect(await estado()).toEqual(antes);
    },
  );

  it('criterio 1: sin sesión, con un token falso o con la cookie del Superadmin, 401 NO_AUTENTICADO (D-29), sin leer nada', async () => {
    const antes = await estado();

    await esperarError(undefined, 401, 'NO_AUTENTICADO', 'sin sesión');
    await esperarError('aq_sesion=no-es-un-token', 401, 'NO_AUTENTICADO', 'token falso');
    await esperarError(cookieDeSesion(e.superadmin, AHORA_033), 401, 'NO_AUTENTICADO', 'superadmin');

    expect(ctx.lecturasAbiertas()).toBe(0);
    expect(ctx.almacen.lecturas).toEqual([]);
    expect(await estado()).toEqual(antes);
  });

  describe('academia suspendida y cambio de contraseña pendiente', () => {
    afterEach(async () => {
      await fijarEstadoDeAcademia(e.A.id, 'ACTIVA');
      await actualizarUsuario(e.A.id, e.adminA.id, { debe_cambiar_clave: false });
    });

    it('criterio 1: con el cambio de contraseña pendiente, 403 CAMBIO_DE_CLAVE_OBLIGATORIO antes que los parámetros', async () => {
      await actualizarUsuario(e.A.id, e.adminA.id, { debe_cambiar_clave: true });

      await esperarError(cookies.admin, 403, 'CAMBIO_DE_CLAVE_OBLIGATORIO', 'clave pendiente');

      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(ctx.almacen.lecturas).toEqual([]);
    });

    it('criterio 1: con la academia suspendida, 403 ACADEMIA_SUSPENDIDA, sin leer nada', async () => {
      await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');

      await esperarError(cookies.admin, 403, 'ACADEMIA_SUSPENDIDA', 'suspendida');

      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(ctx.almacen.lecturas).toEqual([]);
    });
  });

  it.each(['x=1', 'x', 'academiaId=__B__', 'academia_id=__B__', 'planId=__B__', 'metodo=YAPE', 'personaId=__B__'])(
    'criterio 3: el administrador con «?%s» recibe 400 SOLICITUD_INVALIDA en la pantalla y en el archivo, sin leer nada',
    async (consulta) => {
      await esperarError(cookies.admin, 400, 'SOLICITUD_INVALIDA', 'parámetro de más', [consulta]);

      expect(ctx.lecturasAbiertas()).toBe(0);
      expect(ctx.almacen.lecturas).toEqual([]);
    },
  );

  it('criterio 3: un parámetro repetido es 400 SOLICITUD_INVALIDA, sin leer nada', async () => {
    await esperarError(cookies.admin, 400, 'SOLICITUD_INVALIDA', 'repetido', [
      'desde=2026-11-01&desde=2026-11-02',
      'hasta=2026-11-11&hasta=2026-11-10',
      'x=1&x=2',
    ]);

    expect(ctx.lecturasAbiertas()).toBe(0);
  });

  it('criterio 1: no hay PDF, ni HEAD, ni otros métodos: 404 con no-store, sin leer ni escribir', async () => {
    const antes = await estado();

    const pdf = await ctx.http.get(`${RUTA_044}/pdf`, cookies.admin);
    expect([pdf.status, codigoDe(pdf), pdf.cacheControl], pdf.texto.slice(0, 200)).toEqual([
      404,
      'NO_ENCONTRADO',
      'no-store',
    ]);
    for (const ruta of RUTAS) {
      const head = await ctx.http.enviar('HEAD', ruta, cookies.admin);
      expect([head.status, head.cacheControl, head.cuerpo.length], `HEAD ${ruta}`).toEqual([404, 'no-store', 0]);
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const respuesta = await ctx.http.enviar(metodo, ruta, cookies.admin, {});

        expect([respuesta.status, codigoDe(respuesta), respuesta.cacheControl], `${metodo} ${ruta}`).toEqual([
          404,
          'NO_ENCONTRADO',
          'no-store',
        ]);
      }
    }
    expect(ctx.lecturasAbiertas()).toBe(0);
    expect(ctx.almacen.lecturas).toEqual([]);
    expect(await estado()).toEqual(antes);
  });

  describe('el alcance sale de la matriz (DT-2)', () => {
    const fila = MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS as unknown as Record<string, unknown>;
    let original: Record<string, unknown>;

    beforeEach(() => {
      original = { ...fila };
    });
    afterEach(() => {
      for (const clave of Object.keys(fila)) delete fila[clave];
      Object.assign(fila, original);
    });

    it('criterio 1: la matriz tiene 31 filas y el permiso no cambia', () => {
      // Historia 036a (criterio 3): la matriz suma VER_AUDITORIA (de 29 a 30).
      expect(Object.keys(MATRIZ_PERMISOS)).toHaveLength(31);
      expect(MATRIZ_PERMISOS.VER_REPORTES_FINANCIEROS).toEqual({ ADMIN: 'TODO', SECRETARIA: 'SU_CAJA' });
    });

    it('criterio 1: con la celda de ADMIN en SU_CAJA o vacía, el administrador recibe 403 (el reporte exige TODO)', async () => {
      for (const celda of ['SU_CAJA', '']) {
        fila['ADMIN'] = celda;
        await esperarError(cookies.admin, 403, 'SIN_PERMISO', `celda «${celda}»`, ['']);
      }
      expect(ctx.lecturasAbiertas()).toBe(0);
    });

    it('criterio 1: con la celda de SECRETARIA en TODO, la secretaria lee la pantalla y el archivo (decide la celda, no el rol)', async () => {
      fila['SECRETARIA'] = 'TODO';

      const json = await ctx.http.get(rutaJson(), cookies.secretaria);
      const archivo = await ctx.http.get(rutaXlsx(), cookies.secretaria);

      expect(reporteDe(json).alcance).toBe('TODO');
      expect(archivo.status, archivo.texto.slice(0, 200)).toBe(200);
    });
  });
});
