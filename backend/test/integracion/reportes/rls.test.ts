// spec: 033-reportes-dinero (pruebas protegidas)
// Actualizada por la 039a (spec 039-cobro, criterios 7 y 13; D-43 puntos 11 y 13, aprobada por Bryan el 23/12/2026): R1 trae `ajustes` y las opciones, `ajustadores`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HOY, type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { consultar } from '../../utilidades/modulos';
import {
  type AppReportes,
  AHORA_033,
  claves,
  codigoDe,
  crearAppReportes,
  diasDe,
  exigirRutasDeReportes,
  filasDeDatos,
  hojaDe,
  leerExcel,
  NOMBRES_DE_A,
  NOMBRES_DE_B,
  RANGO_DE_NOVIEMBRE,
  type ReportesSembrados,
  rutaDe,
  sembrarReportes,
  textoDelLibro,
} from '../../utilidades/reportes';
import { comprobarR1, comprobarR2, comprobarR3, personasDeEscenario } from '../../utilidades/reportes-comprobaciones';

// Criterio 6 (crítico, D-23): dos capas, filtro y RLS. Cada reporte corre en una sola transacción `conAcademia` de la academia de la sesión, con el rol de la API (RLS forzada), y cada tabla de cada consulta lleva `academia_id =
// tx.academiaId`. Prueba: si las funciones de lectura de cada reporte reciben una transacción abierta para A cuyo `academiaId` se cambió a B (un error de programación simulado), no devuelven ninguna fila de B: la RLS de A lo impide y
// las cifras salen en cero y las listas vacías.
// Lecturas elegidas: (1) el error de programación se simula en la aplicación completa: un `BaseDatos` de pruebas que, en la transacción `REPEATABLE READ` de la API (la de cada reporte: una sola foto de la base), entrega al servicio
// una transacción con el `academiaId` de B y el contexto (la RLS) de A, y se exige que cada reporte haya abierto una sola; (2) con eso, cada reporte responde 200 con todo en cero y nada de B ni de A; (3) las funciones de lectura de
// `caja/lecturas-por-rango.ts` no tienen nombres fijados en `plan.md`, así que no se llaman directamente: se prueban a través de los reportes, que son sus únicos clientes (suposición de la 033a); (4) «ninguna lectura usa el cliente
// del dueño de la base ni `$queryRawUnsafe`» lo comprueba la regla de lint del proyecto sobre `backend/src`, no esta prueba.

describe('dos capas, filtro y RLS: una transacción de A con el academiaId de B no lee nada de B (criterio 6)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let sembrado: ReportesSembrados;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_033 });
    e = await crearEscenarioDePagos();
    sembrado = await sembrarReportes(e);
    cookies = cookiesDePagos(e, AHORA_033);
  });
  beforeEach(() => {
    exigirRutasDeReportes(ctx.app);
    ctx.reloj.fijar(AHORA_033);
    ctx.torcerRls(null);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    ctx?.torcerRls(null);
    await ctx?.http.cerrar();
  });

  const montosEnCero = { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00', cantidad: 0 };
  const dias = diasDe('2026-11-01', HOY);

  /** Todo lo que un reporte devuelve cuando no ve ninguna fila. */
  function exigirR1EnCero(cuerpo: Objeto | null, contexto: string) {
    expect(cuerpo, contexto).not.toBeNull();
    const r1 = cuerpo as Objeto;
    expect((r1['ingresos'] as Objeto)['total'], contexto).toEqual(montosEnCero);
    for (const fila of (r1['ingresos'] as Objeto)['porConcepto'] as Objeto[])
      expect(fila, contexto).toMatchObject(montosEnCero);
    expect(
      (r1['porDia'] as Objeto[]).map((f) => f['fecha']),
      contexto,
    ).toEqual(dias);
    for (const fila of r1['porDia'] as Objeto[]) expect(fila, contexto).toMatchObject(montosEnCero);
    for (const fila of [...(r1['porSemana'] as Objeto[]), ...(r1['porMes'] as Objeto[])])
      expect(fila, contexto).toMatchObject(montosEnCero);
    expect(r1['ajustes'], contexto).toEqual({
      cantidad: 0,
      montoCalculado: '0.00',
      rebajas: '0.00',
      recargos: '0.00',
      montoCobrado: '0.00',
    });
    expect((r1['egresos'] as Objeto)['total'], contexto).toBe('0.00');
    expect(r1['neto'], contexto).toBe('0.00');
  }

  it('la premisa: dentro de una transacción de A, ni siquiera preguntando por el academia_id de B se ve una fila de B (la RLS lo impide)', async () => {
    const filas = await ctx.baseDatos().conAcademia(e.A.id, async (tx) => ({
      cajas: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM cajas WHERE academia_id = $1::uuid',
        e.B.id,
      ),
      movimientos: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM movimientos_caja WHERE academia_id = $1::uuid',
        e.B.id,
      ),
      pagos: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM pagos WHERE academia_id = $1::uuid',
        e.B.id,
      ),
      propias: await consultar<{ n: number }[]>(
        tx.cliente,
        'SELECT count(*)::int AS n FROM cajas WHERE academia_id = $1::uuid',
        e.A.id,
      ),
    }));

    expect(filas.cajas[0]?.n).toBe(0);
    expect(filas.movimientos[0]?.n).toBe(0);
    expect(filas.pagos[0]?.n).toBe(0);
    expect(filas.propias[0]?.n).toBeGreaterThan(0);
  });

  it('el administrador de A, con la transacción del reporte torcida hacia B, recibe R1, R2 y R3 en cero y sin filas, cada uno con una sola transacción REPEATABLE READ, y nada de B ni de A', async () => {
    for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
      ctx.torcerRls(e.B.id);

      const respuesta = await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.admin);

      expect(ctx.transaccionesTorcidas(), `${reporte} debe leer todo en una sola transacción REPEATABLE READ`).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      const cuerpo = respuesta.body as Objeto;
      if (reporte === 'ingresos') exigirR1EnCero(cuerpo, reporte);
      if (reporte === 'ingresos-diarios') {
        expect(cuerpo['cobros']).toEqual([]);
        expect(cuerpo['totales']).toEqual(montosEnCero);
        for (const fila of cuerpo['porDia'] as Objeto[]) expect(fila).toMatchObject(montosEnCero);
      }
      if (reporte === 'cierres-caja') {
        expect(cuerpo['cajas']).toEqual([]);
        expect(cuerpo['totales']).toMatchObject({ cajas: 0, abiertas: 0, cerradas: 0 });
      }
      for (const huella of [...sembrado.B.huellas, ...sembrado.A.huellas.filter((h) => h !== e.A.id), ...NOMBRES_DE_B])
        expect(respuesta.texto, `una huella (${huella}) con la RLS de A y el academiaId de B`).not.toContain(huella);
      for (const nombre of NOMBRES_DE_A.filter((n) => n !== 'Academia A'))
        expect(respuesta.texto, `un nombre de A (${nombre}) leído con el academiaId de B`).not.toContain(nombre);
    }
  });

  it('lo mismo al revés: el administrador de B, con la transacción torcida hacia A, recibe todo en cero y nada de A', async () => {
    for (const reporte of ['ingresos', 'ingresos-diarios', 'cierres-caja']) {
      ctx.torcerRls(e.A.id);

      const respuesta = await ctx.http.get(rutaDe(reporte, undefined, RANGO_DE_NOVIEMBRE), cookies.adminB);

      expect(ctx.transaccionesTorcidas(), reporte).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      const cuerpo = respuesta.body as Objeto;
      if (reporte === 'ingresos') exigirR1EnCero(cuerpo, reporte);
      if (reporte === 'ingresos-diarios') expect(cuerpo['cobros']).toEqual([]);
      if (reporte === 'cierres-caja') expect(cuerpo['cajas']).toEqual([]);
      for (const huella of [...sembrado.A.huellas, ...NOMBRES_DE_A.filter((n) => n !== 'Academia B')])
        expect(respuesta.texto, `una huella de A (${huella}) con la RLS de B`).not.toContain(huella);
    }
  });

  it('con la transacción torcida, los archivos de R2 y R3 salen sin ninguna fila (también una sola transacción) y el de R1 sin ningún monto distinto de cero', async () => {
    for (const reporte of ['ingresos-diarios', 'cierres-caja']) {
      ctx.torcerRls(e.B.id);

      const respuesta = await ctx.http.get(rutaDe(reporte, 'xlsx', RANGO_DE_NOVIEMBRE), cookies.admin);

      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      expect(ctx.transaccionesTorcidas(), reporte).toBe(1);
      const libro = await leerExcel(respuesta.cuerpo);
      const hoja = hojaDe(libro, reporte === 'ingresos-diarios' ? 'Cobros' : 'Cajas');
      expect(
        filasDeDatos(hoja),
        `${reporte}: el Excel no trae filas con la RLS de A y el academiaId de B`,
      ).toHaveLength(0);
      for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B])
        expect(textoDelLibro(libro), `una huella (${huella}) en el Excel`).not.toContain(huella);
    }
  });

  it('con la transacción torcida, opciones tampoco trae nada de B: personas, planes, entrenadores y quienes ajustaron, vacíos', async () => {
    ctx.torcerRls(e.B.id);

    const respuesta = await ctx.http.get(rutaDe('opciones'), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const cuerpo = respuesta.body as Objeto;
    for (const lista of ['personas', 'planes', 'entrenadores', 'ajustadores']) expect(cuerpo[lista], lista).toEqual([]);
    for (const huella of [...sembrado.B.huellas, ...NOMBRES_DE_B, e.planB.id])
      expect(respuesta.texto, `una huella (${huella}) en opciones`).not.toContain(huella);
  });

  it('control: sin torcer nada, la misma petición trae las cifras de A (los reportes de arriba salieron en cero por la RLS y no por otra razón)', async () => {
    const personas = personasDeEscenario(e);
    const rango = { desde: '2026-11-01', hasta: HOY };

    const r1 = await ctx.http.get(rutaDe('ingresos', undefined, RANGO_DE_NOVIEMBRE), cookies.admin);
    const r2 = await ctx.http.get(rutaDe('ingresos-diarios', undefined, RANGO_DE_NOVIEMBRE), cookies.admin);
    const r3 = await ctx.http.get(rutaDe('cierres-caja', undefined, RANGO_DE_NOVIEMBRE), cookies.admin);

    expect(ctx.transaccionesTorcidas()).toBe(0);
    expect(r1.status, r1.texto.slice(0, 300)).toBe(200);
    comprobarR1(r1.body as Objeto, sembrado.A, rango, 'TODO');
    comprobarR2(r2.body as Objeto, sembrado.A, rango, 'TODO', personas);
    comprobarR3(r3.body as Objeto, sembrado.A, rango, 'TODO', personas);
  });

  it('con la transacción torcida, un pedido con parámetros sigue respondiendo 400 y uno sin permiso 403: la RLS no cambia las comprobaciones de antes de leer, y no abren la transacción de lectura', async () => {
    ctx.torcerRls(e.B.id);

    const conParametro = await ctx.http.get(rutaDe('ingresos', undefined, `academiaId=${e.B.id}`), cookies.admin);
    const secretariaConOtraPersona = await ctx.http.get(
      rutaDe('ingresos', undefined, `personaId=${e.adminA.id}`),
      cookies.secretaria,
    );
    const entrenador = await ctx.http.get(rutaDe('cierres-caja'), cookies.entrenador);

    expect(conParametro.status, conParametro.texto).toBe(400);
    expect([secretariaConOtraPersona.status, codigoDe(secretariaConOtraPersona)]).toEqual([403, 'SIN_PERMISO']);
    expect(entrenador.status, entrenador.texto).toBe(403);
    expect(claves(conParametro.body)).toContain('codigo');
    expect(ctx.transaccionesTorcidas(), 'esas peticiones no leen: no abren la transacción de lectura').toBe(0);
    expect(ctx.lecturasAbiertas()).toBe(0);
  });
});
