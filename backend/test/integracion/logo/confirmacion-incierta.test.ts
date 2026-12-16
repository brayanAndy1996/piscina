// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { urlAppPruebas } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_LOGO_ACTUALIZADO,
  archivosDeLogo,
  type AppLogo,
  codigoDeLogo,
  crearAppLogo,
  type EscenarioLogo,
  instantaneaDeLogo,
  leerFilaLogo,
  pngNegro,
  prepararEscenarioLogo,
  sembrarLogo,
  subirLogo,
} from '../../utilidades/escenario-logo';
import { archivosBajo, existeArchivoDeClave, TEXTO_DE_RUTA_EN_EL_ERROR } from '../../utilidades/inscripciones-005b';
import { conUrlDeAppEnElProxy, type ModoDeCorte, ProxyPostgres } from '../../utilidades/proxy-postgres';

// Criterio 8 (crítico, DT-6), la otra mitad: «si la transacción falla con otro error (de la base, la conexión o el `COMMIT`), no se borra ningún archivo y la respuesta es 500 `ERROR_INTERNO`». La transacción de la subida puede fallar con el `COMMIT` ya aplicado en la base (la
// conexión se corta después de que PostgreSQL confirma y antes de que la respuesta llegue a la API) o con el `COMMIT` sin llegar a la base. En los dos casos la API no sabe si la fila cambió, así que no borra ni el archivo nuevo ni el anterior (el peor caso es un archivo sin
// referencia, riesgo aceptado) y responde 500 sin la clave ni la ruta. Invariante: después de cualquier subida, la fila tiene `clave` nula o apunta a un archivo que existe.
// Pruebas deterministas con el proxy TCP de `proxy-postgres.ts`, que corta la conexión en un punto exacto del protocolo: se arma al guardar el archivo (después de la comprobación previa y antes de la transacción de escritura) y la sentencia que marca la transacción es el
// `INSERT` o el `UPDATE` de `logos_academia`.
// Lectura estricta elegida: con `cortarTrasCommit` la fila nueva queda confirmada y con `cortarAntesDelCommit` no; en ambos la respuesta es 500 y ningún archivo se borra.

const MARCA_LOGO = /\b(?:UPDATE\s+(?:ONLY\s+)?|INSERT\s+INTO\s+)(?:"?public"?\.)?"?logos_academia"?\b/i;

describe('criterio 8: la confirmación incierta de la subida del logo', () => {
  let proxy: ProxyPostgres | undefined;
  let ctx: AppLogo | undefined;
  let esc: EscenarioLogo;

  const banco = () => {
    if (!proxy || !ctx) throw new Error('La aplicación de la prueba no se levantó.');
    return { proxy, ctx };
  };

  beforeAll(async () => {
    try {
      proxy = await ProxyPostgres.iniciar(urlAppPruebas(), { marca: MARCA_LOGO });
      const elProxy = proxy;
      ctx = await conUrlDeAppEnElProxy(elProxy, () => crearAppLogo());
    } catch (error) {
      await ctx?.cerrarTodo().catch(() => undefined);
      await proxy?.cerrar();
      throw error;
    }
  });
  beforeEach(async () => {
    const b = banco();
    b.proxy.restablecer();
    b.proxy.reiniciarContador();
    esc = await prepararEscenarioLogo(b.ctx);
  });
  afterEach(() => {
    proxy?.desarmar();
  });
  afterAll(async () => {
    try {
      proxy?.restablecer();
      await ctx?.cerrarTodo();
    } finally {
      await proxy?.cerrar();
    }
  });

  const armarAlGuardar = (modo: ModoDeCorte) => {
    banco().ctx.almacenDeLogo.alGuardar = () => {
      banco().proxy.armar(modo);
      return Promise.resolve();
    };
  };
  const subir = (lado = 200) => subirLogo(banco().ctx, esc.cookies.admin, pngNegro(lado, lado), { plazoMs: 25_000 });

  async function comprobarInvariante(): Promise<void> {
    const clave = (await leerFilaLogo(esc.e.A.id))?.clave ?? null;
    if (clave !== null)
      expect(
        existeArchivoDeClave(banco().ctx.raiz, clave),
        'logos_academia.clave apunta a un archivo que no existe',
      ).toBe(true);
  }

  function comprobarRespuestaDeError(respuesta: Awaited<ReturnType<typeof subir>>, claves: readonly string[]): void {
    expect(respuesta.status, respuesta.texto).toBe(500);
    expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
    for (const secreto of [...claves, 'academias/', TEXTO_DE_RUTA_EN_EL_ERROR, 'logos_academia']) {
      expect(respuesta.texto, `la respuesta lleva ${secreto}`).not.toContain(secreto);
    }
  }

  it('con un logo vigente y el COMMIT confirmado en la base pero cortado antes de llegar a la API (cortarTrasCommit): 500, la fila ya apunta al archivo nuevo y no se borra ni el nuevo ni el anterior', async () => {
    const anterior = await sembrarLogo(banco().ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    armarAlGuardar('cortarTrasCommit');

    const respuesta = await subir();

    expect(
      banco().proxy.cortes,
      'el proxy no cortó ninguna conexión: la subida no usó el UPDATE de logos_academia',
    ).toBe(1);
    const fila = await leerFilaLogo(esc.e.A.id);
    comprobarRespuestaDeError(respuesta, [anterior.clave, fila?.clave as string]);
    expect(fila?.clave, 'el COMMIT sí se aplicó').not.toBe(anterior.clave);
    expect(banco().ctx.almacenDeLogo.operaciones('borrar'), 'no debía borrarse ningún archivo').toEqual([]);
    expect(archivosBajo(banco().ctx.raiz).sort()).toEqual([anterior.clave, fila?.clave as string].sort());
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_ACTUALIZADO)).toHaveLength(1);
    await comprobarInvariante();
  });

  it('con un logo vigente y la conexión cortada antes del COMMIT (cortarAntesDelCommit): 500, la fila sigue con el archivo anterior y no se borra ni el nuevo ni el anterior', async () => {
    const anterior = await sembrarLogo(banco().ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    const filaAntes = await instantaneaDeLogo(esc.e.A.id);
    armarAlGuardar('cortarAntesDelCommit');

    const respuesta = await subir();

    expect(banco().proxy.cortes).toBe(1);
    comprobarRespuestaDeError(respuesta, [anterior.clave]);
    expect(await instantaneaDeLogo(esc.e.A.id)).toBe(filaAntes);
    expect(banco().ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
    expect(archivosDeLogo(banco().ctx.raiz, esc.e.A.id)).toHaveLength(2);
    expect(existeArchivoDeClave(banco().ctx.raiz, anterior.clave)).toBe(true);
    expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_ACTUALIZADO)).toEqual([]);
    await comprobarInvariante();
  });

  it('en la primera subida (sin fila), con la conexión cortada antes del COMMIT: 500, sin fila con logo, y el archivo nuevo queda en el almacén (archivo sin referencia, riesgo aceptado) sin borrarse', async () => {
    armarAlGuardar('cortarAntesDelCommit');

    const respuesta = await subir();

    expect(banco().proxy.cortes).toBe(1);
    comprobarRespuestaDeError(respuesta, []);
    expect((await leerFilaLogo(esc.e.A.id))?.clave ?? null).toBeNull();
    expect(banco().ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
    expect(archivosDeLogo(banco().ctx.raiz, esc.e.A.id)).toHaveLength(1);
    await comprobarInvariante();
  });

  it('en la primera subida, con el COMMIT confirmado y la respuesta cortada: 500, la fila apunta al archivo nuevo, que existe, y no se borra nada', async () => {
    armarAlGuardar('cortarTrasCommit');

    const respuesta = await subir();

    expect(banco().proxy.cortes).toBe(1);
    comprobarRespuestaDeError(respuesta, []);
    const fila = await leerFilaLogo(esc.e.A.id);
    expect(fila?.clave).toBeTruthy();
    expect(banco().ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
    expect(archivosBajo(banco().ctx.raiz)).toEqual([fila?.clave as string]);
    await comprobarInvariante();
  });

  it('un reintento limpio después del corte funciona: 200, y el invariante se mantiene', async () => {
    await sembrarLogo(banco().ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
    armarAlGuardar('cortarAntesDelCommit');
    expect((await subir()).status).toBe(500);
    banco().ctx.almacenDeLogo.alGuardar = undefined;
    banco().proxy.desarmar();

    const respuesta = await subir(220);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(await leerFilaLogo(esc.e.A.id)).toMatchObject({ ancho: 220, alto: 220 });
    await comprobarInvariante();
  });
});
