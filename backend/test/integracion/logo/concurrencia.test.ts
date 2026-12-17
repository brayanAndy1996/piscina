// spec: 022-logo-academia (pruebas protegidas)
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { urlPropietarioPruebas } from '../../utilidades/base-datos';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  ACCION_LOGO_ACTUALIZADO,
  ACCION_LOGO_QUITADO,
  archivosDeLogo,
  type AppLogo,
  borrarFilaLogo,
  crearAppLogo,
  type EscenarioLogo,
  leerFilaLogo,
  pngNegro,
  prepararEscenarioLogo,
  quitarLogo,
  sembrarLogo,
  subirLogo,
} from '../../utilidades/escenario-logo';
import { archivosBajo, existeArchivoDeClave } from '../../utilidades/inscripciones-005b';

// Criterio 9 (crítico, DT-6), los cambios a la vez: dos subidas simultáneas de la misma academia, o una subida y un «quitar» simultáneos, terminan con un único estado final, el de la última transacción confirmada: la fila apunta a un archivo que existe (o es nula), cada operación
// confirmada audita una sola vez y el archivo que quedó reemplazado se borra después de confirmar. La primera subida de una academia sin fila tampoco choca: dos primeras subidas a la vez responden 200 las dos, sin 500. Una subida de A y otra de B a la vez no se bloquean ni se mezclan.
// Se repite cada carrera varias veces con una academia sin fila (o con una fila inicial) para que el orden de llegada cambie.
// Lecturas estrictas elegidas: «un único estado final» es que, al terminar, el almacén tiene como mucho el archivo al que apunta la fila (ninguno si la fila es nula); como las dos transacciones se serializan sobre la fila, en dos primeras subidas una audita `tieneLogo: false` y la otra
// `tieneLogo: true` en `datosAntes`; en una subida y un «quitar» a la vez, ambas operaciones se confirman y cada una deja su auditoría (`quitar` encuentra siempre un logo: el inicial o el recién subido).

const RONDAS = 5;

describe('criterio 9: cambios del logo a la vez', () => {
  let ctx: AppLogo;
  let esc: EscenarioLogo;

  beforeAll(async () => {
    ctx = await crearAppLogo();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioLogo(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = (lado: number, cookie = esc.cookies.admin) =>
    subirLogo(ctx, cookie, pngNegro(lado, lado), { plazoMs: 25_000 });
  const antesDe = async (accion: string) =>
    (await leerAuditoriaDeAcademia(esc.e.A.id, accion)).map((fila) => fila.datos_antes as { tieneLogo: boolean });

  /** Los `tieneLogo` de `datosAntes` de las auditorías de `accion` que no estaban en `antes` (con el reloj fijo todas comparten fecha y hora: no se puede cortar por orden). */
  const conLogoAntes = async (accion: string): Promise<boolean[]> =>
    (await antesDe(accion)).map((fila) => fila.tieneLogo);
  function nuevas(antes: readonly boolean[], despues: readonly boolean[]): boolean[] {
    const restantes = [...despues];
    for (const valor of antes) {
      const posicion = restantes.indexOf(valor);
      if (posicion >= 0) restantes.splice(posicion, 1);
    }
    return restantes;
  }

  async function invariante(): Promise<string | null> {
    const clave = (await leerFilaLogo(esc.e.A.id))?.clave ?? null;
    if (clave !== null)
      expect(existeArchivoDeClave(ctx.raiz, clave), 'logos_academia.clave apunta a un archivo que no existe').toBe(
        true,
      );
    expect(
      archivosDeLogo(ctx.raiz, esc.e.A.id),
      'el almacén debía quedar con el archivo de la fila y nada más',
    ).toEqual(clave === null ? [] : [clave]);
    return clave;
  }

  describe('dos subidas a la vez', () => {
    it(`dos primeras subidas (la academia no tiene fila) responden 200 las dos, sin 500, en ${RONDAS} rondas: la fila apunta a un archivo que existe, hay dos auditorías (una sin logo antes y otra con logo) y solo queda el archivo final`, async () => {
      for (let ronda = 1; ronda <= RONDAS; ronda++) {
        await borrarFilaLogo(esc.e.A.id);
        ctx.vaciarAlmacen();
        ctx.almacenDeLogo.restablecer();
        const antesAuditorias = await conLogoAntes(ACCION_LOGO_ACTUALIZADO);

        const [uno, otro] = await Promise.all([subir(120 + ronda), subir(220 + ronda)]);

        expect([uno.status, otro.status], `ronda ${ronda}: ${uno.texto} ${otro.texto}`).toEqual([200, 200]);
        const clave = await invariante();
        expect(clave, `ronda ${ronda}`).not.toBeNull();
        const auditorias = nuevas(antesAuditorias, await conLogoAntes(ACCION_LOGO_ACTUALIZADO)).map((tieneLogo) => ({
          tieneLogo,
        }));
        expect(auditorias, `ronda ${ronda}: cada operación confirmada audita una sola vez`).toHaveLength(2);
        expect(auditorias.map((fila) => fila.tieneLogo).sort(), `ronda ${ronda}`).toEqual([false, true]);
        // El archivo final es el de una de las dos subidas.
        const fila = await leerFilaLogo(esc.e.A.id);
        expect(
          [120 + ronda, 220 + ronda],
          `ronda ${ronda}: el archivo final es el de una de las dos subidas`,
        ).toContain(fila?.ancho);
        expect(ctx.almacenDeLogo.operaciones('guardar'), `ronda ${ronda}`).toHaveLength(2);
        expect(ctx.almacenDeLogo.operaciones('borrar'), `ronda ${ronda}: se borra el archivo reemplazado`).toHaveLength(
          1,
        );
      }
    });

    it(`dos subidas con un logo vigente responden 200 las dos, sin 500, en ${RONDAS} rondas: cada una audita con tieneLogo: true antes, solo queda el archivo final y se borran los dos anteriores (el inicial y el intermedio)`, async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
      for (let ronda = 1; ronda <= RONDAS; ronda++) {
        ctx.almacenDeLogo.llamadas.length = 0;
        const antesAuditorias = await conLogoAntes(ACCION_LOGO_ACTUALIZADO);

        const [uno, otro] = await Promise.all([subir(130 + ronda), subir(230 + ronda)]);

        expect([uno.status, otro.status], `ronda ${ronda}`).toEqual([200, 200]);
        await invariante();
        const auditorias = nuevas(antesAuditorias, await conLogoAntes(ACCION_LOGO_ACTUALIZADO)).map((tieneLogo) => ({
          tieneLogo,
        }));
        expect(
          auditorias.map((fila) => fila.tieneLogo),
          `ronda ${ronda}`,
        ).toEqual([true, true]);
        expect(
          ctx.almacenDeLogo.operaciones('borrar'),
          `ronda ${ronda}: se borran los dos archivos reemplazados`,
        ).toHaveLength(2);
      }
    });

    it('dos subidas del mismo administrador con la misma imagen (doble clic) terminan las dos en 200 y dejan dos auditorías con el mismo resultado visible (DT-7)', async () => {
      const [uno, otro] = await Promise.all([
        subirLogo(ctx, esc.cookies.admin, pngNegro(180, 180)),
        subirLogo(ctx, esc.cookies.admin, pngNegro(180, 180)),
      ]);

      expect([uno.status, otro.status]).toEqual([200, 200]);
      expect(uno.body).toMatchObject({ logo: { ancho: 180, alto: 180 } });
      expect(otro.body).toMatchObject({ logo: { ancho: 180, alto: 180 } });
      expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_ACTUALIZADO)).toHaveLength(2);
      await invariante();
    });
  });

  describe('una subida y un «quitar» a la vez', () => {
    it(`en ${RONDAS} rondas con un logo inicial: subir responde 200 y quitar 204, hay una auditoría de cada una, y el estado final es coherente (fila nula y carpeta vacía, o fila con un archivo que existe y es el único)`, async () => {
      for (let ronda = 1; ronda <= RONDAS; ronda++) {
        ctx.vaciarAlmacen();
        await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });
        ctx.almacenDeLogo.llamadas.length = 0;
        const actualizadas = (await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_ACTUALIZADO)).length;
        const quitadas = (await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_QUITADO)).length;

        const [subida, quitado] = await Promise.all([subir(140 + ronda), quitarLogo(ctx, esc.cookies.admin)]);

        expect([subida.status, quitado.status], `ronda ${ronda}: ${subida.texto}`).toEqual([200, 204]);
        const clave = await invariante();
        expect(
          (await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_ACTUALIZADO)).length - actualizadas,
          `ronda ${ronda}`,
        ).toBe(1);
        expect(
          (await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_QUITADO)).length - quitadas,
          `ronda ${ronda}`,
        ).toBe(1);
        expect(
          clave === null || (await leerFilaLogo(esc.e.A.id))?.ancho === 140 + ronda,
          `ronda ${ronda}: si queda logo, es el de la subida`,
        ).toBe(true);
      }
    });

    it('dos «quitar» a la vez con un logo: los dos responden 204 y queda una sola auditoría LOGO_ACADEMIA_QUITADO (el segundo es idempotente)', async () => {
      await sembrarLogo(ctx.raiz, esc.e.A.id, { actualizadoPor: esc.e.adminA.id });

      const [uno, otro] = await Promise.all([quitarLogo(ctx, esc.cookies.admin), quitarLogo(ctx, esc.cookies.admin)]);

      expect([uno.status, otro.status]).toEqual([204, 204]);
      expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_QUITADO)).toHaveLength(1);
      expect(await invariante()).toBeNull();
    });
  });

  describe('dos academias a la vez', () => {
    it('una subida de A y otra de B a la vez responden 200, no se mezclan (cada fila y cada carpeta son de su academia) y cada auditoría es de la suya', async () => {
      const [deA, deB] = await Promise.all([
        subirLogo(ctx, esc.cookies.admin, pngNegro(160, 160)),
        subirLogo(ctx, esc.cookies.adminB, pngNegro(260, 260)),
      ]);

      expect([deA.status, deB.status]).toEqual([200, 200]);
      expect(await leerFilaLogo(esc.e.A.id)).toMatchObject({ ancho: 160, alto: 160 });
      expect(await leerFilaLogo(esc.e.B.id)).toMatchObject({ ancho: 260, alto: 260 });
      expect(archivosDeLogo(ctx.raiz, esc.e.A.id)).toHaveLength(1);
      expect(archivosDeLogo(ctx.raiz, esc.e.B.id)).toHaveLength(1);
      expect(archivosBajo(ctx.raiz)).toHaveLength(2);
      expect(await leerAuditoriaDeAcademia(esc.e.A.id, ACCION_LOGO_ACTUALIZADO)).toHaveLength(1);
      expect(await leerAuditoriaDeAcademia(esc.e.B.id, ACCION_LOGO_ACTUALIZADO)).toHaveLength(1);
    });

    it('una subida de A que espera el bloqueo del administrador de A no retiene la de B: la subida de B termina (200) mientras la de A sigue esperando, y la de A termina al soltar el bloqueo', async () => {
      const retenedor = new pg.Client({ connectionString: urlPropietarioPruebas() });
      await retenedor.connect();
      try {
        await retenedor.query('BEGIN');
        await retenedor.query("SELECT set_config('app.academia_id', $1, true)", [esc.e.A.id]);
        await retenedor.query('SELECT id FROM usuarios WHERE academia_id = $1::uuid AND id = $2::uuid FOR UPDATE', [
          esc.e.A.id,
          esc.e.adminA.id,
        ]);

        let deATerminada = false;
        const deA = subir(170).finally(() => {
          deATerminada = true;
        });
        const deB = await subirLogo(ctx, esc.cookies.adminB, pngNegro(270, 270), { plazoMs: 10_000 });

        expect(deB.status, deB.texto).toBe(200);
        expect(deATerminada, 'la subida de A terminó aunque su actor estaba bloqueado').toBe(false);
        expect(await leerFilaLogo(esc.e.B.id)).toMatchObject({ ancho: 270, alto: 270 });
        await retenedor.query('ROLLBACK');
        const respuestaDeA = await deA;
        expect(respuestaDeA.status, respuestaDeA.texto).toBe(200);
        expect(await leerFilaLogo(esc.e.A.id)).toMatchObject({ ancho: 170, alto: 170 });
      } finally {
        await retenedor.query('ROLLBACK').catch(() => undefined);
        await retenedor.end().catch(() => undefined);
      }
    });
  });
});
