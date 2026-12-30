// spec: 047-carnets (pruebas protegidas)
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { urlAppPruebas, urlPropietarioPruebas } from '../../utilidades/base-datos';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import {
  AlmacenDeFallosDePrueba,
  archivosBajo,
  existeArchivoDeClave,
  lineasJson,
  png,
} from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';
import { conUrlDeAppEnElProxy, type ModoDeCorte, ProxyPostgres } from '../../utilidades/proxy-postgres';
import { contarAuditoria } from '../../utilidades/usuarios';
import {
  ACCION_FOTO_ENTRENADOR,
  claveDeFoto,
  crearApp047,
  type Escenario047,
  prepararEscenario047,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaFotoEntrenador,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterio 12 (crítico; 005, criterios 61 y 64): con un fallo al confirmar se relee la fila antes de borrar nada. b1) quedó la clave nueva: 204 y se borra el
// anterior; b2) no quedó: se borra el nuevo, el anterior no se toca y 500; b3) la relectura también falla: no se borra nada y 500. En los tres queda un `warn`
// de confirmación incierta, con la academia y el tipo del error, sin la clave ni datos personales. La relectura espera a una transacción que sigue abierta,
// también cuando es la primera foto y la fila todavía no se ve. El proxy corta la conexión en la transacción que escribe en `fotos_entrenadores`.

const ESCRIBE_LA_FOTO = /\b(?:INSERT\s+INTO|UPDATE(?:\s+ONLY)?)\s+(?:"?public"?\.)?"?fotos_entrenadores"?\b/i;
const LIMITE_DE_SEGURIDAD_MS = 15_000;
const SIN_ESPERA = 'la relectura no esperó a la transacción original';

type Cual = 'propia' | 'personal';
const CUALES: readonly Cual[] = ['propia', 'personal'];

const pausa = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

describe('la confirmación incierta de la foto del entrenador (criterio 12)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let proxy: ProxyPostgres | undefined;
  let ctx: AppCarnet | undefined;
  let fallos: AlmacenDeFallosDePrueba | undefined;
  let vigia: pg.Client | undefined;
  let esc: Escenario047;

  const banco = () => {
    if (!proxy || !ctx || !fallos || !vigia) throw new Error('La aplicación de la prueba no se levantó.');
    return { proxy, ctx, fallos, vigia };
  };

  beforeAll(async () => {
    try {
      proxy = await ProxyPostgres.iniciar(urlAppPruebas(), { marca: ESCRIBE_LA_FOTO });
      const elProxy = proxy;
      ctx = await conUrlDeAppEnElProxy(elProxy, () =>
        crearApp047({
          nivelRegistro: 'trace',
          destinoRegistro: destino,
          envolverAlmacen: (real) => {
            fallos = new AlmacenDeFallosDePrueba(real);
            return fallos;
          },
        }),
      );
      vigia = new pg.Client({ connectionString: urlPropietarioPruebas() });
      await vigia.connect();
    } catch (error) {
      await vigia?.end().catch(() => undefined);
      await ctx?.cerrarTodo().catch(() => undefined);
      await proxy?.cerrar();
      throw error;
    }
  });

  beforeEach(async () => {
    const b = banco();
    b.proxy.restablecer();
    b.proxy.reiniciarContador();
    esc = await prepararEscenario047(b.ctx);
    b.fallos.alGuardar = undefined;
    b.fallos.llamadas.length = 0;
    lineas.length = 0;
  });

  afterEach(async () => {
    if (fallos) fallos.alGuardar = undefined;
    proxy?.desarmar();
    if (proxy && proxy.pidRetenido !== null) await proxy.descartar().catch(() => undefined);
  });

  afterAll(async () => {
    try {
      proxy?.restablecer();
      await vigia?.end().catch(() => undefined);
      await ctx?.cerrarTodo();
    } finally {
      await proxy?.cerrar();
    }
  });

  const subir = (cual: Cual, lado: number, plazoMs = 25_000) => {
    const b = banco();
    const cookies = sesiones(b.ctx, esc);
    const opciones = { cuerpo: png(lado, lado), plazoMs };
    return cual === 'propia'
      ? subirFotoDeEntrenador(b.ctx, RUTA_MI_FOTO_ENTRENADOR, cookies.e1, opciones)
      : subirFotoDeEntrenador(b.ctx, rutaFotoEntrenador(esc.e1.id), cookies.secretaria, opciones);
  };
  const clave = () => claveDeFoto(esc.A.id, esc.e1.id);
  const archivos = () => archivosBajo(banco().ctx.raiz);
  const existe = (una: string) => existeArchivoDeClave(banco().ctx.raiz, una);
  const auditorias = () => contarAuditoria(esc.A.id, ACCION_FOTO_ENTRENADOR);
  const ordenadas = (claves: string[]) => [...claves].sort((a, b) => a.localeCompare(b));

  const armarAlGuardar = (modo: ModoDeCorte) => {
    banco().fallos.alGuardar = () => {
      banco().proxy.armar(modo);
      return Promise.resolve();
    };
  };
  const desarmar = () => {
    banco().fallos.alGuardar = undefined;
    banco().proxy.desarmar();
  };

  async function subirPrimera(cual: Cual): Promise<string> {
    const respuesta = await subir(cual, 100);
    expect(respuesta.status, respuesta.texto).toBe(204);
    const primera = await clave();
    expect(primera).not.toBeNull();
    lineas.length = 0;
    return primera as string;
  }

  /** El `warn` de la incertidumbre y ninguna línea con datos personales ni con la clave. */
  async function comprobarRegistro(claves: string[]): Promise<void> {
    const avisos = () => lineasJson(lineas).filter((l) => l['level'] === 40 && /incierta/i.test(String(l['msg'])));
    await esperarHasta(() => avisos().length >= 1);
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]?.['academiaId']).toBe(esc.A.id);
    expect(Object.keys((avisos()[0]?.['error'] as Record<string, unknown>) ?? {})).toEqual(['tipo']);
    const registro = lineas.join('\n');
    for (const secreto of [esc.e1.dni, ...claves]) {
      expect(registro, `alguna línea del registro lleva ${secreto}`).not.toContain(secreto);
    }
  }

  describe('la base confirmó y la API no se entera', () => {
    it.each(CUALES)('ruta %s, con foto anterior: 204, queda solo la nueva y una auditoría más', async (cual) => {
      const primera = await subirPrimera(cual);
      const antes = await auditorias();
      armarAlGuardar('cortarTrasCommit');

      const respuesta = await subir(cual, 140);
      desarmar();

      expect(banco().proxy.cortes, 'el proxy debía cortar en el COMMIT').toBe(1);
      expect(respuesta.status, respuesta.texto).toBe(204);
      const nueva = (await clave()) as string;
      expect(nueva).not.toBe(primera);
      expect(archivos()).toEqual([nueva]);
      expect(await auditorias()).toBe(antes + 1);
      await comprobarRegistro([primera, nueva]);
    });

    it.each(CUALES)('ruta %s, primera foto: 204 y el archivo de la fila existe', async (cual) => {
      armarAlGuardar('cortarTrasCommit');

      const respuesta = await subir(cual, 120);
      desarmar();

      expect(banco().proxy.cortes).toBe(1);
      expect(respuesta.status, respuesta.texto).toBe(204);
      const nueva = (await clave()) as string;
      expect(nueva).not.toBeNull();
      expect(archivos()).toEqual([nueva]);
      expect(await auditorias()).toBe(1);
    });
  });

  describe('la base revierte', () => {
    it.each(CUALES)('ruta %s, con foto anterior: 500, sigue la anterior y el archivo nuevo se borra', async (cual) => {
      const primera = await subirPrimera(cual);
      const antes = await auditorias();
      armarAlGuardar('cortarAntesDelCommit');

      const respuesta = await subir(cual, 140);
      desarmar();

      expect(banco().proxy.cortes, 'el proxy debía cortar antes del COMMIT').toBe(1);
      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(respuesta.body?.['codigo']).toBe('ERROR_INTERNO');
      expect(await clave()).toBe(primera);
      expect(archivos()).toEqual([primera]);
      expect(await auditorias()).toBe(antes);
      await comprobarRegistro([primera]);
    });

    it('primera foto: 500 y no quedan ni fila ni archivos', async () => {
      armarAlGuardar('cortarAntesDelCommit');

      const respuesta = await subir('propia', 120);
      desarmar();

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(await clave()).toBeNull();
      expect(archivos()).toEqual([]);
      expect(await auditorias()).toBe(0);
    });
  });

  it('la base confirmó y la relectura también falla: 500 sin borrar ninguno de los dos archivos', async () => {
    const primera = await subirPrimera('propia');
    armarAlGuardar('caer');

    const respuesta = await subir('propia', 140, 60_000);
    desarmar();
    const cortes = banco().proxy.cortes;
    banco().proxy.restablecer();

    expect(cortes).toBe(1);
    expect(respuesta.status, respuesta.texto).toBe(500);
    expect(respuesta.body?.['codigo']).toBe('ERROR_INTERNO');
    const nueva = (await clave()) as string;
    expect(nueva).not.toBe(primera);
    expect(existe(nueva), 'se borró el archivo nuevo sin saber si la foto quedó').toBe(true);
    expect(existe(primera), 'se borró el anterior sin saber si la foto quedó').toBe(true);
    expect(archivos()).toEqual(ordenadas([primera, nueva]));
  }, 120_000);

  /** Sube con el `COMMIT` retenido; cuando alguien espera esa transacción (o la subida ya respondió), la libera o la descarta. */
  async function subirConCommitRetenido(cual: Cual, accion: 'liberar' | 'descartar') {
    const b = banco();
    armarAlGuardar('retenerCommit');
    let terminada = false;
    const peticion = subir(cual, 140).finally(() => {
      terminada = true;
    });
    peticion.catch(() => undefined);
    let esperoElBloqueo = false;
    const limite = Date.now() + LIMITE_DE_SEGURIDAD_MS;
    while (!terminada && Date.now() < limite) {
      const pid = b.proxy.pidRetenido;
      if (pid !== null) {
        const { rows } = await b.vigia.query(
          'SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))',
          [pid],
        );
        if (rows.length > 0) {
          esperoElBloqueo = true;
          break;
        }
      }
      await pausa(5);
    }
    const respondioAntes = terminada;
    desarmar();
    if (b.proxy.pidRetenido !== null) {
      if (accion === 'liberar') await b.proxy.liberar();
      else await b.proxy.descartar();
    }
    return { respuesta: await peticion, esperoElBloqueo, respondioAntes };
  }

  describe('el COMMIT llega tarde: la relectura espera', () => {
    it.each(CUALES.flatMap((cual) => [false, true].map((conAnterior) => [cual, conAnterior] as const)))(
      'ruta %s (con foto anterior: %s): al confirmarse, 204 y queda solo el archivo de la fila',
      async (cual, conAnterior) => {
        const primera = conAnterior ? await subirPrimera(cual) : null;

        const resultado = await subirConCommitRetenido(cual, 'liberar');

        expect(resultado.esperoElBloqueo, SIN_ESPERA).toBe(true);
        expect(resultado.respondioAntes, SIN_ESPERA).toBe(false);
        expect(resultado.respuesta.status, resultado.respuesta.texto).toBe(204);
        const nueva = (await clave()) as string;
        expect(nueva).not.toBeNull();
        expect(nueva).not.toBe(primera);
        expect(existe(nueva), 'la fila apunta a un archivo borrado').toBe(true);
        expect(archivos()).toEqual([nueva]);
      },
      60_000,
    );

    it.each([false, true])(
      'descartado (con foto anterior: %s): 500, la fila queda como estaba y sin archivos nuevos',
      async (conAnterior) => {
        const primera = conAnterior ? await subirPrimera('propia') : null;

        const resultado = await subirConCommitRetenido('propia', 'descartar');

        expect(resultado.esperoElBloqueo, SIN_ESPERA).toBe(true);
        expect(resultado.respondioAntes, SIN_ESPERA).toBe(false);
        expect(resultado.respuesta.status, resultado.respuesta.texto).toBe(500);
        expect(await clave()).toBe(primera);
        expect(archivos()).toEqual(primera === null ? [] : [primera]);
      },
      60_000,
    );
  });
});
