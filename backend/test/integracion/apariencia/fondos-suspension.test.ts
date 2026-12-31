// spec: 048-apariencia-academia (pruebas protegidas)
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, urlPropietarioPruebas } from '../../utilidades/base-datos';
import {
  ACCION_FONDO_ACTUALIZADO,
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
import { fijarEstadoDeAcademia } from '../../utilidades/usuarios';

// Criterio 26 y caso límite «La academia se suspende mientras se sube: 403 y se borra el archivo nuevo» (crítico). Una suspensión ya confirmada nunca deja entrar una imagen: ni si ocurre mientras se guarda el archivo, ni si se intenta mientras
// la transacción final de la subida está a medias (la subida tiene que bloquear en esa transacción, o la suspensión esperar a que termine). La prueba no fija cómo se bloquea: solo que «suspensión confirmada» y «subida 200 posterior» no ocurren.

const PAUSA_MS = 10_000;
const pausa = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));
const CLAVE_DE_PAUSA = [480_048, 21] as const;

const SQL_ESPERANDO_A = `
  WITH RECURSIVE cadena(pid) AS (
    SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))
    UNION
    SELECT a.pid FROM pg_stat_activity a JOIN cadena c ON c.pid = ANY(pg_blocking_pids(a.pid))
  )
  SELECT count(*)::int AS n FROM cadena`;

const quitarPausa = async () => {
  await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_pausa_048b() CASCADE');
};

/** La subida se detiene al escribir su auditoría (la última escritura de la transacción) mientras la prueba retiene el bloqueo consultivo. */
async function ponerPausaEnLaAuditoria(): Promise<void> {
  await ejecutarComo(
    'propietario',
    `CREATE OR REPLACE FUNCTION public.zz_pausa_048b() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN PERFORM pg_advisory_xact_lock(${CLAVE_DE_PAUSA[0]}, ${CLAVE_DE_PAUSA[1]}); RETURN NEW; END $$`,
  );
  // Sin `EXECUTE` para `PUBLIC`: la comprobación del rol de la API rechaza funciones ejecutables en `public`. El disparador no lo necesita.
  await ejecutarComo('propietario', 'REVOKE ALL ON FUNCTION public.zz_pausa_048b() FROM PUBLIC');
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER zz_pausa_048b BEFORE INSERT ON public.auditoria FOR EACH ROW
       WHEN (NEW.accion = '${ACCION_FONDO_ACTUALIZADO}') EXECUTE FUNCTION public.zz_pausa_048b()`,
  );
}

function observar<T>(promesa: Promise<T>): { terminada: () => boolean; resultado: Promise<T> } {
  let terminada = false;
  const resultado = promesa.finally(() => {
    terminada = true;
  });
  resultado.catch(() => undefined);
  return { terminada: () => terminada, resultado };
}

describe('caso límite: la academia se suspende mientras se sube un fondo', () => {
  let ctx: AppLogo;
  let esc: EscenarioFondos;

  beforeAll(async () => {
    ctx = await crearAppFondos();
  });
  beforeEach(async () => {
    await quitarPausa();
    esc = await prepararFondos(ctx);
  });
  afterEach(async () => {
    await quitarPausa();
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const subir = () => subirFondo(ctx, esc.cookies.superadmin, esc.e.A.id, 'escritorio', pngNegro(250, 250));

  it.each([
    ['con una imagen vigente', true],
    ['en la primera subida', false],
  ])(
    '%s, suspendida mientras se guarda el archivo: 403, se borra el archivo nuevo y nada más cambia',
    async (_nombre, conAnterior) => {
      const anterior = conAnterior ? await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio') : null;
      const filaAntes = JSON.stringify((await leerFondo(esc.e.A.id, 'escritorio')) ?? null);
      ctx.almacenDeLogo.alGuardar = () => fijarEstadoDeAcademia(esc.e.A.id, 'SUSPENDIDA');

      const respuesta = await subir();

      expect(respuesta.status, respuesta.texto).toBe(403);
      expect(codigoDeLogo(respuesta)).toBe('ACADEMIA_SUSPENDIDA');
      const nueva = ctx.almacenDeLogo.operaciones('guardar')[0]?.clave as string;
      expect(ctx.almacenDeLogo.operaciones('borrar')).toEqual([{ academiaId: esc.e.A.id, clave: nueva }]);
      expect(archivosDeFondo(ctx.raiz, esc.e.A.id)).toEqual(anterior ? [anterior.clave] : []);
      if (conAnterior) expect(JSON.stringify(await leerFondo(esc.e.A.id, 'escritorio'))).toBe(filaAntes);
      else expect((await leerFondo(esc.e.A.id, 'escritorio'))?.clave ?? null).toBeNull();
      expect(await cambiosDeFondo(esc.e.A.id)).toEqual([]);
    },
  );

  it('si la suspensión llega cuando la transacción de la subida está por confirmar, o espera a la subida o la subida responde 403: nunca se confirma la suspensión y después entra la imagen', async () => {
    const anterior = await sembrarFondo(ctx.raiz, esc.e.A.id, 'escritorio');
    await ponerPausaEnLaAuditoria();
    const retenedor = new pg.Client({ connectionString: urlPropietarioPruebas() });
    const vigia = new pg.Client({ connectionString: urlPropietarioPruebas() });
    await retenedor.connect();
    await vigia.connect();
    try {
      await retenedor.query('BEGIN');
      await retenedor.query('SELECT pg_advisory_xact_lock($1, $2)', [...CLAVE_DE_PAUSA]);
      const { rows: propio } = await retenedor.query('SELECT pg_backend_pid() AS pid');
      const pid = (propio[0] as { pid: number }).pid;
      const esperando = async () => ((await vigia.query(SQL_ESPERANDO_A, [pid])).rows[0] as { n: number }).n;

      const subida = observar(subir());
      let limite = Date.now() + PAUSA_MS;
      while (!subida.terminada() && (await esperando()) < 1 && Date.now() < limite) await pausa(5);
      expect(subida.terminada(), 'la subida terminó sin pasar por la auditoría').toBe(false);
      expect(await esperando(), 'la subida debía detenerse al escribir la auditoría').toBeGreaterThanOrEqual(1);

      const suspension = observar(
        Promise.resolve(
          request(ctx.app.getHttpServer())
            .post(`/api/plataforma/academias/${esc.e.A.id}/suspender`)
            .set('Cookie', esc.cookies.superadmin)
            .send({ motivo: 'Falta de pago' }),
        ),
      );
      limite = Date.now() + PAUSA_MS;
      while (!suspension.terminada() && (await esperando()) < 2 && Date.now() < limite) await pausa(5);
      const suspendidaAntes = suspension.terminada();
      await retenedor.query('ROLLBACK');

      const respuestaSubida = await subida.resultado;
      const respuestaSuspension = await suspension.resultado;
      expect(respuestaSuspension.status, respuestaSuspension.text).toBe(200);
      if (suspendidaAntes) {
        expect(respuestaSubida.status, 'entró una imagen después de confirmarse la suspensión').toBe(403);
        expect(codigoDeLogo(respuestaSubida)).toBe('ACADEMIA_SUSPENDIDA');
        expect((await leerFondo(esc.e.A.id, 'escritorio'))?.clave).toBe(anterior.clave);
        expect(archivosDeFondo(ctx.raiz, esc.e.A.id)).toEqual([anterior.clave]);
        expect(await cambiosDeFondo(esc.e.A.id)).toEqual([]);
      } else {
        // La suspensión esperó a la subida: la subida entra antes y la suspensión se confirma después.
        expect(respuestaSubida.status, respuestaSubida.texto).toBe(200);
        expect((await leerFondo(esc.e.A.id, 'escritorio'))?.ancho).toBe(250);
        expect(await cambiosDeFondo(esc.e.A.id)).toHaveLength(1);
      }
    } finally {
      await retenedor.query('ROLLBACK').catch(() => undefined);
      await retenedor.end().catch(() => undefined);
      await vigia.end().catch(() => undefined);
    }
  }, 60_000);
});
