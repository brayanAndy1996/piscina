// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { urlAppPruebas } from '../../utilidades/base-datos';
import {
  archivosDeFondo,
  cambiosDeFondo,
  crearAppFondos,
  type EscenarioFondos,
  leerFondo,
  prepararFondos,
  sembrarFondo,
  subirFondo,
} from '../../utilidades/escenario-fondos';
import { type AppLogo, codigoDeLogo, pngNegro } from '../../utilidades/escenario-logo';
import { existeArchivoDeClave, TEXTO_DE_RUTA_EN_EL_ERROR } from '../../utilidades/inscripciones-005b';
import { conUrlDeAppEnElProxy, type ModoDeCorte, ProxyPostgres } from '../../utilidades/proxy-postgres';

// Criterio 26 (crítico; criterio 8 de la 022): si la transacción de la subida falla por la base, la conexión o el `COMMIT`, la API no sabe si la fila cambió: no borra ni el archivo nuevo ni el anterior y responde 500 sin la clave ni la ruta.
// El proxy TCP corta la conexión en el `COMMIT` de la transacción que escribe `fondos_academia` (antes de que llegue a la base, o después de aplicado y antes de que la respuesta llegue a la API).

const MARCA_FONDO = /\b(?:UPDATE\s+(?:ONLY\s+)?|INSERT\s+INTO\s+)(?:"?public"?\.)?"?fondos_academia"?\b/i;

describe('criterio 26: la confirmación incierta de la subida de un fondo', () => {
  let proxy: ProxyPostgres | undefined;
  let ctx: AppLogo | undefined;
  let esc: EscenarioFondos;

  const banco = () => {
    if (!proxy || !ctx) throw new Error('La aplicación de la prueba no se levantó.');
    return { proxy, ctx };
  };

  beforeAll(async () => {
    try {
      proxy = await ProxyPostgres.iniciar(urlAppPruebas(), { marca: MARCA_FONDO });
      const elProxy = proxy;
      ctx = await conUrlDeAppEnElProxy(elProxy, () => crearAppFondos());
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
    esc = await prepararFondos(b.ctx);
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
  const subir = () => subirFondo(banco().ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio', pngNegro(200, 200));

  it.each([
    ['cortarTrasCommit', true],
    ['cortarAntesDelCommit', false],
  ] as const)(
    'con %s: 500, no se borra ningún archivo y la fila queda como la dejó la base',
    async (modo, confirmo) => {
      const anterior = await sembrarFondo(banco().ctx.raiz, esc.e.A.id, 'escritorio');
      armarAlGuardar(modo);

      const respuesta = await subir();

      expect(banco().proxy.cortes, 'el proxy no cortó la transacción de fondos_academia').toBe(1);
      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
      const fila = await leerFondo(esc.e.A.id, 'escritorio');
      for (const secreto of [anterior.clave, fila?.clave as string, 'academias/', TEXTO_DE_RUTA_EN_EL_ERROR]) {
        expect(respuesta.texto).not.toContain(secreto);
      }
      expect(fila?.clave !== anterior.clave).toBe(confirmo);
      expect(banco().ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      expect(archivosDeFondo(banco().ctx.raiz, esc.e.A.id)).toHaveLength(2);
      expect(existeArchivoDeClave(banco().ctx.raiz, fila?.clave as string)).toBe(true);
      expect(await cambiosDeFondo(esc.e.A.id)).toHaveLength(confirmo ? 1 : 0);
    },
  );
});
