// spec: 032-dashboard (pruebas protegidas)
// Actualizada por la 038b (spec 038-cupo-por-hora, criterio 35; D-43 punto 9, aprobada por Bryan el 22/12/2026): la ocupación del dashboard es por día y hora, sin clases ni entrenadores.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  agregarMovimientoEnB,
  AHORA_032,
  type AppDashboard,
  crearAppDashboard,
  type DashboardSembrado,
  exigirRutaDelDashboard,
  normalizarFechas,
  RUTA_DASHBOARD,
  sembrarDashboard,
} from '../../utilidades/dashboard';

// Criterio 4 (crítico, D-23): cada academia ve solo lo suyo. A y B se siembran de modo que cada cifra de B es distinta de cero y distinta de la de A (cajas de hoy y de otros días del mes con ingresos por los tres métodos,
// pagos por verificar, alumnos activos y por vencer, clases vigentes con ocupación): AD recibe exactamente las cifras de A y ADB las de B. La lista de clases de A no tiene ninguna clase de B, y el entrenador que se
// muestra siempre es de A. Agregar en B un cobro, un pago por verificar, una matrícula o una clase entre dos lecturas de AD no cambia nada de la respuesta de AD.
// Lecturas elegidas: (1) «exactamente las cifras» es la igualdad de toda la respuesta con lo sembrado (el orden de la lista de clases es el de la grilla: día, hora de inicio, nivel e id); (2) con «ahora» el viernes
// 27/11/2026 a las 10:00 de Lima y `diasPorVencer` = 5 (por defecto), «por vencer» empieza el 2026-11-26; (3) ninguna respuesta de A contiene un identificador, un nombre o un DNI de B, ni al revés.

describe('el dashboard de cada academia solo trae lo suyo (criterio 4)', () => {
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
    e = await crearEscenarioDePagos();
    sembrado = await sembrarDashboard(e);
    cookies = cookiesDePagos(e, AHORA_032);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  it('el escenario es válido: cada cifra de B es distinta de cero y distinta de la de A', () => {
    const { A, B } = sembrado;
    const montos = (m: { efectivo: string; yape: string; transferencia: string; total: string }): string[] => [
      m.efectivo,
      m.yape,
      m.transferencia,
      m.total,
    ];
    const cifras = (d: DashboardSembrado['A']): (string | number)[] => [
      ...montos(d.esperado.ingresos.dia),
      ...montos(d.esperado.ingresos.mes),
      d.esperado.alumnos.activos,
      d.esperado.alumnos.porVencer,
      d.esperado.pagosPorVerificar.cantidad,
      d.esperado.pagosPorVerificar.monto,
      d.esperado.pagosPorVerificar.masAntiguoEn,
      d.esperado.ocupacion.horas.length,
      Math.max(...d.esperado.ocupacion.horas.map((hora) => hora.ocupados)),
    ];
    const deA = cifras(A);
    const deB = cifras(B);
    deB.forEach((valor, i) => {
      expect(valor, `la cifra ${i} de B`).not.toBe(0);
      expect(valor, `la cifra ${i} de B`).not.toBe('0.00');
      expect(valor, `la cifra ${i} de B es igual a la de A`).not.toEqual(deA[i]);
    });
  });

  it('criterio 4: el administrador de A recibe exactamente las cifras de A, con las horas de A por día y hora', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(normalizarFechas(respuesta.body)).toEqual(sembrado.A.esperado);
  });

  it('criterio 4: el administrador de B recibe exactamente las cifras de B, con las horas de B', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.adminB);

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(normalizarFechas(respuesta.body)).toEqual(sembrado.B.esperado);
  });

  it('criterio 4: el segundo administrador de A ve exactamente lo mismo que el primero (la respuesta es de la academia, no de quien pide)', async () => {
    const primero = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
    const segundo = await ctx.http.get(RUTA_DASHBOARD, cookies.admin2);

    expect(segundo.status, segundo.texto).toBe(200);
    expect(segundo.body).toEqual(primero.body);
  });

  it('criterio 4: las horas de A no traen nada de B (una hora abierta solo en una academia no sale en la otra), y al revés', async () => {
    const deA = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
    const deB = await ctx.http.get(RUTA_DASHBOARD, cookies.adminB);

    const horas = (respuesta: typeof deA) =>
      new Set((respuesta.body?.['ocupacion'] as { horas: { horaInicio: string }[] }).horas.map((h) => h.horaInicio));
    expect([...horas(deA)].sort()).toEqual(['08:00', '17:00', '18:00']);
    expect([...horas(deB)]).toEqual(['18:00']);
  });

  it('criterio 4: ninguna respuesta contiene un identificador, un nombre o un DNI de la otra academia', async () => {
    const deA = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
    const deB = await ctx.http.get(RUTA_DASHBOARD, cookies.adminB);

    for (const huella of [...sembrado.B.datosPrivados, e.B.id, e.planB.id, 'Bernardo', 'Zavaleta'])
      expect(deA.texto, `una huella de B (${huella}) en el dashboard de A`).not.toContain(huella);
    for (const huella of [...sembrado.A.datosPrivados, e.A.id, e.plan.id, 'Mario', 'Teresa', 'Uribe'])
      expect(deB.texto, `una huella de A (${huella}) en el dashboard de B`).not.toContain(huella);
  });

  it('criterio 4: cambiar el identificador de la academia en la dirección no cambia lo que recibe el administrador de A (responde 400, nunca los datos de B)', async () => {
    for (const consulta of [`academiaId=${e.B.id}`, `academia_id=${e.B.id}`, 'academia=academia-b']) {
      const respuesta = await ctx.http.get(`${RUTA_DASHBOARD}?${consulta}`, cookies.admin);

      expect(respuesta.status, `${consulta}: ${respuesta.texto}`).toBe(400);
      for (const huella of sembrado.B.datosPrivados) expect(respuesta.texto).not.toContain(huella);
    }
    const normal = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
    expect(normalizarFechas(normal.body)).toEqual(sembrado.A.esperado);
  });

  it('criterio 4: agregar en B un cobro, un pago por verificar, una matrícula y una clase entre dos lecturas del administrador de A no cambia nada de su respuesta', async () => {
    const antes = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
    const deBAntes = await ctx.http.get(RUTA_DASHBOARD, cookies.adminB);

    const agregado = await agregarMovimientoEnB(e, sembrado.B);

    const despues = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);
    const deBDespues = await ctx.http.get(RUTA_DASHBOARD, cookies.adminB);
    expect(antes.status, antes.texto).toBe(200);
    expect(despues.status, despues.texto).toBe(200);
    expect(despues.body).toEqual(antes.body);
    // 038b, criterio 35: la ocupación es por hora. La clase nueva de B abre las 10:00 en B (cerrada en A): sale en B y no en A.
    const horas = (respuesta: typeof antes) =>
      (respuesta.body?.['ocupacion'] as { horas: { horaInicio: string }[] }).horas.map((h) => h.horaInicio);
    expect(horas(despues)).not.toContain('10:00');
    expect(despues.texto).not.toContain(agregado.claseNueva);
    // Control: lo agregado sí se nota en B (si no, la prueba no probaría nada).
    expect(deBDespues.body).not.toEqual(deBAntes.body);
    expect(horas(deBAntes)).not.toContain('10:00');
    expect(horas(deBDespues)).toContain('10:00');
  });
});
