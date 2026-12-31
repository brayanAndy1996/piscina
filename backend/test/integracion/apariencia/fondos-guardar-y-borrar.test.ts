// spec: 048-apariencia-academia (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { sembrarColores, leerFila as leerFilaDeColores, guardar } from '../../utilidades/escenario-apariencia';
import { transaccionesAbiertasDeLaApp } from '../../utilidades/escenario-carnet';
import {
  ACCION_FONDO_ACTUALIZADO,
  ACCION_FONDO_QUITADO,
  aparienciaDe,
  archivosDeFondo,
  cambiosDeFondo,
  consultarApariencia,
  crearAppFondos,
  type EscenarioFondos,
  type Forma,
  FORMAS,
  instantanea,
  leerFondo,
  prepararFondos,
  quitarFondo,
  sembrarFondo,
  subirFondo,
} from '../../utilidades/escenario-fondos';
import { type AppLogo, codigoDeLogo, pngNegro } from '../../utilidades/escenario-logo';
import {
  archivosBajo,
  existeArchivoDeClave,
  lineasJson,
  TEXTO_DE_RUTA_EN_EL_ERROR,
} from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro, esperarHasta } from '../../utilidades/modulos';

// Criterio 22 (crítico): `PUT …/fondos/{forma}` responde 200 con lo mismo que el `GET`; cambiar una forma no toca la otra ni los colores; el `GET` agrega `fondos: { escritorio, celular }`, cada uno `null` o `{ ancho, alto, version, actualizadoEn }`.
// Criterio 26 (crítico): archivo nuevo con clave del servidor fuera de toda transacción; transacción con la fila y la auditoría; después de confirmar se borra el anterior. Con otro error no se borra nada y la respuesta es 500. La fila nunca apunta a un
// archivo que no existe, y la clave y la ruta no salen en el registro técnico (el detalle del borrado fallido es el del criterio 8 de la 022: un `warn` con la academia y el tipo del error).
// Criterio 29 (crítico): `DELETE` responde 204, borra el archivo después de confirmar y audita; idempotente: sin imagen responde 204 sin escribir ni auditar.
// La suspensión a mitad de una subida está en `fondos-suspension.test.ts` y la confirmación incierta en `fondos-confirmacion-incierta.test.ts`.

const NIVEL_WARN = 40;

const quitarFallo = async () => {
  await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_fallo_048b() CASCADE');
};

async function provocarFalloDeAuditoria(): Promise<void> {
  await ejecutarComo(
    'propietario',
    `CREATE OR REPLACE FUNCTION public.zz_fallo_048b() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'falla de auditoría provocada por la prueba'; END $$`,
  );
  // Sin `EXECUTE` para `PUBLIC`: la comprobación del rol de la API rechaza funciones ejecutables en `public`. El disparador no lo necesita.
  await ejecutarComo('propietario', 'REVOKE ALL ON FUNCTION public.zz_fallo_048b() FROM PUBLIC');
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER zz_fallo_048b BEFORE INSERT ON public.auditoria FOR EACH ROW
       WHEN (NEW.accion IN ('${ACCION_FONDO_ACTUALIZADO}', '${ACCION_FONDO_QUITADO}')) EXECUTE FUNCTION public.zz_fallo_048b()`,
  );
}

describe('criterios 22, 26 y 29: guardar y quitar las imágenes de fondo', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppLogo;
  let esc: EscenarioFondos;

  beforeAll(async () => {
    ctx = await crearAppFondos({ nivelRegistro: 'trace', destinoRegistro: destino });
  });
  beforeEach(async () => {
    await quitarFallo();
    esc = await prepararFondos(ctx);
    lineas.length = 0;
  });
  afterEach(async () => {
    await quitarFallo();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (forma: Forma = 'escritorio', lado = 200) =>
    subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma, pngNegro(lado, lado));
  const quitar = (forma: Forma = 'escritorio') => quitarFondo(ctx, esc.cookies.superadmin, esc.e.A.id, forma);
  const ver = async () => aparienciaDe(await consultarApariencia(ctx, esc.cookies.superadmin, esc.e.A.id));
  const avisos = () =>
    lineasJson(lineas).filter(
      (linea) =>
        linea['level'] === NIVEL_WARN && linea['error'] !== undefined && JSON.stringify(linea).includes(esc.e.A.id),
    );

  async function comprobarInvariante(): Promise<void> {
    for (const forma of FORMAS) {
      const clave = (await leerFondo(esc.e.A.id, forma))?.clave ?? null;
      if (clave !== null)
        expect(existeArchivoDeClave(ctx.raiz, clave), `${forma} apunta a un archivo que no existe`).toBe(true);
    }
  }

  function comprobarRegistroSinClaves(claves: readonly string[]): void {
    for (const linea of lineas) {
      for (const secreto of [
        ...claves,
        `academias/${esc.e.A.id}/fondos`,
        '/fondos/escritorio-',
        TEXTO_DE_RUTA_EN_EL_ERROR,
      ]) {
        expect(linea, `el registro técnico lleva ${secreto}`).not.toContain(secreto);
      }
    }
  }

  describe('criterio 22: la respuesta y la consulta', () => {
    it('sin nada elegido, el GET responde los colores en null y los dos fondos en null, sin escribir', async () => {
      const respuesta = await consultarApariencia(ctx, esc.cookies.superadmin, esc.e.A.id);

      expect(aparienciaDe(respuesta)).toEqual({
        colorBotones: null,
        colorEncabezados: null,
        fondos: { escritorio: null, celular: null },
      });
      for (const forma of FORMAS) expect(await leerFondo(esc.e.A.id, forma)).toBeUndefined();
    });

    it('el PUT responde lo mismo que el GET, con ancho, alto, versión y fecha, y no-store', async () => {
      await sembrarColores(esc.e.A.id, '#111111', '#222222');

      const respuesta = await subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio', pngNegro(300, 200));

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.headers.get('cache-control')).toBe('no-store');
      const fila = await leerFondo(esc.e.A.id, 'escritorio');
      expect(respuesta.body).toEqual({
        colorBotones: '#111111',
        colorEncabezados: '#222222',
        fondos: {
          escritorio: { ancho: 300, alto: 200, version: fila?.version, actualizadoEn: expect.any(String) as unknown },
          celular: null,
        },
      });
      const actualizadoEn = (respuesta.body as unknown as { fondos: { escritorio: { actualizadoEn: string } } }).fondos
        .escritorio.actualizadoEn;
      expect(actualizadoEn).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);
      expect((await consultarApariencia(ctx, esc.cookies.superadmin, esc.e.A.id)).body).toEqual(respuesta.body);
      for (const secreto of [esc.e.A.id, 'academias/', fila?.clave as string, '"bytes"', '"clave"']) {
        expect(respuesta.texto, `la respuesta lleva ${secreto}`).not.toContain(secreto);
      }
    });

    it('guardar los colores después responde también los fondos', async () => {
      await subir('celular', 120);
      const fila = await leerFondo(esc.e.A.id, 'celular');

      const respuesta = await guardar(
        ctx,
        esc.e.A.id,
        { colorBotones: '#333333', colorEncabezados: null },
        esc.cookies.superadmin,
      );

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.body).toEqual({
        colorBotones: '#333333',
        colorEncabezados: null,
        fondos: {
          escritorio: null,
          celular: expect.objectContaining({ ancho: 120, alto: 120, version: fila?.version }) as unknown,
        },
      });
    });

    it('cambiar una forma no toca la otra ni los colores', async () => {
      await sembrarColores(esc.e.A.id, '#111111', '#222222');
      const celular = await sembrarFondo(ctx.raiz, esc.e.A.id, 'celular');
      const filaCelular = await leerFondo(esc.e.A.id, 'celular');
      const colores = await leerFilaDeColores(esc.e.A.id);

      expect((await subir('escritorio')).status).toBe(200);
      expect((await subir('escritorio', 250)).status).toBe(200);
      expect((await quitar('escritorio')).status).toBe(204);

      expect(await leerFondo(esc.e.A.id, 'celular')).toEqual(filaCelular);
      expect(await leerFilaDeColores(esc.e.A.id)).toEqual(colores);
      expect(archivosDeFondo(ctx.raiz, esc.e.A.id)).toEqual([celular.clave]);
    });

    it('cambiar la imagen da otra versión y otra clave', async () => {
      await subir();
      const primera = await leerFondo(esc.e.A.id, 'escritorio');
      await subir();
      const segunda = await leerFondo(esc.e.A.id, 'escritorio');

      expect(segunda?.version).not.toBe(primera?.version);
      expect(segunda?.clave).not.toBe(primera?.clave);
      expect((await ver()).fondos.escritorio?.version).toBe(segunda?.version);
    });
  });

  describe('criterio 26: guardar primero y borrar después', () => {
    it('la primera subida guarda el archivo antes de que la fila exista y fuera de toda transacción, y no borra nada', async () => {
      let claveAlGuardar: unknown = 'sin leer';
      let transacciones = -1;
      ctx.almacenDeLogo.alGuardar = async () => {
        transacciones = await transaccionesAbiertasDeLaApp();
        claveAlGuardar = (await leerFondo(esc.e.A.id, 'escritorio'))?.clave ?? null;
      };

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(transacciones).toBe(0);
      expect(claveAlGuardar).toBeNull();
      expect(ctx.almacenDeLogo.operaciones('guardar')).toHaveLength(1);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      await comprobarInvariante();
    });

    it('la segunda guarda la nueva, confirma y solo entonces borra la anterior, sin transacciones abiertas', async () => {
      const anterior = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      let claveEnLaBase: string | null = null;
      let transacciones = -1;
      let existiaNueva = false;
      ctx.almacenDeLogo.alBorrar = async () => {
        transacciones = await transaccionesAbiertasDeLaApp();
        claveEnLaBase = (await leerFondo(esc.e.A.id, 'escritorio'))?.clave ?? null;
        existiaNueva = claveEnLaBase !== null && existeArchivoDeClave(ctx.raiz, claveEnLaBase);
      };

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(200);
      const fila = await leerFondo(esc.e.A.id, 'escritorio');
      expect(ctx.almacenDeLogo.llamadas.map((llamada) => llamada.operacion)).toEqual(['guardar', 'borrar']);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: anterior.clave }]);
      expect(claveEnLaBase).toBe(fila?.clave);
      expect(claveEnLaBase).not.toBe(anterior.clave);
      expect(existiaNueva).toBe(true);
      expect(transacciones).toBe(0);
      expect(archivosDeFondo(ctx.raiz, esc.e.A.id)).toEqual([fila?.clave]);
      comprobarRegistroSinClaves([anterior.clave, fila?.clave as string, fila?.version as string]);
    });

    it('si el almacén falla al guardar: 500 ERROR_INTERNO, sin cambios, sin borrar y sin auditoría', async () => {
      const anterior = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      const antes = await instantanea(ctx, esc.e);
      ctx.almacenDeLogo.fallarGuardar = true;

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
      expect(respuesta.texto).not.toContain('academias/');
      expect(respuesta.texto).not.toContain(TEXTO_DE_RUTA_EN_EL_ERROR);
      expect(await instantanea(ctx, esc.e)).toBe(antes);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      comprobarRegistroSinClaves([anterior.clave]);
    });

    it('si el borrado de la anterior falla: 200 igual, la fila apunta a la nueva y queda un warn con la academia y el tipo del error, sin la clave', async () => {
      const anterior = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      ctx.almacenDeLogo.fallarBorrar = true;

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(200);
      const fila = await leerFondo(esc.e.A.id, 'escritorio');
      expect(fila?.clave).not.toBe(anterior.clave);
      expect(await cambiosDeFondo(esc.e.A.id)).toHaveLength(1);
      await esperarHasta(() => avisos().length >= 1);
      expect(avisos()).toHaveLength(1);
      expect(avisos()[0]?.['academiaId']).toBe(esc.e.A.id);
      expect(Object.keys(avisos()[0]?.['error'] as object)).toEqual(['tipo']);
      comprobarRegistroSinClaves([anterior.clave, fila?.clave as string, fila?.version as string]);
      await comprobarInvariante();
    });

    it.each([
      ['con una imagen vigente', true],
      ['en la primera subida', false],
    ])(
      '%s, si la transacción falla por otra causa (la auditoría): 500, la fila no cambia y no se borra ningún archivo',
      async (_nombre, conAnterior) => {
        const anterior = conAnterior ? await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio') : null;
        const antes = JSON.stringify((await leerFondo(esc.e.A.id, 'escritorio')) ?? null);
        await provocarFalloDeAuditoria();

        const respuesta = await subir();

        expect(respuesta.status, respuesta.texto).toBe(500);
        expect(codigoDeLogo(respuesta)).toBe('ERROR_INTERNO');
        expect(respuesta.texto).not.toContain('provocada por la prueba');
        expect((await leerFondo(esc.e.A.id, 'escritorio'))?.clave ?? null).toBe(anterior?.clave ?? null);
        if (conAnterior) expect(JSON.stringify(await leerFondo(esc.e.A.id, 'escritorio'))).toBe(antes);
        expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
        expect(archivosDeFondo(ctx.raiz, esc.e.A.id)).toHaveLength(conAnterior ? 2 : 1);
        expect(await cambiosDeFondo(esc.e.A.id)).toEqual([]);
        comprobarRegistroSinClaves(anterior ? [anterior.clave] : []);
      },
    );

    it('tras una serie de subidas, quitar y fallos del almacén, la fila siempre es nula o apunta a un archivo que existe', async () => {
      await subir('escritorio', 120);
      await comprobarInvariante();
      ctx.almacenDeLogo.fallarGuardar = true;
      await subir('escritorio', 130);
      await comprobarInvariante();
      ctx.almacenDeLogo.fallarGuardar = false;
      ctx.almacenDeLogo.fallarBorrar = true;
      await subir('escritorio', 140);
      await subir('celular', 145);
      await comprobarInvariante();
      await quitar('escritorio');
      await comprobarInvariante();
      ctx.almacenDeLogo.fallarBorrar = false;
      await subir('escritorio', 150);
      await comprobarInvariante();

      expect((await leerFondo(esc.e.A.id, 'escritorio'))?.ancho).toBe(150);
    });
  });

  describe('criterio 29: quitar', () => {
    it('204 sin cuerpo, la fila queda sin imagen y el archivo se borra después de confirmar, sin transacciones abiertas', async () => {
      const anterior = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      let claveEnLaBase: string | null | undefined = 'sin leer';
      let transacciones = -1;
      ctx.almacenDeLogo.alBorrar = async () => {
        transacciones = await transaccionesAbiertasDeLaApp();
        claveEnLaBase = (await leerFondo(esc.e.A.id, 'escritorio'))?.clave ?? null;
      };

      const respuesta = await quitar();

      expect(respuesta.status, respuesta.texto).toBe(204);
      expect(respuesta.cuerpo.length).toBe(0);
      expect(claveEnLaBase).toBeNull();
      expect(transacciones).toBe(0);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: anterior.clave }]);
      expect(archivosBajo(ctx.raiz)).toEqual([]);
      expect(await cambiosDeFondo(esc.e.A.id)).toHaveLength(1);
      expect((await ver()).fondos.escritorio).toBeNull();
    });

    it('sin fila: 204 sin crear ninguna, sin auditar y sin tocar el almacén', async () => {
      const respuesta = await quitar('celular');

      expect(respuesta.status, respuesta.texto).toBe(204);
      expect(await leerFondo(esc.e.A.id, 'celular')).toBeUndefined();
      expect(await cambiosDeFondo(esc.e.A.id)).toEqual([]);
      expect(ctx.almacenDeLogo.llamadas).toEqual([]);
    });

    it('es idempotente: el segundo quitar responde 204 sin escribir ni auditar', async () => {
      await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      expect((await quitar()).status).toBe(204);
      const antes = await instantanea(ctx, esc.e);
      ctx.almacenDeLogo.llamadas.length = 0;

      const respuesta = await quitar();

      expect(respuesta.status).toBe(204);
      expect(await instantanea(ctx, esc.e)).toBe(antes);
      expect(ctx.almacenDeLogo.llamadas).toEqual([]);
    });

    it('si el borrado del archivo falla: 204 igual y queda el warn sin la clave', async () => {
      const anterior = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      ctx.almacenDeLogo.fallarBorrar = true;

      const respuesta = await quitar();

      expect(respuesta.status, respuesta.texto).toBe(204);
      expect((await leerFondo(esc.e.A.id, 'escritorio'))?.clave).toBeNull();
      await esperarHasta(() => avisos().length >= 1);
      expect(avisos()).toHaveLength(1);
      comprobarRegistroSinClaves([anterior.clave, anterior.version]);
    });

    it('si la auditoría falla al quitar: 500, la imagen sigue y no se borra ningún archivo', async () => {
      const anterior = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
      await provocarFalloDeAuditoria();

      const respuesta = await quitar();

      expect(respuesta.status, respuesta.texto).toBe(500);
      expect((await leerFondo(esc.e.A.id, 'escritorio'))?.clave).toBe(anterior.clave);
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([]);
      expect(archivosBajo(ctx.raiz)).toEqual([anterior.clave]);
    });
  });
});
