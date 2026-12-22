// spec: 034-reportes-asistencia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import type { Objeto } from '../../utilidades/caja';
import { cookiesDePagos, crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import { INSTANTES } from '../../utilidades/escenario-renovacion';
import { type AppReportes, crearAppReportes } from '../../utilidades/reportes';
import { AHORA_034, MES_034 } from '../../utilidades/reportes-034';
import {
  type Academia034b,
  comprobarR11,
  exigirRutasDe034b,
  filaDeR11Json,
  R11,
  rutaDe034b,
  sembrar034b,
  type Sembrado034b,
  totalesDeR11,
} from '../../utilidades/reportes-034b';
import { crearClaseDePrueba } from '../../utilidades/planes-clases';

// Criterio 26 (crítico, RN-11, 032, 005): R11 cuadra con el dashboard y con las clases. En el mismo instante, sin filtros, cada clase tiene los mismos `ocupados` y `libres` que en `ocupacion.clases` del dashboard (032) y `libres` es
// `cuposRestantes` de `GET /api/clases/ocupacion` (005). Si la ocupación pasa el aforo, `libres` es 0 y `ocupados` se muestra tal cual. Las matrículas de M+1 y los lugares apartados para los titulares (D-06, D-40) no cuentan.
// Criterio 25 (parte crítica por la cifra): `pagados` (matrículas de M `VIGENTE`), `reservados` (`RESERVADA` que ocupan cupo: pago en verificación o reserva de 24 horas sin vencer, RN-28), `extras` (el mayor número de recuperaciones
// agendadas y asistencias en otro horario de un mismo día de M, desde hoy), `ocupados` = `pagados` + `reservados` + `extras`, `libres` y `porcentajeOcupacion` = `ocupados` × 100 ÷ `aforo`; `desde` y `hasta` son M.
// Lecturas elegidas: (1) «ahora» es el 11/11/2026 a las 10:00 de Lima; en A, c1 tiene 4 pagados, 2 reservados (un pago Yape en verificación y una reserva de 24 horas sin vencer) y una matrícula de diciembre que no cuenta; c2 tiene 5
// pagados y 2 recuperaciones agendadas el 18/11 (extras 2; la del 04/11 ya pasó y la cancelada no cuenta); una clase de los jueves tiene 22 pagados con aforo 20; B: b1 con 3 pagados y 1 recuperación agendada, b2 con 5 pagados y 1
// reserva en verificación; (2) las cifras esperadas están escritas aparte en `sembrar034b`, a partir de las definiciones de la spec, y se comprueban también contra las pantallas de las que salen; (3) el borde del mes se prueba con
// el 30/11/2026 a las 23:59:59.999 y el 01/12/2026 a las 00:00 de Lima: R11 y el dashboard cambian de mes a la vez; en cada instante se comparan clase por clase.

type Cookies = ReturnType<typeof cookiesDePagos>;

interface ClaseDelDashboard {
  id: string;
  aforo: number;
  ocupados: number;
  libres: number;
  diaSemana: number;
  horaInicio: string;
}

describe('R11 cuadra con el dashboard y con la grilla de ocupación de clases (criterios 25 y 26)', () => {
  let ctx: AppReportes;
  let e: EscenarioPagos;
  let s: Sembrado034b;
  let cookies: Cookies;

  beforeAll(async () => {
    ctx = await crearAppReportes({ ahora: AHORA_034 });
    e = await crearEscenarioDePagos();
    s = await sembrar034b(e);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  beforeEach(() => {
    exigirRutasDe034b(ctx.app);
    ctx.reloj.fijar(AHORA_034);
    cookies = cookiesDePagos(e, AHORA_034);
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const r11 = (cookie: string, consulta = '') => ctx.http.get(rutaDe034b(R11, undefined, consulta), cookie);
  const dashboard = async (cookie: string): Promise<{ mes: string; clases: ClaseDelDashboard[] }> => {
    const respuesta = await ctx.http.get('/api/dashboard', cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const cuerpo = respuesta.body as Objeto;
    return {
      mes: String(cuerpo['mes']),
      clases: (cuerpo['ocupacion'] as Objeto)['clases'] as ClaseDelDashboard[],
    };
  };
  const cuposRestantes = async (cookie: string): Promise<Map<string, number>> => {
    const respuesta = await ctx.http.get('/api/clases/ocupacion', cookie);
    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    const filas = (respuesta.body as Objeto)['ocupacion'] as { claseId: string; cuposRestantes: number }[];
    return new Map(filas.map((fila) => [fila.claseId, fila.cuposRestantes]));
  };

  /** R11 contra el dashboard y la grilla del mismo instante, clase por clase y en el mismo orden. */
  async function compararConLasPantallas(cookie: string, contexto: string): Promise<Objeto> {
    const delReporte = await r11(cookie);
    const delDashboard = await dashboard(cookie);
    const grilla = await cuposRestantes(cookie);

    expect(delReporte.status, `${contexto}: ${delReporte.texto.slice(0, 300)}`).toBe(200);
    const cuerpo = delReporte.body as Objeto;
    const clases = cuerpo['clases'] as Objeto[];
    expect(
      clases.map((fila) => (fila['clase'] as Objeto)['id']),
      `${contexto}: las mismas clases, en el orden de la grilla`,
    ).toEqual(delDashboard.clases.map((c) => c.id));
    for (const [i, fila] of clases.entries()) {
      const delPanel = delDashboard.clases[i] as ClaseDelDashboard;
      const id = String((fila['clase'] as Objeto)['id']);
      expect(
        { aforo: fila['aforo'], ocupados: fila['ocupados'], libres: fila['libres'] },
        `${contexto}: ${id} contra el dashboard`,
      ).toEqual({ aforo: delPanel.aforo, ocupados: delPanel.ocupados, libres: delPanel.libres });
      expect(fila['libres'], `${contexto}: ${id}, libres es cuposRestantes de GET /api/clases/ocupacion`).toBe(
        grilla.get(id),
      );
      expect(
        Number(fila['pagados']) + Number(fila['reservados']) + Number(fila['extras']),
        `${contexto}: ${id}, ocupados = pagados + reservados + extras`,
      ).toBe(fila['ocupados']);
    }
    expect(cuerpo['desde'], `${contexto}: desde es M`).toBe(delDashboard.mes);
    expect(cuerpo['hasta'], `${contexto}: hasta es M`).toBe(delDashboard.mes);
    return cuerpo;
  }

  it('la premisa: la ocupación sembrada pasa por el dashboard y la grilla con las cifras esperadas de A y de B (el modelo está bien escrito)', async () => {
    for (const [cookie, m] of [
      [cookies.admin, s.A],
      [cookies.adminB, s.B],
    ] as [string, Academia034b][]) {
      const delDashboard = await dashboard(cookie);

      expect(
        delDashboard.clases.map((c) => ({ id: c.id, aforo: c.aforo, ocupados: c.ocupados, libres: c.libres })),
      ).toEqual(
        m.ocupacion.map((o) => {
          const fila = filaDeR11Json(o);
          return { id: o.claseId, aforo: fila.aforo, ocupados: fila.ocupados, libres: fila.libres };
        }),
      );
    }
  });

  it('criterio 25: R11 de AD trae cada clase de la grilla de noviembre con sus pagados, reservados y extras, `libres` y el porcentaje con un decimal, y los totales del conjunto; el de ADB, lo suyo', async () => {
    const deA = await r11(cookies.admin);
    const deB = await r11(cookies.adminB);

    expect(deA.status, deA.texto.slice(0, 300)).toBe(200);
    comprobarR11(deA.body as Objeto, s.A, MES_034, 'R11 de AD');
    expect(deB.status, deB.texto.slice(0, 300)).toBe(200);
    comprobarR11(deB.body as Objeto, s.B, MES_034, 'R11 de ADB');
    expect((deA.body?.['totales'] as Objeto)['porcentajeOcupacion'], 'A: 42 × 100 ÷ 185').toBe('22.7');
    expect((deB.body?.['totales'] as Objeto)['porcentajeOcupacion'], 'B: 13 × 100 ÷ 60').toBe('21.7');
  });

  it('criterio 26: sin filtros, cada clase tiene los mismos ocupados y libres que en el dashboard y `libres` es `cuposRestantes` de GET /api/clases/ocupacion, en A y en B', async () => {
    await compararConLasPantallas(cookies.admin, 'A');
    await compararConLasPantallas(cookies.adminB, 'B');
  });

  it('criterio 26: la clase por encima del aforo (22 pagados con aforo 20) sale con `libres` 0, `ocupados` 22 tal cual y 110.0 %', async () => {
    const cuerpo = await compararConLasPantallas(cookies.admin, 'A');

    const llena = (cuerpo['clases'] as Objeto[]).find((fila) => fila['ocupados'] === 22) as Objeto;
    expect(llena, 'la clase de los jueves').toBeDefined();
    expect(llena).toMatchObject({ aforo: 20, pagados: 22, reservados: 0, extras: 0, ocupados: 22, libres: 0 });
    expect(llena['porcentajeOcupacion']).toBe('110.0');
    expect((llena['clase'] as Objeto)['diaSemana']).toBe(4);
  });

  it('criterio 26: las reservas cuentan solo si ocupan cupo (el pago en verificación y la reserva de 24 horas sin vencer): c1 de A tiene 2 reservados, y la matrícula de diciembre y la recuperación ya pasada no cuentan', async () => {
    const cuerpo = await compararConLasPantallas(cookies.admin, 'A');

    const c1 = (cuerpo['clases'] as Objeto[]).find(
      (fila) => (fila['clase'] as Objeto)['id'] === s.base.A.clases['c1']!.id,
    ) as Objeto;
    expect(c1).toMatchObject({ pagados: 4, reservados: 2, extras: 0, ocupados: 6, libres: 14 });
    const c2 = (cuerpo['clases'] as Objeto[]).find(
      (fila) => (fila['clase'] as Objeto)['id'] === s.base.A.clases['c2']!.id,
    ) as Objeto;
    expect(c2).toMatchObject({ pagados: 5, reservados: 0, extras: 2, ocupados: 7, libres: 13 });
    expect(c2['porcentajeOcupacion']).toBe('35.0');
  });

  it('criterio 25: los filtros (claseId, nivel, horaInicio, entrenadorId) se combinan con «y» y los totales son los de las clases que quedan; uno que no coincide con ninguna clase da 200 con la lista vacía y los totales en cero', async () => {
    const c1 = s.base.A.clases['c1']!;
    const e1 = c1.entrenadorId;
    const casos: [string, (o: Academia034b['ocupacion'][number]) => boolean][] = [
      [`claseId=${c1.id}`, (o) => o.claseId === c1.id],
      ['nivel=INTERMEDIO', (o) => o.nivel === 'INTERMEDIO'],
      ['horaInicio=18:00', (o) => o.horaInicio === '18:00'],
      [`entrenadorId=${e1}`, (o) => o.entrenador.apellidos === 'Castro'],
      ['horaInicio=18:00&nivel=BASICO', (o) => o.horaInicio === '18:00' && o.nivel === 'BASICO'],
    ];

    for (const [consulta, pasa] of casos) {
      const respuesta = await r11(cookies.admin, consulta);

      expect(respuesta.status, `${consulta}: ${respuesta.texto.slice(0, 300)}`).toBe(200);
      const esperadas = s.A.ocupacion.filter(pasa);
      expect(esperadas.length, `premisa de ${consulta}`).toBeGreaterThan(0);
      expect(respuesta.body?.['clases'], consulta).toEqual(esperadas.map(filaDeR11Json));
      expect(respuesta.body?.['totales'], `${consulta}: los totales son los del conjunto`).toEqual(
        totalesDeR11(esperadas),
      );
    }
    const ninguna = await r11(cookies.admin, 'horaInicio=12:00');
    expect(ninguna.status).toBe(200);
    expect(ninguna.body?.['clases']).toEqual([]);
    expect(ninguna.body?.['totales']).toMatchObject({ clases: 0, aforo: 0, ocupados: 0, libres: 0 });
  });

  describe('en el borde del mes, en America/Lima (criterio 26)', () => {
    const casos: [string, Date, string][] = [
      ['el 30/11/2026 a las 23:59:59.999 (todavía noviembre)', INSTANTES.ultimoDeLaVentana, '2026-11'],
      ['el 01/12/2026 a las 00:00 (ya diciembre)', INSTANTES.primeroDeDiciembre, '2026-12'],
    ];

    it.each(casos)(
      'criterio 26: %s, R11 y el dashboard cuentan el mismo mes, clase por clase, y la grilla coincide, en A y en B',
      async (_nombre, instante, mes) => {
        ctx.reloj.fijar(instante);
        const galletas = cookiesDePagos(e, instante);

        for (const [cookie, nombre] of [
          [galletas.admin, 'A'],
          [galletas.adminB, 'B'],
        ] as const) {
          const cuerpo = await compararConLasPantallas(cookie, `${nombre} ${mes}`);

          expect(cuerpo['desde']).toBe(mes);
          expect(cuerpo['hasta']).toBe(mes);
        }
      },
    );

    it('criterio 26: en diciembre cuenta la matrícula de diciembre de c1 (y no las de noviembre); en noviembre, no cuenta la de diciembre', async () => {
      ctx.reloj.fijar(INSTANTES.primeroDeDiciembre);
      const galletas = cookiesDePagos(e, INSTANTES.primeroDeDiciembre);

      const diciembre = await compararConLasPantallas(galletas.admin, 'A diciembre');

      const c1 = (diciembre['clases'] as Objeto[]).find(
        (fila) => (fila['clase'] as Objeto)['id'] === s.base.A.clases['c1']!.id,
      ) as Objeto;
      expect(c1).toMatchObject({ pagados: 1, reservados: 0, ocupados: 1, libres: 19 });
      const noviembre = await (async () => {
        ctx.reloj.fijar(INSTANTES.ultimoDeLaVentana);
        return compararConLasPantallas(cookiesDePagos(e, INSTANTES.ultimoDeLaVentana).admin, 'A noviembre');
      })();
      const c1Nov = (noviembre['clases'] as Objeto[]).find(
        (fila) => (fila['clase'] as Objeto)['id'] === s.base.A.clases['c1']!.id,
      ) as Objeto;
      expect(c1Nov['pagados'], 'en noviembre, c1 sigue con sus 4 pagados sin la de diciembre').toBe(4);
    });
  });

  describe('qué clases entran (criterio 25: las del dashboard, vigentes en M)', () => {
    it('una clase inactiva, una con vigencia desde diciembre y una con vigencia hasta octubre no salen en R11 ni en el dashboard, y R11 sigue igual que él', async () => {
      const inactiva = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
        dia_semana: 6,
        hora_inicio: '09:00',
        activo: false,
      });
      const desdeDiciembre = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
        dia_semana: 6,
        hora_inicio: '10:00',
      });
      const hastaOctubre = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 6, hora_inicio: '11:00' });
      await ejecutarComo(
        'propietario',
        `UPDATE clases SET vigencia_inicio = DATE '2026-12-01' WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [e.A.id, desdeDiciembre.id],
        { academiaId: e.A.id },
      );
      await ejecutarComo(
        'propietario',
        `UPDATE clases SET vigencia_fin = DATE '2026-10-31' WHERE academia_id = $1::uuid AND id = $2::uuid`,
        [e.A.id, hastaOctubre.id],
        { academiaId: e.A.id },
      );

      const cuerpo = await compararConLasPantallas(cookies.admin, 'A con clases fuera de la grilla');

      const ids = (cuerpo['clases'] as Objeto[]).map((fila) => (fila['clase'] as Objeto)['id']);
      expect(ids).toHaveLength(s.A.ocupacion.length);
      for (const fuera of [inactiva.id, desdeDiciembre.id, hastaOctubre.id]) expect(ids).not.toContain(fuera);
      expect(cuerpo['totales']).toEqual(totalesDeR11(s.A.ocupacion));
    });
  });
});
