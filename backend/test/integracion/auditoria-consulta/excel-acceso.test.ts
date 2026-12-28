// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conexionesInactivasEnTransaccion } from '../../utilidades/caja-historial';
import { esperarHasta, pausa } from '../../utilidades/caja-pdf-concurrencia';
import { esperarCondicion, GeneradorConSenal } from '../../utilidades/caja-pdf-senal';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { conLimite, observar } from '../../utilidades/planes-clases';
import {
  type AppReportes,
  camposDelError,
  codigoDe,
  crearAppReportes,
  exigirGeneradoresInyectables,
  MENSAJE_DE_429,
  type RespuestaReporte,
  rutaDe,
} from '../../utilidades/reportes';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { actualizarUsuario, crearUsuarioDePrueba, fijarEstadoDeAcademia } from '../../utilidades/usuarios';
import { AHORA_036, cerrarApp036, cookieDe, crearEscenario036, type Escenario036, MARZO, sembrar } from './utilidades';
import { ACCION_DESCARGA_AUDITORIA, exigirRutaXlsx, rutaXlsx } from './utilidades-036b';

// Criterio 25 (crítico, sección 2.1, D-23): mismo permiso que la lista; 3 y 4 valen igual; con el turno se vuelve a comprobar la sesión; `despuesDe` es 400.
// Criterio 28: usa la cola de los reportes (429 si no hay lugar); una descarga cortada no se registra.
// La cola es la de la 033 (criterio 37): 2 a la vez, 8 en espera, 2 por persona y 4 por academia.

const generador = new GeneradorConSenal();
let ctx: AppReportes | undefined;
let e: Escenario036;
let lanzadas: Promise<unknown>[] = [];
const cortadas: string[] = [];
const app = (): AppReportes => ctx!;
const admin = (): string => cookieDe(e.adminA);

beforeAll(async () => {
  ctx = await crearAppReportes({ ahora: AHORA_036, excel: generador });
  ctx.app.getHttpServer().on('request', (solicitud: IncomingMessage, respuesta: ServerResponse) => {
    respuesta.once('close', () => {
      if (!respuesta.writableFinished) cortadas.push(solicitud.url ?? '');
    });
  });
});
afterAll(async () => {
  await cerrarApp036(ctx);
});
beforeEach(async () => {
  exigirRutaXlsx(app().app);
  await exigirGeneradoresInyectables();
  e = await crearEscenario036();
  await sembrar({
    academiaId: e.A.id,
    accion: 'CAJA_ABIERTA',
    actorId: e.adminA.id,
    entidad: 'caja',
    entidadId: e.cajaId,
  });
  generador.restablecer();
  app().reiniciarContadores();
  lanzadas = [];
  cortadas.length = 0;
});
afterEach(async () => {
  generador.liberar();
  await Promise.race([Promise.allSettled(lanzadas), pausa(15_000)]);
});

const registradas = async (academiaId = e.A.id): Promise<number> =>
  (await leerAuditoriaDeAcademia(academiaId, ACCION_DESCARGA_AUDITORIA)).length;
const lanzar = (cookie: string, ruta = rutaXlsx(MARZO)) => {
  const descarga = observar(app().http.get(ruta, cookie));
  lanzadas.push(descarga.resultado);
  return descarga;
};
const filasDelDocumento = (datos: unknown): unknown[][] =>
  (datos as { hojas: { tablas: { filas: unknown[][] }[] }[] }).hojas[0]!.tablas[0]!.filas;

function esRechazo(r: RespuestaReporte, estado: number, codigo: string, quien: string): void {
  expect([r.status, codigoDe(r)], `${quien}: ${r.texto.slice(0, 200)}`).toEqual([estado, codigo]);
  expect(r.cacheControl, quien).toBe('no-store');
  expect(r.headers.get('content-disposition'), quien).toBeNull();
  expect(r.headers.get('content-type') ?? '', quien).toContain('application/json');
}

describe('criterio 25: quién y con qué parámetros', () => {
  const malos = `${MARZO}&academiaId=x&desde=basura&despuesDe=1`;

  it('secretaria, entrenador y alumno, 403 SIN_PERMISO antes que los parámetros; sin sesión o Superadmin, 401; nada se arma ni se escribe', async () => {
    generador.liberar();
    for (const consulta of [MARZO, malos]) {
      for (const quien of ['secretariaA', 'entrenadorA', 'alumnoA'] as const) {
        esRechazo(await app().http.get(rutaXlsx(consulta), cookieDe(e[quien])), 403, 'SIN_PERMISO', quien);
      }
      esRechazo(await app().http.get(rutaXlsx(consulta)), 401, 'NO_AUTENTICADO', 'sin sesión');
      esRechazo(
        await app().http.get(rutaXlsx(consulta), cookieDeSesion(e.superadmin, AHORA_036)),
        401,
        'NO_AUTENTICADO',
        'Superadmin',
      );
    }
    expect(generador.llamadas).toEqual([]);
    expect(await registradas()).toBe(0);
  });

  it('academia suspendida o cambio de contraseña pendiente, los 403 de siempre, antes que el permiso', async () => {
    generador.liberar();
    const pendiente = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', debeCambiarClave: true });
    esRechazo(
      await app().http.get(rutaXlsx(malos), cookieDe(pendiente)),
      403,
      'CAMBIO_DE_CLAVE_OBLIGATORIO',
      'clave pendiente',
    );
    await fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA');
    for (const usuario of [e.adminA, e.secretariaA]) {
      esRechazo(await app().http.get(rutaXlsx(malos), cookieDe(usuario)), 403, 'ACADEMIA_SUSPENDIDA', usuario.rol);
    }
    expect(generador.llamadas).toEqual([]);
    expect(await registradas()).toBe(0);
  });

  it.each([
    ['despuesDe', `despuesDe=${randomUUID()}`],
    ['despuesDe', 'despuesDe=no-es-un-uuid'],
    [null, `academiaId=${randomUUID()}`],
    [null, 'limite=1000'],
    [null, 'tipo=CAJA&tipo=PAGOS'],
    ['tipo', 'tipo=NADA'],
    ['quien', 'quien=no-es-un-uuid'],
    ['alumnoId', 'alumnoId=no-es-un-uuid'],
    ['desde', 'desde=basura'],
    ['hasta', 'hasta=2027-04-01'],
    ['desde', 'desde=2026-03-08&hasta=2027-03-08'],
  ])('%s: «%s» es un 400, sin armar ni escribir', async (campo, consulta) => {
    generador.liberar();
    const r = await app().http.get(rutaXlsx(consulta), admin());

    esRechazo(r, 400, 'SOLICITUD_INVALIDA', consulta);
    if (campo !== null) expect(camposDelError(r)).toContain(campo);
    expect(generador.llamadas).toEqual([]);
    expect(await registradas()).toBe(0);
  });

  it('HEAD, POST, PUT, PATCH y DELETE responden 404 y no arman ni escriben', async () => {
    generador.liberar();
    for (const metodo of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      const r = await app().http.enviar(metodo, rutaXlsx(MARZO), admin(), metodo === 'HEAD' ? undefined : {});
      expect(r.status, metodo).toBe(404);
    }
    expect(generador.llamadas).toEqual([]);
    expect(await registradas()).toBe(0);
  });

  it('cada academia solo descarga lo suyo, y con la transacción de A cambiada a B no sale nada', async () => {
    await sembrar({ academiaId: e.B.id, accion: 'CAJA_ABIERTA', actorId: e.adminB.id, entidad: 'caja' });
    generador.liberar();

    const deB = await app().http.get(rutaXlsx(`${MARZO}&alumnoId=${e.x.alumnoId}`), cookieDe(e.adminB));
    expect(deB.status).toBe(200);
    expect(filasDelDocumento(generador.llamadas[0]!.datos)).toEqual([]);
    expect(JSON.stringify(generador.llamadas[0]!.datos)).not.toContain('Camila');

    app().torcerRls(e.B.id);
    try {
      const r = await app().http.get(rutaXlsx(MARZO), admin());
      expect(r.status, r.texto.slice(0, 200)).toBe(200);
      expect(app().transaccionesTorcidas(), 'la lectura no corre en una transacción REPEATABLE READ').toBeGreaterThan(
        0,
      );
      expect(filasDelDocumento(generador.llamadas[1]!.datos)).toEqual([]);
    } finally {
      app().torcerRls(null);
    }
  });
});

describe('criterio 25: la sesión se vuelve a comprobar cuando le toca el turno', () => {
  const CASOS: [string, number, string, () => Promise<unknown>][] = [
    [
      'lo desactivan',
      401,
      'NO_AUTENTICADO',
      () => actualizarUsuario(e.A.id, e.adminA.id, { estado: 'INACTIVO', version_token: 1 }),
    ],
    ['cierra su sesión', 401, 'NO_AUTENTICADO', () => actualizarUsuario(e.A.id, e.adminA.id, { version_token: 1 })],
    ['suspenden la academia', 403, 'ACADEMIA_SUSPENDIDA', () => fijarEstadoDeAcademia(e.A.id, 'SUSPENDIDA')],
    ['pasa a secretaria', 403, 'SIN_PERMISO', () => actualizarUsuario(e.A.id, e.adminA.id, { rol: 'SECRETARIA' })],
    [
      'queda con el cambio de contraseña pendiente',
      403,
      'CAMBIO_DE_CLAVE_OBLIGATORIO',
      () => actualizarUsuario(e.A.id, e.adminA.id, { debe_cambiar_clave: true }),
    ],
  ];

  /** Dos descargas del administrador de B ocupan los dos lugares y la de A espera su turno. */
  async function esperarConLaColaLlena() {
    const deB = [lanzar(cookieDe(e.adminB)), lanzar(cookieDe(e.adminB))];
    await conLimite(generador.esperarEnCurso(2), 'las dos descargas de B no llegaron al generador');
    const deA = lanzar(admin());
    await pausa(300);
    expect(deA.terminada(), 'la de A espera su turno').toBe(false);
    expect(generador.llamadas).toHaveLength(2);
    return { deB, deA };
  }

  it.each(CASOS)(
    'si mientras espera %s, responde %i %s igual que una petición nueva, sin armar el archivo ni registrar',
    async (_caso, estado, codigo, cambiar) => {
      const { deB, deA } = await esperarConLaColaLlena();

      await cambiar();
      expect(generador.soltarUno()).toBe(0);
      const respondio = await esperarHasta(deA.resultado, 5_000);

      expect(respondio, 'no respondió al llegarle el turno: la sesión no se volvió a comprobar').toBeDefined();
      const r = respondio as RespuestaReporte;
      esRechazo(r, estado, codigo, _caso);
      expect(generador.llamadas, 'el generador no recibió la de A').toHaveLength(2);
      expect(await registradas()).toBe(0);
      const nueva = await app().http.get(rutaXlsx(MARZO), admin());
      expect([nueva.status, nueva.body]).toEqual([r.status, r.body]);
      expect(await generador.soltarHastaQueTerminen(deB.map((d) => d.resultado))).toBe(true);
      expect(await conexionesInactivasEnTransaccion()).toEqual([]);
    },
  );

  it('control: sin cambios, la que esperaba responde 200 y queda registrada', async () => {
    const { deB, deA } = await esperarConLaColaLlena();

    expect(await generador.soltarHastaQueTerminen([...deB, deA].map((d) => d.resultado))).toBe(true);

    expect((await deA.resultado).status).toBe(200);
    expect(generador.llamadas).toHaveLength(3);
    expect(await registradas()).toBe(1);
  });
});

describe('criterio 28: la cola de los reportes', () => {
  async function esperar429(cookie: string, contexto: string, ruta = rutaXlsx(MARZO)): Promise<void> {
    const lecturas = app().lecturasAbiertas();
    const llamadas = generador.llamadas.length;
    const antes = await registradas();

    const respuesta = await esperarHasta(lanzar(cookie, ruta).resultado, 5_000);

    expect(respuesta, `${contexto}: no respondió enseguida`).toBeDefined();
    const r = respuesta as RespuestaReporte;
    esRechazo(r, 429, 'DEMASIADAS_SOLICITUDES', contexto);
    expect(r.body?.['mensaje']).toBe(MENSAJE_DE_429);
    expect(app().lecturasAbiertas(), `${contexto}: un 429 no lee`).toBe(lecturas);
    expect(generador.llamadas).toHaveLength(llamadas);
    expect(await registradas()).toBe(antes);
  }

  const dosRetenidas = async (ruta: string) => {
    const descargas = [lanzar(admin(), ruta), lanzar(admin(), ruta)];
    await conLimite(generador.esperarEnCurso(2), 'las dos descargas no llegaron al generador');
    return descargas;
  };
  const terminar = async (descargas: { resultado: Promise<RespuestaReporte> }[]) => {
    expect(await generador.soltarHastaQueTerminen(descargas.map((d) => d.resultado))).toBe(true);
    for (const d of descargas) expect((await d.resultado).status).toBe(200);
  };

  it('2 por persona: la tercera descarga de la auditoría es 429', async () => {
    const descargas = await dosRetenidas(rutaXlsx(MARZO));

    await esperar429(admin(), 'la tercera');

    await terminar(descargas);
    // El generador deja de retener: con el turno libre, la siguiente entra.
    generador.liberar();
    expect((await app().http.get(rutaXlsx(MARZO), admin())).status).toBe(200);
  });

  it('es la misma cola de los demás reportes: con dos de ingresos en curso, la de la auditoría es 429, y al revés', async () => {
    const deIngresos = await dosRetenidas(rutaDe('ingresos', 'xlsx'));
    await esperar429(admin(), 'la auditoría detrás de dos de ingresos');
    await terminar(deIngresos);

    generador.restablecer();
    const deAuditoria = await dosRetenidas(rutaXlsx(MARZO));
    await esperar429(admin(), 'ingresos detrás de dos de la auditoría', rutaDe('ingresos', 'xlsx'));
    await terminar(deAuditoria);
  });

  it('4 por academia: la quinta es 429 y otra academia espera su turno', async () => {
    const otro = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN' });
    const tercero = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN' });
    const deA = await dosRetenidas(rutaXlsx(MARZO));
    const esperando = [lanzar(cookieDe(otro)), lanzar(cookieDe(otro))];
    await pausa(300);

    await esperar429(cookieDe(tercero), 'la quinta de la academia A');
    const deB = lanzar(cookieDe(e.adminB));
    await pausa(300);
    expect(deB.terminada(), 'la de B espera, no recibe 429').toBe(false);

    await terminar([...deA, ...esperando, deB]);
  });
});

describe('criterio 28: una descarga cortada no se registra', () => {
  const vioElCorte = () =>
    esperarCondicion(() => cortadas.some((url) => url.startsWith('/api/auditoria/xlsx')), 10_000);

  it.each(['respeta', 'ignora'] as const)(
    'cortada mientras se arma (el generador %s la señal): no se escribe y libera su lugar',
    async (modo) => {
      generador.modo = modo;
      const cortable = app().descargaCortable(rutaXlsx(MARZO), admin());
      cortable.resultado.catch(() => undefined);
      lanzadas.push(cortable.resultado);
      await conLimite(generador.esperarLlamadas(1), 'la descarga no llegó al generador');

      cortable.cortar();
      expect(await vioElCorte(), 'el servidor vio el corte').toBe(true);
      generador.soltarTodo();
      expect(await esperarCondicion(() => generador.enCurso === 0, 10_000)).toBe(true);
      await pausa(300);

      expect(await registradas()).toBe(0);
      generador.liberar();
      expect((await app().http.get(rutaXlsx(MARZO), admin())).status).toBe(200);
      expect(await registradas()).toBe(1);
    },
  );

  it('cortada mientras espera su turno: no se arma ni se registra', async () => {
    const deB = [lanzar(cookieDe(e.adminB)), lanzar(cookieDe(e.adminB))];
    await conLimite(generador.esperarEnCurso(2), 'las dos descargas de B no llegaron al generador');
    const cortable = app().descargaCortable(rutaXlsx(MARZO), admin());
    cortable.resultado.catch(() => undefined);
    lanzadas.push(cortable.resultado);
    await pausa(300);

    cortable.cortar();
    expect(await vioElCorte(), 'el servidor vio el corte').toBe(true);
    expect(await generador.soltarHastaQueTerminen(deB.map((d) => d.resultado))).toBe(true);
    await pausa(300);

    expect(generador.llamadas, 'solo las dos de B').toHaveLength(2);
    expect(await registradas()).toBe(0);
    expect(await conexionesInactivasEnTransaccion()).toEqual([]);
  });
});
