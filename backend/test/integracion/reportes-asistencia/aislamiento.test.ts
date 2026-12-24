// spec: 034-reportes-asistencia (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 36; D-43 punto 9, aprobada por Bryan el 22/12/2026): la utilidad de R4 pide las filas por hora (aquí `null`: la premisa solo mira cantidades).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import { type AppReportes, crearAppReportes, leerExcel, textoDelLibro } from '../../utilidades/reportes';
import {
  agregarAsistenciaEnB,
  AHORA_034,
  comprobarR4,
  comprobarR4EnCero,
  comprobarR5,
  exigirRutasDe034a,
  type Academia034,
  OPCIONES_034,
  R4,
  R5,
  rutaDe034,
  sembrar034,
  type Sembrado034,
  sesionesEsperadas,
  totalesDeR4,
} from '../../utilidades/reportes-034';

// Criterio 5 (crítico, D-23) para R4 y R5: cada academia ve solo lo suyo. Con A y B sembradas de modo que cada cifra de B sea distinta de cero y de la de A (asistencias de los cuatro tipos, faltas, una clase particular, una
// recuperación agendada, cierres con recuperación), AD recibe solo cifras y filas de A y ADB solo las de B, en JSON y en los archivos. Un `claseId`, `entrenadorId` o `planId` de B usado por AD da el reporte de A con ese filtro: sin
// filas y en cero, igual que un id que no existe. Un `alumnoId` de B en R5 responde lo mismo que uno que no existe (criterio 8, en `alumno-propio.test.ts`). Agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD.
// Lecturas elegidas: (1) R4 se compara con el modelo de referencia de `reportes-034.ts` (sesiones, por clase y totales, calculados aparte de lo sembrado); (2) R7 se prueba en `cuadre-mensualidades.test.ts`, que siembra las mensualidades;
// (3) en los archivos se buscan huellas (ids, nombres y DNI de la otra academia); el encabezado dice la academia y quien genera el archivo, que no cuentan como filas; (4) el cuerpo «igual que un id que no existe» se compara
// sin `generadoEn`.

const RANGO = { desde: '2026-10-01', hasta: '2026-11-11' };
const sinGenerado = (cuerpo: Objeto | null): Objeto => {
  const copia = { ...(cuerpo as Objeto) };
  delete copia['generadoEn'];
  return copia;
};

describe('R4 y R5: cada academia ve solo lo suyo (criterio 5)', () => {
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
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r4 = (cookie: string, consulta = 'desde=2026-10-01&hasta=2026-11-11') =>
    ctx.http.get(rutaDe034(R4, undefined, consulta), cookie);
  const nombresDe = (m: Academia034): string[] => [
    ...Object.values(m.alumnos).flatMap((a) => [a.nombres, a.apellidos]),
    ...Object.values(m.clases).flatMap((c) => [c.entrenador.nombres, c.entrenador.apellidos]),
  ];

  it('la premisa: las cifras de B son distintas de cero y de las de A', () => {
    const deA = totalesDeR4(sesionesEsperadas(s.A, RANGO), null);
    const deB = totalesDeR4(sesionesEsperadas(s.B, RANGO), null);

    for (const cifra of [
      'sesiones',
      'asistentes',
      'puntuales',
      'tardes',
      'deOtroHorario',
      'recuperando',
      'faltas',
    ] as const) {
      expect(deB[cifra], `B ${cifra}`).toBeGreaterThan(0);
      expect(deB[cifra], `B ${cifra} distinta de A`).not.toBe(deA[cifra]);
    }
  });

  it('criterio 5: AD recibe solo las sesiones, las clases y los totales de A, y ADB solo los de B (el mismo reporte, la misma consulta)', async () => {
    const deA = await r4(cookies.admin);
    const deB = await r4(cookies.adminB);

    expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
    comprobarR4(deA.body as Objeto, s.A, RANGO, 'TODO', 'R4 de AD');
    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    comprobarR4(deB.body as Objeto, s.B, RANGO, 'TODO', 'R4 de ADB');
    for (const huella of s.B.huellas.filter((h) => h !== e.B.id))
      expect(deA.texto, `una huella de B (${huella}) en R4 de AD`).not.toContain(huella);
    for (const huella of s.A.huellas.filter((h) => h !== e.A.id))
      expect(deB.texto, `una huella de A (${huella}) en R4 de ADB`).not.toContain(huella);
  });

  it('criterio 5: la secretaria de A recibe lo mismo que AD, y la de B solo lo de B', async () => {
    const deS = await r4(cookies.secretaria);
    const deSB = await r4(cookies.secretariaB);

    comprobarR4(deS.body as Objeto, s.A, RANGO, 'TODO', 'R4 de S');
    comprobarR4(deSB.body as Objeto, s.B, RANGO, 'TODO', 'R4 de SB');
  });

  it('criterio 5: R5 de un alumno de A solo trae a ese alumno y R5 de uno de B (leído por ADB) solo al suyo', async () => {
    const al1 = s.A.alumnos['AL1']!;
    const bl1 = s.B.alumnos['BL1']!;

    const deA = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${al1.id}&desde=2026-10&hasta=2026-11`),
      cookies.admin,
    );
    const deB = await ctx.http.get(
      rutaDe034(R5, undefined, `alumnoId=${bl1.id}&desde=2026-10&hasta=2026-11`),
      cookies.adminB,
    );

    expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
    comprobarR5(deA.body as Objeto, s.A, 'AL1', '2026-10', '2026-11', 'R5 de AL1');
    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    comprobarR5(deB.body as Objeto, s.B, 'BL1', '2026-10', '2026-11', 'R5 de BL1');
    for (const huella of [...s.B.huellas.filter((h) => h !== e.B.id), ...nombresDe(s.B)])
      expect(deA.texto, `una huella de B (${huella}) en R5 de AD`).not.toContain(huella);
    for (const huella of [...s.A.huellas.filter((h) => h !== e.A.id), ...nombresDe(s.A)])
      expect(deB.texto, `una huella de A (${huella}) en R5 de ADB`).not.toContain(huella);
  });

  it('criterio 5: los archivos (Excel y PDF) de R4 de AD no llevan nada de B y los de ADB nada de A, salvo la academia y quien genera el archivo', async () => {
    const casos: [string, Academia034, Academia034, string[]][] = [
      [cookies.admin, s.A, s.B, ['Rosa', 'Alvarez', 'Academia A']],
      [cookies.adminB, s.B, s.A, ['Elena', 'Espinoza', 'Academia B']],
    ];
    for (const [cookie, propia, ajena, quien] of casos) {
      for (const formato of ['xlsx', 'pdf'] as const) {
        const respuesta = await ctx.http.get(rutaDe034(R4, formato, 'desde=2026-10-01&hasta=2026-11-11'), cookie);

        expect(respuesta.status, `${propia.nombreCorto}.${formato}: ${respuesta.texto.slice(0, 200)}`).toBe(200);
        const texto =
          formato === 'xlsx'
            ? textoDelLibro(await leerExcel(respuesta.cuerpo))
            : extraerTextoPdf(respuesta.cuerpo).texto;
        for (const huella of [...ajena.huellas, ...nombresDe(ajena)].filter((h) => !quien.includes(h)))
          expect(texto, `una huella (${huella}) en ${propia.nombreCorto}.${formato}`).not.toContain(huella);
      }
    }
  });

  it('criterio 5: un claseId, un entrenadorId o un nivel de otra academia usado por AD da el reporte de A con ese filtro: sin sesiones y en cero, igual que un id que no existe, y sin repetir el id', async () => {
    const claseDeB = s.B.clases['b1']!.id;
    const entrenadorDeB = s.B.clases['b1']!.entrenadorId;
    const inventado = randomUUID();

    const conClaseDeB = await r4(cookies.admin, `${'desde=2026-10-01&hasta=2026-11-11'}&claseId=${claseDeB}`);
    const conClaseInexistente = await r4(cookies.admin, `${'desde=2026-10-01&hasta=2026-11-11'}&claseId=${inventado}`);
    const conEntrenadorDeB = await r4(
      cookies.admin,
      `${'desde=2026-10-01&hasta=2026-11-11'}&entrenadorId=${entrenadorDeB}`,
    );
    const conEntrenadorInexistente = await r4(
      cookies.admin,
      `${'desde=2026-10-01&hasta=2026-11-11'}&entrenadorId=${inventado}`,
    );

    for (const respuesta of [conClaseDeB, conClaseInexistente, conEntrenadorDeB, conEntrenadorInexistente]) {
      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      comprobarR4EnCero(respuesta.body, 'R4 con un filtro de otra academia');
    }
    expect(sinGenerado(conClaseDeB.body), 'la clase de B igual que una inventada').toEqual(
      sinGenerado(conClaseInexistente.body),
    );
    expect(sinGenerado(conEntrenadorDeB.body), 'el entrenador de B igual que uno inventado').toEqual(
      sinGenerado(conEntrenadorInexistente.body),
    );
    expect(conClaseDeB.texto, 'no repite el id de B').not.toContain(claseDeB);
    expect(conEntrenadorDeB.texto, 'no repite el id de B').not.toContain(entrenadorDeB);
  });

  it('criterio 5: agregar datos en B entre dos lecturas de AD no cambia nada de lo de AD (y sí cambia lo de ADB)', async () => {
    const antesA = await r4(cookies.admin);
    const antesB = await r4(cookies.adminB);

    await agregarAsistenciaEnB(e, s);
    const despuesA = await r4(cookies.admin);
    const despuesB = await r4(cookies.adminB);

    expect(sinGenerado(despuesA.body), 'lo de AD no cambia').toEqual(sinGenerado(antesA.body));
    expect(sinGenerado(despuesB.body), 'lo de ADB sí cambia').not.toEqual(sinGenerado(antesB.body));
    comprobarR4(despuesB.body as Objeto, s.B, RANGO, 'TODO', 'R4 de ADB con la asistencia nueva');
    comprobarR4(despuesA.body as Objeto, s.A, RANGO, 'TODO', 'R4 de AD con B cambiada');
  });

  it('criterio 5: las opciones de AD traen solo las clases, los entrenadores y los planes de A, y las de ADB solo los de B', async () => {
    const deA = await ctx.http.get(rutaDe034(OPCIONES_034), cookies.admin);
    const deB = await ctx.http.get(rutaDe034(OPCIONES_034), cookies.adminB);

    expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    for (const huella of [...s.B.huellas, e.planB.id])
      expect(deA.texto, `B en las opciones de AD: ${huella}`).not.toContain(huella);
    for (const huella of [...s.A.huellas, e.plan.id])
      expect(deB.texto, `A en las opciones de ADB: ${huella}`).not.toContain(huella);
    expect((deB.body?.['planes'] as Objeto[]).map((p) => p['id'])).toEqual([e.planB.id]);
  });
});
