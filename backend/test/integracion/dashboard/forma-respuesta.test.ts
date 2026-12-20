// spec: 032-dashboard (pruebas protegidas)
import * as contratos from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba } from '../../utilidades/academias';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  AHORA_032,
  type AppDashboard,
  crearAppDashboard,
  type DashboardSembrado,
  exigirRutaDelDashboard,
  HOY_032,
  MES_032,
  RUTA_DASHBOARD,
  sembrarDashboard,
} from '../../utilidades/dashboard';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 6 (crítico, RNF-05, Ley 29733, D-35): la respuesta cumple `respuestaDashboardSchema`, estricto: solo cifras agregadas y, por clase, su id, nivel, día, horas, aforo, ocupación, cupos libres y los nombres y apellidos de su
// entrenador. No lleva nombres, DNI, fechas de nacimiento, contactos, datos médicos ni del apoderado de ningún alumno, ni ids de alumnos, pagos, matrículas o cajas, ni números de operación, comprobantes, montos individuales o datos
// de quién cobró. Responde con `Cache-Control: no-store`.
// Lecturas elegidas: (1) «solo cifras agregadas» se prueba de tres maneras: el esquema del contrato acepta la respuesta, el conjunto exacto de claves de cada objeto es el del contrato (la prueba no depende de que el esquema sea
// estricto) y ningún valor sembrado que identifique a una persona, un pago, una matrícula o una caja aparece en el texto; (2) «datos de quién cobró» incluye los ids y los DNI de las personas que abrieron las cajas; el entrenador de la
// clase sí se muestra (con nombres y apellidos, sin id ni DNI); (3) el `no-store` también vale para una academia sin datos.

interface Esquema {
  safeParse: (valor: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } };
}

function respuestaDashboardSchema(): Esquema {
  const valor = (contratos as unknown as Record<string, unknown>)['respuestaDashboardSchema'];
  if (valor === undefined) {
    throw new Error('Falta la funcionalidad de la 032: @aquagestion/contratos no exporta respuestaDashboardSchema.');
  }
  return valor as Esquema;
}

const CLAVES = {
  raiz: ['alumnos', 'generadoEn', 'hoy', 'ingresos', 'mes', 'ocupacion', 'pagosPorVerificar'],
  ingresos: ['dia', 'mes'],
  montos: ['efectivo', 'total', 'transferencia', 'yape'],
  alumnos: ['activos', 'porVencer', 'porVencerDesde'],
  pagosPorVerificar: ['cantidad', 'masAntiguoEn', 'monto'],
  ocupacion: ['clases'],
  clase: ['aforo', 'diaSemana', 'entrenador', 'horaFin', 'horaInicio', 'id', 'libres', 'nivel', 'ocupados'],
  entrenador: ['apellidos', 'nombres'],
};

/** Todas las claves de un valor JSON, a cualquier profundidad. */
function clavesDe(valor: unknown, acumuladas: Set<string> = new Set()): Set<string> {
  if (Array.isArray(valor)) {
    for (const elemento of valor) clavesDe(elemento, acumuladas);
  } else if (valor !== null && typeof valor === 'object') {
    for (const [clave, hijo] of Object.entries(valor)) {
      acumuladas.add(clave);
      clavesDe(hijo, acumuladas);
    }
  }
  return acumuladas;
}

type Obj = Record<string, unknown>;
const obj = (valor: unknown): Obj => valor as Obj;
const ordenadas = (valor: unknown): string[] => Object.keys(obj(valor)).sort();

describe('la respuesta del dashboard: forma estricta y sin datos personales (criterio 6)', () => {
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

  it('criterio 6: la respuesta de cada administrador cumple respuestaDashboardSchema y viene con Cache-Control: no-store', async () => {
    for (const cookie of [cookies.admin, cookies.adminB]) {
      const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookie);

      expect(respuesta.status, respuesta.texto).toBe(200);
      expect(respuesta.cacheControl).toBe('no-store');
      const resultado = respuestaDashboardSchema().safeParse(respuesta.body);
      expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true);
    }
  });

  it('criterio 6: cada objeto trae exactamente las claves del contrato, ni una más (sin depender de que el esquema sea estricto)', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    const cuerpo = obj(respuesta.body);
    const ingresos = obj(cuerpo['ingresos']);
    expect(ordenadas(cuerpo)).toEqual(CLAVES.raiz);
    expect(ordenadas(ingresos)).toEqual(CLAVES.ingresos);
    expect(ordenadas(ingresos['dia'])).toEqual(CLAVES.montos);
    expect(ordenadas(ingresos['mes'])).toEqual(CLAVES.montos);
    expect(ordenadas(cuerpo['alumnos'])).toEqual(CLAVES.alumnos);
    expect(ordenadas(cuerpo['pagosPorVerificar'])).toEqual(CLAVES.pagosPorVerificar);
    expect(ordenadas(cuerpo['ocupacion'])).toEqual(CLAVES.ocupacion);
    const clases = obj(cuerpo['ocupacion'])['clases'] as Obj[];
    expect(clases.length).toBeGreaterThan(0);
    for (const clase of clases) {
      expect(ordenadas(clase), `la clase ${String(clase['id'])}`).toEqual(CLAVES.clase);
      expect(ordenadas(clase['entrenador'])).toEqual(CLAVES.entrenador);
    }
  });

  it('criterio 6: los tipos son los del contrato: montos de texto con dos decimales, enteros no negativos, hoy y mes de Lima, e instantes ISO 8601', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    const cuerpo = obj(respuesta.body);
    const ingresos = obj(cuerpo['ingresos']);
    const alumnos = obj(cuerpo['alumnos']);
    const pagos = obj(cuerpo['pagosPorVerificar']);
    expect(cuerpo['hoy']).toBe(HOY_032);
    expect(cuerpo['mes']).toBe(MES_032);
    expect(new Date(String(cuerpo['generadoEn'])).getTime()).toBe(AHORA_032.getTime());
    for (const bloque of [obj(ingresos['dia']), obj(ingresos['mes'])]) {
      for (const monto of Object.values(bloque)) expect(monto).toMatch(/^\d+\.\d{2}$/);
    }
    expect(pagos['monto']).toMatch(/^\d+\.\d{2}$/);
    const clases = obj(cuerpo['ocupacion'])['clases'] as Obj[];
    for (const entero of [
      alumnos['activos'],
      alumnos['porVencer'],
      pagos['cantidad'],
      ...clases.flatMap((c) => [c['aforo'], c['ocupados'], c['libres']]),
    ]) {
      expect(Number.isInteger(entero)).toBe(true);
      expect(entero as number).toBeGreaterThanOrEqual(0);
    }
    expect(alumnos['porVencerDesde']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(String(pagos['masAntiguoEn'])).toString()).not.toBe('Invalid Date');
  });

  it('criterio 6: ninguna clave de ninguna profundidad es un dato personal, un id de alumno, pago, matrícula o caja, un número de operación, un comprobante o un dato de quién cobró', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    const claves = [...clavesDe(respuesta.body)];
    const prohibidas =
      /dni|documento|nacimiento|telefono|celular|correo|email|direccion|apoderado|tutor|medic|salud|alergia|foto|alumno|pago(?!s)|matricula|caja|cajero|operacion|comprobante|ticket|cobr|registrad|verific|usuario|cuenta|token|qr|clave|password|contrasena/i;
    for (const clave of claves) {
      // `pagosPorVerificar` es el nombre del bloque del contrato; `alumnos` también.
      if (clave === 'pagosPorVerificar' || clave === 'alumnos') continue;
      expect(clave, `la clave «${clave}» parece un dato que el dashboard no debe llevar`).not.toMatch(prohibidas);
    }
  });

  it('criterio 6: ningún dato personal, id, DNI, número de operación ni comprobante sembrado aparece en el texto de la respuesta', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    expect(sembrado.A.datosPrivados.length).toBeGreaterThan(20);
    for (const dato of sembrado.A.datosPrivados) {
      expect(respuesta.texto, `el dato «${dato}» aparece en el dashboard`).not.toContain(dato);
    }
    for (const persona of [e.adminA, e.adminA2, e.secretariaA, e.entrenadorA, e.alumnoA]) {
      expect(respuesta.texto).not.toContain(persona.dni);
      expect(respuesta.texto).not.toContain(persona.id);
    }
    expect(respuesta.texto).not.toContain(e.A.id);
    expect(respuesta.texto).not.toContain(e.plan.id);
  });

  it('criterio 6: los únicos identificadores de la respuesta son los de las clases, y cada una es una clase de A', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    const uuids = respuesta.texto.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? [];
    const clases = [e.lunes, e.miercoles, e.viernes, e.lunes17, e.martes, e.lunes08, e.intermedioLunes].map(
      (c) => c.id,
    );
    expect([...uuids].sort()).toEqual([...clases].sort());
  });

  it('criterio 6: del entrenador salen solo sus nombres y apellidos (el de la clase, no el de quien cobra) y nada de los entrenadores de B', async () => {
    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookies.admin);

    const clases = (respuesta.body?.['ocupacion'] as { clases: { entrenador: Record<string, string> }[] }).clases;
    expect(clases.map((c) => `${c.entrenador['nombres']} ${c.entrenador['apellidos']}`).sort()).toEqual(
      [
        'Mario Castro',
        'Mario Castro',
        'Mario Castro',
        'Mario Castro',
        'Mario Castro',
        'Mario Castro',
        'Teresa Uribe Paredes',
      ].sort(),
    );
    expect(respuesta.texto).not.toContain('Bernardo');
    expect(respuesta.texto).not.toContain('Zavaleta');
  });

  it('criterio 6: el no-store y la forma valen también para una academia sin ningún dato (todo en cero, masAntiguoEn null y sin clases)', async () => {
    // El administrador de B con la academia B vaciada de clases, cajas y pagos: se siembra una academia nueva sin nada.
    const vacia = await crearAcademiaDePrueba({ nombreCorto: 'academia-vacia', nombre: 'Academia vacía' });
    const admin = await crearUsuarioDePrueba({ academiaId: vacia.id, rol: 'ADMIN' });

    const respuesta = await ctx.http.get(RUTA_DASHBOARD, cookieDeUsuario(admin, AHORA_032));

    expect(respuesta.status, respuesta.texto).toBe(200);
    expect(respuesta.cacheControl).toBe('no-store');
    expect(respuestaDashboardSchema().safeParse(respuesta.body).success).toBe(true);
    expect(respuesta.body).toMatchObject({
      hoy: HOY_032,
      mes: MES_032,
      ingresos: {
        dia: { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00' },
        mes: { efectivo: '0.00', yape: '0.00', transferencia: '0.00', total: '0.00' },
      },
      alumnos: { activos: 0, porVencer: 0 },
      pagosPorVerificar: { cantidad: 0, monto: '0.00', masAntiguoEn: null },
      ocupacion: { clases: [] },
    });
  });
});
