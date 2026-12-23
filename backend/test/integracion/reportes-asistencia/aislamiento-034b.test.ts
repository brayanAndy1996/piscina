// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 37; D-43 punto 9, aprobada por Bryan el 22/12/2026): R11 es por día y hora: se filtra por día y hora, y los filtros de clase o entrenador son 400.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import { AHORA_034, MES_034 } from '../../utilidades/reportes-034';
import {
  type Academia034b,
  agregarEnB034b,
  cifrasDeR10,
  comprobarEnCero034b,
  comprobarReporte034b,
  consultaDe034b,
  exigirRutasDe034b,
  R10,
  R11,
  R13,
  R15,
  REPORTES_034B,
  type ReporteDe034b,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
  totalesDeR11,
  filaDeR11Json,
  totalesDeR13,
  totalesDeR15,
} from '../../utilidades/reportes-034b';

// Criterio 5 (crítico, D-23) para R10, R11, R13 y R15: cada academia ve solo lo suyo. Con A y B sembradas de modo que cada cifra de B sea distinta de cero y de la de A (clases particulares en los cinco estados, ocupación con
// reservas y extras, las cuatro excepciones, cierres vigentes y anulados con y sin recuperación), AD recibe solo cifras y filas de A y ADB solo las de B, en JSON y en los archivos. Un `claseId` o `entrenadorId` de B usado por AD da el
// reporte de A con ese filtro: sin filas y en cero, igual que un id que no existe. Agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD.
// Lecturas elegidas: (1) cada reporte se compara con el modelo de referencia de `reportes-034b.ts` (calculado aparte de lo sembrado: filas, entrenadores, totales y las cifras de cada tipo de excepción); (2) en los archivos se
// buscan huellas (ids, apellidos, detalles de cierres y motivos) de la otra academia; el encabezado dice la academia y quien genera el archivo, que no cuentan como filas; (3) el cuerpo «igual que un id que no existe» se compara sin
// `generadoEn`; (4) las dos lecturas del reporte de un filtro de B son iguales a las de un filtro inventado, sin repetir el id de B.

const sinGenerado = (cuerpo: Objeto | null): Objeto => {
  const copia = { ...(cuerpo as Objeto) };
  delete copia['generadoEn'];
  return copia;
};

const cifrasDe = (m: Academia034b) => ({
  particulares: cifrasDeR10(m.particulares),
  ocupacion: totalesDeR11(m.ocupacion),
  excepciones: totalesDeR13(m.excepciones),
  cierres: totalesDeR15(m.cierres),
});

describe('R10, R11, R13 y R15: cada academia ve solo lo suyo (criterio 5)', () => {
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
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const json = (reporte: ReporteDe034b, cookie: string, consulta = consultaDe034b(reporte)) =>
    ctx.http.get(rutaDe034b(reporte, undefined, consulta), cookie);
  const ajenas = (propia: Academia034b, otra: Academia034b): string[] =>
    otra.huellas.filter((h) => h !== otra.academiaId && !propia.huellas.includes(h));
  const textoDe = async (cuerpo: Buffer, formato: 'xlsx' | 'pdf'): Promise<string> =>
    formato === 'xlsx' ? textoDelLibro(await leerExcel(cuerpo)) : extraerTextoPdf(cuerpo).texto;

  it('la premisa: las cifras de B son distintas de cero y de las de A en los cuatro reportes', () => {
    const deA = cifrasDe(s.A);
    const deB = cifrasDe(s.B);

    for (const cifra of ['generadas', 'cobradas', 'realizadas', 'canceladas'] as const) {
      expect(deB.particulares[cifra], `R10 B ${cifra}`).toBeGreaterThan(0);
      expect(deB.particulares[cifra], `R10 B ${cifra} distinta de A`).not.toBe(deA.particulares[cifra]);
    }
    expect(deB.particulares.montoCobrado).not.toBe(deA.particulares.montoCobrado);
    for (const cifra of ['horas', 'cupo', 'ocupados', 'libres'] as const) {
      expect(deB.ocupacion[cifra], `R11 B ${cifra}`).toBeGreaterThan(0);
      expect(deB.ocupacion[cifra], `R11 B ${cifra} distinta de A`).not.toBe(deA.ocupacion[cifra]);
    }
    for (const tipo of ['RECUPERABLE', 'RECUPERACION', 'FUERA_HORARIO', 'AJUSTE_MONTO'] as const) {
      expect(deB.excepciones[tipo], `R13 B ${tipo}`).toBeGreaterThan(0);
      expect(deB.excepciones[tipo], `R13 B ${tipo} distinta de A`).not.toBe(deA.excepciones[tipo]);
    }
    for (const cifra of ['cierres', 'anulados', 'clasesAfectadas', 'conRecuperacion', 'sinRecuperacion'] as const) {
      expect(deB.cierres[cifra], `R15 B ${cifra}`).toBeGreaterThan(0);
      expect(deB.cierres[cifra], `R15 B ${cifra} distinta de A`).not.toBe(deA.cierres[cifra]);
    }
  });

  it.each(REPORTES_034B)(
    'criterio 5: «%s» de AD trae solo las filas, las cifras y los totales de A, y el de ADB solo los de B (la misma consulta), sin ninguna huella de la otra academia',
    async (reporte) => {
      const deA = await json(reporte, cookies.admin);
      const deB = await json(reporte, cookies.adminB);

      expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
      comprobarReporte034b(reporte, deA.body as Objeto, s.A, MES_034, `${reporte} de AD`);
      expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
      comprobarReporte034b(reporte, deB.body as Objeto, s.B, MES_034, `${reporte} de ADB`);
      for (const huella of ajenas(s.A, s.B))
        expect(deA.texto, `una huella de B (${huella}) en ${reporte} de AD`).not.toContain(huella);
      for (const huella of ajenas(s.B, s.A))
        expect(deB.texto, `una huella de A (${huella}) en ${reporte} de ADB`).not.toContain(huella);
    },
  );

  it('criterio 5: los filtros de R10 (entrenador, estado) y de R11 (día, hora) se aplican dentro de la academia: el administrador de B filtra sus propios entrenadores y horas', async () => {
    const bernardo = s.B.particulares.find((p) => p.entrenador.nombres === 'Bernardo');
    expect(bernardo, 'premisa: Bernardo tiene clases particulares en B').toBeDefined();
    const idDeBernardo = s.base.B.clases['b1']!.entrenadorId;

    const deBernardo = await json(R10, cookies.adminB, `${consultaDe034b(R10)}&entrenadorId=${idDeBernardo}`);
    const pagadas = await json(R10, cookies.adminB, `${consultaDe034b(R10)}&estado=PAGADA`);
    const lunesDeB = await json(R11, cookies.adminB, 'diaSemana=1');

    expect(deBernardo.status, deBernardo.texto.slice(0, 300)).toBe(200);
    expect(
      (deBernardo.body?.['clases'] as Objeto[]).map((c) => (c['entrenador'] as Objeto)['nombres']),
      'solo las clases de Bernardo',
    ).toEqual(s.B.particulares.filter((p) => p.entrenador.nombres === 'Bernardo').map(() => 'Bernardo'));
    expect(pagadas.status, pagadas.texto.slice(0, 300)).toBe(200);
    expect(
      (pagadas.body?.['clases'] as Objeto[]).map((c) => c['estado']),
      'solo las pagadas',
    ).toEqual(s.B.particulares.filter((p) => p.estado === 'PAGADA').map(() => 'PAGADA'));
    expect(lunesDeB.status, lunesDeB.texto.slice(0, 300)).toBe(200);
    expect(lunesDeB.body?.['horas'], 'solo el lunes de B').toEqual(
      s.B.ocupacion.filter((o) => o.diaSemana === 1).map(filaDeR11Json),
    );
  });

  it.each(REPORTES_034B)(
    'criterio 5: los archivos (Excel y PDF) de «%s» de AD no llevan nada de B y los de ADB nada de A, salvo la academia y quien genera el archivo',
    async (reporte) => {
      const casos: [string, Academia034b, Academia034b, string[]][] = [
        [cookies.admin, s.A, s.B, ['Rosa', 'Alvarez', 'Academia A']],
        [cookies.adminB, s.B, s.A, ['Elena', 'Espinoza', 'Academia B']],
      ];
      for (const [cookie, propia, ajena, quien] of casos) {
        for (const formato of ['xlsx', 'pdf'] as const) {
          const respuesta = await ctx.http.get(rutaDe034b(reporte, formato, consultaDe034b(reporte)), cookie);

          expect(respuesta.status, `${reporte}.${formato}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
          const texto = await textoDe(respuesta.cuerpo, formato);
          for (const huella of ajenas(propia, ajena).filter((h) => !quien.includes(h)))
            expect(texto, `una huella (${huella}) en ${reporte}.${formato}`).not.toContain(huella);
        }
      }
    },
  );

  it('criterio 5: un entrenadorId, un claseId o un nivel de otra academia usado por AD da el reporte de A con ese filtro: sin filas y en cero, igual que un id que no existe, y sin repetir el id de B', async () => {
    const entrenadorDeB = s.base.B.clases['b1']!.entrenadorId;
    const claseDeB = s.base.B.clases['b1']!.id;
    const inventado = randomUUID();
    const casos: [ReporteDe034b, string, string][] = [
      [R10, `${consultaDe034b(R10)}&entrenadorId=${entrenadorDeB}`, `${consultaDe034b(R10)}&entrenadorId=${inventado}`],
    ];

    for (const [reporte, deB, inexistente] of casos) {
      const conIdDeB = await json(reporte, cookies.admin, deB);
      const conIdInventado = await json(reporte, cookies.admin, inexistente);

      for (const respuesta of [conIdDeB, conIdInventado]) {
        expect(respuesta.status, `${reporte}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
        comprobarEnCero034b(reporte, respuesta.body, `${reporte} con un filtro de otra academia`);
      }
      expect(sinGenerado(conIdDeB.body), `${reporte}: el id de B igual que uno inventado`).toEqual(
        sinGenerado(conIdInventado.body),
      );
      expect(conIdDeB.texto, 'no repite el id de B').not.toContain(entrenadorDeB);
      expect(conIdDeB.texto, 'no repite el id de B').not.toContain(claseDeB);
    }
    // R11 ya no filtra por clase ni por entrenador (038b, criterio 37): 400 sin repetir el id de B.
    for (const consulta of [`claseId=${claseDeB}`, `entrenadorId=${entrenadorDeB}`]) {
      const respuesta = await json(R11, cookies.admin, consulta);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(400);
      expect(respuesta.texto).not.toContain(claseDeB);
      expect(respuesta.texto).not.toContain(entrenadorDeB);
    }
  });

  it('criterio 5: agregar datos en B entre dos lecturas (una clase particular, una habilitación, un cierre y una matrícula en b1) no cambia nada de lo de AD en los cuatro reportes, y sí cambia lo de ADB', async () => {
    const antesA: Record<string, Objeto | null> = {};
    const antesB: Record<string, Objeto | null> = {};
    for (const reporte of REPORTES_034B) {
      antesA[reporte] = sinGenerado((await json(reporte, cookies.admin)).body);
      antesB[reporte] = sinGenerado((await json(reporte, cookies.adminB)).body);
    }

    await agregarEnB034b(e, s);
    const cambiaron: string[] = [];
    for (const reporte of REPORTES_034B) {
      const despuesA = await json(reporte, cookies.admin);
      const despuesB = await json(reporte, cookies.adminB);

      expect(sinGenerado(despuesA.body), `${reporte}: lo de AD no cambia`).toEqual(antesA[reporte]);
      comprobarReporte034b(reporte, despuesA.body as Objeto, s.A, MES_034, `${reporte} de AD con B cambiada`);
      if (JSON.stringify(sinGenerado(despuesB.body)) !== JSON.stringify(antesB[reporte])) cambiaron.push(reporte);
    }
    expect(cambiaron.sort(), 'lo de ADB sí cambia en los cuatro').toEqual([R10, R11, R13, R15].sort());
  });
});
