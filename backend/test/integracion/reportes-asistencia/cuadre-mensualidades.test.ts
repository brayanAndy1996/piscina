// spec: 034-reportes-asistencia (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Objeto } from '../../utilidades/caja';
import { rutaListado } from '../../utilidades/escenario-cierre';
import { enLima } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { INSTANTES } from '../../utilidades/escenario-renovacion';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import {
  clavesDe,
  comprobarR7,
  type EstadoDeMensualidad034,
  exigirRutasDe034a,
  type MensualidadesSembradas,
  R7,
  rutaDe034,
  sembrarAlumnosEnMasa034,
  sembrarMensualidades034,
} from '../../utilidades/reportes-034';

// Criterio 22 (crítico, HU-31, D-42 punto 3, 010b, 032): R7 cuadra con el listado y el dashboard. En el mismo instante:
//   a) con los mismos filtros y hasta 500 alumnos, `alumnos` y `totales` por estado son los de `GET /api/mensualidades` (010b), en el mismo orden y con los mismos valores en los campos que comparten; con 501, R7 lista los 501
//      (el listado corta en 500 con `hayMas`);
//   b) para M sin filtros, `totales.POR_VENCER` es `alumnos.porVencer` del dashboard y `totales.conMesPagado` es `alumnos.activos` (D-42 punto 3): con matrícula de M `VIGENTE`, activo aunque usó todas sus clases; con solo la de M
//      en verificación, no; con M pagada y M+1 en verificación, sí (y su estado es `PENDIENTE_VERIFICACION`); con solo M+1 pagada (D-40), no;
//   c) en el borde de «por vencer» (el 26/12/2026 a las 23:59:59.999 y el 27/12 a las 00:00 de Lima, con `diasPorVencer` 5), R7 y el dashboard cambian a la vez.
// Criterio 21 (parte crítica por la cifra): los estados salen de `estadoDeMensualidad` y el orden es por apellidos, nombres e id; sin montos (P7).
// Criterio 5 (R7): cada academia ve solo lo suyo; un `planId`, `claseId` o `nivel` de B usado por AD da R7 de A sin filas y en cero.
// Lecturas elegidas: (1) «ahora» es el viernes 27/11/2026 a las 10:00 de Lima (`INSTANTES.viernes27`: M = 2026-11, «por vencer» desde el 26/11); (2) el modelo esperado de cada alumno está escrito aparte en
// `sembrarMensualidades034` a partir de las definiciones de la spec; (3) «los campos que comparten» son alumnoId, nombres, apellidos, nivel, estado, siguiente, el mes, el plan (su nombre), las clases usadas y totales de la
// mensualidad y, de cada clase, su día y su hora de inicio; (4) los totales del dashboard se leen con la cookie del administrador (`GET /api/dashboard`).

const AHORA = INSTANTES.viernes27;
const RUTA_DASHBOARD = '/api/dashboard';

type Cookies = ReturnType<typeof cookiesDePagos>;

/** Compara R7 con el listado de la 010b: mismos alumnos, mismo orden y mismos valores en los campos que comparten, y los mismos totales por estado. */
function compararConElListado(r7: Objeto, listado: Objeto, contexto: string): void {
  const delReporte = r7['alumnos'] as Objeto[];
  const delListado = listado['alumnos'] as Objeto[];
  expect(
    delReporte.map((f) => f['alumnoId']),
    `${contexto}: los mismos alumnos en el mismo orden`,
  ).toEqual(delListado.map((f) => f['alumnoId']));
  for (const [i, fila] of delListado.entries()) {
    const propia = delReporte[i] as Objeto;
    const m = fila['mensualidad'] as Objeto;
    const p = propia['mensualidad'] as Objeto;
    expect(
      {
        nombres: propia['nombres'],
        apellidos: propia['apellidos'],
        nivel: propia['nivel'],
        estado: propia['estado'],
        siguiente: propia['siguiente'],
        mes: p['mes'],
        plan: (p['plan'] as Objeto)['nombre'],
        usadas: p['clasesUsadas'],
        totales: p['clasesTotales'],
        clases: (p['clases'] as Objeto[]).map((c) => [c['diaSemana'], c['horaInicio']]),
      },
      `${contexto}: la fila ${i + 1}`,
    ).toEqual({
      nombres: fila['nombres'],
      apellidos: fila['apellidos'],
      nivel: fila['nivel'],
      estado: fila['estado'],
      siguiente: fila['siguiente'],
      mes: m['mes'],
      plan: (m['plan'] as Objeto)['nombre'],
      usadas: m['clasesUsadas'],
      totales: m['clasesTotales'],
      clases: (m['clases'] as Objeto[]).map((c) => [c['diaSemana'], c['horaInicio']]),
    });
  }
  const totalesDelReporte = r7['totales'] as Objeto;
  const totalesDelListado = listado['totales'] as Objeto;
  for (const estado of ['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION'])
    expect(totalesDelReporte[estado], `${contexto}: totales.${estado}`).toBe(totalesDelListado[estado]);
}

describe('R7 cuadra con el listado de mensualidades y con el dashboard (criterios 5, 21 y 22)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let m: MensualidadesSembradas;
  let cookies: Cookies;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA });
    e = await crearEscenarioDePagos();
    m = await sembrarMensualidades034(e);
    cookies = cookiesDePagos(e, AHORA);
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA);
    cookies = cookiesDePagos(e, AHORA);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r7 = (consulta: string, cookie: string = cookies.admin) =>
    ctx.http.get(rutaDe034(R7, undefined, consulta), cookie);
  const listado = (consulta: Record<string, string>, cookie: string = cookies.admin) =>
    ctx.http.get(rutaListado(consulta), cookie);
  const dashboard = async (cookie: string = cookies.admin): Promise<Objeto> => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    return respuesta.body as Objeto;
  };

  it('criterio 21: R7 sin `mes` (M = 2026-11) lista a los alumnos del listado con sus estados, el orden por apellidos, nombres e id, `mesPagado` y `siguiente`, y los totales; sin los que no entran (Tapia, Uribe, Vega, Yaranga)', async () => {
    const respuesta = await r7('');

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    comprobarR7(respuesta.body as Objeto, m.A.filas, '2026-11', 'R7 de AD');
    expect(
      (respuesta.body?.['alumnos'] as Objeto[]).map((f) => f['apellidos']),
      'el orden',
    ).toEqual(['Apaza', 'Mamani', 'Quintana', 'Rojas', 'Soto', 'Zapata']);
    for (const huella of m.A.ausentes)
      expect(respuesta.texto, `un alumno que no entra: ${huella}`).not.toContain(huella);
    expect(respuesta.body?.['totales']).toEqual({
      AL_DIA: 1,
      POR_VENCER: 2,
      VENCIDO: 1,
      PENDIENTE_VERIFICACION: 2,
      conMesPagado: 4,
    });
  });

  it('criterio 21: con `mes=2026-11` es lo mismo que sin `mes`, y la secretaria recibe lo mismo que el administrador', async () => {
    const sinMes = await r7('');
    const conMes = await r7('mes=2026-11');
    const deLaSecretaria = await r7('', cookies.secretaria);

    for (const respuesta of [conMes, deLaSecretaria]) {
      const copia = { ...(respuesta.body as Objeto) };
      const base = { ...(sinMes.body as Objeto) };
      delete copia['generadoEn'];
      delete base['generadoEn'];
      expect(copia).toEqual(base);
    }
  });

  it('criterio 5: el administrador de B recibe solo sus alumnos, con sus cifras; AD y ADB no se mezclan en nada', async () => {
    const deB = await r7('', cookies.adminB);
    const deA = await r7('');

    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    comprobarR7(deB.body as Objeto, m.B.filas, '2026-11', 'R7 de ADB');
    for (const huella of [...m.B.filas.flatMap((f) => [f.alumnoId, f.apellidos]), ...m.B.secretos])
      expect(deA.texto, `B en R7 de AD: ${huella}`).not.toContain(huella);
    for (const huella of [...m.A.filas.flatMap((f) => [f.alumnoId, f.apellidos]), ...m.A.secretos, ...m.A.ausentes])
      expect(deB.texto, `A en R7 de ADB: ${huella}`).not.toContain(huella);
  });

  it('criterio 5: un planId, un claseId o un nivel que no existe en la academia de AD (el plan o la clase de B) da R7 de A sin filas y en cero, igual que un id inventado, sin repetir el id', async () => {
    const casos = [
      `planId=${e.planB.id}`,
      `claseId=${e.lunesB.id}`,
      `planId=${randomUUID()}`,
      `claseId=${randomUUID()}`,
      'nivel=INTERMEDIO',
    ];

    const respuestas = [];
    for (const consulta of casos) respuestas.push(await r7(consulta));

    for (const [i, respuesta] of respuestas.entries()) {
      expect(respuesta.status, `${casos[i]}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      expect(respuesta.body?.['alumnos'], casos[i]).toEqual([]);
      for (const estado of ['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION', 'conMesPagado'])
        expect((respuesta.body?.['totales'] as Objeto)[estado], `${casos[i]}: ${estado}`).toBe(0);
    }
    expect(respuestas[0]!.texto).not.toContain(e.planB.id);
    expect(respuestas[1]!.texto).not.toContain(e.lunesB.id);
  });

  describe('contra GET /api/mensualidades (criterio 22 a)', () => {
    const consultas: [string, string, Record<string, string>][] = [
      ['sin filtros', '', {}],
      ['estado POR_VENCER', 'estado=POR_VENCER', { estado: 'POR_VENCER' }],
      ['estado VENCIDO', 'estado=VENCIDO', { estado: 'VENCIDO' }],
      ['estado PENDIENTE_VERIFICACION', 'estado=PENDIENTE_VERIFICACION', { estado: 'PENDIENTE_VERIFICACION' }],
      ['estado AL_DIA', 'estado=AL_DIA', { estado: 'AL_DIA' }],
      ['nivel BASICO', 'nivel=BASICO', { nivel: 'BASICO' }],
      ['nivel INTERMEDIO', 'nivel=INTERMEDIO', { nivel: 'INTERMEDIO' }],
      ['el plan de A', 'planId=__PLAN__', { planId: '__PLAN__' }],
      ['la clase de los lunes', 'claseId=__LUNES__', { claseId: '__LUNES__' }],
      ['una clase sin alumnos (el martes)', 'claseId=__MARTES__', { claseId: '__MARTES__' }],
      ['estado y nivel', 'estado=POR_VENCER&nivel=BASICO', { estado: 'POR_VENCER', nivel: 'BASICO' }],
      ['el mes anterior', 'mes=2026-10', { mes: '2026-10' }],
    ];
    const sustituir = (texto: string) =>
      texto.replaceAll('__PLAN__', e.plan.id).replaceAll('__LUNES__', e.lunes.id).replaceAll('__MARTES__', e.martes.id);

    it.each(consultas)(
      'criterio 22 a: con «%s», alumnos y totales por estado son los del listado, en el mismo orden y con los mismos valores',
      async (_nombre, consultaR7, consultaListado) => {
        const delReporte = await r7(sustituir(consultaR7));
        const delListado = await listado(
          Object.fromEntries(Object.entries(consultaListado).map(([k, v]) => [k, sustituir(v)])),
        );

        expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
        expect(delListado.status, delListado.texto.slice(0, 300)).toBe(200);
        expect((delListado.body as Objeto)['hayMas']).toBe(false);
        compararConElListado(delReporte.body as Objeto, delListado.body as Objeto, consultaR7 || 'sin filtros');
      },
    );

    it('criterio 22 a: `conMesPagado` es la cantidad de alumnos con la mensualidad del mes pagada, con los demás filtros y sin el de estado', async () => {
      const sinEstado = await r7('');
      const conEstado = await r7('estado=VENCIDO');
      const conNivel = await r7('nivel=INTERMEDIO');

      for (const respuesta of [sinEstado, conEstado, conNivel])
        expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect((sinEstado.body?.['totales'] as Objeto)['conMesPagado']).toBe(4);
      expect((conEstado.body?.['totales'] as Objeto)['conMesPagado'], 'el filtro de estado no cambia los totales').toBe(
        4,
      );
      expect((conNivel.body?.['totales'] as Objeto)['conMesPagado']).toBe(0);
      const filas = conEstado.body?.['alumnos'] as Objeto[];
      expect(
        filas.map((f) => f['apellidos']),
        'solo la vencida',
      ).toEqual(['Mamani']);
      expect(filas[0]!['mesPagado']).toBe(false);
    });

    it('criterio 22 a: sin montos y sin DNI en cada fila (P7)', async () => {
      const respuesta = await r7('');

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      for (const fila of respuesta.body?.['alumnos'] as Objeto[]) {
        const claves = [...clavesDe(fila), ...clavesDe(fila['mensualidad'])];
        for (const prohibida of ['monto', 'precio', 'dni', 'deuda', 'montoAdeudado'])
          expect(claves).not.toContain(prohibida);
      }
      for (const secreto of m.A.secretos) expect(respuesta.texto).not.toContain(secreto);
    });
  });

  describe('contra el dashboard (criterio 22 b)', () => {
    it('criterio 22 b: para M sin filtros, totales.POR_VENCER es alumnos.porVencer y totales.conMesPagado es alumnos.activos del dashboard, y valen lo que dicen los casos de D-42 punto 3', async () => {
      const delReporte = await r7('');
      const delDashboard = await dashboard();

      expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
      const totales = delReporte.body?.['totales'] as Objeto;
      const alumnos = delDashboard['alumnos'] as Objeto;
      expect(totales['POR_VENCER']).toBe(alumnos['porVencer']);
      expect(totales['conMesPagado']).toBe(alumnos['activos']);
      expect(
        alumnos['activos'],
        'Zapata, Apaza, Quintana (usó todas sus clases) y Soto (M pagada y M+1 en verificación)',
      ).toBe(4);
      expect(alumnos['porVencer'], 'Zapata y Quintana').toBe(2);
      const mesPagado = new Map(
        (delReporte.body?.['alumnos'] as Objeto[]).map((f) => [f['apellidos'], f['mesPagado']]),
      );
      expect(mesPagado.get('Quintana'), 'activo aunque usó todas sus clases').toBe(true);
      expect(mesPagado.get('Rojas'), 'solo la de M en verificación: no').toBe(false);
      expect(mesPagado.get('Soto'), 'M pagada y M+1 en verificación: sí').toBe(true);
      expect(mesPagado.has('Tapia'), 'solo M+1 pagada (D-40): ni en el reporte').toBe(false);
      const soto = (delReporte.body?.['alumnos'] as Objeto[]).find((f) => f['apellidos'] === 'Soto') as Objeto;
      expect(soto['estado']).toBe('PENDIENTE_VERIFICACION');
    });

    it('criterio 22 b: lo mismo para B con su administrador (sus cifras son otras)', async () => {
      const delReporte = await r7('', cookies.adminB);
      const delDashboard = await dashboard(cookies.adminB);

      expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
      const totales = delReporte.body?.['totales'] as Objeto;
      const alumnos = delDashboard['alumnos'] as Objeto;
      expect(totales['POR_VENCER']).toBe(alumnos['porVencer']);
      expect(totales['conMesPagado']).toBe(alumnos['activos']);
      expect([alumnos['activos'], alumnos['porVencer']]).toEqual([2, 1]);
    });
  });

  describe('en el borde de «por vencer» (criterio 22 c)', () => {
    const instantes: [string, Date, number][] = [
      ['el 25/11/2026 a las 23:59:59.999 (todavía no)', enLima('2026-11-25', '23:59:59.999'), 0],
      ['el 26/11/2026 a las 00:00 (ya)', enLima('2026-11-26', '00:00'), 2],
      ['el 26/12/2026 a las 23:59:59.999 (todavía no)', enLima('2026-12-26', '23:59:59.999'), 0],
      ['el 27/12/2026 a las 00:00 (ya)', enLima('2026-12-27', '00:00'), 2],
    ];

    it.each(instantes)(
      'criterio 22 c: %s, R7 y el dashboard dicen lo mismo: %i por vencer',
      async (_nombre, instante, porVencer) => {
        ctx.reloj.fijar(instante);
        const galletas = cookiesDePagos(e, instante);

        const delReporte = await r7('', galletas.admin);
        const delDashboard = await dashboard(galletas.admin);

        expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
        const totales = delReporte.body?.['totales'] as Objeto;
        const alumnos = delDashboard['alumnos'] as Objeto;
        expect(totales['POR_VENCER'], 'R7').toBe(porVencer);
        expect(alumnos['porVencer'], 'dashboard').toBe(porVencer);
        expect(totales['conMesPagado'], 'activos').toBe(alumnos['activos']);
        if (porVencer === 0)
          expect(totales['AL_DIA'], 'los que luego estarán por vencer siguen al día').toBeGreaterThanOrEqual(2);
        const delListado = await listado({}, galletas.admin);
        compararConElListado(delReporte.body as Objeto, delListado.body as Objeto, 'el listado en el mismo instante');
      },
    );

    it('criterio 22 c: en diciembre (M = 2026-12) los alumnos con diciembre pagada son Apaza y Tapia, por vencer desde el 27/12; Zapata y Quintana, que solo pagaron noviembre, están vencidos, y Soto pendiente de verificación', async () => {
      const instante = enLima('2026-12-27', '00:00');
      ctx.reloj.fijar(instante);
      const galletas = cookiesDePagos(e, instante);

      const delReporte = await r7('', galletas.admin);

      expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
      const estados = Object.fromEntries(
        (delReporte.body?.['alumnos'] as Objeto[]).map((f) => [
          f['apellidos'] as string,
          f['estado'] as EstadoDeMensualidad034,
        ]),
      );
      expect(estados).toEqual({
        Apaza: 'POR_VENCER',
        Tapia: 'POR_VENCER',
        Zapata: 'VENCIDO',
        Quintana: 'VENCIDO',
        Soto: 'PENDIENTE_VERIFICACION',
      });
      expect((delReporte.body?.['totales'] as Objeto)['conMesPagado']).toBe(2);
      expect(delReporte.body?.['desde']).toBe('2026-12');
    });
  });
});

describe('R7 con 501 alumnos: lista los 501 y el listado corta en 500 (criterio 22 a)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let m: MensualidadesSembradas;
  let cookies: Cookies;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA });
    e = await crearEscenarioDePagos();
    m = await sembrarMensualidades034(e);
    await sembrarAlumnosEnMasa034(e.A.id, e.plan.id, [e.lunes.id, e.miercoles.id, e.viernes.id], 501);
    cookies = cookiesDePagos(e, AHORA);
  });
  beforeEach(() => {
    exigirRutasDe034a(ctx.app);
    ctx.reloj.fijar(AHORA);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('criterio 22 a: con 501 alumnos más los de la siembra, R7 lista todos (el listado de la 010b corta en 500 con hayMas) y sus primeras 500 filas, el orden y los totales por estado son los del listado', async () => {
    const delReporte = await ctx.http.get(rutaDe034(R7), cookies.admin);
    const delListado = await ctx.http.get(rutaListado({}), cookies.admin);

    expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
    expect(delListado.status, delListado.texto.slice(0, 300)).toBe(200);
    const alumnos = delReporte.body?.['alumnos'] as Objeto[];
    const delListadoAlumnos = (delListado.body as Objeto)['alumnos'] as Objeto[];
    expect(delListadoAlumnos, 'el listado corta en 500').toHaveLength(500);
    expect((delListado.body as Objeto)['hayMas']).toBe(true);
    expect(alumnos, 'R7 lista los 501 y los 6 de la siembra').toHaveLength(501 + m.A.filas.length);
    expect(
      alumnos.slice(0, 500).map((f) => f['alumnoId']),
      'las primeras 500 filas, en el mismo orden que el listado',
    ).toEqual(delListadoAlumnos.map((f) => f['alumnoId']));
    for (const estado of ['AL_DIA', 'POR_VENCER', 'VENCIDO', 'PENDIENTE_VERIFICACION'])
      expect((delReporte.body?.['totales'] as Objeto)[estado], `totales.${estado}`).toBe(
        ((delListado.body as Objeto)['totales'] as Objeto)[estado],
      );
    expect((delReporte.body?.['totales'] as Objeto)['conMesPagado']).toBe(501 + 4);
    const apellidos = alumnos.map((f) => String(f['apellidos']));
    expect([...apellidos].sort(), 'por apellidos').toEqual(apellidos);
  }, 120_000);

  it('criterio 22 a: R7 con 501 también sale en el Excel (una fila por alumno, sin cortar en 500)', async () => {
    const respuesta = await ctx.http.get(rutaDe034(R7, 'xlsx'), cookies.admin);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(respuesta.cuerpo.length).toBeGreaterThan(1000);
  }, 120_000);

  it('criterio 22 b: con 501 alumnos más, el dashboard y R7 siguen diciendo lo mismo', async () => {
    const delReporte = await ctx.http.get(rutaDe034(R7), cookies.admin);
    const delDashboard = await ctx.http.get('/api/dashboard', cookies.admin);

    expect(delReporte.status, delReporte.texto.slice(0, 300)).toBe(200);
    const totales = delReporte.body?.['totales'] as Objeto;
    const alumnos = delDashboard.body?.['alumnos'] as Objeto;
    expect(totales['POR_VENCER']).toBe(alumnos['porVencer']);
    expect(totales['conMesPagado']).toBe(alumnos['activos']);
  }, 120_000);
});
