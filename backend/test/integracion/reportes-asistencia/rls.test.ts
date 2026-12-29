// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { consultar } from '../../utilidades/modulos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, codigoDe, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import {
  type Academia034,
  AHORA_034,
  comprobarR4,
  comprobarR4EnCero,
  exigirRutasDe034a,
  R4,
  R5,
  R7,
  RANGO_034,
  rutaDe034,
  sembrar034,
  type Sembrado034,
} from '../../utilidades/reportes-034';

// Criterio 6 (crítico, D-23): dos capas, filtro y RLS. Cada reporte corre en una sola transacción `conAcademia` de la academia de la sesión, con el rol de la API (RLS forzada); cada tabla de cada consulta lleva
// `academia_id = tx.academiaId`. Prueba: si las funciones de lectura de cada reporte reciben una transacción abierta para A cuyo `academiaId` se cambió a B (un error de programación simulado), no devuelven ninguna fila de B.
// Lecturas elegidas: (1) el error de programación se simula en la aplicación completa, como en la 033: un `BaseDatos` de pruebas que, en la transacción `REPEATABLE READ` de la API, entrega al servicio una transacción con el
// `academiaId` de B y el contexto (la RLS) de A, y se exige que cada reporte haya abierto una sola; (2) con eso, R4 y R7 responden 200 con todo en cero y las listas vacías, y R5 responde el 404 del alumno que «no existe»
// (ni un alumno de A ni uno de B se ve con el `academiaId` de B y la RLS de A); (3) las funciones de lectura no tienen nombres fijados, así que se prueban a través de los reportes, que son sus únicos clientes; (4) el
// encabezado de los archivos dice la academia y quien los genera (Rosa Alvarez, el administrador de A): no cuentan como filas.

describe('dos capas, filtro y RLS: una transacción de A con el academiaId de B no lee nada de B en R4, R5 y R7 (criterio 6)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA_034);
    ctx.torcerRls(null);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    ctx?.torcerRls(null);
    await ctx?.http.cerrar();
  });

  const nombresDe = (m: Academia034): string[] => [
    ...Object.values(m.alumnos).flatMap((a) => [a.nombres, a.apellidos]),
    ...Object.values(m.clases).flatMap((c) => [c.entrenador.nombres, c.entrenador.apellidos]),
  ];
  const propios = ['Rosa', 'Alvarez', 'Academia A'];

  it('la premisa: dentro de una transacción de A, ni siquiera preguntando por el academia_id de B se ve una fila de B (la RLS lo impide) en las tablas que leen R4, R5 y R7', async () => {
    const tablas = [
      'asistencias',
      'inasistencias',
      'clases',
      'matriculas',
      'matricula_horarios',
      'planes',
      'alumnos',
      'usuarios',
      'recuperaciones_cierre',
      'cierres',
    ];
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
        'SELECT count(*)::int AS n FROM asistencias WHERE academia_id = $1::uuid',
        e.A.id,
      );
      resultado['propias'] = propias?.n ?? -1;
      return resultado;
    });

    for (const tabla of tablas) expect(filas[tabla], `${tabla} de B vista desde A`).toBe(0);
    expect(filas['propias']).toBeGreaterThan(0);
  });

  it('el administrador de A, con la transacción del reporte torcida hacia B, recibe R4 y R7 en cero y sin filas (cada uno con una sola transacción REPEATABLE READ) y nada de B ni de A', async () => {
    for (const [reporte, consulta] of [
      [R4, RANGO_034],
      [R7, 'mes=2026-11'],
    ] as const) {
      ctx.torcerRls(e.B.id);

      const respuesta = await ctx.http.get(rutaDe034(reporte, undefined, consulta), cookies.admin);

      expect(ctx.transaccionesTorcidas(), `${reporte} debe leer todo en una sola transacción REPEATABLE READ`).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      if (reporte === R4) comprobarR4EnCero(respuesta.body, 'R4 torcida');
      else {
        expect(respuesta.body?.['alumnos'], 'R7 torcida: sin alumnos').toEqual([]);
        const totales = respuesta.body?.['totales'] as Objeto;
        for (const clave of ['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION', 'conMesPagado'])
          expect(totales[clave], `R7 torcida: ${clave}`).toBe(0);
      }
      for (const huella of [
        ...s.B.huellas,
        ...s.A.huellas.filter((h) => h !== e.A.id),
        ...nombresDe(s.B),
        ...nombresDe(s.A),
      ])
        expect(
          respuesta.texto,
          `una huella (${huella}) con la RLS de A y el academiaId de B en ${reporte}`,
        ).not.toContain(huella);
    }
  });

  it('R5 con la transacción torcida hacia B: ni un alumno de A ni uno de B se ven (404 NO_ENCONTRADO), y la respuesta no trae nada de B ni de A', async () => {
    for (const alumno of [s.A.alumnos['AL1']!, s.B.alumnos['BL1']!]) {
      ctx.torcerRls(e.B.id);

      const respuesta = await ctx.http.get(
        rutaDe034(R5, undefined, `alumnoId=${alumno.id}&desde=2026-10&hasta=2026-11`),
        cookies.admin,
      );

      expect(ctx.transaccionesTorcidas(), 'una sola transacción de lectura').toBe(1);
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([404, 'NO_ENCONTRADO']);
      for (const huella of [alumno.nombres, alumno.apellidos, alumno.dni])
        expect(respuesta.texto, `una huella (${huella})`).not.toContain(huella);
    }
  });

  it('lo mismo al revés: el administrador de B, con la transacción torcida hacia A, recibe R4 y R7 en cero y nada de A', async () => {
    for (const [reporte, consulta] of [
      [R4, RANGO_034],
      [R7, 'mes=2026-11'],
    ] as const) {
      ctx.torcerRls(e.A.id);

      const respuesta = await ctx.http.get(rutaDe034(reporte, undefined, consulta), cookies.adminB);

      expect(ctx.transaccionesTorcidas(), reporte).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      if (reporte === R4) comprobarR4EnCero(respuesta.body, 'R4 torcida de B');
      for (const huella of [...s.A.huellas, ...nombresDe(s.A)])
        expect(respuesta.texto, `una huella de A (${huella}) con la RLS de B`).not.toContain(huella);
    }
  });

  it('el entrenador de A, con la transacción torcida hacia B, recibe R4 en cero: su filtro por entrenador no abre otra academia', async () => {
    ctx.torcerRls(e.B.id);

    const respuesta = await ctx.http.get(rutaDe034(R4, undefined, RANGO_034), cookies.entrenador);

    expect(ctx.transaccionesTorcidas()).toBe(1);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    comprobarR4EnCero(respuesta.body, 'R4 de E1 torcida');
    for (const huella of [...s.B.huellas, ...nombresDe(s.B)]) expect(respuesta.texto).not.toContain(huella);
  });

  it('con la transacción torcida, los archivos (Excel y PDF) de R4 y R7 salen sin ninguna fila ni huella, cada uno con una sola transacción', async () => {
    for (const [reporte, consulta] of [
      [R4, RANGO_034],
      [R7, 'mes=2026-11'],
    ] as const) {
      for (const formato of ['xlsx', 'pdf'] as const) {
        ctx.torcerRls(e.B.id);

        const respuesta = await ctx.http.get(rutaDe034(reporte, formato, consulta), cookies.admin);

        expect(respuesta.status, `${reporte}.${formato}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(ctx.transaccionesTorcidas(), `${reporte}.${formato}`).toBe(1);
        const texto =
          formato === 'xlsx'
            ? textoDelLibro(await leerExcel(respuesta.cuerpo))
            : extraerTextoPdf(respuesta.cuerpo).texto;
        for (const huella of [...s.B.huellas, ...nombresDe(s.B)])
          expect(texto, `una huella de B (${huella}) en ${reporte}.${formato}`).not.toContain(huella);
        for (const nombre of nombresDe(s.A).filter((n) => !propios.includes(n)))
          expect(texto, `un nombre de A (${nombre}) en ${reporte}.${formato}`).not.toContain(nombre);
      }
    }
  });

  it('control: sin torcer nada, las mismas peticiones traen las cifras de A (lo de arriba salió en cero por la RLS y no por otra razón)', async () => {
    const r4 = await ctx.http.get(rutaDe034(R4, undefined, RANGO_034), cookies.admin);
    const r5 = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${s.A.alumnos['AL1']!.id}&desde=2026-10&hasta=2026-11`),
      cookies.admin,
    );

    expect(ctx.transaccionesTorcidas()).toBe(0);
    expect(r4.status, r4.texto.slice(0, 300)).toBe(200);
    comprobarR4(r4.body as Objeto, s.A, { desde: '2026-10-01', hasta: '2026-11-11' }, 'TODO');
    expect(r5.status, r5.texto.slice(0, 300)).toBe(200);
  });

  it('con la transacción torcida, un pedido con parámetros sigue respondiendo 400, uno del entrenador a R5 o R7 403 y uno del alumno 403: la RLS no cambia las comprobaciones de antes de leer, y no abren la transacción de lectura', async () => {
    ctx.torcerRls(e.B.id);

    const conParametro = await ctx.http.get(rutaDe034(R4, undefined, `academiaId=${e.B.id}`), cookies.admin);
    const entrenadorEnR5 = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${s.A.alumnos['AL1']!.id}`),
      cookies.entrenador,
    );
    const entrenadorEnR7 = await ctx.http.get(rutaDe034(R7), cookies.entrenador);
    const alumno = await ctx.http.get(rutaDe034(R4), cookies.alumno);

    expect(conParametro.status, conParametro.texto).toBe(400);
    expect([entrenadorEnR5.status, codigoDe(entrenadorEnR5)]).toEqual([403, 'SIN_PERMISO']);
    expect([entrenadorEnR7.status, codigoDe(entrenadorEnR7)]).toEqual([403, 'SIN_PERMISO']);
    expect(alumno.status, alumno.texto).toBe(403);
    expect(ctx.transaccionesTorcidas(), 'esas peticiones no leen: no abren la transacción de lectura').toBe(0);
    expect(ctx.lecturasAbiertas()).toBe(0);
  });
});
