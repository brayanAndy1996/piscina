// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 1; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): `matricula_horarios` (y la vista `horarios_con_clase` para leer la clase) reemplaza a `matricula_clases` en las consultas y listas de tablas de este archivo. No se quitó ni se debilitó ninguna comprobación.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { consultar } from '../../utilidades/modulos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, codigoDe, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import { AHORA_034, MES_034 } from '../../utilidades/reportes-034';
import {
  type Academia034b,
  comprobarEnCero034b,
  comprobarReporte034b,
  consultaDe034b,
  exigirRutasDe034b,
  R10,
  R11,
  REPORTES_034B,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
} from '../../utilidades/reportes-034b';
import type { Objeto } from '../../utilidades/caja';

// Criterio 6 (crítico, D-23): dos capas, filtro y RLS. Cada reporte corre en una sola transacción `conAcademia` de la academia de la sesión, con el rol de la API (RLS forzada); cada tabla de cada consulta (también en `JOIN`,
// subconsultas y lecturas reutilizadas de otros módulos) lleva `academia_id = tx.academiaId`. Prueba: si las funciones de lectura de cada reporte reciben una transacción abierta para A cuyo `academiaId` se cambió a B (un error de
// programación simulado), no devuelven ninguna fila de B.
// Lecturas elegidas: (1) el error de programación se simula en la aplicación completa, como en la 033 y la 034a: un `BaseDatos` de pruebas que, en la transacción `REPEATABLE READ` de la API, entrega al servicio una transacción con el
// `academiaId` de B y el contexto (la RLS) de A, y se exige que cada reporte haya abierto una sola; (2) con eso, los cuatro responden 200 con todo en cero y las listas vacías: ni una fila de A (la RLS de la base es la de A, pero cada
// consulta filtra por B) ni una de B (la RLS la impide); (3) las funciones de lectura no tienen nombres fijados, así que se prueban a través de los reportes, que son sus únicos clientes; (4) el encabezado de los archivos dice la
// academia y quien los genera (Rosa Alvarez, el administrador de A): no cuentan como filas.

describe('dos capas, filtro y RLS: una transacción de A con el academiaId de B no lee nada de B en R10, R11, R13 y R15 (criterio 6)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: ReturnType<typeof cookiesDePagos>;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    exigirRutasDe034b(ctx.app);
    ctx.reloj.fijar(AHORA_034);
    ctx.torcerRls(null);
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    ctx?.torcerRls(null);
    await ctx?.http.cerrar();
  });

  const huellasDe = (m: Academia034b): string[] => m.huellas.filter((h) => h !== m.academiaId);
  const propios = ['Rosa', 'Alvarez', 'Academia A'];

  it('la premisa: dentro de una transacción de A, ni siquiera preguntando por el academia_id de B se ve una fila de B (la RLS lo impide) en las tablas que leen R10, R11, R13 y R15', async () => {
    const tablas = [
      'clases_particulares',
      'pagos',
      'clases',
      'usuarios',
      'alumnos',
      'matriculas',
      'matricula_horarios',
      'planes',
      'asistencias',
      'clases_recuperables',
      'recuperaciones_agendadas',
      'cierres',
      'recuperaciones_cierre',
      'auditoria',
      'configuraciones',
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
        'SELECT count(*)::int AS n FROM clases_particulares WHERE academia_id = $1::uuid',
        e.A.id,
      );
      resultado['propias'] = propias?.n ?? -1;
      return resultado;
    });

    for (const tabla of tablas) expect(filas[tabla], `${tabla} de B vista desde A`).toBe(0);
    expect(filas['propias']).toBeGreaterThan(0);
  });

  it.each(REPORTES_034B)(
    'el administrador de A, con la transacción de «%s» torcida hacia B, recibe 200 con todo en cero y sin filas (con una sola transacción REPEATABLE READ) y nada de A ni de B',
    async (reporte) => {
      ctx.torcerRls(e.B.id);

      const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consultaDe034b(reporte)), cookies.admin);

      expect(ctx.transaccionesTorcidas(), `${reporte} debe leer todo en una sola transacción REPEATABLE READ`).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      comprobarEnCero034b(reporte, respuesta.body, `${reporte} torcida`);
      for (const huella of [...huellasDe(s.B), ...huellasDe(s.A)])
        expect(
          respuesta.texto,
          `una huella (${huella}) con la RLS de A y el academiaId de B en ${reporte}`,
        ).not.toContain(huella);
    },
  );

  it.each(REPORTES_034B)(
    'lo mismo al revés: el administrador de B, con la transacción de «%s» torcida hacia A, recibe todo en cero y nada de A',
    async (reporte) => {
      ctx.torcerRls(e.A.id);

      const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consultaDe034b(reporte)), cookies.adminB);

      expect(ctx.transaccionesTorcidas(), reporte).toBe(1);
      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      comprobarEnCero034b(reporte, respuesta.body, `${reporte} torcida de B`);
      for (const huella of huellasDe(s.A))
        expect(respuesta.texto, `una huella de A (${huella}) con la RLS de B`).not.toContain(huella);
    },
  );

  it('con la transacción torcida, los archivos (Excel y PDF) de los cuatro reportes salen sin ninguna fila ni huella, cada uno con una sola transacción', async () => {
    for (const reporte of REPORTES_034B) {
      for (const formato of ['xlsx', 'pdf'] as const) {
        ctx.torcerRls(e.B.id);

        const respuesta = await ctx.http.get(rutaDe034b(reporte, formato, consultaDe034b(reporte)), cookies.admin);

        expect(respuesta.status, `${reporte}.${formato}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        expect(ctx.transaccionesTorcidas(), `${reporte}.${formato}`).toBe(1);
        const texto =
          formato === 'xlsx'
            ? textoDelLibro(await leerExcel(respuesta.cuerpo))
            : extraerTextoPdf(respuesta.cuerpo).texto;
        for (const huella of huellasDe(s.B))
          expect(texto, `una huella de B (${huella}) en ${reporte}.${formato}`).not.toContain(huella);
        for (const huella of huellasDe(s.A).filter((h) => !propios.some((p) => h.includes(p))))
          expect(texto, `una huella de A (${huella}) en ${reporte}.${formato}`).not.toContain(huella);
      }
    }
  });

  it('control: sin torcer nada, las mismas peticiones traen las cifras de A (lo de arriba salió en cero por la RLS y no por otra razón)', async () => {
    for (const reporte of REPORTES_034B) {
      const respuesta = await ctx.http.get(rutaDe034b(reporte, undefined, consultaDe034b(reporte)), cookies.admin);

      expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      comprobarReporte034b(reporte, respuesta.body as Objeto, s.A, MES_034, `${reporte} sin torcer`);
    }
    expect(ctx.transaccionesTorcidas()).toBe(0);
  });

  it('con la transacción torcida, un pedido con parámetros sigue respondiendo 400, uno de la secretaria, el entrenador o el alumno 403: la RLS no cambia las comprobaciones de antes de leer, y no abren la transacción de lectura', async () => {
    ctx.torcerRls(e.B.id);

    const conParametro = await ctx.http.get(rutaDe034b(R10, undefined, `academiaId=${e.B.id}`), cookies.admin);
    const conOtro = await ctx.http.get(rutaDe034b(R11, undefined, 'mes=2026-11'), cookies.admin);
    const secretaria = await ctx.http.get(rutaDe034b(R10, undefined, consultaDe034b(R10)), cookies.secretaria);
    const entrenador = await ctx.http.get(rutaDe034b(R11), cookies.entrenador);
    const alumno = await ctx.http.get(rutaDe034b(R10), cookies.alumno);

    expect(conParametro.status, conParametro.texto).toBe(400);
    expect(conOtro.status, conOtro.texto).toBe(400);
    for (const respuesta of [secretaria, entrenador, alumno])
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([403, 'SIN_PERMISO']);
    expect(ctx.transaccionesTorcidas(), 'esas peticiones no leen: no abren la transacción de lectura').toBe(0);
    expect(ctx.lecturasAbiertas()).toBe(0);
  });
});
