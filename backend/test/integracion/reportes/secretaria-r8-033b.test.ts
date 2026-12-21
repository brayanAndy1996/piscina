// spec: 033-reportes-dinero (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { extraerTextoPdf } from '../../utilidades/pdf';
import {
  type AppReportes,
  AHORA_033,
  crearAppReportes,
  cuerpoJson,
  leerExcel,
  rutaDe,
  textoDelLibro,
} from '../../utilidades/reportes';
import {
  comprobarExcelDeR8,
  comprobarR8,
  exigirRutasDe033b,
  RANGO_DE_DIAS_033B,
  sembrar033b,
  type Sembrado033b,
} from '../../utilidades/reportes-033b';

// Criterio 8 (crítico; 2.1, D-42 punto 2; P1): R8 para la secretaria. S ve todos los pagos `PENDIENTE_VERIFICACION` de la academia (los mismos que ya ve en su bandeja) y solo los `RECHAZADO` que rechazó ella
// (`verificado_por` = S). Los rechazados por S2 o por AD no aparecen ni suman, en JSON ni en los archivos. AD ve todos.
// Lecturas elegidas: (1) A tiene tres pendientes (uno fuera del rango) y tres rechazados: `RA1` por S, `RA2` por S2 y `RA3` por AD (cada uno con un alumno y un motivo reconocibles); (2) lo que debe recibir cada
// lector es el modelo de referencia de `utilidades/reportes-033b.ts` (en céntimos enteros, calculado aparte de lo sembrado); (3) los archivos se leen con el generador real (el Excel con `exceljs` y el PDF con la
// utilidad de la 006b) y se comprueba, además de lo que traen, lo que no traen; (4) con `estado` no se mira `totales`: la spec no dice si cuentan lo filtrado.

describe('R8 para la secretaria: todos los pendientes y solo sus rechazados (criterio 8)', () => {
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
    ctx.reiniciarContadores();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const rango = { desde: '2026-11-01', hasta: '2026-11-11' };
  const ruta = (formato?: 'xlsx' | 'pdf', extra = '') =>
    rutaDe('pagos-yape-transferencia', formato, `${RANGO_DE_DIAS_033B}${extra}`);
  const motivos = {
    suyo: 'Imagen borrosa de S',
    deS2: 'Operacion no figura S2',
    deAD: 'Monto no coincide AD',
  };
  const alumnos = {
    pendientes: ['Alicia', 'Pendiente Uno', 'Bruno', 'Pendiente Dos'],
    suyo: ['Diana', 'Rechazada Suya'],
    deS2: ['Esteban', 'Rechazada Ajena'],
    deAD: ['Fabricio', 'Rechazada Admin'],
  };

  it('el escenario es válido: A tiene tres pendientes (uno fuera del rango) y tres rechazados, uno por S, uno por S2 y uno por AD', () => {
    const porClave = Object.fromEntries(sembrado.A.pagos.map((p) => [p.clave, p]));

    expect(Object.keys(porClave).sort()).toEqual(['PA0', 'PA1', 'PA2', 'RA1', 'RA2', 'RA3']);
    expect(porClave['RA1']?.rechazadoPor?.id).toBe(e.secretariaA.id);
    expect(porClave['RA2']?.rechazadoPor?.id).toBe(e.secretariaA2.id);
    expect(porClave['RA3']?.rechazadoPor?.id).toBe(e.adminA.id);
    expect(porClave['PA0']?.enviadoEn.toISOString().slice(0, 10)).toBe('2026-10-20');
  });

  it('criterio 8: S recibe los dos pendientes del rango (sin importar quién los verificará) y solo el rechazado que rechazó ella, con alcance SU_CAJA y los totales de lo que ve', async () => {
    const respuesta = await ctx.http.get(ruta(), cookies.secretaria);

    const cuerpo = cuerpoJson(respuesta);
    comprobarR8(cuerpo, sembrado.A, { ...rango, lectorId: e.secretariaA.id }, 'SU_CAJA');
    const claves = (cuerpo['pagos'] as Objeto[]).map((pago) => (pago['persona'] as Objeto)['apellidos']);
    expect(claves).toEqual(['Pendiente Uno', 'Rechazada Suya', 'Pendiente Dos']);
    expect(cuerpo['totales']).toEqual({
      pendientes: { cantidad: 2, monto: '97.00' },
      rechazados: { cantidad: 1, monto: '61.00' },
    });
  });

  it('criterio 8: los rechazados por S2 y por AD no aparecen ni suman en lo que lee S: ni su alumno, ni su motivo, ni su monto, ni quién los rechazó', async () => {
    const respuesta = await ctx.http.get(ruta(), cookies.secretaria);

    cuerpoJson(respuesta);
    for (const ajeno of [...alumnos.deS2, ...alumnos.deAD, motivos.deS2, motivos.deAD, '62.00', '63.00', '125.00'])
      expect(respuesta.texto, `lo ajeno: «${ajeno}»`).not.toContain(ajeno);
    expect(respuesta.texto).not.toContain('Huaman');
    expect(respuesta.texto).not.toContain('Alvarez');
    expect(respuesta.texto).toContain(motivos.suyo);
  });

  it('criterio 8: AD recibe todos los pendientes y todos los rechazados del rango, con alcance TODO, y cada rechazado dice quién lo rechazó', async () => {
    const respuesta = await ctx.http.get(ruta(), cookies.admin);

    const cuerpo = cuerpoJson(respuesta);
    comprobarR8(cuerpo, sembrado.A, rango, 'TODO');
    expect((cuerpo['pagos'] as Objeto[]).map((pago) => (pago['persona'] as Objeto)['apellidos'])).toEqual([
      'Pendiente Uno',
      'Rechazada Suya',
      'Rechazada Ajena',
      'Pendiente Dos',
      'Rechazada Admin',
    ]);
    expect(cuerpo['totales']).toEqual({
      pendientes: { cantidad: 2, monto: '97.00' },
      rechazados: { cantidad: 3, monto: '186.00' },
    });
  });

  it('criterio 8: la segunda secretaria ve los mismos pendientes y solo el rechazado que rechazó ella', async () => {
    const respuesta = await ctx.http.get(ruta(), cookies.secretaria2);

    const cuerpo = cuerpoJson(respuesta);
    comprobarR8(cuerpo, sembrado.A, { ...rango, lectorId: e.secretariaA2.id }, 'SU_CAJA');
    expect((cuerpo['pagos'] as Objeto[]).map((pago) => (pago['persona'] as Objeto)['apellidos'])).toEqual([
      'Pendiente Uno',
      'Rechazada Ajena',
      'Pendiente Dos',
    ]);
    for (const ajeno of [...alumnos.suyo, ...alumnos.deAD, motivos.suyo, motivos.deAD])
      expect(respuesta.texto, `lo ajeno: «${ajeno}»`).not.toContain(ajeno);
  });

  it('criterio 8: el filtro `estado` no abre lo que S no ve: con RECHAZADO recibe solo el suyo, con PENDIENTE_VERIFICACION los dos pendientes; AD recibe los tres rechazados', async () => {
    const rechazadosDeS = await ctx.http.get(ruta(undefined, '&estado=RECHAZADO'), cookies.secretaria);
    const pendientesDeS = await ctx.http.get(ruta(undefined, '&estado=PENDIENTE_VERIFICACION'), cookies.secretaria);
    const rechazadosDeAD = await ctx.http.get(ruta(undefined, '&estado=RECHAZADO'), cookies.admin);

    comprobarR8(
      cuerpoJson(rechazadosDeS),
      sembrado.A,
      { ...rango, estado: 'RECHAZADO', lectorId: e.secretariaA.id },
      'SU_CAJA',
    );
    comprobarR8(
      cuerpoJson(pendientesDeS),
      sembrado.A,
      { ...rango, estado: 'PENDIENTE_VERIFICACION', lectorId: e.secretariaA.id },
      'SU_CAJA',
    );
    comprobarR8(cuerpoJson(rechazadosDeAD), sembrado.A, { ...rango, estado: 'RECHAZADO' }, 'TODO');
    expect((rechazadosDeS.body?.['pagos'] as Objeto[]).length).toBe(1);
    expect((pendientesDeS.body?.['pagos'] as Objeto[]).length).toBe(2);
    expect((rechazadosDeAD.body?.['pagos'] as Objeto[]).length).toBe(3);
  });

  it('criterio 8: un rango que no cubre el envío de un rechazado propio no lo trae (el rechazo se ubica por el envío, no por el rechazo)', async () => {
    const respuesta = await ctx.http.get(
      rutaDe('pagos-yape-transferencia', undefined, 'desde=2026-11-07&hasta=2026-11-11'),
      cookies.secretaria,
    );

    comprobarR8(
      cuerpoJson(respuesta),
      sembrado.A,
      { desde: '2026-11-07', hasta: '2026-11-11', lectorId: e.secretariaA.id },
      'SU_CAJA',
    );
    expect((respuesta.body?.['pagos'] as Objeto[]).map((p) => (p['persona'] as Objeto)['apellidos'])).toEqual([
      'Pendiente Dos',
    ]);
  });

  it('criterio 8: el Excel de S coincide con su JSON y no trae al alumno, el motivo ni el monto de los rechazados de S2 y de AD; el de AD sí trae los tres', async () => {
    const json = cuerpoJson(await ctx.http.get(ruta(), cookies.secretaria));
    const deS = await ctx.http.get(ruta('xlsx'), cookies.secretaria);
    const deAD = await ctx.http.get(ruta('xlsx'), cookies.admin);
    const jsonDeAD = cuerpoJson(await ctx.http.get(ruta(), cookies.admin));

    expect(deS.status, deS.texto.slice(0, 200)).toBe(200);
    expect(deAD.status).toBe(200);
    const libroDeS = await leerExcel(deS.cuerpo);
    const libroDeAD = await leerExcel(deAD.cuerpo);
    comprobarExcelDeR8(libroDeS, json);
    comprobarExcelDeR8(libroDeAD, jsonDeAD);
    const textoDeS = textoDelLibro(libroDeS);
    const textoDeAD = textoDelLibro(libroDeAD);
    for (const ajeno of [...alumnos.deS2, ...alumnos.deAD, motivos.deS2, motivos.deAD])
      expect(textoDeS, `el Excel de S: «${ajeno}»`).not.toContain(ajeno);
    for (const propio of [...alumnos.pendientes, ...alumnos.suyo, motivos.suyo])
      expect(textoDeS, `el Excel de S: «${propio}»`).toContain(propio);
    for (const de of [...alumnos.deS2, ...alumnos.deAD, motivos.deS2, motivos.deAD])
      expect(textoDeAD, `el Excel de AD: «${de}»`).toContain(de);
  });

  it('criterio 8: el PDF de S no trae al alumno ni el motivo de los rechazados de S2 y de AD, y trae los pendientes y el rechazo propio; el de AD trae los tres', async () => {
    const deS = await ctx.http.get(ruta('pdf'), cookies.secretaria);
    const deAD = await ctx.http.get(ruta('pdf'), cookies.admin);

    expect(deS.status, deS.texto.slice(0, 200)).toBe(200);
    expect(deAD.status).toBe(200);
    const textoDeS = extraerTextoPdf(deS.cuerpo).texto;
    const textoDeAD = extraerTextoPdf(deAD.cuerpo).texto;
    for (const ajeno of [...alumnos.deS2, ...alumnos.deAD, motivos.deS2, motivos.deAD])
      expect(textoDeS, `el PDF de S: «${ajeno}»`).not.toContain(ajeno);
    for (const propio of [...alumnos.pendientes, ...alumnos.suyo, motivos.suyo])
      expect(textoDeS, `el PDF de S: «${propio}»`).toContain(propio);
    for (const de of [...alumnos.deS2, ...alumnos.deAD, motivos.deS2, motivos.deAD])
      expect(textoDeAD, `el PDF de AD: «${de}»`).toContain(de);
  });

  it('criterio 8: la secretaria de B recibe los pendientes y el rechazo propio de B y nada de A', async () => {
    const deB = await ctx.http.get(ruta(), cookies.secretariaB);

    const cuerpo = cuerpoJson(deB);
    comprobarR8(cuerpo, sembrado.B, { ...rango, lectorId: e.secretariaB.id }, 'SU_CAJA');
    for (const ajeno of [...alumnos.pendientes, ...alumnos.suyo, ...alumnos.deS2, ...alumnos.deAD])
      expect(deB.texto, `lo de A en R8 de B: «${ajeno}»`).not.toContain(ajeno);
  });
});
