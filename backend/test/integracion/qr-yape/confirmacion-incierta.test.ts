// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { urlAppPruebas } from '../../utilidades/base-datos';
import { codigoDeLogo, pngNegro } from '../../utilidades/escenario-logo';
import {
  type AppQr,
  crearAppQr,
  type EscenarioQr,
  leerFilaQr,
  prepararEscenarioQr,
  sembrarQr,
  subirQr,
} from '../../utilidades/escenario-qr-yape';
import { archivosBajo, existeArchivoDeClave } from '../../utilidades/inscripciones-005b';
import { conUrlDeAppEnElProxy, type ModoDeCorte, ProxyPostgres } from '../../utilidades/proxy-postgres';

// Criterio 6.2 (crítico), la otra mitad del criterio 8 de 022: si la transacción falla con un error de la base, la conexión o el `COMMIT`, no se borra ningún archivo (la API no sabe si la fila cambió) y responde 500 `ERROR_INTERNO` sin la clave ni la ruta.

const MARCA = /\b(?:UPDATE\s+(?:ONLY\s+)?|INSERT\s+INTO\s+)(?:"?public"?\.)?"?qrs_yape_academia"?\b/i;

describe('criterio 6.2: la confirmación incierta de la subida del QR', () => {
  let proxy: ProxyPostgres | undefined;
  let ctx: AppQr | undefined;
  let esc: EscenarioQr;

  const banco = () => {
    if (!proxy || !ctx) throw new Error('La aplicación de la prueba no se levantó.');
    return { proxy, ctx };
  };

  beforeAll(async () => {
    try {
      proxy = await ProxyPostgres.iniciar(urlAppPruebas(), { marca: MARCA });
      const elProxy = proxy;
      ctx = await conUrlDeAppEnElProxy(elProxy, () => crearAppQr());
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
    esc = await prepararEscenarioQr(b.ctx);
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

  it.each([
    ['cortarTrasCommit', true],
    ['cortarAntesDelCommit', false],
  ] as const satisfies readonly (readonly [ModoDeCorte, boolean])[])(
    '%s: 500 sin secretos, no se borra ni el archivo nuevo ni el anterior y la fila apunta a uno que existe',
    async (modo, quedaConfirmado) => {
      const anterior = await sembrarQr(banco().ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      banco().ctx.almacenDeLogo.alGuardar = () => {
        banco().proxy.armar(modo);
        return Promise.resolve();
      };

      const respuesta = await subirQr(banco().ctx, esc.cookies.admin, pngNegro(200, 200), { plazoMs: 25_000 });

      expect(banco().proxy.cortes, 'la subida no usó el UPDATE ni el INSERT de qrs_yape_academia').toBe(1);
      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
      expect(respuesta.texto).not.toContain('academias/');
      const clave = (await leerFilaQr(esc.e.A.id))?.clave as string;
      expect(clave !== anterior.clave).toBe(quedaConfirmado);
      expect(existeArchivoDeClave(banco().ctx.raiz, clave)).toBe(true);
      expect(banco().ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      expect(archivosBajo(banco().ctx.raiz)).toHaveLength(2);
    },
  );
});
