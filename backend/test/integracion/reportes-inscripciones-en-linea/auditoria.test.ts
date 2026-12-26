// spec: 044-reporte-inscripciones-en-linea (pruebas protegidas)
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generarExcelDeReporte } from '../../../src/modulos/reportes/exportacion/excel';
import { ejecutarComo } from '../../utilidades/base-datos';
import { IP_LOCAL } from '../../utilidades/caja';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { AHORA_033, codigoDe } from '../../utilidades/reportes';
import {
  abrirCaja044,
  ACCION_DESCARGA,
  type App044,
  crearApp044,
  exigirRutasDe044,
  type InscripcionSembrada,
  rutaJson,
  rutaXlsx,
  sembrarInscripciones,
} from './utilidades';

// Criterio 14 (crítico; RNF-05, RNF-06, P-3): cada archivo entregado escribe una auditoría `REPORTE_INSCRIPCIONES_EN_LINEA_DESCARGADO` con quién, cuándo, desde qué IP,
// `desde`, `hasta` y `cantidad`, sin nombres ni DNI. Se escribe con el archivo ya armado y antes de enviarlo: si no se puede escribir, 500 y no hay archivo. Un 4xx no la
// escribe (la descarga cortada se prueba en `cola.test.ts` y el 422 en `partes.test.ts`). Ver el reporte en pantalla no se registra.

const quitarFallo = () => ejecutarComo('propietario', 'DROP FUNCTION IF EXISTS public.zz_fallo_044() CASCADE');

/** Un trigger que impide escribir la auditoría de la descarga (y ninguna otra). */
async function provocarFalloDeAuditoria(): Promise<void> {
  await quitarFallo();
  await ejecutarComo(
    'propietario',
    `CREATE FUNCTION public.zz_fallo_044() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION 'fallo de prueba 044'; END $$`,
  );
  await ejecutarComo(
    'propietario',
    `CREATE TRIGGER zz_fallo_044 BEFORE INSERT ON auditoria FOR EACH ROW
      WHEN (NEW.accion = '${ACCION_DESCARGA}') EXECUTE FUNCTION public.zz_fallo_044()`,
  );
}

describe('044: queda registrado quién descargó (criterio 14)', () => {
  let ctx: App044;
  let e: EscenarioPagos;
  let cookies: ReturnType<typeof cookiesDePagos>;
  let sembradas: InscripcionSembrada[];

  beforeAll(async () => {
    ctx = await crearApp044();
  });
  beforeEach(async () => {
    exigirRutasDe044(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    e = await crearEscenarioDePagos();
    cookies = cookiesDePagos(e, AHORA_033);
    const caja = await abrirCaja044(e.A.id, e.adminA.id, '2026-11-11');
    sembradas = await sembrarInscripciones({ academiaId: e.A.id, planId: e.plan.id }, [
      { caja, nombres: 'Nombre Que No Sale', apellidos: 'En La Auditoria' },
      { caja },
      { caja },
    ]);
  });
  afterEach(async () => {
    await quitarFallo();
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const auditorias = (academiaId = e.A.id) => leerAuditoriaDeAcademia(academiaId, ACCION_DESCARGA);

  it('criterio 14: cada archivo entregado escribe una auditoría con quién, cuándo, la IP, desde, hasta y la cantidad, ya escrita cuando llega el archivo', async () => {
    const respuesta = await ctx.http.get(rutaXlsx('desde=2026-11-02&hasta=2026-11-11'), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(200);
    const [una, ...otras] = await auditorias();
    expect(otras).toEqual([]);
    expect(una?.actor_id).toBe(e.adminA.id);
    expect(una?.fecha_hora.toISOString()).toBe(AHORA_033.toISOString());
    expect(una?.ip).toMatch(IP_LOCAL);
    expect(una?.datos_despues).toEqual({ desde: '2026-11-02', hasta: '2026-11-11', cantidad: 3 });
    const texto = JSON.stringify(una);
    for (const s of sembradas) {
      expect(texto, 'sin DNI').not.toContain(s.dni);
      expect(texto).not.toContain(s.numeroOperacion);
    }
    expect(texto).not.toMatch(/Nombre Que No Sale|En La Auditoria/);
    expect(await auditorias(e.B.id)).toEqual([]);
  });

  it('criterio 14: una por archivo, con el rango aplicado aunque no se haya pedido y también sin filas; cada una en su academia', async () => {
    await ctx.http.get(rutaXlsx(), cookies.admin);
    await ctx.http.get(rutaXlsx(), cookies.admin);
    await ctx.http.get(rutaXlsx('desde=2026-11-01&hasta=2026-11-01'), cookies.admin2);
    const deB = await ctx.http.get(rutaXlsx(), cookies.adminB);

    expect(deB.status).toBe(200);
    const deA = await auditorias();
    const esperado = { desde: '2026-11-01', hasta: '2026-11-11', cantidad: 3 };
    expect(deA.map((a) => a.datos_despues)).toEqual(
      expect.arrayContaining([esperado, esperado, { desde: '2026-11-01', hasta: '2026-11-01', cantidad: 0 }]),
    );
    expect(deA).toHaveLength(3);
    expect((await auditorias(e.B.id)).map((a) => [a.actor_id, a.datos_despues])).toEqual([
      [e.adminB.id, { desde: '2026-11-01', hasta: '2026-11-11', cantidad: 0 }],
    ]);
  });

  it('criterio 14: ver el reporte en pantalla no se registra, y un 400, un 401 o un 403 tampoco', async () => {
    const respuestas = [
      await ctx.http.get(rutaJson(), cookies.admin),
      await ctx.http.get(rutaXlsx('x=1'), cookies.admin),
      await ctx.http.get(rutaXlsx('hasta=2026-11-12'), cookies.admin),
      await ctx.http.get(rutaXlsx(), cookies.secretaria),
      await ctx.http.get(rutaXlsx()),
    ];

    expect(respuestas.map((r) => r.status)).toEqual([200, 400, 400, 403, 401]);
    expect(await auditorias()).toEqual([]);
  });

  it('criterio 14: si la auditoría no se puede escribir, 500 y no hay archivo; la pantalla sigue funcionando', async () => {
    await provocarFalloDeAuditoria();

    const respuesta = await ctx.http.get(rutaXlsx(), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 200)).toBe(500);
    expect(codigoDe(respuesta)).toBeDefined();
    expect(respuesta.headers.get('content-type')).toContain('application/json');
    expect(respuesta.headers.get('content-disposition')).toBeNull();
    expect(respuesta.cacheControl).toBe('no-store');
    expect(respuesta.cuerpo.subarray(0, 2).toString('latin1'), 'ni un byte del archivo').not.toBe('PK');
    expect(respuesta.texto).not.toContain('fallo de prueba');
    for (const s of sembradas) expect(respuesta.texto).not.toContain(s.dni);
    expect((await ctx.http.get(rutaJson(), cookies.admin)).status).toBe(200);
    expect(await auditorias()).toEqual([]);

    await quitarFallo();
    expect((await ctx.http.get(rutaXlsx(), cookies.admin)).status).toBe(200);
    expect(await auditorias()).toHaveLength(1);
  });

  it('criterio 14: se escribe con el archivo ya armado: al armarlo todavía no está y, si no se puede armar, no queda', async () => {
    const alArmar: number[] = [];
    let fallar = false;
    const otra = await crearApp044({
      excel: {
        proveedor: {
          generar: async (documento: unknown, senal?: AbortSignal) => {
            alArmar.push((await auditorias()).length);
            if (fallar) throw new Error('No se pudo armar (prueba).');
            return generarExcelDeReporte(documento as Parameters<typeof generarExcelDeReporte>[0], senal);
          },
        },
      },
    });
    try {
      const bien = await otra.http.get(rutaXlsx(), cookies.admin);
      expect(bien.status, bien.texto.slice(0, 200)).toBe(200);
      expect(alArmar, 'al armar el archivo todavía no hay auditoría').toEqual([0]);
      expect(await auditorias()).toHaveLength(1);

      fallar = true;
      const mal = await otra.http.get(rutaXlsx(), cookies.admin);

      expect(mal.status, mal.texto.slice(0, 200)).toBe(500);
      expect(mal.headers.get('content-disposition')).toBeNull();
      expect(alArmar).toEqual([0, 1]);
      expect(await auditorias()).toHaveLength(1);
    } finally {
      await otra.cerrar();
    }
  });
});
