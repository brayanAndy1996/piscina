// spec: 032-dashboard (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 35; D-43 punto 9, aprobada por Bryan el 22/12/2026): la ocupación del dashboard es la lista `horas`.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Decimal } from '../../../src/infraestructura/prisma';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { consultar, type TransaccionAcademiaPrueba } from '../../utilidades/modulos';
import {
  AHORA_032,
  type AppDashboard,
  crearAppDashboard,
  type DashboardSembrado,
  exigirRutaDelDashboard,
  HOY_032,
  normalizarFechas,
  RUTA_DASHBOARD,
  sembrarDashboard,
} from '../../utilidades/dashboard';

// Criterio 5 (crítico, D-23): dos capas, filtro y RLS. Todas las lecturas del dashboard corren en una sola transacción `conAcademia` de la academia de la sesión, con el rol de la API (RLS forzada), y cada tabla de cada consulta lleva
// `academia_id = tx.academiaId`. Prueba: si las funciones de lectura del dashboard reciben una transacción abierta para A cuyo `academiaId` se cambió a B (un error de programación simulado), no devuelven ninguna fila de B: la RLS de A lo
// impide, y las cifras salen en cero y la lista de horas vacía.
// Lecturas elegidas: (1) el error de programación se simula en la aplicación completa: un `BaseDatos` de pruebas que, en la transacción `REPEATABLE READ` de la API (la del dashboard, criterio 7: una sola foto de la base), entrega al servicio
// una transacción con el `academiaId` de B y el contexto (la RLS) de A, y se exige que el dashboard haya abierto una sola; (2) con eso, el dashboard responde 200 con todo en cero (la configuración que no se encuentra usa los valores por
// defecto) y nada de B; (3) la parte «funciones de lectura» se prueba además con `sumarIngresosPorMetodo(tx, desde, hasta)` de `backend/src/modulos/caja/index.ts` (plan, DT-3: devuelve los tres métodos como `Decimal`);
// (4) «ninguna lectura usa el cliente del dueño de la base ni `$queryRawUnsafe`» lo comprueba la regla de lint del proyecto sobre `backend/src`, no esta prueba.

const RAIZ_SRC = path.resolve(__dirname, '..', '..', '..', 'src');

type SumarIngresos = (
  tx: TransaccionAcademiaPrueba,
  desde: string,
  hasta: string,
) => Promise<{ efectivo: unknown; yape: unknown; transferencia: unknown }>;

async function cargarSumarIngresos(): Promise<SumarIngresos> {
  let modulo: Record<string, unknown>;
  try {
    modulo = (await import(
      /* @vite-ignore */ pathToFileURL(path.join(RAIZ_SRC, 'modulos', 'caja', 'index.ts')).href
    )) as Record<string, unknown>;
  } catch (error) {
    throw new Error(
      `Falta la funcionalidad de la 032: no se pudo cargar "backend/src/modulos/caja/index.ts" (${String(error)}).`,
      { cause: error },
    );
  }
  const funcion = modulo['sumarIngresosPorMetodo'];
  if (typeof funcion !== 'function') {
    throw new Error(
      'Falta la funcionalidad de la 032: "backend/src/modulos/caja/index.ts" no exporta sumarIngresosPorMetodo.',
    );
  }
  return funcion as SumarIngresos;
}

const dosDecimales = (valor: unknown): string => new Decimal(String(valor)).toFixed(2);

describe('dos capas, filtro y RLS: una transacción de A con el academiaId de B no lee nada de B (criterio 5)', () => {
  let ctx: AppDashboard;
  let e: EscenarioPagos;
  let sembrado: DashboardSembrado;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppDashboard(AHORA_032);
  });
  beforeEach(async () => {
    exigirRutaDelDashboard(ctx.app);
    ctx.reloj.fijar(AHORA_032);
    ctx.torcerRls(null);
    e = await crearEscenarioDePagos();
    sembrado = await sembrarDashboard(e);
    cookies = cookiesDePagos(e, AHORA_032);
  });
  afterAll(async () => {
    ctx?.torcerRls(null);
    await ctx?.http.cerrar();
  });

  const EN_CERO = {
    ingresos: {
      dia: { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00' },
      mes: { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00' },
    },
    alumnos: { activos: 0, porVencer: 0 },
    pagosPorVerificar: { cantidad: 0, monto: '0.00', masAntiguoEn: null },
    ocupacion: { horas: [] },
  };

  it('la premisa: dentro de una transacción de A, ni siquiera preguntando por el academia_id de B se ve una fila de B (la RLS lo impide)', async () => {
    const filas = await ctx.baseDatos().conAcademia(e.A.id, async (tx) => ({
      cajas: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM cajas WHERE academia_id = $1::uuid',
        e.B.id,
      ),
      pagos: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM pagos WHERE academia_id = $1::uuid',
        e.B.id,
      ),
      clases: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM clases WHERE academia_id = $1::uuid',
        e.B.id,
      ),
      propias: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM clases WHERE academia_id = $1::uuid',
        e.A.id,
      ),
    }));

    expect(filas.cajas[0]?.n).toBe(0);
    expect(filas.pagos[0]?.n).toBe(0);
    expect(filas.clases[0]?.n).toBe(0);
    expect(filas.propias[0]?.n).toBeGreaterThan(0);
  });

  it('el administrador de A, con la transacción del dashboard torcida hacia B, recibe todo en cero y la lista de clases vacía, sin nada de B', async () => {
    ctx.torcerRls(e.B.id);

    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    expect(ctx.transaccionesTorcidas(), 'el dashboard debe leer todo en una sola transacción REPEATABLE READ').toBe(1);
    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.body).toMatchObject(EN_CERO);
    for (const huella of [
      ...sembrado.B.datosPrivados,
      e.B.id,
      e.lunesB.id,
      e.miercolesB.id,
      e.viernesB.id,
      'Bernardo',
      'Zavaleta',
    ])
      expect(respuesta.texto, `una huella de B (${huella}) con la RLS de A`).not.toContain(huella);
    for (const huella of [e.lunes.id, e.miercoles.id, e.viernes.id, 'Mario', 'Teresa'])
      expect(respuesta.texto, `una clase de A (${huella}) leída con el academiaId de B`).not.toContain(huella);
  });

  it('lo mismo al revés: el administrador de B, con la transacción torcida hacia A, recibe todo en cero y nada de A', async () => {
    ctx.torcerRls(e.A.id);

    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.adminB);

    expect(ctx.transaccionesTorcidas()).toBe(1);
    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.body).toMatchObject(EN_CERO);
    for (const huella of [...sembrado.A.datosPrivados, e.A.id, e.lunes.id, 'Mario', 'Teresa', 'Uribe'])
      expect(respuesta.texto, `una huella de A (${huella}) con la RLS de B`).not.toContain(huella);
  });

  it('control: sin torcer nada, la misma petición trae las cifras de A (el dashboard de arriba salió en cero por la RLS y no por otra razón)', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(ctx.transaccionesTorcidas()).toBe(0);
    expect(normalizarFechas(respuesta.body)).toEqual(sembrado.A.esperado);
  });

  it('con la transacción torcida, un pedido con parámetros sigue respondiendo 400 y uno sin permiso 403: la RLS no cambia las comprobaciones de antes de leer', async () => {
    ctx.torcerRls(e.B.id);

    const conParametro = await ctx.http.get(`${RUTA_DASHBOARD}?academiaId=${e.B.id}`, cookies.admin);
    const secretaria = await ctx.http.get(RUTA_DASHBOARD, cookies.secretaria);

    expect(conParametro.status, conParametro.texto).toBe(400);
    expect(secretaria.status, secretaria.texto).toBe(403);
    expect(ctx.transaccionesTorcidas(), 'esas peticiones no leen: no abren la transacción del dashboard').toBe(0);
  });

  describe('la función de lectura de ingresos de la caja (plan, DT-3)', () => {
    it('con la transacción de A, los ingresos de hoy y del mes son los de A (por método, como Decimal)', async () => {
      const sumarIngresosPorMetodo = await cargarSumarIngresos();

      const dia = await ctx.baseDatos().conAcademia(e.A.id, (tx) => sumarIngresosPorMetodo(tx, HOY_032, HOY_032));
      const mes = await ctx.baseDatos().conAcademia(e.A.id, (tx) => sumarIngresosPorMetodo(tx, '2026-11-01', HOY_032));

      expect([dosDecimales(dia.efectivo), dosDecimales(dia.yape), dosDecimales(dia.transferencia)]).toEqual([
        '15.15',
        '20.20',
        '30.30',
      ]);
      expect([dosDecimales(mes.efectivo), dosDecimales(mes.yape), dosDecimales(mes.transferencia)]).toEqual([
        '115.15',
        '60.20',
        '37.30',
      ]);
    });

    it('con una transacción abierta para A cuyo academiaId se cambió a B, no suma nada de B: todo en cero', async () => {
      const sumarIngresosPorMetodo = await cargarSumarIngresos();

      const delMes = await ctx
        .baseDatos()
        .conAcademia(e.A.id, (tx) =>
          sumarIngresosPorMetodo({ academiaId: e.B.id, cliente: tx.cliente }, '2026-11-01', HOY_032),
        );
      const delDia = await ctx
        .baseDatos()
        .conAcademia(e.A.id, (tx) =>
          sumarIngresosPorMetodo({ academiaId: e.B.id, cliente: tx.cliente }, HOY_032, HOY_032),
        );

      for (const suma of [delMes, delDia]) {
        expect([dosDecimales(suma.efectivo), dosDecimales(suma.yape), dosDecimales(suma.transferencia)]).toEqual([
          '0.00',
          '0.00',
          '0.00',
        ]);
      }
    });

    it('al revés, con la transacción de B torcida hacia A, tampoco ve los 999.00 de octubre ni nada de A', async () => {
      const sumarIngresosPorMetodo = await cargarSumarIngresos();

      const suma = await ctx
        .baseDatos()
        .conAcademia(e.B.id, (tx) =>
          sumarIngresosPorMetodo({ academiaId: e.A.id, cliente: tx.cliente }, '2026-10-01', HOY_032),
        );

      expect([dosDecimales(suma.efectivo), dosDecimales(suma.yape), dosDecimales(suma.transferencia)]).toEqual([
        '0.00',
        '0.00',
        '0.00',
      ]);
    });
  });
});
