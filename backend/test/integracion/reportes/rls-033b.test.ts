// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 7 y 12; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): R9 es `ajustes-de-monto`; la premisa de la RLS mira `usuarios` (quién ajustó) en lugar de `descuentos`, que desaparece.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { consultar } from '../../utilidades/modulos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  codigoDe,
  crearAppReportes,
  leerExcel,
  rutaDe,
  textoDelLibro,
} from '../../utilidades/reportes';
import {
  comprobarR14,
  comprobarR14EnCero,
  comprobarR8,
  comprobarR8EnCero,
  comprobarR9,
  comprobarR9EnCero,
  consultaDe033b,
  exigirRutasDe033b,
  NOMBRES_DE_A_033B,
  NOMBRES_DE_B_033B,
  REPORTES_033B,
  sembrar033b,
  type Sembrado033b,
} from '../../utilidades/reportes-033b';

// Criterio 6 (crítico, D-23) para R8, R9 y R14: dos capas, filtro y RLS. Cada reporte corre en una sola transacción `conAcademia` de la academia de la sesión, con el rol de la API (RLS forzada), y cada tabla de cada consulta lleva
// `academia_id = tx.academiaId`. Prueba: si las funciones de lectura de cada reporte reciben una transacción abierta para A cuyo `academiaId` se cambió a B (un error de programación simulado), no devuelven ninguna fila de B: la RLS
// de A lo impide y las cifras salen en cero y las listas vacías.
// Lecturas elegidas: (1) el error de programación se simula en la aplicación completa, como en la 033a: un `BaseDatos` de pruebas que, en la transacción `REPEATABLE READ` de la API, entrega al servicio una transacción con el
// `academiaId` de B y el contexto (la RLS) de A, y se exige que cada reporte haya abierto una sola; (2) con eso, cada reporte responde 200 con todo en cero y nada de B ni de A; (3) las funciones de lectura no tienen nombres fijados,
// así que se prueban a través de los reportes, que son sus únicos clientes; (4) R8 de la secretaria («todos los pendientes de la academia») es el caso donde un filtro olvidado más se nota: también se prueba.

describe('dos capas, filtro y RLS: una transacción de A con el academiaId de B no lee nada de B en R8, R9 y R14 (criterio 6)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: Sembrado033b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    sembrado = await sembrar033b(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDe033b(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.torcerRls(null);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    ctx?.torcerRls(null);
    await ctx?.http.cerrar();
  });

  const exigirEnCero = (reporte: (typeof REPORTES_033B)[number], cuerpo: Objeto | null, contexto: string) => {
    if (reporte === 'pagos-yape-transferencia') comprobarR8EnCero(cuerpo, contexto);
    if (reporte === 'ajustes-de-monto') comprobarR9EnCero(cuerpo, contexto);
    if (reporte === 'pagos-entrenadores') comprobarR14EnCero(cuerpo, contexto);
  };

  it('la premisa: dentro de una transacción de A, ni siquiera preguntando por el academia_id de B se ve una fila de B (la RLS lo impide) en las tablas que leen R8, R9 y R14', async () => {
    const tablas = ['pagos', 'matriculas', 'usuarios', 'pagos_entrenadores', 'movimientos_caja', 'cajas', 'alumnos'];
    const filas = await ctx.baseDatos().conAcademia(e.A.id, async (tx) => {
      const resultado: Record<string, number> = {};
      for (const tabla of tablas) {
        const [fila] = await consultar<{ n: number }[]>(
          tx.cliente,
          `SELECT count(*)::int AS n FROM ${tabla} WHERE academia_id = $1::uuid`,
          e.B.id,
        );
        resultado[tabla] = fila?.n ?? -1;
      }
      const [propias] = await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM pagos WHERE academia_id = $1::uuid',
        e.A.id,
      );
      resultado['propias'] = propias?.n ?? -1;
      return resultado;
    });

    for (const tabla of tablas) expect(filas[tabla], `${tabla} de B vista desde A`).toBe(0);
    expect(filas['propias']).toBeGreaterThan(0);
  });

  it('el administrador de A, con la transacción del reporte torcida hacia B, recibe R8, R9 y R14 en cero y sin filas, cada uno con una sola transacción REPEATABLE READ, y nada de B ni de A', async () => {
    for (const reporte of REPORTES_033B) {
      ctx.torcerRls(e.B.id);

      const respuesta = await ctx.http.get(rutaDe(reporte, undefined, consultaDe033b(reporte)), cookies.admin);

      expect(ctx.transaccionesTorcidas(), `${reporte} debe leer todo en una sola transacción REPEATABLE READ`).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      exigirEnCero(reporte, respuesta.body, reporte);
      for (const huella of [
        ...sembrado.B.huellas,
        ...sembrado.A.huellas.filter((h) => h !== e.A.id),
        ...NOMBRES_DE_B_033B,
      ])
        expect(respuesta.texto, `una huella (${huella}) con la RLS de A y el academiaId de B`).not.toContain(huella);
      for (const nombre of NOMBRES_DE_A_033B.filter((n) => n !== 'Academia A'))
        expect(respuesta.texto, `un nombre de A (${nombre}) leído con el academiaId de B`).not.toContain(nombre);
    }
  });

  it('lo mismo al revés: el administrador de B, con la transacción torcida hacia A, recibe todo en cero y nada de A', async () => {
    for (const reporte of REPORTES_033B) {
      ctx.torcerRls(e.A.id);

      const respuesta = await ctx.http.get(rutaDe(reporte, undefined, consultaDe033b(reporte)), cookies.adminB);

      expect(ctx.transaccionesTorcidas(), reporte).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      exigirEnCero(reporte, respuesta.body, reporte);
      for (const huella of [...sembrado.A.huellas, ...NOMBRES_DE_A_033B.filter((n) => n !== 'Academia B')])
        expect(respuesta.texto, `una huella de A (${huella}) con la RLS de B`).not.toContain(huella);
    }
  });

  it('R8 de la secretaria (que ve todos los pendientes de la academia), con la transacción torcida hacia B, tampoco trae ningún pago de B ni de A', async () => {
    ctx.torcerRls(e.B.id);

    const respuesta = await ctx.http.get(
      rutaDe('pagos-yape-transferencia', undefined, consultaDe033b('pagos-yape-transferencia')),
      cookies.secretaria,
    );

    expect(ctx.transaccionesTorcidas()).toBe(1);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    comprobarR8EnCero(respuesta.body, 'R8 de S');
    for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B_033B])
      expect(respuesta.texto, `una huella de B (${huella}) en R8 de S`).not.toContain(huella);
  });

  it('con la transacción torcida, los archivos (Excel y PDF) de R8, R9 y R14 salen sin ninguna fila ni huella, cada uno con una sola transacción', async () => {
    for (const reporte of REPORTES_033B) {
      for (const formato of ['xlsx', 'pdf'] as const) {
        ctx.torcerRls(e.B.id);

        const respuesta = await ctx.http.get(rutaDe(reporte, formato, consultaDe033b(reporte)), cookies.admin);

        expect(respuesta.status, `${reporte}.${formato}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(ctx.transaccionesTorcidas(), `${reporte}.${formato}`).toBe(1);
        const texto =
          formato === 'xlsx'
            ? textoDelLibro(await leerExcel(respuesta.cuerpo))
            : extraerTextoPdf(respuesta.cuerpo).texto;
        for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B_033B])
          expect(texto, `una huella (${huella}) en ${reporte}.${formato}`).not.toContain(huella);
        // El encabezado del archivo dice quién lo generó («Rosa Alvarez», el administrador de A) y la academia: no cuentan como filas de A.
        for (const nombre of NOMBRES_DE_A_033B.filter((n) => !['Academia A', 'Rosa', 'Alvarez'].includes(n)))
          expect(texto, `un nombre de A (${nombre}) en ${reporte}.${formato}`).not.toContain(nombre);
      }
    }
  });

  it('control: sin torcer nada, las mismas peticiones traen las cifras de A (los reportes de arriba salieron en cero por la RLS y no por otra razón)', async () => {
    const r8 = await ctx.http.get(
      rutaDe('pagos-yape-transferencia', undefined, consultaDe033b('pagos-yape-transferencia')),
      cookies.admin,
    );
    const r9 = await ctx.http.get(
      rutaDe('ajustes-de-monto', undefined, consultaDe033b('ajustes-de-monto')),
      cookies.admin,
    );
    const r14 = await ctx.http.get(
      rutaDe('pagos-entrenadores', undefined, consultaDe033b('pagos-entrenadores')),
      cookies.admin,
    );

    expect(ctx.transaccionesTorcidas()).toBe(0);
    expect(r8.status, r8.texto.slice(0, 300)).toBe(200);
    comprobarR8(r8.body as Objeto, sembrado.A, { desde: '2026-11-01', hasta: '2026-11-11' }, 'TODO');
    comprobarR9(r9.body as Objeto, sembrado.A, { desde: '2026-11-01', hasta: '2026-11-11' }, 'TODO');
    comprobarR14(r14.body as Objeto, sembrado.A, { desde: '2026-09', hasta: '2026-11' });
  });

  it('con la transacción torcida, un pedido con parámetros sigue respondiendo 400, uno de la secretaria a R9 o R14 403 y uno del entrenador 403: la RLS no cambia las comprobaciones de antes de leer, y no abren la transacción de lectura', async () => {
    ctx.torcerRls(e.B.id);

    const conParametro = await ctx.http.get(
      rutaDe('pagos-yape-transferencia', undefined, `academiaId=${e.B.id}`),
      cookies.admin,
    );
    const secretariaEnR9 = await ctx.http.get(rutaDe('ajustes-de-monto'), cookies.secretaria);
    const secretariaEnR14 = await ctx.http.get(rutaDe('pagos-entrenadores'), cookies.secretaria);
    const entrenador = await ctx.http.get(rutaDe('pagos-yape-transferencia'), cookies.entrenador);

    expect(conParametro.status, conParametro.texto).toBe(400);
    expect([secretariaEnR9.status, codigoDe(secretariaEnR9)]).toEqual([403, 'SIN_PERMISO']);
    expect([secretariaEnR14.status, codigoDe(secretariaEnR14)]).toEqual([403, 'SIN_PERMISO']);
    expect(entrenador.status, entrenador.texto).toBe(403);
    expect(ctx.transaccionesTorcidas(), 'esas peticiones no leen: no abren la transacción de lectura').toBe(0);
    expect(ctx.lecturasAbiertas()).toBe(0);
  });
});
