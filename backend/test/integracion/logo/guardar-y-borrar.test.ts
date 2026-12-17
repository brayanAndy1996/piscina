// spec: 022-logo-academia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conFilaRetenida } from '../../utilidades/carreras';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { transaccionesAbiertasDeLaApp } from '../../utilidades/escenario-carnet';
import {
  ACCION_LOGO_ACTUALIZADO,
  ACCION_LOGO_QUITADO,
  archivosDeLogo,
  type AppLogo,
  codigoDeLogo,
  crearAppLogo,
  type EscenarioLogo,
  instantaneaDeLogo,
  leerFilaLogo,
  pngNegro,
  prepararEscenarioLogo,
  quitarLogo,
  sembrarLogo,
  subirLogo,
} from '../../utilidades/escenario-logo';
import {
  archivosBajo,
  existeArchivoDeClave,
  lineasJson,
  TEXTO_DE_RUTA_EN_EL_ERROR,
} from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';

// Criterio 8 (crítico, DT-6), guardar primero y borrar después: el archivo recodificado se guarda, fuera de toda transacción, con la clave nueva; luego, una transacción de la academia toma el actor vigente y la fila, lee la clave anterior y guarda la nueva con su auditoría; el
// archivo anterior se borra DESPUÉS de confirmar. Si la transacción rechaza ella misma (401 del actor vigente, criterio 5 d), se borra el archivo nuevo y la fila no cambia. Un borrado que falla deja un `warn` con la academia y el tipo del error (nunca la clave ni la ruta) y la
// respuesta no cambia. Si el almacén falla al guardar, 500 `ERROR_INTERNO` y no cambia nada. Invariante: después de cualquier subida, la fila tiene `clave` nula o apunta a un archivo que existe. Con otro error de la transacción (de la base, la conexión o el `COMMIT`) no se borra
// ningún archivo: está en `confirmacion-incierta.test.ts`.
// Criterio 12 (parte de los archivos): «quitar» deja la fila en nulo y, después de confirmar, borra el archivo (un fallo deja un `warn` y la respuesta es la misma, 204).
// Lecturas estrictas elegidas: «fuera de toda transacción» y «después de confirmar» son que, cuando el almacén recibe `guardar` o `borrar`, la API no tiene ninguna transacción abierta y la base ya muestra lo que la transacción confirmó; el `warn` del borrado es una línea de nivel 40 con
// `academiaId` de la sesión y un `error` con el `tipo` (como la foto del panel, 008b), y ninguna línea del registro lleva la clave, `academias/`, el texto del error del almacén ni la versión.

const NIVEL_WARN = 40;

describe('criterio 8: guardar primero y borrar después', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppLogo;
  let esc: EscenarioLogo;

  beforeAll(async () => {
    ctx = await crearAppLogo({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioLogo(ctx);
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (lado = 200) => subirLogo(ctx, esc.cookies.admin, pngNegro(lado, lado), { plazoMs: 20_000 });
  const auditorias = (accion: string) => leerAuditoriaDeAcademia(esc.e.A.id, accion);
  /** Los `warn` de un fallo del almacén: llevan `error: { tipo }` (el aviso del actor que ya no está vigente no cuenta). */
  const avisos = () =>
    lineasJson(lineas).filter(
      (linea) =>
        linea['level'] === NIVEL_WARN && linea['error'] !== undefined && JSON.stringify(linea).includes(esc.e.A.id),
    );

  /** El invariante: la fila tiene `clave` nula o apunta a un archivo que existe. */
  async function comprobarInvariante(): Promise<void> {
    const clave = (await leerFilaLogo(esc.e.A.id))?.clave ?? null;
    if (clave !== null)
      expect(existeArchivoDeClave(ctx.raiz, clave), 'logos_academia.clave apunta a un archivo que no existe').toBe(
        true,
      );
  }

  async function esperarAvisos(n: number): Promise<Record<string, unknown>[]> {
    await esperarHasta(() => avisos().length >= n);
    return avisos();
  }

  function comprobarAvisoSinSecretos(aviso: Record<string, unknown>, claves: readonly string[]): void {
    expect(aviso['academiaId']).toBe(esc.e.A.id);
    const error = aviso['error'] as Record<string, unknown> | undefined;
    expect(error, 'el warn debe traer error: { tipo }').toBeDefined();
    expect(Object.keys(error ?? {}), 'solo el tipo del error, sin message, stack ni otras propiedades').toEqual([
      'tipo',
    ]);
    expect(typeof error?.['tipo']).toBe('string');
    const texto = JSON.stringify(aviso);
    for (const secreto of [...claves, 'academias/', TEXTO_DE_RUTA_EN_EL_ERROR]) {
      expect(texto, `el warn lleva ${secreto}`).not.toContain(secreto);
    }
  }

  describe('el orden: guardar, confirmar y borrar lo anterior', () => {
    it('la primera subida guarda el archivo antes de que la fila exista y fuera de toda transacción; no borra nada', async () => {
      let filaAlGuardar: unknown = 'sin leer';
      let transaccionesAlGuardar = -1;
      ctx.almacenDeLogo.alGuardar = async () => {
        transaccionesAlGuardar = await transaccionesAbiertasDeLaApp();
        filaAlGuardar = await leerFilaLogo(esc.e.A.id);
      };

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(transaccionesAlGuardar, 'la API tenía una transacción abierta al guardar el archivo').toBe(0);
      expect(filaAlGuardar, 'la fila ya existía cuando se guardó el archivo').toBeUndefined();
      expect(ctx.almacenDeLogo.operaciones('guardar')).toHaveLength(1);
      expect(ctx.almacenDeLogo.operaciones('guardar')[0]?.academiaId).toBe(esc.e.A.id);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      await comprobarInvariante();
    });

    it('la segunda subida guarda la clave nueva, confirma y solo entonces borra la anterior: al borrar, la fila ya apunta a la nueva y no hay transacciones abiertas', async () => {
      const anterior = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      let claveEnLaBaseAlBorrar: string | null = null;
      let transaccionesAlBorrar = -1;
      let existiaAnteriorAlBorrar = false;
      let existiaNuevoAlBorrar = false;
      ctx.almacenDeLogo.alBorrar = async (_academia, clave) => {
        transaccionesAlBorrar = await transaccionesAbiertasDeLaApp();
        claveEnLaBaseAlBorrar = (await leerFilaLogo(esc.e.A.id))?.clave ?? null;
        existiaAnteriorAlBorrar = existeArchivoDeClave(ctx.raiz, clave);
        existiaNuevoAlBorrar = claveEnLaBaseAlBorrar !== null && existeArchivoDeClave(ctx.raiz, claveEnLaBaseAlBorrar);
      };

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(200);
      const fila = await leerFilaLogo(esc.e.A.id);
      expect(fila?.clave).not.toBe(anterior.clave);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: anterior.clave }]);
      expect(claveEnLaBaseAlBorrar, 'al borrar lo anterior, la base debía mostrar ya la clave nueva').toBe(fila?.clave);
      expect(transaccionesAlBorrar, 'la API tenía una transacción abierta al borrar el archivo anterior').toBe(0);
      expect(existiaAnteriorAlBorrar).toBe(true);
      expect(existiaNuevoAlBorrar).toBe(true);
      // El orden de las llamadas al almacén: primero guardar, después borrar.
      expect(ctx.almacenDeLogo.llamadas.map((llamada) => llamada.operacion)).toEqual(['guardar', 'borrar']);
      expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toEqual([fila?.clave]);
      await comprobarInvariante();
    });

    it('quitar: confirma la fila en nulo y solo entonces borra el archivo (sin transacciones abiertas)', async () => {
      const anterior = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      let claveEnLaBaseAlBorrar: string | null = 'sin leer';
      let transaccionesAlBorrar = -1;
      ctx.almacenDeLogo.alBorrar = async () => {
        transaccionesAlBorrar = await transaccionesAbiertasDeLaApp();
        claveEnLaBaseAlBorrar = (await leerFilaLogo(esc.e.A.id))?.clave ?? null;
      };

      const respuesta = await quitarLogo(ctx, esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(204);
      expect(claveEnLaBaseAlBorrar, 'al borrar el archivo, la base debía mostrar ya la fila en nulo').toBeNull();
      expect(transaccionesAlBorrar).toBe(0);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: anterior.clave }]);
      expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toEqual([]);
    });
  });

  describe('el almacén falla al guardar', () => {
    it('con un logo vigente: 500 ERROR_INTERNO sin la clave ni la ruta, la fila y el archivo anterior no cambian, no se borra nada y no se audita', async () => {
      const anterior = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      const filaAntes = await instantaneaDeLogo(esc.e.A.id);
      ctx.almacenDeLogo.fallarGuardar = true;

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
      expect(respuesta.texto).not.toContain(TEXTO_DE_RUTA_EN_EL_ERROR);
      expect(respuesta.texto).not.toContain('academias/');
      expect(await instantaneaDeLogo(esc.e.A.id)).toBe(filaAntes);
      expect(archivosBajo(ctx.raiz)).toEqual([anterior.clave]);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      expect(await auditorias(ACCION_LOGO_ACTUALIZADO)).toEqual([]);
      await comprobarInvariante();
    });

    it('sin logo (primera subida): 500 ERROR_INTERNO, no queda ninguna fila con logo ni ningún archivo', async () => {
      ctx.almacenDeLogo.fallarGuardar = true;

      const respuesta = await subir();

      expect(respuesta.status).toBe(500);
      expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
      expect((await leerFilaLogo(esc.e.A.id))?.clave ?? null).toBeNull();
      expect(archivosBajo(ctx.raiz)).toEqual([]);
      expect(await auditorias(ACCION_LOGO_ACTUALIZADO)).toEqual([]);
    });

    it('después del fallo, una subida correcta funciona: 200 y el logo queda guardado', async () => {
      ctx.almacenDeLogo.fallarGuardar = true;
      await subir();
      ctx.almacenDeLogo.fallarGuardar = false;

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(200);
      await comprobarInvariante();
      expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toHaveLength(1);
    });
  });

  describe('el almacén falla al borrar', () => {
    it('subir: 200 con la misma respuesta, la fila apunta al archivo nuevo, el anterior queda sin referencia y el registro técnico deja un warn con la academia y el tipo del error (sin la clave ni la ruta)', async () => {
      const anterior = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      ctx.almacenDeLogo.fallarBorrar = true;

      const respuesta = await subir(250);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(Object.keys((respuesta.body as { logo: object }).logo).sort()).toEqual(['actualizadoEn', 'alto', 'ancho']);
      const fila = await leerFilaLogo(esc.e.A.id);
      expect(fila?.clave).not.toBe(anterior.clave);
      expect(archivosBajo(ctx.raiz).sort()).toEqual([anterior.clave, fila?.clave as string].sort());
      expect(await auditorias(ACCION_LOGO_ACTUALIZADO)).toHaveLength(1);
      const lista = await esperarAvisos(1);
      expect(lista).toHaveLength(1);
      comprobarAvisoSinSecretos(lista[0] as Record<string, unknown>, [
        anterior.clave,
        fila?.clave as string,
        fila?.version as string,
      ]);
      await comprobarInvariante();
    });

    it('quitar: 204 (la misma respuesta), la fila queda en nulo, el archivo queda sin referencia y deja el warn sin la clave ni la ruta', async () => {
      const anterior = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      ctx.almacenDeLogo.fallarBorrar = true;

      const respuesta = await quitarLogo(ctx, esc.cookies.admin);

      expect(respuesta.status, respuesta.texto).toBe(204);
      expect((await leerFilaLogo(esc.e.A.id))?.clave).toBeNull();
      expect(archivosBajo(ctx.raiz)).toEqual([anterior.clave]);
      expect(await auditorias(ACCION_LOGO_QUITADO)).toHaveLength(1);
      const lista = await esperarAvisos(1);
      expect(lista).toHaveLength(1);
      comprobarAvisoSinSecretos(lista[0] as Record<string, unknown>, [anterior.clave, anterior.version]);
    });

    it('la primera subida no intenta borrar nada y no deja ningún warn', async () => {
      ctx.almacenDeLogo.fallarBorrar = true;

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      expect(avisos()).toEqual([]);
    });
  });

  describe('la transacción rechaza ella misma: el administrador deja de estar vigente mientras se sube (criterios 5 d y 8)', () => {
    it.each([
      { cambio: 'desactivar' as const, con: 'con un logo vigente' },
      { cambio: 'solo-version' as const, con: 'con un logo vigente (cierre de sesión en otro dispositivo)' },
    ])(
      '$con ($cambio): 401 NO_AUTENTICADO, se borra el archivo nuevo, la fila y el archivo anterior no cambian y no se audita',
      async ({ cambio }) => {
        const anterior = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
        const filaAntes = await instantaneaDeLogo(esc.e.A.id);

        const { resultado, esperoElBloqueo } = await conFilaRetenida({
          academiaId: esc.e.A.id,
          actorId: esc.e.adminA.id,
          cambio,
          liberar: 'COMMIT',
          enviar: () => subir(),
        });

        expect(esperoElBloqueo, 'la subida debía quedar esperando el bloqueo del actor dentro de la transacción').toBe(
          true,
        );
        expect(resultado.status, resultado.texto).toBe(401);
        expect(codigoDeLogo(resultado)).toBe('NO_AUTENTICADO');
        expect(await instantaneaDeLogo(esc.e.A.id)).toBe(filaAntes);
        expect(archivosBajo(ctx.raiz), 'debía quedar solo el archivo anterior (el nuevo se borra)').toEqual([
          anterior.clave,
        ]);
        const guardados = ctx.almacenDeLogo.operaciones('guardar');
        expect(guardados).toHaveLength(1);
        expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([
          { academiaId: esc.e.A.id, clave: guardados[0]?.clave },
        ]);
        expect(await auditorias(ACCION_LOGO_ACTUALIZADO)).toEqual([]);
        await comprobarInvariante();
      },
    );

    it('sin logo vigente: 401, no se crea ninguna fila con logo y el archivo nuevo se borra (la carpeta queda vacía)', async () => {
      const { resultado } = await conFilaRetenida({
        academiaId: esc.e.A.id,
        actorId: esc.e.adminA.id,
        cambio: 'desactivar',
        liberar: 'COMMIT',
        enviar: () => subir(),
      });

      expect(resultado.status).toBe(401);
      expect((await leerFilaLogo(esc.e.A.id))?.clave ?? null).toBeNull();
      expect(archivosBajo(ctx.raiz)).toEqual([]);
      expect(await auditorias(ACCION_LOGO_ACTUALIZADO)).toEqual([]);
    });

    it('si, además, el borrado del archivo nuevo falla: 401 igual, deja un warn sin la clave ni la ruta y la fila no cambia', async () => {
      const anterior = await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      ctx.almacenDeLogo.fallarBorrar = true;

      const { resultado } = await conFilaRetenida({
        academiaId: esc.e.A.id,
        actorId: esc.e.adminA.id,
        cambio: 'desactivar',
        liberar: 'COMMIT',
        enviar: () => subir(),
      });

      expect(resultado.status).toBe(401);
      const guardado = ctx.almacenDeLogo.operaciones('guardar')[0]?.clave as string;
      expect((await leerFilaLogo(esc.e.A.id))?.clave).toBe(anterior.clave);
      const lista = await esperarAvisos(1);
      expect(lista).toHaveLength(1);
      comprobarAvisoSinSecretos(lista[0] as Record<string, unknown>, [guardado, anterior.clave]);
      await comprobarInvariante();
    });

    it('control: si la prueba solo retiene el bloqueo del actor sin cambiarlo y confirma, la subida termina en 200', async () => {
      const { resultado } = await conFilaRetenida({
        academiaId: esc.e.A.id,
        actorId: esc.e.adminA.id,
        cambio: 'bloquear-sin-cambiar',
        liberar: 'COMMIT',
        enviar: () => subir(),
      });

      expect(resultado.status, resultado.texto).toBe(200);
      await comprobarInvariante();
    });
  });

  describe('invariante tras cualquier subida', () => {
    it('tras una serie de subidas, quitar y subidas con fallos del almacén, la fila siempre es nula o apunta a un archivo que existe', async () => {
      await subir(120);
      await comprobarInvariante();
      ctx.almacenDeLogo.fallarGuardar = true;
      await subir(130);
      await comprobarInvariante();
      ctx.almacenDeLogo.fallarGuardar = false;
      ctx.almacenDeLogo.fallarBorrar = true;
      await subir(140);
      await comprobarInvariante();
      await quitarLogo(ctx, esc.cookies.admin);
      await comprobarInvariante();
      ctx.almacenDeLogo.fallarBorrar = false;
      await subir(150);
      await comprobarInvariante();

      expect((await leerFilaLogo(esc.e.A.id))?.ancho).toBe(150);
    });
  });
});
