// spec: 047-carnets (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { pausa } from '../../utilidades/caja-pdf-concurrencia';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { abrirRetenedor, conLimite, observar, type Retenedor } from '../../utilidades/planes-clases';
import type { Escenario035 } from '../asistencia-entrenadores/utilidades';
import {
  ACCION_DESCARGA,
  AHORA,
  type AppLote,
  codigoDe,
  contexto,
  crearApp047b,
  enA,
  enLima,
  GeneradorDeCarnetsEspia,
  prepararEscenario047b,
  RUTA_PDF,
  RUTA_RESUMEN,
  resumenDe,
  rutaPdf,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 35 (crítico; D-44.9, RNF-06, Ley 29733): la descarga queda registrada antes de entregar el primer byte, y lo que no se entrega no se registra.

/** Hace fallar el `INSERT` de esta operación en la auditoría (como dueño de la base). */
async function romperLaAuditoria(): Promise<void> {
  await ejecutarComo(
    'propietario',
    `CREATE OR REPLACE FUNCTION public.zz_fallo_047b() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION 'Falla simulada de la auditoría (047b)'; END $$`,
  );
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER zz_fallo_047b BEFORE INSERT ON public.auditoria FOR EACH ROW
       WHEN (NEW.accion = '${ACCION_DESCARGA}') EXECUTE FUNCTION public.zz_fallo_047b()`,
  );
}

async function arreglarLaAuditoria(): Promise<void> {
  await ejecutarComo('propietario', 'DROP TRIGGER IF EXISTS zz_fallo_047b ON public.auditoria');
  await ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_fallo_047b()');
}

describe('la auditoría de la descarga de todos (criterio 35)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;
  let retenedor: Retenedor | undefined;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    await arreglarLaAuditoria();
    esc = await prepararEscenario047b(ctx);
    await sembrarAlumnos(ctx, enA(esc), [
      { nombres: 'Rita', apellidos: 'Registrada Uno' },
      { apellidos: 'Registrada Dos' },
      { apellidos: 'Registrada Tres' },
    ]);
  });
  afterEach(async () => {
    await retenedor?.liberar('ROLLBACK');
    retenedor = undefined;
    await arreglarLaAuditoria();
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const filas = () => leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA);

  it('criterio 35: una sola fila, con quién, cuándo, IP, cuántos, qué parte y de cuántas, sin nombres, DNI ni ids', async () => {
    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);

    expect(respuesta.status, contexto(respuesta)).toBe(200);
    const registradas = await filas();
    expect(registradas).toHaveLength(1);
    const fila = registradas[0]!;
    expect([fila.actor_tipo, fila.actor_id]).toEqual(['USUARIO', esc.secretaria.id]);
    expect(fila.fecha_hora).toEqual(AHORA);
    expect(fila.ip).toMatch(/127\.0\.0\.1|::1/);
    expect(fila.entidad_id).toBeNull();
    expect(fila.motivo).toBeNull();
    expect(fila.datos_antes).toBeNull();
    expect(fila.datos_despues).toEqual({ alumnos: 3, entrenadores: 2, parte: 1, partes: 1 });
    const texto = JSON.stringify(fila);
    for (const prohibido of ['Registrada', 'Rita', 'Quispe', esc.e1.dni, esc.e1.id, 'AQ1:', 'AQE1:']) {
      expect(texto).not.toContain(prohibido);
    }
  });

  it('criterio 35: cada descarga deja la suya, con la persona que la hizo', async () => {
    const cookies = sesiones(ctx, esc);

    await ctx.get(RUTA_PDF, cookies.secretaria);
    ctx.reloj.fijar(enLima('2027-01-12', '11:00'));
    await ctx.get(RUTA_PDF, cookies.admin);

    expect((await filas()).map((f) => f.actor_id)).toEqual([esc.secretaria.id, esc.admin.id]);
  });

  it('criterio 35: se escribe con el archivo ya armado y antes de enviar el primer byte', async () => {
    retenedor = await abrirRetenedor(esc.A.id);
    // Nadie puede insertar en la auditoría mientras el retenedor tenga el bloqueo.
    await retenedor.consultar('LOCK TABLE auditoria IN SHARE ROW EXCLUSIVE MODE');
    let respondio = false;
    const puerto = (ctx.app.getHttpServer().address() as { port: number }).port;
    const peticion = observar(
      fetch(`http://127.0.0.1:${puerto}${RUTA_PDF}`, { headers: { cookie: sesiones(ctx, esc).secretaria } }).then(
        (r) => {
          respondio = true;
          return r;
        },
      ),
    );
    await pausa(1_500);

    expect(generador.llamadas, 'el archivo ya está armado').toHaveLength(1);
    expect(respondio, 'no salió ni la cabecera: la auditoría está pendiente').toBe(false);
    expect(await filas()).toEqual([]);
    await retenedor.liberar('COMMIT');

    const respuesta = await conLimite(peticion.resultado, 'la descarga no terminó tras soltar la auditoría');
    expect(respuesta.status).toBe(200);
    await respuesta.arrayBuffer();
    expect(await filas()).toHaveLength(1);
  });

  it('criterio 35: si no se puede escribir, 500 y no hay archivo', async () => {
    await romperLaAuditoria();

    const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);

    expect([respuesta.status, codigoDe(respuesta)], contexto(respuesta)).toEqual([500, 'ERROR_INTERNO']);
    expect(respuesta.headers.get('content-disposition')).toBeNull();
    expect(respuesta.headers.get('content-type')).not.toContain('pdf');
    expect(respuesta.texto).not.toContain('%PDF');
    expect(respuesta.texto).not.toContain('Falla simulada');
    expect(await filas()).toEqual([]);

    await arreglarLaAuditoria();
    expect((await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria)).status).toBe(200);
  });

  it.each(['rechaza', 'lanza'] as const)(
    'criterio 35: si el generador %s, 500, sin archivo ni auditoría, y el turno queda libre',
    async (modo) => {
      generador.modo = modo;

      const respuesta = await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria);

      expect([respuesta.status, codigoDe(respuesta)], contexto(respuesta)).toEqual([500, 'ERROR_INTERNO']);
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      expect(respuesta.texto).not.toContain('Falla simulada');
      expect(respuesta.texto).not.toContain('Registrada');
      expect(await filas()).toEqual([]);
      generador.modo = 'falso';
      expect((await ctx.get(RUTA_PDF, sesiones(ctx, esc).secretaria)).status).toBe(200);
    },
  );

  it('criterio 35: un 400, un 403 o un 404 no la escriben', async () => {
    const cookies = sesiones(ctx, esc);
    const respuestas = [
      await ctx.get(rutaPdf('x'), cookies.secretaria),
      await ctx.get(RUTA_PDF, cookies.e1),
      await ctx.get(rutaPdf(2), cookies.secretaria),
    ];

    expect(respuestas.map((r) => r.status)).toEqual([400, 403, 404]);
    expect(await filas()).toEqual([]);
  });

  it('criterio 35: ver el resumen no se registra', async () => {
    const antes = await leerAuditoriaDeAcademia(esc.A.id);

    resumenDe(await ctx.get(RUTA_RESUMEN, sesiones(ctx, esc).secretaria));

    expect(await leerAuditoriaDeAcademia(esc.A.id)).toEqual(antes);
  });

  it('criterio 35: sale en la consulta como «Descargó los carnets», en «Consultas y descargas», con sus cuatro datos', async () => {
    const cookies = sesiones(ctx, esc);
    await ctx.get(RUTA_PDF, cookies.secretaria);
    const [fila] = await filas();

    const respuesta = await ctx.get(`/api/auditoria/${fila!.id}`, cookies.admin);

    expect(respuesta.status, contexto(respuesta)).toBe(200);
    const detalle = respuesta.body as unknown as {
      operacion: string;
      tipo: string;
      datos: { dato: string; despues: string }[];
      hayOtrosDatos: boolean;
    };
    expect([detalle.operacion, detalle.tipo]).toEqual(['Descargó los carnets', 'Consultas y descargas']);
    expect(detalle.hayOtrosDatos).toBe(false);
    const valor = (nombre: RegExp) => detalle.datos.filter((d) => nombre.test(d.dato)).map((d) => d.despues);
    expect(valor(/^alumnos$/i)).toEqual(['3']);
    expect(valor(/^entrenadores$/i)).toEqual(['2']);
    expect(valor(/^parte$/i)).toEqual(['1']);
    expect(valor(/^(partes|de cuántas( partes)?)$/i)).toEqual(['1']);
    expect(detalle.datos).toHaveLength(4);
  });
});
